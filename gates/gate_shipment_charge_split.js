#!/usr/bin/env node
'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   gate_shipment_charge_split.js — the freight/insurance split is recorded,
   and the INSERT that records it still lines up.

   Run:  node gates/gate_shipment_charge_split.js
   Exit: 0 = pass, 1 = fail

   WHY. total_charge holds the billed figure and cannot be decomposed after
   the fact: one observation ($3,304.55 declared -> $35.00) fits both a flat
   fee and a ~1.06% rate, so subtracting a remembered $35 would be wrong on
   every other declared value. Three columns were added 2026-12-01 to record
   the split as it happens.

   THE ASSERTION THAT EARNS ITS KEEP. Adding columns to a 30-wide INSERT is
   how you get a silent off-by-one: MySQL binds positionally, so a missing
   placeholder does not fail loudly — it shifts every subsequent value one
   column left and writes plausible nonsense. While writing this change the
   count was briefly wrong, and nothing but a count would have said so. So
   this gate PARSES the real statement and compares three numbers that must
   agree: columns listed, placeholders plus NOW() literals, and the length
   of the values array actually passed.

   NO DATABASE — the SQL is read and counted, never executed.
   ───────────────────────────────────────────────────────────────────────── */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fail = 0;
const ok = (name, cond, detail) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!cond) { fail++; if (detail) console.log(`        ${detail}`); }
};

const ctrl = read('src/controllers/shippingController.js');

/* ── Parse the INSERT ─────────────────────────────────────────────── */
const a      = ctrl.indexOf('INSERT INTO shipments');
const vIdx   = ctrl.indexOf('VALUES (', a);
const colTxt = ctrl.slice(ctrl.indexOf('(', a) + 1, ctrl.lastIndexOf(')', vIdx));
const cols   = colTxt.split(',').map(s => s.trim()).filter(Boolean);
/* To the closing backtick of the template literal — NOT to the first ')',
   which lands inside NOW(). That mistake made an earlier count read 33
   where the truth was 35. */
const valTxt = ctrl.slice(vIdx, ctrl.indexOf('`', vIdx));
const qs     = (valTxt.match(/\?/g)    || []).length;
const nows   = (valTxt.match(/NOW\(\)/g) || []).length;

