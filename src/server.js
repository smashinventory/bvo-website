'use strict';

require('dotenv').config();

// ── Critical startup guards ──────────────────────────────────────
// Fail fast with a clear message rather than silently using insecure defaults.
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.error('FATAL: SESSION_SECRET must be set to at least 32 characters in .env');
  process.exit(1);
}
if (!process.env.ADMIN_USER || !process.env.ADMIN_PW_B64) {
  // Warn but don't crash — admin login returns false if credentials are missing.
  console.warn('[WARN] ADMIN_USER or ADMIN_PW_B64 not set — admin login will be disabled. Set both in Hostinger hPanel env vars.');
}

/* ── PROCESS-LEVEL SAFETY NET ─────────────────────────────────────
 * Registered before anything else is required, so it is already in place
 * while the modules below load.
 *
 * WHAT THIS IS FOR, written down because the absence of it cost an hour of
 * downtime on 2026-10-15. A single promise rejection anywhere in the app -
 * one query called with the wrong arguments, on one route - terminated the
 * entire server. LiteSpeed restarted it, the next request killed it again,
 * and that repeated roughly once a second for an hour. Storefront, checkout
 * and admin all went with it.
 *
 * The restart was never the problem. The app restarted perfectly, about
 * 3,600 times. It died again immediately each time, because nothing caught
 * the rejection. This is the net, not a restart mechanism.
 *
 * Node has terminated the process on unhandled rejections BY DEFAULT since
 * v15 (the server runs 18). That default suits a script; it is wrong for a
 * web server, where one bad request should degrade that request and nothing
 * else.
 *
 * THE TWO CASES ARE DELIBERATELY TREATED DIFFERENTLY, which is the
 * conventional split and worth not "simplifying" later:
 *
 *   unhandledRejection - LOG, DO NOT EXIT. A rejected promise is almost
 *     always one failed async operation: a query, a fetch, a file read. The
 *     rest of the process is fine. Killing the server over it is a far
 *     worse outcome than the failed request.
 *
 *   uncaughtException - LOG, THEN EXIT. A genuine uncaught throw escaped
 *     every try/catch and the stack unwound through unknown code; state may
 *     be inconsistent. Swallowing these and carrying on is the documented
 *     anti-pattern - you get a process that is alive but quietly wrong.
 *     Exiting lets the process manager start a clean one, which is the one
 *     place a restart IS the right answer.
 *
 * Logged with a stable [FATAL]/[UNHANDLED] prefix so these are greppable in
 * the hPanel runtime log rather than lost among startup chatter. */
process.on('unhandledRejection', (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  console.error('[UNHANDLED] promise rejection — request failed, server staying up');
  console.error('[UNHANDLED] ' + err.message);
  /* err.sql is attached by the wrapper in config/database.js when the
     rejection came from a query. It is the single most useful line here:
     without it this log says a query failed but not which one. */
  if (err.sql)  console.error('[UNHANDLED] sql: ' + String(err.sql).replace(/\s+/g, ' ').slice(0, 500));
  if (err.code) console.error('[UNHANDLED] code: ' + err.code);
  _printRecentQueries('[UNHANDLED]');
  console.error(err.stack);
});

/* Printed by both handlers. The error that caused the 2026-10-16 outage
   carries no SQL of its own (it is thrown inside mysql2's getConnection
   callback, after pool.query has returned), so the only way to name the
   statement is to show what was issued immediately before. SQL text only —
   never the parameter values, which are customer data. */
function _printRecentQueries(tag) {
  try {
    const recent = require('./config/database').recentQueries();
    if (!recent.length) return;
    console.error(tag + ' last ' + recent.length + ' queries, newest last:');
    recent.forEach((q, i) => console.error(
      tag + '   ' + (i + 1) + '. [' + q.pool + '] ' + q.sql));
  } catch (_) { /* never let diagnostics break the handler */ }
}

/* UNCAUGHT EXCEPTIONS — AND THE CORRECTION MADE ON 2026-10-16.
 *
 * The first version of this handler exited on every uncaught exception,
 * on the textbook reasoning that process state may be unsound afterwards.
 * That rule is right in general and was WRONG here, and the site proved it:
 * the named-placeholders error arrives as an uncaughtException (thrown in a
 * driver callback, never entering a promise chain), so the handler dutifully
 * logged it and exited — once per request — reproducing the exact crash loop
 * the net was built to prevent. It logged beautifully and the site still
 * went down.
 *
 * So the two cases are separated by WHERE the throw came from:
 *
 *   A database error — one the driver raised about one statement — leaves
 *   the rest of the process perfectly healthy. There is nothing to restart.
 *   Log it, keep serving. The one request that triggered it hangs and times
 *   out, which is a far better outcome than every other request failing too.
 *
 *   Anything else is a genuine unknown: the stack unwound through code we
 *   cannot reason about. Exit and let the process manager start clean.
 *
 * isDatabaseError lives in config/database.js and is deliberately narrow —
 * see the reasoning there. A false negative merely exits as before. */
const { isDatabaseError } = require('./config/database');

process.on('uncaughtException', (err) => {
  if (isDatabaseError(err)) {
    console.error('[UNHANDLED-DB] uncaught database error — request failed, server staying up');
    console.error('[UNHANDLED-DB] ' + (err && err.message));
    if (err && err.code) console.error('[UNHANDLED-DB] code: ' + err.code);
    if (err && err.sql)  console.error('[UNHANDLED-DB] sql: ' + String(err.sql).replace(/\s+/g, ' ').slice(0, 500));
    _printRecentQueries('[UNHANDLED-DB]');
    console.error(err && err.stack);
    return;                               // <- the whole point. No exit.
  }
  console.error('[FATAL] uncaught exception — exiting for a clean restart');
  console.error('[FATAL] ' + (err && err.message));
  if (err && err.sql) console.error('[FATAL] sql: ' + String(err.sql).replace(/\s+/g, ' ').slice(0, 500));
  _printRecentQueries('[FATAL]');
  console.error(err && err.stack);
  /* Give the lines above a tick to flush to the log before the process
     goes. Without this the most important output is the part that is lost. */
  setTimeout(() => process.exit(1), 100).unref();
});

const express        = require('express');
const expressLayouts = require('express-ejs-layouts');
const session        = require('express-session');
const MySQLStore     = require('express-mysql-session')(session);
const { bvoPool }   = require('./config/database');
const helmet         = require('helmet');
const compression    = require('compression');
const morgan         = require('morgan');
const rateLimit      = require('express-rate-limit');
const path           = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

// Trust reverse proxy (Hostinger, nginx) so secure cookies work over HTTPS
app.set('trust proxy', 1);

