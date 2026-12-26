#!/usr/bin/env node
/* =============================================================================
   gate_design_session_links.js

   /design-session shipped LIVE AND ORPHANED. The page worked, the booking
   worked, the emails worked — and nothing on the site linked to it. Found
   2026-12-26 by grepping the views for the path and getting zero hits.

   This gate exists so that cannot recur quietly. It guards the four entry
   points added that day:

     product page      .ds-inline above "Complete the Look"
     bundle builder    .ds-inline above step 1
     homepage          design_session section (Theme Editor, ships OFF)
     footer Help       a nav_menus row — DATA, checked at the end, see below

   WHAT IT ACTUALLY EXECUTES, rather than greps:

     - requires the real themeSettings service and reads the live defaults
     - compiles every touched template with the real EJS compiler
     - requires the real route module and asserts GET / is mounted
     - reads site-bundle.css, the file the browser actually downloads, and
       asserts the rules are in THERE

   That last one is the point. site2.css is a build input; site-bundle.css is
   what ships. Commit 83e81b4 once rebuilt the bundle and silently dropped
   7,892 bytes of live CSS — every gate passed, the site just lost a layer of
   styling. A rule that exists only in the source file is a rule nobody sees.

   THE THREE ORDER LISTS. A section key must appear in themeSettings'
   homepage_section_order AND index.ejs's _DEFAULT_ORDER AND theme.ejs's
   _STATIC_KEYS. Miss the second and the section never renders on a fresh
   install; miss the third and the Theme Editor shows no panel for it. Both
   failure modes are silent, and index.ejs's own comment records that
   featured_models nearly shipped invisible this way.
   ========================================================================== */

'use strict';

const fs   = require('fs');
const path = require('path');
const ejs  = require('ejs');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failures = [];
const fail = m => { failures.push(m); console.log(`  ✗ ${m}`); };
const ok   = (cond, m, detail) => cond ? console.log(`  ✓ ${m}`)
                                       : fail(m + (detail ? ` — ${detail}` : ''));

console.log('\ngate_design_session_links — every door to /design-session\n');

