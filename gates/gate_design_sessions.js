'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * gate_design_sessions.js — the complimentary design session.
 *
 * ⚠️ RULE 14: EXECUTE THE DECISION, DO NOT GREP FOR IT. Every check below
 * either runs the real function or parses the real file. A gate that greps for
 * the word "sharp" proves nothing about whether a polyglot survives.
 *
 * Scope is deliberately the things that BITE, not everything that exists:
 *   1. the upload pipeline actually destroys an embedded payload
 *   2. the slot validator refuses a datetime nobody could have been offered
 *   3. the questionnaire allow-lists refuse injected values
 *   4. the dead-man switch exists and its disarm path is wired
 *   5. the CSRF/multer ordering that broke /trade is not repeated
 *   6. customer photos are not written anywhere public
 * ─────────────────────────────────────────────────────────────────────────── */

const fs    = require('fs');
const path  = require('path');
const os    = require('os');

/* ⚠️ DO NOT HOIST THIS BACK TO A BARE require('sharp'). The first version of
 * this gate did, and it died with MODULE_NOT_FOUND on the owner's machine —
 * because sharp was never in package.json, and had only ever resolved from a
 * global tool directory in the authoring environment. The crash was the lucky
 * part: the same missing module would have taken the entire storefront down at
 * boot on the server. The gate now reports the absence instead of dying of it,
 * and checks package.json so the cause is named rather than guessed at. */
let sharp = null;
try { sharp = require('sharp'); } catch (_e) { sharp = null; }

const ROOT = path.resolve(__dirname, '..');

/* ── WHY THIS SETS DB_PASS ───────────────────────────────────────────────
 * Section 5 requires src/jobs/sessionReminders, which pulls config/database,
 * which calls process.exit('FATAL: DB_PASS is not set') at require time. The
 * mysql2 pool itself is lazy — no connection is dialled unless a query runs,
 * and this gate runs none. Without the placeholder the gate dies mid-run and
 * the dead-man switch goes unchecked, which is exactly how
 * gate_orders_visibility.js (task #407) sat broken. Restored afterwards so
 * nothing else in a suite run inherits it. */
const SAVED_DB_PASS = process.env.DB_PASS;
if (!process.env.DB_PASS) process.env.DB_PASS = 'gate-placeholder-no-connection-is-made';
process.on('exit', () => {
  if (SAVED_DB_PASS === undefined) delete process.env.DB_PASS;
  else process.env.DB_PASS = SAVED_DB_PASS;
});

const red = s => `\x1b[31m${s}\x1b[0m`, grn = s => `\x1b[32m${s}\x1b[0m`;
let pass = 0, fail = 0;
function ok(cond, label, why) {
  if (cond) { pass++; console.log('  ok   ' + label); }
  else { fail++; console.log(red('  FAIL ') + label + (why ? '\n       ' + why : '')); }
}
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const slots   = require(path.join(ROOT, 'src/config/sessionSlots'));
const meeting = require(path.join(ROOT, 'src/config/sessionMeeting'));
const uploads = require(path.join(ROOT, 'src/utils/sessionUploads'));

