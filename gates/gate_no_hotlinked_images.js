#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_no_hotlinked_images.js
   ADDED 2026-12-29.

   WHY THIS EXISTS. Competitor-hosted hero images have escaped into
   production twice. docs/briefs/HOTLINKED_IMAGES_HANDOFF.md flagged the
   problem on 2026-09-23 and said it had been cleaned up. On 2026-12-29,
   Verify 5 of migration 020 found a farmhouse hero still served from
   usbathstore.com, and a sweep then found three more — bathgems.com,
   ak1.ostkcdn.com and usbathstore.com again. Both times the fix was a
   one-off UPDATE and both times the next one got written anyway, because
   nothing stopped a new migration from pasting a competitor URL in.

   Why it matters, in order of how bad it is:
     - The image is fetched from a competitor's server, so their logs see
       our visitors and their referrer data shows our pages.
     - They can change or remove the file whenever they like. Our hero
       becomes their 404, or worse, whatever they decide to put there.
     - It is not cached or sized by our Bunny pull zone, so it is slower
       and ignores the ?width= and ?aspect_ratio= transforms the rest of
       the site relies on.

   WHAT IT CHECKS. Every absolute image URL literal written INTO the
   database by any migration must be on a host we control. A competitor
   hostname is still allowed to appear in a WHERE guard (that is how the
   repoint migrations find the rows to fix) and in a comment (that is how
   they explain themselves) — this gate only objects to one being
   ASSIGNED. The distinction is exactly the difference between cleaning a
   hotlink up and creating one.

   This is a static gate. It reads the migration files, not the database,
   so it needs no credentials and runs in CI. The live-database sweep is
   Verify 2 of migration 021.
   ═══════════════════════════════════════════════════════════════════════ */
const fs   = require('fs');
const path = require('path');

const ROOT    = path.resolve(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'database', 'migrations');

let fails = 0;
const check = (cond, pass, fail) =>
  cond ? console.log('  \u2713 ' + pass)
       : (console.log('  \u2717 ' + fail), fails++);

console.log('\n' + '\u2500'.repeat(64));
console.log('gate_no_hotlinked_images');
console.log('\u2500'.repeat(64));

/* Hosts we control. Anything else carrying an image is a hotlink.
   images.* is the Bunny pull zone and is where every hero should live. */
const OURS = [
  'images.bathroomvanitiesoutlet.com',
  'www.bathroomvanitiesoutlet.com',
  'bathroomvanitiesoutlet.com',
];

/* Strip -- line comments and  / * block comments * /  before scanning, so
   a migration can name the host it is removing without tripping the gate.
   Done first and on a copy; the files themselves are untouched. */
function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
}

const files = fs.existsSync(MIG_DIR)
  ? fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort()
  : [];

check(files.length > 0,
  `found ${files.length} migration file(s) to scan`,
  'no migration files found — the gate is scanning nothing, which is not a pass');

/* ── 1. No image URL is assigned from a host we do not control ── */
console.log('\n1. Every image URL written to the DB is on our own CDN');

const offenders = [];
for (const f of files) {
  const sql = stripComments(fs.readFileSync(path.join(MIG_DIR, f), 'utf8'));

  /* Only single-quoted literals that are absolute URLs. A WHERE guard
     reads  LIKE '%bathgems.com%'  — no scheme — so it is not matched
     here, which is the whole point. */
  const urls = sql.match(/'https?:\/\/[^']+'/gi) || [];

  for (const raw of urls) {
    const url = raw.slice(1, -1);
    if (!/\.(webp|jpe?g|png|gif|avif|svg)(\?|$)/i.test(url)) continue;  // images only
    let host;
    try { host = new URL(url).hostname.toLowerCase(); }
    catch { offenders.push([f, url, 'unparseable URL']); continue; }
    if (!OURS.includes(host)) offenders.push([f, url, host]);
  }
}

check(offenders.length === 0,
  'no migration assigns an image from a host we do not control',
  'hotlinked image(s) assigned by a migration:\n' +
    offenders.map(([f, u, h]) => `        ${f}  [${h}]  ${u.slice(0, 100)}`).join('\n'));

/* ── 2. The repoint migration actually removes all three ── */
console.log('\n2. Migration 021 repoints all three known hotlinks');
const m021path = path.join(MIG_DIR, '021_hotlink_repoint.sql');
if (!fs.existsSync(m021path)) {
  check(false, '', '021_hotlink_repoint.sql is missing');
} else {
  const m021 = fs.readFileSync(m021path, 'utf8');
  for (const [slug, host] of [
    ['floating-bathroom-vanity-ideas', 'bathgems.com'],
    ['small-bathroom-vanity-ideas',    'ostkcdn.com'],
    ['bathroom-vanity-buying-guide',   'usbathstore.com'],
  ]) {
    const stmt = (m021.match(
      new RegExp("UPDATE pages[\\s\\S]*?slug = '" + slug + "'[\\s\\S]*?;")) || [''])[0];
    check(stmt.includes(host),
      `${slug}: guarded on ${host}, so the UPDATE is idempotent`,
      `${slug}: UPDATE is not guarded on ${host} — re-running it would overwrite a hand-edited hero`);
  }
}

/* ── 3. The guard pattern itself must not rot ──
   An unguarded UPDATE of og_image would "work" and would also clobber
   whatever the owner had since set in /admin/pages. Every og_image
   UPDATE in the repoint migrations has to carry a host guard. */
console.log('\n3. No unguarded og_image overwrite');
let unguarded = 0;
for (const f of files) {
  const sql = stripComments(fs.readFileSync(path.join(MIG_DIR, f), 'utf8'));
  for (const stmt of sql.match(/UPDATE\s+pages[\s\S]*?;/gi) || []) {
    if (!/SET\s+og_image\s*=/i.test(stmt)) continue;
    if (!/og_image\s+(LIKE|REGEXP|NOT LIKE|IS NULL)/i.test(stmt)) {
      unguarded++;
      console.log('        ' + f + ': ' + stmt.replace(/\s+/g, ' ').slice(0, 110));
    }
  }
}
check(unguarded === 0,
  'every og_image UPDATE is guarded on the current value',
  `${unguarded} og_image UPDATE(s) would overwrite whatever is there now`);

console.log('\n' + '\u2500'.repeat(64));
if (fails) {
  console.log(`FAIL \u2014 ${fails} check(s) failed`);
  process.exit(1);
}
console.log('PASS \u2014 no hotlinked images written by any migration');
