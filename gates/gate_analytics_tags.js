#!/usr/bin/env node
'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   gate_analytics_tags.js — the analytics tags stay env-guarded, stay
   deferred, and keep the CSP entries they actually need.

   Run:  node gates/gate_analytics_tags.js
   Exit: 0 = pass, 1 = fail

   Every failure here is invisible on the page. A missing connect-src host
   does not break rendering — the script loads, the layout is perfect, and
   the beacons die silently, which is exactly how the Google Maps Places
   entry cost a deploy on 2026-09-27. An un-deferred tag does not break
   anything either; it just quietly hands back ~250ms of LCP that was
   measured and paid for. Neither shows up in a browser tab, so both are
   asserted.
   ───────────────────────────────────────────────────────────────────────── */

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fail = 0;
const ok = (name, cond, detail) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!cond) { fail++; if (detail) console.log(`        ${detail}`); }
};

const server = read('src/server.js');
const layout = read('views/layouts/main.ejs');

/* The layout carries the tags plus a long comment block explaining them.
   Assertions about CODE must not be satisfied by prose, so EJS comment tags
   are stripped before anything is measured. Without this, a gate asserting
   "clarity.ms appears" would pass on a comment that merely mentions it. */
const code = layout
  .replace(/<%\/\*[\s\S]*?\*\/%>/g, '')
  .replace(/<%#[\s\S]*?%>/g, '');

/* ═══ 1. NOTHING RENDERS WITHOUT AN ID ══════════════════════════════
   An unset env var must produce no tag at all. A tag built from an empty
   id is worse than absent: it loads a third-party script that can never
   report, so it costs the bandwidth and returns nothing. */
console.log('--- both tags are env-guarded ---');
{
  ok('server.js exposes clarityId from the environment',
     /res\.locals\.clarityId\s*=\s*process\.env\.CLARITY_ID\s*\|\|\s*''/.test(server));
  ok('server.js exposes ga4Id from the environment',
     /res\.locals\.ga4Id\s*=\s*process\.env\.GA4_ID\s*\|\|\s*''/.test(server));

  ok('the Clarity block is wrapped in a truthiness check on clarityId',
     /<%\s*if\s*\([^%]*clarityId[^%]*\)\s*\{\s*%>/.test(code),
     'without the guard an unset CLARITY_ID renders clarity.ms/tag/ with no id');
  ok('the GA4 block is still wrapped in a truthiness check',
     /<%\s*if\s*\(\s*_gaId\s*&&/.test(code));
}

/* ═══ 2. BOTH TAGS LOAD WITH THE PAGE ═══════════════════════════════
   As of 2026-09-30 neither tag is deferred. Clarity went eager first, to
   isolate whether the deferral was why its install never registered; GA4
   followed, at Sam's call, to re-measure the LCP cost against the page as
   it stands today rather than as it stood on 2026-09-22.

   THIS SECTION ASSERTS THE STATE WE INTEND, NOT THE STATE WE HAPPEN TO BE
   IN. That is the whole reason it is worth writing: if a later session
   reintroduces a deferred loader for either tag — reasonably, perhaps, off
   the back of a fresh measurement — the gate fails and forces the decision
   to be made explicitly and re-recorded here, instead of drifting back in
   as a silent "optimisation" nobody measured. The previous loader is intact
   in git history at f89af87 if it needs to come back. */
console.log('\n--- neither tag is deferred ---');
{
  /* Isolate each block around its OWN marker. An earlier version sliced by
     a fixed offset from the Clarity tag, which silently cut through the GA4
     loader once the comment lengths changed — the gate failed on correct
     code. Anchor on the thing being measured, never on a distance from it. */
  const ci = code.indexOf('clarity.ms/tag/');
  ok('the Clarity tag is present at all', ci > -1);
  const blockAround = (idx) => idx < 0 ? '' : (() => {
    /* walk back to this block's opening EJS guard, forward to its close */
    const start = code.lastIndexOf('<% if', idx);
    const end   = code.indexOf('<% } %>', idx);
    return code.slice(start < 0 ? 0 : start, end < 0 ? code.length : end);
  })();
  const cBlock = blockAround(ci);

  ok('Clarity runs at parse time, with no deferral wrapper',
     !/setTimeout\(load,\s*\d+\)/.test(cBlock) &&
     !/addEventListener\(e,load/.test(cBlock),
     'the whole point of the current state is that Clarity is NOT deferred — ' +
     'if a loader has crept back, the isolation test is invalid');
  ok('Clarity still creates the script itself (stock snippet shape)',
     /createElement\(r\)/.test(cBlock) && /insertBefore/.test(cBlock),
     'Microsoft injects rather than using a plain src tag; keeping that shape ' +
     'means we are testing their snippet, not our approximation of it');
  ok('the Clarity id is interpolated, not hardcoded',
     /clarityId/.test(cBlock),
     'a literal id here would survive an env change and mislead');

  const gBlock = blockAround(code.indexOf('googletagmanager.com/gtag/js'));
  /* Asserted as the ABSENCE of the loader's parts, not just of the timer.
     Deleting only `setTimeout(load,3000)` would leave gtag loading solely on
     first interaction with no fallback at all — strictly worse than the
     deferral it replaced, and invisible in any lab measurement, which never
     interacts with the page. That is the specific wrong outcome this guards
     against, so all three pieces are named. */
  ok('GA4 has no timer',
     !/setTimeout\(load,\s*\d+\)/.test(gBlock),
     'GA4 now loads with the page; a timer means the loader is back');
  ok('GA4 has no interaction listeners',
     !/pointerdown/.test(gBlock) && !/addEventListener\(e,load/.test(gBlock),
     'interaction-gated loading with no timer is the worst of both — gtag ' +
     'would never fire for a visitor who reads and leaves');
  ok('GA4 has no visibilitychange fallback',
     !/visibilitychange/.test(gBlock),
     'a leftover fallback implies the rest of the loader is meant to be there');
  ok('GA4 still injects the script and still primes dataLayer first',
     /createElement\('script'\)/.test(gBlock) &&
     gBlock.indexOf('window.dataLayer') > -1 &&
     gBlock.indexOf('window.dataLayer') < gBlock.indexOf('createElement'),
     'the config calls must be queued BEFORE the tag is requested or the ' +
     'pageview can arrive without the real URL and referrer');
  ok('the two blocks are genuinely separate',
     gBlock.indexOf('clarity.ms') === -1 && cBlock.indexOf('googletagmanager') === -1,
     'if one block contains both markers the slicing is wrong and every ' +
     'assertion above is measuring the wrong thing');
}

/* ═══ 3. THE CSP HOSTS THAT ACTUALLY GET CONSULTED ══════════════════
   scriptSrc deliberately has no entry — 'strict-dynamic' covers the
   injected tag, and a host there is ignored by CSP3 browsers. connectSrc
   is the one that silently kills the beacons if it is wrong. */
console.log('\n--- connect-src carries the hosts the beacons need ---');
{
  const connect = server.slice(server.indexOf('connectSrc:'),
                               server.indexOf('frameSrc:'));
  ok("connect-src allows the Clarity tag host and its regional ingests",
     /'https:\/\/\*\.clarity\.ms'/.test(connect),
     'the wildcard covers a.clarity.ms, b.clarity.ms and friends');
  ok("connect-src allows c.bing.com",
     /'https:\/\/c\.bing\.com'/.test(connect),
     'Clarity posts its own telemetry here; without it every page throws');

  /* Regression guard on the entries that already cost a deploy. */
  ok('the Google Maps pair is still intact',
     /maps\.googleapis\.com/.test(connect) && /places\.googleapis\.com/.test(connect),
     'both are needed — see the note in server.js, learned 2026-09-27');
  ok('the GA4 beacon hosts are still intact',
     /google-analytics\.com/.test(connect) && /googletagmanager\.com/.test(connect));
}

/* ═══ 4. NO DEFERRED LOADERS ANYWHERE IN THE LAYOUT ═════════════════
   Section 2 checks each tag's own block. This one sweeps the WHOLE file, so
   a third tag added later with a copied-and-pasted loader is caught even
   though sections 2 and 3 know nothing about it. */
console.log('\n--- no deferred loader anywhere in the layout ---');
{
  const loaders = (code.match(/setTimeout\(load,\s*\d+\)/g) || []).length;
  ok('there are no deferred script loaders',
     loaders === 0,
     `found ${loaders} — expected 0. Both analytics tags load with the page ` +
     `as of 2026-09-30; if a loader is being reintroduced on the strength of ` +
     `a fresh measurement, update section 2 and this count together and ` +
     `record the number in the template comment`);
}

/* ═══ 5. META PIXEL — ENV-GUARDED, OPT-OUT HONORED, EVENTS WIRED ═════
   Added 2026-10-30. The owner chose the US "middle path": the pixel runs by
   default, and is suppressed for anyone who opts out at /privacy-choices or
   whose browser sends Global Privacy Control. Every failure below is
   invisible on the page — an ignored opt-out looks exactly like a working
   one — so each piece is asserted. */
console.log('\n--- Meta pixel: env-guarded, opt-out honored, events wired ---');
{
  ok('server.js exposes metaPixelId from the environment',
     /res\.locals\.metaPixelId\s*=\s*process\.env\.META_PIXEL_ID\s*\|\|\s*''/.test(server));
  ok('server.js exposes adOptOut from adPrivacy',
     /res\.locals\.adOptOut\s*=\s*require\('\.\/services\/adPrivacy'\)\.status\(req\)\.optedOut/.test(server));

  const fi = code.indexOf('connect.facebook.net/en_US/fbevents.js');
  ok('the Meta pixel snippet is present', fi > -1);
  const fStart = code.lastIndexOf('<% if', fi);
  const fGuard = code.slice(fStart, code.indexOf('%>', fStart) + 2);
  ok('the pixel block is guarded on metaPixelId', /metaPixelId/.test(fGuard),
     'an unset META_PIXEL_ID must render no tag at all');
  ok('the pixel block is guarded on adOptOut (negated)', /!\s*\(?[^%]*adOptOut/.test(fGuard),
     'without this the opt-out link and GPC do nothing — the pixel fires for everyone');
  ok('the pixel id is interpolated, not hardcoded',
     /fbq\('init',\s*'<%=\s*metaPixelId\s*%>'\)/.test(code));
  ok('the pixel block renders BEFORE the ecommerce flush',
     fi > -1 && fi < code.indexOf('gaFlush()'),
     'the flush calls fbq(); after the flush, fbq does not exist yet and every event is dropped');

  const ni = code.indexOf('facebook.com/tr?id=');
  const nStart = code.lastIndexOf('<% if', ni);
  const nGuard = code.slice(nStart, code.indexOf('%>', nStart) + 2);
  ok('the noscript pixel carries the same two guards',
     ni > -1 && /metaPixelId/.test(nGuard) && /adOptOut/.test(nGuard),
     'a noscript image that ignores opt-out still shares the page view');

  const connect = server.slice(server.indexOf('connectSrc:'), server.indexOf('frameSrc:'));
  ok("connect-src allows www.facebook.com (event beacons)",
     /'https:\/\/www\.facebook\.com'/.test(connect));
  ok("connect-src allows connect.facebook.net (pixel config)",
     /'https:\/\/connect\.facebook\.net'/.test(connect));

  /* ── THE TRANSPORT fbevents ACTUALLY USES, added 2026-11-29 ──────────
     connect-src alone was asserted here for a month while the pixel
     delivered nothing. fbevents.js posts its events as a FORM into a hidden
     IFRAME on www.facebook.com, and BOTH halves were blocked:

       Framing 'https://www.facebook.com/' violates frame-src
       Sending form data to 'https://www.facebook.com/tr/'
         violates form-action 'self'

     Measured on a live product page 2026-11-29: fbq.loaded true, queue
     flushed, configLoaded FALSE, and zero requests to www.facebook.com.
     Nothing on the page looked wrong, which is why it ran for a month.

     form-action is the one worth understanding: it was never written in
     this codebase at all. helmet@7 defaults useDefaults:true and supplies
     form-action 'self' itself, so the directive doing the blocking was
     invisible in CSP_DIRECTIVES. It is declared explicitly now. */
  const vm = require('vm');

  /* Both policy objects, EVALUATED, not pattern-matched. The precedence bug
     guarded below is a property of Object.assign, and no regex over either
     object can see it — only building the thing buildCspMeta() builds can.
     Sliced on their closing lines; if either moves this throws and the gate
     fails loudly rather than skipping the check. */
  const lit = (startMarker, endMarker) => {
    const a = server.indexOf(startMarker);
    const b = server.indexOf(endMarker, a);
    if (a === -1 || b === -1) throw new Error(`cannot slice ${startMarker} — did it move?`);
    /* -1 at each end on purpose: start AT the '{' (the last character of the
       start marker), and stop BEFORE the ';' that closes the statement.
       Including that ';' makes the wrapped literal '({...};)' — a syntax
       error, which is how the first run of this check failed. */
    return server.slice(a + startMarker.length - 1, b + endMarker.length - 1);
  };
  let DIR = null, EXTRA = null, merged = null;
  try {
    DIR   = vm.runInNewContext('(' + lit('const CSP_DIRECTIVES = {', "  objectSrc:      [\"'none'\"],\n};") + ')');
    EXTRA = vm.runInNewContext('(' + lit('const CSP_META_EXTRA = {', '  upgradeInsecureRequests: [],\n};') + ')');
    merged = Object.assign({}, DIR, EXTRA);
  } catch (e) {
    ok('both CSP objects can be read out of server.js', false, e.message);
  }

  if (merged) {
    ok('frame-src allows www.facebook.com (the pixel iframe)',
       (DIR.frameSrc || []).includes('https://www.facebook.com'),
       'fbevents cannot open its delivery iframe — events are generated and dropped');

    ok('form-action is declared in CSP_DIRECTIVES, not left to helmet',
       Array.isArray(DIR.formAction),
       "helmet's useDefaults supplies form-action 'self' invisibly; declare it so it is readable");

    ok('form-action allows www.facebook.com (the /tr POST)',
       (DIR.formAction || []).includes('https://www.facebook.com'),
       'the pixel posts its events as a form; without this they are blocked');

    ok("form-action still allows 'self'",
       (DIR.formAction || []).includes("'self'"),
       "every ordinary form on the site posts to its own origin — dropping 'self' breaks checkout");

    /* THE PRECEDENCE TRAP. CSP_META_EXTRA wins the Object.assign, so a
       formAction key there silently narrows the meta policy back while the
       header stays correct — two policies, one of them wrong, no error. */
    ok('formAction is in exactly one of the two objects',
       Array.isArray(DIR.formAction) && !Object.prototype.hasOwnProperty.call(EXTRA, 'formAction'),
       'CSP_META_EXTRA overrides CSP_DIRECTIVES — a copy there re-blocks the pixel for meta-policy sessions');

    ok('the MERGED policy (what buildCspMeta emits) still allows the pixel',
       (merged.formAction || []).includes('https://www.facebook.com') &&
       (merged.frameSrc   || []).includes('https://www.facebook.com'),
       'header and meta tag disagree — the meta policy would block what the header permits');
  }

  /* Behavioural, not textual: load the real module and feed it requests. */
  const ap = require(path.join(ROOT, 'src/services/adPrivacy'));
  ok('adPrivacy: no signal -> not opted out',
     ap.status({ headers: {} }).optedOut === false);
  ok('adPrivacy: Sec-GPC: 1 -> opted out',
     ap.status({ headers: { 'sec-gpc': '1' } }).optedOut === true,
     'Global Privacy Control must be honored automatically');
  ok('adPrivacy: opt-out cookie among others -> opted out',
     ap.status({ headers: { cookie: 'sid=abc; bvo_ad_optout=1; x=y' } }).optedOut === true);
  ok('adPrivacy: a lookalike cookie does not count',
     ap.status({ headers: { cookie: 'bvo_ad_optout=10; not_bvo_ad_optout=1' } }).optedOut === false);

  const ga = require(path.join(ROOT, 'src/services/gaEvents'));
  const req = { session: {} };
  ga.viewItem(req, { id: 1, name: 'X', price: 10 });
  ga.addToCart(req, { product_id: 1, name: 'X', price: 10, qty: 1 });
  ga.fromCart(req, 'begin_checkout', { items: [{ product_id: 1, name: 'X', price: 10, qty: 1 }], subtotal: 10 });
  ga.fromCart(req, 'purchase', { items: [{ product_id: 1, name: 'X', price: 10, qty: 1 }], subtotal: 10 },
              { transaction_id: 'T1', value: 12 });
  const js = ga.flush(req);
  ok('the flush emits all four Meta standard events',
     ['ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase'].every(n => js.includes('_bvoFb("' + n + '"')));
  ok('Meta calls are guarded on typeof fbq',
     /typeof fbq==="function"/.test(js),
     'opted-out pages have no fbq; an unguarded call would throw in the page');
  ok('Purchase carries the value actually charged and an eventID for dedupe',
     /_bvoFb\("Purchase",\{[^}]*"value":12/.test(js) && js.includes('"eventID":"purchase-T1"'));

  const footer = read('views/partials/footer.ejs');
  ok('the footer links to /privacy-choices on every page',
     /href="\/privacy-choices"/.test(footer));
  ok('/privacy-choices is routed for GET and POST',
     /app\.get\('\/privacy-choices'/.test(server) && /app\.post\('\/privacy-choices'/.test(server));
  ok('the privacy-choices form carries a CSRF token',
     /name="_csrf"/.test(read('views/pages/privacy-choices.ejs')));
}

/* ═══ 6. CLARITY IS FIRST, MEASURED IN THE RENDERED HTML ════════════
   Added 2026-11-30 with the reordering. See the long comment above the
   Clarity block in views/layouts/main.ejs and
   docs/briefs/BVO_ANALYTICS_OPPORTUNITIES.md item 5.

   WHY THIS SECTION RENDERS INSTEAD OF READING. Every other section here
   reads the template as text, which is right for the properties they
   assert — a guard either wraps a block or it does not. Tag ORDER is
   different: what matters is the order the BROWSER sees, and source order
   only equals output order while all three tags stay in this one file at
   top level. Move Clarity into a partial, or wrap it in a conditional that
   emits it later, and a source-offset check would keep passing while the
   browser got the old ordering back. So this section runs EJS over the real
   head and measures byte offsets in the HTML that comes out.

   It renders the HEAD ONLY — sliced at </head> — on purpose. The three
   includes in this layout are all in the body and all need locals of their
   own; pulling them in would make this gate fail for reasons that have
   nothing to do with tag order. No database is touched, so this runs
   without DB_PASS like the rest of the file. */
console.log('\n--- Clarity loads first, measured in the rendered HTML ---');
{
  let out = null, stubbed = [];
  try {
    const ejs = require(path.join(ROOT, 'node_modules/ejs'));
    const file = path.join(ROOT, 'views/layouts/main.ejs');
    const end  = layout.indexOf('</head>');
    if (end === -1) throw new Error('no </head> in the layout — did it move?');
    const head = layout.slice(0, end + 7);

    const locals = {
      settings:   { design: {}, seo: {}, buttons: {} },
      fontStacks: require(path.join(ROOT, 'src/utils/fontStacks')),
      breakpoints:require(path.join(ROOT, 'src/utils/breakpoints')),
      cspNonce: 'NONCE', csrfToken: 'CSRF', cspMeta: "default-src 'self'",
      clarityId: 'CLARITYID', ga4Id: 'G-TEST', gtmId: '',
      metaPixelId: '111', adOptOut: false, gaFlush: () => '',
      pageTitle: 'T', metaDesc: 'D', noindex: false,
      canonicalUrl: 'https://www.bathroomvanitiesoutlet.com/',
      siteUrl: 'https://www.bathroomvanitiesoutlet.com',
      ownedImageHosts: [], body: '',
    };
    /* Locals this layout reads that the list above does not name get stubbed
       empty rather than failing the gate — the point here is tag ORDER, not
       local coverage, and a new unrelated local should not turn this red.
       They are printed so the drift stays visible, and the loop is bounded
       so a genuine template error still fails instead of spinning. */
    for (let i = 0; i < 30 && out === null; i++) {
      try { out = ejs.render(head, locals, { filename: file }); }
      catch (e) {
        const m = /(\w+) is not defined/.exec(e.message);
        if (!m) throw e;
        stubbed.push(m[1]);
        locals[m[1]] = '';
      }
    }
    if (stubbed.length) console.log(`        (stubbed empty: ${stubbed.join(', ')})`);
  } catch (e) {
    ok('the layout head renders at all', false, e.message);
  }

  if (out) {
    const at = (s) => out.indexOf(s);
    const cspAt     = at('Content-Security-Policy');
    const clarityAt = at('clarity.ms/tag/');
    const preAt     = at('preconnect" href="https://www.clarity.ms');
    const gtagAt    = at('googletagmanager.com/gtag/js');
    const fbAt      = at('connect.facebook.net');
    const cssAt     = at('site-bundle.css');

    ok('the Clarity tag survives into the rendered head', clarityAt > -1,
       'with clarityId set it must emit; if this fails the guard or the ' +
       'template changed shape and every offset below is meaningless');

    ok('Clarity renders BEFORE the GA4 bootstrap',
       clarityAt > -1 && gtagAt > -1 && clarityAt < gtagAt,
       'this is the change made on 2026-11-30 and the whole hypothesis under ' +
       'test — behind GA4, clarity.ms queues behind another TLS handshake and ' +
       '_clsk may not be written before a 3-4s page is abandoned');

    ok('Clarity renders BEFORE the Meta pixel',
       clarityAt > -1 && fbAt > -1 && clarityAt < fbAt,
       'same reasoning: connect.facebook.net is a third-party handshake that ' +
       'used to be ahead of clarity.ms in the queue');

    ok('Clarity renders BEFORE the render-blocking stylesheet',
       clarityAt > -1 && cssAt > -1 && clarityAt < cssAt,
       'site-bundle.css is a blocking request; letting it start first puts ' +
       'the tag behind the one resource guaranteed to compete for bandwidth');

    /* The one constraint that makes "as early as possible" wrong. */
    ok('Clarity renders AFTER the CSP meta tag',
       cspAt > -1 && clarityAt > cspAt,
       'a meta CSP only governs what FOLLOWS it. Hoisting the tag above that ' +
       'line would put the first third-party script on the page outside the ' +
       'meta policy entirely — a security regression dressed as a speed win');

    ok('the preconnect is present and precedes the tag',
       preAt > -1 && preAt < clarityAt,
       'a preconnect after the injection has nothing left to warm');

    /* Guards the specific mistake that was caught and fixed while writing
       this: a crossorigin preconnect warms the anonymous connection pool,
       which a plain <script src> never reuses. It would read as an
       optimisation and cost an extra handshake. */
    const preTag = preAt > -1 ? out.slice(out.lastIndexOf('<link', preAt),
                                          out.indexOf('>', preAt) + 1) : '';
    ok('the preconnect carries NO crossorigin attribute',
       preAt > -1 && !/crossorigin/.test(preTag),
       'the tag is fetched without CORS mode; a crossorigin preconnect warms ' +
       'a pool the script cannot use and adds a handshake instead of saving one');

    /* Belt and braces on the revert path: the marker left behind at the old
       location is what tells the next session where this came from. */
    ok('the old location still carries the "WAS HERE" marker',
       /MICROSOFT CLARITY WAS HERE/.test(layout),
       'without it a later reader finds the tag in an unusual place with no ' +
       'trail back to why, and the first instinct will be to move it back');
  }
}

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
