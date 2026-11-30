#!/usr/bin/env node
'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   gate_rate_insurance.js — the rate table never silently overwrites a price.

   Run:  node gates/gate_rate_insurance.js
   Exit: 0 = pass, 1 = fail

   WHAT WENT WRONG, order #31, 2026-11-30. renderRates() had two slots per
   carrier and a two-way test: service level contains "guarantee" -> gtd,
   EVERYTHING ELSE -> std. With insurance on, WWEX returns a THIRD product
   per offer — the insurance line — which is not "guaranteed", so it fell
   through the else and overwrote the real standard rate. Every carrier
   showed $35.00 in Standard. Nothing threw, nothing logged, and the
   Guaranteed column stayed correct, which is what made it look like a
   display quirk rather than a wrong price.

   WHY THIS GATE EXECUTES INSTEAD OF READING. The defect was a property of
   assignment ORDER — `grouped[key].std = id` running twice. No regex over
   the source can see that; the old code and the new code look almost
   identical in text. So this gate extracts the real script block out of
   create.ejs, runs it against a stub DOM, feeds renderRates() synthetic
   WWEX responses, and asserts on the HTML that comes out and on the
   _rateMap it leaves behind. If the overwrite comes back, section 2 fails.

   NO DATABASE, NO NETWORK. Runs without DB_PASS like the other view gates.
   ───────────────────────────────────────────────────────────────────────── */

const fs   = require('fs');
const path = require('path');
const vm   = require('vm');
const ROOT = path.join(__dirname, '..');

let fail = 0;
const ok = (name, cond, detail) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!cond) { fail++; if (detail) console.log(`        ${detail}`); }
};

/* ── Extract the page's own script block ──────────────────────────────
   Anchored on the literal opening tag, not on a character offset: the
   nonce attribute contains '>' inside '%>', so indexOf('>') lands in the
   wrong place. That mistake produced a gate that "passed" on an empty
   string the first time this was written. */
const SRC = fs.readFileSync(path.join(ROOT, 'views/pages/admin/shipping/create.ejs'), 'utf8');
const TAG = '<script nonce="<%= cspNonce %>">';
const a   = SRC.indexOf(TAG);
if (a < 0) { console.log('FAIL  the script block opening tag was not found — did it change shape?'); process.exit(1); }
const b = SRC.indexOf('</script>', a + TAG.length);
let js  = SRC.slice(a + TAG.length, b);

/* EJS out, placeholders in. Comments first so a '%>' inside prose cannot
   terminate a value tag early. */
