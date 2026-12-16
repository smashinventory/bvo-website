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
-- ⚠️⚠️ RUN THIS STEP BY STEP IN THE SQL TAB. DO NOT USE phpMyAdmin IMPORT.
--
-- RAN 2026-12-16, and the first attempt FAILED in a way worth recording.
-- It was fed to Import while the tab's active database was still
-- `information_schema` (left over from an earlier INFORMATION_SCHEMA query —
-- the same context bug that produced #1109 on 2026-12-14). Every statement
-- therefore ran with information_schema as its default schema, and
-- `CREATE TABLE coupons` tried to create the table INSIDE information_schema:
--
--     #1044 - Access denied for user 'u222311468_Admin1'@'127.0.0.1'
--             to database 'information_schema'
--
-- phpMyAdmin showed "Import has been successfully finished, 6 queries
-- executed" AND that error, in the same response. Both were on screen at
-- once and they contradicted each other. NOTHING had been created.
--
-- ⚠️ VERIFICATION USES `SHOW` AND `COUNT(*)`, NOT INFORMATION_SCHEMA.
--
-- Be precise about why, because the obvious conclusion is the wrong one.
-- The #1044 above is about CREATING A TABLE IN information_schema, not
-- about reading it — eight other migrations in this folder query
-- INFORMATION_SCHEMA and have run here successfully. A replacement Step 1
-- written as a SELECT against INFORMATION_SCHEMA.TABLES did also come back
-- "Query failed" on 2026-12-16, but its error text was never read before
-- switching approach, so WHY it failed is unknown and is NOT a finding.
--
-- What SHOW buys is narrower and certain: it is scoped to the current
-- database by definition, so it cannot be silently answered by the wrong
-- schema the way a TABLE_SCHEMA = DATABASE() filter can when the session's
-- active database has drifted. That drift is the actual, twice-observed
-- failure mode (here, and #1109 on 2026-12-14). SHOW removes it.
--
-- ⚠️ CONFIRM THE DATABASE IS SELECTED FIRST. Click
-- u222311468_BVO_website in the sidebar and check the SQL tab header reads
-- "Run SQL query/queries on database u222311468_BVO_website" before running
-- anything below.
-- ════════════════════════════════════════════════════════════════════════

-- ── STEP 1 — BEFORE. Confirm neither table exists. ──────────────────────
-- Expect: 0 rows. (SHOW, not INFORMATION_SCHEMA — see the header.)
SHOW TABLES LIKE 'coupon%';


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
--
-- ⚠️ THIS QUERY IS ITS OWN PROOF. Every branch reads a real table, so it
-- can only return five rows if BOTH tables exist AND both orders columns
-- exist — a missing column makes the whole statement error rather than
-- quietly reporting zero. That is deliberate: the original Step 5 asked
-- INFORMATION_SCHEMA whether things existed, which on this host answers
-- nothing at all.
--
-- Expect exactly 5 rows. coupons_defined MUST be 0 — this migration creates
-- the mechanism, never a live code. orders_with_a_coupon_code and
-- orders_with_nonzero_discount MUST be 0, or the ALTER's defaults are wrong
-- and existing orders have been given a discount they never had.
--
-- Result when run 2026-12-16:
--   coupons_defined 0 | redemptions 0 | orders_total 13
--   orders_with_a_coupon_code 0 | orders_with_nonzero_discount 0
SELECT 'coupons_defined' AS check_name, CAST(COUNT(*) AS CHAR) AS value
  FROM coupons
UNION ALL
SELECT 'redemptions', CAST(COUNT(*) AS CHAR) FROM coupon_redemptions
UNION ALL
SELECT 'orders_total', CAST(COUNT(*) AS CHAR) FROM orders
UNION ALL
SELECT 'orders_with_a_coupon_code', CAST(COUNT(*) AS CHAR)
  FROM orders WHERE coupon_code IS NOT NULL
UNION ALL
SELECT 'orders_with_nonzero_discount', CAST(COUNT(*) AS CHAR)
  FROM orders WHERE coupon_discount <> 0;

-- And the column types, if you want them spelled out:
-- SHOW COLUMNS FROM orders LIKE 'coupon%';


-- ── ROLLBACK — commented out. ───────────────────────────────────────────
-- ⚠️ ORDER MATTERS: redemptions holds a foreign key into coupons, so it
-- goes first. Dropping these destroys the record of every discount given,
-- which the ledger will not match. Export both first.
--
-- DROP TABLE coupon_redemptions;
-- DROP TABLE coupons;
-- ALTER TABLE orders DROP COLUMN coupon_code, DROP COLUMN coupon_discount;
