/* ═══════════════════════════════════════════════════════════════════════════
   orderRag.js — the red/amber/green rule for an order, and nothing else.

   EXTRACTED FROM ordersController.js, 2026-11-28, AS A PROVABLE NO-OP.
   The function body below is byte-identical to the one it replaced; the
   equivalence was checked by running both against a generated matrix of
   statuses x ages x PO/shipment/return states before the original was
   deleted. See gates/gate_orders_visibility.js section 6.

   WHY IT MOVED (OPEN_ITEMS #407). gate_orders_visibility.js has to CALL
   this function rather than read it — the defect it exists for is that
   computeRag ignored order.status completely while looking entirely
   correct, and only calling it with a delivered order revealed that. But
   the only way to reach it was `require(ordersController)`, which pulls in
   config/database, which calls process.exit(1) when DB_PASS is absent. So
   the gate died at that line and its last and most important section never
   ran. A gate that cannot run is not gating.

   ⚠️ KEEP THIS FILE FREE OF DATABASE IMPORTS. That is the entire point of
   it. The rule is pure — an order row, a vendor PO, a shipment, a return,
   and the clock — and it must stay loadable by anything, including a gate
   with no credentials. If this ever needs a query, the query belongs in
   the caller and its result becomes an argument.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const { TERMINAL_ORDER_STATUSES } = require('../config/orderStatuses');

/**
 * Red / yellow / green for one order.
 * Pure: same inputs, same answer, no I/O.
 *
 * @param {object} order       needs .status and .created_at
 * @param {object|null} vendorPo
 * @param {object|null} shipment
 * @param {object|null} openReturn
 * @returns {'red'|'yellow'|'green'}
 */
function computeRag(order, vendorPo, shipment, openReturn) {
  const now      = Date.now();
  const created  = new Date(order.created_at).getTime();
  const hoursOld = (now - created) / 36e5;

  /* ⚠️ RETURNS ARE TESTED BEFORE THE TERMINAL CHECK, AND THE ORDER MATTERS.
     An open return lands on a DELIVERED order almost by definition — that
     is when a customer discovers a problem. Putting the terminal check
     first would make every return invisible the moment it mattered most. */
  if (openReturn && openReturn.status === 'requested' &&
      (now - new Date(openReturn.requested_at).getTime()) > 24 * 36e5) return 'red';

  /* ⚠️ A DECIDED ORDER IS NOT WORK, AND THIS FUNCTION USED TO IGNORE STATUS
     ENTIRELY.

     computeRag read the vendor PO, the shipment and the return, and never
     once looked at order.status. The very next rule — no vendor PO after
     four hours — is unconditional, so a DELIVERED order with no PO stayed
     red forever, and so did every CANCELLED one. On 2026-10-22 the owner's
     board read "6 Need Attention" across nine orders, of which two were
     cancelled and one delivered and paid. Nothing he did to an order could
     clear it, because nothing he did was an input.

     Compounded by the JM email PO path being retired (task #369): while
     nothing can create a vendor_purchase_orders row at all, EVERY order
     goes red four hours after it is placed. The strip was reporting a dead
     integration, not a workload — and a board that is always red is a
     board nobody reads, which is how the stranded orders stayed unnoticed.

     'shipped' and 'in_transit' are deliberately NOT here. Those are in
     flight: the tracking and ETA rules below are exactly the attention
     they still need. */
  if (TERMINAL_ORDER_STATUSES.includes(order.status)) return 'green';

  if (!vendorPo && hoursOld > 4) return 'red';
  if (vendorPo && vendorPo.status === 'sent' &&
      (now - new Date(vendorPo.sent_at).getTime()) > 5 * 24 * 36e5) return 'red';
  if (shipment && shipment.status === 'in_transit' && shipment.estimated_delivery) {
    const eta = new Date(shipment.estimated_delivery).getTime();
    if (now > eta + 3 * 24 * 36e5) return 'red';
    if (shipment.last_tracking_scan &&
        (now - new Date(shipment.last_tracking_scan).getTime()) > 3 * 24 * 36e5) return 'red';
  }
  if (shipment && shipment.status === 'exception') return 'red';

  // Yellow conditions
  if (vendorPo && vendorPo.status === 'sent' &&
      (now - new Date(vendorPo.sent_at).getTime()) > 2 * 24 * 36e5) return 'yellow';
  if (!vendorPo && hoursOld > 2) return 'yellow';
  if (shipment && shipment.status === 'in_transit' && shipment.estimated_delivery) {
    const eta = new Date(shipment.estimated_delivery).getTime();
    if (now > eta + 1 * 24 * 36e5) return 'yellow';
  }
  if (openReturn && ['requested','approved','in_transit'].includes(openReturn.status)) return 'yellow';

  // Green
  return 'green';
}

module.exports = { computeRag };