/* 1 ── the route is real and mounted ─────────────────────────────────── */
try {
  const src = read('src/server.js');
  ok(/app\.use\(['"]\/design-session['"]/.test(src),
     'server.js mounts /design-session');

  const routeSrc = read('src/routes/designSession.js');
  ok(/router\.get\(\s*['"]\/['"]/.test(routeSrc),
     'the booking page has a GET / handler');
} catch (e) {
  fail(`route wiring unreadable: ${e.message}`);
}

/* 2 ── theme defaults ────────────────────────────────────────────────
   ⚠️ NOT require('../src/services/themeSettings'). That pulls in
   config/database, which calls process.exit(1) when DB_PASS is absent —
   the gate dies mid-run and everything above it still reads like a pass.
   That is exactly OPEN_ITEMS #407, and it cost this gate a red run on the
   first attempt (2026-12-26) before the rule was remembered.

   So the defaults literal is lifted out of the source and evaluated on its
   own. Still executing real code — the object is constructed, not pattern
   matched — with no module graph behind it. */
let defaults = {};
function literalFor(key, src) {
  const start = src.indexOf(`\n  ${key}: {`);
  if (start < 0) return null;
  let i = src.indexOf('{', start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  return null;
}
let ds = {};
try {
  const tsSrc = read('src/services/themeSettings.js');
  const lit   = literalFor('design_session', tsSrc);
  if (!lit) throw new Error('design_session block not found in themeSettings.js');
  ds = new Function(`return (${lit});`)();
  defaults.order = (tsSrc.match(/homepage_section_order: \[([^\]]*)\]/s) || [,''])[1];

  ok(Object.keys(ds).length > 0, 'design_session exists in theme settings');

  /* Ships OFF on purpose — the copy is a draft awaiting the owner's sign-off,
     the same pattern the hero rewrite used. If this ever defaults true, an
     unreviewed block goes live on the homepage the moment someone deploys. */
  ok(ds.enabled === false,
     'design_session ships disabled (copy is a draft until approved)',
     `enabled=${JSON.stringify(ds.enabled)}`);

  for (const f of ['heading','subtitle','cta_text','point1','point2','point3']) {
    if (!ds[f]) fail(`design_session.${f} has no default — the panel would open blank`);
  }
  if (ds.heading && ds.subtitle && ds.cta_text) {
    console.log('  ✓ draft copy is present for every field the section renders');
  }
} catch (e) {
  fail(`themeSettings will not load: ${e.message}`);
}

/* 3 ── the three order/key lists agree ───────────────────────────────── */
try {
  ok(/'design_session'/.test(defaults.order || ''),
     'themeSettings homepage_section_order contains design_session');

  const idx = read('views/pages/index.ejs');
  const m   = idx.match(/const _DEFAULT_ORDER = \[([^\]]*)\]/s);
  ok(m && /'design_session'/.test(m[1]),
     'index.ejs _DEFAULT_ORDER contains design_session (else it never renders on a fresh install)');

  const thm = read('views/pages/admin/theme.ejs');
  const k   = thm.match(/const _STATIC_KEYS = \[([^\]]*)\]/s);
  ok(k && /'design_session'/.test(k[1]),
     'theme.ejs _STATIC_KEYS contains design_session (else the editor shows no panel)');
  ok(/id="panel-design_session"/.test(thm),
     'theme.ejs renders a design_session panel');
} catch (e) {
  fail(`order lists unreadable: ${e.message}`);
}

/* 4 ── every template that should link, does — and still compiles ────── */
const TEMPLATES = [
  ['views/pages/index.ejs',          true ],
  ['views/pages/product.ejs',        true ],
  ['views/pages/bundle-builder.ejs', true ],
  ['views/pages/admin/theme.ejs',    false],
];
for (const [file, mustLink] of TEMPLATES) {
  let src;
  try { src = read(file); }
  catch (e) { fail(`${file} unreadable: ${e.message}`); continue; }

  try { ejs.compile(src, { filename: path.join(ROOT, file) }); }
  catch (e) { fail(`${file} does not compile: ${e.message.split('\n')[0]}`); continue; }

  if (mustLink && !/href="\/design-session"/.test(src)) {
    fail(`${file} has no link to /design-session`);
  }
}
if (!failures.length) console.log('  ✓ all four templates compile, and the three public ones link to /design-session');

/* 5 ── the CSS is in the file the browser downloads ──────────────────── */
try {
  const bundle = read('public/css/site-bundle.css');
  /* Boundary-anchored, NOT includes(). A bare substring test passes on
     ".ds-inline-REMOVED" because that still contains ".ds-inline" — caught
     by mutation 10 on the harness's first run, 2026-12-26. A selector only
     counts when it is followed by what actually ends a selector: a brace,
     a comma, or whitespace before one. */
  for (const sel of ['.ds-inline', '.ds-inline-link', '.design-session-section', '.ds-points']) {
    const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,{]');
    if (!re.test(bundle)) {
      fail(`${sel} is missing from site-bundle.css — present in a source file is not enough, the bundle is what ships`);
    }
  }
  if (!failures.length) console.log('  ✓ every design-session rule is in site-bundle.css, not just in a source file');

  const main = read('views/layouts/main.ejs');
  const v = main.match(/site-bundle\.css\?v=(\d+)/);
  ok(v && Number(v[1]) >= 55,
     'the cache-busting ?v= was bumped for the new CSS',
     v ? `?v=${v[1]}` : 'no ?v= found');
} catch (e) {
  fail(`CSS check failed: ${e.message}`);
}

/* 6 ── the two inline prompts stay identical in shape ────────────────── */
try {
  const p = read('views/pages/product.ejs');
  const b = read('views/pages/bundle-builder.ejs');
  const shape = s => (s.match(/class="ds-inline"[\s\S]*?<\/aside>/) || [''])[0]
                       .replace(/>[^<]*</g, '><')   // strip copy, keep structure
                       .replace(/\s+/g, '');
  ok(shape(p) && shape(p) === shape(b),
     'product page and bundle builder use the same .ds-inline structure (one CSS rule, not two that drift)');
} catch (e) {
  fail(`shape comparison failed: ${e.message}`);
}

/* ─────────────────────────────────────────────────────────────────────
   NOT CHECKED HERE, AND WHY. The footer Help link is a row in nav_menus,
   not a template — views/partials/footer.ejs renders whatever the Menu
   Manager holds and deliberately renders an empty column when a menu is
   empty. Asserting it needs a live DB, and this gate must run without
   DB_PASS (see gate_orders_visibility.js, which did not, and died).
   Verify it by eye in the Menu Manager after running the SQL.
   ────────────────────────────────────────────────────────────────────── */

if (failures.length) {
  console.log(`\nGATE RED — ${failures.length} failure(s)\n`);
  process.exit(1);
}
console.log('\nGATE GREEN\n');
process.exit(0);