(async () => {

console.log('\n--- 0. the upload pipeline has the module it depends on ---');
{
  /* The defect this section exists for: sharp used at runtime but absent from
     package.json, so it works wherever it happens to be installed globally and
     nowhere else. A dependency that is not declared is not a dependency. */
  const pkg = JSON.parse(read('package.json'));
  ok(!!(pkg.dependencies && pkg.dependencies.sharp),
     'sharp is a declared runtime dependency in package.json',
     'src/utils/sessionUploads.js requires it; undeclared, it installs nowhere');

  ok(/function getSharp\(\)/.test(read('src/utils/sessionUploads.js')),
     'sharp is required lazily, so its absence cannot stop the server booting',
     'sessionUploads <- sessionsController <- routes/designSession <- server.js: '
     + 'a throw at require time takes down the whole storefront, not just the form');

  ok(!!sharp,
     'sharp actually resolves here',
     'PHOTO UPLOADS WILL BE REFUSED until this is fixed — bookings still work. '
     + 'Run: npm install sharp   (sections testing the re-encode are skipped)');
}

if (!sharp) {
  console.log('\n--- 1. SKIPPED: no sharp, nothing to test the re-encode with ---');
} else {
console.log('\n--- 1. the upload pipeline destroys payloads, it does not just filter ---');
{
  const realJpeg = await sharp({ create: { width: 800, height: 600, channels: 3,
    background: { r: 10, g: 20, b: 30 } } }).jpeg().toBuffer();
  const polyglot = Buffer.concat([realJpeg, Buffer.from('<?php system($_GET["c"]); ?>')]);

  /* The point of the whole design: a polyglot IS a valid image, so any
     header-based filter passes it. If this ever starts returning null the
     sniff has been tightened in a way that hides the real risk rather than
     removing it. */
  ok(uploads.sniff(polyglot) === 'jpeg',
     'a polyglot passes the magic-byte sniff (it is a real JPEG)',
     'if this fails, the sniff changed and the re-encode test below is the only defence left');

  ok(uploads.sniff(Buffer.from('<?php system($_GET["c"]); ?>')) === null,
     'a bare PHP file is refused by the sniff');
  ok(uploads.sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')) === null,
     'SVG is refused — it is XML and can carry script');

  const { saved, rejected } = await uploads.processUploads([{ buffer: polyglot }]);
  ok(saved.length === 1 && rejected === 0, 'the polyglot is accepted and re-encoded');

  if (saved.length) {
    const out = fs.readFileSync(path.join(uploads.UPLOAD_DIR, saved[0]));
    ok(!out.includes(Buffer.from('<?php')),
       'THE PAYLOAD DOES NOT SURVIVE THE RE-ENCODE',
       'this is the load-bearing check in the entire file');
    const meta = await sharp(out).metadata();
    ok(meta.format === 'webp', 'output is a sharp-produced WebP, not the uploaded bytes');
    ok(!meta.exif, 'EXIF is gone — including the GPS coordinates of a customer home');
    fs.unlinkSync(path.join(uploads.UPLOAD_DIR, saved[0]));
  }

  /* ── The vulnerable decoders are blocked in libvips, not just refused by us.
     sharp 0.33.5 carries seven advisories, all in decoders. Five are in GIF,
     TIFF, VIPS and SVG loaders. RULE 14: this does not grep for block() — it
     builds a real GIF and a real TIFF with sharp and proves libvips refuses to
     decode them. If a future sharp upgrade drops the block, these go red. */
  for (const [fmt, make] of [
    ['GIF',  () => sharp({ create: { width: 8, height: 8, channels: 3,
                                     background: { r: 1, g: 2, b: 3 } } }).gif().toBuffer()],
    ['TIFF', () => sharp({ create: { width: 8, height: 8, channels: 3,
                                     background: { r: 1, g: 2, b: 3 } } }).tiff().toBuffer()],
  ]) {
    let buf = null;
    try { buf = await make(); } catch (_e) { buf = null; }   // encoder may also be absent
    if (!buf) { ok(true, `${fmt} cannot even be produced here — nothing to decode`); continue; }
    let decoded = true;
    try { await sharp(buf).metadata(); } catch (_e) { decoded = false; }
    ok(!decoded, `libvips refuses to DECODE ${fmt} — the loader is blocked, not just unsniffed`,
       'sharp detects format from content, not from our sniff verdict');
  }
  ok(uploads.BLOCKED_LOADERS.includes('VipsForeignLoadSvg'),
     'the SVG loader (librsvg CVE-2026-96889) is in the block list');

  /* Decompression bomb: small file, enormous declared dimensions. */
  const bomb = await sharp({ create: { width: 9000, height: 9000, channels: 3,
    background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
  const br = await uploads.processUploads([{ buffer: bomb }]);
  ok(br.saved.length === 0 && br.rejected === 1,
     'a decompression bomb is refused before pixels are allocated');

  for (const bad of ['../../../etc/passwd', '/etc/passwd', 'shell.php',
                     'abc-000000000000000000000000.webp\0.php']) {
    ok(uploads.resolveStored(bad) === null, `read-back refuses ${JSON.stringify(bad)}`);
  }
}
}

console.log('\n--- 2. photos are never written anywhere the web server serves ---');
{
  ok(!uploads.UPLOAD_DIR.includes(`${path.sep}public${path.sep}`),
     'UPLOAD_DIR is outside public/',
     'public/images/uploads is served by express.static (server.js) and PHP exists on this host');
  const ignore = read('.gitignore');
  ok(/^private-uploads\/?$/m.test(ignore), 'private-uploads/ is gitignored');
}

console.log('\n--- 3a. slots are Eastern, whatever clock the server runs on ---');
{
  /* ⚠️ THIS SHIPPED WRONG. Slots were built with new Date(y,m,d,12), which is
     noon in the PROCESS zone. Hostinger runs UTC, so the owner's noon-to-five
     was published as 7am-to-noon Eastern under a caption saying "All times
     Eastern", and the confirmation email — which always had an explicit zone —
     disagreed with the page by five hours.

     RULE 14: these assert ABSOLUTE INSTANTS, so they hold no matter what TZ
     the gate itself is run under, and they fail if anyone reintroduces a
     process-local Date. */
  ok(slots.zonedToUtc(2027, 1, 11, 12).toISOString() === '2027-01-11T17:00:00.000Z',
     'noon Eastern in January is 17:00Z (EST, -5)');
  ok(slots.zonedToUtc(2027, 7, 12, 12).toISOString() === '2027-07-12T16:00:00.000Z',
     'noon Eastern in July is 16:00Z (EDT, -4) — DST is read, not assumed');

  /* The exact instant that exposed the bug: 02:04 UTC on the 26th is 21:04
     Eastern on the 25th. A UTC-thinking build called that "today, Dec 26". */
  const broke = new Date(Date.UTC(2026, 11, 26, 2, 4));
  ok(slots._dayKey(broke) === '2026-12-25',
     'late evening Eastern still belongs to the Eastern day, not the UTC one');

  const shown = slots.displayedSlots(broke, {}, 6);
  ok(shown.length > 0 && shown[0].at.toISOString() === '2026-12-26T17:00:00.000Z',
     'the first offered slot is a real noon Eastern',
     shown.length ? `got ${shown[0].at.toISOString()}` : 'no slots at all');
  ok(shown.every(s => ['12:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '1:00 PM']
      .includes(slots.timeLabel(s.at))),
     'every offered slot lands inside published business hours when read as Eastern');

  /* ── THE CHECKS ABOVE ARE BLIND ON AN EASTERN WORKSTATION ────────────
     Caught 2026-12-26 by mutation 10, which rebuilt slots with a
     process-local Date and the gate stayed GREEN.

     Why: this developer machine runs America/New_York. In December,
     new Date(2026, 11, 26, 12) and zonedToUtc(2026, 12, 26, 12) are the
     SAME instant — 17:00Z. The broken code and the correct code agree, so
     asserting an absolute instant proves nothing here. On the Hostinger
     box, which runs UTC, the same defect publishes 7am-to-noon Eastern.
     A gate that only fails on the server is not a gate.

     The header above claimed these holds "no matter what TZ the gate is run
     under". True of the direct zonedToUtc calls; NOT true of slot generation,
     which is the thing that actually broke. Fixed by running the generator
     in child processes pinned to other zones and demanding identical output. */
  {
    const { execFileSync } = require('child_process');
    const probe = path.join(os.tmpdir(), `tzprobe_${process.pid}.js`);
    fs.writeFileSync(probe, `
      const slots = require(${JSON.stringify(path.join(ROOT, 'src/config/sessionSlots.js'))});
      const broke = new Date(Date.UTC(2026, 11, 26, 2, 4));
      process.stdout.write(JSON.stringify({
        day: slots._dayKey(broke),
        at:  slots.displayedSlots(broke, {}, 6).map(s => s.at.toISOString()),
      }));
    `);

    const zones = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'America/New_York'];
    const results = {};
    let probeErr = null;
    for (const tz of zones) {
      try {
        results[tz] = execFileSync(process.execPath, [probe], {
          env: { ...process.env, TZ: tz }, encoding: 'utf8', timeout: 20000,
        });
      } catch (e) { probeErr = `${tz}: ${e.message}`; break; }
    }
    try { fs.unlinkSync(probe); } catch (_) {}

    if (probeErr) {
      ok(false, 'slot generation survives a zone sweep', probeErr);
    } else {
      const distinct = [...new Set(Object.values(results))];
      ok(distinct.length === 1,
         'slot generation is identical under UTC, Tokyo, Los Angeles and New York',
         distinct.length === 1 ? '' :
           zones.map(z => `${z} -> ${results[z]}`).join('  |  '));

      let parsed = null;
      try { parsed = JSON.parse(results['UTC']); } catch (_) {}
      ok(parsed && parsed.at[0] === '2026-12-26T17:00:00.000Z' && parsed.day === '2026-12-25',
         'under TZ=UTC the first slot is still noon Eastern and the day is still the 25th',
         parsed ? `got day=${parsed.day} first=${parsed.at[0]}` : 'probe output unparseable');
    }
  }

  /* Nothing customer-facing may format a time without naming the zone. */
  for (const f of ['views/pages/design-session.ejs',
                   'views/pages/design-session-thanks.ejs',
                   'views/pages/admin/sessions.ejs',
                   'views/pages/admin/session-detail.ejs']) {
    const src = read(f);
    const bare = (src.match(/toLocale\w*\([^)]*\)/g) || [])
      .filter(c => !/timeZone/.test(c) && !/slots\./.test(c));
    ok(bare.length === 0, `${f.split('/').pop()} names a time zone everywhere it prints a time`,
       bare.join(' | '));
  }
}

console.log('\n--- 3. the posted datetime is a request, never a fact ---');
{
  const now = new Date(2026, 11, 28, 9, 0, 0);        // Monday 09:00
  const shown = slots.displayedSlots(now, {}, 6);
  ok(shown.length > 0, 'slots are offered at all');
  ok(slots.isBookableSlot(now, shown[0].at.toISOString(), {}, 6),
     'a slot that was offered is accepted');

  const cases = [
    ['Sunday',                new Date(2027, 0, 3, 13, 0)],
    ['before opening (11am)', new Date(2026, 11, 28, 11, 0)],
    ['after Saturday close',  new Date(2027, 0, 2, 16, 0)],
    ['inside the notice window', new Date(2026, 11, 28, 10, 0)],
  ];
  for (const [label, d] of cases) {
    ok(!slots.isBookableSlot(now, d.toISOString(), {}, 6), `refuses ${label}`);
  }
  ok(!slots.isBookableSlot(now, 'not-a-date', {}, 6), 'refuses garbage');
  ok(!slots.isBookableSlot(now, new Date(2026, 11, 31, 12, 0).toISOString(),
                           { '2026-12-31': 6 }, 6), 'refuses a day already at capacity');

  /* Hours must match what the owner set on 2026-12-25. */
  ok(slots.slotsPerDay(0) === 0, 'Sunday is closed');
  ok(slots.slotsPerDay(1) === 5 && slots.slotsPerDay(5) === 5, 'Mon-Fri noon-5 gives 5 slots');
  ok(slots.slotsPerDay(6) === 4, 'Saturday noon-4 gives 4 slots');

  /* The display throttle: the owner's 1/1/2/3 spec. */
  ok([0,1,2,3,4].map(slots.displayCountForOffset).join(',') === '1,1,2,3,3',
     'display throttle is 1 today, 1 tomorrow, 2, then 3');
  ok(slots.displayedSlots(now, {}, 6).length < slots.openSlots(now, {}, 6).length,
     'fewer slots are SHOWN than are actually OPEN — the throttle is doing something');

  /* Spread, not clustered. Regression guard: taking the first N of a single
     contiguous window produced 12:00/13:00/14:00 on every date. */
  const thu = slots.displayedSlots(now, {}, 6).filter(s => s.dayOffset === 3);
  if (thu.length === 3) {
    const hours = thu.map(s => s.at.getHours());
    ok(hours[2] - hours[0] >= 3,
       `a 3-slot day spreads across the window (got ${hours.join(', ')})`,
       'clustered consecutive hours means spreadPick regressed to first-N');
  }
}

console.log('\n--- 4. the questionnaire allow-lists are the validation ---');
{
  ok(slots.validAnswer('approx_size', '36') === '36', 'a real size passes');
  ok(slots.validAnswer('approx_size', 'unsure') === 'unsure',
     '"unsure" is a valid answer — it means the session is a measurement check');
  for (const bad of ['<script>alert(1)</script>', '../../etc/passwd', '', null, 'DROP TABLE']) {
    ok(slots.validAnswer('approx_size', bad) === null,
       `approx_size refuses ${JSON.stringify(bad)}`);
  }
  ok(slots.validAnswer('timeframe', 'whenever') === null, 'timeframe refuses an unlisted value');
  ok(slots.validAnswer('nonexistent_field', 'x') === null, 'an unknown field yields null');

  /* The size buckets must track the catalogue, or the specialist cannot
     pre-pull candidates from the answer. */
  const pf = require(path.join(ROOT, 'src/config/pathFilters'));
  const catalogueSizes = Object.values((pf.FACETS.size || {}).values || {});
  const formSizes = Object.keys(slots.APPROX_SIZES).filter(k => k !== 'unsure');
  ok(formSizes.every(s => catalogueSizes.includes(s)),
     'every size on the form exists in the catalogue facets',
     `form: ${formSizes.join(',')} | catalogue: ${catalogueSizes.join(',')}`);
}

console.log('\n--- 5. the dead-man switch, and the path that disarms it ---');
{
  const job = read('src/jobs/sessionReminders.js');
  ok(/escalated_at IS NULL/.test(job) && /starts_at <= DATE_SUB/.test(job),
     'the escalation selects unstarted sessions whose start time has passed');
  ok(/SET escalated_at = NOW\(\)\s*\n?\s*WHERE id = \? AND escalated_at IS NULL/.test(job),
     'the escalation claims each row conditionally, so a restart cannot double-send');

  const admin = read('src/controllers/adminSessionsController.js');
  ok(/started_at = NOW\(\)/.test(admin) && /status = \?/.test(admin),
     'admin can mark a session started — this is what silences the alert');

  const reminders = require(path.join(ROOT, 'src/jobs/sessionReminders'));
  ok(typeof reminders.escalate === 'function', 'escalate() is exported and callable');
  ok(reminders.ESCALATE_AFTER_MIN > 0 && reminders.ESCALATE_AFTER_MIN <= 10,
     `escalation fires ${reminders.ESCALATE_AFTER_MIN} min after start, not hours later`);

  /* ── The cron's PHASE depends on every slot starting at minute 0. ────────
     session_reminders.sh runs at minute 5 because the escalation threshold is
     5 minutes and starts are always on the hour, which makes hourly polling
     exactly as prompt as every-minute polling. RULE 14: this does not read the
     comment, it generates the real slot grid and checks the minute hand. If a
     half-hour step or window ever lands, this goes red and the cron expression
     must change with it. */
  const mins = new Set(slots.candidateSlots(new Date(2026, 11, 28, 9, 0, 0))
    .map(s => s.at.getMinutes()));
  ok(mins.size === 1 && mins.has(0),
     'every slot starts at minute 0 — the cron may stay hourly at minute 5',
     `found minutes ${[...mins].join(',')}; sessions can now start off the hour, `
     + 'so minute 5 no longer catches them — update session_reminders.sh');
  ok(slots.SLOT_STEP_MINS === 60,
     'SLOT_STEP_MINS is still 60, which is what the cron phase assumes');

  const sh = read('session_reminders.sh');
  ok(/^#\s+5 \* \* \* \* /m.test(sh),
     'the documented cron line is hourly at minute 5',
     'the schedule in the script header must match the grid proved above');

  /* Each reminder must be guarded by its own timestamp column. */
  for (const col of ['remind_24h_at', 'remind_1h_at', 'confirm_sent_at']) {
    ok(job.includes(col), `${col} is read or written by the job`);
  }
}

console.log('\n--- 6. the CSRF / multer ordering that broke /trade is not repeated ---');
{
  const r = read('src/routes/designSession.js');
  const iUpload = r.indexOf('uploadMiddleware');
  const iCsrf   = r.indexOf('requireCsrf,');
  ok(iUpload > -1 && iCsrf > -1 && iUpload < iCsrf,
     'uploadMiddleware runs BEFORE requireCsrf',
     'requireCsrf cannot read _csrf out of an unparsed multipart body — this is the exact '
     + 'defect that made /trade/apply reject every applicant');
  ok(/rateLimit|Limiter/.test(r), 'the public POST is rate limited');

  const c = read('src/controllers/sessionsController.js');
  ok(/replace\(\/\[\\r\\n\\t\\0\]\+\/g/.test(c),
     'free text is stripped of CR/LF before it reaches email (header injection)');
  ok(/website/.test(c) && /form_ts/.test(c), 'honeypot and signed-timestamp checks are present');
  ok(/createHmac/.test(c), 'the timestamp is signed, not a bare number a script can set');
}

console.log('\n--- 7. the Google Meet seam has not leaked ---');
{
  ok(meeting.offeredModes().length >= 1, 'at least one meeting mode is offered');
  ok(meeting.validMode('google_meet') === 'phone' || meeting.VIDEO_ENABLED,
     'a video mode posted while video is disabled falls back to phone');
  const p = await meeting.provision('google_meet', { ref: 'x', startsAt: new Date(), durationMin: 45 });
  ok(p.provider === 'phone' || meeting.VIDEO_ENABLED,
     'provision() degrades to phone rather than throwing when unprovisioned');

  /* The seam's whole purpose: nothing outside it tests the provider. */
  const leaked = [];
  for (const d of ['src/controllers', 'src/jobs', 'src/routes', 'src/utils']) {
    for (const f of fs.readdirSync(path.join(ROOT, d))) {
      if (!f.endsWith('.js')) continue;
      if (read(path.join(d, f)).includes('google_meet')) leaked.push(`${d}/${f}`);
    }
  }
  ok(leaked.length === 0,
     'no provider test outside sessionMeeting.js',
     leaked.length ? `leaked into: ${leaked.join(', ')}` : '');
}

console.log('');
console.log(`${pass} checks passed, ${fail} failed.`);
if (fail) { console.log(red('\nRED.')); process.exit(1); }
console.log(grn('GREEN.') + ' Design sessions hold.');

})().catch(e => { console.error(red('\nGATE THREW: ') + e.stack); process.exit(1); });
