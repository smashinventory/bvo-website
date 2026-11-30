'use strict';
/* Gates for the "Text us" path, 2026-11-29.  Spec: BVO_TEXT_US_WRITEUP.md.
 *
 * THE THREE WAYS THIS SHIPS BROKEN AND NOBODY NOTICES — which is what each
 * section is for. All three are silent: the page renders, the build passes,
 * and the only symptom is texts that stop arriving or arrive unattributed.
 *
 *   1. THE QR AND THE ROUTE DISAGREE. The QR encodes an absolute URL and is
 *      printed on material we do not control. Rename the route and every
 *      printed code 404s. Nothing in the app can see that happen.
 *
 *   2. THE SCRIPT IS BLOCKED BY CSP. script-src carries 'strict-dynamic',
 *      which in a CSP3 browser voids 'self', 'unsafe-inline' and every host
 *      source in that directive. A <script src> without a nonce therefore
 *      works everywhere the policy is absent and is blocked on the live site.
 *      The button just never appears.
 *
 *   3. THE REF TAG IS WRONG FOR THE SURFACE. The tag in the message body is
 *      the ONLY measurement that counts real texts — Grasshopper's inbox is
 *      where volume is read, not GA4. Phone taps must carry BVO-M, QR scans
 *      BVO-QR, plain page visits BVO-P. Collapse two of those onto one tag
 *      and the numbers still look healthy while meaning nothing.
 *
 * ⚠️ SECTION 2 EXECUTES public/js/text-us.js. It does not grep it. The
 * script is run in a stub DOM and the hrefs it actually produces are
 * compared against the three tags — per Rule 14, the gate must run the
 * decision, and a regex over this file would pass on a script that builds a
 * perfectly-formed sms: link to the wrong tag.
 *
 * Runs with no DB and no env: nothing here touches a connection.
 */

const fs     = require('fs');
const path   = require('path');
const vm     = require('vm');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* Section 3 requires the router, which pulls in controllers and through them
   config/database, which hard-exits without DB_PASS. The mysql2 pool is
   lazy — nothing here dials it — so a placeholder is enough, and the real
   value is restored afterwards so a gate never leaves it set. Same pattern
   as gate_admin_lockout.js and gate_customer_outreach.js. */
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

/* The route, written once. Everything below is asserted against this. */
const ROUTE = '/text-us';

/* ═══ 1. THE QR AND THE ROUTE AGREE ════════════════════════════════════
   The SVG is a module grid, not text, so the URL cannot be read out of it
   here without a QR decoder — Node has none and this repo takes no new
   dependency for one gate. So the decode is RECORDED, and the file is
   pinned to the hash it was decoded from:

     decoded 2026-11-29 with OpenCV's QRCodeDetector, by rasterising the 279
     <path> rects of public/images/bvo_qr.svg into a 37x37 module grid:
       -> https://www.bathroomvanitiesoutlet.com/text-us?src=qr

   The hash is what makes that recording honest. Regenerate or swap the QR
   and this fails until someone decodes the new file and updates both lines
   together — which is exactly the moment to check it still points at a
   route that exists. BVO_TEXT_US_WRITEUP.md §2 says how to regenerate. */
console.log('--- 1. QR code vs the route ---');

const QR_SHA     = 'b7418bac3b0325593a4193b9d4835bb0f8f245b16a28e3ae69189a0ecf916a35';
const QR_DECODED = 'https://www.bathroomvanitiesoutlet.com/text-us?src=qr';

const qrPath = 'public/images/bvo_qr.svg';
const qrHere = fs.existsSync(path.join(ROOT, qrPath));
ok('the QR image is in public/images', qrHere,
   `${qrPath} is missing — the desktop panel would render a broken image`);

if (qrHere) {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, qrPath))).digest('hex');
  ok('the QR file is the one that was decoded', sha === QR_SHA,
     `sha256 is ${sha}, recorded ${QR_SHA} — decode the new file and update BOTH constants`);
}

