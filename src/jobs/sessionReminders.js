'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * sessionReminders.js — reminders and the dead-man switch for design sessions.
 *
 * Owner, 2026-12-25: a missed appointment "will be devastating". That is right,
 * and it is why this job's most important job is not the reminders.
 *
 * ⚠️ REMINDERS DO NOT PREVENT MISSES. A DEAD-MAN SWITCH DOES.
 * Reminders tell people something is coming. They do nothing when everybody
 * forgets anyway. The escalation below fires when a session's start time has
 * passed and NOBODY has marked it started — it assumes failure and raises the
 * alarm, rather than assuming success and staying quiet. It is the only part
 * of this file that catches the case that actually hurts.
 *
 * RUN EVERY MINUTE. Not every five: a 5-minute tick means a session can be up
 * to 10 minutes dead before anyone is told, which is past the point where an
 * apology still lands well.
 *
 * ⚠️ EVERY SEND IS GUARDED BY A TIMESTAMP COLUMN, CHECKED AND SET IN THE SAME
 * STATEMENT. Passenger restarts this process freely and crons overlap; without
 * the conditional UPDATE a restart mid-run double-sends, and a customer getting
 * the same reminder twice reads as disorganised — the exact opposite of what
 * this product is selling.
 * ─────────────────────────────────────────────────────────────────────────── */

const { bvoPool } = require('../config/database');
const brevo   = require('../services/brevoService');
const meeting = require('../config/sessionMeeting');
/* ⚠️ Host from config, never a literal — gate_cutover_config enforces it. */
const siteUrl = require('../utils/siteUrl');

const TEAM = process.env.SESSIONS_NOTIFY_EMAIL || 'support@bathroomvanitiesoutlet.com';

/** Minutes after start, with nobody having marked it started, before the
 *  owner is told directly. Five is deliberate: long enough that a specialist
 *  running a minute late is not paged, short enough to still rescue it. */
const ESCALATE_AFTER_MIN = 5;

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const when = d => new Date(d).toLocaleString('en-US', {
  weekday: 'long', month: 'long', day: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York',
});

/* ── 1. 24-hour reminder ───────────────────────────────────────────────── */
async function remind24h() {
  const [rows] = await bvoPool.query(
    `SELECT * FROM appointments
      WHERE status = 'booked'
        AND remind_24h_at IS NULL
        AND starts_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 24 HOUR)`);

  let sent = 0;
  for (const a of rows) {
    /* Claim it first. If the UPDATE affects 0 rows another run already has it. */
    const [r] = await bvoPool.query(
      `UPDATE appointments SET remind_24h_at = NOW()
        WHERE id = ? AND remind_24h_at IS NULL`, [a.id]);
    if (!r.affectedRows) continue;

    const join = meeting.describe(a);
    await brevo.sendRaw(a.email,
      `Tomorrow: your design session`,
      `<p>Hi ${esc(a.name.split(' ')[0])},</p>
       <p>Just a note that your design session is <strong>${esc(when(a.starts_at))}</strong> (Eastern).</p>
       ${join.joinHtml}
       <p>If you haven't sent photos or measurements yet, replying to this with
          whatever you have makes the 45 minutes considerably more useful — it
          lets us pull real candidates before we speak.</p>
       <p>Need to move it? Call <a href="tel:+18777771948">(877) 777-1948</a>.</p>`,
      a.name).catch(e => console.error('[sessions] 24h mail', a.booking_ref, e.message));
    sent++;
  }
  return sent;
}

