'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * sessionsController.js — the complimentary design & Q&A session.
 *
 * Plan §3.1. A free 45-minute session, booked from the storefront.
 *
 * ⚠️ THIS IS NOT A SUPPORT CHANNEL. Phone and text already serve anyone with
 * a question or a spec to check. This is the exclusive-attention product, and
 * the constraint is the product rather than friction on it. That is why the
 * slot display is throttled and why there is deliberately NO open-ended "tell
 * us when suits you" escape hatch: someone unwilling to take an offered time
 * wants an answer, not a session, and they already have two faster ways to get
 * one. Routing them is the design working, not a leak.
 *
 * ⚠️ PUBLIC AND UNAUTHENTICATED. Every value in req.body is attacker-supplied,
 * including the ones a <select> produced. See the validation block in submit().
 * ─────────────────────────────────────────────────────────────────────────── */

const crypto = require('crypto');
const { bvoPool } = require('../config/database');
const slots   = require('../config/sessionSlots');
const meeting = require('../config/sessionMeeting');
const uploads = require('../utils/sessionUploads');
const brevo   = require('../services/brevoService');
/* ⚠️ The canonical host comes from here, NEVER as a literal. gate_cutover_config
   bans a second copy, and it caught this file on first run — see a0cb0a3, where
   four files had copied the host back in and the environments silently split. */
const siteUrl = require('../utils/siteUrl');
/* Conversion signals for a booked session — see step 8 in submit(). Both
   fail soft by their own design; neither can break a booking. */
const siteEvents = require('../services/siteEvents');
const gaEvents   = require('../services/gaEvents');
const { takeFlash } = require('../utils/flash');
const { safeQuery } = require('../db/query')('sessions');

exports.uploadMiddleware = uploads.uploadMiddleware;

/** Sessions a day can still take, keyed YYYY-MM-DD, for the horizon. */
/* ⚠️ BUCKETED IN JS, NOT BY MySQL, AND DELIBERATELY SO.
 *
 * starts_at is stored as a true UTC instant (the pool runs timezone '+00:00').
 * The capacity limit is per BUSINESS day, and a business day is an Eastern
 * day — so grouping with DATE_FORMAT(starts_at) would bucket by UTC date and
 * split every evening's bookings across two days. A 7pm Eastern session is
 * already "tomorrow" in UTC.
 *
 * The obvious SQL fix, CONVERT_TZ, needs the named time-zone tables loaded in
 * MySQL, which shared hosting frequently does not have — and when they are
 * missing CONVERT_TZ returns NULL rather than erroring, so the counts would
 * quietly become zero and every day would look empty. Bucketing in JS uses the
 * same zone logic as the slot generator and has no such dependency. */
