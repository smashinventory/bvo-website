'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * googleCalendar.js — create a Calendar event that carries a Google Meet link
 *
 * Task #466. The seam this feeds is sessionMeeting.provision(); nothing else
 * should import this file.
 *
 * WHY HAND-ROLLED AND NOT googleapis. Same reasoning as ga4.js: the whole job
 * is one token refresh and one POST. The googleapis package is ~50 MB of
 * transitive dependency for two HTTP calls, on a host where we have already
 * been bitten by memory ceilings. Node stdlib only.
 *
 * WHY OAUTH AND NOT A SERVICE ACCOUNT. Checked 2026-12-27. A service account
 * cannot mint a Meet link on its own; it has to impersonate a real user via
 * domain-wide delegation, and DWD requires Google Workspace. BVO runs on a
 * consumer Gmail (bathroomvanitiesoutlet@gmail.com, shared by the team), so
 * the only route is a user refresh token.
 *
 * ⚠️ THE ONE THING THAT WOULD BREAK THIS. Per Google's OAuth docs, a project
 * whose consent screen is set to publishing status "Testing" issues refresh
 * tokens that EXPIRE AFTER 7 DAYS. The BVO consent screen was moved to
 * "In production" on 2026-12-27 precisely to avoid that. If anyone ever
 * clicks "Back to testing" in the Google Auth Platform console, design
 * sessions silently revert to phone a week later. That is why healthCheck()
 * exists and why the scope below is calendar.events and NOT anything Gmail:
 * Google revokes a refresh token on password change only when it carries a
 * Gmail scope.
 *
 * Env (Hostinger only, never git):
 *   GOOGLE_OAUTH_CLIENT_ID
 *   GOOGLE_OAUTH_CLIENT_SECRET
 *   GOOGLE_OAUTH_REFRESH_TOKEN
 *   SESSIONS_CALENDAR_ID    optional, defaults to the account's own calendar
 * ─────────────────────────────────────────────────────────────────────────── */

const https = require('https');
const { BUSINESS_TZ } = require('../config/sessionSlots');

const TOKEN_HOST = 'oauth2.googleapis.com';
const API_HOST   = 'www.googleapis.com';

/* Access tokens last an hour. Cache in module scope and refresh a minute
   early. A booking is a rare event, so this mostly saves a round trip on the
   odd burst; it is not a performance necessity. */
let cached = { token: null, expiresAt: 0 };

