#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────
   GATE — one unit, one BOL
   ─────────────────────────────────────────────────────────────────
   Guards the multi-shipment rule: an order may carry several
   shipments, but a single ordered unit must never be claimed by two of
   them. The expensive failure mode is shipping the same vanity twice
   and finding out from the customer.

   RULE 14 — this gate EXECUTES planAssignments() and asserts on what it
   returns. It does not grep shippingController.js for the words "qty"
   or "rejected". The one grep here is a structural check that the
   controller still DELEGATES to this function, because an inlined copy
   would pass every behavioural case below while being entirely
   unguarded.

   Run: node gates/gate_shipment_assignment.js
   Mutation-tested by gates/mutate_shipment_assignment.sh
───────────────────────────────────────────────────────────────────*/
const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { planAssignments } = require(path.join(ROOT, 'src/utils/shipmentAssignment.js'));

let checks = 0, failures = 0;
function ok(cond, label, detail) {
  checks++;
  if (cond) { console.log(`  ✓ ${label}`); return; }
  failures++;
  console.log(`  ✗ ${label}`);
  if (detail !== undefined) console.log(`      got: ${JSON.stringify(detail)}`);
}
const qtyOf = (res, id) => {
  const hit = res.accepted.find(a => a.orderItemId === id);
  return hit ? hit.qty : 0;
};

console.log('\n=== GATE: shipment line assignment ===\n');

/* ── 1. The ordinary case ──────────────────────────────────────── */
console.log('1. A clean first shipment');
{
  const r = planAssignments(
    [{ orderItemId: 1, qty: 1 }, { orderItemId: 2, qty: 1 }],
    new Map([[1, 1], [2, 1], [3, 1]])
  );
  ok(r.accepted.length === 2, 'both ticked lines accepted', r.accepted);
  ok(r.rejected.length === 0, 'nothing rejected', r.rejected);
  ok(qtyOf(r, 3) === 0, 'an unticked line is not assigned');
}

/* ── 2. The reason this gate exists ────────────────────────────── */
console.log('\n2. A unit already on another BOL cannot ride again');
{
  // Line 1 has qty 1 and is already on a live shipment -> 0 units left.
  const r = planAssignments([{ orderItemId: 1, qty: 1 }], new Map([[1, 0]]));
  ok(r.accepted.length === 0, 'the double-ship is refused', r.accepted);
  ok(r.rejected.length === 1 && /only 0 left/.test(r.rejected[0]),
     'the refusal names the shortfall', r.rejected);
}
{
  // Partly shipped: qty 3, one already gone, operator asks for all three.
  const r = planAssignments([{ orderItemId: 1, qty: 3 }], new Map([[1, 2]]));
  ok(r.accepted.length === 0, 'an over-ask on a partly-shipped line is refused', r.accepted);
  ok(/asked for 3, only 2 left/.test(r.rejected[0] || ''),
     'the refusal states both numbers', r.rejected);
}

/* ── 3. Over-asks are refused, never quietly reduced ───────────── */
console.log('\n3. Rejection, not clamping');
{
  const r = planAssignments([{ orderItemId: 1, qty: 5 }], new Map([[1, 2]]));
  ok(qtyOf(r, 1) === 0,
     'the line is absent from accepted rather than present with a reduced qty',
     r.accepted);
}

/* ── 4. The legitimate split ───────────────────────────────────── */
console.log('\n4. Splitting a multi-unit line across shipments');
{
  // 3 ordered, nothing shipped: 1 now is fine and leaves 2 for later.
  const r = planAssignments([{ orderItemId: 1, qty: 1 }], new Map([[1, 3]]));
  ok(qtyOf(r, 1) === 1, 'a partial claim is accepted at the asked qty', r.accepted);
  ok(r.rejected.length === 0, 'and raises no complaint', r.rejected);
}
{
  // The remaining 2 on the next BOL.
  const r = planAssignments([{ orderItemId: 1, qty: 2 }], new Map([[1, 2]]));
  ok(qtyOf(r, 1) === 2, 'the remainder is accepted on a later shipment', r.accepted);
}

