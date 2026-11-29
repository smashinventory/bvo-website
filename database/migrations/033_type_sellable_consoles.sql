-- ════════════════════════════════════════════════════════════════════════
-- 033_type_sellable_consoles.sql
--
-- Give a product_type to the SELLABLE products that never had one, so they
-- reach the collection grid, the Product Type filter, the width facets and
-- the Google Merchant Center feed.
--
-- WHY THESE ROWS HAVE NO TYPE
-- importJamesMartinFeed.js deliberately left console vanities untyped
-- ("grouped by model card later"). models/Product.js recorded the cost as
-- "~28 products" hidden from the grid. The real number is 172, and
-- `product_type IS NOT NULL` gates four things, not one — including
-- feedController.buildItems. So 172 priced James Martin products, up to
-- $1,922, were absent from Google Shopping. Google crawled 171 of them off
-- the website instead, where they arrive with no shipping weight and flag
-- as broken. The Merchant Center "171 missing shipping_weight" issue was
-- never about weight.
--
-- ⚠️ SELLABLE ONLY. Owner's instruction, 2026-11-28. Components stay NULL
-- and stay hidden, because putting them in the vanity grid is the
-- Bellshire-drawer-unit problem that requireProductType exists to prevent:
--     Console Base      — a stainless base, not a vanity
--     Floating Console  — JM'S LABEL LIES: these are WALL BRACKETS
--     Sink              — a component
--     (blank)           — 6 rows with no vendor type at all; no basis to
--                         guess, so they are reported, never assigned
--
-- MATCHES THE IMPORTER. The same rules now live in
-- importJamesMartinFeed.js, so a re-import produces these values and does
-- not undo this. If you change one, change both — gate_sellable_types.js
-- asserts they agree.
--
-- RE-RUNNABLE. Every statement is restricted to product_type IS NULL / '',
-- so running it twice changes nothing the second time, and it can never
-- overwrite a type somebody set by hand.
-- ════════════════════════════════════════════════════════════════════════

-- Console vanities → Single / Double by NAME.
-- Name, not sink_count: JM sets sink_count = 0 on console rows, exactly as
-- it does on cabinet-only rows, which is why the cabinet branch of the
-- importer reads the name too.
UPDATE products
   SET product_type = 'Double Sink Console'
 WHERE is_active = 1
   AND (product_type IS NULL OR product_type = '')
   AND brand = 'James Martin Vanities'
   AND name REGEXP 'Console'
   AND name REGEXP '[Dd]ouble'
   AND name NOT REGEXP 'Wall Bracket|Stainless Steel';

UPDATE products
   SET product_type = 'Single Sink Console'
 WHERE is_active = 1
   AND (product_type IS NULL OR product_type = '')
   AND brand = 'James Martin Vanities'
   AND name REGEXP 'Console'
   AND name NOT REGEXP 'Wall Bracket|Stainless Steel';

-- The three sellable one-offs.
UPDATE products
   SET product_type = 'Pedestal Sink'
 WHERE is_active = 1
   AND (product_type IS NULL OR product_type = '')
   AND name REGEXP 'Pedestal';

UPDATE products
   SET product_type = 'Storage Cabinet', category_id = 6
 WHERE is_active = 1
   AND (product_type IS NULL OR product_type = '')
   AND name REGEXP 'Etagere';

UPDATE products
   SET product_type = 'Medicine Cabinet', category_id = 2
 WHERE is_active = 1
   AND (product_type IS NULL OR product_type = '')
   AND name REGEXP 'Medicine Cabinet';

-- ── WHAT IS LEFT, ON PURPOSE ────────────────────────────────────────────
-- Run this after the updates. Every remaining row should be a component or
-- a blank-type row. If a VANITY appears here, the console patterns above
-- missed it and the exclusions need re-reading before anything else ships.
--
--   SELECT sku, name, price
--     FROM products
--    WHERE is_active = 1 AND (product_type IS NULL OR product_type = '')
--    ORDER BY price DESC;