const qrUrl = new URL(QR_DECODED);
ok('the QR path is the route this app serves', qrUrl.pathname === ROUTE,
   `QR points at ${qrUrl.pathname}, route is ${ROUTE} — printed codes would 404`);
ok('the QR carries the src=qr marker', qrUrl.searchParams.get('src') === 'qr',
   'without ?src=qr every scan is counted as a plain page visit (BVO-P)');
/* The QR is absolute, so its host matters too: siteUrl.base() is what the
   canonical and the 301s enforce, and a QR on the other host eats a redirect
   on every scan at best, and a closed robots.txt at worst. */
const siteUrl = require(path.join(ROOT, 'src/utils/siteUrl'));
ok('the QR host is the canonical host', `${qrUrl.protocol}//${qrUrl.host}` === siteUrl.base(),
   `QR host ${qrUrl.host}, canonical ${siteUrl.base()}`);

/* ═══ 2. THE SCRIPT, EXECUTED ══════════════════════════════════════════
   A stub DOM, small enough to read. It implements only what text-us.js
   touches; anything the script starts using that is missing here throws,
   which fails the gate rather than passing quietly. */
console.log('--- 2. text-us.js, executed against a stub DOM ---');

function makeEl(tag) {
  const attrs = {};
  return {
    tagName: String(tag || '').toUpperCase(),
    style: { cssText: '' },
    innerHTML: '', textContent: '', href: '', id: '',
    children: [],
    listeners: [],
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    addEventListener(t, f) { this.listeners.push([t, f]); },
    appendChild(c) { this.children.push(c); return c; },
    querySelectorAll() { return []; },
  };
}

function run({ ua, pathname, search, existing }) {
  const byId = Object.assign({}, existing || {});
  const body = makeEl('body');
  const doc = {
    readyState: 'complete',
    body,
    createElement: makeEl,
    getElementById: id => byId[id] || null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const ctx = {
    document: doc,
    navigator: { userAgent: ua, clipboard: { writeText() {} } },
    location: { pathname, search },
    console,
    events: [],
  };
  ctx.window = ctx;
  /* The event sink. gtag's real signature is gtag('event', name), so the
     NAME is the second argument — reading the first collects the literal
     string "event" every time, which is a sink that records nothing while
     looking like it works. It did exactly that on the first run here. */
  ctx.gtag = (kind, name) => { ctx.events.push(name); };
  vm.createContext(ctx);
  vm.runInContext(read('public/js/text-us.js'), ctx, { filename: 'text-us.js' });
  return { ctx, body, byId };
}

const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148';
const UA_DESK  = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0 Safari/537.36';

/* ── 2a. the floating button, phone ── */
const phone = run({ ua: UA_PHONE, pathname: '/', search: '' });
const pBtn  = phone.body.children.find(c => c.id === 'rfl-tx-btn');
ok('a phone gets the floating button', !!pBtn, 'no #rfl-tx-btn was appended');

/* The exact string a phone opens Messages with. Hardcoded, not rebuilt from
   the script's own parts — the point is the TAG, and recomputing it here
   would assert only that the script agrees with itself. */
const SMS_M = 'sms:+18777771948?&body=Hi!%20I%20have%20a%20question%20about%20a%20vanity.%20(ref%3A%20BVO-M)';
if (pBtn) {
  ok('the phone href is a tagged sms: link to the BVO line', pBtn.href === SMS_M,
     `got ${pBtn.href}`);
  ok('the button is labelled for a screen reader', pBtn.getAttribute('aria-label') === 'Text us',
     `aria-label is ${pBtn.getAttribute('aria-label')}`);
}

/* ── 2b. the floating button, desktop ── */
const desk = run({ ua: UA_DESK, pathname: '/', search: '' });
const dBtn = desk.body.children.find(c => c.id === 'rfl-tx-btn');
ok('a desktop visitor gets the same button', !!dBtn, 'no #rfl-tx-btn was appended');
ok('the desktop href is the page, not an sms: link',
   !!dBtn && dBtn.href === ROUTE,
   `got ${dBtn && dBtn.href} — a desktop sms: link does nothing on most machines`);

/* ── 2c. it does not fight #scrollTopBtn for the corner ──
   The clearance is computed from site-bundle.css, the stylesheet that is
   actually served, so this tracks a future move of the scroll button
   instead of restating a number someone typed here once. */
const bundle = read('public/css/site-bundle.css');
const stRule = /\.scroll-top-btn\{[^}]*\}/.exec(bundle);
ok('#scrollTopBtn still has a rule in the served bundle', !!stRule,
   'cannot compute the clearance — did the selector move?');
