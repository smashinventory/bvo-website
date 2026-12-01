#!/usr/bin/env node
'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   gate_ship_date_default.js — the Shipment Date default is never UTC.

   Run:  node gates/gate_ship_date_default.js
   Exit: 0 = pass, 1 = fail

   THE BUG, 2026-12-01. The form defaulted its Shipment Date with
   `new Date().toISOString().split('T')[0]`. That is UTC. On EST (UTC-5) the
   UTC date rolls over at 7pm local, so anyone setting up a shipment in the
   evening got TOMORROW pre-filled — on the field that drives both the rate
   WWEX quotes and the pickup it is asked to make. BVO closes at 5:30pm, so
   the margin was 90 minutes; a holiday catch-up evening would have crossed
   it silently.

   WHY THIS GATE TRAVELS IN TIME. The defect only shows between 7pm and
   midnight Eastern, which is exactly when nobody runs the test suite. So
   this gate FREEZES THE CLOCK at 8:30pm EST and asserts the answer is still
   that day — an assertion that fails on the old code and passes on the new.
   Reading the source for "toISOString" would be weaker: it would pass on any
   rewrite that reintroduced UTC by another route.

   NO DATABASE, NO NETWORK.
   ───────────────────────────────────────────────────────────────────────── */

/* ── WHY IT SETS DB_PASS ────────────────────────────────────────────────
   Same wall as gate_admin_lockout.js. carrierRules pulls in
   src/config/database, which refuses to LOAD without DB_PASS. The mysql2
   pool is lazy — it does not dial out until something queries — and this
   gate never queries. A placeholder satisfies the load-time guard without
   a connection ever being attempted, so the gate runs on any machine. */
if (!process.env.DB_PASS) process.env.DB_PASS = 'gate-placeholder-never-dialled';

const path = require('path');
const fs   = require('fs');
const ROOT = path.join(__dirname, '..');

let fail = 0;
const ok = (name, cond, detail) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!cond) { fail++; if (detail) console.log(`        ${detail}`); }
};

const carrierRules = require(path.join(ROOT, 'src/services/carrierRules'));

/* Run fn() with Date pinned to a fixed instant. */
function at(iso, fn) {
  const Real = Date;
  const fixed = new Real(iso).getTime();
  class Frozen extends Real {
    constructor(...a) { return a.length ? new Real(...a) : new Real(fixed); }
    static now() { return fixed; }
  }
  global.Date = Frozen;
  try { return fn(); } finally { global.Date = Real; }
}

