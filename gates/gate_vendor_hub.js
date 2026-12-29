#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_vendor_hub.js
   ADDED 2026-12-28 with build-plan item 3.1, /pages/why-buy-from-bvo.

   ── WHY THIS GATE IS DIFFERENT FROM EVERY OTHER CONTENT GATE ──
   gate_positioning_claims.js reads repo files. Its own comment says it
   "cannot read the pages table", and that was fine while the claims lived
   in templates. The vendor hub moves the strongest copy on the site INTO
   the database, where no gate can see it.

   So this gate checks the MIGRATION FILE — the only artifact in the repo
   that contains the page's words. That is a real limitation and it is
   named here rather than papered over: if someone edits the page in the
   admin editor afterwards, this gate still passes while the live page
   says something else. It catches the copy shipping wrong, not the copy
   drifting later. Closing the second half needs a gate with a DB
   connection, which is a separate piece of work.

   ── WHAT IT ENFORCES ──
   1. The hours are a TOKEN, never literal text. themeSettings.js records
      what two copies cost: a customer read 5:30pm Saturday on one page,
      called, and reached nobody.
   2. The substitution exists in pagesController and reads the one setting.
   3. Every proof link in the page resolves to a route that exists.
   4. No guarded or never-publishable phrase is in the copy.
   5. The two expertise claims are registered AND published AND name this
      page, because the page asserts both.
   6. "Collectively" survives — the register calls it load-bearing.
   7. The weakened continuity promise has not been strengthened back.
   ═══════════════════════════════════════════════════════════════════════ */
const fs   = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fails = 0;
const check = (c, m) => c ? console.log('  PASS  ' + m)
                          : (console.log('  FAIL  ' + m), fails++);

console.log('\n=== gate_vendor_hub ===\n');

const MIG = 'database/migrations/018_vendor_choice_hub.sql';
const mig = read(MIG);
/* SCAN ONLY THE PAGE COPY, and it takes two cuts to get there.

   The comment header discusses the weakened promise by name, and the
   verification SELECT at the bottom tests for banned phrases with
   `content LIKE '%lowest price%'` — so a naive read of the whole file
   finds "lowest price", "lifetime warranty" and "risk-free" and fails on
   the migration's own safety check. The first version of this gate did
   exactly that. A gate that trips on its own documentation is a gate
   people learn to ignore.

   So: strip `--` comments, then cut everything from ON DUPLICATE KEY
   UPDATE onward. What remains is the INSERT, which is the page. */
const copy = mig
  .replace(/^--.*$/gm, '')
  .split('ON DUPLICATE KEY UPDATE')[0];

console.log('-- hours come from one place --');
check(copy.includes('{{contact_hours}}'),
      'the migration uses the {{contact_hours}} token');
check(!/9am[–-]5:30pm|Mon[–-]Sat|9:00\s*am/i.test(copy),
      'the migration contains NO literal hours');

const ctrl = read('src/controllers/pagesController.js');
check(/\{\{contact_hours\}\}/.test(ctrl),
      'pagesController substitutes the token');
check(/settings\.global\.contact_hours/.test(ctrl),
      'it reads settings.global.contact_hours — the single source');

console.log('\n-- every proof link resolves --');
/* Pulled out of the copy rather than listed here, so a link added to the
   page later is checked too instead of silently skipped. */
const links = [...new Set((copy.match(/href="(\/[^"]+)"/g) || [])
  .map(h => h.slice(6, -1)))];
check(links.length >= 7, `page carries ${links.length} internal links (expect 7+)`);

const guideSlugs = (() => {
  const out = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, 'database/migrations'))) {
    if (!f.endsWith('.sql')) continue;
    const t = fs.readFileSync(path.join(ROOT, 'database/migrations', f), 'utf8');
    for (const m of t.matchAll(/'([a-z0-9-]{6,})',\s*\n?\s*'[A-Z]/g)) out.add(m[1]);
    for (const m of t.matchAll(/slug\s*=\s*'([a-z0-9-]+)'/g))           out.add(m[1]);
    for (const m of t.matchAll(/slug IN \(([^)]+)\)/g))
      for (const s of m[1].matchAll(/'([a-z0-9-]+)'/g)) out.add(s[1]);
  }
  return out;
})();

/* Routes that exist as code, not as rows. */
const CODE_ROUTES = ['/text-us', '/collections/bathroom-vanities'];

for (const l of links) {
  if (CODE_ROUTES.includes(l)) { console.log('  PASS  link ' + l + ' (code route)'); continue; }
  const slug = l.replace(/^\/(inspiration|pages)\//, '');
  check(guideSlugs.has(slug), `link ${l} points at a slug some migration creates`);
}

console.log('\n-- nothing guarded or forbidden in the copy --');
const reg = require(path.join(ROOT, 'src/config/claims.js'));
const lower = copy.toLowerCase();
for (const p of reg.NEVER_PUBLISHABLE) {
  check(!lower.includes(p.toLowerCase()), `never-publishable phrase absent: "${p}"`);
}
const registered = reg.CLAIMS.map(c => (c.text || '').toLowerCase());
for (const p of reg.GUARDED_PHRASES) {
  if (!lower.includes(p.toLowerCase())) continue;
  check(registered.some(t => t.includes(p.toLowerCase())),
        `guarded phrase "${p}" in the hub copy has a registered claim`);
}

console.log('\n-- the two claims the page asserts --');
for (const id of ['expertise.staff_includes_ex_trade', 'expertise.buyers_served_12000']) {
  const c = reg.CLAIMS.find(x => x.id === id);
  check(!!c, `${id} is registered`);
  check(c && c.published === true, `${id} is marked published`);
  check(c && (c.surfaces || []).includes('/pages/why-buy-from-bvo'),
        `${id} names the hub as a surface`);
}
/* The register calls this word load-bearing: it is what makes 12,000 a
   team total across careers rather than an implied 12,000 BVO orders,
   which the orders table would not support. */
check(/[Cc]ollectively we have served over 12,000/.test(copy),
      '"collectively" survives in the page copy, exactly as registered');

console.log('\n-- the promise that was deliberately weakened --');
/* §2.3b wanted "the same person who took your order is the person who
   fixes it". The owner confirmed 2026-12-28 that it is usual but NOT
   guaranteed, so the page makes the structural claim instead. A future
   editor "improving" this back to the personal promise is the failure
   this check exists for. */
check(!/same person who took your order/i.test(copy),
      'the page does not promise the same individual (not guaranteed)');
check(/not be handed to a different department/i.test(copy),
      'it makes the structural claim instead, which is true');

console.log(fails ? `\nFAILED: ${fails} assertion(s)\n` : '\nAll assertions passed.\n');
process.exit(fails ? 1 : 0);
