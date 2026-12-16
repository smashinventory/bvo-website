-- ════════════════════════════════════════════════════════════════════════
-- WORKSTREAM 3 — coupon codes
--
-- Two tables. `coupons` is the definition; `coupon_redemptions` is the
-- record of money actually given away.
--
-- ⚠️ THE REDEMPTION TABLE IS NOT OPTIONAL BOOKKEEPING. Without it:
--   · max_uses_total and max_uses_per_customer cannot be enforced at all,
--     so every limit on every coupon is decorative;
--   · campaign_name earns nothing — "did that campaign work" has no answer;
--   · and there is no record of what a given order was discounted by, so a
--     refund has to guess.
-- It is created in the same migration as `coupons` for exactly that reason.
--
-- SAFE ON A LIVE SITE. Two new tables, nothing altered, nothing dropped.
-- No existing row is touched and no price changes until a code is created
-- AND set to 'active' AND typed by a customer.
--
-- Run in phpMyAdmin step by step. Step 1 is a read.
-- ════════════════════════════════════════════════════════════════════════

-- ── STEP 1 — BEFORE. Confirm neither table exists. ──────────────────────
-- Expect: 0 rows.
SELECT TABLE_NAME
  FROM INFORMATION_SCHEMA.TABLES
 WHERE TABLE_SCHEMA = DATABASE()
   AND TABLE_NAME IN ('coupons', 'coupon_redemptions');


