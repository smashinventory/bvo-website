#!/usr/bin/env node
/* ══════════════════════════════════════════════════════════════════════
 * gate_form_csrf — every POST form carries a CSRF token
 *
 * WHY THIS EXISTS
 * ---------------
 * On 2026-12-16 the coupon admin shipped (5a2ab1b) with no `_csrf` hidden
 * input in views/pages/admin/coupon-edit.ejs. Every single write to the
 * coupon system — create, edit — was rejected by src/middleware/csrf.js.
 * NOT ONE COUPON COULD BE CREATED. The feature was inert from the day it
 * went live and nobody knew, because:
 *
 *   1. The rejection renders the generic storefront error page, "Your
 *      session may have expired. Please go back and try again." That reads
 *      as a transient session problem. The first instinct is to reload and
 *      retry, which fails identically, which reads as a flaky session.
 *   2. The GET renders perfectly. The form looks right, the fields fill in,
 *      the button is enabled. Nothing is visibly wrong until submit.
 *   3. gate_coupons.js had 119 checks and tested the resolver, the pricing,
 *      the admin write path's validation, the cart UI — everything except
 *      whether the form could reach the server at all.
 *
 * That last point is the lesson. A gate that tests the logic behind a form
 * proves nothing if the form's submission is dead on arrival. This gate
 * checks the wire, not the logic.
 *
 * ⚠️ RULE 14 — this gate EXECUTES the real scan. It does not grep for the
 * one file that was broken. It walks every .ejs view, finds every POST
 * form, and asserts the invariant on all of them, so the NEXT form someone
 * writes is covered without anyone remembering to extend a list.
 *
 * ⚠️ THE EXEMPTION IS NOT A FREE PASS. /unsubscribe is deliberately CSRF-
 * exempt (src/middleware/csrf.js:81) — a one-click unsubscribe from an
 * email cannot carry a session token, and the worst a forged request can do
 * is unsubscribe somebody who did not ask to be. But this gate does not
 * simply skip that file: it asserts the skip is STILL PRESENT in csrf.js.
 * If someone removes the middleware exemption, unsubscribe.ejs becomes a
 * dead form exactly like coupon-edit.ejs was, and this gate goes red
 * rather than silently continuing to excuse it.
 * ════════════════════════════════════════════════════════════════════════ */

'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT      = path.join(__dirname, '..');
const VIEWS     = path.join(ROOT, 'views');
const CSRF_MW   = path.join(ROOT, 'src', 'middleware', 'csrf.js');
const SERVER    = path.join(ROOT, 'src', 'server.js');

let passed = 0;
const failures = [];

function check(label, cond, detail) {
  if (cond) { passed++; return true; }
  failures.push(detail ? `${label}\n      ${detail}` : label);
  return false;
}

/* ── the exemptions, each with the middleware fact that justifies it ────
 * Keyed by view path relative to the repo root. `requiresSkipFor` is the
 * express path that csrf.js must still be skipping for the exemption to
 * be honest. */
const EXEMPT = {
  'views/pages/unsubscribe.ejs': {
    requiresSkipFor: '/unsubscribe',
    why: 'One-click unsubscribe from an email. Authenticated by an '
       + 'unguessable token in the URL, not by session. Documented at '
       + 'src/middleware/csrf.js:67-81.',
  },
};

/* ── prefix exemptions in the middleware ────────────────────────────────
 * A startsWith() exemption covers everything beneath it, so each one is
 * declared here with its justification and the count is pinned below. The
 * first draft of this gate banned startsWith() outright and went red
 * against working, deliberate code — a gate that forbids something the
 * system legitimately does is a gate that gets switched off. */
const PREFIX_EXEMPT = {
  '/api/': 'API routes authenticate with a bearer token, not a session '
         + 'cookie, so there is no cookie for an attacker to ride and '
         + 'nothing for CSRF to protect. src/middleware/csrf.js:59.',
};

/* ── walk every .ejs under views/ ──────────────────────────────────────── */
function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ejs')) out.push(full);
  }
  return out;
}

/* ── pull out every <form ...> ... </form>, tag and body ────────────────
 * Deliberately simple and deliberately greedy about what counts as a form:
 * a false positive here costs someone 30 seconds, a false negative costs a
 * silently dead feature. */
/* ⚠️ STRIP WHAT ONLY LOOKS LIKE MARKUP FIRST.
 * The word `<form` appears inside EJS comments, HTML comments and nonce'd
 * <script> blocks across this codebase — views/pages/admin/category-edit.ejs
 * explains in prose why it can't nest a <form>, and action-dispatch.ejs
 * lists `<form data-act=...>` as a documentation example. The first draft of
 * this gate counted all three as real unclosed forms and reported three
 * defects that did not exist. The same mistake was made earlier in
 * git_push_coupons.sh, where a `<div>` inside a JS comment broke a
 * div-balance count. Blanking rather than deleting keeps every byte offset
 * intact so reported line numbers stay true. */
