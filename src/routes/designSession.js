'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * designSession.js — public routes for the complimentary design session.
 *
 * ⚠️ MIDDLEWARE ORDER IN THE POST IS LOad-BEARING. Three things must happen in
 * exactly this sequence, and each has a known failure mode if moved:
 *
 *   1. rateLimit   — before anything parses a body, so a flood costs no work
 *   2. multer      — populates req.body from the multipart form
 *   3. requireCsrf — can only now SEE _csrf, because it lives in that body
 *
 * Moving requireCsrf above multer reproduces the exact defect that made
 * /trade/apply return "Invalid CSRF token" to every applicant: the global
 * guard cannot read _csrf out of an unparsed multipart body. See the comment
 * block in src/routes/trade.js, which is the same lesson written down once
 * already.
 * ─────────────────────────────────────────────────────────────────────────── */

const express   = require('express');
const rateLimit = require('express-rate-limit');
const router    = express.Router();

const sessions = require('../controllers/sessionsController');
const { requireCsrf } = require('../middleware/csrf');

/** ⚠️ TIGHTER THAN THE STOREFRONT LIMITER, DELIBERATELY. This endpoint writes
 *  rows, sends two emails and runs image processing per request — it is the
 *  most expensive public POST on the site. Ten an hour per IP is generous
 *  against an expected 2-6 bookings a WEEK, and still stops a script dead.
 *
 *  skipSuccessfulRequests is NOT set here, unlike authLimiter: a successful
 *  booking is exactly what an abuser wants to repeat. */
const bookingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many booking attempts from this address. Please call (877) 777-1948.',
});

router.get('/', sessions.bookingPage);
router.get('/thanks', sessions.thanks);

router.post('/',
  bookingLimiter,
  /* multer errors caught here rather than reaching the generic handler: an
     oversized or rejected file is a customer mistake, not a 500, and the
     generic handler would echo multer's message onto the page. */
  (req, res, next) => sessions.uploadMiddleware(req, res, (err) => {
    if (!err) return next();
    if (req.session) {
      req.session.flash = {
        type: 'error',
        msg: /File too large/i.test(err.message)
          ? 'One of those photos is over 10MB. Please pick a smaller one.'
          : /LIMIT_FILE_COUNT|too many files/i.test(err.message)
            ? 'Please choose up to 6 photos.'
            : 'Those photos could not be accepted. Try again, or book without them.',
      };
    }
    return res.redirect('/design-session');
  }),
  requireCsrf,          // ⚠️ AFTER multer. NEVER BEFORE. See the header.
  sessions.submit);

module.exports = router;