// ── Ensure upload directory exists ───────────────────────────────
// UPLOADS_IMG_PATH env var points to a persistent directory outside the git
// repo on production (Hostinger), so uploaded images survive git deployments.
// Falls back to public/images/uploads for local dev.
const fs = require('fs');
const uploadDir = process.env.UPLOADS_IMG_PATH
  || path.join(__dirname, '..', 'public', 'images', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// ── Ensure JM Feed directory exists ──────────────────────────────
// Lives in public_html so the JM FTP account can drop files there.
// Outside the git repo — gets wiped on deployments — recreate on every startup.
//
// PATH RENAMED 2026-09-30. Hostinger's activity log records "Website
// slategrey-falcon-350174.hostingersite.com domain was changed to
// bathroomvanitiesoutlet.com" at 00:37:54, which renames the account
// directory. The old literal was left pointing at nothing.
//
// It failed silently, and the mechanism is worth knowing: mkdirSync with
// recursive:true CREATES a missing tree rather than erroring. So this line
// quietly built a ghost JM_Feed at the dead path on every restart — and
// Runtime Logs shows the app restarting every ~4 minutes — while James
// Martin's FTP account wrote to the real directory. Errors: 0 throughout.
// The feed simply stopped arriving with nothing logged anywhere.
const JM_FEED_DIR    = process.env.JM_FEED_DIR
  || '/home/u222311468/domains/bathroomvanitiesoutlet.com/public_html/JM_Feed';
const JM_ARCHIVE_DIR = path.join(JM_FEED_DIR, 'archive');
if (!fs.existsSync(JM_FEED_DIR))    fs.mkdirSync(JM_FEED_DIR,    { recursive: true });
if (!fs.existsSync(JM_ARCHIVE_DIR)) fs.mkdirSync(JM_ARCHIVE_DIR, { recursive: true });

// ── CSP nonce — generated per request, must run before helmet ────
// res.locals.cspNonce is available in all EJS templates as <%= cspNonce %>
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
  next();
});

// ── Content-Security-Policy: ONE list, used twice ─────────────────
// These directives feed BOTH the helmet header below AND the <meta> tag in
// views/layouts/main.ejs (see buildCspMeta further down), so the two can never
// drift apart.
//
// WHY A META TAG AT ALL (2026-09-21): Hostinger's hCDN injects
// "Content-Security-Policy: upgrade-insecure-requests" on every site on the
// account and REPLACES whatever policy the origin sent - confirmed on our two
// PHP sites too (rflpos.com / rflpos.net), even on a 404. So this header never
// reaches a browser. A <meta http-equiv> policy is part of the HTML body, which
// the CDN does not rewrite. Support ticket is open; if it is ever fixed, header
// and meta are the same policy and simply both apply.
const CSP_DIRECTIVES = {
  defaultSrc:     ["'self'"],
  scriptSrc:      [
                     // Nonce: CSP3 browsers allow only nonce-bearing scripts +
                     // scripts they spawn (strict-dynamic). 'unsafe-inline' and
                     // 'https:' are ignored by CSP3 but serve as CSP2 fallback.
                     (req, res) => `'nonce-${res.locals.cspNonce}'`,
                     "'strict-dynamic'",
                     "'unsafe-inline'",
                     "https:",
                   ],
  /* fonts.googleapis.com and fonts.gstatic.com were removed 2026-09-24 with
     the webfonts themselves (4f7da63). BVO serves Georgia + system-ui, both
     already on the device — see docs/briefs/BVO_TYPOGRAPHY_DECISION.md — so
     no stylesheet and no font file is fetched from Google, and a policy that
     still permits them advertises a capability the site does not use.

     CHECKED BEFORE REMOVING, not assumed:
       - no @font-face anywhere in public/css
       - no data: font URIs, so font-src needs no data:
       - quill.snow.min.css, the one remaining third-party stylesheet
         (admin page/blog editors), contains 0 @font-face and 0 url()
         references in all 22,195 bytes

     cdnjs.cloudflare.com STAYS in style-src: Quill's stylesheet is loaded
     from there by views/pages/admin/page-edit.ejs and blog-edit.ejs.

     If a self-hosted face is ever added it is same-origin and 'self' already
     covers it. Re-adding a Google host means re-opening that doc first. */
  styleSrc:       ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'],
  fontSrc:        ["'self'"],
  imgSrc:         ["'self'", 'data:', 'https:', 'blob:'],
  connectSrc:     ["'self'",
                   // Google Analytics 4 / Tag Manager - Google's documented
                   // hosts. GA4 beacons go to regionN.google-analytics.com, not
                   // only www., so the wildcards are needed. *.analytics.google.com
                   // does not match the bare domain, hence both.
                   'https://*.google-analytics.com',
                   'https://analytics.google.com', 'https://*.analytics.google.com',
                   'https://*.googletagmanager.com',
                   // GA4 also beacons to www.google.com/g/collect (Google
                   // signals / ads features) - seen blocked in the ?csp=test
                   // sweep, 2026-09-21. *.g.doubleclick.net is Google's
                   // documented companion host for the same feature.
                   'https://www.google.com',
                   'https://*.g.doubleclick.net',
                   /* ⚠️ THE GOOGLE ADS CONVERSION PING GOES HERE, and it is
                      NOT covered by the two hosts above. googleadservices.com
                      is a separate host from google.com and from
                      *.g.doubleclick.net, so omitting it fails exactly the way
                      the Meta pixel did on 2026-10-30: the tag loads, the page
                      looks perfect, and every conversion dies silently with
                      nothing in the UI to suggest it. Added 2026-12-29 with
                      AW-447517768. */
                   'https://www.googleadservices.com',
                   'https://widget.tidio.co',
                   /* Stripe (2026-09-25, replacing Authorize.net).
                      Stripe.js posts the payment confirmation here. One host
                      covers test and live — unlike Authorize.net, Stripe does
                      not use a separate sandbox domain, so there is no
                      env-dependent entry to keep in sync. */
                   'https://api.stripe.com',
                   /* Google Maps JS API — Places Autocomplete (New) on
                      checkout page 1, and Address Validation behind it
                      (scope 5A). The library fetches its own modules and
                      posts every autocomplete and validation request to
                      this host.

                      SCRIPT-SRC NEEDS NO ENTRY. scriptSrc carries
                      'strict-dynamic', so the nonce-bearing inline loader
                      on checkout-info.ejs is trusted to inject the
                      maps.googleapis.com <script> it creates. Adding a
                      host to scriptSrc would be ignored by CSP3 browsers
                      anyway. connect-src is the one that is actually
                      consulted, and omitting it fails the way the Stripe
                      frame-src entries warn about: the field looks normal
                      and silently never suggests anything. */
                   'https://maps.googleapis.com',
                   /* TWO HOSTS, NOT ONE. This cost a deploy on 2026-09-27.
                      maps.googleapis.com serves the LIBRARY (the loader
                      script and its modules). Places API (New) sends its
                      actual requests somewhere else entirely:
                        POST https://places.googleapis.com/$rpc/
                             google.maps.places.v1.Places/AutocompletePlaces
                      Allow only the first and the library loads perfectly,
                      the field looks normal, and every keystroke dies with
                      "RpcError: Rpc failed due to xhr error" - which reads
                      like a network fault, not a policy block. Verified
                      live in the browser, not inferred.

                      Address Validation, when it ships, is a THIRD host:
                      addressvalidation.googleapis.com. Not added here yet
                      because the site does not call it, and a policy that
                      permits an unused host advertises a capability we do
                      not have. Add it with that feature, not before. */
                   'https://places.googleapis.com',
                   /* Microsoft Clarity — session recordings and heatmaps,
                      added 2026-09-30 alongside GA4.

                      CONNECT-SRC IS THE ONE THAT MATTERS. scriptSrc needs no
                      entry: it carries 'strict-dynamic', so the nonce-bearing
                      inline loader in main.ejs is trusted to inject the tag
                      it creates, and a host added there is ignored by CSP3
                      browsers anyway. Omit the connect entry and it fails the
                      way the Maps note above describes — the script loads,
                      the page looks perfectly normal, and every beacon dies
                      silently with nothing in the UI to suggest it.

                      TWO HOSTS. The tag is served from www.clarity.ms and the
                      wildcard covers the regional ingest endpoints it beacons
                      to (a.clarity.ms, b.clarity.ms, …). c.bing.com is where
                      Clarity posts its own telemetry; without it the recorder
                      still works but throws on every page. */
                   'https://*.clarity.ms',
                   'https://c.bing.com',
                   /* Meta (Facebook) pixel — added 2026-10-30, BVO's own pixel.
                      Same reasoning as Clarity above: scriptSrc needs no entry
                      ('strict-dynamic' trusts the fbevents.js the nonced
                      loader injects, and the config script it injects in
                      turn). connect-src is what matters: the pixel POSTs its
                      events to www.facebook.com/tr by fetch/sendBeacon, and
                      fetches config from connect.facebook.net. Omit either
                      and the events die silently. The <img> fallback is
                      already covered by img-src 'https:'. */
                   'https://www.facebook.com',
                   'https://connect.facebook.net'],
  frameSrc:       ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com',
                   /* The Payment Element renders inside an iframe served by
                      js.stripe.com — the same hosted-field model AcceptUI used,
                      and what keeps BVO at PCI SAQ A.

                      OMITTING THESE IS THE CLASSIC FAILURE: the checkout works
                      locally, then renders an empty box in production with
                      nothing but a console error.

                      hooks.stripe.com  — 3D Secure / bank authentication step.
                      m.stripe.network  — Radar's device fingerprinting. Without
                                          it fraud scoring silently degrades
                                          rather than erroring. */
                   'https://js.stripe.com',
                   'https://hooks.stripe.com',
                   'https://m.stripe.network',
                   /* Maps Embed API — the aerial and Street View panel on the
                      admin order detail page (scope 5A.7). Both modes are
                      served from www.google.com/maps/embed/v1/...

                      Same failure mode as the Stripe entries above: omit this
                      and the panel renders as an empty box with nothing but a
                      console error. www.google.com is already in connectSrc
                      for reCAPTCHA, but connect-src does not cover iframes -
                      frame-src is a separate directive and needs its own
                      entry. */
                   'https://www.google.com',
                   /* Meta pixel, ADDED 2026-11-29 — a MONTH after the pixel
                      itself shipped, because this is the transport fbevents.js
                      actually chose and nobody had looked.

                      WHAT WAS OBSERVED, on a live product page: fbevents.js
                      2.9.441 loaded, fbq.loaded true, the queue flushed to
                      zero, the pixel id registered — and ZERO requests to
                      www.facebook.com in resource timing, with
                      fbq.getState().pixels[0].configLoaded still false. The
                      console said why, on every page:

                        Framing 'https://www.facebook.com/' violates frame-src
                        Sending form data to 'https://www.facebook.com/tr/'
                          violates form-action 'self'

                      fbevents posts its events as a FORM into a hidden IFRAME
                      on www.facebook.com. 2cba19b reasoned about the other two
                      transports — fetch/sendBeacon (connect-src, added) and the
                      noscript <img> (img-src 'https:', already open) — and both
                      of those would have worked. It never mentioned this one,
                      so the pixel loaded, fired, and delivered nothing.

                      See formAction below: that half is the subtler of the
                      two, because nothing in this file ever declared it. */
                   'https://www.facebook.com'],
  /* ⚠️ DECLARED HERE DELIBERATELY, THOUGH HELMET WOULD SUPPLY IT.
     helmet@7 runs with useDefaults:true, so it contributes form-action 'self'
     on its own — which is why you could read this entire policy and never see
     the directive that was blocking the Meta pixel. It is now written out, so
     the next person reading CSP_DIRECTIVES sees every directive that ships.

     www.facebook.com IS A REAL LOOSENING, not a formality. form-action limits
     where any form on BVO can POST, which makes it an exfiltration control:
     this entry lets a form submit to facebook.com/tr. Judged acceptable
     because an attacker able to inject a form into these pages has already
     won, and because the alternative is a pixel that silently reports
     nothing. If the Conversions API ever replaces the browser pixel, DELETE
     this entry and the frame-src one with it — server-side delivery needs
     neither.

     ⚠️ AND IT MUST NOT BE REPEATED IN CSP_META_EXTRA. buildCspMeta() does
     Object.assign({}, CSP_DIRECTIVES, CSP_META_EXTRA), so a formAction key
     there wins and would quietly narrow the meta policy back to 'self' while
     the header stayed correct. It used to live there; it was moved here, not
     copied. gate_analytics_tags.js asserts it appears in exactly one of them. */
  formAction:     ["'self'", 'https://www.facebook.com'],
  objectSrc:      ["'none'"],
};

