#!/usr/bin/env node
/**
 * gate_demand_panel.js
 *
 * Guards the live finish-demand panel shown to customers on
 * /inspiration/whats-selling-right-now.
 *
 * WHY THIS NEEDS A GATE AT ALL
 * The same movement numbers now appear in two places with two audiences:
 * the admin dashboard and a marketing page. Nobody cross-checks a marketing
 * page against a dashboard, so if the two ever compute demand differently
 * the public one is wrong and silently stays wrong. The definition therefore
 * lives in ONE module and both callers import it — this asserts that stays
 * true.
 *
 * It also guards the wording. The data is James Martin inventory drawdown,
 * not BVO's own sales, so the page may say "the collections we carry" and
 * must never say "our best sellers". That is a factual line, not a stylistic
 * one, and it is the kind of thing a well-meaning edit erases.
 */
'use strict';
const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fails = 0;
const ok    = m => console.log('  PASS  ' + m);
const bad   = m => { console.log('  FAIL  ' + m); fails++; };
const check = (c, m) => c ? ok(m) : bad(m);

console.log('\n=== gate_demand_panel ===\n');

/* ── 1. one definition ───────────────────────────────────────── */
console.log('-- one demand definition, two callers --');
const util  = read('src/utils/jmvDemand.js');
const admin = read('src/controllers/jmvReportsController.js');
const insp  = read('src/controllers/inspirationController.js');

check(/module\.exports = \{[^}]*DEDUPED_INNER/.test(util),
      'jmvDemand exports DEDUPED_INNER');
check(/require\(['"]\.\.\/utils\/jmvDemand['"]\)/.test(admin),
      'the admin dashboard imports it rather than defining its own');
check(!/^const DEDUPED_INNER = /m.test(admin),
      'the admin dashboard no longer defines DEDUPED_INNER locally');
check(/require\(['"]\.\.\/utils\/jmvDemand['"]\)/.test(insp),
      'the public guide controller imports it too');

/* The dedupe is the whole reason the number is trustworthy: one vanity is
   several SKUs sharing a group_number, and summing raw rows double-counts.
   Losing MAX(...) per group would inflate every public figure. */
check(/MAX\(m\.demand_min\) AS grp_max/.test(util),
      'the group dedupe (MAX per group) is still in the fragment');
check(/m\.is_valid = 1/.test(util),
      'invalid movement rows are still excluded');

/* ── 2. the panel fails quiet ─────────────────────────────────── */
console.log('\n-- failure behaviour --');
const fd = util.slice(util.indexOf('async function finishDemand'));
check(/catch\s*\(/.test(fd) && /return \{ days: safeDays, rows: \[\] \}/.test(fd),
      'a query error returns empty rows rather than throwing');
check(/rows\.length < minRows/.test(fd),
      'a too-small result set is suppressed (a 2-bar chart is not evidence)');

/* ── 3. the view renders nothing without BOTH marker and data ─── */
console.log('\n-- view gating --');
const view = read('views/pages/inspiration-guide.ejs');
check(/_MARKER\s*=\s*\/<div\\s\+data-bvo-panel=/.test(view),
      'the view keys off the marker, not a hardcoded slug');
check(/_hasPanel\s*=\s*_marked\s*\n?\s*&&\s*demandPanel/.test(view.replace(/\s+/g, m => m.includes('\n') ? '\n' : ' ')) ||
      /_marked[\s\S]{0,80}&&[\s\S]{0,40}demandPanel/.test(view),
      'the panel requires the marker AND data');
check(/_marked \? _raw\.split\(_MARKER\) : \[_raw\]/.test(view),
      'the marker is stripped even when the panel does not render');

/* ── 4. the wording stays honest ──────────────────────────────── */
console.log('\n-- wording --');
/* Whitespace-collapsed: the caption wraps across lines in the template, and
   an assertion that depends on where a line happens to break is a false
   failure waiting to happen. */
const viewFlat = view.replace(/\s+/g, ' ');
check(/collections we carry/i.test(viewFlat),
      'the caption scopes the claim to the collections BVO carries');
/* These would turn a marketplace observation into a claim about BVO's own
   order book, which the data does not support. */
for (const phrase of ['our best sellers', 'our top sellers', 'our most popular',
                      'we sell more', 'our sales data']) {
  check(!new RegExp(phrase, 'i').test(viewFlat),
        `the caption does not claim "${phrase}"`);
}

/* ── 5. no chart library crept in ─────────────────────────────── */
console.log('\n-- no CDN, no CSP change --');
/* ⚠️ STRIP COMMENTS FIRST. The first version of this assertion failed on
   the template's own EJS comment explaining WHY there is no chart library —
   a gate that trips on an explanation of itself trains people to ignore it.
   Same correction gate_positioning_claims made for the same reason. */
const viewCode = view
  .replace(/<%#[\s\S]*?%>/g, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ');
check(!/chart\.js|cdn\.jsdelivr|cdnjs\.cloudflare|unpkg\.com/i.test(viewCode),
      'the guide view pulls no chart library');
check(/bvo-demand__bar/.test(view) && /bvo-demand__bar/.test(read('public/css/site3.css')),
      'bars are CSS, and the CSS exists in site3.css');
/* site3.css is served standalone, not inside site-bundle.css, so a stale
   cache-buster means the panel renders unstyled for returning visitors. */
check(/site3\.css\?v=32/.test(view),
      'the site3 cache-buster was bumped for the new CSS');

console.log(fails === 0
  ? '\nAll assertions passed.\n'
  : `\nFAILED: ${fails} assertion(s)\n`);
process.exit(fails === 0 ? 0 : 1);