function config() {
  return {
    clientId:     (process.env.GOOGLE_OAUTH_CLIENT_ID     || '').trim(),
    clientSecret: (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim(),
    refreshToken: (process.env.GOOGLE_OAUTH_REFRESH_TOKEN || '').trim(),
    calendarId:   (process.env.SESSIONS_CALENDAR_ID       || 'primary').trim(),
  };
}

function isConfigured() {
  const c = config();
  return Boolean(c.clientId && c.clientSecret && c.refreshToken);
}

/** POST a form body, resolve parsed JSON. Rejects on non-2xx with the body
 *  text, because Google's errors are the useful part. */
function postJson(host, path, body, headers = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: host, path, method: 'POST',
      headers: Object.assign({ 'Content-Length': Buffer.byteLength(payload) }, headers),
      timeout: 15000,
    }, r => {
      let out = '';
      r.on('data', d => out += d);
      r.on('end', () => {
        let j = null;
        try { j = JSON.parse(out); } catch (_e) { /* fall through */ }
        if (r.statusCode < 200 || r.statusCode >= 300) {
          const msg = (j && j.error && (j.error.message || j.error_description || j.error))
                   || out.slice(0, 300);
          return reject(new Error(`HTTP ${r.statusCode}: ${msg}`));
        }
        if (!j) return reject(new Error('non-JSON response: ' + out.slice(0, 200)));
        resolve(j);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out after 15s')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

/** Exchange the long-lived refresh token for a short-lived access token. */
async function accessToken() {
  if (cached.token && Date.now() < cached.expiresAt) return cached.token;

  const c = config();
  if (!isConfigured()) throw new Error('Google OAuth env vars are not all set');

  const body = new URLSearchParams({
    client_id:     c.clientId,
    client_secret: c.clientSecret,
    refresh_token: c.refreshToken,
    grant_type:    'refresh_token',
  }).toString();

  const j = await postJson(TOKEN_HOST, '/token', body,
    { 'Content-Type': 'application/x-www-form-urlencoded' });

  if (!j.access_token) throw new Error('token response carried no access_token');

  cached = {
    token: j.access_token,
    expiresAt: Date.now() + Math.max(0, (j.expires_in || 3600) - 60) * 1000,
  };
  return cached.token;
}

/**
 * Create the session event and return its Meet link.
 *
 * NO ATTENDEES, DELIBERATELY. Adding the customer as an attendee makes Google
 * send its own invite, which would arrive alongside the branded confirmation
 * email and the hand-rolled .ics the booking already sends — three messages
 * about one appointment, two of them unstyled. The event exists to mint the
 * Meet link and to put the session on the team's calendar; the customer gets
 * the link in our own email. Revisit only if the team wants Google's
 * reminders rather than ours.
 *
 * @param {{ref:string,name:string,email:string,startsAt:Date,durationMin:number}} appt
 * @returns {Promise<{url:string, eventId:string}>}
 */
async function createMeetEvent(appt) {
  const token = await accessToken();
  const c     = config();

  const start = new Date(appt.startsAt);
  const end   = new Date(start.getTime() + (appt.durationMin || 45) * 60000);

  const event = {
    summary: `BVO design session — ${appt.name}`,
    /* The customer's email goes in the description rather than attendees so
       whoever takes the call can reach them, without Google emailing them. */
    description:
      `Free design session booked on bathroomvanitiesoutlet.com\n\n` +
      `Name:  ${appt.name}\n` +
      `Email: ${appt.email}\n` +
      `Ref:   ${appt.ref}\n\n` +
      `Full brief: https://www.bathroomvanitiesoutlet.com/admin/sessions`,
    start: { dateTime: start.toISOString(), timeZone: BUSINESS_TZ },
    end:   { dateTime: end.toISOString(),   timeZone: BUSINESS_TZ },
    conferenceData: {
      createRequest: {
        /* Must be unique per request. The booking ref already is, and reusing
           it means a retry of the same booking cannot create a second Meet. */
        requestId: `bvo-${appt.ref}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    },
  };

  const path = `/calendar/v3/calendars/${encodeURIComponent(c.calendarId)}`
             + `/events?conferenceDataVersion=1`;

  const j = await postJson(API_HOST, path, event, {
    'Content-Type':  'application/json',
    'Authorization': `Bearer ${token}`,
  });

  const url = j.hangoutLink
    || (j.conferenceData
        && Array.isArray(j.conferenceData.entryPoints)
        && (j.conferenceData.entryPoints.find(e => e.entryPointType === 'video') || {}).uri)
    || null;

  if (!url) throw new Error('event created but Google returned no Meet link');
  return { url, eventId: j.id || null };
}

/**
 * Is the stored refresh token still good?
 *
 * Exists because provision() swallows failures and falls back to phone —
 * correct for a booking, but it means a dead token produces silently
 * phone-only sessions with nothing in a log. That is precisely how the James
 * Martin feed outage hid for 23 days. Call this from a health route or a cron
 * and make the result loud.
 *
 * Does NOT create anything: a token refresh alone proves the grant is alive.
 *
 * @returns {Promise<{ok:boolean, reason:string}>}
 */
async function healthCheck() {
  if (!isConfigured()) {
    return { ok: false, reason: 'GOOGLE_OAUTH_* env vars are not all set' };
  }
  try {
    cached = { token: null, expiresAt: 0 };   // force a real round trip
    await accessToken();
    return { ok: true, reason: 'refresh token is valid' };
  } catch (e) {
    /* invalid_grant is the one that matters: revoked, expired, or the consent
       screen was moved back to Testing and the 7-day clock ran out. */
    const hint = /invalid_grant/i.test(e.message)
      ? ' — the grant is dead. Re-mint it, and check the consent screen is still "In production".'
      : '';
    return { ok: false, reason: e.message + hint };
  }
}

module.exports = { isConfigured, createMeetEvent, healthCheck, accessToken };
