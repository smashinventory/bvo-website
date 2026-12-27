'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * sessionMeeting.js — how a design session is actually held.
 *
 * ⚠️ THIS MODULE EXISTS TO ABSORB ONE FUTURE CHANGE. v1 is phone-only (owner
 * decision 2026-12-25); Google Meet is decided and deferred, task #466,
 * blocked on Google credentials reaching the server rather than on code.
 *
 * Owner, 2026-12-25: "ensure that the eventual transition to google meet is
 * baked into the design so we have minimal rework."
 *
 * THE SEAM. Everything that differs between a phone session and a video one is
 * behind provision() and describe(). The controller, all three emails, the
 * .ics and the admin view ask THIS module how to join and what to say, and
 * never test the provider themselves. Adding Meet is then:
 *
 *   1. fill in the google_meet branch of provision()
 *   2. flip VIDEO_ENABLED
 *
 * and nothing else changes. If you find yourself writing `if (provider ===
 * 'google_meet')` anywhere outside this file, the seam has leaked — put it
 * back here instead.
 *
 * WHY A DEFAULT OF PHONE AND NOT VIDEO. A concierge buyer may well prefer a
 * call; defaulting to video would be designing for what is technically newer
 * rather than what this customer wants. Revisit with evidence, not taste.
 * ─────────────────────────────────────────────────────────────────────────── */

/** Flip to true only once Calendar credentials are live on the server.
 *  Until then the booking form must not offer video, because choosing it
 *  would produce a session with no way to join.
 *
 *  Flipped 2026-12-27: GOOGLE_OAUTH_CLIENT_ID / _CLIENT_SECRET /
 *  _REFRESH_TOKEN are set in the Hostinger environment. The flag alone does
 *  not guarantee a link — provision() still degrades to phone if Google
 *  refuses — but it is now safe to OFFER video, which is what this controls. */
const VIDEO_ENABLED = true;

/* Required lazily inside provision() would be tidier still, but this module is
   loaded by the booking page render too, and googleCalendar.js touches no DB
   and opens no socket at require time. */
const googleCalendar = require('../services/googleCalendar');

const PROVIDERS = Object.freeze({
  phone:       'Phone call',
  google_meet: 'Google Meet',
});

/** What the booking form may offer, in display order. Driven by the flag, so
 *  the template never decides this for itself. */
function offeredModes() {
  return VIDEO_ENABLED ? ['phone', 'google_meet'] : ['phone'];
}

/** Validate a posted mode. Same allow-list discipline as the questionnaire:
 *  a radio offering a value is not evidence the value is legitimate, and a
 *  video mode posted while VIDEO_ENABLED is false must be refused rather
 *  than quietly accepted. */
function validMode(v) {
  const s = String(v == null ? '' : v).trim();
  return offeredModes().includes(s) ? s : 'phone';
}

/**
 * Create whatever the chosen mode needs, and hand back what to store.
 * Returns { provider, url, calendarEventId }.
 *
 * ⚠️ MUST NEVER THROW. A failure here has to degrade to a phone session, not
 * cost the booking. The session is the product; the link is a convenience.
 * The caller already treats a thrown error as fatal to the request, so this
 * swallows its own and falls back.
 */
async function provision(mode, appt) {
  const provider = validMode(mode);

  if (provider === 'google_meet') {
    try {
      /* ── TASK #466 — LANDED 2026-12-27 ──────────────────────────────────
       * All the Google mechanics live in src/services/googleCalendar.js.
       * This stays a two-line call so the seam does not leak.
       *
       * ONE DEPARTURE FROM THE ORIGINAL SKETCH. The sketch added the
       * customer as an attendee and noted that the Calendar invite would
       * then SUPERSEDE the hand-rolled .ics. We did not do that. An
       * attendee makes Google send its own invite, which would land next to
       * the branded confirmation email AND the .ics — three messages for one
       * appointment, two of them unstyled and not in BVO's voice. So the
       * event is created with no attendees: it mints the Meet link and puts
       * the session on the team calendar, and our own email carries the
       * link. The .ics stays exactly as it was. */
      const ev = await googleCalendar.createMeetEvent(appt);
      return { provider, url: ev.url, calendarEventId: ev.eventId };
    } catch (e) {
      /* Degrade, never throw — the session is the product, the link is a
         convenience. But say so in the log: a silent fallback is how the JM
         feed outage hid for 23 days. googleCalendar.healthCheck() is the
         loud version of this. */
      console.error('[sessions] Meet provisioning failed, falling back to phone:', e.message);
      return { provider: 'phone', url: null, calendarEventId: null };
    }
  }

  return { provider: 'phone', url: null, calendarEventId: null };
}

/**
 * The one place that says how to join, in words.
 *
 * ⚠️ EVERY EMAIL AND VIEW RENDERS FROM THIS. The confirmation, the 24-hour
 * reminder, the 1-hour reminder, the thanks page and the admin record all
 * call describe() rather than writing "we'll call you" themselves. That is
 * the whole point: when Meet lands, the copy changes once, here, instead of
 * in five places that have each drifted slightly.
 *
 * Returns { label, joinLine, joinHtml } — joinHtml is pre-escaped and safe
 * to interpolate; callers must not escape it again.
 */
function describe(appt) {
  const provider = (appt && appt.meeting_provider) || 'phone';
  const phone    = esc((appt && appt.phone) || '');
  const url      = (appt && appt.meeting_url) || '';

  if (provider === 'google_meet' && url) {
    return {
      label: PROVIDERS.google_meet,
      joinLine: 'Join on Google Meet at the time of your session.',
      joinHtml: `<p><a href="${esc(url)}" style="font-weight:600">Join the Google Meet</a><br>`
              + `<span style="color:#555;font-size:.9em">The link works at your session time. `
              + `Prefer a phone call instead? Just reply and we'll call you.</span></p>`,
    };
  }

  return {
    label: PROVIDERS.phone,
    joinLine: `We'll call you on ${phone}.`,
    joinHtml: `<p>We'll call you on <strong>${phone}</strong>. `
            + `If that's the wrong number, just reply to this email.</p>`,
  };
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = {
  VIDEO_ENABLED, PROVIDERS,
  offeredModes, validMode, provision, describe,
};
