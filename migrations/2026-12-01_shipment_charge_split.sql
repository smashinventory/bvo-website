-- ═══════════════════════════════════════════════════════════════════
-- shipments: record the freight / insurance split, not just the total
-- Run once against the BVO production database.
-- ═══════════════════════════════════════════════════════════════════
--
-- WHY. total_charge holds what the carrier bills — freight plus any
-- surcharge. Correct, and not decomposable after the fact. We have seen
-- exactly one data point ($3,304.55 declared -> $35.00 insurance), which
-- is consistent with BOTH a flat fee and a ~1.06% rate. If it is a rate,
-- subtracting a remembered $35 from a stored total gives a wrong freight
-- figure on every shipment with a different declared value.
--
-- These columns are how we find out which it is.
--
-- The booking endpoint has been SENDING freightCharge, insuranceCharge and
-- insured since 2026-11-30 (commit 551c17b); they were accepted and
-- dropped because there was nowhere to put them. This is that nowhere.
--
-- ── SAFETY ─────────────────────────────────────────────────────────
-- Three NULLABLE columns appended to the end of the table. On MySQL 8
-- that is an INSTANT operation: no table rebuild, no lock, no downtime.
-- Existing rows get NULL, which is the honest value — "not recorded",
-- distinct from a zero that would claim the shipment carried no
-- insurance. Nothing reads these columns until the matching code ships,
-- so running this early is safe and running it late only loses data.
--
-- ⚠️ ALSO UPDATE migrations/shipments_table.sql. That file is the
-- canonical CREATE and it has drifted from production before: it
-- declared status as VARCHAR(30) when production had an ENUM, and a
-- value outside the ENUM was stored as an empty string, dropping a
-- shipment out of every status filter and out of the UI. Two sources of
-- truth that disagree is how that happened. The companion edit is in the
-- same commit as this file.
--
-- ROLLBACK:
--   ALTER TABLE shipments
--     DROP COLUMN freight_charge,
--     DROP COLUMN insurance_charge,
--     DROP COLUMN insured;
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE shipments
  ADD COLUMN freight_charge   DECIMAL(10,2) NULL
    COMMENT 'Carrier rate alone, excluding surcharges. NULL = not recorded (pre-2026-12-01).',
  ADD COLUMN insurance_charge DECIMAL(10,2) NULL
    COMMENT 'Cargo insurance from the booked WWEX offer. NULL = not recorded; 0.00 = none charged.',
  ADD COLUMN insured          TINYINT(1)    NULL
    COMMENT 'Which quote the operator accepted. NULL = not recorded, 0 = uninsured, 1 = insured.';

-- Verify (expect three rows):
--   SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
--     FROM information_schema.COLUMNS
--    WHERE TABLE_SCHEMA = DATABASE()
--      AND TABLE_NAME   = 'shipments'
--      AND COLUMN_NAME IN ('freight_charge','insurance_charge','insured');
--
-- Once a few insured shipments exist, this answers the open question —
-- flat fee or percentage:
--   SELECT declared_value_is_not_stored_yet AS note,
--          insurance_charge, COUNT(*) AS n
--     FROM shipments
--    WHERE insured = 1
--    GROUP BY insurance_charge;
-- (If every insured shipment shows the same insurance_charge regardless of
--  value, it is flat. If it varies, it is a rate — and the declared value
--  itself then becomes worth storing too.)
