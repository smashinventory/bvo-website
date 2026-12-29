#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_funnel_signals.js
   ADDED 2026-12-29.

   WHAT THIS PROTECTS. Stage 6 of BVO_GOOGLE_ADS_KEYWORD_PLAN splits paid
   keywords into purchase-intent and nurturing, and measures them with
   different signals. Four were added on 2026-12-29: save_bundle,
   sample_request, lp_shop_now and lp_learn_more.

   Every one of them has a specific way of going quietly wrong, and a
   silently-wrong conversion signal is worse than none: it is the number
   a bidding decision gets made on.

     save_bundle     recorded in the controller instead of the shared
                     insert, so the post-sign-in redemption path — the one
                     the owner reported broken on 2026-10-24 — stops being
                     counted while the signed-in path keeps working. Half
                     the saves, no error, no symptom.

     sample_request  replacing add_to_cart instead of joining it, which
                     silently removes sample adds from cart-add counts; or
                     carrying a dollar value, which lets a free sample
                     inflate any report that sums value_cents.

     lp_*            collapsed into one "engagement" event, which destroys
                     the only distinction that makes either useful; or
                     scoped to the whole document, which counts the
                     sidebar's standing button and the related-guide cards
                     as responses to the page's argument.

   ⚠️ AND ONE THAT IS NOT YET TRUE. The Google Ads conversion does not
   exist yet. When it is added, its send MUST be gated on adOptOut —
   GA4 is measurement and runs for everyone, an AW- send is advertising
   and must not. Section 5 keeps the warning that says so in the file, so
   whoever adds the tag reads it before writing the line.
   ═══════════════════════════════════════════════════════════════════════ */
const fs   = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fails = 0;
const check = (cond, pass, fail) =>
  cond ? console.log('  \u2713 ' + pass)
       : (console.log('  \u2717 ' + fail), fails++);

console.log('\n' + '\u2500'.repeat(64));
console.log('gate_funnel_signals');
console.log('\u2500'.repeat(64));

const pending = read('src/services/pendingBundle.js');
const bundleC = read('src/controllers/bundleController.js');
const cart    = read('src/controllers/cartController.js');
const guide   = read('views/pages/inspiration-guide.ejs');

/* ── 1. save_bundle sits at the ONE shared insert ───────────────── */
console.log('\n1. save_bundle is recorded once, where both paths meet');

/* ⚠️ EXACT QUOTED NAME, NOT A SUBSTRING. The first version of this check
   was /save_bundle/, which happily matched 'save_bundle_DISABLED' — the
   mutation test that renamed the event to disable it PASSED. An event
   name is an exact string or the gate is decorative. */
const insertFn = (pending.match(/async function insert\([\s\S]*?\n\}/) || [''])[0];
check(/'save_bundle'/.test(insertFn),
  'save_bundle is recorded inside pendingBundle.insert',
  'save_bundle is not recorded in insert() under that exact name — the redemption path will not be counted');
check(!/'save_bundle'/.test(bundleC),
  'bundleController does NOT record it separately',
  'bundleController records save_bundle too — two recording points will drift, which is what insert() exists to prevent');

/* Both callers must hand req through or the event has no session. */
check(/pendingBundle\.insert\(customerId,\s*row,\s*req\)/.test(bundleC),
  'the signed-in path passes req to insert()',
  'bundleController calls insert() without req — the event would record a null session');
check(/return await insert\(customerId,\s*row,\s*req\)/.test(pending),
  'the redemption path passes req to insert()',
  'settle() calls insert() without req — post-sign-in saves would record a null session');

/* Recorded AFTER the row exists, never before. */
const idxInsert = insertFn.indexOf('INSERT INTO saved_bundles');
const idxEvent  = insertFn.indexOf('save_bundle');
check(idxInsert >= 0 && idxEvent > idxInsert,
  'recorded after the INSERT, so a rejected save is never counted',
  'save_bundle is recorded before the row is written — a bundle that hit MAX_SAVED or threw would still count');

/* ── 2. sample_request joins add_to_cart, never replaces it ─────── */
console.log('\n2. sample_request is additive and valueless');

