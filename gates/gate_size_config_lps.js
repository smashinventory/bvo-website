#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_size_config_lps.js

   The two size+config paid landing pages — BVO_GOOGLE_ADS_KEYWORD_PLAN
   §5 #6 (60 inch double sink vanity, 6,600/mo) and §5 #8 (72 inch double
   sink vanity, 4,400/mo) — plus the objection module they and the other
   two paid LPs now carry.

   ── WHAT THIS GATE IS ACTUALLY DEFENDING ──
   Four failures, each of which ships green and costs money quietly:

   1. The showcase fills with SINGLE sinks under a headline promising
      doubles. _slugToProductMatch matched "double-sink" as a PREFIX, and
      these slugs lead with the width. The strip would still be full, so
      nothing looks broken — the nine products are simply wrong, on the
      page an ad is paying to land on.
   2. The objection module silently does not render. forRender() returns
      null on a falsy second argument, which is exactly what a typo in
      the slug key produces. §8.5a gate item 3 fails and nobody notices,
      because a missing reassurance block leaves no gap on the page.
   3. One of the four paid LPs gets added to the hub. The owner's
      instruction is "only accessed by the ad or by organic search
      results"; a hub link is not a visual regression, it is a silent
      breach of that.
   4. The block ORDER rots. Construction-first argues the cabinet, which
      every dealer does and no anxious buyer believes. resolve() forces
      the two ends, so this asserts the forcing still happens rather than
      trusting the map.

   Run:  node gates/gate_size_config_lps.js
   ═══════════════════════════════════════════════════════════════════════ */

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let failures = 0;
function ok(cond, msg) {
  if (cond) { console.log(`  ok   ${msg}`); }
  else      { console.log(`  FAIL ${msg}`); failures++; }
}
function section(s) { console.log(`\n${s}`); }

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SIZE_LPS = ['60-inch-double-sink-vanity', '72-inch-double-sink-vanity'];
const PAID_LPS = ['solid-wood-bathroom-vanity', 'luxury-bathroom-vanity', ...SIZE_LPS];

/* ── 1. the migration exists and says what it must ───────────────────── */
section('1. migration 037');

const MIG = 'database/migrations/037_size_config_lps.sql';
ok(fs.existsSync(path.join(ROOT, MIG)), `${MIG} exists`);
const mig = read(MIG);

for (const slug of SIZE_LPS) {
  ok(mig.includes(`('${slug}',`), `${slug}: row present`);
}

/* The four-places rule. The URL is the slug; H1 and title and the body
   must carry the same phrase. Checked as literal strings because that is
   what a copy-edit breaks. */
const PHRASES = {
  '60-inch-double-sink-vanity': '60 Inch Double Sink Vanity',
  '72-inch-double-sink-vanity': '72 Inch Double Sink Vanity',
};
for (const [slug, phrase] of Object.entries(PHRASES)) {
  const row = mig.slice(mig.indexOf(`('${slug}',`));
  const end = row.indexOf("'inspiration')");
  const body = row.slice(0, end > 0 ? end : 4000);
  ok(body.includes(`'${phrase}',`),            `${slug}: H1 is exactly "${phrase}"`);
  ok(body.includes(`'${phrase} | `),           `${slug}: meta_title opens on the phrase`);
  ok(body.toLowerCase().includes(phrase.toLowerCase().replace('Inch', 'inch')),
                                               `${slug}: phrase appears in the body copy`);
  ok(body.includes('{{contact_hours}}'),       `${slug}: hours are the token, not typed`);
  ok(!/\bcolour\b/i.test(body),                `${slug}: US spelling`);
}

/* Superlatives and overclaims.
   ⚠️ SCANNED OVER THE COPY ONLY, not the whole file. The verify block at
   the bottom deliberately contains `content LIKE '%all solid wood%'` — an
   assertion that the phrase is ABSENT. A whole-file scan reads that as the
   phrase being present and fails on its own safety check, which is how the
   first run of this gate failed. */
const copyRegion = mig.slice(0, mig.indexOf('-- ── Verify 1'));
for (const banned of ['the only retailer', 'lowest price', 'best price',
                      'industry-leading', 'unmatched', 'all solid wood']) {
  ok(!copyRegion.toLowerCase().includes(banned), `migration copy does not say "${banned}"`);
}

/* ── 2. the showcase matches DOUBLE sinks, not a prefix ──────────────── */
section('2. slug -> product match');

const ctrlPath = 'src/controllers/inspirationController.js';
const ctrl = read(ctrlPath);

