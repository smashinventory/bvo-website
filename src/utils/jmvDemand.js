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
 * ── THE DEDUPE, AND WHY IT IS NOT OPTIONAL ──
 * One vanity appears in the feed as several SKUs sharing a group_number
 * (cabinet, top, the combination). Summing raw rows counts the same unit
 * two or three times. MAX(demand_min) per (date, group) is the conservative
 * floor: it credits the group once, with its largest single movement.
 * ─────────────────────────────────────────────────────────────────────────── */

/** Product types that represent a sellable unit in the feed. */
const SYNC_TYPES = ['Vanity', 'Cabinet', 'Top'];
const SYNC_TYPES_SQL = SYNC_TYPES.map(() => '?').join(',');

/**
 * Deduped-by-group inner query fragment.
 * @param {string} whereExtra extra AND-clauses, e.g. `AND m.movement_date >= ?`
 */
const DEDUPED_INNER = (whereExtra = '') => `
  SELECT m.movement_date, d.group_number, d.collection,
         d.base_finish, d.size_nominal, d.theme, d.vanity_type,
         d.hardware, d.top_finish, d.freepower, d.sinks, d.released,
         MAX(m.demand_min) AS grp_max
  FROM jmv_daily_movement m
  JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1
    AND m.demand_min > 0
    AND d.product_type IN (${SYNC_TYPES_SQL})
    ${whereExtra}
  GROUP BY m.movement_date, d.group_number, d.collection,
           d.base_finish, d.size_nominal, d.theme, d.vanity_type,
           d.hardware, d.top_finish, d.freepower, d.sinks, d.released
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
 */
async function finishDemand(pool, { days = 90, limit = 12, minRows = 5 } = {}) {
  const { days: safeDays, cutoff } = cutoffFor(days);
  try {
    const [rows] = await pool.query(
      `SELECT gd.base_finish AS finish, SUM(gd.grp_max) AS units
         FROM (${DEDUPED_INNER('AND m.movement_date >= ?')}) gd
        WHERE gd.base_finish IS NOT NULL AND gd.base_finish <> ''
        GROUP BY gd.base_finish
        ORDER BY units DESC
        LIMIT ?`,
      [...SYNC_TYPES, cutoff, Number(limit)]
    );
    if (!Array.isArray(rows) || rows.length < minRows) return { days: safeDays, rows: [] };

    const top = Number(rows[0].units) || 0;
    return {
      days: safeDays,
      rows: rows.map(r => ({
        finish:  r.finish,
        units:   Number(r.units) || 0,
        /* Percentage OF THE LEADER, not of total — it is a bar length, and
           labeling it as share of market would be a different and unsupported
           claim. The view never prints this number, only uses it for width. */
        pct:     top > 0 ? Math.round((Number(r.units) / top) * 100) : 0,
      })),
    };
  } catch (err) {
    console.error('[jmvDemand] finishDemand failed — %s', err.message);
    return { days: safeDays, rows: [] };
  }
}

module.exports = { SYNC_TYPES, SYNC_TYPES_SQL, DEDUPED_INNER, cutoffFor, finishDemand };