/* ── 5. Two pallets, one BOL, same line ────────────────────────── */
console.log('\n5. The same line ticked on two pallets of one shipment');
{
  // Within capacity: must MERGE, because shipment_items is UNIQUE on
  // (shipment_id, order_item_id) and two rows would throw.
  const r = planAssignments(
    [{ orderItemId: 1, qty: 1 }, { orderItemId: 1, qty: 2 }],
    new Map([[1, 3]])
  );
  ok(r.accepted.length === 1, 'emitted as ONE row, not two', r.accepted);
  ok(qtyOf(r, 1) === 3, 'with the quantities summed', r.accepted);
}
{
  // Over capacity in aggregate: each ask passes alone, the pair must not.
  const r = planAssignments(
    [{ orderItemId: 1, qty: 2 }, { orderItemId: 1, qty: 2 }],
    new Map([[1, 3]])
  );
  ok(qtyOf(r, 1) === 2, 'the first ask is honoured', r.accepted);
  ok(r.rejected.length === 1, 'the second is refused on the RUNNING total', r.rejected);
  ok(/only 1 left/.test(r.rejected[0] || ''),
     'and the refusal reflects what the first ask consumed', r.rejected);
}

/* ── 6. Lines that are not on this order ───────────────────────── */
console.log('\n6. A line from a different order');
{
  const r = planAssignments([{ orderItemId: 999, qty: 1 }], new Map([[1, 1]]));
  ok(r.accepted.length === 0, 'refused', r.accepted);
  ok(/not on this order/.test(r.rejected[0] || ''), 'and said so', r.rejected);
}

/* ── 7. Malformed input must not corrupt the write ─────────────── */
console.log('\n7. Junk in the payload');
{
  const r = planAssignments(
    [{ orderItemId: 'abc', qty: 1 }, { orderItemId: null, qty: 2 }, {}],
    new Map([[1, 1]])
  );
  ok(r.accepted.length === 0, 'no row is written from an unusable id', r.accepted);
  ok(r.rejected.length === 3, 'each bad entry is reported', r.rejected);
  /* The two failures must read differently. 'abc' is a broken payload;
     line 999 is a real id on someone else's order. Both are refused
     either way (a NaN id can never match a capacity key), so the thing
     actually at risk here is the operator's ability to tell a bug from
     a mistake — which is why this asserts on the wording. */
  ok(r.rejected.every(m => /no usable order line id/.test(m)),
     'an unusable id is reported as such, not as "not on this order"', r.rejected);
}
{
  // A bad qty defaults to 1 — never to "all of it", never to 0.
  const r = planAssignments(
    [{ orderItemId: 1, qty: 0 }, { orderItemId: 2, qty: -4 }, { orderItemId: 3 }],
    new Map([[1, 5], [2, 5], [3, 5]])
  );
  ok(qtyOf(r, 1) === 1 && qtyOf(r, 2) === 1 && qtyOf(r, 3) === 1,
     'zero, negative and missing qty all mean exactly 1 unit', r.accepted);
}

/* ── 8. MUST STAY GREEN — the empty and no-order cases ─────────── */
console.log('\n8. Nothing to assign is not an error');
{
  ok(planAssignments([], new Map()).accepted.length === 0, 'empty request writes nothing');
  ok(planAssignments([], new Map()).rejected.length === 0, 'and complains about nothing');
  ok(planAssignments(undefined, new Map()).accepted.length === 0,
     'a missing request array is tolerated — a shipment with no order attached');
  ok(planAssignments(null, undefined).rejected.length === 0,
     'as are missing capacities');
}

/* ── 9. Capacities as a plain object ───────────────────────────── */
console.log('\n9. Capacities accepted as an object as well as a Map');
{
  const r = planAssignments([{ orderItemId: 1, qty: 2 }], { 1: 2 });
  ok(qtyOf(r, 1) === 2, 'object form behaves identically', r.accepted);
}

/* ── 10. STRUCTURAL — the controller must still delegate ───────── */
console.log('\n10. The controller has not reinlined the rule');
{
  const ctrl = fs.readFileSync(path.join(ROOT, 'src/controllers/shippingController.js'), 'utf8');
  ok(/require\(['"]\.\.\/utils\/shipmentAssignment['"]\)/.test(ctrl),
     'shippingController requires src/utils/shipmentAssignment');
  ok(/planAssignments\(/.test(ctrl),
     'and calls planAssignments() to decide what to write');
  /* The INSERT must be fed from the planner's output, not from the raw
      request body. An insert built straight off lineItems would bypass
      every case above. */
  const insert = /INSERT INTO shipment_items[\s\S]{0,400}/.exec(ctrl);
  ok(!!insert, 'the shipment_items INSERT is present');
  ok(insert && /rows/.test(insert[0]) && !/lineItems/.test(insert[0]),
     'and is fed from the planned rows, not straight from the request body',
     insert && insert[0].slice(0, 160));
}

console.log(`\n${failures === 0 ? 'GREEN' : 'RED'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
