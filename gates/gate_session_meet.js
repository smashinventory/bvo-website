#!/usr/bin/env node
/* =============================================================================
   gate_session_meet.js — Google Meet on design sessions (task #466)

   RULE 14: execute the real decision, do not grep for it.

   Nothing here asks whether the words "google_meet" appear somewhere. It runs
   the real provision(), the real describe() and the real createMeetEvent()
   with https intercepted, and asserts on what they actually produce.

   THE PROPERTY THIS MOSTLY EXISTS TO PROTECT. provision() is specified to
   never throw: a Google outage must cost the Meet link, not the booking. That
   makes failure INVISIBLE, which is exactly how the James Martin ZIP64 outage
   hid for 23 days. So the gate proves the fallback works AND that the pieces
   which would silently stop producing a link are still wired:

     conferenceDataVersion=1   without it Google creates the event and returns
                               NO Meet link, happily, with a 200
     hangoutsMeet              wrong solution key, same silent outcome
     requestId                 must be stable per booking ref, or a retry
                               mints a second conference for one appointment

   Each of those fails OPEN — event created, no link, booking degrades to
   phone, nothing in a log that looks like an error.

   No network. No database. No credentials.
   ========================================================================== */

'use strict';

const path  = require('path');
const https = require('https');
const { EventEmitter } = require('events');

const ROOT    = path.join(__dirname, '..');
const MEETING = path.join(ROOT, 'src/config/sessionMeeting.js');
const GCAL    = path.join(ROOT, 'src/services/googleCalendar.js');

let failures = [];
const fail = m => { failures.push(m); console.log(`  ✗ ${m}`); };
const pass = m => console.log(`  ✓ ${m}`);

console.log('\ngate_session_meet — Google Meet provisioning for design sessions\n');

/* 1 ------------------------------------------------------------------ */
let meeting;
try {
  meeting = require(MEETING);
  for (const fn of ['offeredModes', 'validMode', 'provision', 'describe']) {
    if (typeof meeting[fn] !== 'function') fail(`sessionMeeting does not export ${fn}()`);
  }
  if (!failures.length) pass('sessionMeeting loads with no DB and exports its seam');
} catch (e) {
  fail(`sessionMeeting will not load: ${e.message}`);
  console.log('\nGATE RED\n'); process.exit(1);
}

/* 2 — video is actually offered -------------------------------------- */
{
  const modes = meeting.offeredModes();
  if (!modes.includes('google_meet')) {
    fail('google_meet is not offered — VIDEO_ENABLED is false, so the booking form cannot show it');
  } else if (modes[0] !== 'phone') {
    fail(`phone is no longer the first/default mode (got ${modes[0]}) — the form checks modes[0]`);
  } else pass('both modes offered, phone still the default');
}

/* 3 — allow-list discipline ------------------------------------------ */
{
  const bad = [
    ['zoom',            'phone'],
    ['',                'phone'],
    [null,              'phone'],
    ['google_meet ',    'google_meet'],   // trimmed, then allowed
    ['GOOGLE_MEET',     'phone'],         // case-sensitive on purpose
    ['../../etc/passwd','phone'],
  ];
  let ok = true;
  for (const [input, want] of bad) {
    const got = meeting.validMode(input);
    if (got !== want) { fail(`validMode(${JSON.stringify(input)}) = ${got}, expected ${want}`); ok = false; }
  }
  if (ok) pass('validMode rejects anything not on the allow-list');
}

/* 4 — unconfigured must degrade, not throw --------------------------- */
{
  const saved = {};
  for (const k of ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_OAUTH_REFRESH_TOKEN']) {
    saved[k] = process.env[k]; delete process.env[k];
  }
  const appt = { ref:'GATEREF0000000000000', name:'Test', email:'t@e.com',
                 startsAt:new Date('2027-01-05T15:00:00Z'), durationMin:45 };
  const quiet = console.error; console.error = () => {};
  meeting.provision('google_meet', appt).then(r => {
    console.error = quiet;
    if (r.provider !== 'phone')      fail(`unconfigured provision gave provider=${r.provider}, expected phone`);
    else if (r.url !== null)         fail('unconfigured provision returned a url');
    else pass('no credentials -> degrades to phone without throwing');
    for (const k of Object.keys(saved)) if (saved[k] !== undefined) process.env[k] = saved[k];
    stage2();
  }).catch(e => {
    console.error = quiet;
    fail(`provision() THREW instead of degrading: ${e.message} — this would cost the booking`);
    stage2();
  });
}

