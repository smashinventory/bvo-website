#!/usr/bin/env node
/* ============================================================
   gate_solid_wood_guide.js — build-plan item 3.3
   ------------------------------------------------------------
   Guards the solid-wood priming page and the showcase mechanism
   that carries it.

   ⚠️ WHAT THIS GATE CAN AND CANNOT SEE
   The page copy lives in the `pages` table, which no gate in this
   repo can read (see the standing note on gate_positioning_claims).
   So this gate scans the MIGRATION FILE, which is the only repo
   artifact holding those words. That means it catches a bad commit
   but NOT someone editing the page afterwards in the admin editor.
   Closing that hole needs a DB-connected gate and is not in scope.

   ⚠️ IT ALSO CUTS THE FILE AT THE VERIFY SELECT. The migration's own
   verify block tests for teaching remnants with LIKE '%dovetail%'.
   A naive scan would find "dovetail" in the gate's own safety net
   and fail. gate_vendor_hub learned this the hard way: a gate that
   trips on its own documentation is a gate people learn to ignore.
   ============================================================ */

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const ok   = m => console.log(`  ✓ ${m}`);
const bad  = m => { console.log(`  ✗ ${m}`); failed++; };
const check = (cond, pass, fail) => cond ? ok(pass) : bad(fail);

console.log('\ngate_solid_wood_guide');
console.log('─'.repeat(60));

/* ── Load ─────────────────────────────────────────────────── */
const MIG  = 'database/migrations/019_solid_wood_guide.sql';
const CTRL = 'src/controllers/inspirationController.js';
const VIEW = 'views/pages/inspiration-guide.ejs';
const OBJ  = 'src/config/objectionBlock.js';

let mig, ctrl, view, obj;
try {
  mig  = read(MIG);
  ctrl = read(CTRL);
  view = read(VIEW);
  obj  = read(OBJ);
} catch (e) {
  console.log(`  ✗ cannot read a required file: ${e.message}`);
  process.exit(1);
}

/* ── WHAT COUNTS AS "THE PAGE COPY" ────────────────────────────
   Only the UPDATE statement that writes the guide row: title, the two
   meta fields and the content HTML. NOT the rest of the file.

   The first attempt at this gate cut the file at the verify SELECT and
   scanned everything above it, which failed twice on its own paperwork:
   the header comment contains "how to check" (explaining what was
   removed) and "solid wood throughout" (recording the claim boundary).
   Both are the gate arguing FOR the rule and both read as violations.

   This is the same trap gate_vendor_hub fell into, and the same lesson:
   a gate must scan the artifact, never the commentary about it. */
const _stmt = mig.match(
  /\('solid-wood-bathroom-vanity',[\s\S]*?'inspiration'\);/
);
if (!_stmt) {
  console.log("  ✗ cannot locate the INSERT that creates the LP row — has the migration been restructured?");
  process.exit(1);
}
const copy = _stmt[0];

/* ── 1. It is a priming page, not the old teaching guide ──── */
console.log('\n1. The page is short and reassuring, not instructional');

/* POINTS, however they are marked up. The owner asked for bullets, so
   they are <li>; an earlier draft used <h2> sections. Either satisfies
   "3-5 points" — the gate's job is the count, not the tag. */
/* Count bullets when there are bullets. An <h2> above the list is a
   section heading carrying the exact-match keyword for Quality Score,
   not a sixth point — summing the two made the gate fail the moment
   that heading was added. */
const _lis = (copy.match(/<li>/g) || []).length;
const pts  = _lis || (copy.match(/<h2>/g) || []).length;
check(pts >= 3 && pts <= 5,
  `${pts} points — within the 3-5 the owner asked for`,
  `${pts} points — the brief was 3-5, not a deep dive`);

/* Bullets, not paragraphs. Asked for explicitly on 2026-12-28 after
   three drafts came back reading like a blog post. */
check(/<ul>[\s\S]*<\/ul>/.test(copy),
  'points are a bulleted list',
  'no <ul> — the owner asked for bullets, not paragraphs');

/* A bullet carrying three sentences is a paragraph wearing a bullet. */
const _long = (copy.match(/<li>[\s\S]*?<\/li>/g) || [])
  .filter(li => li.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length > 22);
check(_long.length === 0,
  'every bullet is short',
  `${_long.length} bullet(s) over 22 words — that is a paragraph with a dot in front of it`);

// Word count of the content string only, tags stripped.

