#!/usr/bin/env node
'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * gate_positioning_claims.js — every published claim needs a receipt.
 *
 *   node gates/gate_positioning_claims.js
 *
 * This gate EXECUTES src/config/claims.js and runs its predicates. It does not
 * grep the register for the word "substantiated" and call that a pass — a gate
 * that only reads text can be satisfied by a comment.
 *
 * It fails when:
 *   - any claim is 'unsubstantiated' or 'contradicted'
 *   - a 'substantiated' claim has no receipt
 *   - a guarded phrase appears in shipped source with no registered claim
 *   - the register's own shape has rotted (missing fields, unknown status)
 *
 * It does NOT fail on 'owner_stated'. Those are reported, because a business
 * genuinely can stand behind its own word — but they are counted so the number
 * cannot quietly grow.
 * ─────────────────────────────────────────────────────────────────────────── */

const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const reg  = require(path.join(ROOT, 'src/config/claims'));

let fail = 0, pass = 0;
const red = s => `\x1b[31m${s}\x1b[0m`, grn = s => `\x1b[32m${s}\x1b[0m`,
      yel = s => `\x1b[33m${s}\x1b[0m`;

function ok(cond, label) {
  if (cond) { pass++; }
  else { fail++; console.log(red('FAIL') + '  ' + label); }
}

const VALID_STATUS = new Set(['substantiated', 'owner_stated', 'unsubstantiated', 'contradicted', 'puffery', 'drafted']);

// ── 1. the register is shaped like a register ───────────────────────────────
ok(Array.isArray(reg.CLAIMS) && reg.CLAIMS.length > 0, 'CLAIMS is a non-empty array');
ok(Array.isArray(reg.GUARDED_PHRASES) && reg.GUARDED_PHRASES.length > 0,
   'GUARDED_PHRASES is a non-empty array');

const seen = new Set();
for (const c of reg.CLAIMS) {
  const id = c && c.id ? c.id : '(no id)';
  ok(typeof c.id === 'string' && c.id.length > 0,        `${id}: has an id`);
  ok(!seen.has(c.id),                                     `${id}: id is unique`);
  seen.add(c.id);
  ok(typeof c.text === 'string' && c.text.length > 10,    `${id}: has claim text`);
  /* `surfaces` must account for every place a claim appears — that is the
     only record of what is live, since the gate cannot read the `pages`
     table. Until 2026-12-28 it also had to be non-empty, which meant a claim
     could only be registered AFTER its copy shipped. That is backwards: the
     register is supposed to be how you earn the right to say something, so
     pre-registering a confirmed fact before writing the page is the correct
     order, not an omission.
     `published: false` is that state, and it is deliberately narrow — the
     pair of assertions below means an unpublished claim must have NO
     surfaces and a published one must have at least one, so the flag cannot
     be used to hide a live claim from the register. */
  if (c.published === false) {
    /* 'drafted' is the exception, and naming the surface is the point of it.
       The rule above exists so `published: false` cannot hide a LIVE claim
       from the register — a claim with no surfaces is a claim nobody can
       check. A drafted claim is copy written and waiting on verification,
       and recording which page it is destined for is what lets the owner
       find it and what lets the push script refuse to ship that page. The
       hard rule that keeps this honest lives below: drafted may never be
       published. Both together mean "we know where this goes, and it is
       not there yet". */
    ok(c.status === 'drafted' ||
       (Array.isArray(c.surfaces) && c.surfaces.length === 0),
       `${id}: registered ahead of publication, so names no surfaces`);
    ok(typeof c.note === 'string' && c.note.length > 40,
       `${id}: unpublished claims carry a note saying what must stay true`);
  } else {
    ok(Array.isArray(c.surfaces) && c.surfaces.length > 0,
       `${id}: names where it is published`);
  }
  ok(VALID_STATUS.has(c.status),                          `${id}: status is a known value`);
  if (c.status === 'substantiated') {
    ok(typeof c.receipt === 'string' && c.receipt.length > 20,
       `${id}: substantiated, so it must carry a receipt`);
  }
  if (c.status === 'owner_stated') {
    ok(typeof c.note === 'string' && c.note.length > 20,
       `${id}: owner-stated, so it must say what is missing`);
  }
}