/* The values array, split at top-level commas with comments stripped. */
const arrStart = ctrl.indexOf('[', ctrl.indexOf('`', vIdx));
let depth = 0, arrEnd = -1;
for (let i = arrStart; i < ctrl.length; i++) {
  if (ctrl[i] === '[') depth++;
  else if (ctrl[i] === ']') { depth--; if (!depth) { arrEnd = i; break; } }
}
const arrTxt = ctrl.slice(arrStart + 1, arrEnd)
                   .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const items = [];
{
  let d = 0, cur = '';
  for (const ch of arrTxt) {
    if ('([{'.includes(ch)) d++;
    else if (')]}'.includes(ch)) d--;
    if (ch === ',' && d === 0) { items.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  items.push(cur.trim());
}
const values = items.filter(s => s.length);

console.log('--- the INSERT still lines up ---');
{
  ok('the statement was found and parsed', a > -1 && vIdx > -1 && arrEnd > -1);
  ok(`columns (${cols.length}) === placeholders + NOW() (${qs} + ${nows})`,
     cols.length === qs + nows,
     'a mismatch here binds every later value to the wrong column, silently');
  ok(`values array (${values.length}) === placeholders (${qs})`,
     values.length === qs,
     'mysql2 binds positionally; a short array shifts the rest one left');
}

console.log('\n--- the three new columns, in the right place ---');
{
  ['freight_charge', 'insurance_charge', 'insured'].forEach(c =>
    ok(`${c} is in the column list`, cols.includes(c)));

  /* Position matters as much as presence: the values array is ordered, so
     the columns must sit exactly where the three expressions were added. */
  const iTotal = cols.indexOf('total_charge');
  const iFre   = cols.indexOf('freight_charge');
  const iIns   = cols.indexOf('insurance_charge');
  const iFlag  = cols.indexOf('insured');
  const iStat  = cols.indexOf('status');
  ok('they sit between total_charge and status',
     iTotal < iFre && iFre < iIns && iIns < iFlag && iFlag < iStat,
     `got total_charge@${iTotal} freight@${iFre} insurance@${iIns} insured@${iFlag} status@${iStat}`);

  ok('the matching value slots hold the new expressions',
     /freightCharge/.test(values[iFre] || '') &&
     /insuranceCharge/.test(values[iIns] || '') &&
     /insured/.test(values[iFlag] || ''),
     'the column list and the values array drifted out of step');
  ok('total_charge still binds selectedTotal, not the freight rate',
     /^totalCharge$/.test((values[iTotal] || '').trim()));
}

console.log('\n--- NULL means "not recorded", and 0 does not ---');
{
  /* The three coercion expressions, EXECUTED. A booking from an older
     client sends nothing; that must store NULL, not a 0 that would claim
     the shipment carried no insurance. */
  const iFre  = cols.indexOf('freight_charge');
  const iIns  = cols.indexOf('insurance_charge');
  const iFlag = cols.indexOf('insured');
  const mk = (expr, name) => new Function(name, `return (${expr});`);

  const fre  = mk(values[iFre],  'freightCharge');
  const ins  = mk(values[iIns],  'insuranceCharge');
  const flag = mk(values[iFlag], 'insured');

  ok('absent freightCharge -> null',    fre(undefined) === null);
  ok('null freightCharge -> null',      fre(null) === null);
  ok('0 freightCharge -> 0, not null',  fre(0) === 0,
     'a genuine zero is data; it must survive');
  ok('160.75 -> 160.75',                fre(160.75) === 160.75);

  /* insuranceCharge asserted separately, not assumed to behave like
     freightCharge. The harness caught that omission: a mutation collapsing
     THIS field to 0 passed, because only the freight expression was being
     exercised and the two are independent lines of code. */
  ok('absent insuranceCharge -> null',  ins(undefined) === null,
     'an older client sends nothing; 0 here would assert the shipment ' +
     'carried no insurance rather than that nobody recorded it');
  ok('null insuranceCharge -> null',    ins(null) === null);
  ok('0 insuranceCharge -> 0, not null', ins(0) === 0);
  ok('35 -> 35',                        ins(35) === 35);
  ok('"160.75" -> 160.75 (number)',     ins('160.75') === 160.75,
     'the client sends JSON; a string must not reach a DECIMAL column as text');

  ok('absent insured -> null',          flag(undefined) === null);
  ok('insured true -> 1',               flag(true) === 1);
  ok('insured false -> 0',              flag(false) === 0,
     'false is a recorded decision, not an absence');
}

console.log('\n--- the migration, and the drift guard ---');
{
  const mig = read('migrations/2026-12-01_shipment_charge_split.sql');
  ok('the migration is an ALTER, not a CREATE',
     /ALTER TABLE shipments/i.test(mig) && !/CREATE TABLE/i.test(mig));
  ['freight_charge', 'insurance_charge', 'insured'].forEach(c =>
    ok(`migration adds ${c}`, new RegExp('ADD COLUMN\\s+' + c + '\\b', 'i').test(mig)));
  /* Asserted as the plain ABSENCE of "NOT NULL" anywhere in the file.
     The first version of this check was /ADD COLUMN[^,;]*NOT NULL/ — which
     could never match, because DECIMAL(10,2) contains a comma and the
     character class stops dead at it. It passed on a mutation that declared
     the column NOT NULL. A simpler assertion is a true one here: the clean
     migration contains no "NOT NULL" at all, and should not. */
  ok('every added column is NULLable',
     !/NOT\s+NULL/i.test(mig),
     'a NOT NULL column on an existing table needs a default, and any default ' +
     'here would be a lie about rows booked before today');
  ok('a rollback is written down', /DROP COLUMN/i.test(mig));

  /* THE DRIFT GUARD. shipments_table.sql is the canonical CREATE, and it
     has disagreed with production before: it declared status as VARCHAR
     when production had an ENUM, a value outside the ENUM was stored as
     an empty string, and a shipment vanished from every status filter.
     Two sources of truth that disagree is how that happened. */
  const create = read('migrations/shipments_table.sql');
  ['freight_charge', 'insurance_charge', 'insured'].forEach(c =>
    ok(`shipments_table.sql also declares ${c}`,
       new RegExp('^\\s*' + c + '\\s', 'm').test(create),
       'the ALTER and the CREATE must stay in step — see the status column'));
}

console.log('\n--- the list view reads it honestly ---');
{
  const view = read('views/pages/admin/shipping/index.ejs');
  ok('the split is rendered', /insurance_charge/.test(view) && /freight_charge/.test(view));
  ok('it is guarded on a POSITIVE number, not truthiness',
     /Number\(s\.insurance_charge\)\s*>\s*0/.test(view),
     'a NULL from a pre-migration row must show the total alone rather than ' +
     '"$NaN freight", and a 0 has no split worth printing');
  ok('total_charge is still the headline figure',
     /s\.total_charge \? '\$'\+Number\(s\.total_charge\)/.test(view));
  ok('the list query still selects every column',
     /SELECT s\.\*/.test(ctrl),
     'an explicit column list would need the three added to it as well');
}

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