function blank(src, re) {
  return src.replace(re, (m) => m.replace(/[^\n]/g, ' '));
}

function stripNonMarkup(src) {
  let s = src;

  /* ⚠️ EJS TAGS FIRST, AND ALL OF THEM — not just <%# %>.
     product-edit.ejs:770 and collection.ejs:213 both write the word `<form`
     inside a /* ... *​/ comment within an ordinary <% %> code block — one of
     them explaining that nested forms are invalid HTML, which is exactly the
     thing this gate checks. Stripping only EJS comment tags left those as
     phantom opens, which threw the depth count off and produced two bogus
     "unclosed form" failures plus several bogus "nested form" warnings.
     Nothing inside any EJS tag is markup, so blank them all.
     Blanking (not deleting) preserves byte offsets, so reported line numbers
     stay true — and the literal `name="_csrf"` lives OUTSIDE the EJS tag in
     `name="_csrf" value="<%= csrfToken %>"`, so it survives this. */
  s = blank(s, /<%[\s\S]*?%>/g);                  // every EJS tag
  s = blank(s, /<script\b[\s\S]*?<\/script>/gi);  // inline JS
  s = blank(s, /<!--[\s\S]*?-->/g);               // HTML comments
  return s;
}

/* ⚠️ NESTING IS WHY THIS IS NOT A ONE-LINER.
 * An earlier draft took each form's body as "everything up to the next
 * </form>". views/pages/admin/model-edit.ejs opens a form at line 93 and
 * nests a delete form at 351 that closes at 355, so the OUTER form's body
 * was truncated at the inner form's close — and it inherited the inner
 * form's token. Deleting the outer form's own _csrf left the gate GREEN
 * while the main editor was dead. The mutation test caught it only because
 * the hash check proved the mutator had really fired; "the gate stayed
 * green" would otherwise have read as "the mutation was equivalent".
 * Each form's body is now bounded by its MATCHING close, by depth. */
function formsIn(rawSrc) {
  const src = stripNonMarkup(rawSrc);
  const out = [];

  /* One ordered pass over every form tag, open and close. */
  const tags = [];
  const tagRe = /<form\b([^>]*)>|<\/form\s*>/gi;
  let m;
  while ((m = tagRe.exec(src)) !== null) {
    tags.push({ open: m[0][1] !== '/', attrs: m[1] || '', index: m.index, end: m.index + m[0].length });
  }

  const stack = [];
  for (const tag of tags) {
    if (tag.open) {
      stack.push(tag);
    } else if (stack.length) {
      const openTag = stack.pop();
      out.push({
        attrs: openTag.attrs,
        start: openTag.end,
        end: tag.index,
        body: src.slice(openTag.end, tag.index),
        line: src.slice(0, openTag.index).split('\n').length,
        unclosed: false,
        depth: stack.length,          // >0 means this form is nested inside another
      });
    }
    /* A stray </form> with nothing open is malformed markup; the unclosed
       check below reports the mirror case. */
  }

  /* Anything still on the stack never closed. */
  for (const openTag of stack) {
    out.push({
      attrs: openTag.attrs,
      start: openTag.end,
      end: src.length,
      body: src.slice(openTag.end),
      line: src.slice(0, openTag.index).split('\n').length,
      unclosed: true,
      depth: 0,
    });
  }

  /* ⚠️ A PARENT MUST NOT BORROW ITS CHILD'S TOKEN.
     model-edit.ejs nests a delete form inside the main editor form. Once the
     depth fix above gave the outer form its true body, that body still
     CONTAINED the inner form — including the inner form's _csrf input. So
     deleting the outer form's own token left the gate green: the mutation
     test reported M2 as "not caught" twice, first for the truncation bug and
     then for this one. `own` is the form's body with every descendant form's
     span blanked, and it is what the token check reads. */
  for (const f of out) {
    let own = f.body;
    for (const child of out) {
      if (child === f) continue;
      if (child.start >= f.start && child.end <= f.end) {
        const from = child.start - f.start;
        const to   = child.end   - f.start;
        own = own.slice(0, from) + own.slice(from, to).replace(/[^\n]/g, ' ') + own.slice(to);
      }
    }
    f.own = own;
  }

  return out;
}

