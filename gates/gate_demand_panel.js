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

check(/module\.exports = \{[\s\S]*?TRENDS_INNER/.test(util),
      'jmvDemand exports TRENDS_INNER');
check(/require\(['"]\.\.\/utils\/jmvDemand['"]\)/.test(admin),
      'the admin dashboard imports it rather than defining its own');
check(/require\(['"]\.\.\/utils\/jmvDemand['"]\)/.test(insp),
      'the public guide controller imports it too');

/* ── THE BASIS, REWRITTEN 2026-12-28 ──────────────────────────────
   This gate used to assert the OPPOSITE of what it asserts now, and the
   reason is worth keeping where the next person will read it.

   It demanded `MAX(m.demand_min) AS grp_max`, on the stated grounds that
   "one vanity is several SKUs sharing a group_number, and summing raw rows
   double-counts". Both halves were false, and getFinancials had already
   proved so on 2026-09-10: group_number is JM's SERIES code (group 157 is
   309 SKUs across 7 sizes), and ZERO of 71 groups hold both a Cabinet and
   a Top, so there was no within-group duplication to collapse.

   A gate that enforces the wrong rule is worse than no gate — it defends
   the bug. The real duplication is the combo SKU, whose quantity is
   min(base, top), and the fix is a predicate. These checks enforce that. */
check(!/MAX\(m\.demand_min\)/.test(util),
      'the group pivot is GONE from the shared fragment');
check(/m\.demand_min AS units/.test(util),
      'one SKU, one quantity — demand_min is carried through unaggregated');
check(!/GROUP BY/.test(util.slice(util.indexOf('const TRENDS_INNER'),
                                  util.indexOf('function cutoffFor'))),
      'TRENDS_INNER has no GROUP BY at all');
check(/AND \$\{NOT_A_COMBO\}/.test(util) && /AND \$\{NOT_A_SAMPLE\}/.test(util),
      'TRENDS_INNER applies both the combo and sample predicates');
check(/m\.is_valid = 1/.test(util),
      'invalid movement rows are still excluded');

/* ── ONE definition of "what a combo is" ──────────────────────────
   getFinancials and the trends charts must agree, or the financials page
   and the dashboard will disagree about what they are counting. The
   controller declaring its own copy is exactly how that drift starts. */
check(/module\.exports = \{[\s\S]*?NOT_A_COMBO/.test(util),
      'jmvDemand exports NOT_A_COMBO');
check(!/^\s*const (ASSEMBLED_TYPES|NOT_A_COMBO|NOT_A_SAMPLE) =/m.test(admin),
      'the controller does not redeclare the combo rule locally');
check(/NOT_A_COMBO/.test(admin) && /getFinancials/.test(admin),
      'the controller uses the imported rule');

/* No executable remnant of the old basis. Comments may discuss it — that
   is the point of the comments — so only real code is checked. */
const adminCode = admin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const utilCode  = util .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
check(!/grp_max|DEDUPED_INNER/.test(adminCode + utilCode),
      'no grp_max or DEDUPED_INNER survives in executable code');

/* ── 1a. NO ABSOLUTE UNITS REACH THE PUBLIC PAGE ──────────────────
   Owner decision 2026-12-28. The unit counts are James Martin's warehouse
   drawdown across all their dealers. Publishing them hands a competitor a
   running read on JM's volume, for no benefit BVO does not already get
   from the share. The defence is structural, not cosmetic: the row object
   carries no units field, so the template cannot print one by accident.

   The denominator is every finish in the window, not the twelve shown. If
   the shares summed to 100%, one known absolute would let anyone invert
   the whole chart. These checks enforce both halves. */
console.log('\n-- no absolute units on the public page --');
const fdBody = util.slice(util.indexOf('async function finishDemand'));
check(!/\bunits:\s/.test(fdBody),
      'finishDemand returns no units field on the row');
check(/share:\s*Math\.round\(\(Number\(r\.units\) \/ total\)/.test(fdBody),
      'share is computed against the full-window total');
check(!/LIMIT \?/.test(fdBody),
      'the query is NOT limited — the tail must be in the denominator');
check(/rows\.slice\(0, Number\(limit\)/.test(fdBody),
      'the limit is applied after the total, in JS');
check(/r\.share\.toFixed\(1\)/.test(read('views/pages/inspiration-guide.ejs')),
      'the view prints share, to one decimal');
check(!/r\.units/.test(read('views/pages/inspiration-guide.ejs')),
      'the view references no units field at all');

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