-- ── STEP 2 — coupons ────────────────────────────────────────────────────
--
-- ⚠️ discount_type AND status ARE VARCHARs, NOT ENUMs, for the reason
-- recorded on products.sale_discount_type: MySQL in non-strict mode stores
-- an EMPTY STRING for an out-of-range ENUM rather than rejecting the write.
-- An ENUM buys nothing here — it would write '' just as silently — while
-- making every new status an ALTER. The allow-lists live in
-- src/config/couponRules.js (ALLOWED_TYPES, SPENDABLE) and in the admin
-- write path, and a gate holds the two to each other. A row carrying
-- anything else is NOT SPENDABLE, which is the safe direction.
CREATE TABLE coupons (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,

  -- ⚠️ UNIQUE, AND STORED UPPERCASE. couponRules.normalize() uppercases and
  -- trims before every comparison; the column must hold the same form or a
  -- customer who pastes "save10 " is told their code does not exist. The
  -- admin write path uppercases on save.
  code                  VARCHAR(40)   NOT NULL,

  campaign_name         VARCHAR(120)  NULL DEFAULT NULL
                        COMMENT 'What this code belongs to. Reporting groups on it',
  notes                 TEXT          NULL DEFAULT NULL
                        COMMENT 'Internal only. Never shown to a customer',

  discount_type         VARCHAR(16)   NOT NULL
                        COMMENT 'percent | amount. Validated in app code, NOT an ENUM',
  discount_value        DECIMAL(10,2) NOT NULL,

  starts_at             DATETIME      NULL DEFAULT NULL COMMENT 'NULL = live now',
  ends_at               DATETIME      NULL DEFAULT NULL COMMENT 'NULL = until paused',

  -- draft | active | paused | expired. Only 'active' spends.
  -- ⚠️ ROWS ARE NEVER DELETED. A redemption points here, and a campaign
  -- post-mortem a year later needs the definition to still exist. Retire a
  -- code by setting status, not by DELETE.
  status                VARCHAR(16)   NOT NULL DEFAULT 'draft',

  min_subtotal          DECIMAL(10,2) NULL DEFAULT NULL
                        COMMENT 'Measured against the WHOLE cart subtotal, not the coupon-eligible slice',
  max_uses_total        INT UNSIGNED  NULL DEFAULT NULL COMMENT 'NULL = unlimited',
  max_uses_per_customer INT UNSIGNED  NULL DEFAULT NULL COMMENT 'NULL = unlimited',

  -- Default TRUE, deliberately. A coupon that forgets to say so must not
  -- accidentally stack on a markdown — owner decision 2026-12-14.
  excludes_sale_items   TINYINT(1)    NOT NULL DEFAULT 1,

  created_at            DATETIME      NOT NULL DEFAULT current_timestamp(),
  created_by            VARCHAR(100)  NULL DEFAULT NULL,
  updated_at            DATETIME      NULL DEFAULT NULL ON UPDATE current_timestamp(),

  PRIMARY KEY (id),
  UNIQUE KEY uq_coupon_code (code),
  -- The lookup every checkout does: code first, then "is it live".
  KEY idx_coupon_status (status, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ── STEP 3 — coupon_redemptions ─────────────────────────────────────────
--
-- ⚠️ WRITTEN ONLY WHEN PAYMENT SUCCEEDS, never when a code is typed. A row
-- here means money was actually given away. Counting attempts would exhaust
-- max_uses_total on abandoned carts and lock out the customers who
-- completed.
CREATE TABLE coupon_redemptions (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  coupon_id        INT UNSIGNED NOT NULL,
  order_id         INT UNSIGNED NOT NULL,

  -- NULL for a guest. The per-customer limit can only be enforced for a
  -- known customer; that is a real limitation and it is better recorded
  -- here than discovered later.
  customer_id      INT UNSIGNED NULL DEFAULT NULL,

  -- ⚠️ THE CODE AS TYPED, COPIED NOT JOINED. If the coupon row is later
  -- renamed, this still says what the customer actually used.
  code_used        VARCHAR(40)   NOT NULL,
  discount_applied DECIMAL(10,2) NOT NULL,

  -- What the customer gave up to take this code. 0 for most; non-zero when
  -- a tier customer's coupon beat their tier rate. Recorded so "where did
  -- my trade discount go" has an answer in the data.
  tier_forgone     DECIMAL(10,2) NOT NULL DEFAULT 0.00,

  redeemed_at      DATETIME      NOT NULL DEFAULT current_timestamp(),

  PRIMARY KEY (id),
  -- ⚠️ ONE REDEMPTION PER ORDER. A webhook that fires twice, or an admin
  -- who re-runs a settlement, must not double-count a coupon against its
  -- own limit. The unique key makes that impossible at the database rather
  -- than hoping the application never retries.
  UNIQUE KEY uq_redemption_order (order_id),
  KEY idx_redemption_coupon (coupon_id),
  KEY idx_redemption_customer (customer_id),
  CONSTRAINT fk_redemption_coupon FOREIGN KEY (coupon_id)
    REFERENCES coupons (id) ON DELETE RESTRICT,
  CONSTRAINT fk_redemption_order FOREIGN KEY (order_id)
    REFERENCES orders (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ── STEP 4 — the order needs to remember its coupon ─────────────────────
-- Denormalised on purpose: an order summary, a receipt and a refund all
-- need the discount without joining, and the amount must survive the coupon
-- row being paused or edited afterwards.
ALTER TABLE orders
  ADD COLUMN coupon_code     VARCHAR(40)   NULL DEFAULT NULL
      COMMENT 'The code as typed, at the time of order',
  ADD COLUMN coupon_discount DECIMAL(10,2) NOT NULL DEFAULT 0.00
      COMMENT 'What the coupon took off this order';


-- ── STEP 5 — AFTER. Verify. ─────────────────────────────────────────────
-- Expect 2 table rows and 2 column rows. coupons_defined MUST be 0 — this
-- migration creates the mechanism, never a live code.
SELECT 'TABLE' AS kind, TABLE_NAME AS name, ENGINE AS detail
  FROM INFORMATION_SCHEMA.TABLES
 WHERE TABLE_SCHEMA = DATABASE()
   AND TABLE_NAME IN ('coupons','coupon_redemptions')
UNION ALL
SELECT 'COLUMN', COLUMN_NAME, COLUMN_TYPE
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders'
   AND COLUMN_NAME IN ('coupon_code','coupon_discount')
UNION ALL
SELECT 'CHECK', 'coupons_defined', CAST(COUNT(*) AS CHAR) FROM coupons
UNION ALL
SELECT 'CHECK', 'redemptions', CAST(COUNT(*) AS CHAR) FROM coupon_redemptions;


-- ── ROLLBACK — commented out. ───────────────────────────────────────────
-- ⚠️ ORDER MATTERS: redemptions holds a foreign key into coupons, so it
-- goes first. Dropping these destroys the record of every discount given,
-- which the ledger will not match. Export both first.
--
-- DROP TABLE coupon_redemptions;
-- DROP TABLE coupons;
-- ALTER TABLE orders DROP COLUMN coupon_code, DROP COLUMN coupon_discount;