if (stRule && dBtn) {
  const num = (re, src) => { const m = re.exec(src); return m ? parseFloat(m[1]) : null; };
  const stBottom = num(/bottom:(\d+(?:\.\d+)?)px/, stRule[0]);
  const stHeight = num(/height:(\d+(?:\.\d+)?)px/, stRule[0]);
  /* The 640px band shrinks it to bottom:16/height:40; the base rule is the
     taller of the two once its own bottom is added, so the base rule is the
     clearance that matters. */
  const needed = (stBottom || 0) + (stHeight || 0);
  const ours   = num(/bottom:(\d+(?:\.\d+)?)px/, dBtn.style.cssText);
  ok('the Text us button clears the scroll-to-top button',
     ours !== null && needed > 0 && ours >= needed,
     `Text us sits at bottom:${ours}px, scroll-top occupies up to ${needed}px — they overlap`);
  ok('both are pinned to the same edge, so the clearance is the whole story',
     /right:\s*\d/.test(dBtn.style.cssText) && /right:\d/.test(stRule[0]),
     'one of them moved to the left edge; this comparison no longer means anything');
}

/* ── 2d. /text-us itself ── */
const SMS_QR = 'sms:+18777771948?&body=Hi!%20I%20have%20a%20question%20about%20a%20vanity.%20(ref%3A%20BVO-QR)';
const SMS_P  = 'sms:+18777771948?&body=Hi!%20I%20have%20a%20question%20about%20a%20vanity.%20(ref%3A%20BVO-P)';

const startQr = makeEl('a'); startQr.id = 'rfl-tx-start';
const scanned = run({ ua: UA_PHONE, pathname: ROUTE, search: '?src=qr',
                      existing: { 'rfl-tx-start': startQr } });
ok('a scanned QR tags the text BVO-QR', startQr.href === SMS_QR, `got ${startQr.href}`);
ok('a scan also fires rfl_text_qr_scan', scanned.ctx.events.includes('rfl_text_qr_scan'),
   `events: ${JSON.stringify(scanned.ctx.events)}`);

const startPl = makeEl('a'); startPl.id = 'rfl-tx-start';
const plain = run({ ua: UA_PHONE, pathname: ROUTE, search: '',
                    existing: { 'rfl-tx-start': startPl } });
ok('a plain visit to the page tags the text BVO-P', startPl.href === SMS_P, `got ${startPl.href}`);
ok('a plain visit does NOT fire the scan event', !plain.ctx.events.includes('rfl_text_qr_scan'),
   'every page visit would be counted as a QR scan');

/* All three tags must be distinct, which is the whole reason they exist. */
ok('the three surfaces carry three different tags',
   new Set([SMS_M, SMS_QR, SMS_P]).size === 3, 'two surfaces share a tag');

ok('the page does not also get a floating button',
   !plain.body.children.some(c => c.id === 'rfl-tx-btn'),
   'a second button would cover the page\'s own Start text');

/* ═══ 3. THE PAGE AND THE ROUTE ════════════════════════════════════════ */
console.log('--- 3. route, controller and template ---');