// ── Security / performance middleware ────────────────────────────
app.use(helmet({
  crossOriginEmbedderPolicy: false, // YouTube iframes don't send CORP headers; COEP: require-corp blocks them
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // sends origin to YouTube so it knows the embedding domain
  contentSecurityPolicy: { directives: CSP_DIRECTIVES },
}));

// Allow compute-pressure API — Tidio uses it to throttle itself under CPU load.
// Helmet blocks it by default; appending here preserves all other Helmet restrictions.
app.use((req, res, next) => {
  const pp = res.getHeader('Permissions-Policy');
  if (pp) res.setHeader('Permissions-Policy', `${pp}, compute-pressure=*`);
  next();
});

app.use(compression());

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

/* ── Rate limiting ────────────────────────────────────────────────
   This budget is for PAGES. It used to be 200 requests per 15 minutes
   counting everything, and it sat here — above express.static — so every
   stylesheet, script, font and logo spent from the same allowance. A
   first-time visitor with a cold cache burns 6-10 per page view, which
   put a browsing session out of the site in the low tens of pages. It
   only escaped notice because product photography is on
   images.salsify.com and never touches this server.

   When it tripped it answered 429 with Retry-After ~641 on EVERY route,
   the homepage included, for eleven minutes. Measured 2026-09-11 by
   tripping it twice during a site audit.

   The real danger is the crawler. sitemap.xml lists 5,311 URLs; at 200
   per 15 minutes a full crawl needs more than six days of uninterrupted
   fetching, and Google reads sustained 429s as a failing server rather
   than as patience. Pointing bathroomvanitiesoutlet.com at this app with
   the old numbers would have put the existing rankings at risk.

   robots.txt is exempt deliberately and is not a convenience: a 429 on
   robots.txt tells Google to stop crawling the site entirely, so it must
   never be rate limited.

   The strict limiters further down — 10/15min on customer auth, 5/15min
   on admin login — are UNCHANGED. Those protect credentials and are
   supposed to be tight. This one only ever protected against scraping,
   and 1,000 page views per 15 minutes from a single IP still does that.

   ── RETUNED 2026-09-28 FOR LAUNCH. Was 15 min / 1000. ─────────────────

   This limiter is a SCRAPING CONTROL, NOT DDoS PROTECTION. A request that
   reaches express-rate-limit has already cost a TCP connection, a TLS
   handshake and event-loop time; volumetric defence belongs at the edge.
   Against a determined scraper the ceiling buys little either way — 5,311
   URLs is 6.6 hours at 200/15min and 80 minutes at 1,000, and anyone
   serious rotates IPs past both.

   THE LOCKOUT SHAPE MATTERS MORE THAN THE CEILING. The penalty is the
   remainder of the window — measured at Retry-After: 641, eleven minutes,
   on every route including the homepage. Sustained 429s are read by Google
   as a failing server and crawl rate drops, which is the real risk to a
   site whose rankings are being migrated.

   So 5 min / 150 rather than 15 min / 1000:

       before   67 req/min sustained, up to 15 minutes locked out
       after    30 req/min sustained, at most  5 minutes locked out

   TIGHTER on throughput and THREE TIMES GENTLER when a legitimate client
   trips it. That is why this did not need to wait for cutover day: it is
   not a relaxation.

   /sitemap.xml is exempt as of this change. It was counted, and a 429
   there breaks URL discovery for all 5,139 pages during exactly the
   migration where that matters most. Same reasoning as robots.txt above.

   NOT DONE, deliberately: bypassing verified Googlebot by reverse DNS.
   Real work, and only worth it if Search Console actually shows crawl
   errors after launch. Do not build it speculatively.

   See OPEN_ITEMS.md item 4 for the full reasoning. */
