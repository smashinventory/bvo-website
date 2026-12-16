#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_ga_tax_rates.js — workstream 4, scope 1: the GA rate table.

   WHAT IT HOLDS

   This gate guards DATA, not behaviour, because at this scope there is no
   behaviour yet — the table is inert and nothing reads it. The failure it
   exists to prevent is a wrong number sitting in a tax table looking
   exactly like a right one.

   So it PARSES THE MIGRATION'S ACTUAL INSERT ROWS and checks them against
   what Georgia DOR published. It does not grep for reassuring comments; a
   comment claiming "167 rows" passes whatever the rows say.

   ⚠️ THE CHECKS THAT MATTER MOST ARE THE ONES ABOUT COMPLETENESS, NOT
   CORRECTNESS OF A FEW SPOT VALUES. A chart that loads 150 of 159 counties
   is far more likely than one with a mistyped rate, and far harder to
   notice: the missing counties simply never match, and a resolver that
   finds no row is the "silently returns 0" bug the spec opens by banning.

   ⚠️ NO DATABASE. Pure file parsing, so it runs without DB_PASS.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0;
const fails = [];
function ok(desc, cond) {
  if (cond) { pass += 1; } else { fails.push(desc); console.log(`  \x1b[31mFAIL\x1b[0m  ${desc}`); }
}
function eq(desc, got, want) {
  ok(`${desc}  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`, got === want);
}

const MIGRATION = 'migrations/2026-12-16_ga_tax_rates_RUNME.sql';
const sql = read(MIGRATION);

console.log('\ngate_ga_tax_rates — the Georgia rate chart, as loaded\n');

/* ══ 1. Parse the rows the migration actually inserts ══════════════════ */
console.log('── 1. the rows, parsed from the migration ──');

/* One value tuple per line, as generated:
   ('060', 'Fulton', 7.750, 1, 'M L E Tf', '2026-10-01', '2026-12-31', '...') */
const ROW = /^\s*\('([^']+)',\s*'((?:[^']|'')*)',\s*([\d.]+),\s*([01]),\s*'((?:[^']|'')*)',\s*'(\d{4}-\d{2}-\d{2})',\s*'(\d{4}-\d{2}-\d{2})',/gm;

const rows = [];
let m;
while ((m = ROW.exec(sql)) !== null) {
  rows.push({
    code: m[1], name: m[2].replace(/''/g, "'"), rate: parseFloat(m[3]),
    includesState: Number(m[4]), components: m[5],
    from: m[6], to: m[7],
  });
}