const isPost = (attrs) => /\bmethod\s*=\s*["']?\s*post\b/i.test(attrs);

/* A form may carry the token in a hidden input OR inherit it from an
 * enclosing include; only the former is checkable, and only the former is
 * reliable, so only the former counts. */
const hasToken = (body) => /name\s*=\s*["']_csrf["']/i.test(body);

console.log('gate_form_csrf — every POST form carries a CSRF token\n');

/* ── 1. the middleware is actually enforcing ───────────────────────────── */
console.log('── 1. the middleware still enforces ──');

const mwSrc = fs.readFileSync(CSRF_MW, 'utf8');
const srvSrc = fs.readFileSync(SERVER, 'utf8');

check('csrf middleware file exists and is non-trivial',
  mwSrc.length > 500,
  `src/middleware/csrf.js is only ${mwSrc.length} chars — did it get gutted?`);

check('server.js publishes res.locals.csrfToken to every view',
  /res\.locals\.csrfToken\s*=/.test(srvSrc),
  'Nothing sets res.locals.csrfToken, so <%= csrfToken %> renders empty in '
  + 'EVERY form and all of them break at once. This is the single point of '
  + 'failure the per-form checks below cannot see.');

/* ⚠️ A token that renders as the empty string passes a naive "is the input
   there" check while failing every request. Assert the publisher derives it
   per-session rather than handing out a constant.
   ⚠️ Matched on the SHAPE of the assignment, not on a function name. The
   publisher calls it through a local alias (`_makeCsrf`), and an earlier
   draft of this check hunted for the literal name `makeToken` and went red
   against perfectly correct code. */
const pub = srvSrc.match(/res\.locals\.csrfToken\s*=\s*([^;\n]+)/);
check('res.locals.csrfToken is assigned a function call, not a literal',
  !!pub && /^[A-Za-z_$][\w$.]*\s*\(/.test(pub[1].trim()),
  `res.locals.csrfToken is assigned \`${pub ? pub[1].trim() : '(nothing)'}\`. `
  + 'A string literal there would make every form in the app pass this gate '
  + 'and fail in production.');

check('the token is derived from the session, not a process-wide constant',
  !!pub && /req\s*\.\s*session/i.test(pub[1]),
  `The token expression \`${pub ? pub[1].trim() : '(nothing)'}\` does not `
  + 'mention req.session. A token that is the same for every visitor is not '
  + 'a CSRF token — anyone could read their own and replay it against '
  + 'somebody else.');

/* ── 2. every exemption is still backed by a real middleware skip ──────── */
console.log('\n── 2. exemptions are backed by the middleware ──');

for (const [view, rule] of Object.entries(EXEMPT)) {
  const pat = new RegExp(
    `req\\.path\\s*===\\s*['"]${rule.requiresSkipFor.replace(/\//g, '\\/')}['"]\\s*\\)\\s*return\\s+next\\(\\)`
  );
  check(`${view} — csrf.js still skips ${rule.requiresSkipFor}`,
    pat.test(mwSrc),
    `This view is exempted from the token requirement because csrf.js was `
    + `skipping ${rule.requiresSkipFor}. That skip is GONE. The form is now `
    + `dead on submit. Either restore the skip or add _csrf to the form — `
    + `do not widen this exemption.`);

  check(`${view} — the exempted view exists`,
    fs.existsSync(path.join(ROOT, view)),
    `Exemption points at a view that no longer exists. A stale exemption is `
    + `a hole waiting for a file of that name to come back.`);
}

/* ⚠️ VACUITY GUARD. If someone adds a blanket skip to csrf.js, every form
   in the app becomes exempt and all the checks below pass for the wrong
   reason. Count the skips and pin the number to the exemptions declared
   here. */
const skipCount = (mwSrc.match(/return\s+next\(\)\s*;?\s*$/gm) || []).length;
const pathSkips = (mwSrc.match(/req\.path\s*===\s*['"][^'"]+['"]\s*\)\s*return\s+next\(\)/g) || []);
check('csrf.js exempts exactly the paths declared here, and no more',
  pathSkips.length === Object.keys(EXEMPT).length,
  `csrf.js has ${pathSkips.length} path exemptions but this gate declares `
  + `${Object.keys(EXEMPT).length}. Found: ${pathSkips.join(' | ') || '(none)'}. `
  + `A new exemption must be added to EXEMPT above WITH its reason, so the `
  + `next person can see why a form is allowed to go unprotected.`);

/* Prefix exemptions are allowed but must each be declared above. */
const prefixSkips = (mwSrc.match(/req\.path\s*\.\s*startsWith\s*\(\s*['"]([^'"]+)['"]/g) || [])
  .map((s) => (s.match(/['"]([^'"]+)['"]/) || [])[1]);

check('every startsWith() exemption in csrf.js is declared in this gate',
  prefixSkips.every((p) => Object.prototype.hasOwnProperty.call(PREFIX_EXEMPT, p)),
  `Undeclared prefix exemption(s): `
  + `${prefixSkips.filter((p) => !PREFIX_EXEMPT[p]).join(', ')}. `
  + `A startsWith() skip silently unprotects EVERY route beneath it, so each `
  + `one belongs in PREFIX_EXEMPT above with the reason it is safe.`);

check('every prefix exemption declared here is still in csrf.js',
  Object.keys(PREFIX_EXEMPT).every((p) => prefixSkips.includes(p)),
  `Declared but absent: `
  + `${Object.keys(PREFIX_EXEMPT).filter((p) => !prefixSkips.includes(p)).join(', ')}. `
  + `A stale declaration excuses something that is no longer there.`);

/* ── 3. the scan itself ────────────────────────────────────────────────── */
console.log('\n── 3. every POST form in every view ──');

const files = walk(VIEWS, []);
check('the view tree was actually walked',
  files.length > 20,
  `Only ${files.length} .ejs files found under views/. If the scan finds `
  + `nothing it passes vacuously — that is the failure mode this check exists `
  + `to catch.`);

let postForms = 0;
let exempted  = 0;
const dead    = [];
const unclosed = [];
const nested   = [];

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const src = fs.readFileSync(file, 'utf8');

  for (const form of formsIn(src)) {
    if (form.unclosed) unclosed.push(`${rel}:${form.line}`);
    if (form.depth > 0) nested.push(`${rel}:${form.line}`);
    if (!isPost(form.attrs)) continue;
    postForms++;

    if (EXEMPT[rel]) { exempted++; continue; }

    if (!hasToken(form.own)) {
      dead.push(`${rel}:${form.line}  →  ${form.attrs.trim().slice(0, 90)}`);
    }
  }
}

check('the scan found POST forms to check',
  postForms > 10,
  `Only ${postForms} POST forms found. The regex probably stopped matching — `
  + `a scan that finds nothing reports success.`);

check('every POST form carries a _csrf hidden input',
  dead.length === 0,
  dead.length
    ? `${dead.length} POST form(s) will be REJECTED on submit, showing the `
      + `customer "Your session may have expired":\n      `
      + dead.join('\n      ')
    : '');

/* ⚠️ WARNING, NOT A FAILURE — deliberately.
 * A form nested inside another form is invalid HTML and browsers DROP the
 * inner one, so its buttons silently act on the outer form instead. That is
 * the same silent-death class this gate exists for, and it arguably belongs
 * in the failure list. It is a warning because the instances below predate
 * this gate, sit in files unrelated to the change that prompted it, and
 * fixing them means re-testing those editors' save and delete paths. Turning
 * this into a hard failure is the right end state once they are cleared —
 * do not instead delete the check. */
if (nested.length) {
  console.log(`\n  \x1b[33m⚠ ${nested.length} nested <form> tag(s) — invalid HTML; `
            + `browsers drop the inner form, so its buttons submit the OUTER `
            + `one:\x1b[0m`);
  nested.forEach((n) => console.log(`      ${n}`));
  console.log('');
}

check('no unclosed <form> tags',
  unclosed.length === 0,
  `An unclosed form makes the body scan read to end-of-file, which can make `
  + `a tokenless form look protected by a token belonging to a later form:\n      `
  + unclosed.join('\n      '));

/* ── 4. the specific regression that caused this gate ──────────────────── */
console.log('\n── 4. the coupon admin, specifically ──');

const couponView = path.join(VIEWS, 'pages', 'admin', 'coupon-edit.ejs');
const couponSrc  = fs.existsSync(couponView) ? fs.readFileSync(couponView, 'utf8') : '';

check('coupon-edit.ejs exists',
  couponSrc.length > 0,
  'The view this gate was written for is gone. If the coupon admin was '
  + 'deliberately removed, delete this section — do not leave it passing '
  + 'vacuously against an empty string.');

const couponForms = formsIn(couponSrc).filter((f) => isPost(f.attrs));
check('coupon-edit.ejs has its POST form',
  couponForms.length >= 1,
  'No POST form found in the coupon editor. It cannot save.');

check('coupon-edit.ejs carries the token',
  couponForms.every((f) => hasToken(f.own)),
  'THE ORIGINAL DEFECT IS BACK. No coupon can be created or edited.');

/* ── report ────────────────────────────────────────────────────────────── */
console.log('');
console.log(`Scanned ${files.length} views, ${postForms} POST forms `
          + `(${exempted} exempted, ${postForms - exempted} required a token).`);
console.log('');

if (failures.length) {
  console.log(`\x1b[31m${passed} checks passed, ${failures.length} FAILED.\x1b[0m\n`);
  failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  console.log('');
  process.exit(1);
}

console.log(`${passed} checks passed, 0 failed.`);
console.log('\x1b[32mGREEN.\x1b[0m Every POST form can actually reach the server.');