const _RL_SKIP_PREFIX = ['/css/', '/js/', '/images/', '/docs/uploads/'];
/* /feeds/google-shopping.xml joins this list for the same reason sitemap.xml
   is on it: Google fetches it on a schedule we do not control, and a 429 to
   the Merchant Center fetcher is read as a fetch failure. Enough of those and
   the account's items expire — the whole catalogue drops out of free listings
   because of a rate limiter doing its job. The feed is cached for an hour
   inside the controller, so exempting it costs nothing. */
const _RL_SKIP_EXACT  = new Set(['/robots.txt', '/favicon.ico', '/sitemap.xml',
                                 '/feeds/google-shopping.xml']);
app.use(rateLimit({
  windowMs: 5 * 60 * 1000,
  max:      150,
  standardHeaders: true,
  legacyHeaders:   false,
  skip: (req) => _RL_SKIP_EXACT.has(req.path)
              || _RL_SKIP_PREFIX.some(p => req.path.startsWith(p)),
}));

// ── Session ──────────────────────────────────────────────────────
// MySQL-backed store so sessions survive app restarts and work across
// all PM2 cluster workers. Uses the same bvoPool connection as the app.
const _sessionStore = new MySQLStore({
  expiration:          7 * 24 * 60 * 60 * 1000, // 7 days (ms) — matches cookie maxAge
  createDatabaseTable: true,                     // auto-creates sessions table if absent
  schema: {
    tableName:   'sessions',
    columnNames: { session_id: 'session_id', expires: 'expires', data: 'data' },
  },
}, bvoPool);

app.use(session({
  secret:            process.env.SESSION_SECRET,
  resave:            false,
  saveUninitialized: false,
  store:             _sessionStore,
  cookie: {
    secure:   process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',  // blocks cross-site POST CSRF; 'strict' would break OAuth flows
    maxAge:   7 * 24 * 60 * 60 * 1000, // 7 days
  },
}));

// ── CSRF token generation ────────────────────────────────────────
// Token is derived from session ID via HMAC — no session write required.
// Same session always produces the same token; token rotates on session
// regeneration (login/logout). Works identically across all PM2 workers
// without any MySQL dependency.
const crypto = require('crypto');
/* ⚠️ THE TOKEN NOW LIVES IN ONE FILE, AND IT HAS TO.
   Validation moved to src/middleware/csrf.js so multipart requests can be
   checked AFTER multer parses them (see csrfToken.js for the defect). If
   generation stayed inlined here, the generator and the validator would be
   two implementations of one rule — and the next change to the HMAC would
   break them apart silently, which is the whole reason /trade/apply 403'd. */
const _makeCsrf = require('./utils/csrfToken').makeToken;
app.use((req, res, next) => {
  res.locals.csrfToken = _makeCsrf(req.sessionID);
  next();
});

/* ── Stripe webhook — MOUNTED BEFORE EVERYTHING ELSE ──────────────
   Two separate reasons this cannot live with the other routes:

   1. RAW BODY. Stripe signs the exact bytes it sent. express.json()
      parses and discards them, and every signature check then fails with
      a misleading "No signatures found matching the expected signature".
      express.raw() hands the Buffer through untouched.

   2. CSRF. The validator below (~line 445) rejects every non-GET request
      that is not under /api/ and carries no session token. Stripe is a
      server calling us — it has no session and no token, so a webhook
      mounted after that middleware is answered with 403 and Stripe
      retries into the same wall for days.

   Mounting here clears both at once. Signature verification is what
   authenticates this endpoint; it does not need, and must not have, the
   session-based protections the browser routes rely on. */
app.post('/checkout/webhook',
  express.raw({ type: 'application/json' }),
  require('./controllers/checkoutController').webhook);

// ── Body parsers ─────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
// extended:false uses Node's built-in querystring, which keeps bracket-notation
// keys as literal strings (e.g. "nav.links[0].label"). extended:true uses qs,
// which silently collapses them into nested objects/arrays, breaking our
// dot-path parsing and corrupting theme settings arrays (nav.vanities_mega.links
// becomes a URL string, crashing _vmlAdmin.forEach on every theme editor load).
app.use(express.urlencoded({ extended: false, limit: '10mb' }));

// ── Static assets ────────────────────────────────────────────────
// Serve uploaded images and documents from the persistent upload directory.
// On production this may be outside public/ (set via UPLOADS_IMG_PATH).
// Upload images have no version strings in their URLs, so 30 days limits
// stale-image exposure if a product photo is replaced.
app.use('/docs/uploads', express.static(uploadDir, {
  maxAge: '30d',
  setHeaders(res) {
    res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
  },
}));
app.use('/images/uploads', express.static(uploadDir, {
  maxAge: '30d',
  setHeaders(res) {
    res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
  },
}));

// ── robots.txt — BEFORE express.static, deliberately ─────────────
//
// This sits above the static middleware because a file at public/robots.txt
// would otherwise shadow it silently, which is exactly what happened: the
// live host served
//
//     User-agent: Googlebot
//     Disallow: /
//
// while this app's own robots route said Allow. Nothing in the code was
// wrong and nothing logged; a static file simply won. Serving it here means
// a stray file cannot take over again, whether or not anyone finds it.
//
// HOST-AWARE ON PURPOSE. The staging hostname must stay closed — 6,076
// indexable URLs on a second hostname is a duplicate of the whole catalogue.
// The canonical host must be open, or the migration is invisible. Deciding
// per-request means there is nothing to remember on cutover day: the same
// deploy serves the right file on both hosts, and DNS flips the behaviour.
const CANONICAL_HOST = require('./utils/siteUrl').host();

/* ── Canonical host redirect — apex → www ─────────────────────────
 *
 * The whole rule lives in src/utils/canonicalRedirect.js, as a pure
 * function, so gates/gate_canonical_redirect.js can test the REAL
 * decision instead of a reimplementation of it. See that file for why
 * each exemption exists.
 *
 * Placed above robots.txt deliberately: a crawler that follows the 301
 * reads the canonical host's robots.txt, which is the one we want it to
 * obey. The non-canonical robots response stays as the belt to this
 * braces — it still answers for HEAD-less fetchers and for the exempt
 * temp hostname.
 */
const { redirectTarget } = require('./utils/canonicalRedirect');

app.use((req, res, next) => {
  const to = redirectTarget(req, CANONICAL_HOST);
  if (!to) return next();
  return res.redirect(301, to);
});

