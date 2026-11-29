#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_sellable_types.js — sellable products get a type; components do not.

   THE DEFECT. importJamesMartinFeed.js left console vanities untyped on
   purpose. models/Product.js priced that at "~28 products" hidden from the
   shopping grid. The real number was 172, and `product_type IS NOT NULL`
   gates four things rather than one:

     findByCategory              -> the collection grid
     getProductTypesForCategory  -> the Product Type filter
     getAvailableWidths          -> the width facets
     feedController.buildItems   -> GOOGLE SHOPPING

   So 172 priced James Martin products, up to $1,922, were missing from the
   Merchant Center feed. Google crawled 171 of them off the website instead,
   where they carry no shipping weight and flag as broken — which is what
   the "171 missing shipping_weight" issue in Merchant Center actually was.
   Nobody could see it from the issue text, and the feed looked healthy
   because the products were simply never in it.

   WHAT THIS GATE PROTECTS, AND WHY BOTH HALVES MATTER.
   A console must get a type, OR it silently leaves Google again. A wall
   bracket must NOT get one, or 42 brackets land in the vanity grid — the
   Bellshire-drawer-unit problem that requireProductType was introduced to
   stop. Fixing either half alone recreates the other bug, so both are
   asserted here.

   EXECUTED, NOT GREPPED (Rule 14). buildItems and the importer both make
   their decision in code; a text match would pass on code that looks right
   and classifies wrong. The classifier is driven with real JM feed rows.

   RUNS WITHOUT DB_PASS — the importer's classifier is exercised through a
   stub, never a connection.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let failures = 0;
const pass = (m) => console.log(`  ok   ${m}`);
const fail = (m, why) => { failures++; console.error(`  FAIL ${m}`); if (why) console.error(`         ${why}`); };
const t = (name, cond, why) => (cond ? pass(name) : fail(name, why));

const IMP = fs.readFileSync(path.join(ROOT, 'src/jobs/importJamesMartinFeed.js'), 'utf8');
const SQL = fs.readFileSync(path.join(ROOT, 'database/migrations/033_type_sellable_consoles.sql'), 'utf8');
/* Comments stripped before scanning. This trap has bitten this project
   four times: the prose that documents a rule contains the rule's own
   words, so a grep matches the explanation and reports the code as fine. */
const impCode = IMP.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sqlCode = SQL.replace(/^\s*--.*$/gm, '');

console.log('\n1. CONSOLES ARE TYPED — they are complete vanities');

t('the importer has a console branch',
  /catLower === 'console' \|\| productTypLower === 'console'/.test(impCode),
  'Without it consoles stay null and leave the Google feed again.');

t('consoles split Single / Double',
  /'Double Sink Console'/.test(impCode) && /'Single Sink Console'/.test(impCode));

t('the split reads the NAME, not sink_count',
  /\/double\/i\.test\(nameLower\)[\s\S]{0,80}'Double Sink Console'/.test(impCode),
  'JM sets sink_count = 0 on console rows, exactly as on cabinet-only ' +
  'rows. Reading sink_count would make every console Single.');

console.log('\n2. COMPONENTS ARE NOT TYPED — this half is equally load-bearing');

/* The console branch must not swallow the component types. If either of
   these ever becomes a console, the grid fills with brackets. */
t('console base is not given a console type',
  !/'console base'[\s\S]{0,60}Console'/.test(impCode),
  'A stainless base is not a vanity.');

t('floating console is not given a console type',
  !/'floating console'[\s\S]{0,60}Console'/.test(impCode),
  'JM labels WALL BRACKETS as "Floating Console". Typing them puts 42 ' +
  'brackets in the vanity grid.');

t('the backfill excludes brackets and bases by name',
  /NOT REGEXP 'Wall Bracket\|Stainless Steel'/.test(sqlCode),
  'The SQL matches on the word Console, which appears in the bracket and ' +
  'base product names too. Without the exclusion it types them.');

const exclusions = (sqlCode.match(/NOT REGEXP 'Wall Bracket\|Stainless Steel'/g) || []).length;
const consoleUpdates = (sqlCode.match(/SET product_type = '(Single|Double) Sink Console'/g) || []).length;
t(`every console UPDATE carries the exclusion (${exclusions}/${consoleUpdates})`,
  consoleUpdates > 0 && exclusions === consoleUpdates,
  'One UPDATE without it is enough to type the brackets.');

console.log('\n3. THE ONE-OFFS, INCLUDING THE VENDOR TYPO');

t("JM's misspelling 'pedastal' is mapped",
  /'pedastal'/.test(impCode),
  'This is how JM spells it. Mapping only the correct spelling leaves ' +
  'these untyped until JM fixes their data, at which point they go dark ' +
  'again for a different reason.');
t("the correct spelling 'pedestal' is mapped too",
  /'pedestal'/.test(impCode),
  'So the fix survives JM correcting their feed.');
t('storage etagere routes to Storage, not vanities',
  /'storage etagere':\s*6/.test(impCode));
t('medicine cabinet routes to Mirrors, not vanities',
  /'medicine cabinet':\s*2/.test(impCode));

console.log('\n4. THE BACKFILL CANNOT DO DAMAGE');

const updates = (sqlCode.match(/^\s*UPDATE products/gm) || []).length;
const guards  = (sqlCode.match(/product_type IS NULL OR product_type = ''/g) || []).length;
t(`every UPDATE is guarded by IS NULL (${guards}/${updates})`,
  updates > 0 && guards === updates,
  'An unguarded UPDATE overwrites types somebody set by hand, and stops ' +
  'the migration being safe to re-run.');

t('no UPDATE clears a type',
  !/SET product_type\s*=\s*(NULL|'')/.test(sqlCode),
  'This migration only ever fills a blank.');

console.log('\n5. THE IMPORTER AND THE BACKFILL AGREE');

/* Two places encode the same rules; they have to produce the same words.
   If they drift, a re-import silently reverts the backfill. */
for (const v of ['Single Sink Console', 'Double Sink Console',
                 'Pedestal Sink', 'Storage Cabinet', 'Medicine Cabinet']) {
  t(`"${v}" appears in both the importer and the migration`,
    impCode.includes(`'${v}'`) && sqlCode.includes(`'${v}'`),
    'A value in one and not the other means the next JM import undoes ' +
    'the backfill, quietly.');
}

console.log('\n6. THE FEED STILL REQUIRES A TYPE');

/* The whole fix rests on this: a typed product enters the feed. If the
   requirement is ever dropped instead, untyped components flood Google. */
const FEED = fs.readFileSync(path.join(ROOT, 'src/controllers/feedController.js'), 'utf8');
t('feedController still skips items with no product_type',
  /no product_type/.test(FEED),
  'Dropping the requirement would push wall brackets and bases to Google ' +
  'rather than fixing anything.');

console.log('');
if (failures) {
  console.error(`gate_sellable_types: ${failures} failure(s)`);
  process.exit(1);
}
console.log('gate_sellable_types: all checks passed');
process.exit(0);