async function bookedCounts() {
  const [rows] = await bvoPool.query(
    `SELECT starts_at
       FROM appointments
      WHERE status IN ('booked','started')
        AND starts_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY
        AND starts_at <  UTC_TIMESTAMP() + INTERVAL ? DAY`,
    [slots.HORIZON_DAYS + 1]);
  const out = {};
  for (const r of rows) {
    const key = slots._dayKey(new Date(r.starts_at));
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

/* ── GET /design-session ────────────────────────────────────────────────── */
exports.bookingPage = async (req, res, next) => {
  try {
    const counts = await bookedCounts();
    const shown  = slots.displayedSlots(new Date(), counts, 6);

    /* Grouped by day for the template, so the page reads as "today, tomorrow,
       later this week" rather than a flat grid of timestamps. */
    const days = [];
    for (const s of shown) {
      const key = slots._dayKey(s.at);
      let day = days.find(d => d.key === key);
      if (!day) { day = { key, at: s.at, offset: s.dayOffset, times: [] }; days.push(day); }
      day.times.push({ iso: s.at.toISOString(), at: s.at });
    }

    res.render('pages/design-session', {
      pageTitle: 'Book a Design Session | BathroomVanitiesOutlet.com',
      metaDescription: 'A complimentary 45-minute design and Q&A session with a '
                     + 'bath specialist. Bring your measurements and photos.',
      days,
      /* ⚠️ The view renders every time string through slots.timeLabel /
         dayLabel / dateLabel, which pin the business zone. Without this the
         page throws, which is the correct failure — far better than silently
         falling back to the server's UTC clock again. */
      slots,
      bathroomTypes: slots.BATHROOM_TYPES,
      approxSizes:   slots.APPROX_SIZES,
      timeframes:    slots.TIMEFRAMES,
      maxFiles:      uploads.MAX_FILES,
      /* The template renders whatever modes are offered rather than deciding
         for itself, so enabling video later is a flag flip in sessionMeeting. */
      modes:         meeting.offeredModes(),
      providerNames: meeting.PROVIDERS,
      flash: takeFlash(req),
      /* Honeypot + timestamp. See submit(). The timestamp is signed so it
         cannot simply be back-dated by hand. */
      formTs: signTs(Date.now()),
    });
  } catch (err) { next(err); }
};

/* ── Honeypot / timing ──────────────────────────────────────────────────────
 * ⚠️ NO CAPTCHA, DELIBERATELY. At an expected 2-6 bookings a week a CAPTCHA
 * would block more real customers than bots. A honeypot plus a minimum fill
 * time catches the commodity form-spam that is all this will attract, and
 * costs a genuine customer nothing.
 *
 * The timestamp is HMAC-signed with the session secret: an unsigned hidden
 * field is just a number a script can set to whatever passes. */
const MIN_FILL_MS = 2500;

function signTs(ts) {
  const secret = process.env.SESSION_SECRET || 'bvo-dev-only';
  const mac = crypto.createHmac('sha256', secret).update(String(ts)).digest('hex').slice(0, 16);
  return `${ts}.${mac}`;
}

function tsAgeMs(signed) {
  const [ts, mac] = String(signed || '').split('.');
  if (!ts || !mac) return null;
  if (signTs(ts) !== `${ts}.${mac}`) return null;      // forged or tampered
  const n = Number(ts);
  return Number.isFinite(n) ? Date.now() - n : null;
}

/* ── POST /design-session ───────────────────────────────────────────────── */
exports.submit = async (req, res, next) => {
  const back = '/design-session';
  const fail = (msg) => {
    if (req.session) req.session.flash = { type: 'error', msg };
    return res.redirect(back);
  };

  try {
    const b = req.body || {};

    /* 1. Bot checks. Both fail silently to a success-looking redirect — a bot
          that learns which check caught it tunes around it next time. */
    if (String(b.website || '').trim() !== '') return res.redirect(back + '/thanks');
    const age = tsAgeMs(b.form_ts);
    if (age === null || age < MIN_FILL_MS) return res.redirect(back + '/thanks');

    /* 2. Identity. Newlines stripped before anything reaches Brevo: a name
          containing CRLF is an email header-injection vector. */
    const name  = clean(b.name, 120);
    const email = clean(b.email, 190).toLowerCase();
    const phone = clean(b.phone, 40);
    if (!name)  return fail('Please tell us your name.');
    if (!/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(email)) return fail('Please check your email address.');
    if (phone.replace(/\D/g, '').length < 10) return fail('Please give us a phone number we can reach you on.');

    /* 3. The questionnaire. ⚠️ ALLOW-LISTS, NOT TRUST. A <select> offering a
          value is not evidence the value is legitimate; the form is public and
          anyone can post anything. validAnswer returns null for anything not
          in the map, and null is stored rather than the submitted string. */
    const bathroom  = slots.validAnswer('bathroom_type', b.bathroom_type);
    const size      = slots.validAnswer('approx_size',   b.approx_size);
    const timeframe = slots.validAnswer('timeframe',     b.timeframe);
    const notes     = clean(b.notes, 2000);

    /* 4. The slot. ⚠️ THE POSTED DATETIME IS A REQUEST, NEVER A FACT. Without
          this the form happily accepts 3am on a Sunday, or a day that is
          already full. */
    const counts = await bookedCounts();
    if (!slots.isBookableSlot(new Date(), b.slot, counts, 6)) {
      return fail('That time has just been taken. Please choose another.');
    }
    const startsAt = new Date(b.slot);

    /* 5. Abuse ceiling. Two open sessions per email or phone. Not a security
          control so much as a brake on someone filling the week for fun. */
    const [[dupe]] = await bvoPool.query(
      `SELECT COUNT(*) AS n FROM appointments
        WHERE status = 'booked' AND starts_at >= NOW()
          AND (email = ? OR phone = ?)`, [email, phone]);
    if (Number(dupe.n) >= 2) {
      return fail('You already have a session booked. Give us a call if you need another time.');
    }

    /* 6. Photos. Failure here must not lose the booking — the session is the
          point and the photos are a bonus. */
    let photos = [];
    try {
      const r = await uploads.processUploads(req.files);
      photos = r.saved;
    } catch (_e) { photos = []; }

    const ref = crypto.randomBytes(16).toString('base64url').slice(0, 22);

    /* How the session is held. Behind the seam in sessionMeeting.js so that
       adding Google Meet (task #466) touches that file and not this one.
       provision() never throws — it degrades to phone rather than costing
       the booking. */
    const mode = await meeting.provision(req.body.mode, {
      ref, name, email, startsAt, durationMin: slots.SLOT_MINUTES,
    });

    await bvoPool.query(
      `INSERT INTO appointments
         (booking_ref, name, email, phone, starts_at, duration_min,
          bathroom_type, approx_size, timeframe, notes, photo_paths,
          meeting_provider, meeting_url, calendar_event_id,
          created_ip, user_agent)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [ref, name, email, phone, startsAt, slots.SLOT_MINUTES,
       bathroom, size, timeframe, notes || null,
       photos.length ? JSON.stringify(photos) : null,
       mode.provider, mode.url, mode.calendarEventId,
       req.clientIp || req.ip || null,
       clean(req.get('user-agent'), 255) || null]);

    /* 7. Notify. Both sends are best-effort: a mail outage must not cost the
          booking, which is already committed above. The reminder cron picks up
          anything with confirm_sent_at still NULL. */
    notify(ref, { name, email, phone, startsAt, bathroom, size, timeframe, notes, photos,
                  meeting_provider: mode.provider, meeting_url: mode.url })
      .catch(e => console.error('[sessions] notify failed for', ref, e.message));

    /* ── 8. Conversion signals ──────────────────────────────────────────
       Added 2026-12-29. A booked design session is one of the two PRIMARY
       conversions in Google Ads (the other is Purchase) — see
       BVO_GOOGLE_ADS_KEYWORD_PLAN §8 and the owner's instruction of
       2026-12-29 to treat it as "a solid primary conversion."

       ⚠️ RECORDED AFTER THE INSERT, NEVER BEFORE. The row above is the
       booking. Anything that throws on the way here has already failed
       the customer, and counting a conversion for it would mean paying
       Google for appointments that do not exist.

       TWO RECORDERS, ON PURPOSE:
         siteEvents  — server-side, cannot be ad-blocked, and is what the
                       admin funnel reads. This is the honest count.
         gaEvents    — queued, flushed on the NEXT render, which is the
                       /thanks page this redirect lands on. That is the
                       mechanism gaEvents was built for (see its header)
                       and it is what reaches GA4 and Google Ads.

       The $107 value is NOT set here. It lives on the conversion action
       in Google Ads, because it is a marketing estimate (1/8 of AOV, the
       owner's ratio, 2026-12-29) rather than anything this code knows.
       Putting it here would scatter one number across two systems. */
    siteEvents.record(req, 'design_session_booked', { qty: 1 });
    gaEvents.queue(req, 'design_session_booked', {
      currency:       'USD',
      /* The booking reference, so a refreshed /thanks page cannot be
         counted twice — same role transaction_id plays for purchase. */
      transaction_id: ref,
    });

    return res.redirect(`${back}/thanks?ref=${encodeURIComponent(ref)}`);
  } catch (err) { next(err); }
};

/* ── GET /design-session/thanks ─────────────────────────────────────────── */
exports.thanks = async (req, res, next) => {
  try {
    let appt = null;
    const ref = String(req.query.ref || '');
    /* ⚠️ booking_ref, never the id. The id would let anyone walk
       /thanks?ref=1,2,3 and read other people's names and phone numbers. */
    if (/^[A-Za-z0-9_-]{10,22}$/.test(ref)) {
      const [rows] = await safeQuery(
        `SELECT booking_ref, name, starts_at, duration_min
           FROM appointments WHERE booking_ref = ? LIMIT 1`, [ref], 'thanks lookup');
      appt = (rows && rows[0]) || null;
    }
    res.render('pages/design-session-thanks', {
      pageTitle: 'Your session is booked | BathroomVanitiesOutlet.com',
      metaDescription: null,
      robots: 'noindex',
      appt,
    });
  } catch (err) { next(err); }
};

/* ── helpers ────────────────────────────────────────────────────────────── */

/** Trim, cap, and strip the control characters that make header injection
 *  possible. Applied to EVERY free-text field before storage or mail. */
function clean(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\r\n\t\0]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, max);
}

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

async function notify(ref, d) {
  const when = d.startsAt.toLocaleString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York',
  });

  /* To the customer: confirmation + the preparation ask. The prep ask is what
     makes the session feel prepared-for rather than improvised, and it is a
     qualifier — someone who sends measurements in advance is a buyer. */
  /* ⚠️ The join instructions come from sessionMeeting.describe(), NEVER from
     this file. Writing "we'll call you" here is what would have to be found and
     rewritten in three emails the day Meet lands. */
  const join = meeting.describe(d);

  const custHtml = `
    <p>Hi ${esc(d.name)},</p>
    <p>Your design session is booked for <strong>${esc(when)}</strong> (Eastern),
       and it runs about ${slots.SLOT_MINUTES} minutes.</p>
    ${join.joinHtml}
    <p><strong>To get the most out of it:</strong> if you haven't already, send
       over a photo of the space and your rough measurements. It lets us pull
       actual candidates before we speak instead of working it out live.</p>
    <p>Anything urgent before then — call <a href="tel:+18777771948">(877) 777-1948</a>
       or text us.</p>`;

  await brevo.sendRaw(d.email, `Your design session — ${when}`, custHtml, d.name)
    .catch(e => console.error('[sessions] customer mail failed', e.message));

  /* To the team. support@ is manned by everyone, so no per-person routing.
     The questionnaire answers go here so whoever takes it can prepare. */
  const teamHtml = `
    <h3>New design session — ${esc(when)}</h3>
    <table cellpadding="6" style="border-collapse:collapse">
      <tr><td><strong>Name</strong></td><td>${esc(d.name)}</td></tr>
      <tr><td><strong>Email</strong></td><td>${esc(d.email)}</td></tr>
      <tr><td><strong>Phone</strong></td><td>${esc(d.phone)}</td></tr>
      <tr><td><strong>Format</strong></td><td>${esc(join.label)}</td></tr>
      <tr><td><strong>Bathroom</strong></td><td>${esc(slots.BATHROOM_TYPES[d.bathroom] || '—')}</td></tr>
      <tr><td><strong>Approx size</strong></td><td>${esc(slots.APPROX_SIZES[d.size] || '—')}</td></tr>
      <tr><td><strong>Timeframe</strong></td><td>${esc(slots.TIMEFRAMES[d.timeframe] || '—')}</td></tr>
      <tr><td><strong>Photos</strong></td><td>${d.photos.length} attached to the record</td></tr>
      <tr><td><strong>Notes</strong></td><td>${esc(d.notes) || '—'}</td></tr>
    </table>
    <p><a href="${esc(siteUrl.url('/admin/sessions/' + ref))}">Open in admin</a>
       — photos are there, not in this email.</p>`;

  const team = process.env.SESSIONS_NOTIFY_EMAIL || 'support@bathroomvanitiesoutlet.com';
  await brevo.sendRaw(team, `Design session: ${d.name} — ${when}`, teamHtml, 'BVO Team')
    .catch(e => console.error('[sessions] team mail failed', e.message));

  await bvoPool.query(
    `UPDATE appointments SET confirm_sent_at = NOW() WHERE booking_ref = ?`, [ref]);
}