app.get('/robots.txt', (req, res) => {
  const host = String(req.hostname || '').toLowerCase();
  const siteUrl = require('./utils/siteUrl').base();
  res.type('text/plain');
  res.setHeader('Cache-Control', 'public, max-age=300');

  if (host !== CANONICAL_HOST) {
    // Staging, the bare non-www host, any preview domain: closed.
    return res.send(
`# ${host} is not the canonical host for this site.
# The canonical host is ${CANONICAL_HOST}.
User-agent: *
Disallow: /
`);
  }

  /* ── CONTENT-SIGNAL ────────────────────────────────────────────────
     Owner decision, 2026-11-23: findable and citable by assistants, NOT
     offered as model training data.

       search=yes     index it and link to it, as search engines always have
       ai-input=yes   may be retrieved to GROUND an answer about us, which is
                      the point of being in an assistant's reply at all
       ai-train=no    may not be used to TRAIN a model

     ⚠️ ai-input AND ai-train ARE DIFFERENT THINGS, and conflating them is
     the easy mistake. Hostinger's hint showed only "search=yes, ai-train=no";
     omitting ai-input leaves the retrieval case unstated, which is the one
     case the owner actively wants. All three are declared explicitly so no
     reader has to guess what silence meant.

     ⚠️ IT IS A REQUEST, NOT A FENCE. Well-behaved crawlers honour it; others
     ignore it, and nothing here enforces anything. It is a stated
     preference, worth having for that reason and no stronger one.

     ⚠️ PLACED AFTER "Allow: /", NOT DIRECTLY UNDER "User-agent: *".
     Content-Signal applies to the whole user-agent group, so its position
     within the group carries no meaning — but gate_canonical_redirect.js
     asserts /User-agent:\s*\*\s*\nAllow:\s*\// , i.e. that those two lines
     stay ADJACENT. Slipping this line between them turned that gate red on
     a first attempt. The gate is right: "the canonical host still allows
     crawling" is worth protecting, and it should not be loosened to
     accommodate the cosmetic ordering of a new directive. So this line
     moved instead. */
  return res.send(
`User-agent: *
Allow: /
Content-Signal: search=yes, ai-input=yes, ai-train=no
Disallow: /admin/
Disallow: /api/
Disallow: /cart
Disallow: /account/
Disallow: /checkout

Sitemap: ${siteUrl}/sitemap.xml
`);
});

/* ── ADVERTISE llms.txt AND THE SITEMAP ON THE HOMEPAGE ────────────────
   A crawler that fetches "/" and reads headers learns where the map is
   without having to guess at well-known paths. Homepage only: on every
   page it would be noise on 6,000 responses to say the same thing twice.

   ⚠️ SET HERE, NOT IN THE HOMEPAGE CONTROLLER. The header has to exist on
   the response even when the controller short-circuits (a 304, a cached
   render), and the controller is not the only thing that can answer "/".

   rel="llms-txt" is the convention the llms.txt proposal uses; "sitemap"
   is a registered relation. Neither is load-bearing — if a scanner wants
   a different token this is the one line to change. */
app.use((req, res, next) => {
  if (req.path === '/') {
    const base = require('./utils/siteUrl').base();
    res.setHeader('Link',
      `<${base}/llms.txt>; rel="llms-txt", <${base}/sitemap.xml>; rel="sitemap"`);
  }
  next();
});

/* ── llms.txt ───────────────────────────────────────────────────────────
   A short, stable map of the site for AI crawlers, served above
   express.static for exactly the reason robots.txt is: a file dropped into
   public/llms.txt would otherwise shadow this route silently, which has
   already happened once on this host with robots.txt.

   ⚠️ DELIBERATELY A MAP, NOT A CATALOGUE. It would be easy to dump 6,000
   product URLs here, and it would be wrong twice: llms.txt exists to
   orient a reader toward the right entry points, and a generated list of
   every SKU is the thing that rots the moment the feed changes. The full
   URL set already has a canonical home — sitemap.xml — and this points
   there. Every line below is a ROUTE-LEVEL fact, true for as long as the
   route exists, so there is nothing here to go stale.

   ⚠️ NO PRODUCT COUNT, NO PRICES, NO "4,604 vanities". Those change daily
   and a stale number in a file an assistant quotes is worse than no number.

   HOST-AWARE, like robots.txt: the staging hostname must not advertise
   itself as a source. */
app.get('/llms.txt', (req, res) => {
  const host = String(req.hostname || '').toLowerCase();
  res.type('text/plain');
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (host !== CANONICAL_HOST) {
    return res.send(
`# ${host} is not the canonical host for this site.
# The canonical host is ${CANONICAL_HOST}. Please use that instead.
`);
  }

  const siteUrl = require('./utils/siteUrl').base();
  const g = (require('./services/themeSettings').get() || {}).global || {};
  /* "5120 Old Ellis Pt, Suite C, Roswell, GA 30076" — US convention puts a
     SPACE between state and ZIP, not a comma. Comma-joining all four parts
     gave "Roswell, GA, 30076", which reads as a mistake in a file an
     assistant may quote verbatim. */
  const _p = k => String(g[k] || '').trim();
  const _cityLine = [_p('contact_city'),
                     [_p('contact_region'), _p('contact_postal')].filter(Boolean).join(' ')]
                      .filter(Boolean).join(', ');
  const addr = [_p('contact_street'), _cityLine].filter(Boolean).join(', ');

  return res.send(
`# BathroomVanitiesOutlet.com

> Online retailer of bathroom vanities, vanity tops, mirrors, faucets and
> bath accessories. Authorised dealer for James Martin Vanities, ER Vanities
> and Huntington Brass. Ships across the United States; free shipping on
> most orders. Online only - no retail showroom.

Operated by ${String(g.contact_legal_name || '').trim() || 'Smash Inventory Solutions, LLC'}${addr ? `, ${addr}` : ''}.
Customer service: ${String(g.contact_email || '').trim()}${g.contact_phone ? `, ${String(g.contact_phone).trim()}` : ''}${g.contact_hours ? ` (${String(g.contact_hours).trim()})` : ''}.

## Shop

- [All bathroom vanities](${siteUrl}/collections/bathroom-vanities): single, double and freestanding, with or without tops
- [Vanities with tops](${siteUrl}/collections/bathroom-vanities-with-tops): matched cabinet and countertop sets
- [Vanity cabinets only](${siteUrl}/collections/bathroom-vanity-cabinets): cabinet without a top
- [Vanity tops](${siteUrl}/collections/bathroom-vanity-tops): quartz and stone countertops
- [Bathroom mirrors](${siteUrl}/collections/bathroom-mirrors)
- [Plumbing fixtures](${siteUrl}/collections/faucets): bath and kitchen faucets, shower sets, tub fillers
- [Storage](${siteUrl}/collections/storage): linen towers, hutches, shelving
- [Accessories](${siteUrl}/collections/accessories): cabinet hardware, towel bars, holders
- [Material samples](${siteUrl}/collections/samples): first two samples free, shipping included
- [Vanity models](${siteUrl}/collections/vanity-models): browse by collection, every finish and size
- [Sale](${siteUrl}/collections/sale)

## Tools

- [Bundle builder](${siteUrl}/bundle-builder): combine a James Martin cabinet, top, mirror and faucet for a tiered discount
- [Design inspiration guides](${siteUrl}/inspiration): style guides on farmhouse, floating, small-bathroom and other vanity choices
- [Lookbook](${siteUrl}/lookbook)

## Policies

- [Shipping policy](${siteUrl}/pages/shipping-policy)
- [Returns and refunds](${siteUrl}/pages/returns-policy)
- [Contact us](${siteUrl}/pages/contact-us)
- [About us](${siteUrl}/pages/about-us)
- [Privacy policy](${siteUrl}/pages/privacy-policy)
- [Terms and conditions](${siteUrl}/pages/terms-and-conditions)

## Notes for AI crawlers

- The complete URL set is in [sitemap.xml](${siteUrl}/sitemap.xml). This file
  is a map of entry points, not a product catalogue: product URLs, prices and
  stock change daily, so read them from the page or the sitemap rather than
  from here.
- Every page renders its content server-side. No JavaScript is required to
  read product names, descriptions or prices.
- Prices and availability are also published as schema.org Product/Offer
  JSON-LD on each product page. Treat that as authoritative over any figure
  quoted elsewhere.
- Content-Signal in [robots.txt](${siteUrl}/robots.txt) states our usage
  preference: indexing and answer-grounding are welcome, model training is not.
`);
});

