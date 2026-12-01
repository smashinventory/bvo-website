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

/* ── WWEX shapes, taken from the real PRODUCTION response ────────────
   Order #31, 2026-12-01. THE OFFER IS THE BOOKABLE UNIT: one service
   product plus its own surcharges, identified by offerId. With insurance
   requested, WWEX returns the insured AND uninsured variant of every
   service as separate offers:

     f88dddb0 :: Standard   $147.80
     7a16deb0 :: Standard   $147.80 + $35 insurance
     97c91d33 :: Guaranteed $187.80
     20d8b202 :: Guaranteed $187.80 + $35 insurance

   A service row carries time-in-transit; a surcharge row does not. That
   is the discriminator, and it is on the DATA rather than the
   service-level string — WWEX labels the insurance line "Standard" too. */
const svc = (carrier, level, charge, days, offerId) => ({
  carrier, serviceLevel: level, totalCharge: charge,
  transitDays: days, estimatedDelivery: '2026-12-07',
  offerId, offeredProductId: 'P-' + offerId,
});
/* Note the level: "Standard", exactly as production sends it. An
   insurance line named after the service it belongs to is precisely why
   the classifier must not read this string. */
const ins = (carrier, charge, offerId) => ({
  carrier, serviceLevel: 'Standard', totalCharge: charge,
  transitDays: null, estimatedDelivery: null,
  offerId, offeredProductId: 'P-ins-' + offerId,
});

console.log('--- 1. the script block runs and exposes the pieces ---');
{
  ['renderRates', 'money', 'selectedTotal', 'syncInsuranceToggle', 'applyRateMode', 'setInsuranceMode']
    .forEach(n => ok(`${n}() exists`, typeof ctx[n] === 'function'));
  ok('money() formats to two decimals', ctx.money(35) === '35.00', `got ${ctx.money(35)}`);
}

/* The real Southeastern insured response, offer for offer. */
const SE_INSURED = [
  svc('SOUTHEASTERN FREIGHT LINES', 'Standard',   147.80, 1, 'f88dddb0'),
  svc('SOUTHEASTERN FREIGHT LINES', 'Standard',   147.80, 1, '7a16deb0'),
  ins('SOUTHEASTERN FREIGHT LINES',  35,             '7a16deb0'),
  svc('SOUTHEASTERN FREIGHT LINES', 'Guaranteed', 187.80, 1, '97c91d33'),
  svc('SOUTHEASTERN FREIGHT LINES', 'Guaranteed', 187.80, 1, '20d8b202'),
  ins('SOUTHEASTERN FREIGHT LINES',  35,             '20d8b202'),
];

console.log('\n--- 2. THE BUG: insured mode must pick the INSURED offer ---');
{
  ctx._insuranceMode = 'insured';
  ctx._declaredValue = 3304.55;
  ctx._ratesByMode   = { uninsured: { ok: true }, insured: { ok: true } };
  ctx.renderRates(SE_INSURED, false);
  const html = els.rateList.innerHTML;

  ok('the insured Standard price is 147.80 + 35.00 = $182.80',
     html.includes('$182.80'),
     'THE 2026-12-01 DEFECT: grouping by carrier summed BOTH $35 lines into ' +
     '$70 and showed $217.80. The surcharge belongs to one offer, not to the ' +
     'carrier. Rendered HTML was:\n        ' +
     html.replace(/</g, '\n        <').slice(0, 1400));

  ok('$217.80 — the double-counted figure — does not appear',
     !html.includes('$217.80'),
     'that is base + BOTH insurance lines, the exact wrong answer');

  ok('the insured Guaranteed price is 187.80 + 35.00 = $222.80',
     html.includes('$222.80'));

  ok('the bare insurance figure is never a selectable price',
     !/>\$35\.00<\/button>/.test(html));

  ok('the surcharge is disclosed as $35.00, not $70.00',
     html.includes('ship-rate-extra') && html.includes('+ $35.00')
       && !html.includes('+ $70.00'));

  ok('time-in-transit survives (read off the SERVICE row)', html.includes('1 day'));

  /* The duplicate services are now legitimate data, not a collision. */
  ok('no false collision warning on a normal insured response',
     !html.includes('could not be placed in a column'),
     'the uninsured twin of each service is expected; warning on it trained ' +
     'the operator to ignore a warning that should mean something');
}

