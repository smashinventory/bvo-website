#!/usr/bin/env node
'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   gate_wwex_endpoints.js — the three WWEX endpoints resolve correctly in
   BOTH environments.

   Run:  node gates/gate_wwex_endpoints.js
   Exit: 0 = pass, 1 = fail

   WHY THIS EXISTS. The production API base was wrong from the day the
   integration was written — 'https://speedship.wwex.com/svc', derived by
   dropping the 'staging-' prefix from the staging host. Production is
   actually https://www.speedship.com/svc, a different domain. WWEX
   confirmed it on 2026-11-30.

   It survived three months because WWEX_ENV has never been anything but
   'staging', so that branch was never executed. The first production call
   would have hit an unreachable host and surfaced as an auth or
   credentials failure — the wrong thing to debug, on the day of a cutover,
   under time pressure.

   WORSE: the evidence was already in this repo.
   docs/briefs/WWEX_SUPPORT_REQUEST.md records a working
   POST https://www.speedship.com/svc/setAlertFlow returning 200, and
   SHIPPING_GAP_ANALYSIS.md noted the portal host difference and then
   concluded the API base was "unaffected". Nothing re-read those together.
   A gate would have.

   THE POINT OF THE DESIGN HERE: it loads the module twice, once per
   environment, and reads the endpoints it actually resolved. Reading the
   ternaries as text would mean re-implementing them in the gate — and a
   gate that re-implements the thing it checks agrees with the bug.

   NO NETWORK, NO CREDENTIALS, NO DATABASE. Hosts and audience only; it
   never dials anything and needs no secret to run.
   ───────────────────────────────────────────────────────────────────────── */

const path = require('path');
const ROOT = path.join(__dirname, '..');
const SVC  = path.join(ROOT, 'src/services/wwexService.js');

let fail = 0;
const ok = (name, cond, detail) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!cond) { fail++; if (detail) console.log(`        ${detail}`); }
};

/* Load the service fresh with WWEX_ENV set. The endpoints are resolved at
   require time, so the cache must be dropped between loads or the second
   call returns the first environment's answers. */
function endpointsFor(env) {
  const prev = process.env.WWEX_ENV;
  if (env === undefined) delete process.env.WWEX_ENV;
  else                   process.env.WWEX_ENV = env;
  delete require.cache[require.resolve(SVC)];
  const mod = require(SVC);
  if (prev === undefined) delete process.env.WWEX_ENV;
  else                    process.env.WWEX_ENV = prev;
  return mod.endpoints;
}

console.log('--- the module exposes what it resolved ---');
{
  const e = endpointsFor('staging');
  ok('wwexService exports an endpoints object', !!e && typeof e === 'object');
  ok('it is frozen — nothing can rewrite the live endpoints at runtime',
     Object.isFrozen(e));
  ok('it carries no secret', !JSON.stringify(e || {}).match(/secret|client_?id|token|password/i),
     'this object is for diagnosis and may end up on screen or in a log');
}

console.log('\n--- PRODUCTION ---');
{
  const e = endpointsFor('production');

  /* THE BUG. Asserted as an exact string: a "contains speedship" check
     would pass on the wrong host, which is the whole failure being
     guarded. */
  ok('API base is https://www.speedship.com/svc',
     e.apiBase === 'https://www.speedship.com/svc',
     `got ${e.apiBase}. Production is NOT speedship.wwex.com — it is a ` +
     `different domain, confirmed by WWEX 2026-11-30. Deriving it from the ` +
     `staging host by dropping the 'staging-' prefix is exactly the mistake ` +
     `that sat here unexercised for three months.`);

  ok('API base is NOT the old speedship.wwex.com value',
     !/speedship\.wwex\.com/.test(e.apiBase),
     'the pre-2026-11-30 value; it does not serve the API');

  ok('token host is https://auth.wwex.com', e.authBase === 'https://auth.wwex.com',
     `got ${e.authBase}`);
  ok('audience is wwex-apig', e.audience === 'wwex-apig', `got ${e.audience}`);

  ok('nothing production-side still says "staging"',
     !/staging/i.test(e.apiBase + e.authBase + e.audience),
     'a staging audience against a production token host fails in a way ' +
     'that reads like bad credentials');

  ok('the API base has no trailing slash',
     !e.apiBase.endsWith('/'),
     'flows are appended as `${API_BASE}/${flowName}`; a trailing slash ' +
     'produces a double slash in the path');
  ok('both hosts are https', e.apiBase.startsWith('https://') && e.authBase.startsWith('https://'));
}

console.log('\n--- STAGING ---');
{
  const e = endpointsFor('staging');
  ok('API base is the staging host',
     e.apiBase === 'https://speedship.staging-wwex.com/svc', `got ${e.apiBase}`);
  ok('token host is the staging host',
     e.authBase === 'https://auth.staging-wwex.com', `got ${e.authBase}`);
  ok('audience is staging-wwex-apig', e.audience === 'staging-wwex-apig', `got ${e.audience}`);
  ok('staging does not point at a production host',
     !/www\.speedship\.com/.test(e.apiBase) && !/^https:\/\/auth\.wwex\.com/.test(e.authBase),
     'a staging run that reaches production books real freight');
}

console.log('\n--- THE DEFAULT, which is what an unset variable gets ---');
{
  /* The default must stay staging. An unset or typo'd WWEX_ENV resolving to
     production would dispatch real carriers from a machine nobody thinks is
     live — the asymmetry is deliberate and worth holding. */
  const unset = endpointsFor(undefined);
  ok('an UNSET WWEX_ENV resolves to staging', unset.env === 'staging',
     `got ${unset.env} — the safe default is staging; production must be opted into`);

  const typo = endpointsFor('Production');   // wrong case
  ok('a mis-cased value does NOT silently become production', typo.env === 'staging',
     'the check is === "production"; anything else is staging, deliberately');

  const junk = endpointsFor('prod');
  ok('an abbreviation does NOT become production', junk.env === 'staging');
}

console.log('\n--- the three environments cannot be confused ---');
{
  const p = endpointsFor('production');
  const s = endpointsFor('staging');
  ok('production and staging differ on every one of the three values',
     p.apiBase !== s.apiBase && p.authBase !== s.authBase && p.audience !== s.audience,
     'if any one matched, that value is not actually environment-aware');
}

/* Restore the module cache to whatever the ambient environment implies, so
   a gate runner that loads other gates in the same process is unaffected. */
delete require.cache[require.resolve(SVC)];

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