const words = ((copy.match(/'(?:[^']|'')*'/g) || [])[2] || '')
  .replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
check(words > 0 && words <= 400,
  `${words} words — a page you skim, not one you study`,
  `${words} words — too long for a priming page (cap 400); it is drifting back into a blog post`);

// The teaching frame must be gone. These are the old page's spine.
[
  ['four places to look', 'the four-test teaching section'],
  /* NOT the word "dovetail" — that was the first version of this check
     and it was wrong. Naming dovetail drawer boxes in one bullet is a
     construction CLAIM (registered as product.cabinet_construction);
     teaching someone to pull the drawer out and inspect the corners is
     the INSTRUCTION this page is supposed to have stopped giving. The
     needles below belong only to the second. */
  ['pull a drawer',       'drawer-inspection instruction'],
  ['interlocking fingers','drawer-joinery lesson'],
  ['particleboard are compressed', 'the materials glossary'],
  ['how to check',        'inspect-it-yourself framing'],
].forEach(([needle, label]) => {
  check(!copy.toLowerCase().includes(needle.toLowerCase()),
    `${label} is gone`,
    `${label} is still present — the owner asked for reassurance, not education`);
});

/* ── 2. The two points the owner named ────────────────────── */
console.log('\n2. Solid wood frames AND plywood panels both covered');

check(/built on a solid wood frame/.test(copy),
  'frame claim present, in the registered wording',
  'frame claim missing or reworded — it must match product.solid_wood_frames');

/* These two check SUBSTANCE, not wording. The first version matched
   the exact phrases of a draft ("furniture-grade plywood", "deliberate
   rather than a compromise") and failed the moment the copy was cut
   shorter — a gate enforcing one writer's sentences rather than the
   owner's requirement. The requirement is: plywood is named, and a
   reason is given. How it is worded is an editorial decision and not
   a gate's business. */
check(/plywood/i.test(copy),
  'plywood panels covered — the second half of the brief',
  'plywood panels missing — the brief named frames AND plywood panels');

/* The plywood point is also the honesty boundary on the frame claim.
   Named without a reason it reads as an admission that the cabinet is
   part-composite; with one it reads as the better bathroom choice.
   Any of these words supplies the reason. */
check(/humid|swell|split|cup|moisture|steam/i.test(copy),
  'plywood given a reason — the humidity argument is present',
  'plywood named with no reason given — reads as an admission rather than a strength');

/* ── 3. No overclaim ──────────────────────────────────────── */
console.log('\n3. The claim stays scoped to the frame');

['all solid wood', '100% solid wood', 'solid wood throughout',
 'entirely solid wood'].forEach(p => {
  check(!copy.toLowerCase().includes(p),
    `no "${p}"`,
    `"${p}" present — widens a frame claim into a whole-cabinet claim we cannot support`);
});

/* ── 4. Hours token, and something that renders it ────────── */
console.log('\n4. Service hours come from the one setting');

const hasToken = copy.includes('{{contact_hours}}');
check(hasToken,
  'page uses the {{contact_hours}} token, not typed hours',
  'page does not use the token — if it states hours in prose, that is the second copy that caused the Saturday-4pm bug');

/* THE BUG THIS CATCHES: the token was only ever substituted in
   pagesController. An /inspiration/ page carrying it would have printed
   the raw braces to a customer. */
if (hasToken) {
  /* Match the SUBSTITUTION EXPRESSION, not the token string. The first
     version of this check tested for "{{contact_hours}}" plus "split("
     anywhere in the controller, and a mutation test proved it worthless:
     delete the whole substitution block and it still passed, because the
     explanatory comment above it names the token and wordCount's
     .split(/\s+/) satisfied the second half. Same failure as the copy
     scan at the top of this file — the gate reading prose instead of
     code. The expression below cannot be satisfied by a comment. */
  check(/page\.content\s*=\s*page\.content\.split\('\{\{contact_hours\}\}'\)/.test(ctrl),
    'inspirationController substitutes the token before render',
    'inspirationController does NOT substitute {{contact_hours}} — the raw braces would print on the page');
}

// And no literal hours anywhere in the copy.
check(!/\b9\s*am\s*[-–—]\s*5:?3?0?\s*pm/i.test(copy),
  'no hard-coded hours in the page copy',
  'hard-coded hours found in the copy — use the token');

/* ── 5. The showcase: 9 models, own button, no orphan row ─── */
console.log('\n5. Nine models and a "See more models" button');

check(/_SHOWCASE_OVERRIDES/.test(ctrl),
  'per-slug showcase override map exists',
  '_SHOWCASE_OVERRIDES missing — the count/label must not be changed globally');

const ovr = (ctrl.match(/_SHOWCASE_OVERRIDES\s*=\s*\{[\s\S]*?\n\};/) || [])[0] || '';
check(/solid-wood-bathroom-vanity/.test(ovr) && /count:\s*9/.test(ovr),
  'the LP slug is set to 9 products',
  'the LP slug is not overridden to 9 products');

check(/allLabel:\s*'See more models'/.test(ovr),
  'button text is "See more models", as asked',
  'the "See more models" button label is missing');

/* THE OTHER 49 GUIDES. The whole point of the override map is that it
   changes one page. If the default moved, every guide moved with it. */
check(/_SHOWCASE_DEFAULT_COUNT\s*=\s*4/.test(ctrl),
  'default still 4 — the other 49 guides are untouched',
  'the default product count moved: this change was supposed to affect ONE page');

check(/LIMIT \$\{_shopCount\}/.test(ctrl),
  'the query honours the per-slug count',
  'the showcase query does not use _shopCount — the override would be inert');

/* Interpolating into SQL is only safe because of the clamp. */
check(/parseInt\(_ovr\.count/.test(ctrl) && /_SHOWCASE_MAX_COUNT/.test(ctrl),
  'the interpolated LIMIT is parseInt-ed and clamped',
  'LIMIT is interpolated without a parseInt/clamp — do not ship this');

check(/shopAllLabel/.test(view) && /typeof shopAllLabel !== 'undefined'/.test(view),
  'the view falls back to the old button wording when no override exists',
  'the view reads shopAllLabel without a typeof guard — the other 49 guides would throw');

/* 9 cards in a repeat(4,1fr) grid is 4+4+1: one orphan, which reads as
   a broken page rather than a selection. */
check(/inspo-shop-grid--3up/.test(view),
  '3-up grid modifier present — 9 products land as 3x3, no orphan card',
  'no 3-up grid modifier: 9 products in the 4-wide grid leave one orphan card on the last row');

check(/cspNonce/.test(view) && !/<style nonce="<%= nonce %>"/.test(view),
  'the inline style uses cspNonce (the real local), not nonce',
  'the inline <style> references `nonce`, which is undefined in this view — it would throw a ReferenceError on render');

/* ── 6. Inbound anchors no longer promise instruction ─────── */
console.log('\n6. The real-wood guide keeps its own anchors');

/* ⚠️ THIS SECTION USED TO DO THE OPPOSITE. While earlier drafts rewrote
   the guide into the priming page, this gate asserted that the vendor
   hub and the objection block had been REPOINTED away from "how to tell
   real wood from a photograph of wood" — because that promise no longer
   matched the destination.

   The LP is now a separate page and the guide is untouched, so the
   promise matches again and both anchors are correct exactly as they
   shipped. The assertion is inverted: they must still say what they
   always said. A gate that was written to defend a since-abandoned plan
   is worse than no gate, because it fails green work. */
check(/to tell real wood from a photograph of wood/.test(obj),
  'objection block keeps its original instructional anchor',
  'the objection block anchor was changed — the guide still teaches this, so it should not have been');

check(/real-wood-bathroom-vanity-guide/.test(obj),
  'objection block still links to the guide',
  'the objection block lost its link to the guide');

['why-buy-from-bvo', 'whats-selling-right-now'].forEach(slug => {
  check(!mig.includes(`WHERE slug = '${slug}'`),
    `/${slug} is left alone — its anchor is still accurate`,
    `migration writes to /${slug}; its anchor needs no repointing now that the guide survives`);
});

/* ── 6b. QUALITY SCORE SIGNALS ─────────────────────────────────
   Owner's landing-page standard, stated 2026-12-28:

     "if a searcher types solid wood bathroom vanity and we hook him
      with an ad - he lands here - confirms we have exactly what he is
      looking for and then starts to shop our cabinets… We need to have
      all the signals for google (Exact KW in URL, H1, H2, Page Title,
      Early in paragraph one if it exists - think QS ranking."

   Ad landing pages are scored on landing-page relevance, and the
   cheapest way to lose that score is a page that is ABOUT the term but
   never contains it. This page shipped its first five drafts at 0/5 on
   the owner's own list: "Vanities" plural blocked the title and H1, the
   bullets had replaced every <h2>, and paragraph one opened "Every
   vanity we sell". All fixed below except the URL, which is tracked as
   a decision because changing it needs a 301 and re-points two links.

   The exact keyword lives here, once, so a future LP copies the shape
   rather than guessing at it. */
console.log('\n6b. Quality Score signals — exact keyword placement');

/* THE TERMS COME FROM THE KEYWORD PLAN, not from a phrase someone liked.
   BVO_GOOGLE_ADS_KEYWORD_PLAN.md §Tier A #1/#2 assigns both of these to
   ONE shared landing page, and its four-places rule says the longer
   phrase owns the URL and the H1 while the other takes a subhead. That
   is the split asserted below. Changing which terms this page serves
   means changing the plan first. */
const KW_PRIMARY   = 'solid wood bathroom vanity';   // 5,400/mo — owns H1
const KW_SECONDARY = 'hardwood bathroom vanity';     // 8,100/mo — owns an H2

const _has = (s, kw) => String(s || '').toLowerCase().includes(kw);

/* The row is an INSERT with positional VALUES, so the fields are split
   on the quoted literals in order: slug, title(H1), content, meta_title,
   meta_desc. Named-column regexes were right for the old UPDATE and
   return empty here — which would have passed every check vacuously. */
const _vals = copy.match(/'(?:[^']|'')*'/g) || [];
const _h1  = (_vals[1] || '').slice(1, -1);
const _ct  = (_vals[2] || '').slice(1, -1);
const _mt  = (_vals[3] || '').slice(1, -1);
const _md  = (_vals[4] || '').slice(1, -1);
const _h2s = (_ct.match(/<h2>([\s\S]*?)<\/h2>/g) || []).join(' ');
const _p1  = (_ct.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';

check(_has(_h1, KW_PRIMARY), `primary term in the H1 — "${KW_PRIMARY}"`,
  'H1 does not carry the primary term; the plan gives it the H1');
check(_has(_mt, KW_PRIMARY), 'primary term in the page title',
  'page title does not carry the primary term');
check(_has(_md, KW_PRIMARY), 'primary term in the meta description',
  'meta description does not carry the primary term');

/* "Early in paragraph one" — inside the first 80 characters, roughly the
   first clause, which is what gets weighted. */
const _pos = _p1.toLowerCase().indexOf(KW_PRIMARY);
check(_pos >= 0 && _pos <= 80,
  `primary term at character ${_pos} of paragraph one`,
  _pos < 0 ? 'primary term absent from paragraph one'
           : `primary term at character ${_pos} of paragraph one — aim for the first 80`);

/* The second term is the higher-volume one (8,100 vs 5,400) and shares
   the page. If it appears nowhere, half the ad group lands on a page
   that never says what the searcher typed. */
check(_has(_h2s, KW_SECONDARY), `secondary term in an H2 — "${KW_SECONDARY}"`,
  `no H2 carries "${KW_SECONDARY}" — it shares this page and is the higher-volume term`);

/* THE REMAINING GAP, recorded rather than silently passed. The slug is
   real-wood-bathroom-vanity-guide: it predates this page's purpose and
   carries neither "solid" nor the exact term. Fixing it is a new slug
   plus a 301 plus re-pointing two inbound anchors, which is an owner
   decision, not a gate's. This prints as a WARNING, not a failure. */
check(/\('solid-wood-bathroom-vanity',/.test(mig),
  'primary term in the URL — /inspiration/solid-wood-bathroom-vanity',
  'the LP slug does not carry the primary term');

/* THE GUIDE MUST BE LEFT ALONE. Earlier drafts of this migration rewrote
   it; the keyword plan gives it ~4,700/mo of its own terms plus a tier-1
   PAA node, and two inbound anchors promise the instruction it carries.

   LINKING to it is not touching it. The LP now carries a "learn more
   about our cabinet construction" link for the shopper who wants the
   detail, so the slug appears in an href and that is correct. What must
   never appear is a WRITE against that row. The check below looks for
   the write, not the string — the first version looked for the string
   and would have failed on the link. */
const _writes = (mig.replace(/^--.*$/gm, '')
  .match(/(?:UPDATE|DELETE\s+FROM|REPLACE\s+INTO)[\s\S]*?real-wood-bathroom-vanity-guide/gi) || []);
check(_writes.length === 0,
  'the real-wood guide is linked to, never written to',
  'this migration writes to real-wood-bathroom-vanity-guide — it must not');

check(/href="\/inspiration\/real-wood-bathroom-vanity-guide"/.test(copy),
  'LP links out to the construction guide for readers who want the detail',
  'the "learn more about our cabinet construction" link to the guide is missing');

/* ── 7. Nothing that would print to a customer ────────────── */
console.log('\n7. No template syntax leaks into the page HTML');

check(!/<%/.test(copy),
  'no EJS syntax in the content string',
  'EJS comment or tag inside the page HTML — it would print to the customer');

/* ── Result ───────────────────────────────────────────────── */
console.log('\n' + '─'.repeat(60));
if (failed) {
  console.log(`FAIL — ${failed} check(s) failed\n`);
  process.exit(1);
}
console.log('PASS — solid-wood priming page, showcase and anchors all verified\n');
