#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_google_ads_tag.js
   ADDED 2026-12-29. Google Ads conversion tracking, AW-447517768,
   account 463-040-4539.

   ⚠️ THIS GATE EXECUTES gaEvents.flush() RATHER THAN GREPPING IT.
   Everything here is a behaviour, not a string: whether an opted-out
   visitor gets an ad send, whether the value is a third, whether an
   unlabelled event stays silent. A text check would pass on code that
   reads correctly and does the wrong thing, which is the exact failure
   mode this whole area has. Only §1 and §4 are textual, because a CSP
   entry and an EJS guard have no runtime to call from here.

   WHAT IT PROTECTS, in order of how expensive the failure is:

     THE PRIVACY PROMISE. The policy says an opted-out visitor gets
     neither the Meta pixel nor the Google Ads tag. Two things have to
     hold for that: main.ejs must not render the AW config for them, and
     flush() must not emit an AW send. Either one alone is a single
     point of failure on legally operative text, so both are checked.

     THE OPPOSITE MISTAKE. GA4 must KEEP firing for an opted-out
     visitor. Analytics is not advertising; gating it too would quietly
     destroy the measurement the business runs on, and would look like
     a privacy improvement while doing it.

     THE VALUE BASIS. Conversion value is a THIRD of the order (owner,
     2026-12-29). If that silently became the full order value, every
     ROAS figure would triple and any future target would be set
     against a number that no longer means what it meant.

     THE CSP HOST. www.googleadservices.com is not covered by
     www.google.com or *.g.doubleclick.net. Omit it and conversions die
     silently — the identical failure the Meta pixel had on 2026-10-30.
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
console.log('gate_google_ads_tag');
console.log('\u2500'.repeat(64));

const main   = read('views/layouts/main.ejs');
const server = read('src/server.js');
const sess   = read('src/controllers/sessionsController.js');

/* ── 1. The tag is rendered only for a visitor who has not opted out ── */
console.log('\n1. main.ejs renders the AW config behind the opt-out');

const awBlock = (main.match(/<% if \(typeof googleAdsId[\s\S]*?<% \} %>/) || [''])[0];
check(/googleAdsId/.test(awBlock) && /gtag\('config','<%= googleAdsId %>'\)/.test(awBlock),
  'an AW config block exists and uses the googleAdsId local',
  'no AW config block found in main.ejs');
check(/!\(typeof adOptOut !== 'undefined' && adOptOut\)/.test(awBlock),
  'the AW block is guarded on !adOptOut',
  'the AW config is NOT behind the opt-out guard — it would fire for visitors who opted out, which the privacy policy says it will not');

/* The GA4 block must stay OUTSIDE that guard. Gating analytics would be
   a different bug wearing the same clothes. */
const ga4Block = (main.match(/<% if \(_gaId && ![\s\S]*?<% \} %>/) || [''])[0];
check(ga4Block && !/adOptOut/.test(ga4Block),
  'the GA4 block is still ungated — analytics runs for everyone',
  'the GA4 config picked up an adOptOut guard; analytics is measurement, not advertising, and gating it would silently gut the data');
check(!/gtag\('config','<%= ga4Id[\s\S]{0,80}googleAdsId/.test(main),
  'the AW destination is its own config call, not appended to the GA4 line',
  'the AW id was appended to the ungated GA4 config — that is the exact shortcut that breaks the opt-out');

/* ── 2. Server exposes the ids from env, never hardcoded ── */
console.log('\n2. Ids come from the environment');
for (const [v, env] of [['googleAdsId', 'GOOGLE_ADS_ID'],
                        ['googleAdsLabelOrder', 'GOOGLE_ADS_LABEL_ORDER'],
                        ['googleAdsLabelBooking', 'GOOGLE_ADS_LABEL_BOOKING']]) {
  check(new RegExp(`res\\.locals\\.${v}\\s*=\\s*process\\.env\\.${env}`).test(server),
    `${v} comes from ${env}`,
    `${v} is not read from ${env} — an id hardcoded in source cannot differ between environments`);
}

/* ── 3. CSP ── */
console.log('\n3. CSP allows the conversion ping');
check(/'https:\/\/www\.googleadservices\.com'/.test(server),
  'www.googleadservices.com is in connect-src',
  'www.googleadservices.com is missing from connect-src — conversions would fail silently, exactly like the Meta pixel did');

/* ── 4. The booking conversion is recorded after the row exists ── */
console.log('\n4. design_session_booked fires only on a real booking');
const submitFn = (sess.match(/exports\.submit = async[\s\S]*?\n\};/) || [''])[0];
const iInsert = submitFn.indexOf('INSERT INTO appointments');
const iEvent  = submitFn.indexOf("'design_session_booked'");
check(iInsert >= 0 && iEvent > iInsert,
  'recorded after the appointment INSERT',
  'design_session_booked is recorded before the booking row is written — a failed booking would be counted, and paid for');