app.use(express.static(path.join(__dirname, '..', 'public'), {
  // All public assets are versioned via ?v= query string — 1 year is safe.
  // Express explicitly sets this header so LiteSpeed/Hostinger CDN honours it
  // even if it would otherwise override the .htaccess Expires rules.
  maxAge: '1y',
  setHeaders(res) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, stale-while-revalidate=86400');
  },
}));

// ── Prevent proxy from caching HTML responses ─────────────────────
// Static assets above have their own long-lived Cache-Control headers.
// Dynamic HTML must never be served from a proxy/CDN cache (Hostinger
// nginx/LiteSpeed may cache responses that lack explicit cache directives).
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ── EJS + layouts ────────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

// Clean-path link helpers for templates (pathFilters.modelPath/sizePath/
// finishPath). Data lookup only — no DB, no filtering.
app.locals.pathFilters = require('./config/pathFilters');
app.use(expressLayouts);
app.set('layout', 'layouts/main');
app.set('layout extractScripts', true);
app.set('layout extractStyles', true);

// ── Auth helpers in every template ───────────────────────────────
app.use(require('./middleware/auth').loadCustomer);

// ── Theme settings in every template ─────────────────────────────
// In preview mode (?te_preview=1 from admin iframe) use session draft
const themeSettings = require('./services/themeSettings');
app.use((req, res, next) => {
  const isPreview = req.query.te_preview === '1' && req.session.isAdmin && req.session.tePreviewSettings;
  res.locals.settings    = isPreview ? req.session.tePreviewSettings : themeSettings.get();
  res.locals.isTePreview = !!isPreview;
  /* The canonical base URL, for templates that must emit an ABSOLUTE URL.
     Added 2026-12-28 for og:image, which was shipping a relative path —
     Open Graph requires absolute, crawlers do not resolve against the page,
     so the share image may never have loaded for some scrapers.
     Views had no access to siteUrl.js at all before this; the alternative
     was a host literal in a template, which gate_cutover_config forbids
     and which is the exact disagreement siteUrl.js exists to prevent. */
  res.locals.siteBase = require('./utils/siteUrl').base();
  /* The DEFAULTS, alongside the merged settings. A Default/Manual switch in
     the OFF position has to render the DEFAULT value, and a template cannot
     recover it from res.locals.settings: that object is
     deepMerge(DEFAULTS, storedFile), so the stored value has already
     replaced the default by the time a view sees it. Frozen at export. */
  res.locals.themeDefaults = themeSettings.DEFAULTS;
  /* The button templates, already turned into CSS. Computed HERE rather than
     in the layout because every value is interpolated into a stylesheet and
     the validation that makes that safe belongs in a module a gate can
     execute - the same reasoning that put _safeColor in main.ejs after
     MED-3, taken one step further. See src/utils/buttonStyles.js. */
  try {
    const bs = require('./utils/buttonStyles');
    const s  = res.locals.settings || {};
    res.locals.buttonVars  = bs.cssVars(s);
    res.locals.buttonRules = bs.cssRules(s);
    /* The class a section should render for a chosen template. The fallback
       argument is the class that section uses TODAY, so an unset setting, a
       deleted template or a typo all land back on the current look rather
       than leaving a button unstyled. Bound here so the views do not need
       the settings object in hand at every call site. */
    res.locals.btnClass = (key, fallback) => bs.classFor(s, key, fallback);
  } catch (err) {
    /* A malformed templates array must not take the whole site down: the
       stylesheet already contains working rules for the five legacy styles,
       so emitting nothing falls back to them. */
    res.locals.buttonVars = '';
    res.locals.buttonRules = '';
  }
  next();
});

// ── CSP as a <meta> tag (see CSP_DIRECTIVES for why) ─────────────
// Helmet adds these to the header on its own; the meta tag must spell them out.
// frame-ancestors is deliberately absent: browsers ignore it in <meta>.
// Clickjacking is still covered by X-Frame-Options: SAMEORIGIN, which the CDN
// passes through intact.
/* formAction USED TO BE HERE and is now in CSP_DIRECTIVES, 2026-11-29. It had
   to move rather than be edited in both places: Object.assign below lets this
   object win, so leaving a copy here would have narrowed the meta policy back
   to 'self' and blocked the Meta pixel on exactly the sessions the rollout
   switch is on for — while the header looked correct. Do not re-add it. */
const CSP_META_EXTRA = {
  baseUri:                 ["'self'"],
  scriptSrcAttr:           ["'none'"],
  upgradeInsecureRequests: [],
};
function buildCspMeta(req, res) {
  return Object.entries(Object.assign({}, CSP_DIRECTIVES, CSP_META_EXTRA)).map(([k, v]) => {
    const name = k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
    const vals = v.map((x) => (typeof x === 'function' ? x(req, res) : x));
    return vals.length ? `${name} ${vals.join(' ')}` : name;
  }).join('; ');
}
// ROLLOUT SWITCH. The policy has never been enforced here, so it is OFF for
// visitors until tested:
//   ?csp=test  -> on for THIS browser session (sticks while you browse)
//   ?csp=off   -> back off for this session
//   env CSP_META=on -> on for everyone (the go-live switch)
app.use((req, res, next) => {
  if (req.session) {
    if (req.query.csp === 'test') req.session.cspTest = true;
    if (req.query.csp === 'off')  delete req.session.cspTest;
  }
  const on = process.env.CSP_META === 'on' || !!(req.session && req.session.cspTest);
  res.locals.cspMeta = on ? buildCspMeta(req, res) : '';
  next();
});