eq('total rows inserted', rows.length, 334);
ok('every row parsed (no tuple silently skipped)',
   rows.length === (sql.match(/^\s*\('/gm) || []).length);

const quarters = [...new Set(rows.map(r => r.from))].sort();
eq('quarters loaded', quarters.length, 2);
eq('first quarter',  quarters[0], '2026-10-01');
eq('second quarter', quarters[1], '2027-01-01');

/* ══ 2. Completeness — the failure that hides ══════════════════════════ */
console.log('\n── 2. completeness, per quarter ──');

quarters.forEach((q) => {
  const inQ = rows.filter(r => r.from === q);
  eq(`${q}: jurisdictions`, inQ.length, 167);

  const codes = new Set(inQ.map(r => r.code));
  eq(`${q}: unique codes`, codes.size, 167);

  /* All 159 counties. A gap here is the quiet failure: the county simply
     never resolves, and a resolver that finds no row charges nothing. */
  const missing = [];
  for (let i = 1; i <= 159; i++) {
    const c = String(i).padStart(3, '0');
    if (!codes.has(c)) missing.push(c);
  }
  ok(`${q}: all 159 counties present` + (missing.length ? ` — MISSING ${missing.join(',')}` : ''),
     missing.length === 0);

  /* The eight non-county jurisdictions, named individually so a failure
     says which one went. */
  ['044A', '060A', '800', '801', '802', '803', '804', '805'].forEach((c) => {
    ok(`${q}: has ${c}`, codes.has(c));
  });
});

/* ══ 3. The state-rate exception ═══════════════════════════════════════ */
console.log('\n── 3. the 4% state portion ──');

/* ⚠️ DOR folds the 4% state rate into every jurisdiction rate EXCEPT 803
   and 805. Anything that sums these without checking the flag undercharges
   those two by the whole state portion. */
const excluded = rows.filter(r => r.includesState === 0);
eq('rows excluding the state portion', excluded.length, 4);   // 803 + 805, two quarters
ok('...and they are exactly 803 and 805',
   excluded.every(r => r.code === '803' || r.code === '805'));
ok('...and both are rated 3.9',
   excluded.every(r => r.rate === 3.9));
ok('every other row includes the state portion',
   rows.filter(r => r.code !== '803' && r.code !== '805')
       .every(r => r.includesState === 1));

/* ══ 4. Spot rates against the published chart ═════════════════════════ */
console.log('\n── 4. spot values, checked against DOR ──');

const at = (code, from) => rows.find(r => r.code === code && r.from === from);
const spot = (code, from, rate, label) => {
  const r = at(code, from);
  ok(`${from} ${code} ${label} = ${rate}` + (r ? ` (got ${r.rate})` : ' — ROW MISSING'),
     !!r && r.rate === rate);
};

/* Atlanta is the wrinkle the spec names: it spans Fulton AND DeKalb at a
   rate neither county charges. If these two ever equal their parent
   county's rate, the Atlanta split has been flattened. */
spot('060',  '2026-10-01', 7.75, 'Fulton (outside Atlanta)');
spot('060A', '2026-10-01', 8.9,  'Fulton (Atlanta)');
spot('044',  '2026-10-01', 8,    'DeKalb (not Atlanta)');
spot('044A', '2026-10-01', 8.9,  'DeKalb (Atlanta)');
ok('Atlanta is NOT the same rate as Fulton outside it',
   at('060A', '2026-10-01').rate !== at('060', '2026-10-01').rate);
ok('Atlanta is NOT the same rate as DeKalb outside it',
   at('044A', '2026-10-01').rate !== at('044', '2026-10-01').rate);

spot('033', '2026-10-01', 6,    'Cobb');
spot('803', '2026-10-01', 3.9,  'Fulton (Cent. Yards)');
spot('801', '2026-10-01', 8.75, 'Fulton (College Prk)');

/* The 16 counties whose rate moves on 1 January. If this set shrinks, a
   quarter has been loaded from the wrong chart — the two quarters would
   agree where DOR says they differ. */
const CHANGED = {
  '014': [8, 9], '023': [7, 8], '029': [8, 9], '040': [8, 9],
  '041': [7, 8], '042': [8, 9], '065': [8, 9], '066': [8, 9],
  '068': [7, 8], '071': [8, 9], '085': [9, 8], '087': [8, 9],
  '120': [8, 9], '122': [7, 8], '126': [7, 6], '158': [7, 8],
};
console.log('\n── 5. the two quarters are genuinely different ──');
let changedOk = 0;
Object.entries(CHANGED).forEach(([code, [q4, q1]]) => {
  const a = at(code, '2026-10-01'), b = at(code, '2027-01-01');
  if (a && b && a.rate === q4 && b.rate === q1) changedOk += 1;
});
eq('counties whose rate changes on 1 Jan 2027', changedOk, 16);

const identical = rows.filter(r => r.from === '2026-10-01')
  .filter(a => {
    const b = at(a.code, '2027-01-01');
    return b && b.rate === a.rate;
  }).length;
eq('...and the rest are unchanged', identical, 167 - 16);

/* ══ 6. Plausibility — nothing absurd slipped through ══════════════════ */
console.log('\n── 6. plausibility ──');

ok('no rate below 3% or above 10%',
   rows.every(r => r.rate >= 3 && r.rate <= 10));
ok('every row has a name', rows.every(r => r.name.trim().length > 0));
ok('no name still carries the DOR asterisk',
   rows.every(r => !r.name.includes('*')));
ok('effective_to is after effective_from on every row',
   rows.every(r => r.to > r.from));
ok('the two quarters abut with no gap and no overlap',
   at('060', '2026-10-01').to === '2026-12-31' &&
   at('060', '2027-01-01').from === '2027-01-01');

/* ══ 7. Schema decisions that are load-bearing ═════════════════════════ */
console.log('\n── 7. the schema ──');

/* Comments stripped: a rule that only appears in a comment is not a rule. */
const ddl = sql.replace(/^\s*--.*$/gm, '');

ok('jurisdiction_code is a VARCHAR, not an INT',
   /jurisdiction_code\s+VARCHAR\(\d+\)\s+NOT NULL/i.test(ddl));
ok('...which matters because 044A is not a number',
   rows.some(r => /[A-Z]$/.test(r.code)));
ok('...and because leading zeros are significant',
   rows.some(r => /^0\d\d$/.test(r.code)));

ok('includes_state_rate exists and defaults to 1',
   /includes_state_rate\s+TINYINT\(1\)\s+NOT NULL DEFAULT 1/i.test(ddl));
ok('rows are unique per jurisdiction per quarter',
   /UNIQUE KEY\s+\w+\s*\(jurisdiction_code,\s*effective_from\)/i.test(ddl));

/* ⚠️ county_fips is deliberately absent — see the migration header. The
   gate asserts the absence so nobody adds an empty column that reads as
   ready. FIPS = 2*code-1 is wrong (Fulton is 13121, not 13119). */
ok('county_fips is NOT present (no empty column pretending to be ready)',
   !/county_fips/i.test(ddl));

/* The lesson from the coupons migration, two days old. */
ok('no executable INFORMATION_SCHEMA anywhere',
   !/INFORMATION_SCHEMA/i.test(ddl));
ok('verification uses SHOW / COUNT(*) instead',
   /SHOW TABLES LIKE/i.test(sql) && /COUNT\(\*\)/i.test(sql));

/* ══ 8. Nothing is wired up yet ════════════════════════════════════════ */
console.log('\n── 8. the table is still inert ──');

/* ⚠️ SCOPE 1 IS THE TABLE ONLY. If something starts reading this table
   before a resolver exists with the fail-loud behaviour the spec requires,
   this gate should be the thing that notices. */
const srcFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel);
    else if (e.name.endsWith('.js')) srcFiles.push(rel);
  }
})('src');

const readers = srcFiles.filter(f => /ga_tax_rates/.test(read(f)));
ok('no application code reads ga_tax_rates yet'
   + (readers.length ? ` — ${readers.join(', ')}` : ''),
   readers.length === 0);
ok('and automatic_tax is still enabled, so Stripe still owns the charge',
   /automatic_tax:\s*\{\s*enabled:\s*true\s*\}/.test(read('src/services/stripeService.js')));

/* ══ Result ════════════════════════════════════════════════════════════ */
console.log(`\n${pass} checks passed, ${fails.length} failed.`);
if (fails.length) {
  console.log('\x1b[31mRED.\x1b[0m The rate table does not match what DOR published.');
  process.exit(1);
}
console.log('\x1b[32mGREEN.\x1b[0m 334 rows, two quarters, and Atlanta is still its own rate.');