check(/siteEvents\.record\(req, 'design_session_booked'/.test(sess)
   && /gaEvents\.queue\(req, 'design_session_booked'/.test(sess),
  'both the server-side record and the queued ad event are present',
  'one of the two recorders is missing — site_events is the honest count, gaEvents is what reaches Google');

/* ── 5. EXECUTED: what flush() actually emits ── */
console.log('\n5. Executed behaviour of gaEvents.flush()');

const OLD = { ...process.env };
process.env.GOOGLE_ADS_ID           = 'AW-447517768';
process.env.GOOGLE_ADS_LABEL_ORDER  = 'TESTORDERLABEL';
process.env.GOOGLE_ADS_LABEL_BOOKING= 'TESTBOOKINGLABEL';
delete require.cache[require.resolve(path.join(ROOT, 'src/services/gaEvents.js'))];
const ga = require(path.join(ROOT, 'src/services/gaEvents.js'));
const mk = (q, headers) => ({ session: { gaQueue: q }, headers: headers || {} });
const awPayload = out => {
  const m = out.match(/_bvoAw\((\{.*?\})\);/);
  return m ? JSON.parse(m[1]) : null;
};

/* 5a. A $900 order must report $300. */
const buy = awPayload(ga.flush(mk([{ n: 'purchase',
  p: { value: 900, currency: 'USD', transaction_id: '00130', items: [] } }])));
check(buy && buy.value === 300,
  `a $900 order reports $${buy && buy.value} — the agreed third`,
  `a $900 order reported ${buy && buy.value}; the value basis is a THIRD of the order (owner, 2026-12-29) and every ROAS figure depends on it`);
check(buy && buy.transaction_id === '00130',
  'the order number rides along as the dedup key',
  'no transaction_id — a refreshed success page would count the sale twice');
check(buy && buy.send_to === 'AW-447517768/TESTORDERLABEL',
  'send_to carries the account and the order label',
  'send_to is wrong or missing');

/* 5b. The appointment carries NO value here — its $107 is account-side. */
const bk = awPayload(ga.flush(mk([{ n: 'design_session_booked',
  p: { currency: 'USD', transaction_id: 'BK-1' } }])));
check(bk && bk.value === undefined,
  'the booking sends no value — its $107 lives on the conversion action',
  'the booking carries a value in code; that number belongs in one place, and it is Google Ads');

/* 5c. ⚠️ THE PRIVACY PROMISE, EXECUTED. */
const gpc = ga.flush(mk([{ n: 'purchase',
  p: { value: 900, transaction_id: '00131', items: [] } }], { 'sec-gpc': '1' }));
check(!/_bvoAw\(\{/.test(gpc),
  'a GPC visitor gets NO Google Ads send',
  'an opted-out visitor still receives an ad conversion send — this is the privacy policy being false');
check(/_bvoGa\(/.test(gpc),
  'a GPC visitor still gets GA4 — analytics is not advertising',
  'GA4 stopped firing for an opted-out visitor; that is over-blocking and destroys the measurement');

/* 5d. An event with no configured label stays silent rather than guessing. */
check(!/_bvoAw\(\{/.test(ga.flush(mk([{ n: 'add_to_cart',
  p: { value: 500, items: [] } }]))),
  'an event with no AW label sends nothing',
  'an unlabelled event produced an AW send — it would land on the wrong conversion action or none');

Object.keys(process.env).forEach(k => { if (!(k in OLD)) delete process.env[k]; });
Object.assign(process.env, OLD);

console.log('\n' + '\u2500'.repeat(64));
if (fails) {
  console.log(`FAIL \u2014 ${fails} check(s) failed`);
  process.exit(1);
}
console.log('PASS \u2014 ad tag gated, value basis held, CSP host present');
