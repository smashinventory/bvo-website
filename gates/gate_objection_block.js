#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_objection_block.js
   ADDED 2026-12-28 with build-plan 3.2.

   The module appears on every filter landing page, so a mistake here is a
   mistake on dozens of pages at once. Four classes of failure are worth
   catching, and three of them actually happened while building it.

   1. REACHABILITY. collectionsController renders 'pages/collection' from
      three places; the model-group branch returns ~573 lines before the
      general path. On 2026-12-28 a landing fix went into the second path
      only, shipped green, and did nothing on model-group collections.
   2. THE CSS REACHING NOTHING. This CSS was written into site3.css first.
      main.ejs keeps site3 OFF collections deliberately to save 37KB of
      blocking CSS, so it would have styled nothing. The layout file
      carries a warning about this exact mistake from 2026-10-21, and it
      was repeated anyway.
   3. ORDER. expert first and construction last are the argument, not a
      preference: the expert is the only pillar a big box cannot answer,
      and construction is substantiation that persuades nobody until the
      reader already believes the rest.
   4. CLAIMS. The copy carries the same operational promises as the vendor
      hub, including the one deliberately weakened because it is not
      guaranteed.
   ═══════════════════════════════════════════════════════════════════════ */
const fs   = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fails = 0;
const check = (c, m) => c ? console.log('  PASS  ' + m)
                          : (console.log('  FAIL  ' + m), fails++);

console.log('\n=== gate_objection_block ===\n');

const ob      = require(path.join(ROOT, 'src/config/objectionBlock.js'));
const ctrl    = read('src/controllers/collectionsController.js');
const view    = read('views/pages/collection.ejs');
/* Strip the EJS comment block first. The partial's header DESCRIBES the
   substitution and names the token, so a naive scan finds {{contact_hours}}
   in prose and fails on the file's own documentation — the same way the
   vendor-hub gate first failed on the migration's safety query. */
const partialRaw = read('views/partials/objection-block.ejs');
const partial    = partialRaw.replace(/<%#[\s\S]*?%>/g, '');
const site3   = read('public/css/site3.css');

console.log('-- the module is complete and ordered --');
check(Object.keys(ob.BLOCKS).length === 6, 'six blocks defined');
check(ob.DEFAULT_ORDER[0] === 'expert', 'expert leads the default order');
check(ob.DEFAULT_ORDER[ob.DEFAULT_ORDER.length - 1] === 'construction',
      'construction is last in the default order');
/* A caller CAN reorder the middle. It must not be able to move the ends,
   whatever it passes — silently correcting beats rendering an argument
   that does not work. */
const misordered = ob.resolve(['construction', 'cost', 'expert']).map(b => b.key);
check(misordered[0] === 'expert' && misordered[misordered.length - 1] === 'construction',
      'a caller cannot move the two fixed ends');
check(ob.resolve(['fit']).map(b => b.key).join(',')
      === 'expert,fit,delivery,damage,cost,construction',
      'a partial order is completed, not truncated');

console.log('\n-- hours come from the one setting --');
check(ob.HOURS_TOKEN === '{{contact_hours}}', 'the token is the shared one');
const allBodies = Object.values(ob.BLOCKS).map(b => b.body).join('');
check(allBodies.includes(ob.HOURS_TOKEN), 'the expert block uses the token');
check(!/9am|5:30pm|Mon–Sat|Mon-Sat/.test(allBodies),
      'NO literal hours anywhere in the copy');
const fake = { locals: { settings: { global: { contact_hours: 'TEST-HOURS' } } } };
check(ob.forRender(fake, { h1: 'x' }).some(b => b.body.includes('TEST-HOURS')),
      'forRender substitutes from settings.global.contact_hours');
check(!ob.forRender({ locals: {} }, { h1: 'x' }).some(b => b.body.includes('{{')),
      'an unset setting leaves no raw token for a customer to read');

console.log('\n-- landing pages only --');
check(ob.forRender(fake, null) === null, 'no landing record means no module');
check(Array.isArray(ob.forRender(fake, { h1: 'x' })), 'a landing record means six blocks');

console.log('\n-- BOTH render paths, not just the one at the bottom --');
const calls = (ctrl.match(/objectionBlock\.forRender\(/g) || []).length;
check(calls === 2, `forRender is called from both render paths (found ${calls})`);
check(/objectionBlocks: objectionBlock\.forRender\(res, mgLanding\)/.test(ctrl),
      'the model-group branch passes mgLanding');
check(/objectionBlocks: objectionBlock\.forRender\(res, _landing\)/.test(ctrl),
      'the general path passes _landing');

console.log('\n-- the CSS reaches the page it is for --');
check(!/bvo-objections/.test(site3),
      'the CSS is NOT in site3.css, which collections never load');
check(/\.bvo-objections\{/.test(view),
      'the CSS is inline in collection.ejs, which does load');
check(/<style nonce="<%= cspNonce %>">[\s\S]*bvo-objections/.test(view),
      'the inline style carries the CSP nonce');
/* The mobile rule is `grid-template-columns:1fr;gap:22px`, so match the
   declaration and its terminator, not a closing brace that is not there. */
check(/@media\(max-width:760px\)\{[\s\S]*?grid-template-columns:1fr[;}]/
        .test(view.replace(/\s+/g, '')),
      'it collapses to one column on a phone');

console.log('\n-- the partial is layout, the config is copy --');
check(!/Our team includes|freight|quartz/i.test(partial),
      'no page copy has leaked into the partial');
check(/objectionBlocks/.test(partial), 'the partial reads the resolved blocks');
check(!/\{\{contact_hours\}\}/.test(partial),
      'the partial does no substitution of its own');

console.log('\n-- claims --');
const reg = require(path.join(ROOT, 'src/config/claims.js'));
const lower = allBodies.toLowerCase();
for (const p of reg.NEVER_PUBLISHABLE) {
  check(!lower.includes(p.toLowerCase()), `never-publishable absent: "${p}"`);
}
const registered = reg.CLAIMS.map(c => (c.text || '').toLowerCase());
for (const p of reg.GUARDED_PHRASES) {
  if (!lower.includes(p.toLowerCase())) continue;
  check(registered.some(t => t.includes(p.toLowerCase())),
        `guarded phrase "${p}" has a registered claim`);
}
/* Same weakened promise as the vendor hub: usual, but not guaranteed. */
check(!/same person who took your order/i.test(allBodies),
      'does not promise the same individual (not guaranteed)');
/* The ex-trade claim is asserted here too, so it must be published. */
const exTrade = reg.CLAIMS.find(c => c.id === 'expertise.staff_includes_ex_trade');
check(exTrade && exTrade.published === true,
      'the ex-builders claim the expert block makes is published');

console.log(fails ? `\nFAILED: ${fails} assertion(s)\n` : '\nAll assertions passed.\n');
process.exit(fails ? 1 : 0);