// ── 2. the predicates actually work (executed, not assumed) ─────────────────
ok(typeof reg.byId === 'function' && reg.byId(reg.CLAIMS[0].id) === reg.CLAIMS[0],
   'byId() resolves a real claim');
ok(reg.byId('__no_such_claim__') === null, 'byId() returns null for an unknown id');

const blocking = reg.blocking();
ok(Array.isArray(blocking), 'blocking() returns an array');
ok(blocking.every(c => c.status === 'unsubstantiated' || c.status === 'contradicted'),
   'blocking() returns only unsubstantiated/contradicted claims');
ok(reg.unreceipted().every(c => c.status === 'owner_stated'),
   'unreceipted() returns only owner-stated claims');

/* ⚠️ THE ONE RULE THAT MAKES 'drafted' SAFE. The status means "written, not
   live, not yet verified". If a drafted claim is also published, it is an
   unverified claim in front of a customer wearing a label that says it is
   fine. That is strictly worse than having no 'drafted' status at all, so
   this is a hard failure, not a report. */
ok((reg.drafted ? reg.drafted() : []).every(c => c.published !== true),
   "no 'drafted' claim is published");

// the predicate must be live, not a hardcoded list
const probe = { id: '__probe__', text: 'probe claim text here', surfaces: ['x'],
                status: 'unsubstantiated' };
reg.CLAIMS.push(probe);
ok(reg.blocking().some(c => c.id === '__probe__'),
   'blocking() recomputes — a newly added bad claim is caught');
reg.CLAIMS.pop();
ok(!reg.blocking().some(c => c.id === '__probe__'), 'probe removed cleanly');

// ── 3. guarded phrases in shipped source must be registered ─────────────────
const SOURCES = [
  'src/services/themeSettings.js',
  ...walk(path.join(ROOT, 'views')).filter(f => f.endsWith('.ejs')
      && !f.includes(`${path.sep}admin${path.sep}`)),
];

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

// strip comments first: an explanatory comment that names a phrase is not a
// published claim, and tripping on one trains people to ignore this gate.
function stripComments(src) {
  return src
    .replace(/<%#[\s\S]*?%>/g, ' ')        // ejs comment
    .replace(/<!--[\s\S]*?-->/g, ' ')      // html comment
    .replace(/\/\*[\s\S]*?\*\//g, ' ')     // block comment
    .replace(/^\s*\/\/.*$/gm, ' ');        // line comment
}

// Coverage means "this phrase is in the register at all", whatever its status.
// Filtering by status here would double-report a registered-but-unsubstantiated
// claim as BOTH unregistered and blocking, which sends the reader hunting for a
// missing entry that is right there. blocking() owns the status verdict.
const registeredPhrases = reg.CLAIMS.map(c => c.text.toLowerCase());

for (const rel of SOURCES) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  const body = stripComments(fs.readFileSync(abs, 'utf8')).toLowerCase();
  for (const phrase of reg.GUARDED_PHRASES) {
    if (!body.includes(phrase)) continue;
    const covered = registeredPhrases.some(t => t.includes(phrase));
    ok(covered,
       `guarded phrase "${phrase}" appears in ${path.relative(ROOT, abs)} `
       + 'with no registered claim covering it');
  }
}

// ── 3b. phrases that are FALSE may never appear, covered or not ────────────
// ⚠️ SEPARATE LOOP ON PURPOSE. §3 above asks "is this phrase registered?" and
// passes once a claim covers it. That is the wrong question for a superlative
// the sourced data contradicts: no register entry can make "longest warranty
// in the industry" true while Signature Hardware matches our 25 years and CNC
// Cabinetry beats it. So this fails on PRESENCE, with no escape hatch.
//
// Found 2026-12-13: warrantyComparison.FORBIDDEN_SUPERLATIVES had no consumer
// anywhere in the repo. The research identified the dangerous phrases and
// then nothing checked for them.
ok(Array.isArray(reg.NEVER_PUBLISHABLE) && reg.NEVER_PUBLISHABLE.length > 0,
   'NEVER_PUBLISHABLE is a non-empty array',
   'the false-superlative ban has lost its list');

// It must be the SAME list as the evidence file's, not a copy that can drift.
{
  const wc = require(path.join(ROOT, 'src/config/warrantyComparison'));
  ok(reg.NEVER_PUBLISHABLE === wc.FORBIDDEN_SUPERLATIVES,
     'the ban list is the one next to the sourced data, not a second copy',
     'claims.js has started maintaining its own copy — it will drift from the '
     + 'competitor rows the phrases are derived from');
  // And the data must still justify the ban. If every competitor fell behind
  // JMV, "longest" would become arguable and this list would need revisiting
  // rather than silently continuing to forbid a true statement.
  ok(wc.anyMatchesOrBeatsUs(),
     'the sourced rows still show a competitor matching or beating us',
     'no competitor now matches 25 years — re-check the sources before '
     + 'leaving these phrases banned');
}

for (const rel of SOURCES) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  const body = stripComments(fs.readFileSync(abs, 'utf8')).toLowerCase();
  for (const phrase of reg.NEVER_PUBLISHABLE) {
    ok(!body.includes(phrase),
       `false superlative "${phrase}" is absent from `
       + path.relative(ROOT, abs),
       'the sourced warranty rows contradict this phrase — it cannot be '
       + 'substantiated, only removed');
  }
}