/* 5/6 — stub the Calendar service and prove both branches ------------- */
function stage2() {
  const gcalPath = require.resolve(GCAL);
  const realGcal = require.cache[gcalPath];

  const withStub = (impl, then) => {
    delete require.cache[require.resolve(MEETING)];
    require.cache[gcalPath] = {
      id: gcalPath, filename: gcalPath, loaded: true, children: [], paths: [],
      exports: { isConfigured: () => true, createMeetEvent: impl,
                 healthCheck: async () => ({ ok:true, reason:'stub' }), accessToken: async () => 'x' },
    };
    const fresh = require(MEETING);
    then(fresh);
  };

  const appt = { ref:'ABC123', name:'Test', email:'t@e.com',
                 startsAt:new Date('2027-01-05T15:00:00Z'), durationMin:45 };

  withStub(async () => { throw new Error('Google is down'); }, fresh => {
    const quiet = console.error; console.error = () => {};
    fresh.provision('google_meet', appt).then(r => {
      console.error = quiet;
      if (r.provider !== 'phone') fail(`Calendar threw but provider=${r.provider}, expected phone`);
      else pass('Calendar failure -> degrades to phone without throwing');

      withStub(async () => ({ url:'https://meet.google.com/abc-defg-hij', eventId:'evt_1' }), fresh2 => {
        fresh2.provision('google_meet', appt).then(r2 => {
          if (r2.provider !== 'google_meet') fail(`success path gave provider=${r2.provider}`);
          else if (r2.url !== 'https://meet.google.com/abc-defg-hij') fail(`url not passed through: ${r2.url}`);
          else if (r2.calendarEventId !== 'evt_1') fail(`eventId not passed through: ${r2.calendarEventId}`);
          else pass('Calendar success -> provider, url and event id all stored');

          if (realGcal) require.cache[gcalPath] = realGcal; else delete require.cache[gcalPath];
          delete require.cache[require.resolve(MEETING)];
          stage3();
        });
      });
    }).catch(e => { console.error = quiet; fail(`provision threw: ${e.message}`); stage3(); });
  });
}

/* 7/8/9 — describe(), the single source of join wording --------------- */
function stage3() {
  const m = require(MEETING);

  {
    const d = m.describe({ meeting_provider:'google_meet', meeting_url:'https://meet.google.com/abc-defg-hij' });
    if (!/meet\.google\.com\/abc-defg-hij/.test(d.joinHtml)) fail('describe() omitted the Meet link from joinHtml');
    else if (!/Google Meet/.test(d.label))                   fail(`describe() label wrong: ${d.label}`);
    else pass('describe() renders the Meet link for a video session');
  }

  {
    /* Every one of the three emails interpolates joinHtml unescaped. A url
       that closed the attribute and opened a tag would be stored XSS in the
       customer's inbox. The url comes from Google today, but describe() is
       the only thing standing between the DB column and the email body. */
    const nasty = 'https://x.test/"><script>alert(1)</script>';
    const d = m.describe({ meeting_provider:'google_meet', meeting_url: nasty });
    if (/<script>/.test(d.joinHtml)) fail('describe() emitted an unescaped <script> from meeting_url — stored XSS in email');
    else if (!/&quot;|&lt;/.test(d.joinHtml)) fail('describe() did not escape the hostile url at all');
    else pass('describe() escapes a hostile meeting_url');
  }

  {
    /* provider says video but the link never got stored: must not render a
       dead "Join the Google Meet" link with nothing behind it. */
    const d = m.describe({ meeting_provider:'google_meet', meeting_url:null, phone:'(770) 555-0100' });
    if (/Join the Google Meet/.test(d.joinHtml)) fail('describe() offered a Meet link with no url behind it');
    else if (!/555-0100/.test(d.joinHtml))       fail('describe() did not fall back to the phone line');
    else pass('describe() falls back to phone when the url is missing');
  }

  stage4();
}

