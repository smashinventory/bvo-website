/* ═══════════════════════════════════════════════════════════════════════════
   feedTitle.js — the Google Shopping product title.

   WHY THIS EXISTS. Until 2026-11-29 the feed title was the raw vendor string:

       const title = plain(r.name);     // "72" Double 3 CM Top, Carrara White w/ Sink"

   Measured across the live feed on 2026-11-29: 5,887 items, average title 71
   characters, 39% under 70, longest 141 — and **0 of 5,887 began with the
   brand**. In Shopping there is no keyword targeting; the title is the
   query-matching surface. Every listing was missing the same first word.

   ⚠️ FEED ONLY. This NEVER changes products.name, the product page, the
   collection grid or the structured data. The storefront keeps the vendor's
   title; only the XML Google reads is rewritten. That keeps the change
   reversible by deleting one call, and keeps the landing page honest — the
   sources are consistent that feed and page should agree on the facts, and
   they still do: every word here comes from a column, nothing is invented.

   ⚠️ NOT A CERTAINTY. Google does not publish ranking factors for free
   listings. The guidance behind this file — front-load brand and type, use
   the indexed space, no promotional language — is the consistent core of
   several agency sources, but the eye-catching numbers in those posts
   ("3-5x impressions", "150 indexed / 70 displayed") are vendor claims
   this project could not verify against Google's own documentation.

   It applies to the WHOLE CATALOGUE. There is no held-back group: see the
   note on TITLE_CATEGORIES below for why a product split would have
   measured the catalogue rather than the titles. The measurement is
   before/after on total impressions, read over WC's national seasonal
   index, which controls for the two confounds that actually exist here.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

/** Google truncates display around 70 chars but indexes the full field. */
const MAX_TITLE = 150;

/** Shortest string still usable as a brand on its own. See brandPrefix. */
const MIN_BRAND_STEM = 4;

/**
 * Category ids whose titles get rewritten. `null` means all of them.
 *
 * ⚠️ THIS WAS [1] FOR ABOUT AN HOUR, AS A CONTROL-GROUP EXPERIMENT, AND THE
 * DESIGN WAS WRONG. Sam asked why it was limited; measuring the split
 * answered it:
 *
 *     cat 1  Bathroom Vanities   4,604   78.2%   <- "test"
 *     cat 3  Plumbing Fixtures     669   11.4%   <- "control"
 *     cat 7  Vanity Tops           258    4.4%
 *     cat 4  Accessories           135    2.3%
 *     cat 2  Mirrors               120    2.0%
 *     cat 6  Storage                98    1.7%
 *     cat 10 Samples                 3    0.1%
 *
 * TWO FAULTS, EITHER FATAL.
 *   1. A control must be the SAME POPULATION as the test. Faucets, mirrors
 *      and tops are different products with different queries, price points
 *      and search volumes. Vanity impressions vs faucet impressions measures
 *      the catalogue, not the titles.
 *   2. At 83 product clicks per 28 days, even a correct within-category
 *      odd/even split yields ~40 clicks per arm per month. No CTR difference
 *      worth having is detectable at that volume. The experiment could not
 *      have concluded, and 1,283 products would have been held back from a
 *      likely-beneficial change to run it.
 *
 * THE CONTROL WE ACTUALLY HAVE IS BETTER. WC's national shipment data gives
 * a seasonal index built from every dealer in the country (Dec 63, Oct 100),
 * and it controls for the two confounds that really exist here — seasonality
 * and post-migration recovery — which a product split does not. Read this as
 * before/after on total impressions over that index. See OPEN_ITEMS #429.
 *
 * The mechanism is kept because a genuine targeted test may be worth running
 * later, once traffic can support one. Set it to an array to narrow.
 */
const TITLE_CATEGORIES = null;

