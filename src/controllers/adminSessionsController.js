'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * adminSessionsController.js — the team's view of design sessions.
 *
 * Mounted BELOW requireAdmin in routes/admin.js. That is what makes the photo
 * route safe: the files live outside public/ and the only way to read one is
 * through an authenticated request that passes the filename through
 * sessionUploads.resolveStored().
 * ─────────────────────────────────────────────────────────────────────────── */

const fs = require('fs');
const { bvoPool } = require('../config/database');
const slots   = require('../config/sessionSlots');
const meeting = require('../config/sessionMeeting');
const uploads = require('../utils/sessionUploads');
const { sessionInvite } = require('../utils/ics');
const { takeFlash }     = require('../utils/flash');

/* ── GET /admin/sessions ────────────────────────────────────────────────── */
exports.list = async (req, res, next) => {
  try {
    /* ⚠️ ORDERED BY HOW LIVE THE BUYER IS, NOT BY DATE. timeframe '2-4w' is
       someone buying this month; 'later' is a browser. Sorting by starts_at
       alone buries the former behind the latter. Upcoming first, then the
       hottest timeframe, then soonest. */
    const [rows] = await bvoPool.query(
      `SELECT *,
              CASE timeframe WHEN '2-4w' THEN 0 WHEN '4-6w' THEN 1
                             WHEN '6-8w' THEN 2 ELSE 3 END AS tf_rank
         FROM appointments
        WHERE created_at > DATE_SUB(NOW(), INTERVAL 120 DAY)
        ORDER BY (status = 'booked' AND starts_at >= NOW()) DESC,
                 tf_rank ASC,
                 starts_at ASC
        LIMIT 300`);

    const [[stats]] = await bvoPool.query(
      `SELECT
         SUM(status='booked'  AND starts_at >= NOW()) AS upcoming,
         SUM(status='booked'  AND starts_at <  NOW()) AS overdue,
         SUM(escalated_at IS NOT NULL AND status='booked') AS escalated,
         SUM(status='completed') AS completed,
         SUM(status='no_show')   AS no_shows
       FROM appointments`);

    res.render('pages/admin/sessions', {
      pageTitle: 'Design Sessions',
      rows, stats,
      labels: {
        bathroom: slots.BATHROOM_TYPES,
        size:     slots.APPROX_SIZES,
        timeframe: slots.TIMEFRAMES,
      },
      describe: meeting.describe,
      /* Read-and-clear BEFORE render. Clearing afterwards leaves the flash
         alive if the render never completes, which is how "Theme settings
         saved." followed an admin from the Theme Editor onto an unrelated
         session page on 2026-12-26. */
      flash: takeFlash(req),
    });
  } catch (err) { next(err); }
};

/* ── GET /admin/sessions/:ref ───────────────────────────────────────────── */
exports.detail = async (req, res, next) => {
  try {
    const [rows] = await bvoPool.query(
      `SELECT * FROM appointments WHERE booking_ref = ? LIMIT 1`, [req.params.ref]);
    const appt = rows[0];
    if (!appt) return res.status(404).render('pages/404', { pageTitle: '404' });

    let photos = [];
    try { photos = appt.photo_paths ? (typeof appt.photo_paths === 'string'
      ? JSON.parse(appt.photo_paths) : appt.photo_paths) : []; } catch (_e) { photos = []; }

    res.render('pages/admin/session-detail', {
      pageTitle: `Session — ${appt.name}`,
      appt, photos,
      join: meeting.describe(appt),
      labels: {
        bathroom:  slots.BATHROOM_TYPES[appt.bathroom_type] || null,
        size:      slots.APPROX_SIZES[appt.approx_size]     || null,
        timeframe: slots.TIMEFRAMES[appt.timeframe]         || null,
      },
      flash: takeFlash(req),
    });
  } catch (err) { next(err); }
};

/* ── POST /admin/sessions/:ref/status ───────────────────────────────────── */
exports.setStatus = async (req, res, next) => {
  try {
    const want = String(req.body.status || '');
    if (!slots.STATUSES.includes(want)) {
      if (req.session) req.session.flash = { type: 'error', msg: 'Unknown status.' };
      return res.redirect('/admin/sessions');
    }

    /* ⚠️ MARKING 'started' IS WHAT DISARMS THE DEAD-MAN SWITCH. The escalation
       in jobs/sessionReminders.js fires on rows still 'booked' five minutes
       after their start time. If this write ever stops happening, the team
       gets paged for every session they actually ran — which trains them to
       ignore the alert, which is worse than having no alert. */
    const stamps = {
      started:   'started_at = NOW()',
      completed: 'completed_at = NOW()',
      cancelled: 'cancelled_at = NOW()',
    };
    const extra = stamps[want] ? `, ${stamps[want]}` : '';

    await bvoPool.query(
      `UPDATE appointments
          SET status = ?, assigned_to = COALESCE(NULLIF(?, ''), assigned_to)${extra}
        WHERE booking_ref = ?`,
      [want, String(req.body.assigned_to || '').slice(0, 80), req.params.ref]);

    if (req.session) req.session.flash = { type: 'ok', msg: `Marked ${want}.` };
    return res.redirect(`/admin/sessions/${encodeURIComponent(req.params.ref)}`);
  } catch (err) { next(err); }
};

/* ── GET /admin/sessions/:ref/photo/:name ───────────────────────────────── */
exports.photo = async (req, res, next) => {
  try {
    /* ⚠️ TWO CHECKS, BOTH NECESSARY. resolveStored refuses any name that is
       not a generated one, which is the traversal defence. The ownership check
       stops an admin-authenticated request reading a file belonging to a
       different booking by guessing — low stakes, but free to prevent. */
    const file = uploads.resolveStored(req.params.name);
    if (!file) return res.status(400).end();

    const [rows] = await bvoPool.query(
      `SELECT photo_paths FROM appointments WHERE booking_ref = ? LIMIT 1`, [req.params.ref]);
    if (!rows[0]) return res.status(404).end();

    let owned = [];
    try { owned = typeof rows[0].photo_paths === 'string'
      ? JSON.parse(rows[0].photo_paths) : (rows[0].photo_paths || []); } catch (_e) { owned = []; }
    if (!owned.includes(req.params.name)) return res.status(404).end();

    if (!fs.existsSync(file)) return res.status(404).end();

    /* Explicit type + nosniff: everything written here is a sharp-produced
       WebP, and saying so stops a browser guessing otherwise. */
    res.set('Content-Type', 'image/webp');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'private, max-age=600');
    return fs.createReadStream(file).pipe(res);
  } catch (err) { next(err); }
};

/* ── GET /admin/sessions/:ref/invite.ics ────────────────────────────────── */
exports.invite = async (req, res, next) => {
  try {
    const [rows] = await bvoPool.query(
      `SELECT * FROM appointments WHERE booking_ref = ? LIMIT 1`, [req.params.ref]);
    if (!rows[0]) return res.status(404).end();
    const a = rows[0];
    const body = sessionInvite({ ...a, joinLine: meeting.describe(a).joinLine });
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="bvo-session-${a.booking_ref}.ics"`);
    return res.send(body);
  } catch (err) { next(err); }
};