// a phrase that is NOT in any source must not be reported — guards against a
// gate that cries wolf on every phrase in the list.
ok(!reg.GUARDED_PHRASES.includes('__never_appears__'),
   'guard list has no placeholder entries');

// ── 3b. the special-order disclosure must stay on the PDP (plan item A7) ────
// /pages/returns-policy tells customers that special order items "are marked
// as such on the product page", and JMV requires the non-cancelable terms be
// stated before checkout. Both of those are promises about THIS template, so
// the promise and the markup have to be checked together rather than trusted.
// Shipped missing: the claim was published on the policy page while the PDP
// said nothing at all, from launch until 2026-12-18.
{
  const pdp = fs.readFileSync(path.join(ROOT, 'views/pages/product.ejs'), 'utf8');
  const live = stripComments(pdp);          // a disclosure inside an EJS comment is not a disclosure
  ok(/product\.status\s*===\s*'special_order'/.test(live),
     'product.ejs branches on status === \'special_order\'');
  ok(/cannot be cancelled/i.test(live) && /cannot be\s*\n?\s*returned/i.test(live),
     'the special-order block states both non-cancelable and non-returnable');
}

// ── 3b2. a ban must never ship without an alternative ───────────────────────
// ⚠️ THIS CHECK EXISTS BECAUSE THE FILE FAILED THIS WAY ONCE.
// warrantyComparison.js shipped on 2026-12-13 with FORBIDDEN_SUPERLATIVES and
// no approved list at all. The effect was not caution, it was silence: a
// defensible 25-year term went three weeks with no headline, because the only
// guidance in the codebase said what could not be said. Owner's words,
// 2026-12-25: "no alternative suggestion like 'backed by one of the best
// warranties in the industry' vs 'the absolute best'. You have taken the path
// of absolute or nothing."
//
// So the rule is now structural: every banned phrase must resolve to an
// approved replacement, and every approved line must itself be clean.
{
  const wc = require(path.join(ROOT, 'src/config/warrantyComparison'));
  ok(Array.isArray(wc.APPROVED_CLAIMS) && wc.APPROVED_CLAIMS.length > 0,
     'warrantyComparison exports a non-empty APPROVED_CLAIMS list');

  for (const banned of wc.FORBIDDEN_SUPERLATIVES) {
    const alt = wc.useInstead(banned);
    ok(typeof alt === 'string' && alt.length > 10,
       `"${banned}" resolves to an approved alternative`);
  }

  // an "approved" line that contains a banned phrase would be worse than none
  for (const c of wc.APPROVED_CLAIMS) {
    const low = c.text.toLowerCase();
    ok(!wc.FORBIDDEN_SUPERLATIVES.some(b => low.includes(b)),
       `approved line is itself clean: "${c.text.slice(0, 44)}..."`);
    ok(typeof c.basis === 'string' && c.basis.length > 20,
       'each approved line records the row data that makes it true');
  }

  // the computed figure must match the table, so copy cannot drift from source
  const st = wc.standing();
  ok(st.medianYears === 1 && st.multiple === 25,
     `median ${st.medianYears}y and multiple ${st.multiple}x agree with ROWS`);
  ok(st.beatUs === 1 && st.equalUs === 1,
     'standing() still finds exactly one brand ahead and one level — the '
     + 'reason "the longest" stays banned and "among the longest" is allowed');
}

