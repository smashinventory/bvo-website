-- ════════════════════════════════════════════════════════════════════════
-- RETURNS + REFUNDS — the columns the code has always written and the
-- table has never had.
--
-- ⚠️ THIS IS A LIVE BUG, NOT A NEW FEATURE. returnsController.receive
-- writes condition_on_receipt and returnsController.resolve writes
-- vendor_claim_filed / vendor_claim_number. None of the three exist, so
-- MySQL rejects the UPDATE and the catch block returns a generic
-- "Server error". Reported from production 2026-12-14 on order 33
-- (RET-20261214-6513) when Mark Received failed.
--
-- Resolve is broken the same way, one step later — at exactly the point
-- where a full refund gets recorded. Both halves of the returns workflow
-- were written in code; only the first half of the schema was ever created.
--
-- Also adds the refund-tracking columns on `orders`, which has NO refund
-- columns at all today: payment_status carries a comment naming 'refunded'
-- and 'partially_refunded' as values, but nothing records how much came
-- back, when, or under which Stripe refund id.
--
-- SAFE ON A LIVE SITE. Every column is nullable or has a zero default.
-- Nothing is refunded, nothing changes status. Adding columns to InnoDB is
-- an in-place ALTER in MariaDB 10.x — the tables are not rewritten.
--
-- Run in phpMyAdmin step by step. Step 1 is a read.
-- ════════════════════════════════════════════════════════════════════════

-- ── STEP 1 — BEFORE. What is actually missing? ──────────────────────────
-- Expect 0 rows. Any row that comes back already exists — remove that
-- column from the matching ALTER below before running it.
SELECT TABLE_NAME, COLUMN_NAME
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND (
     (TABLE_NAME = 'order_returns' AND COLUMN_NAME IN
        ('condition_on_receipt','vendor_claim_filed','vendor_claim_number',
         'refund_id','refunded_at'))
     OR
     (TABLE_NAME = 'orders' AND COLUMN_NAME IN
        ('refunded_total','refunded_at','last_refund_id'))
   );


-- ── STEP 2 — order_returns ──────────────────────────────────────────────
--
-- ⚠️ condition_on_receipt IS A VARCHAR, NOT AN ENUM, AND THAT IS
-- DELIBERATE. MySQL in non-strict mode stores an EMPTY STRING for an
-- out-of-range ENUM rather than rejecting the write — the defect behind
-- orders.ship_address_type and the ENUM notes in OPEN_ITEMS. The existing
-- `status` and `resolution` columns on this table ARE enums, which is how
-- they will behave if a bad value ever reaches them.
--
-- The allow-list already lives in application code:
--   returnsController.receive -> VALID = good | minor_damage |
--                                major_damage | missing_parts
-- and it rejects with a 400 before the query. That is the real control; a
-- column type that silently writes '' would add nothing.
ALTER TABLE order_returns
  ADD COLUMN condition_on_receipt VARCHAR(32) NULL DEFAULT NULL
      COMMENT 'good | minor_damage | major_damage | missing_parts. Validated in returnsController, NOT an ENUM',
  ADD COLUMN vendor_claim_filed   TINYINT(1) NOT NULL DEFAULT 0
      COMMENT 'Did we file a damage/shortage claim with JMV or the carrier',
  ADD COLUMN vendor_claim_number  VARCHAR(100) NULL DEFAULT NULL,
  -- The Stripe refund this return produced, so the return row and the money
  -- are connected. Without it the refund_amount column records an INTENTION
  -- with nothing proving it was ever paid out.
  ADD COLUMN refund_id            VARCHAR(64) NULL DEFAULT NULL
      COMMENT 'Stripe refund id (re_...) issued for this return',
  ADD COLUMN refunded_at          DATETIME NULL DEFAULT NULL;


-- ── STEP 3 — orders ─────────────────────────────────────────────────────
--
-- ⚠️ refunded_total IS CUMULATIVE, NOT THE LAST REFUND. Partial refunds
-- can happen more than once on one order, and the question that gets asked
-- is "how much of this order came back", not "what was the most recent
-- one". A column holding only the latest amount reads correctly after a
-- single refund and understates every multi-refund order, silently, in
-- whichever report touches it.
ALTER TABLE orders
  ADD COLUMN refunded_total  DECIMAL(10,2) NOT NULL DEFAULT 0.00
      COMMENT 'CUMULATIVE amount refunded on this order, not the last refund',
  ADD COLUMN refunded_at     DATETIME NULL DEFAULT NULL
      COMMENT 'When the MOST RECENT refund was issued',
  ADD COLUMN last_refund_id  VARCHAR(64) NULL DEFAULT NULL
      COMMENT 'Stripe refund id (re_...) of the most recent refund';


-- ── STEP 4 — AFTER. Verify. ─────────────────────────────────────────────
-- Expect 8 rows.
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND (
     (TABLE_NAME = 'order_returns' AND COLUMN_NAME IN
        ('condition_on_receipt','vendor_claim_filed','vendor_claim_number',
         'refund_id','refunded_at'))
     OR
     (TABLE_NAME = 'orders' AND COLUMN_NAME IN
        ('refunded_total','refunded_at','last_refund_id'))
   )
 ORDER BY TABLE_NAME, ORDINAL_POSITION;

-- ⚠️ MUST BE 0. This migration adds columns; it must not refund anything.
SELECT COUNT(*) AS orders_showing_a_refund
  FROM orders WHERE refunded_total > 0;

-- The return that triggered this. After the ALTER, Mark Received works.
SELECT id, return_number, status, condition_on_receipt, resolution,
       refund_amount, refund_id
  FROM order_returns
 WHERE return_number = 'RET-20261214-6513';


-- ── ROLLBACK — commented out. ───────────────────────────────────────────
-- ⚠️ DROPPING refunded_total DESTROYS THE RECORD OF MONEY RETURNED TO
-- CUSTOMERS. Stripe still holds the truth, but BVO's copy is gone and the
-- revenue figures that net off refunds would silently over-report. Export
-- both tables before running this.
--
-- ALTER TABLE order_returns
--   DROP COLUMN condition_on_receipt, DROP COLUMN vendor_claim_filed,
--   DROP COLUMN vendor_claim_number,  DROP COLUMN refund_id,
--   DROP COLUMN refunded_at;
-- ALTER TABLE orders
--   DROP COLUMN refunded_total, DROP COLUMN refunded_at,
--   DROP COLUMN last_refund_id;
