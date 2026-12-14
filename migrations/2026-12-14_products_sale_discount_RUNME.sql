-- ════════════════════════════════════════════════════════════════════════
-- WORKSTREAM 1 — true per-SKU sale (MegaSale)
--
-- Adds the markdown as a RULE held against products.price, never as a stored
-- sale price. The James Martin nightly feed overwrites `price`; a stored
-- sale_price would be correct the day it was typed and silently wrong the
-- next time JMV moved the underlying cost. See src/config/saleDiscount.js
-- for the reasoning and for the only code that reads these columns.
--
-- SAFE TO RUN ON A LIVE SITE. Every column is nullable with no default, so
-- all 6,000+ existing rows land with sale_discount_type = NULL, which
-- saleDiscount.resolve() reads as "not on sale". Nothing is marked down by
-- running this. Adding columns to InnoDB is an in-place ALTER in MariaDB
-- 10.x, so the table is not rewritten and not locked for writes.
--
-- Run in phpMyAdmin, step by step. Step 1 is a read — run it first and keep
-- the output.
-- ════════════════════════════════════════════════════════════════════════

-- ── STEP 1 — BEFORE. Confirm none of these columns already exist. ────────
-- Expect: 0 rows. If any row comes back, STOP — a previous run got partway
-- through and step 2 must be edited to add only the missing columns.
SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND TABLE_NAME   = 'products'
   AND COLUMN_NAME IN ('sale_discount_type','sale_discount_value',
                       'sale_starts_at','sale_ends_at','sale_label');


-- ── STEP 2 — the five columns. ───────────────────────────────────────────
--
-- ⚠️ sale_discount_type IS A VARCHAR, NOT AN ENUM, AND THAT IS DELIBERATE.
-- MySQL/MariaDB in non-strict mode stores an EMPTY STRING for an
-- out-of-range ENUM instead of rejecting the write. That exact coercion has
-- bitten this codebase before (orders.ship_address_type, 2026-12; see the
-- ENUM notes in docs/00-start/OPEN_ITEMS.md). An ENUM here would buy no
-- real protection — it would silently write '' — while making every future
-- value change an ALTER on a 6,000-row table.
--
-- So the allow-list lives in application code, in exactly two places that a
-- gate holds to each other:
--   · src/config/saleDiscount.js ALLOWED_TYPES   (read path)
--   · adminController product save               (write path)
-- A row carrying anything else resolves to "no sale" rather than to a
-- wrong discount.
ALTER TABLE products
  ADD COLUMN sale_discount_type  VARCHAR(16)    NULL DEFAULT NULL
      COMMENT 'percent | amount. Validated in app code, NOT an ENUM - see saleDiscount.js',
  ADD COLUMN sale_discount_value DECIMAL(10,2)  NULL DEFAULT NULL
      COMMENT 'Percent (0-100) or dollar amount, per sale_discount_type',
  ADD COLUMN sale_starts_at      DATETIME       NULL DEFAULT NULL
      COMMENT 'NULL = already started',
  ADD COLUMN sale_ends_at        DATETIME       NULL DEFAULT NULL
      COMMENT 'NULL = runs until turned off',
  ADD COLUMN sale_label          VARCHAR(40)    NULL DEFAULT NULL
      COMMENT 'Badge text. NULL falls back to MegaSale';


-- ── STEP 3 — the index the Deals page needs. ─────────────────────────────
-- /collections/sale filters on type + value + both window bounds every time
-- it loads. Without an index that is a full scan of products on a page the
-- owner intends to promote.
--
-- Leading column is sale_discount_type because it is the most selective:
-- almost every row will be NULL, so the index immediately discards the
-- catalogue and leaves only the live sales to range-check on the dates.
ALTER TABLE products
  ADD INDEX idx_products_sale (sale_discount_type, sale_ends_at, sale_starts_at);


-- ── STEP 4 — AFTER. Verify. ──────────────────────────────────────────────
-- Expect: 5 rows, all IS_NULLABLE = YES, and on_sale_rows = 0.
-- ⚠️ on_sale_rows MUST be 0. Anything else means this migration marked
-- something down, which it is not supposed to be able to do.
SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND TABLE_NAME   = 'products'
   AND COLUMN_NAME IN ('sale_discount_type','sale_discount_value',
                       'sale_starts_at','sale_ends_at','sale_label')
 ORDER BY ORDINAL_POSITION;

SELECT COUNT(*) AS total_products,
       SUM(sale_discount_type IS NOT NULL) AS rows_with_a_type,
       SUM(sale_discount_type IN ('percent','amount')
           AND sale_discount_value > 0
           AND (sale_starts_at IS NULL OR sale_starts_at <= NOW())
           AND (sale_ends_at   IS NULL OR sale_ends_at   >= NOW())) AS on_sale_rows
  FROM products;


-- ── ROLLBACK — commented out on purpose. ─────────────────────────────────
-- ⚠️ THIS DESTROYS EVERY SALE RULE SET SINCE THE MIGRATION RAN. Dropping
-- the columns is not reversible and there is no backup table here, because
-- at the moment this runs there is nothing in them to back up. If sales have
-- been configured since, export them before running this.
--
-- ALTER TABLE products DROP INDEX idx_products_sale;
-- ALTER TABLE products
--   DROP COLUMN sale_discount_type,
--   DROP COLUMN sale_discount_value,
--   DROP COLUMN sale_starts_at,
--   DROP COLUMN sale_ends_at,
--   DROP COLUMN sale_label;