// ── 3c. the shipping claim must agree with the published policy (item #371) ─
// /pages/shipping-policy is the operative text: free shipping on MOST orders
// (AK, HI, PR, PO boxes, freight forwarders and storage facilities excluded),
// and 5 TO 12 business days. Two templates disagreed with it until 2026-12-22 —
// the PDP promised 5–10 days unqualified, and the bundle builder said "each item
// ships free" flat out. A customer who read the PDP and then the policy found
// two different promises, and the faster one was the one we wrote.
//
// Two-word trust badges are NOT checked and must not be: "Free Shipping" beside
// "Secure Checkout" is a label. The rule applies to prose that makes a promise.
{
  const SENTENCE_CLAIMS = [
    ['views/pages/product.ejs',        'detail-shipping line'],
    ['views/pages/bundle-builder.ejs', 'bb-subtitle'],
    ['views/pages/inspiration-guide.ejs', 'sidebar card'],
    ['views/pages/inspiration-hub.ejs',   'closing CTA'],
    ['views/partials/header.ejs',      'promo strip'],
    ['views/partials/footer.ejs',      'brand description'],
  ];
  for (const [rel, where] of SENTENCE_CLAIMS) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const body = stripComments(fs.readFileSync(abs, 'utf8'));
    // only the prose forms — "ships free", or "free shipping" followed by prose
    const prose = /ships? free(?! on most)|free shipping(?![ ]*<\/span>)/i.test(body);
    if (!prose) { pass++; continue; }
    ok(/most orders/i.test(body),
       `${rel} (${where}) qualifies its free-shipping claim with "most orders"`);
  }
  // the delivery window must not contradict the policy's 5-12
  const pdp = stripComments(fs.readFileSync(path.join(ROOT, 'views/pages/product.ejs'), 'utf8'));
  ok(!/5[–-]10 business days/i.test(pdp),
     'product.ejs no longer promises the stale 5-10 day window');
  ok(/5[–-]12 business days/i.test(pdp),
     'product.ejs states the policy\'s 5-12 business day window');
}

// ── 3d. the dead tagline must not come back (plan item R1) ──────────────────
// Removed 2026-12-22. It was a settings key and an admin field for a string no
// template read. If either reappears, someone has re-added a control that edits
// nothing — which is how it survived unnoticed for months the first time.
{
  const ts = fs.readFileSync(path.join(ROOT, 'src/services/themeSettings.js'), 'utf8');
  const te = fs.readFileSync(path.join(ROOT, 'views/pages/admin/theme.ejs'), 'utf8');
  ok(!/^\s*site_tagline\s*:/m.test(stripComments(ts)),
     'themeSettings.js defines no site_tagline default');
  ok(!/global\.site_tagline/.test(stripComments(te)),
     'the Theme Editor has no Tagline field');
}

// ── 4. the actual verdict ───────────────────────────────────────────────────
console.log('');
for (const c of (reg.drafted ? reg.drafted() : [])) {
  console.log(yel('DRAFTED') + `  ${c.id} — written, NOT live, awaiting verification`);
  for (const s of (c.surfaces || [])) console.log(`             surface: ${s}`);
}
for (const c of reg.unreceipted()) {
  console.log(yel('OWNER-STATED') + `  ${c.id} — no document behind this yet`);
}
for (const c of blocking) {
  fail++;
  console.log(red('BLOCKING') + `  ${c.id} [${c.status}] — ${c.note || c.text}`);
}

console.log('');
console.log(`${pass} checks passed, ${fail} failed, `
          + `${reg.unreceipted().length} claims on the owner's word alone.`);

if (fail) {
  console.log(red('\nRED.') + ' A claim is published that the business cannot back up.');
  process.exit(1);
}
console.log(grn('GREEN.') + ' Every published claim has a receipt or an owner behind it.');