/* ── 2. 1-hour reminder, both sides ────────────────────────────────────── */
async function remind1h() {
  const [rows] = await bvoPool.query(
    `SELECT * FROM appointments
      WHERE status = 'booked'
        AND remind_1h_at IS NULL
        AND starts_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 70 MINUTE)`);

  let sent = 0;
  for (const a of rows) {
    const [r] = await bvoPool.query(
      `UPDATE appointments SET remind_1h_at = NOW()
        WHERE id = ? AND remind_1h_at IS NULL`, [a.id]);
    if (!r.affectedRows) continue;

    const join = meeting.describe(a);
    const t = new Date(a.starts_at).toLocaleTimeString('en-US',
      { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

    await brevo.sendRaw(a.email, `Your design session is at ${t}`,
      `<p>Hi ${esc(a.name.split(' ')[0])}, we're on in about an hour.</p>
       ${join.joinHtml}`, a.name)
      .catch(e => console.error('[sessions] 1h customer', a.booking_ref, e.message));

    /* The team copy matters as much as the customer's — it is the last
       prompt before the escalation would fire. */
    await brevo.sendRaw(TEAM, `In 1 hour: ${a.name} — ${t}`,
      `<p><strong>${esc(a.name)}</strong> at ${esc(t)} — ${esc(join.label)}${a.meeting_provider === 'phone' ? `, ${esc(a.phone)}` : ''}</p>
       <p><a href="${esc(siteUrl.url("/admin/sessions/" + a.booking_ref))}">Open the brief</a>
          — bathroom type, size, timeframe and any photos are there.</p>`, 'BVO Team')
      .catch(e => console.error('[sessions] 1h team', a.booking_ref, e.message));
    sent++;
  }
  return sent;
}

/* ── 3. THE DEAD-MAN SWITCH ────────────────────────────────────────────── */
async function escalate() {
  /* Still 'booked' — nobody pressed Start — and the start time has passed.
     status flips to 'started' when a specialist opens it in admin, so a
     session being handled never reaches here. */
  const [rows] = await bvoPool.query(
    `SELECT * FROM appointments
      WHERE status = 'booked'
        AND escalated_at IS NULL
        AND starts_at <= DATE_SUB(NOW(), INTERVAL ? MINUTE)
        AND starts_at >  DATE_SUB(NOW(), INTERVAL 1 DAY)`,
    [ESCALATE_AFTER_MIN]);

  let fired = 0;
  for (const a of rows) {
    const [r] = await bvoPool.query(
      `UPDATE appointments SET escalated_at = NOW()
        WHERE id = ? AND escalated_at IS NULL`, [a.id]);
    if (!r.affectedRows) continue;

    const join = meeting.describe(a);
    await brevo.sendRaw(TEAM,
      `⚠️ UNSTARTED SESSION — ${a.name}, ${ESCALATE_AFTER_MIN} min ago`,
      `<p style="font-size:1.1em"><strong>A design session has not been marked started.</strong></p>
       <table cellpadding="6">
         <tr><td><strong>Customer</strong></td><td>${esc(a.name)}</td></tr>
         <tr><td><strong>Was due</strong></td><td>${esc(when(a.starts_at))}</td></tr>
         <tr><td><strong>Reach them</strong></td><td>${esc(a.phone)} · ${esc(a.email)}</td></tr>
         <tr><td><strong>Format</strong></td><td>${esc(join.label)}</td></tr>
       </table>
       <p>If someone is already on the call, mark it started in admin and this
          stops. If nobody is, <strong>call now</strong> — a late call still
          recovers; silence does not.</p>
       <p><a href="${esc(siteUrl.url("/admin/sessions/" + a.booking_ref))}">Open in admin</a></p>`,
      'BVO Team').catch(e => console.error('[sessions] escalation', a.booking_ref, e.message));

    console.warn('[sessions] ESCALATED unstarted session', a.booking_ref, a.starts_at);
    fired++;
  }
  return fired;
}

/* ── 4. Retry confirmations the booking path failed to send ────────────── */
async function retryConfirmations() {
  const [rows] = await bvoPool.query(
    `SELECT * FROM appointments
      WHERE confirm_sent_at IS NULL
        AND status = 'booked'
        AND created_at > DATE_SUB(NOW(), INTERVAL 2 DAY)
      LIMIT 20`);
  let sent = 0;
  for (const a of rows) {
    const join = meeting.describe(a);
    const ok = await brevo.sendRaw(a.email, `Your design session — ${when(a.starts_at)}`,
      `<p>Hi ${esc(a.name.split(' ')[0])},</p>
       <p>Your design session is booked for <strong>${esc(when(a.starts_at))}</strong> (Eastern).</p>
       ${join.joinHtml}`, a.name).then(() => true).catch(() => false);
    if (ok) {
      await bvoPool.query(`UPDATE appointments SET confirm_sent_at = NOW() WHERE id = ?`, [a.id]);
      sent++;
    }
  }
  return sent;
}

/* Is the Google grant still alive? (task #466)
 *
 * WHY THIS LIVES IN THE CRON. sessionMeeting.provision() degrades to phone
 * rather than throwing, which is right for a booking but means a dead refresh
 * token produces silently phone-only sessions with nothing that looks like an
 * error. That is the exact shape of the JM ZIP64 outage, which ran for 23 days
 * because every failure exited 0. This is the loud version: one token refresh
 * per cron run, and a hard ERROR line when the grant dies.
 *
 * Costs one HTTP round trip. Skipped entirely when Meet is not configured, so
 * it is silent on a server that never had credentials. */
async function checkMeetCredentials() {
  const gcal = require('../services/googleCalendar');
  if (!gcal.isConfigured()) return 'not-configured';
  const h = await gcal.healthCheck();
  if (!h.ok) {
    console.error('[sessions] ERROR Google Meet credentials are DEAD — '
      + 'every new booking is silently falling back to phone. ' + h.reason);
  }
  return h.ok ? 'ok' : 'DEAD';
}

async function run() {
  const out = { confirms: 0, r24: 0, r1: 0, escalations: 0, meet: 'unknown' };
  /* Independently guarded: one failing step must not stop the escalation,
     which is the step that matters most. */
  try { out.confirms    = await retryConfirmations(); } catch (e) { console.error('[sessions] confirms', e.message); }
  try { out.r24         = await remind24h();          } catch (e) { console.error('[sessions] 24h', e.message); }
  try { out.r1          = await remind1h();           } catch (e) { console.error('[sessions] 1h', e.message); }
  try { out.escalations = await escalate();           } catch (e) { console.error('[sessions] escalate', e.message); }
  try { out.meet        = await checkMeetCredentials(); } catch (e) { console.error('[sessions] meet-health', e.message); }
  return out;
}

module.exports = { run, remind24h, remind1h, escalate, retryConfirmations,
                   checkMeetCredentials, ESCALATE_AFTER_MIN };

if (require.main === module) {
  run()
    .then(r => { console.log('[sessions]', JSON.stringify(r)); process.exit(0); })
    .catch(e => { console.error('[sessions] fatal', e); process.exit(1); });
}