const router = require(path.join(ROOT, 'src/routes/index'));
const routed = (router.stack || []).some(l => l.route && l.route.path === ROUTE);
ok('the app registers GET /text-us', routed,
   'the QR leads to a 404 — grep the router stack for the path');

/* The controller is CALLED, not read: noindex and the canonical are the two
   things a utility page must get right and both are decided in code. */
const ctrl = require(path.join(ROOT, 'src/controllers/textUsController'));
let rendered = null;
ctrl.index({ query: {} }, { render: (view, locals) => { rendered = { view, locals }; } });
ok('it renders the text-us template', !!rendered && rendered.view === 'pages/text-us',
   `rendered ${rendered && rendered.view}`);
ok('the page is noindex', !!rendered && rendered.locals.noindex === true,
   'a one-button utility page would be indexed');
ok('the canonical is the bare path, not the ?src=qr variant',
   !!rendered && rendered.locals.canonicalUrl === `${siteUrl.base()}${ROUTE}`,
   `canonical is ${rendered && rendered.locals.canonicalUrl}`);

/* The template's fallback href. It is deliberately UNTAGGED — the script
   replaces it — but it must still reach the right number for a no-JS
   visitor, and it must keep the id the script binds to. */
const tpl = read('views/pages/text-us.ejs');
ok('the template keeps the id the script binds to', /id="rfl-tx-start"/.test(tpl),
   'the href would never be tagged; every text would read as untracked');
ok('the no-JS fallback still texts the BVO line', /href="sms:\+18777771948"/.test(tpl),
   'a visitor with JS off gets no working link');

/* Sitemap: never listed. Asserted as absence from the generator rather than
   by fetching the XML, so it holds with no DB. */
ok('/text-us is not advertised in the sitemap',
   !/text-us/.test(read('src/controllers/sitemapController.js')),
   'a noindexed utility page in the sitemap is a contradictory signal');

/* ═══ 4. CSP — THE NONCE ═══════════════════════════════════════════════ */
console.log('--- 4. the script tag survives the policy ---');

const layout = read('views/layouts/main.ejs');
/* Matched by LINE, not by <script[^>]*>. The nonce attribute is an EJS tag
   — nonce="<%= cspNonce %>" — and that `%>` contains a `>`, so every
   [^>]*-style pattern stops dead before reaching src=. The first version of
   this check did exactly that and reported the tag missing while it was
   sitting in the file. */
const tagLine = layout.split('\n').find(l => /<script[^]*src="\/js\/text-us\.js/.test(l));
const tag = tagLine ? [tagLine] : null;
ok('the layout loads text-us.js', !!tag, 'the button ships on no page at all');
if (tag) {
  ok('the tag carries cspNonce', /nonce="<%=\s*cspNonce\s*%>"/.test(tag[0]),
     'strict-dynamic voids \'self\' — this tag is BLOCKED on the live site only');
  ok('the tag is cache-busted', /text-us\.js\?v=\d+/.test(tag[0]),
     '.htaccess caches /js for a long time; returning visitors keep the old file');
}
/* The reason the nonce is load-bearing, asserted at the source rather than
   trusted: if 'strict-dynamic' ever leaves script-src, the check above
   becomes belt-and-braces instead of the only thing holding the file up —
   and this line is where someone will find that out. */
ok("script-src still carries 'strict-dynamic'",
   /scriptSrc:[\s\S]{0,400}'strict-dynamic'/.test(read('src/server.js')),
   'policy changed — re-read the nonce reasoning in text-us.js before relaxing it');
/* The panel sets inline style attributes through innerHTML, which style-src
   governs. It renders today only because 'unsafe-inline' is present. */
ok("style-src still carries 'unsafe-inline'",
   /styleSrc:[^\]]*'unsafe-inline'/.test(read('src/server.js')),
   'the QR panel would render unstyled — it uses inline style attributes');

console.log(fail ? `\nFAILED (${fail})` : '\nAll text-us gates passed');
process.exit(fail ? 1 : 0);