ok(/\(\^\|-\)double-sink\(-\|\$\)/.test(ctrl),
   'double-sink is matched anywhere in the slug, not just as a prefix');
ok(/\(\^\|-\)single-sink\(-\|\$\)/.test(ctrl),
   'single-sink is matched the same way');
ok(!/slug\.startsWith\('double-sink-'\)/.test(ctrl),
   'the old prefix-only double-sink test is gone');

/* Prove it, rather than trusting the regex by eye. This is the assertion
   that would have caught the original bug. */
const reDouble = /(^|-)double-sink(-|$)/;
const reSingle = /(^|-)single-sink(-|$)/;
ok(reDouble.test('60-inch-double-sink-vanity'),  'regex: 60-inch-double-sink-vanity is a double');
ok(reDouble.test('72-inch-double-sink-vanity'),  'regex: 72-inch-double-sink-vanity is a double');
ok(reDouble.test('double-sink-vanity-ideas'),    'regex: the original prefix case still matches');
ok(!reDouble.test('single-sink-vanity-ideas'),   'regex: a single-sink guide is not a double');
ok(reSingle.test('single-sink-vanity-ideas'),    'regex: single-sink still matches');
ok(!reSingle.test('60-inch-double-sink-vanity'), 'regex: a double is not also a single');

/* The width read. A 60in page must not show 72in cabinets. */
const reSize = /^(\d{2})-inch-/;
for (const [slug, n] of [['60-inch-double-sink-vanity', 60], ['72-inch-double-sink-vanity', 72]]) {
  const m = slug.match(reSize);
  ok(m && parseInt(m[1], 10) === n, `regex: ${slug} reads width ${n}`);
}

/* ── 3. the showcase is the long strip, not the four-product courtesy ── */
section('3. showcase overrides');

for (const slug of SIZE_LPS) {
  ok(new RegExp(`'${slug}':\\s*\\{[^}]*count:\\s*9`).test(ctrl),
     `${slug}: showcase count is 9, matching the other paid LPs`);
  ok(new RegExp(`'${slug}':\\s*\\{[^}]*allLabel:\\s*'See more models'`).test(ctrl),
     `${slug}: button reads "See more models"`);
}

/* ── 3b. the strip shows VANITIES, not countertops ───────────────────
   Found live 2027-01-02, after this gate had already passed: the
   60in page returned nine "60in Double Top ... w/ Sink" countertops,
   because a 60in double top is 60 inches wide, has two sink cutouts,
   and outranks the cabinets on demand_score. Every filter the query
   had, it matched.

   This section is the gate admitting what it cannot do. Asserting the
   restriction is PRESENT is a code check and belongs here. Asserting
   the nine products are actually cabinets is a DATA check, and no
   amount of reading this file will do it — it needs the live page.
   That step is in the push script's checklist, deliberately. */
for (const slug of PAID_LPS) {
  ok(new RegExp(`'${slug}':\\s*\\{[^}]*types:\\s*_VANITY_WITH_TOP`).test(ctrl),
     `${slug}: showcase restricted to vanity product types`);
}
ok(/const _VANITY_WITH_TOP\s*=\s*\['Single Sink Vanity With Top', 'Double Sink Vanity With Top'\]/.test(ctrl),
   'the two type strings are products.product_type verbatim');
ok(/p\.product_type IN \(/.test(ctrl),
   'the query actually applies the type restriction');
ok(/Array\.isArray\(_ovr\.types\) && _ovr\.types\.length/.test(ctrl),
   'the restriction is guarded, so the 49 other guides are unchanged');

/* The same two strings must be the ones pathFilters maps its sink facet
   onto. Two hand-maintained copies of a product_type string is how one
   of them goes stale and a page silently empties. */
const pf = require(path.join(ROOT, 'src/config/pathFilters'));
const pfSink = require(path.join(ROOT, 'src/config/pathFilters'))
  && fs.readFileSync(path.join(ROOT, 'src/config/pathFilters.js'), 'utf8');
for (const t of ['Single Sink Vanity With Top', 'Double Sink Vanity With Top']) {
  ok(pfSink.includes(`'${t}'`), `pathFilters still knows the type "${t}"`);
}
void pf;

/* ── 4. the objection module renders on all four paid LPs ───────────── */
section('4. objection module');

ok(/require\('\.\.\/config\/objectionBlock'\)/.test(ctrl),
   'inspirationController requires the objection module');
ok(/_PAID_LP_OBJECTIONS/.test(ctrl),
   'the paid-LP list exists');
ok(/objectionBlocks:\s*_PAID_LP_OBJECTIONS\[page\.slug\]/.test(ctrl),
   'objectionBlocks is threaded onto the guide render');

const objection = require(path.join(ROOT, 'src/config/objectionBlock'));

/* Load the map out of the controller rather than retyping it: a gate that
   carries its own copy of the thing it checks proves nothing. */
const mapSrc = ctrl.slice(ctrl.indexOf('const _PAID_LP_OBJECTIONS'));
for (const slug of PAID_LPS) {
  ok(mapSrc.includes(`'${slug}':`), `${slug}: listed as a paid LP`);
}

/* Every key named in the map must be a real block. A typo here renders
   the module with that panel silently missing. */
const named = [...mapSrc.slice(0, mapSrc.indexOf('\n};')).matchAll(/'([a-z]+)'(?=[,\]])/g)]
  .map(m => m[1])
  .filter(k => !PAID_LPS.includes(k));
