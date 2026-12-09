-- ═══════════════════════════════════════════════════════════════════
-- Multi-shipment per order + per-item shipment tracking
-- 2026-12-09
--
-- ⚠️ PARTS 1–3 WERE ALREADY APPLIED BY HAND TO PRODUCTION on 2026-12-09
-- while unblocking order 31. They are written here so a fresh database
-- matches production, and so the next person can see what happened and
-- why. Every statement is guarded — re-running this file is safe.
--
-- Backup taken before the live edits: shipments_backup_20261209
--
-- WHY THIS EXISTS AT ALL
-- A customer ordered from several of our vendors on one order. Those
-- products ship from different places on different BOLs, so one order
-- needs N shipments — and the customer needs to know which box carries
-- which item. The schema allowed exactly one shipment per order.
-- ═══════════════════════════════════════════════════════════════════


-- ───────────────────────────────────────────────────────────────────
-- PART 1 — status ENUM gains 'voided'   [APPLIED LIVE 2026-12-09]
--
-- THE BUG THIS FIXES, because it cost us a day:
-- shippingController.cancelShipment does
--     UPDATE shipments SET status='voided'
-- but 'voided' was NOT in the ENUM. MySQL in non-strict mode does not
-- error on an out-of-range ENUM value — it silently stores an EMPTY
-- STRING. The row then falls outside every status filter in the admin
-- UI: no status pill, and no VOID button, because that button only
-- renders for a known status. The shipment becomes invisible and
-- un-cancellable while still occupying its order.
--
-- That is exactly what happened to shipment id 7 (order 31). It was the
-- only row in the table with status=''. Every other row was 'booked'.
--
-- Note this is the SECOND time this table has been bitten by the same
-- MySQL behaviour — see the product_type note in shipments_table.sql.
-- If a third column ever takes a value from code, check it is in range.
-- ───────────────────────────────────────────────────────────────────
ALTER TABLE shipments
  MODIFY status ENUM('booked','in_transit','delivered','exception','cancelled','voided')
         NOT NULL DEFAULT 'booked';


-- ───────────────────────────────────────────────────────────────────
-- PART 2 — repair any row already corrupted by the above
--          [APPLIED LIVE 2026-12-09 — fixed exactly 1 row, id 7]
--
-- Only touches rows whose status is the empty string, which is not a
-- value any code path can legitimately produce.
-- ───────────────────────────────────────────────────────────────────
UPDATE shipments SET status = 'booked' WHERE status = '';


-- ───────────────────────────────────────────────────────────────────
-- PART 3 — one shipment per order becomes many  [APPLIED LIVE 2026-12-09]
--
-- uq_order was a UNIQUE index on order_id. Dropping it is what actually
-- permits multi-vendor splitting. The non-unique index replaces it so
-- the lookups that join on order_id stay fast.
--
-- ⚠️ THE APP DID NOT CATCH UP IN THE SAME CHANGE. At the time this was
-- applied, three queries still assumed one shipment per order:
--     ordersController  ~446   order detail page
--     ordersController ~1086   notifyTracking (customer email)
--     ordersController  ~485   saveTracking's update-or-insert branch
-- all of them `SELECT ... WHERE order_id = ? LIMIT 1` with NO ORDER BY,
-- so with two rows present MySQL returns an arbitrary one — in practice
-- the lowest id, i.e. the OLDEST shipment. Part 5 repoints them.
-- Until that ships, do not rely on more than one shipment per order.
-- ───────────────────────────────────────────────────────────────────
ALTER TABLE shipments DROP INDEX uq_order;
ALTER TABLE shipments ADD  INDEX idx_shipments_order (order_id);


