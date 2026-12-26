'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * ics.js — a minimal iCalendar invite for design sessions.
 *
 * ⚠️ DELIBERATELY ~40 LINES AND NO MORE. Task #466 replaces this entirely:
 * creating a Google Calendar event produces the invite AND the Meet link in
 * one call, so anything elaborate built here is work that gets deleted. This
 * exists so the phone-only v1 can still put the session in someone's calendar.
 * If you find yourself reaching for an ics library, stop and do #466 instead.
 *
 * RFC 5545 points that actually matter and are easy to get wrong:
 *   - CRLF line endings, not LF. Outlook rejects LF-only files outright.
 *   - UTC timestamps as YYYYMMDDTHHMMSSZ, no punctuation.
 *   - Text fields must escape backslash, semicolon, comma and newline, or a
 *     comma in a customer's note silently truncates the field.
 *   - UID must be stable for the booking, so a later update replaces the
 *     event rather than creating a second one.
 * ─────────────────────────────────────────────────────────────────────────── */

const stamp = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Escape per RFC 5545 §3.3.11. Order matters: backslash first. */
const esc = s => String(s == null ? '' : s)
  .replace(/\\/g, '\\\\')
  .replace(/;/g, '\\;')
  .replace(/,/g, '\\,')
  .replace(/\r?\n/g, '\\n');

/**
 * @param {object} a  { booking_ref, starts_at, duration_min, name, joinLine }
 * @returns {string}  a complete .ics document
 */
function sessionInvite(a) {
  const start = new Date(a.starts_at);
  const end   = new Date(start.getTime() + (a.duration_min || 45) * 60000);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BathroomVanitiesOutlet//Design Session//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:session-${esc(a.booking_ref)}@bathroomvanitiesoutlet.com`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    'SUMMARY:Bathroom design session — BathroomVanitiesOutlet.com',
    `DESCRIPTION:${esc((a.joinLine || '') + ' Questions before then? (877) 777-1948.')}`,
    'ORGANIZER;CN=Bathroom Vanities Outlet:mailto:support@bathroomvanitiesoutlet.com',
    'STATUS:CONFIRMED',
    /* A 60-minute alarm. The server reminders are the real safety net — this
       is only for people who live in their calendar. */
    'BEGIN:VALARM',
    'TRIGGER:-PT60M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Bathroom design session in 1 hour',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

module.exports = { sessionInvite };
