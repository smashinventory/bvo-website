-- ============================================================
-- validate_demand_window.sql   (read-only, nothing is written)
--
-- Does the 90-day filter on /inspiration/whats-selling-right-now
-- actually bite? The code path checks out — cutoff computes to
-- 2026-09-29 and the date clause is in the SQL — but that only
-- proves the query was written correctly, not that the numbers on
-- the page reflect 90 days.
--
-- Three outcomes, and they mean different things:
--
--   A. The windows differ as expected (30 < 90 < 180 < all).
--      The filter works. The figures are simply large because
--      this is a national manufacturer's drawdown across all its
--      dealers, not BVO's orders.
--
--   B. 90-day == all-time.
--      The filter is applied but changes nothing, because the
--      movement table only holds ~90 days. Honest, but then the
--      caption's "last 90 days" is accidental rather than real,
--      and it stops being true the moment the table grows.
--
--   C. 90-day > 90 days' worth, or the date range is wider than
--      the window. Something is wrong — bring it back to me.
--
-- Run in phpMyAdmin against the BVO database.
-- ============================================================

-- ── 1. What date range does the movement data actually cover? ──
SELECT
  MIN(movement_date)                                   AS earliest,
  MAX(movement_date)                                   AS latest,
  DATEDIFF(MAX(movement_date), MIN(movement_date))     AS days_spanned,
  COUNT(*)                                             AS movement_rows,
  SUM(is_valid = 1)                                    AS valid_rows,
  /* span_days > 1 means a row covers a multi-day gap — its units are
     dated on one day but accrued over several. A pile of these near the
     window edge pulls pre-window movement inside it. */
  SUM(span_days > 1)                                   AS multiday_rows,
  MAX(span_days)                                       AS worst_span
FROM jmv_daily_movement;

-- ── 2. The same total across four windows ──────────────────────
-- Uses the identical dedupe the page uses: MAX(demand_min) per
-- (date, group_number), so one vanity is not counted two or three
-- times across its cabinet/top/combo SKUs.
SELECT w.label, w.days, SUM(w.units) AS total_units
FROM (
  SELECT '30 days' AS label, 30 AS days, g.grp_max AS units FROM (
    SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
    FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
    WHERE m.is_valid = 1 AND m.demand_min > 0
      AND d.product_type IN ('Vanity','Cabinet','Top')
      AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
    GROUP BY m.movement_date, d.group_number) g
  UNION ALL
  SELECT '90 days', 90, g.grp_max FROM (
    SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
    FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
    WHERE m.is_valid = 1 AND m.demand_min > 0
      AND d.product_type IN ('Vanity','Cabinet','Top')
      AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
    GROUP BY m.movement_date, d.group_number) g
  UNION ALL
  SELECT '180 days', 180, g.grp_max FROM (
    SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
    FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
    WHERE m.is_valid = 1 AND m.demand_min > 0
      AND d.product_type IN ('Vanity','Cabinet','Top')
      AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 180 DAY)
    GROUP BY m.movement_date, d.group_number) g
  UNION ALL
  SELECT 'all time', 9999, g.grp_max FROM (
    SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
    FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
    WHERE m.is_valid = 1 AND m.demand_min > 0
      AND d.product_type IN ('Vanity','Cabinet','Top')
    GROUP BY m.movement_date, d.group_number) g
) w
GROUP BY w.label, w.days
ORDER BY w.days;

-- ── 3. Bright White specifically, 90-day vs all-time ───────────
-- The page shows 9,775 for Bright White. The 90-day number here
-- must equal that (give or take a day's movement since the page
-- was loaded). If the all-time number is the one that matches,
-- the filter is not reaching the query.
SELECT
  SUM(CASE WHEN g.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
           THEN g.grp_max ELSE 0 END)  AS bright_white_90d,
  SUM(g.grp_max)                       AS bright_white_all_time,
  MIN(g.movement_date)                 AS earliest_row,
  MAX(g.movement_date)                 AS latest_row
FROM (
  SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
  FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1 AND m.demand_min > 0
    AND d.product_type IN ('Vanity','Cabinet','Top')
    AND d.base_finish = 'Bright White'
  GROUP BY m.movement_date, d.group_number
) g;

-- ── 4. Sanity: daily rate implied by the 90-day figure ─────────
-- 9,775 units over 90 days is ~109/day of one finish across James
-- Martin's whole dealer network. Plausible or not is a judgement
-- the owner is better placed to make than I am — this prints the
-- number so it can be judged rather than assumed.
SELECT
  ROUND(SUM(g.grp_max) / 90, 1)                  AS units_per_day_all_finishes,
  COUNT(DISTINCT g.movement_date)                AS distinct_days_in_window,
  ROUND(SUM(g.grp_max) / NULLIF(COUNT(DISTINCT g.movement_date),0), 1)
                                                 AS units_per_day_with_data
FROM (
  SELECT m.movement_date, d.group_number, MAX(m.demand_min) AS grp_max
  FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1 AND m.demand_min > 0
    AND d.product_type IN ('Vanity','Cabinet','Top')
    AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
  GROUP BY m.movement_date, d.group_number
) g;
