'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * flash.js — read a one-shot flash message and clear it in the same step.
 *
 * WHY THIS EXISTS (2026-12-26)
 * Every controller did this by hand:
 *
 *     res.render(view, { flash: req.session.flash || null, ... });
 *     delete req.session.flash;          // <- AFTER the render call
 *
 * The clear sits after res.render(), so the message survives any path where
 * the render does not complete normally — a template error, an early return,
 * a response aborted by the client. "Theme settings saved." then followed an
 * admin off the Theme Editor and reappeared on an unrelated design-session
 * page, which is how this was noticed.
 *
 * takeFlash() reads and clears in one call, before anything can go wrong, so
 * a flash is consumed exactly once by construction rather than by discipline.
 * ─────────────────────────────────────────────────────────────────────────── */

/**
 * Return the pending flash (or null) and remove it from the session.
 * Safe to call when there is no session at all.
 */
function takeFlash(req) {
  if (!req || !req.session || !req.session.flash) return null;
  const flash = req.session.flash;
  delete req.session.flash;
  return flash;
}

module.exports = { takeFlash };