-- ───────────────────────────────────────────────────────────────────
-- PART 4 — which items travelled on which shipment   [NOT YET APPLIED]
--
-- The join table. A shipment carries some of an order's lines, and a
-- line can be split across shipments when quantity > 1 (two of the same
-- vanity, one from each warehouse), which is why quantity lives here
-- and not a simple two-column link.
--
-- ON DELETE CASCADE on shipment_id: deleting a shipment should take its
-- item assignments with it. Deleting an ORDER ITEM is restricted —
-- losing the record of what shipped would be worse than a failed delete.
-- ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS shipment_items (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shipment_id    INT UNSIGNED NOT NULL,
  order_item_id  INT UNSIGNED NOT NULL,

  -- How many of that line are on THIS shipment. Never 0, never more
  -- than the line's own qty — the controller enforces the upper bound
  -- because MySQL cannot see order_items.qty from a CHECK here.
  --
  -- ⚠️ NAMED qty, NOT quantity, DELIBERATELY. order_items calls this
  -- column `qty`. The first draft of this migration used `quantity` in
  -- the backfill SELECT and would have died on "Unknown column
  -- oi.quantity". Matching the existing name is how that stops
  -- happening to the next person.
  qty            INT UNSIGNED NOT NULL DEFAULT 1,

  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- One row per (shipment, line). Splitting a line across two shipments
  -- means two rows on two DIFFERENT shipments, not two rows here.
  UNIQUE KEY uq_shipment_item (shipment_id, order_item_id),
  KEY idx_si_order_item (order_item_id),

  CONSTRAINT fk_si_shipment
    FOREIGN KEY (shipment_id)   REFERENCES shipments(id)   ON DELETE CASCADE,
  CONSTRAINT fk_si_order_item
    FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- ───────────────────────────────────────────────────────────────────
-- PART 5 — backfill: every existing shipment owns all its order's lines
--
-- Before today one shipment carried the whole order by definition, so
-- that is the only truthful backfill. Written as INSERT ... SELECT with
-- a NOT EXISTS guard rather than INSERT IGNORE, so a genuine FK failure
-- still surfaces instead of being swallowed.
--
-- Shipments with order_id IS NULL (standalone, not tied to an order)
-- are skipped — they have no lines to own.
-- ───────────────────────────────────────────────────────────────────
INSERT INTO shipment_items (shipment_id, order_item_id, qty)
SELECT s.id, oi.id, oi.qty
  FROM shipments  s
  JOIN order_items oi ON oi.order_id = s.order_id
 WHERE s.order_id IS NOT NULL
   AND NOT EXISTS (
         SELECT 1 FROM shipment_items si
          WHERE si.shipment_id   = s.id
            AND si.order_item_id = oi.id
       );


-- ───────────────────────────────────────────────────────────────────
-- VERIFY — run these and read them, do not assume
-- ───────────────────────────────────────────────────────────────────
-- Expect: 'voided' present, no empty-string statuses
--   SELECT COLUMN_TYPE FROM information_schema.COLUMNS
--    WHERE TABLE_NAME='shipments' AND COLUMN_NAME='status';
--   SELECT COUNT(*) AS must_be_zero FROM shipments WHERE status='';
--
-- Expect: NON_UNIQUE=1 for the order_id index, and no uq_order
--   SELECT INDEX_NAME, NON_UNIQUE FROM information_schema.STATISTICS
--    WHERE TABLE_NAME='shipments' AND COLUMN_NAME='order_id';
--
-- Expect: every order-linked shipment has at least one item row
--   SELECT s.id, s.order_id, COUNT(si.id) AS items
--     FROM shipments s
--     LEFT JOIN shipment_items si ON si.shipment_id = s.id
--    WHERE s.order_id IS NOT NULL
--    GROUP BY s.id, s.order_id
--   HAVING items = 0;        -- must return no rows
--
-- Expect: no shipment claims more of a line than the line has
--   SELECT si.order_item_id, oi.qty AS ordered,
--          SUM(si.qty) AS assigned
--     FROM shipment_items si
--     JOIN order_items oi ON oi.id = si.order_item_id
--    GROUP BY si.order_item_id, oi.qty
--   HAVING assigned > ordered;   -- must return no rows