const unknown = [...new Set(named)].filter(k => !objection.BLOCKS[k]);
ok(unknown.length === 0,
   `every block key in the map exists${unknown.length ? ' — unknown: ' + unknown.join(', ') : ''}`);

/* The two fixed ends, asserted through resolve() rather than by reading
   the map — resolve() is what actually decides, and it corrects a caller
   that gets this wrong. */
const resolved = objection.resolve(['cost', 'construction', 'expert', 'fit']);
ok(resolved[0] && resolved[0].key === 'expert',
   'resolve() forces the expert panel first, whatever the caller asked for');
ok(resolved[resolved.length - 1] && resolved[resolved.length - 1].key === 'construction',
   'resolve() forces construction last — it is substantiation, not the argument');
ok(resolved.length === Object.keys(objection.BLOCKS).length,
   'resolve() returns every block, none dropped');

/* ── 5. the view renders it, and only when it is there ──────────────── */
section('5. the view');

const view = read('views/pages/inspiration-guide.ejs');
ok(view.includes("include('../partials/objection-block')"),
   'inspiration-guide.ejs includes the objection partial');
ok(/typeof objectionBlocks !== 'undefined' && objectionBlocks && objectionBlocks\.length/.test(view),
   'the include is guarded, so the 50 guides render unchanged');
ok(view.includes('.bvo-objections__item--expert'),
   'the expert panel keeps its full-width styling on this template too');

/* ── 6. the paid LPs stay orphaned from the hub ─────────────────────── */
section('6. orphaned from the hub');

/* CATEGORIES is the hub. Any paid LP appearing in it breaks the owner's
   standing instruction that these are reachable by ad or organic only.

   ⚠️ TWO PRECISION PROBLEMS, BOTH OF WHICH FAILED THIS GATE FIRST RUN.
   1. The block opens with a comment that NAMES solid-wood-bathroom-vanity
      and luxury-bathroom-vanity, precisely to warn the next person not to
      add them. Stripping comments is what makes the check about the list
      rather than about the documentation of the list.
   2. 'luxury-bathroom-vanity-ideas' is a genuine hub guide and contains
      'luxury-bathroom-vanity' as a substring. Matching the quoted literal
      is the difference between "is this slug in the hub" and "does some
      longer slug start with it". */
const stripJsComments = s => s
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/^\s*\/\/.*$/gm, ' ');
const catSrc = stripJsComments(
  ctrl.slice(ctrl.indexOf('const CATEGORIES'),
             ctrl.indexOf('/* ── Slug → product filter mapping')));
for (const slug of PAID_LPS) {
  ok(!catSrc.includes(`'${slug}'`), `${slug}: absent from the hub CATEGORIES`);
}
/* Prove the precision, so a future loosening of the match is caught here
   rather than by someone wondering why the gate never fires. */
ok(catSrc.includes("'luxury-bathroom-vanity-ideas'"),
   'the real luxury IDEAS guide is still in the hub — this check is exact, not prefix');

/* ── 7. the migration does not disturb what is already live ────────── */
section('7. blast radius');

ok(!/UPDATE\s+pages/i.test(mig),      'migration 037 contains no UPDATE on pages');
ok(!/DELETE\s+FROM\s+pages/i.test(mig.replace(/^--.*$/gm, '')),
                                      'no DELETE outside the rollback comment');
ok(/INSERT IGNORE INTO pages/.test(mig),
   'INSERT IGNORE, so a re-run is a no-op rather than a duplicate-key abort');

/* ── result ─────────────────────────────────────────────────────────── */
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} failure(s)\n`);
process.exit(failures === 0 ? 0 : 1);