check(/siteEvents\.record\(req,\s*'add_to_cart'/.test(cart),
  'add_to_cart is still recorded for every add',
  'add_to_cart has gone — sample adds would vanish from cart-add counts');
check(/if\s*\(isSample\)\s*\{[\s\S]{0,400}?sample_request/.test(cart),
  'sample_request fires only when the line is a sample',
  'sample_request is not guarded by isSample — every cart add would count as a sample request');

/* The sample block must come AFTER the add_to_cart record, which is what
   makes it additive rather than a replacement. */
const iAdd = cart.indexOf("siteEvents.record(req, 'add_to_cart'");
const iSam = cart.indexOf("'sample_request'");
check(iAdd >= 0 && iSam > iAdd,
  'sample_request is recorded alongside add_to_cart, not instead of it',
  'sample_request appears before or without add_to_cart — the two must both fire');

const sampleBlock = (cart.match(/if \(isSample\)\s*\{[\s\S]*?\n  \}/) || [''])[0];
check(!/value:\s*(?!0)[^,\s]/.test(sampleBlock),
  'no dollar value on a free sample',
  'sample_request carries a non-zero value — a free sample would inflate any sum of value_cents');

/* ── 3. The two LP signals stay two signals ─────────────────────── */
console.log('\n3. lp_shop_now and lp_learn_more are distinct');

check(/lp_shop_now/.test(guide) && /lp_learn_more/.test(guide),
  'both LP events exist',
  'one of the two LP events is missing');
check(!/lp_engagement|lp_click\b/.test(guide),
  'they have not been collapsed into one generic event',
  'a combined LP event appeared — the shop/read distinction is the only reason these exist');

/* Classified by destination, not by a class a copy editor must remember. */
check(/href\.indexOf\('\/collections\/'\)/.test(guide) &&
      /href\.indexOf\('\/inspiration\/'\)/.test(guide),
  'classified by where the link goes',
  'destination-based classification is gone — a rule depending on hand-added classes will rot');

/* ── 4. Scope: main only ────────────────────────────────────────── */
console.log('\n4. LP tracking is scoped to the article, not the page');

check(/document\.querySelector\('main'\)/.test(guide),
  'listener is bound to <main>',
  'the listener is bound to the document — the sidebar button and related cards would be counted');
check(/main\.contains\(a\)/.test(guide),
  'clicks are confirmed to be inside main',
  'no containment check — a click outside main could be counted');

/* ── 5. CSP, and the warning the next person needs ──────────────── */
console.log('\n5. CSP nonce, and the adOptOut warning for the AW tag');

check(/<script nonce="<%= cspNonce %>">/.test(guide),
  'the inline script carries the cspNonce (the real local, not `nonce`)',
  'the inline script has no nonce or the wrong local — CSP3 would block it silently');
check(/adOptOut/.test(guide),
  'the file warns that a future AW send must be gated on adOptOut',
  'the adOptOut warning is gone — the next person will append an AW send to an ungated block');

/* ⚠️ A FLAT BAN, NOT A PROXIMITY HEURISTIC. The first version of this
   check asked whether the word "adOptOut" appeared within 600 characters
   of an AW- send. It passed the mutation that injected a completely
   ungated gtag('event','conversion',{send_to:'AW-…'}) — because the
   WARNING COMMENT above contains the word "adOptOut". A gate that a
   comment can satisfy is not a gate; this is the second time that exact
   mistake has been caught by mutation testing today.

   So: no Google Ads send in this view at all. The AW- destination belongs
   in views/layouts/main.ejs, where the opt-out pattern already exists
   (the Meta pixel block) and where one conditional covers every page.
   Scattering ad sends across page templates is how one of them ends up
   ungated — this makes that structurally impossible rather than
   discouraged. */
/* ⚠️ SCANNED WITH COMMENTS STRIPPED. The first version of THIS check
   failed on the clean file, because the comment above cites
   "BVO_GOOGLE_ADS_KEYWORD_PLAN" and the pattern included /google_ads/i.
   A gate must read the code, never the prose explaining the code —
   the third time that mistake has been caught here today, which is the
   argument for stripping comments by default rather than remembering. */
const guideCode = guide
  .replace(/<%\/\*[\s\S]*?\*\/%>/g, ' ')   // EJS comment blocks
  .replace(/\/\*[\s\S]*?\*\//g, ' ')       // JS block comments
  .replace(/\/\/[^\n]*/g, ' ');            // JS line comments
const awSend = guideCode.match(/AW-[A-Z0-9]|send_to\s*:/i);
check(!awSend,
  'no Google Ads send in this view — the AW destination belongs in main.ejs',
  `a Google Ads send appeared here (${awSend && awSend[0]}). Put the AW- destination in main.ejs behind the same !adOptOut guard the Meta pixel uses, so one conditional covers every page`);

console.log('\n' + '\u2500'.repeat(64));
if (fails) {
  console.log(`FAIL \u2014 ${fails} check(s) failed`);
  process.exit(1);
}
console.log('PASS \u2014 four funnel signals, each recorded where it cannot drift');
