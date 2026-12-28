'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * jmvDemand.js — the demand definition, in one place.
 *
 * WHY THIS EXISTS, extracted 2026-12-28.
 *
 * The movement rollup has been an admin-only dataset. It is now also shown to
 * customers (the finish-demand panel on /inspiration/whats-selling-right-now),
 * which means the same numbers appear in two places with two audiences. If the
 * admin dashboard and the public page ever computed demand differently, the
 * public one would be wrong and nobody would notice, because nobody
 * cross-checks a marketing page against a dashboard.
 *
 * So the deduping fragment and the product-type scope live here and both
 * callers import them. This is the saleRule.js lesson applied before the
 * second copy exists rather than after.
 *
 * ── WHAT THE NUMBER ACTUALLY IS, because the wording depends on it ──
 * It is inventory DRAWDOWN from the James Martin feed: units leaving the
 * manufacturer's warehouse, across all of their dealers. It is NOT BVO's own
 * sales, and it is not the whole vanity market.
 *
 * That makes "what we are seeing in the marketplace" accurate and
 * "our best sellers" inaccurate. Any copy built on this must stay on the
 * right side of that line. The public page says marketplace; it does not
 * claim these are BVO orders.
 *
 * ── HOW DOUBLE-COUNTING IS HANDLED, AND WHY IT CHANGED ──
 * REWRITTEN 2026-12-28, adopting the basis getFinancials has used since
 * 2026-09-10. The old approach grouped by (date, group_number, + 10 dimension
 * columns) and took MAX(demand_min), described in its own comment as "the
 * conservative floor: it credits the group once". That description was wrong
 * on both halves, and getFinancials had already proved it:
 *
 *   - group_number is JM's SERIES code — the leading SKU token, not a vanity.
 *     Group 157 is 309 SKUs across 7 sizes. Collapsing it to one number per
 *     day is not conservatism, it is demolition. And ZERO of 71 groups hold
 *     both a Cabinet and a Top, so the premise that a group needs deduping
 *     across those types was unreachable to begin with.
 *   - Carrying 10 dimension columns into the GROUP BY then partly undid the
 *     collapse, so the result was neither one-per-group nor one-per-SKU. It
 *     was an arbitrary point between two defensible answers.
 *
 * The real duplication was never within a group. It is the COMBO SKU. A
 * combo's logged quantity is min(base, top) — computed availability, not
 * inventory — so counting the combo alongside its cabinet and its top counts
 * the same physical unit up to three times. One top drawdown of 62 units
 * manufactured 482 units of phantom demand across 51 SKUs. 2026-08-29 logged
 * 17,061 Vanity units against 120 Cabinet units. getFinancials measured the
 * total effect at 39% inflation ($8,957,392 -> $5,495,606).
 *
 * So the fix is a PREDICATE, not a GROUP BY: drop combos and samples, then
 * count every surviving row once. One SKU, one quantity. No grouping, no
 * cross-SKU subtraction, no inference about what was "really" sold.
 *
 * ── WHAT IS DELIBERATELY *NOT* CARRIED OVER FROM getFinancials ──
 * Two of its rules are revenue-specific and would corrupt a demand count:
 *
 *   1. The WARRANTY HAIRCUT (50% of each size's top-over-cabinet overage).
 *      OWNER DECISION 2026-12-28: cabinets + tops, no haircut. The haircut is
 *      a documented judgment, not a measurement, and it does not belong on a
 *      customer-facing page. The cost of that choice is stated plainly: some
 *      warranty replacements are counted as demand. Tops out-move cabinets
 *      roughly 3:1 and the excess scales with slab size, so the top side of
 *      these charts runs high. It is an honest over-count, which is the right
 *      kind of error for a page that says "what is moving".
 *   2. The UNPRICED EXCLUSION (UNIT_PRICE IS NOT NULL). Revenue cannot use a
 *      row it cannot price. A demand count can, and dropping those rows would
 *      silently delete real movement for a reason that has nothing to do with
 *      demand.
 * ─────────────────────────────────────────────────────────────────────────── */

/** Product types that represent a sellable unit in the feed.
 *  'Vanity' stays in the list even though it is the assembled type: the
 *  NOT_A_COMBO predicate below removes the assembled ones, and what survives
 *  is the 13 Vanity-typed SKUs that are really cabinets (533-V20-GW-BNK et
 *  al). Narrowing to ('Cabinet','Top') instead would drop them. */
const SYNC_TYPES = ['Vanity', 'Cabinet', 'Top'];
const SYNC_TYPES_SQL = SYNC_TYPES.map(() => '?').join(',');

/* ── WHAT COUNTS AS A COMBO ─────────────────────────────────────────────
   Copied verbatim in meaning from getFinancials, where it is load-bearing
   for revenue. A SKU is an assembly — and therefore excluded — when it
   carries a top_finish AND belongs to a type that ships in assembled form.

   BOTH halves are load-bearing.

   Without the type list, top_finish alone excludes solid stone pieces that
   merely share a finish name: 203 Tops, 15 Backsplashes and 15 Floating
   Consoles. The first version of that rule did exactly this and silently
   deleted 245 units of backsplash demand; a gate caught it, the page would
   not have.

   Without top_finish, the type list alone is useless: Countertop Unit,
   Storage Cabinet and Drawer Unit each ship BOTH ways — 825-CU30-BW plain,
   825-CU30-BW-3CAR with a Carrara top — and only top_finish separates them.

   If this list and getFinancials' ever drift apart, the dashboard and the
   financials page will disagree about what a combo is. A gate asserts they
   are identical. */
const ASSEMBLED_TYPES = ['Vanity', 'Console', 'Countertop Unit',
                         'Storage Cabinet', 'Drawer Unit'];
const AT_SQL = ASSEMBLED_TYPES.map(t => `'${t.replace(/'/g, "''")}'`).join(',');

const NOT_A_COMBO =
  `NOT (d.top_finish IS NOT NULL AND d.top_finish <> '' AND d.product_type IN (${AT_SQL}))`;

const NOT_A_SAMPLE = `(d.product_type NOT LIKE 'Sample - %')`;

/**
 * Trends inner query fragment — one SKU, one quantity, combos and samples out.
 *
 * Named TRENDS_INNER rather than keeping the old DEDUPED_INNER name on
 * purpose. The old name asserted something the query no longer does, and
 * every call site reads `gd.units` now instead of `gd.grp_max`, so a caller
 * that was missed in the conversion fails loudly instead of silently
 * returning NULLs.
 *
 * @param {string} whereExtra extra AND-clauses, e.g. `AND m.movement_date >= ?`
 */
const TRENDS_INNER = (whereExtra = '') => `
  SELECT m.movement_date, d.group_number, d.collection,
         d.base_finish, d.size_nominal, d.theme, d.vanity_type,
         d.hardware, d.top_finish, d.freepower, d.sinks, d.released,
         m.demand_min AS units
  FROM jmv_daily_movement m
  JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1
    AND m.demand_min > 0
    AND d.product_type IN (${SYNC_TYPES_SQL})
    AND ${NOT_A_COMBO}
    AND ${NOT_A_SAMPLE}
    ${whereExtra}
`;

/** YYYY-MM-DD for `days` ago. Guards a non-numeric `days` rather than
 *  producing an Invalid Date, which silently widens the window to everything. */
function cutoffFor(days) {
  const n = Number(days);
  const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 90;
  const d = new Date();
  d.setDate(d.getDate() - safe);
  return { days: safe, cutoff: d.toISOString().slice(0, 10) };
}

/**
 * Finish demand for the public page.
 *
 * Returns [] rather than throwing on any problem — a marketing page must not
 * 500 because a reporting table is mid-rollup. The caller renders nothing when
 * the array is empty, which is the correct outcome: no claim is better than a
 * wrong one.
 *
 * @param {object} pool    mysql2 pool
 * @param {object} [opts]
 * @param {number} [opts.days=90]
 * @param {number} [opts.limit=12]
 * @param {number} [opts.minRows=5] below this many finishes, return [] —
 *        a two-bar chart presented as market demand is not evidence.
 *
 * ── NO ABSOLUTE UNITS LEAVE THIS FUNCTION ────────────────────────────
 * OWNER DECISION 2026-12-28. The panel used to publish raw unit counts
 * (Bright White 9,775). Those are James Martin's warehouse drawdown across
 * all of their dealers, and printing them on a public page hands any
 * competitor — or JM themselves — a running read on JM's volume. BVO gains
 * nothing from the absolute number that it does not gain from the share.
 *
 * So the row carries `share` and no `units` field at all. Not rounded, not
 * hidden in the markup: absent from the object, so a future view change
 * cannot print what was never handed to it. A gate asserts this.
 *
 * SHARE IS OF EVERY FINISH IN THE WINDOW, NOT OF THE TWELVE SHOWN.
 * That distinction is the whole protection. If the shares summed to 100%,
 * anyone with one absolute figure for one finish could divide and recover
 * the total, and from the total every other finish. Measured against the
 * full set, the displayed bars sum to less than 100% by an amount nobody
 * outside can know, and the arithmetic does not close.
 */
async function finishDemand(pool, { days = 90, limit = 12, minRows = 5 } = {}) {
  const { days: safeDays, cutoff } = cutoffFor(days);
  try {
    /* Every finish, not just the top N — the denominator has to include the
       tail or the shares become invertible. One query, sliced in JS. */
    const [rows] = await pool.query(
      `SELECT gd.base_finish AS finish, SUM(gd.units) AS units
         FROM (${TRENDS_INNER('AND m.movement_date >= ?')}) gd
        WHERE gd.base_finish IS NOT NULL AND gd.base_finish <> ''
        GROUP BY gd.base_finish
        ORDER BY units DESC`,
      [...SYNC_TYPES, cutoff]
    );
    if (!Array.isArray(rows) || rows.length < minRows) return { days: safeDays, rows: [] };

    const total = rows.reduce((a, r) => a + (Number(r.units) || 0), 0);
    if (total <= 0) return { days: safeDays, rows: [] };

    const shown = rows.slice(0, Number(limit) || 12);
    const top   = Number(shown[0].units) || 0;

    return {
      days: safeDays,
      /* How much of the window the bars actually account for. The view may
         state it; it reveals nothing, and it stops the chart from implying
         these twelve are the whole market. */
      coverage: Math.round((shown.reduce((a, r) => a + (Number(r.units) || 0), 0) / total) * 100),
      rows: shown.map(r => ({
        finish: r.finish,
        /* Share of ALL finish movement in the window. One decimal: enough to
           rank and compare, not enough to reconstruct a count. */
        share:  Math.round((Number(r.units) / total) * 1000) / 10,
        /* Bar length only, as a percentage OF THE LEADER so the chart uses
           its full width. Never printed — printing it would read as a share
           of market, which it is not. */
        pct:    top > 0 ? Math.round((Number(r.units) / top) * 100) : 0,
      })),
    };
  } catch (err) {
    console.error('[jmvDemand] finishDemand failed — %s', err.message);
    return { days: safeDays, rows: [] };
  }
}

module.exports = {
  SYNC_TYPES, SYNC_TYPES_SQL,
  ASSEMBLED_TYPES, NOT_A_COMBO, NOT_A_SAMPLE,
  TRENDS_INNER, cutoffFor, finishDemand,
};
