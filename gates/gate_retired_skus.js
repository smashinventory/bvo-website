#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_retired_skus.js — a SKU we retire stays retired.

   THE DEFECT (2026-11-29). 9 James Martin SKUs were set is_active = 0 by
   hand: priced and "active" in JM's feed, but with no product photograph
   JM ever published, so every one rendered a broken image on a live,
   purchasable page. The importer's ON DUPLICATE KEY UPDATE carried a bare

       is_active = VALUES(is_active)

   so the next nightly run set them back to 1, with nothing logged. Same
   shape as the product_images problem found the same afternoon: a hand
   edit that the sync quietly reverts.

   THE RULE. excluded_destinations = 'all' is the per-SKU kill switch.
   feedController reads it; the importer never writes it, which is the
   whole reason it survives a sync. The guard makes it authoritative for
   is_active too, so one flag means one thing: retired by us.

   ⚠️ THE DECISION IS SQL, SO THIS GATE IS A SOURCE CHECK, NOT AN EXECUTION
   (the exception to Rule 14, stated rather than hidden). The clause runs
   inside MySQL's ON DUPLICATE KEY UPDATE and cannot be exercised without a
   live connection, and this gate must run without DB_PASS. mutate_retired_skus.sh
   is what proves the assertions actually bite.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let failures = 0;
const t = (name, cond, why) => cond
  ? console.log(`  ok   ${name}`)
  : (failures++, console.error(`  FAIL ${name}`), why && console.error(`         ${why}`));

const IMP = fs.readFileSync(path.join(ROOT, 'src/jobs/importJamesMartinFeed.js'), 'utf8');
const code = IMP.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*--.*$/gm, '');

console.log('\n1. A HAND-SET RETIREMENT SURVIVES THE NIGHTLY IMPORT');

t('is_active is NOT a bare VALUES(is_active)',
  !/is_active\s*=\s*VALUES\(is_active\)\s*,/.test(code),
  'A bare assignment is what reverted 9 retired SKUs overnight.');

t('is_active is guarded by excluded_destinations',
  /is_active\s*=\s*IF\(\s*excluded_destinations\s*=\s*'all'\s*,\s*0\s*,\s*VALUES\(is_active\)\s*\)/.test(code),
  'The guard must read the kill switch and force 0.');

console.log('\n2. THE KILL SWITCH MUST STAY UNWRITABLE BY THE SYNC');

/* NOT !/excluded_destinations/ — that was the first attempt and it failed
   on the guard's own IF(excluded_destinations = 'all', ...), because in SQL
   text a comparison and an assignment look identical. Test the three ways
   the importer could actually WRITE the column instead. */
t('the importer never writes excluded_destinations',
  !/excluded_destinations\s*=\s*VALUES\(/.test(code) &&
  !/:excluded_destinations/.test(code) &&
  !/^\s*excluded_destinations\s*,/m.test(code),
  'The moment the importer sets this column, the switch it guards can be ' +
  'cleared by a feed and every retirement becomes revertible again.');

console.log('\n3. THE FEED STILL WINS FOR EVERYTHING ELSE');

t('VALUES(is_active) is still the default branch',
  /VALUES\(is_active\)/.test(code),
  'A SKU JM discontinues or unprices must still deactivate normally. ' +
  'Dropping is_active from the UPDATE list entirely would break that.');

console.log('');
if (failures) { console.error(`gate_retired_skus: ${failures} failure(s)`); process.exit(1); }
console.log('gate_retired_skus: all checks passed'); process.exit(0);