/**
 * THE BRAND PREFIX, AND THE ONE CONDITIONAL IN IT.
 *
 * Sam's question, 2026-11-29: the brand is "James Martin Vanities" and 78%
 * of titles (4,601 of 5,887) already contain "Vanit-", so the full name
 * stutters — "James Martin Vanities 72" Double Vanity Top".
 *
 * Resolved: drop the trailing "Vanities" when the title already says it.
 * Safe because g:brand still carries the full legal name on every item, so
 * Google reads the brand from the attribute regardless of the title, and
 * matching is token-based rather than exact-string.
 *
 * ⚠️ THE SUFFIX STRIP IS NOT UNCONDITIONAL, AND THAT IS NOT PEDANTRY.
 * Sam asked on 2026-11-29 whether other brands were considered. They had
 * not been tested, and executing the function against all three found a
 * live bug: the catalogue has THREE brands, and one of them is
 * "ER Vanities" (BVO's name for Ethan Roth). Stripping its suffix left
 *
 *     ER Aspen 48" Single Sink Vanity, Oak, Grey
 *
 * "ER" is not a brand. It is two letters that match nothing a shopper
 * types and nothing Google ties to the manufacturer, and it would have
 * shipped on every ER product. "James Martin" survives the strip because
 * what remains is still the brand; "ER" does not.
 *
 * So the strip requires the STEM to stand on its own, floored at
 * MIN_BRAND_STEM characters. The floor is a heuristic, deliberately: there
 * is no way to ask a string whether it is a recognizable brand. It is set
 * where it separates a real name ("Foremost", 8) from an initialism
 * ("ER", 2), and it fails SAFE — too low a floor ships gibberish, too high
 * a one merely keeps a slightly longer title. If a future brand is both
 * short and genuine, widen it then, with that brand in the gate.
 *
 * NOT abbreviated to "JMV" (also considered). The abbreviation only helps a
 * reader who already knows the brand, and most Shopping impressions are
 * non-brand queries — "72 inch double vanity white marble" — where the
 * shopper is scanning a grid of lookalikes. "JMV" contributes nothing to
 * matching either, since it is not a token Google ties to the brand. The
 * nine characters saved are better spent on "Marble" or "With Sink".
 */
function brandPrefix(brand, name) {
  const b = String(brand || '').trim();
  const n = String(name || '');
  if (!b) return '';
  /* Shorten only when the stem is still a brand — see MIN_BRAND_STEM. */
  const stem  = b.replace(/\s+Vanities$/i, '');
  const short = stem.length >= MIN_BRAND_STEM ? stem : b;
  /* ALREADY BRANDED — the vendor did it for us. Do not double it.
     ONE CHECK, NOT TWO. This was written as two: full brand then short.
     mutate_feed_title.sh deleting the full-brand line changed nothing, which
     is how the redundancy showed up — a name starting with "James Martin
     Vanities" necessarily starts with "James Martin" too, and for a brand
     with no " Vanities" suffix short === b. The short form subsumes both.
     A second check that cannot fail is not defence in depth, it is a line
     that makes the next reader think it is doing something. */
  if (n.toLowerCase().startsWith(short.toLowerCase())) return '';
  /* The conditional: shorten only when the title already carries the word. */
  return /vanit/i.test(n) ? short : b;
}

/** Is this term already present as a whole word? */
function has(hay, term) {
  if (!term) return true;
  const t = String(term).trim();
  if (!t) return true;
  return new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i')
    .test(hay);
}

/** Append only if it fits whole and is not already said. */
function appendIfRoom(title, term) {
  if (!term) return title;
  const t = String(term).trim();
  if (!t || has(title, t)) return title;
  const next = `${title}, ${t}`;
  return next.length <= MAX_TITLE ? next : title;
}

/**
 * Build the Shopping title for one product row.
 *
 * EVERY WORD COMES FROM A COLUMN. No adjectives, no "Best", no "Free
 * Shipping" — promotional language in a title is a policy violation and
 * invites Google to rewrite the title itself via Product Data Customization,
 * which would silently replace whatever we did here.
 *
 * @param {object} r  needs .name; uses .brand .material .color .category_id
 * @param {object} [opts] { force:true } to bypass the category test (gates)
 * @returns {string}
 */
function buildTitle(r, opts) {
  const name = String((r && r.name) || '').trim();
  if (!name) return '';

  const force = !!(opts && opts.force);
  const cat   = Number(r && r.category_id);
  /* Control group: untouched vendor title. */
  if (!force && TITLE_CATEGORIES && !TITLE_CATEGORIES.includes(cat)) {
    return name.slice(0, MAX_TITLE);
  }

  const prefix = brandPrefix(r.brand, name);
  let title = prefix ? `${prefix} ${name}` : name;

  /* Material and colour are the two attributes shoppers type that vendor
     titles most often omit. Added only when absent and only if the whole
     term fits — a title cut mid-word reads as broken. */
  title = appendIfRoom(title, r.material);
  title = appendIfRoom(title, r.color);

  if (title.length > MAX_TITLE) {
    /* Never cut mid-word. */
    title = title.slice(0, MAX_TITLE);
    const sp = title.lastIndexOf(' ');
    if (sp > 60) title = title.slice(0, sp);
    title = title.replace(/[,\s]+$/, '');
  }
  return title;
}

module.exports = { buildTitle, brandPrefix, TITLE_CATEGORIES, MAX_TITLE, MIN_BRAND_STEM };