/* 10 — the real Calendar request, with https intercepted -------------- */
function stage4() {
  const saved = {
    GOOGLE_OAUTH_CLIENT_ID:     process.env.GOOGLE_OAUTH_CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    GOOGLE_OAUTH_REFRESH_TOKEN: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
    SESSIONS_CALENDAR_ID:       process.env.SESSIONS_CALENDAR_ID,
  };
  process.env.GOOGLE_OAUTH_CLIENT_ID     = 'gate-client';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'gate-secret';
  process.env.GOOGLE_OAUTH_REFRESH_TOKEN = 'gate-refresh';
  delete process.env.SESSIONS_CALENDAR_ID;

  const seen = [];
  const realRequest = https.request;

  https.request = function (opts, cb) {
    const chunks = [];
    const req = new EventEmitter();
    req.write = c => { chunks.push(c); return true; };
    req.setTimeout = () => req;
    req.destroy = () => req;
    req.end = () => {
      const body = Buffer.concat(chunks.map(c => Buffer.from(c))).toString();
      seen.push({ host: opts.hostname, path: opts.path, body, headers: opts.headers || {} });

      const res = new EventEmitter();
      res.statusCode = 200;
      const payload = /oauth2/.test(opts.hostname)
        ? JSON.stringify({ access_token: 'gate-access', expires_in: 3600 })
        : JSON.stringify({ id: 'evt_gate', hangoutLink: 'https://meet.google.com/gat-eabc-xyz' });
      setImmediate(() => { cb(res); res.emit('data', payload); res.emit('end'); });
      return req;
    };
    return req;
  };

  delete require.cache[require.resolve(GCAL)];
  const gcal = require(GCAL);

  const appt = { ref:'REF9XYZ', name:"O'Brien & Co", email:'t@e.com',
                 startsAt:new Date('2027-01-05T15:00:00Z'), durationMin:45 };

  gcal.createMeetEvent(appt).then(r => {
    https.request = realRequest;

    /* NOT /googleapis/ — the token host is oauth2.googleapis.com and matches
       that too, so the first draft of this gate graded the form-encoded token
       body as the event body and reported "not JSON". Match the path. */
    const ev = seen.find(s => /\/calendar\/v3\//.test(s.path));
    if (!ev) { fail('createMeetEvent never called the Calendar API'); return finish(saved); }

    let b = {};
    try { b = JSON.parse(ev.body); } catch (_e) { fail('event body was not JSON'); return finish(saved); }

    if (!/conferenceDataVersion=1/.test(ev.path)) {
      fail('conferenceDataVersion=1 missing from the request URL — Google returns NO Meet link and still answers 200');
    } else pass('request carries conferenceDataVersion=1');

    const key = b.conferenceData && b.conferenceData.createRequest
             && b.conferenceData.createRequest.conferenceSolutionKey;
    if (!key || key.type !== 'hangoutsMeet') {
      fail(`conferenceSolutionKey.type is ${key && key.type} — must be hangoutsMeet or no link is minted`);
    } else pass('request asks for a hangoutsMeet conference');

    const rid = b.conferenceData && b.conferenceData.createRequest
             && b.conferenceData.createRequest.requestId;
    if (!rid || !String(rid).includes(appt.ref)) {
      fail(`requestId (${rid}) is not derived from the booking ref — a retry would mint a second Meet`);
    } else pass('requestId is derived from the booking ref, so a retry is idempotent');

    if (b.attendees && b.attendees.length) {
      fail('event has attendees — Google will send its own invite alongside our email and .ics');
    } else pass('no attendees, so Google does not duplicate our confirmation email');

    if (r.url !== 'https://meet.google.com/gat-eabc-xyz') fail(`hangoutLink not returned: ${r.url}`);
    else if (r.eventId !== 'evt_gate')                    fail(`event id not returned: ${r.eventId}`);
    else pass('Meet link and event id are read back off the response');

    finish(saved);
  }).catch(e => {
    https.request = realRequest;
    fail(`createMeetEvent failed against the stub: ${e.message}`);
    finish(saved);
  });
}

/* 11 — healthCheck reports, never throws ------------------------------ */
function finish(saved) {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
  delete require.cache[require.resolve(GCAL)];

  for (const k of ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_OAUTH_REFRESH_TOKEN']) {
    delete process.env[k];
  }
  const gcal = require(GCAL);

  Promise.resolve()
    .then(() => gcal.healthCheck())
    .then(h => {
      if (h.ok !== false)              fail('healthCheck claimed ok with no credentials set');
      else if (!/env vars/i.test(h.reason)) fail(`healthCheck reason unhelpful: ${h.reason}`);
      else pass('healthCheck reports unconfigured instead of throwing');
      done();
    })
    .catch(e => { fail(`healthCheck threw: ${e.message}`); done(); });
}

/* 16 — the alarm is actually WIRED, not merely written ----------------
   healthCheck() existing is worth nothing if nobody calls it. The whole
   point is that a dead grant becomes visible, so prove the cron reaches it.
   Source inspection with comments blanked, because requiring the job pulls
   in config/database, which process.exit(1)s without DB_PASS (OPEN_ITEMS
   #407) and would kill this gate with everything above printed green. */
function checkWiring() {
  const fs = require('fs');
  const JOB = path.join(ROOT, 'src/jobs/sessionReminders.js');
  try {
    const blank = m => m.replace(/[^\n]/g, ' ');
    const src = fs.readFileSync(JOB, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/\/\/[^\n]*/g, blank);

    if (!/healthCheck\(\)/.test(src)) {
      fail('sessionReminders never calls healthCheck() — a dead Google grant would stay silent');
    } else if (!/console\.error\(/.test(src.slice(src.indexOf('checkMeetCredentials')))) {
      fail('checkMeetCredentials does not console.error — the alarm is not loud');
    } else if (!/await checkMeetCredentials\(\)/.test(src)) {
      fail('checkMeetCredentials is defined but never invoked by run()');
    } else pass('the reminder cron calls healthCheck() and logs loudly when the grant is dead');
  } catch (e) {
    fail(`could not inspect sessionReminders.js: ${e.message}`);
  }
}

function done() {
  checkWiring();
  if (failures.length) {
    console.log(`\nGATE RED — ${failures.length} failure(s)\n`);
    process.exit(1);
  }
  console.log('\nGATE GREEN — 16 checks passed\n');
  process.exit(0);
}