console.log('--- the helper exists and is public ---');
{
  ok('carrierRules exports todayInTz()', typeof carrierRules.todayInTz === 'function');
  ok('it defaults to a named zone, not the host clock',
     carrierRules.DEFAULT_TZ === 'America/New_York',
     `got ${carrierRules.DEFAULT_TZ} — a server-local default would reintroduce ` +
     `the bug on a UTC host while looking fixed`);
  ok('it returns YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(carrierRules.todayInTz()));
}

console.log('\n--- THE BUG: evening in Eastern must not roll the date ---');
{
  /* 2026-12-01 20:30 EST == 2026-12-02 01:30 UTC. The UTC calendar date is
     already the 2nd; the Eastern one is still the 1st. */
  const evening = '2026-12-02T01:30:00Z';

  const utcAnswer = at(evening, () => new Date().toISOString().split('T')[0]);
  ok('the old UTC expression really does say the 2nd at 8:30pm EST',
     utcAnswer === '2026-12-02',
     `got ${utcAnswer} — if this is not 2026-12-02 the test instant is wrong ` +
     `and every assertion below is measuring nothing`);

  const fixed = at(evening, () => carrierRules.todayInTz());
  ok('todayInTz() says the 1st — the operator\'s actual date',
     fixed === '2026-12-01',
     `got ${fixed}. This is the whole defect: a pickup date nobody chose.`);
}

console.log('\n--- the rest of the day is unaffected ---');
{
  const cases = [
    ['2026-12-01T14:00:00Z', '2026-12-01', '9:00am EST'],
    ['2026-12-01T22:29:00Z', '2026-12-01', '5:29pm EST — one minute before close'],
    ['2026-12-02T00:59:00Z', '2026-12-01', '7:59pm EST — still the 1st'],
    ['2026-12-02T05:01:00Z', '2026-12-02', '12:01am EST — genuinely the 2nd'],
  ];
  cases.forEach(([iso, want, label]) => {
    const got = at(iso, () => carrierRules.todayInTz());
    ok(`${label} -> ${want}`, got === want, `got ${got}`);
  });
}

console.log('\n--- summer, when the offset changes ---');
{
  /* EDT is UTC-4, so Eastern midnight is 04:00 UTC. At 04:30 UTC it is
     00:30 on the 2nd in New York. A fix that hardcoded -5 would answer
     23:30 on the 1st and get this wrong.

     The instant matters: at 01:30 UTC both -4 and -5 land on 1 July, so
     that earlier choice could not tell the two apart. It passed the
     mutation that hardcoded the offset, which is how this was found. */
  const got = at('2026-07-02T04:30:00Z', () => carrierRules.todayInTz());
  ok('12:30am EDT on 2 July -> 2026-07-02', got === '2026-07-02',
     `got ${got} — a hardcoded -5 offset answers 2026-07-01 here`);
}

console.log('\n--- the zone argument is actually used ---');
{
  /* THE HOST-CLOCK TRAP. A "fix" that reads server-local time looks correct
     on a developer machine in Eastern and is still UTC on the Hostinger box
     — the original bug, wearing a disguise. It cannot be caught by checking
     one zone's answer, because the host might coincidentally agree.

     What cannot be faked: three different zones must give different
     answers at an instant that straddles midnight in some of them. A
     function ignoring its argument returns the same string three times. */
  const instant = '2026-12-02T01:30:00Z';   // 8:30pm EST / 10:30am JST
  const ny    = at(instant, () => carrierRules.todayInTz('America/New_York'));
  const tokyo = at(instant, () => carrierRules.todayInTz('Asia/Tokyo'));
  const utc   = at(instant, () => carrierRules.todayInTz('UTC'));

  ok('America/New_York -> 2026-12-01', ny === '2026-12-01', `got ${ny}`);
  ok('Asia/Tokyo -> 2026-12-02',       tokyo === '2026-12-02', `got ${tokyo}`);
  ok('UTC -> 2026-12-02',              utc === '2026-12-02', `got ${utc}`);
  ok('the zones do NOT all agree — the argument is honoured',
     ny !== tokyo,
     'identical answers across zones means the function is reading the host ' +
     'clock and ignoring what it was asked for. On a UTC host that is the ' +
     'original bug with a new name.');
}

console.log('\n--- the view no longer computes the date itself ---');
{
  const view = fs.readFileSync(
    path.join(ROOT, 'views/pages/admin/shipping/create.ejs'), 'utf8');
  const ctrl = fs.readFileSync(
    path.join(ROOT, 'src/controllers/shippingController.js'), 'utf8');

  /* Comments mention toISOString when explaining the bug, so strip them
     before asserting its absence from the CODE. */
  const code = view.replace(/<%\/\*[\s\S]*?\*\/%>/g, '').replace(/<%#[\s\S]*?%>/g, '')
                   .replace(/\/\*[\s\S]*?\*\//g, '');

  ok('no toISOString date-slicing left in the view',
     !/toISOString\(\)\s*\.split\('T'\)/.test(code),
     'that expression is UTC wherever it appears');
  ok('the field renders the controller-supplied value',
     /value="<%=\s*typeof defaultShipDate/.test(view));
  ok('the controller supplies it from todayInTz()',
     /defaultShipDate:\s*carrierRules\.todayInTz\(\)/.test(ctrl));
  ok('the client-side fallback uses todayLocal()',
     /var today = todayLocal\(\);/.test(code));
  ok('todayLocal() is built from local parts, not toISOString',
     /function todayLocal\(\)/.test(code) && /getFullYear\(\)/.test(code)
       && /getMonth\(\) \+ 1/.test(code) && /getDate\(\)/.test(code));
}

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
