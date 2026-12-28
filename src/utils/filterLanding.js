'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * filterLanding.js — the ONE place that decides whether a filtered collection
 * page gets promoted to a landing page of its own.
 *
 * WHY THIS EXISTS AS A MODULE, extracted 2026-12-28.
 *
 * collectionsController.show() has TWO render paths and they do not share
 * code:
 *
 *   display_mode = 'model-group'  → branch at ~line 438, RETURNS at ~line 947
 *   everything else               → falls through to ~line 1726
 *
 * The promotion logic lived only in the second path. That was invisible until
 * sink copy was written for bathroom-vanities-with-tops, which IS a
 * model-group collection: the config was right, the controller candidate was
 * right, and the page still rendered the parent's title — because the code
 * that would have promoted it sits 573 lines after the return that ships the
 * page. No error, no log. Exactly the "promotion that never fires" failure
 * gate_filter_landing_pages.js was written to catch, and it did not catch it
 * because the gate lifts the decision block and runs it in isolation: that
 * proves the block is CORRECT, never that it is REACHED.
 *
 * So the decision now lives here and both paths call it. Duplicating it into
 * the model-group branch would have been quicker and is the saleRule.js
 * mistake again — two definitions that agree until the first time one is
 * edited.
 *
 * ⚠️ `total` MEANS DIFFERENT THINGS ON THE TWO PATHS, deliberately.
 *   product path     → result.total, a count of PRODUCTS
 *   model-group path → mgTotal,      a count of MODEL COLLECTIONS
 * The threshold exists to keep thin pages out of the index, and a page of 28
 * model collections is not thin even though 28 would be thin as a product
 * count. The caller passes whatever unit its page is actually built from and
 * names it; this module does not guess.
 * ─────────────────────────────────────────────────────────────────────────── */

const filterLandingPages = require('../config/filterLandingPages');

/** The threshold default. Mirrors the controller's old inline `?? 10`. */
const DEFAULT_MIN = 10;

/**
 * Decide whether to promote.
 *
 * @param {object}   o
 * @param {string}   o.slug        collection slug — lookup is keyed by it
 * @param {Array}    o.candidates  array of [param, value]; promotion needs
 *                                 EXACTLY one, which is the "one filter, one
 *                                 page" rule the whole feature rests on
 * @param {number}   o.total       products OR model collections — see above
 * @param {number}  [o.minProducts] threshold; falls back to DEFAULT_MIN
 * @returns {object|null} { param, value, total, crumb, h1, title, meta, intro }
 *                        or null, which means "leave the page exactly as it
 *                        is" — never an error, never a partial promotion.
 */
function resolve({ slug, candidates, total, minProducts }) {
  if (!Array.isArray(candidates) || candidates.length !== 1) return null;

  const [param, value] = candidates[0];
  const content = filterLandingPages.lookup(slug, param, value);
  if (!content) return null;   // no copy written for this value

  /* The ?? chain defaults to DEFAULT_MIN rather than 0, because defaulting to
     "promote everything" on a config slip is the failure that ships thin
     pages. A non-finite setting blocks promotion rather than ignoring the
     threshold. */
  const min = Number(minProducts ?? DEFAULT_MIN);
  if (!Number.isFinite(min)) return null;
  if ((total || 0) < min) return null;

  return { param, value, total, ...content };
}

/** Read the threshold out of res.locals.settings, with the same fallback. */
function thresholdFrom(res) {
  return Number(
    (((res || {}).locals || {}).settings || {}).seo?.filter_landing_min_products
      ?? DEFAULT_MIN
  );
}

module.exports = { resolve, thresholdFrom, DEFAULT_MIN };