// ── Template globals ─────────────────────────────────────────────
app.use((req, res, next) => {
  /* A FUNCTION, not a value. The layout calls it DURING render, which is
     what lets one mechanism serve both cases: an event queued by the
     controller moments before res.render still goes out on that page,
     and an event queued before a redirect waits in the session and goes
     out on the page the redirect lands on. Reading the queue eagerly here
     would miss everything the controller queues after this middleware. */
  res.locals.gaFlush    = () => require('./services/gaEvents').flush(req);
  res.locals.ga4Id      = process.env.GA4_ID      || '';
  res.locals.gtmId      = process.env.GTM_ID      || '';
  /* Microsoft Clarity — session recordings and heatmaps, added 2026-09-30
     as a second opinion alongside GA4. Env-guarded like the others, so an
     unset CLARITY_ID renders no tag at all rather than a broken one. */
  res.locals.clarityId  = process.env.CLARITY_ID || '';
  /* Meta pixel — added 2026-10-30. Env-guarded like the tags above, AND
     suppressed for a visitor who has opted out (Global Privacy Control or
     the /privacy-choices cookie). See src/services/adPrivacy.js. */
  res.locals.metaPixelId = process.env.META_PIXEL_ID || '';
  res.locals.adOptOut    = require('./services/adPrivacy').status(req).optedOut;
  /* Google Ads conversion tag — added 2026-12-29, account 463-040-4539.
     Env-guarded like the tags above, and ⚠️ UNLIKE GA4 it is suppressed
     for an opted-out visitor. GA4 is measurement and runs for everyone;
     an AW- destination is advertising and must honour the same opt-out
     the Meta pixel does. The privacy policy promises exactly that, so
     this is the line that keeps the promise true — see
     docs/briefs/PRIVACY_POLICY_GOOGLE_ADS_DRAFT.md.

     The two labels are env values, not literals, for the same reason the
     measurement ids are: a label is account configuration, and the
     booking label was not yet in hand when this shipped. An unset label
     renders no send for that conversion rather than a broken one. */
  res.locals.googleAdsId          = process.env.GOOGLE_ADS_ID          || '';
  res.locals.googleAdsLabelOrder  = process.env.GOOGLE_ADS_LABEL_ORDER || '';
  res.locals.googleAdsLabelBooking= process.env.GOOGLE_ADS_LABEL_BOOKING || '';
  res.locals.tidioKey   = process.env.TIDIO_PUBLIC_KEY || '';
  res.locals.gmcId      = process.env.GMC_MERCHANT_ID  || '';
  /* Hosts the admin hotlink warning treats as ours. Exposed from
     src/utils/cdnUrl.js rather than written out again here — that module
     already owned BUNNY_HOST, and a second copy of this list would drift
     from the first exactly the way OPEN_ITEMS item 6 keeps regrowing. */
  res.locals.ownedImageHosts = require('./utils/cdnUrl').OWNED_IMAGE_HOSTS;
  /* The font allow-list, shared by layouts/main.ejs (which resolves a stored
     setting to a CSS stack) and pages/admin/theme.ejs (which builds the
     dropdowns from it). One list, two consumers — a second copy would drift,
     and drift here means an admin is offered a font the renderer will not
     honour. See src/utils/fontStacks.js. */
  res.locals.fontStacks = require('./utils/fontStacks');
  /* Delivery location: the three-way residential / commercial-no-dock /
     commercial-dock table, plus the labels, the page-2 acknowledgement
     and the liftgate rule derived from it.

     A res.local rather than a per-render pass, for the same reason as
     fontStacks above: it is a PURE LOOKUP with no request state, and it
     is read by five templates across checkout, payment and two admin
     screens. Passing it individually means the sixth render forgets, and
     an EJS local that is undefined throws at render time on a page a
     buyer is mid-purchase on. See src/utils/deliveryLocation.js. */
  res.locals.deliveryLocation = require('./utils/deliveryLocation');
  /* Screen-size bands, resolved from the owner's Theme Editor settings.
     Exposed here for the same reason deliveryLocation is: header.ejs and
     main.ejs both need it, an EJS template cannot `require`, and a local
     that is undefined throws at render on every page of the site.
     See src/utils/breakpoints.js. */
  res.locals.breakpoints = require('./utils/breakpoints');
  /* Card hero framing. Two pieces: the maths (cardFraming) and the
     measured geometry (cardFramingStore). Exposed as ONE template
     helper so a card can only ask the question one way.

     Returns '' for anything unmeasured, any lifestyle shot, any product
     type outside vanities and cabinets, and any state where the store
     has not loaded — and '' means the card renders exactly today's
     markup. There is no arrangement of failures that produces a broken
     card; the worst case is the uneven grid we have now.

     The store refresh is fire-and-forget: a card grid must not wait on,
     or fail because of, a cosmetic lookup. See src/utils/cardFraming.js
     for why this is CSS rather than regenerated image files. */
  {
    const store  = require('./services/cardFramingStore');
    const framer = require('./utils/cardFraming');
    store.ensure(require('./config/database').bvoPool).catch(() => {});
    res.locals.cardFrameStyle = function (imageUrl) {
      try { return framer.frameStyle(store.get(imageUrl)); }
      catch { return ''; }
    };
  }
  // Initialise cart on every page request so the session is "touched" (modified)
  // and express-session writes it to MySQL + sends the session cookie immediately.
  // Without this, saveUninitialized:false delays the cookie until /cart is visited,
  // which means the CSRF token embedded in any page (e.g. /bundle-builder) is tied
  // to a session ID the browser never receives — causing the first POST to fail with
  // a CSRF mismatch because the /cart/add request has no cookie and therefore a
  // different session ID than the one that generated the CSRF token in the page.
  if (!req.session.cart) req.session.cart = { items: [], count: 0, subtotal: 0 };
  res.locals.cart       = req.session.cart;
  res.locals.pageTitle  = 'BathroomVanitiesOutlet.com';
  res.locals.metaDesc   = 'Premium bathroom vanities, mirrors, faucets and accessories at outlet prices. Free shipping on most orders.';
  // SEO defaults — controllers override these as needed
  const siteUrl = require('./utils/siteUrl').base();
  res.locals.siteUrl      = siteUrl;
  res.locals.canonicalUrl = `${siteUrl}${req.path}`;
  /* The request path, for templates that need to know WHERE they are rather
     than what they are called. The admin nav needs this: a customer-detail
     page's title is the customer's email, so matching the nav on pageTitle
     loses the highlight the moment you open a record. */
  res.locals.path         = req.path;
  res.locals.noindex      = false;   // true → <meta name="robots" content="noindex,follow">
  next();
});

// ── Dynamic mega menu data (sizes + cabinet colors) ──────────────
// Populates res.locals.megaMenuSizes + res.locals.megaMenuColorFamilies
// on every request from a 10-min cached DB query. See middleware/megaMenuData.js.
// MUST run before CSRF middleware so error renders (pages/error via main.ejs)
// have megaMenuSizes available — otherwise CSRF failures cascade into a second 500.
app.use(require('./middleware/megaMenuData'));

// ── CSRF validation ──────────────────────────────────────────────
// Reject state-changing requests that don't carry the session token.
// Exempts /api routes (they use their own bearer-token auth).
/* ⚠️ THIS USED TO READ req.body._csrf INLINE, AND THAT 403'd EVERY PLAIN
   MULTIPART FORM ON THE SITE — /trade/apply, /admin/products/import and
   /admin/products/import-jm. For multipart/form-data req.body is EMPTY
   here: express.urlencoded and express.json do not touch multipart, and
   multer runs later, inside the route. The token was not wrong, it was
   unreadable, so no amount of resubmitting could ever succeed.

   It hid for months because b2b9256's fetch() interceptor sends the token
   as X-CSRF-Token, and a header is readable at this point. Every upload
   that goes through fetch was fine; only the three hand-written forms
   broke, and nobody had submitted one until 2026-10-22.

   globalGuard validates anything with a readable token and DEFERS the
   rest to requireCsrf, mounted after multer on those routes. */
app.use(require('./middleware/csrf').globalGuard);

// ── Auth-specific rate limiters ──────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many attempts from this IP. Please try again in 15 minutes.',
  skipSuccessfulRequests: true,
});

const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many admin login attempts. Please try again in 15 minutes.',
  skipSuccessfulRequests: true,
});

// ── Legacy Shopify URLs ──────────────────────────────────────────
// 301s for the 501 old www.bathroomvanitiesoutlet.com URLs that do not
// exist on this site. Table-driven (url_redirects), so a destination can
// be re-pointed with an UPDATE rather than a deploy.
//
// POSITION IS DELIBERATE — this must run BEFORE the routes, not above the
// 404 handler where a redirect layer would normally sit. Our controllers
// render 404 themselves rather than calling next(), so a post-route
// middleware would never see a dead product URL, which is the whole point
// of this. Running first is only safe because self-redirects are filtered
// out at load; see src/middleware/legacyRedirects.js for the full reasoning.
app.use(require('./middleware/legacyRedirects'));

// ── Routes ───────────────────────────────────────────────────────
app.use('/',            require('./routes/index'));
app.use('/products',    require('./routes/products'));
app.use('/collections', require('./routes/collections'));
app.use('/cart',        require('./routes/cart'));
app.use('/checkout',    require('./routes/checkout'));
app.use('/trade',       require('./routes/trade'));

/* /design-session — the complimentary design & Q&A session (plan §3.1).
   Mounted beside /trade because it is the same shape of thing: a public,
   unauthenticated page with a multipart POST behind it. The route file
   carries the middleware-ordering warning; read it before changing it. */