js = js.replace(/<%#[\s\S]*?%>/g, '')
       .replace(/<%\/\*[\s\S]*?\*\/%>/g, '')
       /* `[]`, not `null`: the only <%- %> tag in this block is
          _prefillHUs = JSON.stringify(prefillHandlingUnits || []), and the
          page's init walks it on load. Substituting null made the whole
          block throw before a single function was defined. */
       .replace(/<%-[\s\S]*?%>/g, '[]')
       .replace(/<%=[\s\S]*?%>/g, 'X')
       .replace(/<%[\s\S]*?%>/g, '');

/* ── Stub DOM ─────────────────────────────────────────────────────────
   Only what renderRates() and syncInsuranceToggle() actually touch. Every
   element is real enough to record what was written to it, because the
   assertions below read those values back. */
function makeEl(id) {
  return {
    id, innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
    style: {}, classList: { add() {}, remove() {}, contains() { return false; } },
    closest() { return null; }, querySelector() { return null; },
    querySelectorAll() { return []; }, addEventListener() {},
  };
}
const els = {};
const doc = {
  getElementById(id) { return (els[id] = els[id] || makeEl(id)); },
  querySelector()    { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement(t)   { return makeEl(t); },
  readyState: 'complete',
  body: makeEl('body'),
};
const ctx = {
  document: doc,
  /* BVO_ACTIONS must exist: the block ends with Object.assign into it (the
     delegated-handler map that replaced inline onclick for CSP). Without
     it the whole block throws on the last line, after every function is
     defined — which reads as "nothing works" rather than "one stub is
     missing". */
  window: { addEventListener() {}, location: { href: '' }, BVO_ACTIONS: {} },
  console: { log() {}, warn() {}, error() {} },
  alert() {}, fetch() { return Promise.resolve({ json: () => ({}) }); },
  setTimeout, clearTimeout, Promise, JSON, Number, String, Math, Date, Object, Array,
};
ctx.globalThis = ctx;
vm.createContext(ctx);
try {
  vm.runInContext(js, ctx, { filename: 'create.ejs:script' });
} catch (e) {
  console.log('FAIL  the script block did not run in the stub DOM');
  console.log('        ' + e.message);
  process.exit(1);
}

/* Synthetic WWEX shapes. A service row carries time-in-transit; the
   insurance row does not — that is the discriminator under test. */
const svc = (carrier, level, charge, days) => ({
  carrier, serviceLevel: level, totalCharge: charge,
  transitDays: days, estimatedDelivery: '2026-12-01',
  offerId: 'O-' + carrier, offeredProductId: 'P-' + level,
});
const ins = (carrier, charge) => ({
  carrier, serviceLevel: 'Insurance', totalCharge: charge,
  transitDays: null, estimatedDelivery: null,
});

console.log('--- 1. the script block runs and exposes the pieces ---');
{
  ['renderRates', 'money', 'selectedTotal', 'syncInsuranceToggle', 'applyRateMode', 'setInsuranceMode']
    .forEach(n => ok(`${n}() exists`, typeof ctx[n] === 'function'));
  ok('money() formats to two decimals', ctx.money(35) === '35.00', `got ${ctx.money(35)}`);
}

console.log('\n--- 2. THE BUG: a third product must not overwrite Standard ---');
{
  ctx._insuranceMode = 'insured';
  ctx._declaredValue = 3304.54;
  ctx._ratesByMode   = { uninsured: { ok: true }, insured: { ok: true } };
  ctx.renderRates([
    svc('Southeastern Freight Lines', 'Standard',   155.50, 1),
    svc('Southeastern Freight Lines', 'Guaranteed', 205.50, 1),
    ins('Southeastern Freight Lines', 35),
  ], false);
  const html = els.rateList.innerHTML;

  ok('the standard price is the freight rate plus insurance, not the insurance alone',
     html.includes('$190.50'),
     'expected 155.50 + 35.00 = $190.50. $35.00 alone means the insurance row ' +
     'overwrote Standard — the exact 2026-11-30 defect. The rendered HTML was:\n' +
     '        ' + html.replace(/</g, '\n        <').slice(0, 1200));

  ok('the bare insurance figure is not presented as a shipping price',
     !/>\$35\.00<\/button>/.test(html),
     'a $35.00 selectable rate is the insurance line masquerading as a service');

  ok('the guaranteed price also carries the insurance',
     html.includes('$240.50'), 'expected 205.50 + 35.00 = $240.50');

  ok('the surcharge is disclosed, not folded in silently',
     html.includes('ship-rate-extra') && html.includes('$35.00'),
     'the operator must be able to see what was added to the carrier rate');

  ok('time-in-transit survives (it is read off the SERVICE row)',
     html.includes('1 day'),
     'if the meta vanished, the insurance row is being used as the reference ' +
     'row again — that was the visible tell on order #31');
}

console.log('\n--- 3. the booked figure equals the displayed figure ---');
{
  const ids  = Object.keys(ctx._rateMap);
  const std  = ids.map(i => ctx._rateMap[i]).find(r => r.serviceLevel === 'Standard');
  ok('the selected rate carries the surcharge', Number(std.insuranceCharge) === 35);
  ok('selectedTotal() returns freight + insurance', ctx.selectedTotal(std) === 190.5,
     `got ${ctx.selectedTotal(std)} — the booking sends this number, so a bare ` +
     `freight rate here stores a shipment cost below the invoice`);
  ok('selectedTotal() is safe on a rate with no surcharge',
     ctx.selectedTotal({ totalCharge: 100 }) === 100);
  ok('selectedTotal() is safe on nothing at all', ctx.selectedTotal(null) === 0);

  /* Textual, because the booking body is assembled inside a submit handler
     that needs the whole Step 3 form standing. What matters is that the
     field is not the bare carrier rate — that is the version that stores a
     shipment cost below the invoice and skews every margin report built on
     it. The two components are sent alongside so the split stays
     recoverable from the record. */
  ok('the booking sends selectedTotal(), not the bare freight rate',
     /totalCharge:\s*selectedTotal\(_selected\)/.test(js),
     'totalCharge: _selected.totalCharge would under-report every insured shipment');
  ok('the booking also records the two components separately',
     /freightCharge:\s*Number\(_selected\.totalCharge\)/.test(js) &&
     /insuranceCharge:\s*Number\(_selected\.insuranceCharge\)/.test(js));
  ok('the booking records WHICH quote was accepted',
     /insured:\s*_insuranceMode === 'insured'/.test(js),
     'without it the stored total cannot be explained after the fact');

  /* The confirm screen is the commit point: what it shows must be what is
     sent. Both now read through selectedTotal(). */
  ok('the confirm screen shows the same figure the booking sends',
     /money\(selectedTotal\(r\)\)/.test(js),
     'approving one number and booking another is the failure this guards');
}

console.log('\n--- 4. uninsured responses are unchanged by any of this ---');
{
  ctx._insuranceMode = 'uninsured';
  ctx._declaredValue = 0;
  ctx.renderRates([
    svc('Estes', 'Standard',   184.54, 1),
    svc('Estes', 'Guaranteed', 234.54, 1),
  ], false);
  const html = els.rateList.innerHTML;
  ok('standard is the carrier rate exactly', html.includes('$184.54'));
  ok('guaranteed is the carrier rate exactly', html.includes('$234.54'));
  ok('no surcharge note is rendered when there is no surcharge',
     !html.includes('ship-rate-extra'));
  ok('the mode line says insurance is excluded',
     html.includes('exclude insurance'));
}

console.log('\n--- 5. a carrier with no guaranteed product still works ---');
{
  ctx._insuranceMode = 'insured';
  ctx._declaredValue = 1000;
  ctx.renderRates([
    svc('Aaa Cooper Transportation', 'Standard', 149.33, 1),
    ins('Aaa Cooper Transportation', 35),
  ], false);
  const html = els.rateList.innerHTML;
  ok('standard is freight + insurance', html.includes('$184.33'));
  ok('guaranteed reads Not available, not $35.00',
     html.includes('Not available') && !/>\$35\.00<\/button>/.test(html),
     'on order #31 these carriers showed $35.00 in Standard with Guaranteed empty');
}

console.log('\n--- 6. a genuine collision is surfaced, never resolved silently ---');
{
  ctx.renderRates([
    svc('Xpo Logistics', 'Standard', 218.21, 2),
    svc('Xpo Logistics', 'Standard', 999.99, 2),   // two products, same slot
  ], false);
  const html = els.rateList.innerHTML;
  ok('the first rate is kept', html.includes('$218.21'));
  ok('the second does not overwrite it', !html.includes('$999.99'));
  ok('the operator is told a rate is missing from the table',
     html.includes('could not be placed in a column'),
     'silently dropping it is how the original bug hid for a month');
}

console.log('\n--- 7. the toggle reflects what the data supports ---');
{
  ctx._declaredValue = 0;
  ctx._ratesByMode   = { uninsured: { ok: true }, insured: null };
  ctx.syncInsuranceToggle();
  ok('with no declared value the toggle is disabled', els.insToggle.disabled === true);
  ok('and the label says why',
     /declared value/i.test(els.insToggleLabel.textContent),
     `label was: ${els.insToggleLabel.textContent}`);

  ctx._declaredValue = 500;
  ctx._ratesByMode   = { uninsured: { ok: true }, insured: { ok: false, error: 'WWEX said no' } };
  ctx.syncInsuranceToggle();
  ok('a failed insured quote disables the toggle rather than showing the other mode as insured',
     els.insToggle.disabled === true);
  ok('and the failure reason is carried on the label',
     /unavailable/i.test(els.insToggleLabel.textContent));

  ctx._ratesByMode = { uninsured: { ok: true }, insured: { ok: true, rates: [] } };
  ctx.syncInsuranceToggle();
  ok('with both quotes present the toggle is enabled', els.insToggle.disabled === false);
}

console.log('\n--- 8. the two quotes differ ONLY in the insurance fields ---');
{
  /* Read as source: this lives inside a promise chain in goToRates() and
     cannot be invoked without standing up the whole Step 1 form. What is
     asserted is narrow and textual on purpose — that the insured payload
     is built by COPYING the base body rather than being assembled
     separately, which is what keeps the comparison honest. */
  ok('the insured payload is Object.assign({}, body, …), not a second hand-built object',
     /Object\.assign\(\{\}, body, \{\s*insure:/.test(js),
     'if the two payloads are built independently they can drift, and the ' +
     'toggle would then compare two different shipments');
  ok('declaredValue is zeroed on the uninsured leg',
     /declaredValue: insure \? _declaredValue : 0/.test(js));
  ok('both quotes are fired from one Promise.all',
     /Promise\.all\(\s*\[\s*shop\(false\)/.test(js),
     'sequential calls would quote the two states at different moments');
  ok('flipping the toggle clears the selection',
     /_selected\s*=\s*null;/.test(js.slice(js.indexOf('function applyRateMode'))),
     'offer IDs belong to one shopFlow; carrying a selection across modes ' +
     'would book an offer ID from the other quote');
}

/* ═══ 9. THE UNBOOKABLE UPS RATE ═══════════════════════════════════════
   Added 2026-11-30. WWEX quote "UPS Ground with Freight Pricing" on LTL
   lanes at a 50 lb NON-PALLETIZED rate — a known defect on their side,
   wrong for anything on a pallet, and the cheapest figure on the page, so
   it sorts to the top and looks like the obvious pick.

   It is absent from our table today only because STAGING does not return
   it; we filter nothing (wwexService.js flatMaps every offer straight
   through). It will arrive the day WWEX_ENV flips to production.

   The two assertions that matter most are the product-type ones: UPS is a
   legitimate SMALLPACK carrier, and a rule that matched on carrier alone
   would grey out every valid small-package rate we have. */
console.log('\n--- 9. the broken UPS LTL rate is shown but not bookable ---');
{
  const ups = {
    carrier: 'UPS', serviceLevel: 'UPS Ground with Freight Pricing',
    totalCharge: 118, transitDays: 1, estimatedDelivery: '2026-12-01',
    offerId: 'O-UPS', offeredProductId: 'P-UPS',
  };

  ok('the rule matches it on an LTL quote',
     ctx.unbookableReason(ups, 'LTL') !== null);
  ok('the reason names the actual problem',
     /palletized/i.test(ctx.unbookableReason(ups, 'LTL') || ''),
     'a bare "unavailable" teaches the next person nothing');

  /* THE SCOPE ASSERTION. UPS Ground is a real SMALLPACK service — the stub
     rates in wwexService.js are exactly that. */
  ok('the SAME rate is bookable on a SMALLPACK quote',
     ctx.unbookableReason(ups, 'SMALLPACK') === null,
     'UPS is a legitimate small-package carrier; matching on carrier alone ' +
     'would grey out every valid SMALLPACK rate');
  ok('a plain UPS small-package service is never blocked',
     ctx.unbookableReason({ carrier: 'UPS', serviceLevel: 'UPS Ground' }, 'SMALLPACK') === null);

  ok('ordinary LTL carriers are untouched',
     ctx.unbookableReason(svc('Estes', 'Standard', 184.54, 1), 'LTL') === null &&
     ctx.unbookableReason(svc('Tforce Freight', 'Standard', 174.11, 2), 'LTL') === null,
     'TForce is the real UPS Freight successor and must stay bookable');
  ok('unbookableReason() is safe on nothing at all',
     ctx.unbookableReason(null, 'LTL') === null);

  /* Rendered behaviour: present, priced, not clickable. */
  ctx._insuranceMode = 'uninsured';
  ctx._declaredValue = 0;
  ctx.renderRates([ups, svc('Estes', 'Standard', 184.54, 1)], false);
  const html = els.rateList.innerHTML;

  ok('the carrier is still listed — not silently dropped',
     html.includes('Ups'),
     'hiding it is the same failure as the $35 bug: a number vanishing with ' +
     'nothing to say why. It is also the cheapest line, so its absence would ' +
     'be re-investigated by somebody, repeatedly');
  ok('its price is still shown', html.includes('$118.00'));
  ok('its price is NOT a selectable button',
     !/<button[^>]*>\$118\.00<\/button>/.test(html),
     'this is the whole point — a new employee must not be able to click it');
  ok('it is rendered as a blocked figure', html.includes('ship-rate-blocked'));
  ok('the row carries the reason', html.includes('ship-rate-blocked-why'));
  ok('the row is marked blocked for styling', html.includes('ship-rate-row--blocked'));

  ok('the bookable carrier on the same quote is unaffected',
     /<button[^>]*>\$184\.54<\/button>/.test(html),
     'the rule must not spill onto rates it does not name');

  /* The second line of defence. */
  ok('selectRate() refuses a blocked rate even if one is reached directly',
     /var why\s*=\s*unbookableReason\(_rateMap\[id\], _ptSel\);/.test(js) &&
     /if \(why\) \{ alert\(why\); return; \}/.test(js),
     'a rule that lives only in the markup is one refactor from being gone');

  /* The rule table must stay a table. An inline condition is what this
     design exists to avoid — vendor defects get fixed and the entry needs
     to be deletable by whoever comes next. */
  ok('the rules are a declarative table, not an inline condition',
     /var _UNBOOKABLE_RULES = \[/.test(js));
  ok('the rule is scoped to LTL in the table itself',
     /productType:\s*'LTL'/.test(js));
}

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