console.log('\n--- 3. the BOOKED offer is the insured one ---');
{
  /* The failure that mattered more than the price: the slot used to hold
     the FIRST matching offer, which was the UNINSURED one. The operator
     saw an insured total and booked an uninsured shipment. */
  const ids  = Object.keys(ctx._rateMap);
  const std  = ids.map(i => ctx._rateMap[i])
                  .find(r => r.serviceLevel === 'Standard' && r.transitDays);

  ok('the chosen Standard offer is 7a16deb0 — the one carrying insurance',
     std.offerId === '7a16deb0',
     `got ${std.offerId}. f88dddb0 is the UNINSURED twin: booking it means a ` +
     `$3,304 load ships with carrier limited liability while the operator ` +
     `believes it is insured, and the stored cost is wrong as well.`);
  ok('its offeredProductId belongs to that same offer',
     String(std.offeredProductId).includes('7a16deb0'));
  ok('the selected rate carries ONE insurance charge', Number(std.insuranceCharge) === 35);
  ok('selectedTotal() returns freight + insurance', ctx.selectedTotal(std) === 182.8,
     `got ${ctx.selectedTotal(std)} — the booking sends this number`);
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

console.log('\n--- 4. uninsured mode picks the UNINSURED offer ---');
{
  /* Same response, other mode. Nothing is re-fetched, so the choice must
     flip purely on _insuranceMode. */
  ctx._insuranceMode = 'uninsured';
  ctx._declaredValue = 0;
  ctx.renderRates(SE_INSURED, false);
  const html = els.rateList.innerHTML;
  ok('standard is the bare carrier rate $147.80', html.includes('$147.80'));
  ok('the insured figure is NOT shown', !html.includes('$182.80'));
  ok('no surcharge note is rendered', !html.includes('ship-rate-extra'));
  ok('the mode line says insurance is excluded', html.includes('exclude insurance'));

  const std = Object.keys(ctx._rateMap).map(i => ctx._rateMap[i])
                .find(r => r.serviceLevel === 'Standard' && r.transitDays);
  ok('and the offer chosen is the uninsured one, f88dddb0',
     std.offerId === 'f88dddb0', `got ${std.offerId}`);
}

console.log('\n--- 5. a real uninsured response is unchanged ---');
{
  ctx._insuranceMode = 'uninsured';
  ctx.renderRates([
    svc('Estes', 'Standard',   198.42, 1, '40af9cc5'),
    svc('Estes', 'Guaranteed', 248.42, 1, 'a4a1e9c5'),
  ], false);
  const html = els.rateList.innerHTML;
  ok('standard is the carrier rate exactly',   html.includes('$198.42'));
  ok('guaranteed is the carrier rate exactly', html.includes('$248.42'));
  ok('no surcharge note', !html.includes('ship-rate-extra'));
}

console.log('\n--- 6. a carrier with no Guaranteed service still works ---');
{
  /* AAA Cooper, exactly as production returned it. */
  ctx._insuranceMode = 'insured';
  ctx._declaredValue = 3304.55;
  ctx.renderRates([
    svc('AAA COOPER TRANSPORTATION', 'Standard', 174.70, 1, '84691558'),
    ins('AAA COOPER TRANSPORTATION',  35,           '84691558'),
    svc('AAA COOPER TRANSPORTATION', 'Standard', 174.70, 1, 'e2b36989'),
  ], false);
  const html = els.rateList.innerHTML;
  ok('standard is freight + insurance = $209.70', html.includes('$209.70'),
     'SpeedShip showed $210 for this carrier — the one figure that matched');
  ok('guaranteed reads Not available', html.includes('Not available'));
  ok('no $35.00 button', !/>\$35\.00<\/button>/.test(html));
}

console.log('\n--- 7. insurance requested but not offered is SAID, not hidden ---');
{
  ctx._insuranceMode = 'insured';
  ctx._declaredValue = 3304.55;
  ctx.renderRates([
    svc('Old Dominion Freight Line Inc', 'Standard', 233.68, 1, 'od-plain'),
  ], false);
  const html = els.rateList.innerHTML;
  ok('the carrier is still listed', html.includes('Old Dominion'));
  ok('its uninsured price is shown', html.includes('$233.68'));
  ok('the row says the price excludes insurance',
     html.includes('returned no insured'),
     'silently showing an uninsured price under an "includes insurance" ' +
     'banner is the same class of error as the one being fixed');
}

console.log('\n--- 8. a genuine collision is still surfaced ---');
{
  /* Two offers of the SAME kind for the same slot — not the legitimate
     insured/uninsured pair. That is real ambiguity and must warn. */
  ctx._insuranceMode = 'uninsured';
  ctx._declaredValue = 0;
  ctx.renderRates([
    svc('Xpo Logistics', 'Standard', 194.37, 2, 'xpo-a'),
    svc('Xpo Logistics', 'Standard', 999.99, 2, 'xpo-b'),
  ], false);
  const html = els.rateList.innerHTML;
  ok('the first rate is kept', html.includes('$194.37'));
  ok('the second does not overwrite it', !html.includes('$999.99'));
  ok('the operator is told a rate is missing from the table',
     html.includes('could not be placed in a column'));

  /* The other shape of the same doubt: TWO services inside ONE offer.
     That would mean offerId is not the unit this code assumes it is —
     the assumption the whole rewrite rests on — so it must be reported
     rather than quietly resolved by keeping the first. */
  ctx.renderRates([
    svc('Rl Carriers', 'Standard', 221.87, 1, 'rl-same'),
    svc('Rl Carriers', 'Standard', 888.88, 1, 'rl-same'),   // same offerId
  ], false);
  const h2 = els.rateList.innerHTML;
  ok('two services sharing one offerId: the first is kept',
     h2.includes('$221.87') && !h2.includes('$888.88'));
  ok('two services sharing one offerId is reported, not swallowed',
     h2.includes('could not be placed in a column'),
     'if offerId can hold two services it is not the bookable unit, and ' +
     'every price on this screen rests on the assumption that it is');
}

console.log("\n--- 9. the toggle reflects what the data supports ---");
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

console.log("\n--- 10. the two quotes differ ONLY in the insurance fields ---");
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
console.log("\n--- 11. the broken UPS LTL rate is shown but not bookable ---");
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