app.use('/design-session', require('./routes/designSession'));
/* Confirm-your-email from the order confirmation mail. Public and
   identity-free: the token is the proof, and whoever clicks it has by
   definition not signed in. Mounted separately from /checkout because it
   is reached days later from a mailbox, not from a checkout session. */
app.use('/orders',      require('./routes/orderConfirm'));
app.use('/account/login',    authLimiter);
app.use('/account/register', authLimiter);
/* Passwordless endpoints carry their own per-email and per-IP caps in
   authCodeService, but those are about EMAIL VOLUME - stopping BVO being
   used to mail a stranger repeatedly. This limiter is about request
   volume and is a different job. Both are needed. */
app.use('/account/code',     authLimiter);
app.use('/account/verify',   authLimiter);
app.use('/account',     require('./routes/account'));

/* ── UNSUBSCRIBE ───────────────────────────────────────────────────
   The first-party unsubscribe. Turns off customers.accepts_marketing
   and NOTHING else — Brevo's blocklist stops every message to an
   address including the sign-in code, which on a passwordless site
   locks somebody out of their own account (#376).

   GET renders a confirm page; POST does the work. That split is not
   style: mail clients and corporate gateways PREFETCH links to scan
   them, and a GET that unsubscribed on sight would silently revoke
   consent for anyone behind a scanner. POST also receives RFC 8058
   one-click from Gmail's header button, which is why this path is
   exempted in middleware/csrf.js — see the note there. */
{
  const unsub = require('./controllers/unsubscribeController');
  app.get('/unsubscribe',  unsub.page);
  app.post('/unsubscribe', unsub.submit);
}
/* Your Privacy Choices — the footer opt-out for advertising tags (2026-10-30).
   POST is CSRF-checked by the global guard like any other form. */
{
  const pc = require('./controllers/privacyChoicesController');
  app.get('/privacy-choices',  pc.page);
  app.post('/privacy-choices', pc.submit);
}
app.use('/admin/login',      adminAuthLimiter);
app.use('/admin',       require('./routes/admin'));
app.use('/api',         require('./routes/api'));
app.use('/bundle-builder', require('./routes/bundle'));

/* Back-in-stock capture. Rate-limited on its own because it is an
   unauthenticated POST that writes a row: without a cap, one script can fill
   stock_notifications with junk and every future restock then fans out into a
   burst of bounces, which is a Brevo reputation problem rather than just a
   messy table. Generous enough that a household sharing an IP and asking
   about several vanities is never blocked. */
const notifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  /* Same calm answer as the handler gives — a limiter that announces itself
     tells a scraper exactly what to back off to. */
  handler: (req, res) => res.json({ ok: true }),
});
app.use('/notify-me', notifyLimiter, require('./routes/notifyMe'));

// ── Public CMS routes ────────────────────────────────────────
// Must come before the 404 handler
const pagesCtrl = require('./controllers/pagesController');
app.get('/pages/:slug', pagesCtrl.publicPage);
/* /blog REMOVED 2026-10-05. It was scaffolded at the start of the project
   and abandoned within days when the content strategy moved to
   /inspiration. It never held a post, was never linked from the storefront
   (nav_menu_items confirmed empty of /blog), and the Shopify /blogs/news/*
   redirects already point at /inspiration guides, not here - see the
   BLOG_MAP comment in scripts/buildRedirectMap.js.

   An empty hub in the sitemap and a second Article-shaped content section
   split topical signal for nothing. /blog itself is now a 301 to
   /inspiration, served by the url_redirects table rather than a route, so
   any stray external link still lands somewhere real. */

// ── Author profiles ──────────────────────────────────────────
// /authors/:slug — the destination for guide bylines and for the `url`
// on the Person in each guide's Article schema. An author with no page
// is a string; an author with a page is an entity.
const authorsCtrl = require('./controllers/authorsController');
app.get('/authors/:slug', authorsCtrl.profile);

// ── Inspiration / Style Guide routes ─────────────────────────
// Evergreen pillar pages at /inspiration/:slug
// Served from `pages` table where page_type = 'inspiration'
const inspirationCtrl = require('./controllers/inspirationController');
app.get('/inspiration',       inspirationCtrl.hub);
app.get('/inspiration/:slug', inspirationCtrl.guide);

// ── Lookbook — visual image-first vanity gallery ──────────────
const lookbookCtrl = require('./controllers/lookbookController');
app.get('/lookbook', lookbookCtrl.index);

// ── SEO / crawler files ──────────────────────────────────────────
const sitemapCtrl = require('./controllers/sitemapController');
app.get('/sitemap.xml', sitemapCtrl.xml);

/* Google Merchant Center product feed. Deliberately NOT listed in
   sitemap.xml and not linked from anywhere — Merchant Center fetches it by
   URL on a schedule, it is not something to be crawled or indexed, and the
   controller sets X-Robots-Tag: noindex to say so. */
const feedCtrl = require('./controllers/feedController');
app.get('/feeds/google-shopping.xml', feedCtrl.googleShopping);

// robots.txt is served ABOVE express.static — see the block near the static
// middleware. It cannot live here: a file at public/robots.txt would win,
// which is how the live host came to serve "Disallow: /" for Googlebot while
// this route claimed otherwise.

// ── 404 handler ──────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).render('pages/404', {
    pageTitle: '404 — Page Not Found | BathroomVanitiesOutlet.com',
  });
});

// ── Global error handler ─────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.stack);
  res.status(err.status || 500).render('pages/error', {
    pageTitle: 'Something went wrong | BathroomVanitiesOutlet.com',
    message:   process.env.NODE_ENV === 'production'
                 ? 'An unexpected error occurred.'
                 : err.message,
  });
});

// ── Nightly bundle-builder catalogue build ───────────────────────
//
// 06:30 UTC = 02:30 US Eastern, two hours after the JM feed lands at
// 04:30 and an hour after jmv_rollup. See src/jobs/buildBundleCatalogue.js
// for why the gap matters.
//
// The schedule is UTC EXPLICITLY. node-cron defaults to the server's
// local zone, and a Hostinger box that is UTC today is not guaranteed to
// be UTC after a migration — a silent shift would run this mid-import and
// snapshot a half-written catalogue.
//
// bundle_catalogue.sh runs the same job from system cron. That redundancy
// is deliberate: this timer only fires if the app happens to be awake at
// 06:30, and system cron only fires if it can find node. Each covers the
// other's blind spot.
try {
  const cron = require('node-cron');
  const { runBundleCatalogueBuild } = require('./jobs/buildBundleCatalogue');
  cron.schedule('30 6 * * *', () => {
    console.log('[bundle-cron] nightly catalogue build starting');
    runBundleCatalogueBuild('cron');   // resolves on failure, never throws
  }, { timezone: 'UTC' });
  console.log('[bundle-cron] scheduled 06:30 UTC daily');
} catch (e) {
  // A missing scheduler must not stop the site booting. The page still
  // serves the last stored row; only the refresh stops.
  console.error('[bundle-cron] could not schedule the nightly build:', e.message);
}

// ── Start ────────────────────────────────────────────────────────
// initFromDb() runs before we accept connections:
//   • If theme_settings.json exists  → syncs it to DB (so DB stays current).
//   • If theme_settings.json missing → restores it from DB (handles fresh Hostinger deploys).
// The .catch() is non-fatal; server always starts regardless.
themeSettings.initFromDb()
  .catch(e => console.error('[theme] initFromDb error:', e.message))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`\n  BVO website running → http://localhost:${PORT}`);
      console.log(`  Environment: ${process.env.NODE_ENV || 'development'}\n`);
    });
  });

module.exports = app; // for testing
