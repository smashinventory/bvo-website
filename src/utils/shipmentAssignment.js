/* ─────────────────────────────────────────────────────────────────
   WHICH ORDER LINES GO ON WHICH SHIPMENT
   ─────────────────────────────────────────────────────────────────
   One order, several shipments. A five-item order where two items are
   backordered ships three now and two when they land, on two separate
   BOLs. The customer has to be able to track each item, so every
   shipment has to own a definite set of order lines.

   The rule that keeps that honest: ACROSS ALL NON-VOIDED SHIPMENTS FOR
   AN ORDER, THE UNITS CLAIMED FOR A LINE MUST NEVER EXCEED THE UNITS
   ORDERED. A line with qty 1 can be on exactly one BOL. A line with
   qty 3 can be split 1 + 2 — that is the "client ordered three of the
   same SKU" case — but never 2 + 2.

   This file holds that decision as a pure function so a gate can RUN it
   instead of reading the controller and hoping. The controller supplies
   the capacities from the database (SUM of what other live shipments
   already claim) and this decides what may be written.

   ⚠️ OVER-ASKS ARE REJECTED, NOT CLAMPED. Silently writing 2 when the
   operator asked for 3 produces a record that looks right and is wrong,
   and nobody finds out until a customer is short a vanity. A rejection
   surfaces on the booking screen with the numbers in it.
───────────────────────────────────────────────────────────────────*/

/**
 * @param {Array<{orderItemId:number|string, qty:number|string}>} requested
 *        What the operator ticked on the booking form.
 * @param {Map<number,number>|Object} capacities
 *        order_item_id -> units still unshipped for that line. A line
 *        absent from this map is not on this order at all.
 * @returns {{accepted: Array<{orderItemId:number, qty:number}>, rejected: string[]}}
 */
function planAssignments(requested, capacities) {
  const cap = capacities instanceof Map
    ? capacities
    : new Map(Object.entries(capacities || {}).map(([k, v]) => [Number(k), Number(v)]));

  const accepted = [];
  const rejected = [];

  /* Running tally, because the same line can appear twice in `requested`
     — once per pallet. Two pallets each claiming 2 of a 3-unit line must
     not both be accepted just because each passes on its own. */
  const used = new Map();

  for (const r of (Array.isArray(requested) ? requested : [])) {
    const id  = parseInt(r && r.orderItemId, 10);
    const qty = parseInt(r && r.qty, 10);

    if (!Number.isInteger(id) || id <= 0) {
      rejected.push(`ignored an entry with no usable order line id`);
      continue;
    }
    if (!cap.has(id)) {
      rejected.push(`line ${id} is not on this order`);
      continue;
    }
    /* A qty that is absent, zero, negative or non-numeric means 1 unit.
       Treating a bad qty as "all of it" would over-ship; treating it as
       0 would silently drop the line from the shipment. 1 is the only
       choice that is both safe and visible. */
    const want = Number.isInteger(qty) && qty > 0 ? qty : 1;

    const room  = cap.get(id) - (used.get(id) || 0);
    if (want > room) {
      rejected.push(`line ${id}: asked for ${want}, only ${room} left unshipped`);
      continue;
    }

    /* Merge repeats rather than emitting two rows. shipment_items is
       UNIQUE on (shipment_id, order_item_id), so a second row for the
       same line would throw — and the operator's intent when they tick
       a line on two pallets of one BOL is plainly "both", not "fail". */
    const prior = accepted.find(a => a.orderItemId === id);
    if (prior) prior.qty += want;
    else accepted.push({ orderItemId: id, qty: want });

    used.set(id, (used.get(id) || 0) + want);
  }

  return { accepted, rejected };
}

module.exports = { planAssignments };
