'use strict';
/* The Stripe return_url is always the canonical host. 2026-11-30.
 *
 * THE BUG THIS GUARDS, stated so nobody "restores" it:
 *
 *   returnOrigin() used to echo back whichever Host the request carried,
 *   and ALLOWED_RETURN_HOSTS contains the apex as well as www. A buyer
 *   who arrived on the apex got a Stripe return_url on the apex; Stripe
 *   sent them there; server.js 301'd apex -> www; they landed on www with
 *   document.referrer set to our own apex. That is a self-referral, which
 *   starts a new GA4 session, and the purchase event — queued at
 *   /checkout/return and flushed on the page AFTER the redirect — was
 *   credited to it. Every sale landed in channel "Unassigned".
 *
 * It is silent in every way that matters: the payment succeeds, the
 * customer sees their confirmation, the order is correct in the database.
 * Only the attribution is wrong, and only in a tool nobody checks daily.
 * That is exactly the kind of defect that survives a year.
 *
 * ⚠️ THIS GATE RUNS returnOrigin(), it does not read it. A regex over the
 * function would pass on an implementation that builds a perfectly-formed
 * URL on the wrong host — which is precisely what the old one did.
 *
 * Runs with no DB and no env.
 */

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* config/database hard-exits without DB_PASS and checkoutController pulls
   it in. The mysql2 pool is lazy, so a placeholder is enough; restored on
   exit so a gate never leaves it set. Same pattern as gate_admin_lockout. */
const SAVED_DB_PASS = process.env.DB_PASS;
if (!process.env.DB_PASS) process.env.DB_PASS = 'gate-placeholder-no-connection-is-made';
process.on('exit', () => {
  if (SAVED_DB_PASS === undefined) delete process.env.DB_PASS;
  else process.env.DB_PASS = SAVED_DB_PASS;
});

let fail = 0;
const ok = (n, c, d) => {
  console.log((c ? '  ok   ' : '  FAIL ') + n + (c ? '' : '   <- ' + d));
  if (!c) fail += 1;
};

const siteUrl   = require(path.join(ROOT, 'src/utils/siteUrl'));
const checkout  = require(path.join(ROOT, 'src/controllers/checkoutController'));
const origin    = checkout._returnOrigin;

/* A request stub carrying nothing but what returnOrigin reads. If the
   function starts reading something else it throws, and the gate fails
   loudly rather than passing on a half-built object. */
const reqWith = (host, protocol = 'https') => ({
  protocol,
  get(h) { return h.toLowerCase() === 'host' ? host : undefined; },
});

/* ═══ 1. EVERY HOST PRODUCES THE CANONICAL ORIGIN ══════════════════════ */
console.log('--- 1. returnOrigin(), executed ---');

const CANON = siteUrl.base().replace(/\/+$/, '');

const CASES = [
  ['www host',                 'www.bathroomvanitiesoutlet.com'],
  ['apex host (THE BUG)',      'bathroomvanitiesoutlet.com'],
  ['apex with a port',         'bathroomvanitiesoutlet.com:443'],
  ['mixed case',               'WWW.BathroomVanitiesOutlet.com'],
  ['a forged host',            'evil.example.com'],
  ['no Host header at all',    undefined],
];

for (const [label, host] of CASES) {
  ok(`${label} -> the canonical origin`, origin(reqWith(host)) === CANON,
     `got ${origin(reqWith(host))}, expected ${CANON}`);
}

/* The protocol must not reach the URL either — it came off the request. */
ok('a forged http protocol cannot downgrade the return URL',
   origin(reqWith('bathroomvanitiesoutlet.com', 'http')) === CANON,
   'req.protocol is being read again; the return URL must carry https');

ok('the origin has no trailing slash',
   !/\/$/.test(origin(reqWith('www.bathroomvanitiesoutlet.com'))),
   'the caller appends /checkout/return — a trailing slash makes a double slash');

/* ═══ 2. IT CAN NEVER BE THE HOST THAT 301s ════════════════════════════
   The identity that makes this a fix rather than a coincidence: the
   return origin and the canonical-redirect target come from ONE source.
   Asserted by comparing the real values, not by reading either file. */
console.log('--- 2. the return origin is the canonical-redirect target ---');

ok('returnOrigin agrees with siteUrl.host()',
   new URL(origin(reqWith('bathroomvanitiesoutlet.com'))).host === siteUrl.host(),
   'the return URL would be 301d mid-payment, which is how the bug worked');

/* BEHAVIOURAL, not textual. A hardcoded 'https://www.bathroomvanitiesoutlet.com'
   would satisfy every assertion above by coincidence — it equals the canonical
   host today. Moving SITE_URL and watching the return origin follow is the only
   way to prove the value is DERIVED. siteUrl.base() reads process.env at call
   time, so this works without clearing the require cache. */
{
  const SAVED = process.env.SITE_URL;
  process.env.SITE_URL = 'https://staging.example.test';
  const moved = origin(reqWith('www.bathroomvanitiesoutlet.com'));
  if (SAVED === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = SAVED;

  ok('the origin follows SITE_URL rather than being a literal',
     moved === 'https://staging.example.test',
     `got ${moved} — the canonical host is hardcoded here; a staging deploy ` +
     'would send its Stripe returns to production');
}

ok('server.js still builds CANONICAL_HOST from siteUrl',
   /const CANONICAL_HOST = require\('\.\/utils\/siteUrl'\)\.host\(\)/.test(read('src/server.js')),
   'the two have been allowed to drift apart; the identity above is now luck');

/* ═══ 3. THE ALLOWLIST STILL RECOGNISES BOTH OF OUR HOSTS ══════════════
   It no longer builds the URL, so it cannot cause an open redirect. It
   is kept so an unrecognised Host is worth a log line — which it only is
   if every legitimate host is listed. gate_account_paths.js asserts the
   same pair from the other direction; this checks the REASON survives. */
console.log('--- 3. the allowlist, in its reduced role ---');

const co = read('src/controllers/checkoutController.js');
/* Anchored on the DECLARATION. The comment above returnOrigin names the
   constant while explaining the bug, so a plain indexOf on the name lands
   in prose — which is exactly how the first run of this gate failed, and
   how it silently broke the same slice in gate_account_paths.js. */
const DECL  = 'const ALLOWED_RETURN_HOSTS = new Set(';
const start = co.indexOf(DECL);
if (start === -1) throw new Error('ALLOWED_RETURN_HOSTS declaration not found — did it move?');
const block = co.slice(start, start + 400);
ok('both of our hosts are still recognised',
   block.includes("'www.bathroomvanitiesoutlet.com'") &&
   /'bathroomvanitiesoutlet\.com'/.test(block),
   'an apex visit would log a false "unrecognised Host" on every payment');

ok('the Host header no longer reaches the returned URL',
   !/return\s+`\$\{req\.protocol\}:\/\/\$\{host\}`/.test(co),
   'THE BUG IS BACK — the apex return_url will be 301d mid-payment again');

console.log(fail ? `\nFAILED (${fail})` : '\nAll return-origin gates passed');
process.exit(fail ? 1 : 0);
