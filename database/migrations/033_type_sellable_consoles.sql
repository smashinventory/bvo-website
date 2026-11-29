-- ╔══════════════════════════════════════════════════════════════════════╗
-- ║  ⛔ DO NOT RUN. THIS MIGRATION IS WRONG. Held 2026-11-28.            ║
-- ╚══════════════════════════════════════════════════════════════════════╝
--
-- It was written from the 2022 JM Etail spreadsheet in the repo, because
-- the phpMyAdmin session kept dropping and the live split could not be
-- read. A dry run against the real data on 2026-11-28 showed the shape is
-- nothing like the 2022 file:
--
--   WHAT THIS FILE ASSUMES        WHAT IS ACTUALLY THERE (172 rows)
--   155 consoles                   66  Sample        $10 each   <- biggest
--                                  28  Console       $719-1,922
--                                  23  OTHER, unmatched  $724-1,485
--                                  22  Drawer Unit   $599-1,144
--                                  21  Wall Bracket  $172-807
--                                   5  Stainless base
--                                   4  Accessory
--                                   2  Storage
--                                   1  named "Vanity"  $1,308
--
-- Run as written it would type 28 consoles correctly and silently leave
-- 144 products untouched, while the commit message claimed 172 were fixed.
--
-- THE REAL LEAD IS THE SAMPLES. 66 ten-dollar chips with no product_type,
-- when the importer already has sample mapping — and a word-order bug in
-- exactly that mapping ('Sample - Wood' vs 'Wood Sample') is already
-- documented in importJamesMartinFeed.js as having mis-filed 66 samples
-- once before. Same number. Look there first.
--
-- NOT YET ANSWERED, and each needs one query against live data:
--   1. why 66 samples are untyped when CATEGORY_TYPE_MAP covers samples
--   2. what the 23 "OTHER" rows at $724-1,485 actually are
--   3. whether the 1 row named "Vanity" at $1,308 is a real vanity that
--      the importer's vanity branch missed
--
-- The importer change in 4aba71e is unaffected and safe: it only types
-- genuine console rows on future imports. Only this backfill is wrong.
--
-- Fix it or delete it. Do not run it.
--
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
