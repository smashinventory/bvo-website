-- ============================================================
-- validate_dedupe_fanout.sql   (read-only, nothing is written)
--
-- WHY THIS EXISTS
-- validate_demand_window.sql proved the 90-day filter works, and in
-- doing so proved something else by accident: the 90-day deduped
-- total across EVERY finish is 7,414 units, while the live panel
-- shows Bright White alone at 9,775. One finish cannot exceed the
-- whole, so the page's dedupe is not the dedupe that was validated.
--
-- THE SUSPECTED CAUSE
-- DEDUPED_INNER in src/utils/jmvDemand.js groups by:
--   movement_date, group_number, collection, base_finish,
--   size_nominal, theme, vanity_type, hardware, top_finish,
--   freepower, sinks, released
-- The design intent was MAX(demand_min) per (date, group) — one
-- vanity credited once. Carrying eleven dimension columns into the
-- GROUP BY means any group whose SKUs disagree on even one of them
-- splits into several rows, and each row gets its own MAX. The
-- dedupe is defeated by its own GROUP BY.
--
-- These four queries measure that, they do not assume it.
-- ============================================================


-- ── 1. How far does a single group fan out? ──────────────────
-- If every group_number resolves to exactly one dimension
-- combination, the extra columns are harmless and the theory is
-- wrong. Any count above 1 is a group being credited more than
-- once on the same day.
SELECT
  combos_per_group,
  COUNT(*) AS groups_at_this_fanout
FROM (
  SELECT d.group_number,
         COUNT(DISTINCT CONCAT_WS('|',
           d.collection, d.base_finish, d.size_nominal, d.theme,
           d.vanity_type, d.hardware, d.top_finish, d.freepower,
           d.sinks, d.released)) AS combos_per_group
  FROM jmv_dimensions d
  WHERE d.product_type IN ('Vanity','Cabinet','Top')
  GROUP BY d.group_number
) f
GROUP BY combos_per_group
ORDER BY combos_per_group;


-- ── 2. Which column is doing the splitting? ──────────────────
-- Named so the fix is targeted rather than a guess. A column with
-- many groups holding more than one distinct value is a column
-- that must come out of the GROUP BY.
SELECT 'collection'   AS col, COUNT(*) AS groups_with_multiple_values FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT collection)    > 1) x
UNION ALL SELECT 'base_finish',  COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT base_finish)  > 1) x
UNION ALL SELECT 'size_nominal', COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT size_nominal) > 1) x
UNION ALL SELECT 'theme',        COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT theme)        > 1) x
UNION ALL SELECT 'vanity_type',  COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT vanity_type)  > 1) x
UNION ALL SELECT 'hardware',     COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT hardware)     > 1) x
UNION ALL SELECT 'top_finish',   COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT top_finish)   > 1) x
UNION ALL SELECT 'freepower',    COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT freepower)    > 1) x
UNION ALL SELECT 'sinks',        COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT sinks)        > 1) x
UNION ALL SELECT 'released',     COUNT(*) FROM (SELECT group_number FROM jmv_dimensions WHERE product_type IN ('Vanity','Cabinet','Top') GROUP BY group_number HAVING COUNT(DISTINCT released)     > 1) x
ORDER BY groups_with_multiple_values DESC;


-- ── 3. The size of the inflation, in the numbers on the page ──
-- Same 90-day window, same product types, three groupings:
--   validated  = MAX per (date, group)            — the floor
--   as_shipped = MAX per (date, group, 11 cols)   — what the page does
--   raw        = no dedupe at all                 — the ceiling
-- as_shipped should equal 7,414 if the dedupe is intact. Anything
-- higher is the inflation, and the gap to raw says how much of the
-- original double-count the dedupe is still catching.
SELECT 'validated (date, group)'      AS method, SUM(u) AS total_units FROM (
  SELECT MAX(m.demand_min) AS u
  FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1 AND m.demand_min > 0
    AND d.product_type IN ('Vanity','Cabinet','Top')
    AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
  GROUP BY m.movement_date, d.group_number) a
UNION ALL
SELECT 'as shipped (date, group, 11 cols)', SUM(u) FROM (
  SELECT MAX(m.demand_min) AS u
  FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1 AND m.demand_min > 0
    AND d.product_type IN ('Vanity','Cabinet','Top')
    AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
  GROUP BY m.movement_date, d.group_number, d.collection, d.base_finish,
           d.size_nominal, d.theme, d.vanity_type, d.hardware,
           d.top_finish, d.freepower, d.sinks, d.released) b
UNION ALL
SELECT 'raw (no dedupe)', SUM(m.demand_min)
  FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
  WHERE m.is_valid = 1 AND m.demand_min > 0
    AND d.product_type IN ('Vanity','Cabinet','Top')
    AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY);


-- ── 4. Does the ranking change, or only the magnitude? ────────
-- This is the question that decides how urgent the fix is. If the
-- order of finishes is the same either way, the page is telling
-- the truth about WHICH finishes lead and lying only about by how
-- much. If the order changes, the page is making a false claim
-- about the marketplace and the panel should come down until it is
-- fixed.
SELECT
  COALESCE(v.finish, s.finish)          AS finish,
  v.units                               AS validated_units,
  s.units                               AS as_shipped_units,
  ROUND(s.units / NULLIF(v.units,0), 2) AS inflation_x,
  v.rnk                                 AS validated_rank,
  s.rnk                                 AS as_shipped_rank
FROM (
  SELECT finish, units, RANK() OVER (ORDER BY units DESC) AS rnk FROM (
    SELECT d.base_finish AS finish, SUM(g.u) AS units FROM (
      SELECT m.movement_date, d2.group_number, MAX(m.demand_min) AS u
      FROM jmv_daily_movement m JOIN jmv_dimensions d2 ON d2.sku = m.sku
      WHERE m.is_valid = 1 AND m.demand_min > 0
        AND d2.product_type IN ('Vanity','Cabinet','Top')
        AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
      GROUP BY m.movement_date, d2.group_number) g
    JOIN jmv_dimensions d ON d.group_number = g.group_number
    WHERE d.base_finish IS NOT NULL AND d.base_finish <> ''
    GROUP BY d.base_finish) t
) v
LEFT JOIN (
  SELECT finish, units, RANK() OVER (ORDER BY units DESC) AS rnk FROM (
    SELECT gd.base_finish AS finish, SUM(gd.grp_max) AS units FROM (
      SELECT m.movement_date, d.group_number, d.base_finish,
             MAX(m.demand_min) AS grp_max
      FROM jmv_daily_movement m JOIN jmv_dimensions d ON d.sku = m.sku
      WHERE m.is_valid = 1 AND m.demand_min > 0
        AND d.product_type IN ('Vanity','Cabinet','Top')
        AND m.movement_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
      GROUP BY m.movement_date, d.group_number, d.collection, d.base_finish,
               d.size_nominal, d.theme, d.vanity_type, d.hardware,
               d.top_finish, d.freepower, d.sinks, d.released) gd
    WHERE gd.base_finish IS NOT NULL AND gd.base_finish <> ''
    GROUP BY gd.base_finish) t
) s ON s.finish = v.finish
ORDER BY s.rnk;
