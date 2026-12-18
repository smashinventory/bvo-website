'use strict';

const crypto         = require('crypto');
const REV_COUNTED = require('../config/revenue').predicates('').IS_COUNTED;
const bcrypt         = require('bcryptjs');
const sessionIdentities = require('../utils/sessionIdentities');
const { bvoPool }   = require('../config/database');
const Product        = require('../models/Product');
const Category       = require('../models/Category');
const themeSettings  = require('../services/themeSettings');
const rflposSync     = require('../services/rflposSync');
const syncSettings   = require('../services/syncSettings');
const { normalize: normalizeColor } = require('../config/colorFamilies');
const saleDiscount   = require('../config/saleDiscount');
/* (model, brand) identity — see src/utils/modelKey.js */
const { modelKey }   = require('../utils/modelKey');
/* Shared search-box behaviour — see src/utils/searchQuery.js */
const { buildSearch, productSearch } = require('../utils/searchQuery');
const path           = require('path');
const fs             = require('fs');
const multer         = require('multer');
const { applyProductSeoDefaults, applyGmcDefaults } = require('../utils/seoDefaults');

/* ── Allowed-extension whitelists ────────────────────────────── */
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const ALLOWED_DOC_EXTS   = new Set(['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png']);
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

/* ── Magic-byte signatures for image types ───────────────────── */
const _IMG_MAGIC = {
  '.jpg':  [0xFF, 0xD8, 0xFF],
  '.jpeg': [0xFF, 0xD8, 0xFF],
  '.png':  [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
  '.gif':  [0x47, 0x49, 0x46, 0x38],  // GIF8
  '.webp': [0x52, 0x49, 0x46, 0x46],  // RIFF (WebP container)
};

/**
 * Read the first 8 bytes of an uploaded image and verify they match
 * the expected magic signature for the file's extension.
 * Returns true if valid, false if the file should be rejected.
 */
function _imageMagicOk(file) {
  try {
    const ext = path.extname(file.filename).toLowerCase();
    const sig = _IMG_MAGIC[ext];
    if (!sig) return false;
    const buf = Buffer.alloc(8);
    const fd  = fs.openSync(file.path, 'r');
    fs.readSync(fd, buf, 0, 8, 0);
    fs.closeSync(fd);
    return sig.every((b, i) => buf[i] === b);
  } catch {
    return false;
  }
}

/* ── Multer — image uploads ──────────────────────────────────── */
const _storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = process.env.UPLOADS_IMG_PATH
      || path.join(__dirname, '../../public/images/uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-z0-9]/gi, '-').toLowerCase();
    cb(null, `${base}-${Date.now()}${ext}`);
  },
});
const _upload = multer({
  storage: _storage,
  limits:  { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext))
      return cb(new Error('Only JPEG, PNG, GIF, or WebP images are allowed'), false);
    if (!/^image\//i.test(file.mimetype))
      return cb(new Error('Only image files are allowed'), false);
    cb(null, true);
  },
});

/* ── Multer — document / PDF uploads ────────────────────────── */
const _docStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = process.env.UPLOADS_IMG_PATH
      || path.join(__dirname, '../../public/docs/uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-z0-9]/gi, '-').toLowerCase();
    cb(null, `${base}-${Date.now()}${ext}`);
  },
});
const _docUpload = multer({
  storage: _docStorage,
  limits:  { fileSize: 25 * 1024 * 1024 }, // 25 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_DOC_EXTS.has(ext))
      return cb(new Error('Only PDF, Word, or image files are allowed'), false);
    const mimeOk = /^application\/pdf$|^application\/msword|^application\/vnd\.openxmlformats|^image\//i.test(file.mimetype);
    if (!mimeOk) return cb(new Error('Only PDF, Word doc, or image files are allowed'), false);
    cb(null, true);
  },
});

/* ── Multer — video uploads ──────────────────────────────────── */
const _videoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = process.env.UPLOADS_IMG_PATH
      || path.join(__dirname, '../../public/images/uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-z0-9]/gi, '-').toLowerCase();
    cb(null, `${base}-${Date.now()}${ext}`);
  },
});
const _videoUpload = multer({
  storage: _videoStorage,
  limits:  { fileSize: 500 * 1024 * 1024 }, // 500 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext))
      return cb(new Error('Only MP4, WebM, or MOV video files are allowed'), false);
    if (!/^video\//i.test(file.mimetype) && !/^image\//i.test(file.mimetype))
      return cb(new Error('Only video or image files are allowed'), false);
    cb(null, true);
  },
});

exports.uploadVideoMiddleware = (req, res, next) => {
  _videoUpload.single('video')(req, res, (err) => {
    if (err) {
      console.error('[Video Upload] multer error:', err.message);
      return res.status(400).json({ error: err.message });
    }
    next();
  });
};

exports.uploadVideo = (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const url = `/images/uploads/${req.file.filename}`;
  res.json({ url });
};

/* ── helpers ────────────────────────────────────────────────────── */
const LAYOUT = { layout: 'layouts/admin' };

/* ── Image URL columns image_2_url … image_30_url (29 total) ─── */
const IMG_URL_COLS = Array.from({ length: 29 }, (_, i) => `image_${i + 2}_url`);

/* Was `.catch(() => [])` / `.catch(() => null)` — every DB error swallowed
   with no log and no signal. See src/db/query.js.

   mustQuery/mustAffect THROW. Use them for anything whose success is
   reported back to the operator: this file had two handlers that swallowed
   a write and then flashed "success" regardless. */
const { safeQuery, safeQueryOne, mustQuery, mustAffect } =
  require('../db/query')('admin');

/* ════════════════════════════════════════════════════════════════
   AUTH
   ════════════════════════════════════════════════════════════════ */

/* ── ADMIN LOGIN LOCKOUT ──────────────────────────────────────────
   WHY THIS EXISTS. Until 2026-11-22 the ONLY thing standing between
   this login and unlimited password guessing was express-rate-limit
   (adminAuthLimiter, 5 per 15 min). On 2026-11-18 Hostinger flagged
   GHSA-cppf-2hm6-mrvm against that package: a prototype-pollution
   path makes the request counter return an INHERITED value, so it
   never crosses the threshold. The limiter does not crash and does
   not warn — it keeps returning 200 while silently no longer
   counting. Brute-force protection that fails open and quiet is the
   worst failure shape there is.

   So the control that actually matters does not live in an npm
   package any more. It lives here, in ~40 lines we own.
   adminAuthLimiter STAYS — this sits underneath it, not instead.

   ⚠️ IN MEMORY ON PURPOSE, AND THAT IS NOT LAZINESS.
   A database-backed counter puts a query in the login path, which
   invents a failure mode that does not exist today: when the query
   errors you must either fail OPEN (no protection, silently — the
   exact bug we are fixing) or fail CLOSED (the owner is locked out
   of their own admin by a DB hiccup, on a live store). A Map has
   neither. The cost is that the counter resets on restart, and that
   cost is approximately zero: an attacker cannot cause a restart.
   Deploys can, but a deploy is the owner's own action.

   ⚠️ KEYED ON IP, NOT ON THE ACCOUNT, DELIBERATELY.
   Keying on the username would also blunt a distributed attack, but
   it hands any stranger a way to lock the owner out of their own
   admin from anywhere, for free. There is ONE admin account here, and
   bcrypt already makes each guess expensive, so a botnet is a slow
   attack to begin with. Denying the owner their store to slow it
   down further is a bad trade. If that ever changes, add a SECOND
   global ceiling — do not re-key this one.

   ⚠️ NOT LOGGED TO site_events. That table feeds the customer
   analytics dashboards; admin auth noise would corrupt them. The
   runtime log is the right destination for this. */
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_MS           = 15 * 60 * 1000;

/* key: req.ip -> { fails, lockedUntil } */
const _loginAttempts = new Map();

/* Drop entries nobody has touched inside a full window, so a long
   attack from rotating IPs cannot grow this Map without bound. An
   entry is only interesting while it is either counting toward a
   lock or serving one. */
function _pruneAttempts(now) {
  for (const [key, rec] of _loginAttempts) {
    if (now - rec.seen > LOCKOUT_MS) _loginAttempts.delete(key);
  }
}

/* Returns 0 when not locked, else MILLISECONDS remaining. */
function _lockRemaining(key, now = Date.now()) {
  const rec = _loginAttempts.get(key);
  if (!rec || !rec.lockedUntil) return 0;
  if (rec.lockedUntil <= now) {
    /* Window served. Clear the whole record rather than just the
       lock — otherwise fails stays at 5 and the very next wrong
       guess re-locks instantly, turning a 15-minute penalty into a
       permanent one. */
    _loginAttempts.delete(key);
    return 0;
  }
  return rec.lockedUntil - now;
}

function _registerFailure(key, now = Date.now()) {
  _pruneAttempts(now);
  const rec = _loginAttempts.get(key) || { fails: 0, lockedUntil: 0, seen: now };
  rec.fails += 1;
  rec.seen   = now;
  if (rec.fails >= LOCKOUT_MAX_ATTEMPTS) rec.lockedUntil = now + LOCKOUT_MS;
  _loginAttempts.set(key, rec);
  return rec;
}

function _clearFailures(key) {
  _loginAttempts.delete(key);
}

/* Test seam for gate_admin_lockout.js, which has to EXECUTE this
   rather than grep for it — a lockout nobody has watched engage is
   decoration. Named with the __ prefix siteEvents.js established, to
   mark it as a seam and not an API. `now` is injectable so the gate
   can prove the window EXPIRES without sleeping 15 real minutes. */
exports.__lockoutInternals = {
  MAX: LOCKOUT_MAX_ATTEMPTS,
  MS:  LOCKOUT_MS,
  lockRemaining:   _lockRemaining,
  registerFailure: _registerFailure,
  clearFailures:   _clearFailures,
  reset: () => _loginAttempts.clear(),
  size:  () => _loginAttempts.size,
};

/* GET /admin/login */
exports.loginPage = (req, res) => {
  if (req.session?.isAdmin) return res.redirect('/admin');
  // Force the session to be saved so the session cookie is set before the POST.
  // With saveUninitialized:false an unmodified new session is never persisted,
  // meaning GET and POST receive different session IDs → CSRF mismatch.
  req.session._csrfInit = 1;
  res.render('pages/admin/login', {
    ...LAYOUT,
    pageTitle: 'Admin Login',
    activePage: '',
    error: null,
    flash: null,
  });
};

/* POST /admin/login */
exports.login = async (req, res) => {
  const { username, password } = req.body;

  /* ⚠️ CHECKED FIRST, BEFORE bcrypt.compare. A locked IP must never
     reach the hash — that is the whole point: bcrypt is the expensive
     step, and letting a locked attacker spend our CPU on it would
     hand them a cheap denial-of-service on top of the guessing. */
  const _ipKey = req.ip || 'unknown';
  const _lockMs = _lockRemaining(_ipKey);
  if (_lockMs > 0) {
    const mins = Math.ceil(_lockMs / 60000);
    console.warn(`[admin/login] LOCKED OUT ip=${_ipKey} ${mins}m remaining`);
    return res.status(429).render('pages/admin/login', {
      ...LAYOUT,
      pageTitle: 'Admin Login',
      activePage: '',
      /* Says "lockout", not "wrong password" — on purpose. The owner
         has to be able to tell these apart or they will spend the
         window convinced their password is broken. It leaks nothing:
         whoever is locked out already knows they failed. */
      error: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
      flash: null,
    });
  }

  const validUser = process.env.ADMIN_USER;
  // ADMIN_PW_B64: bcrypt hash stored as base64 to survive shell $ interpolation in env vars.
  // Decode back to the raw bcrypt hash string before comparing.
  const passHash  = process.env.ADMIN_PW_B64
    ? Buffer.from(process.env.ADMIN_PW_B64, 'base64').toString()
    : '';

  // Timing-safe username comparison — prevents timing-based enumeration.
  // Buffers must be equal length for timingSafeEqual; length difference alone
  // would short-circuit, so we only call it when lengths match.
  const uBuf      = Buffer.from(username  || '');
  const vuBuf     = Buffer.from(validUser || '');
  const userMatch = uBuf.length === vuBuf.length && crypto.timingSafeEqual(uBuf, vuBuf);

  // bcrypt.compare is inherently constant-time for the hash comparison.
  // Always call it (even on user mismatch) to avoid timing side-channels.
  const passMatch = passHash ? await bcrypt.compare(password || '', passHash) : false;

  if (userMatch && passMatch) {
    /* A good password wipes the slate. Without this, four typos
       followed by a correct login would leave the counter at 4 and
       lock the owner out on their next single typo, an hour later. */
    _clearFailures(_ipKey);

    /* Regenerate session ID to prevent session fixation — CARRYING the
       customer identity and the anonymous state across.

       Until 2026-11-28 this was a bare regenerate(), which wiped the
       customer session AND THE CART of whoever's browser this is
       (OPEN_ITEMS #377). Invisible: no error, you simply find the
       storefront signed out and the basket empty after logging into
       admin. accountController's sign-in had the mirror-image bug.

       The list lives in src/utils/sessionIdentities.js — read it before
       adding a key. The session id still changes, so the fixation
       defence this call exists for is unchanged. */
    sessionIdentities
      .regenerateKeeping(req.session, [
        ...sessionIdentities.ANON_KEYS,
        ...sessionIdentities.CUSTOMER_KEYS,
      ])
      .then(() => {
      req.session.isAdmin = true;

      /* ⚠️ THE AUDIT TRAIL'S ACTOR. Read in 17 places across
         ordersController, shippingController, tradeController and
         customerOutreachController — and until 2026-10-24, written in
         NONE of them. Every audit row in the system recorded the literal
         string 'admin'.

         It was invisible because `req.session?.adminUser || 'admin'`
         fails open to a plausible-looking value, and because there is
         exactly one admin account (ADMIN_USER), which made 'admin'
         accidentally accurate. The day the "Admin Users" feature ships,
         every row would silently keep saying 'admin'.

         A STRING, NOT AN OBJECT, and that is load-bearing: the 15 reads
         outside tradeController interpolate this value straight into a
         DB column, so an object would store '[object Object]'.
         tradeController used to read `.email` off it and was corrected to
         match in the same commit. gate_admin_actor.js holds the shape. */
      req.session.adminUser = validUser;

      res.redirect('/admin');
      })
      .catch((err) => {
        console.error('[admin/login] session.regenerate error:', err);
        res.redirect('/admin/login');
      });
    return;
  }

  const _rec = _registerFailure(_ipKey);
  if (_rec.lockedUntil) {
    console.warn(`[admin/login] ${_rec.fails} failures — ip=${_ipKey} locked for ${LOCKOUT_MS / 60000}m`);
  }

  /* ⚠️ BYTE-IDENTICAL to what this said before the lockout existed.
     Not "4 attempts remaining", not a different message once the
     username happens to be right. The attempt count is already in
     the runtime log, where the owner can see it and an attacker
     cannot. */
  res.render('pages/admin/login', {
    ...LAYOUT,
    pageTitle: 'Admin Login',
    activePage: '',
    error: 'Invalid username or password.',
    flash: null,
  });
};

/* POST /admin/logout */
exports.logout = async (req, res) => {
  /* Drops the ADMIN identity only. When no customer session is present in
     this browser this destroys the whole session exactly as it always did,
     so the ordinary case is unchanged; when one IS present it survives,
     along with the cart. Either way the session id is replaced, so the old
     one cannot be reused — which is what the destroy() here was for. */
  await sessionIdentities.signOutIdentity(req.session, 'admin');
  res.redirect('/admin/login');
};

/* ════════════════════════════════════════════════════════════════
   DASHBOARD
   ════════════════════════════════════════════════════════════════ */

exports.dashboard = async (req, res, next) => {
  try {
    const [
      totalProductsRow,
      activeProductsRow,
      totalOrdersRow,
      ordersToday,
      revenueRow,
      totalCustomersRow,
      recentOrders,
    ] = await Promise.all([
      safeQueryOne('SELECT COUNT(*) AS n FROM products'),
      safeQueryOne('SELECT COUNT(*) AS n FROM products WHERE is_active = 1'),
      /* Drafts and pending rows are not orders. A draft is a checkout in
         progress; a pending row has a Stripe session open and may never be
         paid. Counting either inflated Orders Today and, worse, Revenue
         This Month - which read $33,707.88 on 2026-09-25 against zero
         captured payments.

         Drafts carry status='pending' (the ENUM has no 'draft' member) and
         payment_status='draft', so the pending exclusion already catches
         them. 'draft' is listed anyway: harmless, and it stays correct if
         the ENUM ever gains the member. */
      safeQueryOne("SELECT COUNT(*) AS n FROM orders WHERE status NOT IN ('draft','pending')"),
      safeQueryOne("SELECT COUNT(*) AS n FROM orders WHERE DATE(created_at) = CURDATE() AND status NOT IN ('draft','pending')"),
      /* ⚠️ MONTH REVENUE ON THE ADMIN HOME TILE.
         The old filter was status NOT IN ('draft','pending') — which reads
         the ORDER status, not the PAYMENT status. An abandoned checkout
         can sit at status='pending' and was excluded by luck rather than
         by rule, while an authorized-but-uncaptured order counted as money
         in the bank. Capture-gated now, shared with every other dashboard.
         See src/config/revenue.js. */
      safeQueryOne(`SELECT COALESCE(SUM(total),0) AS rev FROM orders
                     WHERE ${REV_COUNTED}
                       AND MONTH(created_at)=MONTH(CURDATE())
                       AND YEAR(created_at)=YEAR(CURDATE())`),
      safeQueryOne('SELECT COUNT(*) AS n FROM customers'),
      /* Name priority: registered customer, then the name captured on the
         order itself, then the email. Guest checkouts have no customers row,
         so joining customers alone rendered every one of them as "Guest"
         even though Stripe had supplied a name and the webhook had stored
         it in ship_first_name/ship_last_name. NULLIF collapses the
         ' ' a CONCAT of two NULLs produces. */
      safeQuery(`SELECT o.id, o.order_number, o.status, o.total, o.created_at,
                        COALESCE(
                          NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                          NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                          o.guest_email
                        ) AS customer_name
                   FROM orders o
                   LEFT JOIN customers c ON c.id = o.customer_id
                  WHERE o.status NOT IN ('draft','pending')
                  ORDER BY o.created_at DESC LIMIT 8`),
    ]);

    const stats = {
      totalProducts:   totalProductsRow?.n   ?? 0,
      activeProducts:  activeProductsRow?.n  ?? 0,
      totalOrders:     totalOrdersRow?.n     ?? 0,
      ordersToday:     ordersToday?.n        ?? 0,
      revenueMonth:    parseFloat(revenueRow?.rev ?? 0),
      totalCustomers:  totalCustomersRow?.n  ?? 0,
    };

    res.render('pages/admin/dashboard', {
      ...LAYOUT,
      pageTitle: 'Dashboard | BVO Admin',
      activePage: 'dashboard',
      flash: null,
      stats,
      recentOrders,
    });
  } catch (err) { next(err); }
};

/* ════════════════════════════════════════════════════════════════
   PRODUCTS
   ════════════════════════════════════════════════════════════════ */

const PER_PAGE = 20;

exports.productList = async (req, res, next) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page) || 1);
    const offset = (page - 1) * PER_PAGE;

    // ── Parse filter params ──────────────────────────────────────────
    const search     = (req.query.q || '').trim();
    const fCategory  = req.query.category_id ? parseInt(req.query.category_id) : null;
    const fBrands    = [].concat(req.query.brand  || []).filter(Boolean);
    const fIsActive  = (req.query.is_active !== undefined && req.query.is_active !== '')
                         ? parseInt(req.query.is_active) : null;
    const fStatus    = (req.query.status || '').trim() || null;
    const fSource    = (req.query.source_flag || '').trim() || null;
    const fPriceMin  = req.query.price_min ? parseFloat(req.query.price_min) : null;
    const fPriceMax  = req.query.price_max ? parseFloat(req.query.price_max) : null;
    const fInStock   = req.query.in_stock === '1';
    // Searching defaults to best-match; browsing defaults to newest.
    const sort       = req.query.sort || (search ? 'relevance' : 'newest');

    // ── Build WHERE clause ───────────────────────────────────────────
    const clauses = [];
    const qParams = [];

    /* Word-by-word matching + relevance — see src/utils/searchQuery.js.
       Was a single `%${search}%`, so the whole typed string had to appear
       verbatim and in order: "Brittany white" found nothing, because the
       product is 'Brittany 36" Single Vanity in Bright White' and the two
       words sit 20 characters apart. */
    /* Columns and weights come from PRODUCT_SEARCH so this bar and the
       storefront cannot rank differently — see src/utils/searchQuery.js.
       Only the boost is local: this query JOINs inventory, so it can
       favour in-stock rows. Tiebreaker, not a filter — a zero-stock
       product still appears, just lower. */
    const searchQ = productSearch(search, {
      boosts: [{ expr: 'COALESCE(i.qty_on_hand, 0) > 0', points: 2 }],
    });
    if (searchQ.active) {
      clauses.push(searchQ.sql);
      qParams.push(...searchQ.params);
    }
    if (fCategory !== null) {
      clauses.push('p.category_id = ?');
      qParams.push(fCategory);
    }
    if (fBrands.length) {
      clauses.push(`p.brand IN (${fBrands.map(() => '?').join(',')})`);
      qParams.push(...fBrands);
    }
    if (fIsActive !== null) {
      clauses.push('p.is_active = ?');
      qParams.push(fIsActive);
    }
    if (fStatus) {
      clauses.push('p.status = ?');
      qParams.push(fStatus);
    }
    if (fSource) {
      clauses.push('p.source_flag = ?');
      qParams.push(fSource);
    }
    if (fPriceMin !== null) {
      clauses.push('p.price >= ?');
      qParams.push(fPriceMin);
    }
    if (fPriceMax !== null) {
      clauses.push('p.price <= ?');
      qParams.push(fPriceMax);
    }
    if (fInStock) {
      clauses.push('(COALESCE(i.qty_on_hand, 0) > 0 OR COALESCE(i.allow_backorder, 0) = 1)');
    }

    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';

    // Sort
    const sortMap = {
      relevance:  'relevance DESC, p.id DESC',
      newest:     'p.id DESC',
      name_asc:   'p.name ASC',
      name_desc:  'p.name DESC',
      price_asc:  'p.price ASC',
      price_desc: 'p.price DESC',
      brand:      'p.brand ASC, p.name ASC',
      sku:        'p.sku ASC',
    };
    /* 'relevance' is a REAL option in the sort dropdown, not an inferred
       default. The previous attempt inferred it from req.query.sort being
       absent — but products.ejs resubmits the current sort in a hidden
       field on every search, so the param was never absent, relevance
       never applied, and a Pecan vanity sat at the top of a "white"
       search. Relevance is only selectable while a query exists; without
       one every row scores 0 and the order would be meaningless. */
    const orderBy = (sort === 'relevance' && !searchQ.active)
      ? 'p.id DESC'
      : (sortMap[sort] || 'p.id DESC');

    // Count + data
    const countRow = await safeQueryOne(
      `SELECT COUNT(*) AS n FROM products p LEFT JOIN inventory i ON i.product_id=p.id ${where}`,
      qParams
    );
    const total = countRow?.n ?? 0;
    const pages = Math.ceil(total / PER_PAGE) || 1;

    /* PARAM ORDER: score placeholders sit in the SELECT list, so they bind
       BEFORE the WHERE ones. Swapping these two spreads throws nothing and
       returns nothing useful — the counts still match. Gated in the push
       script by executing the query shape, not by grepping for it. */
    const products = await safeQuery(
      `SELECT p.id, p.name, p.slug, p.sku, p.vendor_sku, p.brand, p.price, p.compare_price,
              p.is_active, p.source_flag, p.status, p.product_type,
              COALESCE(i.qty_on_hand, 0) AS qty_on_hand,
              c.name AS category_name,
              ${searchQ.score} AS relevance,
              (SELECT url FROM product_images WHERE product_id=p.id
               ORDER BY is_primary DESC, sort_order ASC LIMIT 1) AS thumb
       FROM products p
       LEFT JOIN categories c  ON c.id = p.category_id
       LEFT JOIN inventory  i  ON i.product_id = p.id
       ${where}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [...searchQ.scoreParams, ...qParams, PER_PAGE, offset]
    );

    // Pre-fetch data for filter sidebar
    const [categories, brandRows] = await Promise.all([
      Category.findAll(),
      safeQuery('SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL ORDER BY brand'),
    ]);
    const allBrands = brandRows.map(r => r.brand).filter(Boolean);

    const filters = {
      q: search, category_id: fCategory, brands: fBrands,
      is_active: fIsActive, status: fStatus, source_flag: fSource,
      price_min: fPriceMin, price_max: fPriceMax, in_stock: fInStock, sort,
    };
    const hasFilters = !!(search || fCategory || fBrands.length || fIsActive !== null ||
                         fStatus || fSource || fPriceMin || fPriceMax || fInStock);

    res.render('pages/admin/products', {
      ...LAYOUT,
      pageTitle: 'Products | BVO Admin',
      activePage: 'products',
      flash:     req.session.flash || null,
      products,
      categories,
      allBrands,
      filters,
      hasFilters,
      total,
      page,
      pages,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

exports.productNew = async (req, res, next) => {
  try {
    const categories = await Category.findAll();
    res.render('pages/admin/product-edit', {
      ...LAYOUT,
      pageTitle:    'Add Product | BVO Admin',
      activePage:   'products',
      flash:        req.session.flash || null,
      product:      null,
      categories,
      productImages: [],
      productAttrs:  [],
      productDocs:   [],
      isNew: true,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

exports.productEdit = async (req, res, next) => {
  try {
    const product = await safeQueryOne(
      'SELECT * FROM products WHERE id = ?', [req.params.id]
    );
    if (!product) return res.redirect('/admin/products');

    const [categories, productImages, productAttrs, inventoryRow, productDocs, productVideos] = await Promise.all([
      Category.findAll(),
      safeQuery(
        'SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, is_primary DESC',
        [product.id]
      ),
      safeQuery(
        'SELECT attr_key, value_text, value_num FROM product_attribute_values WHERE product_id = ? ORDER BY attr_key',
        [product.id]
      ),
      safeQueryOne(
        'SELECT qty_on_hand, qty_reserved, allow_backorder, reorder_point FROM inventory WHERE product_id = ?',
        [product.id]
      ),
      safeQuery(
        'SELECT * FROM product_documents WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
        [product.id]
      ),
      safeQuery(
        'SELECT * FROM product_videos WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
        [product.id]
      ),
    ]);

    product.qty_on_hand     = inventoryRow?.qty_on_hand     ?? 0;
    product.qty_reserved    = inventoryRow?.qty_reserved    ?? 0;
    product.allow_backorder  = inventoryRow?.allow_backorder  ?? 0;
    product.reorder_point   = inventoryRow?.reorder_point   ?? 0;

    res.render('pages/admin/product-edit', {
      ...LAYOUT,
      pageTitle:   `Edit: ${product.name} | BVO Admin`,
      activePage:  'products',
      flash:       req.session.flash || null,
      product,
      categories,
      productImages,
      productAttrs,
      productDocs,
      productVideos,
      isNew: false,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

exports.productCreate = async (req, res, next) => {
  try {
    const d = _extractProductFields(req.body);
    const sku = d.sku || `MANUAL-${Date.now()}`;
    const [ins] = await bvoPool.query(
      `INSERT INTO products
         (sku, slug, name, brand, category_id,
          product_type, vendor_sku, upc, mpn, component_role, vendor_group_id,
          short_desc, long_desc, warranty,
          price, compare_price, cost,
          width_in, depth_in, height_in, weight_lbs,
          total_ship_weight_lbs, ships_ltl, freight_class, harmonized_code, lead_time_days,
          country_origin, prop65, release_date, status,
          is_active, is_featured, is_new, is_deal,
          sort_order, primary_image_url,
          ${IMG_URL_COLS.join(', ')},
          meta_title, meta_desc,
          google_product_category, google_condition, color, material, pattern,
          age_group, gender, shipping_label,
          custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4,
          excluded_destinations, ads_redirect, identifier_exists,
          model, color_family,
          source_flag)
       VALUES (?,?,?,?,?, ?,?,?,?,?,?, ?,?,?, ?,?,?, ?,?,?,?, ?,?,?,?,?, ?,?,?,?, ?,?,?,?, ?,?, ${IMG_URL_COLS.map(() => '?').join(', ')}, ?,?, ?,?,?,?,?, ?,?,?, ?,?,?,?,?, ?,?,?,?,?,'manual')`,
      [sku, d.slug, d.name, d.brand, d.category_id,
       d.product_type, d.vendor_sku, d.upc, d.mpn, d.component_role, d.vendor_group_id,
       d.short_desc, d.long_desc, d.warranty,
       d.price, d.compare_price, d.cost,
       d.width_in, d.depth_in, d.height_in, d.weight_lbs,
       d.total_ship_weight_lbs, d.ships_ltl, d.freight_class, d.harmonized_code, d.lead_time_days,
       d.country_origin, d.prop65, d.release_date, d.status,
       d.is_active, d.is_featured, d.is_new, d.is_deal,
       d.sort_order, d.primary_image_url,
       ...IMG_URL_COLS.map(c => d[c]),
       d.meta_title, d.meta_desc,
       d.google_product_category, d.google_condition, d.color, d.material, d.pattern,
       d.age_group, d.gender, d.shipping_label,
       d.custom_label_0, d.custom_label_1, d.custom_label_2, d.custom_label_3, d.custom_label_4,
       d.excluded_destinations, d.ads_redirect, d.identifier_exists,
       d.model, d.color_family]
    );
    const productId = ins.insertId;
    await _upsertInventory(productId, d.qty_on_hand, d.allow_backorder, d.reorder_point);
    await _saveSpecs(productId, d.specs);
    req.session.flash = { type: 'success', msg: 'Product created.' };
    res.redirect(`/admin/products/${productId}/edit`);
  } catch (err) { next(err); }
};

exports.productUpdate = async (req, res, next) => {
  try {
    const d  = _extractProductFields(req.body);
    const id = req.params.id;
    await bvoPool.query(
      `UPDATE products SET
         name=?, slug=?, sku=?, brand=?, category_id=?,
         product_type=?, vendor_sku=?, upc=?, mpn=?, component_role=?, vendor_group_id=?,
         short_desc=?, long_desc=?, warranty=?,
         price=?, compare_price=?, cost=?,
         width_in=?, depth_in=?, height_in=?, weight_lbs=?,
         total_ship_weight_lbs=?, ships_ltl=?, freight_class=?, harmonized_code=?, lead_time_days=?,
         country_origin=?, prop65=?, release_date=?, status=?,
         is_active=?, is_featured=?, is_new=?, is_deal=?,
         sort_order=?, primary_image_url=?, video_url=?,
         ${IMG_URL_COLS.map(c => `${c}=?`).join(', ')},
         meta_title=?, meta_desc=?,
         google_product_category=?, google_condition=?, color=?, material=?, pattern=?,
         age_group=?, gender=?, shipping_label=?,
         custom_label_0=?, custom_label_1=?, custom_label_2=?, custom_label_3=?, custom_label_4=?,
         excluded_destinations=?, ads_redirect=?, identifier_exists=?,
         model=?, color_family=?,
         updated_at=NOW()
       WHERE id=?`,
      [d.name, d.slug, d.sku, d.brand, d.category_id,
       d.product_type, d.vendor_sku, d.upc, d.mpn, d.component_role, d.vendor_group_id,
       d.short_desc, d.long_desc, d.warranty,
       d.price, d.compare_price, d.cost,
       d.width_in, d.depth_in, d.height_in, d.weight_lbs,
       d.total_ship_weight_lbs, d.ships_ltl, d.freight_class, d.harmonized_code, d.lead_time_days,
       d.country_origin, d.prop65, d.release_date, d.status,
       d.is_active, d.is_featured, d.is_new, d.is_deal,
       d.sort_order, d.primary_image_url, d.video_url,
       ...IMG_URL_COLS.map(c => d[c]),
       d.meta_title, d.meta_desc,
       d.google_product_category, d.google_condition, d.color, d.material, d.pattern,
       d.age_group, d.gender, d.shipping_label,
       d.custom_label_0, d.custom_label_1, d.custom_label_2, d.custom_label_3, d.custom_label_4,
       d.excluded_destinations, d.ads_redirect, d.identifier_exists,
       d.model, d.color_family,
       id]
    );
    await _upsertInventory(id, d.qty_on_hand, d.allow_backorder, d.reorder_point);
    await _saveSpecs(id, d.specs);

    /* The bundle builder reads a catalogue built nightly (bundle_catalogue).
       Without this, a price or photo edited here would not reach the builder
       until 06:30 UTC the next day — the cost of moving off the old 15-minute
       TTL, and the reason to pay it back here.

       AFTER the response is decided, never before: this is a rebuild of the
       whole catalogue and the admin must not wait on it. setImmediate matches
       how the JM import already does it.

       Not gated on brand. A cheap wrong rebuild is a few seconds of
       background work; a missed one is a day of stale merchandising, and
       "is this SKU in the builder" is a question this handler cannot answer
       without duplicating the six queries' filters. */
    _rebuildBundleCatalogue('product save: id ' + id);

    req.session.flash = { type: 'success', msg: 'Product saved.' };
    res.redirect(`/admin/products/${id}/edit`);
  } catch (err) { next(err); }
};

exports.productDelete = async (req, res, next) => {
  /* FIXED 2026-09-02 — the DELETE ran through `.catch(() => {})` and the
     "Product deleted." flash fired unconditionally. A product with rows in
     order_items cannot be deleted (foreign key), so the most likely failure
     was also the most misleading: the admin saw a success message, went
     back to the list, and the product was still there. Twice.

     mustAffect throws on error AND on a zero-row match — the latter being
     the case a plain try/catch misses entirely: valid SQL, runs fine,
     deletes nothing because the id does not exist. */
  try {
    await mustAffect(
      'DELETE FROM products WHERE id = ?', [req.params.id], 'product'
    );
    req.session.flash = { type: 'success', msg: 'Product deleted.' };
  } catch (err) {
    console.error('[admin] productDelete failed — id:', req.params.id,
                  err.code, err.sqlMessage || err.message);
    req.session.flash = {
      type: 'error',
      msg: err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED'
        ? 'Cannot delete: this product appears on existing orders. Deactivate it instead.'
        : `Delete failed: ${err.sqlMessage || err.message}`,
    };
  }
  res.redirect('/admin/products');
};

/* POST /admin/products/bulk — bulk actions on selected product IDs */
exports.productBulkAction = async (req, res, next) => {
  try {
    const { action } = req.body;
    const ids = [].concat(req.body.ids || []).map(n => parseInt(n)).filter(n => n > 0);

    if (!ids.length) {
      req.session.flash = { type: 'error', msg: 'No products selected.' };
      return res.redirect('/admin/products');
    }

    const ph = ids.map(() => '?').join(',');

    if (action === 'activate') {
      await bvoPool.query(`UPDATE products SET is_active=1, updated_at=NOW() WHERE id IN (${ph})`, ids);
      req.session.flash = { type: 'success', msg: `${ids.length} product(s) activated.` };
      return res.redirect('/admin/products'); // LOW-1: avoid client-controlled Referer
    }

    if (action === 'deactivate') {
      await bvoPool.query(`UPDATE products SET is_active=0, updated_at=NOW() WHERE id IN (${ph})`, ids);
      req.session.flash = { type: 'success', msg: `${ids.length} product(s) deactivated.` };
      return res.redirect('/admin/products'); // LOW-1: avoid client-controlled Referer
    }

    if (action === 'delete') {
      await bvoPool.query(`DELETE FROM products WHERE id IN (${ph})`, ids);
      req.session.flash = { type: 'success', msg: `${ids.length} product(s) deleted.` };
      return res.redirect('/admin/products');
    }

    if (action === 'export') {
      return _buildAndSendCSV(res, ids, next);
    }

    /* ── Apply a sale to every selected SKU ──────────────────────────────
       The spec's reason for this existing at all: "setting this one SKU at
       a time is the thing that makes a sale not happen". A markdown across
       40 vanities is one decision, not 40.

       ⚠️ THE SAME NORMALISER AS THE SINGLE-PRODUCT SAVE, deliberately.
       saleDiscount.fieldsFromInput is the one write path — see its header.
       A second copy here would drift the first time either was corrected,
       and the drift would be invisible because the two paths are reached
       from different admin screens. */
    if (action === 'sale') {
      const fields = saleDiscount.fieldsFromInput(req.body);

      /* ⚠️ AN INVALID SALE MUST NOT SILENTLY BECOME A MASS CLEAR.
         fieldsFromInput answers "all five columns NULL" for both "clear
         this sale" and "that input was not a usable sale" — correct for
         the single-product form, where the admin is looking at the one row
         they just edited and can see the result. Here the same answer
         would wipe the markdown off every selected SKU because a value box
         was left blank or a type was mistyped, and the flash would say it
         worked. So the bulk path refuses instead, and clearing is a
         separate, explicitly-named action below. */
      if (fields.sale_discount_type === null) {
        req.session.flash = {
          type: 'error',
          msg: 'No sale applied: choose a discount type and enter a value above 0. '
             + 'To remove a sale from these products, use Clear sale.',
        };
        return res.redirect('/admin/products');
      }

      await bvoPool.query(
        `UPDATE products
            SET sale_discount_type = ?, sale_discount_value = ?,
                sale_starts_at = ?, sale_ends_at = ?, sale_label = ?,
                updated_at = NOW()
          WHERE id IN (${ph})`,
        [fields.sale_discount_type, fields.sale_discount_value,
         fields.sale_starts_at, fields.sale_ends_at, fields.sale_label, ...ids]
      );

      /* Report what was actually written, not what was typed. The 60% cap
         applies at the write, so an admin who typed 90 needs to be told
         they got 60 here rather than discovering it on the storefront. */
      const applied = fields.sale_discount_type === saleDiscount.TYPES.PERCENT
        ? `${fields.sale_discount_value}% off`
        : `$${fields.sale_discount_value} off`;
      req.session.flash = {
        type: 'success',
        msg: `${applied} applied to ${ids.length} product(s).`,
      };
      return res.redirect('/admin/products');
    }

    /* ── Clear the sale on every selected SKU ────────────────────────────
       The other half, and it matters as much: ending a markdown across 40
       SKUs by hand is the same problem in reverse, and a sale nobody can
       switch off quickly is a sale nobody dares start.

       All five columns together — with no type there is no sale, so
       leaving a stale window or label behind would be a rule half-deleted,
       which is exactly the state that resolves differently on two
       surfaces. */
    if (action === 'clear-sale') {
      await bvoPool.query(
        `UPDATE products
            SET sale_discount_type = NULL, sale_discount_value = NULL,
                sale_starts_at = NULL, sale_ends_at = NULL, sale_label = NULL,
                updated_at = NOW()
          WHERE id IN (${ph})`,
        ids
      );
      req.session.flash = {
        type: 'success',
        msg: `Sale cleared on ${ids.length} product(s).`,
      };
      return res.redirect('/admin/products');
    }

    req.session.flash = { type: 'error', msg: `Unknown action: ${action}` };
    res.redirect('/admin/products');
  } catch (err) { next(err); }
};

/* ── Product image management ────────────────────────────────────── */
/* All handlers return JSON — called via fetch() from the product edit page.
   Nested <form> elements inside productForm are invalid HTML (browsers ignore
   them), so all image actions use AJAX instead. */

exports.productAddImageMiddleware = (req, res, next) => {
  _upload.single('image_file')(req, res, (err) => {
    if (err) {
      console.error('[Product Upload] multer error:', err.message);
      return res.status(400).json({ ok: false, error: err.message });
    }
    if (req.file && !_imageMagicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ ok: false, error: 'File content does not match its declared type.' });
    }
    next();
  });
};

exports.productAddImage = async (req, res) => {
  try {
    const id = req.params.id;
    if (!req.file) return res.status(400).json({ ok: false, error: 'No image file received.' });
    const url = `/images/uploads/${req.file.filename}`;
    const [[{ cnt }]] = await bvoPool.query(
      'SELECT COUNT(*) AS cnt FROM product_images WHERE product_id = ? AND is_primary = 1', [id]
    );
    const isPrimary = cnt === 0 ? 1 : 0;
    // Get current max sort_order so new image goes to end (falls back if column absent)
    let sortOrder = 0;
    try {
      const [[{ maxSort }]] = await bvoPool.query(
        'SELECT COALESCE(MAX(sort_order), -1) + 1 AS maxSort FROM product_images WHERE product_id = ?', [id]
      );
      sortOrder = maxSort || 0;
    } catch (_) { /* sort_order column may not exist yet — ignore */ }
    let result;
    try {
      [result] = await bvoPool.query(
        'INSERT INTO product_images (product_id, url, alt_text, sort_order, is_primary) VALUES (?, ?, ?, ?, ?)',
        [id, url, req.body.alt_text || '', sortOrder, isPrimary]
      );
    } catch (e) {
      // Fallback: insert without sort_order if column doesn't exist
      if (e.code === 'ER_BAD_FIELD_ERROR') {
        [result] = await bvoPool.query(
          'INSERT INTO product_images (product_id, url, alt_text, is_primary) VALUES (?, ?, ?, ?)',
          [id, url, req.body.alt_text || '', isPrimary]
        );
      } else { throw e; }
    }
    res.json({ ok: true, url, imgId: result.insertId, isPrimary });
  } catch (err) {
    console.error('[productAddImage] error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

exports.productDeleteImage = async (req, res) => {
  try {
    const { id, imgId } = req.params;
    await bvoPool.query('DELETE FROM product_images WHERE id = ? AND product_id = ?', [imgId, id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[productDeleteImage] error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

exports.productSetPrimaryImage = async (req, res) => {
  try {
    const { id, imgId } = req.params;
    await bvoPool.query('UPDATE product_images SET is_primary = 0 WHERE product_id = ?', [id]);
    await bvoPool.query('UPDATE product_images SET is_primary = 1 WHERE id = ? AND product_id = ?', [imgId, id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[productSetPrimaryImage] error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

exports.productReorderImages = async (req, res) => {
  try {
    const { id } = req.params;
    const order = req.body.order;
    if (!Array.isArray(order)) return res.status(400).json({ ok: false, error: 'order must be an array' });
    await Promise.all(
      order.map((imgId, idx) =>
        bvoPool.query(
          'UPDATE product_images SET sort_order = ? WHERE id = ? AND product_id = ?',
          [idx, imgId, id]
        )
      )
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('[productReorderImages] error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* ── CSV Export / Import ─────────────────────────────────────────── */

// Attribute keys included in the CSV — matches our filter definitions + JM spreadsheet fields
const CSV_ATTR_KEYS = [
  // Core / universal
  // 'size_in' removed — Audit Fix #2 (July 2026). Width is products.width_in (Rule 10); no EAV key.
  'product_type', 'height_in', 'depth_in',
  'cabinet_finish', 'finish', 'hardware_finish', 'style', 'mount_type',
  'sink_count', 'sink_included', 'countertop_material', 'countertop_included',
  'mirror_included', 'door_style', 'drawer_count', 'sink_type', 'faucet_holes',
  'faucet_spread_in', 'weight_lbs',
  // JM-specific feature flags
  'soft_close_hinges', 'soft_close_slides', 'backsplash_included',
  'wireless_charging', 'freepower_compatible', 'ada_compliant',
  'adjustable_shelves', 'assembly_required', 'has_electrical',
  // JM-specific descriptive specs
  'bowl_shape', 'distressed_finish', 'countertop_finish', 'countertop_thickness',
  'primary_material', 'construction_material',
  'sink_material', 'sink_installation', 'sink_overflow', 'drain_included',
  'sink_width_in', 'sink_depth_in', 'sink_basin_depth_in',
  'backsplash_material', 'drawer_organizer',
  'num_doors', 'num_shelves', 'drawer_count', 'tip_out_drawers',
  'has_makeup_counter',
  'vanity_type', 'substitute_sku',
  'wireless_charging_fc_certified', 'wireless_charging_ul',
];
// Keys stored as numeric values
const NUMERIC_ATTR_KEYS = new Set([
  'size_in', 'height_in', 'depth_in', 'weight_lbs',
  'sink_count', 'drawer_count', 'faucet_holes', 'faucet_spread_in',
  'num_doors', 'num_shelves', 'tip_out_drawers',
  'sink_width_in', 'sink_depth_in', 'sink_basin_depth_in',
]);
// Numeric keys that also need value_text for checkbox filtering (all NUMERIC_ATTR_KEYS except size_in which uses range)
const NUMERIC_CHECKBOX_KEYS = new Set(['sink_count', 'drawer_count', 'faucet_holes']);

function _csvEscape(v) {
  if (v == null) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function _csvRow(vals) {
  return vals.map(_csvEscape).join(',');
}

/* GET /admin/products/export.csv — optionally ?ids=1,2,3 for a subset */
exports.productExport = (req, res, next) => {
  const ids = req.query.ids
    ? req.query.ids.split(',').map(Number).filter(Boolean)
    : null;
  return _buildAndSendCSV(res, ids, next);
};

/* Private: build CSV and stream to response. ids=null → all products */
async function _buildAndSendCSV(res, ids, next) {
  try {
    const attrSelects = CSV_ATTR_KEYS.map(k => {
      const col = NUMERIC_ATTR_KEYS.has(k)
        ? `(SELECT value_num  FROM product_attribute_values WHERE product_id=p.id AND attr_key=${bvoPool.escape(k)} LIMIT 1) AS ${bvoPool.escapeId('attr_' + k)}`
        : `(SELECT value_text FROM product_attribute_values WHERE product_id=p.id AND attr_key=${bvoPool.escape(k)} LIMIT 1) AS ${bvoPool.escapeId('attr_' + k)}`;
      return col;
    }).join(',\n  ');

    const idFilter = (ids && ids.length)
      ? `WHERE p.id IN (${ids.map(() => '?').join(',')})`
      : '';

    // Per-product document subqueries (one per doc_type)
    const DOC_TYPES = ['spec_sheet','installation_guide','warranty','rebate_form',
                       'cad_drawing','measurement_guide','care_guide'];
    const docSelects = DOC_TYPES.map(t =>
      `(SELECT url FROM product_documents WHERE product_id=p.id AND doc_type=${bvoPool.escape(t)} ORDER BY id LIMIT 1) AS ${bvoPool.escapeId('doc_' + t)}`
    ).join(',\n  ');

    const [rows] = await bvoPool.query(`
      SELECT
        p.name, p.sku, p.brand, p.product_type,
        c.slug AS category_slug,
        p.vendor_sku, p.upc, p.mpn, p.component_role, p.vendor_group_id,
        p.price, p.compare_price, p.cost,
        p.short_desc, p.long_desc, p.warranty,
        p.width_in, p.depth_in, p.height_in, p.weight_lbs,
        p.total_ship_weight_lbs, p.ships_ltl, p.freight_class,
        p.harmonized_code, p.lead_time_days,
        p.country_origin, p.prop65, p.release_date,
        p.status, p.is_active, p.is_featured, p.is_new,
        p.sort_order,
        p.primary_image_url, p.image_2_url, p.image_3_url, p.image_4_url,
        p.image_5_url, p.image_6_url, p.image_7_url,
        COALESCE(i.qty_on_hand, 0)     AS qty_on_hand,
        COALESCE(i.allow_backorder, 0)  AS allow_backorder,
        COALESCE(i.reorder_point, 0)    AS reorder_point,
        p.meta_title, p.meta_desc,
        (SELECT url FROM product_images WHERE product_id=p.id AND is_primary=1 LIMIT 1) AS image_url,
        p.google_product_category, p.google_condition, p.color, p.material, p.pattern,
        p.age_group, p.gender, p.shipping_label,
        p.custom_label_0, p.custom_label_1, p.custom_label_2, p.custom_label_3, p.custom_label_4,
        p.excluded_destinations, p.ads_redirect, p.identifier_exists,
        p.model, p.color_family,
        ${attrSelects},
        ${docSelects}
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory  i ON i.product_id = p.id
      ${idFilter}
      ORDER BY p.brand, p.name
    `, ids || []);

    const headers = [
      'name','sku','brand','product_type','category_slug',
      'vendor_sku','upc','mpn','component_role','vendor_group_id',
      'price','compare_price','cost',
      'short_desc','long_desc','warranty',
      'width_in','depth_in','height_in','weight_lbs',
      'total_ship_weight_lbs','ships_ltl','freight_class',
      'harmonized_code','lead_time_days',
      'country_origin','prop65','release_date',
      'status','is_active','is_featured','is_new',
      'sort_order',
      'primary_image_url','image_2_url','image_3_url','image_4_url',
      'image_5_url','image_6_url','image_7_url',
      'qty_on_hand','allow_backorder','reorder_point',
      'meta_title','meta_desc','image_url',
      'google_product_category','google_condition','color','material','pattern',
      'age_group','gender','shipping_label',
      'custom_label_0','custom_label_1','custom_label_2','custom_label_3','custom_label_4',
      'excluded_destinations','ads_redirect','identifier_exists',
      'model','color_family',
      ...CSV_ATTR_KEYS.map(k => `attr_${k}`),
      ...DOC_TYPES.map(t => `doc_${t}`),
    ];

    const lines = [headers.join(',')];
    for (const r of rows) {
      lines.push(_csvRow(headers.map(h => r[h] ?? '')));
    }

    const label = (ids && ids.length) ? `bvo-selected-${ids.length}` : 'bvo-products';
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition',
      `attachment; filename="${label}-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(lines.join('\r\n'));
  } catch (err) { next(err); }
}

/* POST /admin/products/import  (multipart — uses multer .single('csv_file')) */
exports.productImportMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.csv') return cb(new Error('Only .csv files are accepted'), false);
    cb(null, true);
  },
}).single('csv_file');

/**
 * RFC 4180–compliant CSV parser.
 * Single-pass char-by-char over the full text — correctly handles
 * quoted fields that contain commas, newlines (\r\n or \n), and
 * escaped double-quotes ("").  Returns an array of string arrays.
 */
function _parseCSV(text) {
  // Normalise line endings inside the raw text but do NOT split yet —
  // we need to span across newlines that are inside quoted fields.
  const src  = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = [];
  let cells  = [];
  let cur    = '';
  let inQ    = false;
  let i      = 0;

  while (i < src.length) {
    const ch   = src[i];
    const next = src[i + 1];

    if (inQ) {
      if (ch === '"' && next === '"') {
        // Escaped quote → literal "
        cur += '"';
        i += 2;
      } else if (ch === '"') {
        // Close quote
        inQ = false;
        i++;
      } else {
        cur += ch;
        i++;
      }
    } else {
      if (ch === '"') {
        inQ = true;
        i++;
      } else if (ch === ',') {
        cells.push(cur);
        cur = '';
        i++;
      } else if (ch === '\n') {
        // End of record — push last field and flush row
        cells.push(cur);
        cur = '';
        // Only keep rows that have at least one non-empty cell
        if (cells.some(c => c !== '')) rows.push(cells);
        cells = [];
        i++;
      } else {
        cur += ch;
        i++;
      }
    }
  }

  // Final field / row (file may not end with \n)
  cells.push(cur);
  if (cells.some(c => c !== '')) rows.push(cells);

  return rows;
}

exports.productImport = async (req, res, next) => {
  try {
    if (!req.file) {
      req.session.flash = { type: 'error', msg: 'No CSV file uploaded.' };
      return res.redirect('/admin/products');
    }

    const text    = req.file.buffer.toString('utf8');
    const [headerRow, ...dataRows] = _parseCSV(text);
    if (!headerRow) {
      req.session.flash = { type: 'error', msg: 'CSV appears to be empty.' };
      return res.redirect('/admin/products');
    }

    // Build column index
    const hdr = {};
    headerRow.forEach((h, i) => { hdr[h.trim()] = i; });

    function get(row, key) {
      const idx = hdr[key];
      return idx !== undefined ? (row[idx] || '').trim() : '';
    }

    // Cache category slug → id
    const catRows = await safeQuery('SELECT id, slug FROM categories');
    const catMap  = {};
    catRows.forEach(r => { catMap[r.slug] = r.id; });

    let ok = 0, err = 0, errs = [];

    for (const row of dataRows) {
      const name = get(row, 'name');
      if (!name) continue;

      try {
        // ── Parse all columns from CSV row
        const g     = (k) => get(row, k) || null;
        const gNum  = (k) => { const v = get(row, k); const n = parseFloat(v); return (!isNaN(n) && v) ? n : null; };
        const gInt  = (k) => { const v = get(row, k); const n = parseInt(v);   return (!isNaN(n) && v) ? n : null; };
        const gBool = (k, def = 0) => get(row, k) === '1' ? 1 : (get(row, k) === '0' ? 0 : def);

        const sku                  = g('sku')         || `IMPORT-${Date.now()}`;
        const brand                = g('brand');
        const catSlug              = get(row, 'category_slug');
        const category_id          = catMap[catSlug] || null;
        const product_type         = g('product_type');
        const vendor_sku           = g('vendor_sku');
        const upc                  = g('upc');
        const mpn                  = g('mpn');
        const component_role       = g('component_role');
        const vendor_group_id      = g('vendor_group_id');
        const price                = gNum('price')         || 0;
        const compare_price        = gNum('compare_price');
        const cost                 = gNum('cost');
        const short_desc           = g('short_desc');
        const long_desc            = g('long_desc');
        const warranty             = g('warranty');
        const width_in             = gNum('width_in');
        const depth_in             = gNum('depth_in');
        const height_in            = gNum('height_in');
        const weight_lbs           = gNum('weight_lbs');
        const total_ship_weight    = gNum('total_ship_weight_lbs');
        const ships_ltl            = gBool('ships_ltl');
        const freight_class        = g('freight_class');
        const harmonized_code      = g('harmonized_code');
        const lead_time_days       = gInt('lead_time_days');
        const country_origin       = g('country_origin');
        const prop65               = gBool('prop65');
        const release_date         = g('release_date');
        const status               = g('status') || 'active';
        const is_active            = gBool('is_active', 1);
        const is_featured          = gBool('is_featured');
        const is_new               = gBool('is_new');
        const sort_order           = gInt('sort_order') || 0;
        const primary_image_url    = g('primary_image_url');
        const imgUrls = Object.fromEntries(IMG_URL_COLS.map(c => [c, g(c)]));
        const qty_on_hand          = gInt('qty_on_hand') || 0;
        const allow_back           = gBool('allow_backorder');
        const reorder_point        = gInt('reorder_point') || 0;
        const meta_title           = g('meta_title');
        const meta_desc            = g('meta_desc');
        const image_url            = g('image_url');
        // GMC fields
        const google_product_category = g('google_product_category');
        const rawCond = get(row, 'google_condition');
        const google_condition     = ['new','refurbished','used'].includes(rawCond) ? rawCond : 'new';
        const color                = g('color');
        const material             = g('material');
        const pattern              = g('pattern');
        const rawAG = get(row, 'age_group');
        const age_group            = ['newborn','infant','toddler','kids','adult','all ages'].includes(rawAG) ? rawAG : null;
        const rawGen = get(row, 'gender');
        const gender               = ['male','female','unisex'].includes(rawGen) ? rawGen : null;
        const shipping_label       = g('shipping_label');
        const custom_label_0       = g('custom_label_0');
        const custom_label_1       = g('custom_label_1');
        const custom_label_2       = g('custom_label_2');
        const custom_label_3       = g('custom_label_3');
        const custom_label_4       = g('custom_label_4');
        const excluded_destinations = g('excluded_destinations');
        const ads_redirect         = g('ads_redirect');
        const identifier_exists    = get(row,'identifier_exists') === '0' ? 0 : 1;
        const model                = g('model');
        // color_family: use CSV value if provided, otherwise derive from color via normalize()
        const color_family         = g('color_family') || normalizeColor(color) || null;
        // Document URLs from CSV
        const docTypes = ['spec_sheet','installation_guide','warranty','rebate_form',
                          'cad_drawing','measurement_guide','care_guide'];
        const docUrls  = {};
        for (const t of docTypes) { docUrls[t] = g(`doc_${t}`); }

        // Generate slug
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

        // Upsert product by SKU
        const [existing] = await bvoPool.query(
          'SELECT id FROM products WHERE sku = ? LIMIT 1', [sku]
        );

        let productId;
        if (existing.length) {
          productId = existing[0].id;
          await bvoPool.query(
            `UPDATE products SET
               name=?, brand=?, category_id=?,
               product_type=?, vendor_sku=?, upc=?, mpn=?, component_role=?, vendor_group_id=?,
               short_desc=?, long_desc=?, warranty=?,
               price=?, compare_price=?, cost=?,
               width_in=?, depth_in=?, height_in=?, weight_lbs=?,
               total_ship_weight_lbs=?, ships_ltl=?, freight_class=?, harmonized_code=?, lead_time_days=?,
               country_origin=?, prop65=?, release_date=?, status=?,
               is_active=?, is_featured=?, is_new=?,
               sort_order=?, primary_image_url=?,
               ${IMG_URL_COLS.map(c => `${c}=?`).join(', ')},
               meta_title=?, meta_desc=?,
               google_product_category=?, google_condition=?, color=?, material=?, pattern=?,
               age_group=?, gender=?, shipping_label=?,
               custom_label_0=?, custom_label_1=?, custom_label_2=?, custom_label_3=?, custom_label_4=?,
               excluded_destinations=?, ads_redirect=?, identifier_exists=?,
               model=?, color_family=?,
               updated_at=NOW()
             WHERE id=?`,
            [name, brand, category_id,
             product_type, vendor_sku, upc, mpn, component_role, vendor_group_id,
             short_desc, long_desc, warranty,
             price, compare_price, cost,
             width_in, depth_in, height_in, weight_lbs,
             total_ship_weight, ships_ltl, freight_class, harmonized_code, lead_time_days,
             country_origin, prop65, release_date, status,
             is_active, is_featured, is_new,
             sort_order, primary_image_url,
             ...IMG_URL_COLS.map(c => imgUrls[c]),
             meta_title, meta_desc,
             google_product_category, google_condition, color, material, pattern,
             age_group, gender, shipping_label,
             custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4,
             excluded_destinations, ads_redirect, identifier_exists,
             model, color_family,
             productId]
          );
        } else {
          // Make slug unique
          let finalSlug = slug;
          let s = 2;
          while (true) {
            const [clash] = await bvoPool.query('SELECT id FROM products WHERE slug=? LIMIT 1', [finalSlug]);
            if (!clash.length) break;
            finalSlug = `${slug}-${s++}`;
          }
          const [ins] = await bvoPool.query(
            `INSERT INTO products
               (sku, slug, name, brand, category_id,
                product_type, vendor_sku, upc, mpn, component_role, vendor_group_id,
                short_desc, long_desc, warranty,
                price, compare_price, cost,
                width_in, depth_in, height_in, weight_lbs,
                total_ship_weight_lbs, ships_ltl, freight_class, harmonized_code, lead_time_days,
                country_origin, prop65, release_date, status,
                is_active, is_featured, is_new,
                sort_order, primary_image_url,
                ${IMG_URL_COLS.join(', ')},
                meta_title, meta_desc,
                google_product_category, google_condition, color, material, pattern,
                age_group, gender, shipping_label,
                custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4,
                excluded_destinations, ads_redirect, identifier_exists,
                model, color_family,
                source_flag)
             VALUES (?,?,?,?,?, ?,?,?,?,?,?, ?,?,?, ?,?,?, ?,?,?,?, ?,?,?,?,?, ?,?,?,?, ?,?,?, ?,?, ${IMG_URL_COLS.map(() => '?').join(', ')}, ?,?, ?,?,?,?,?, ?,?,?, ?,?,?,?,?, ?,?,?,?,?,'manual')`,
            [sku, finalSlug, name, brand, category_id,
             product_type, vendor_sku, upc, mpn, component_role, vendor_group_id,
             short_desc, long_desc, warranty,
             price, compare_price, cost,
             width_in, depth_in, height_in, weight_lbs,
             total_ship_weight, ships_ltl, freight_class, harmonized_code, lead_time_days,
             country_origin, prop65, release_date, status,
             is_active, is_featured, is_new,
             sort_order, primary_image_url,
             ...IMG_URL_COLS.map(c => imgUrls[c]),
             meta_title, meta_desc,
             google_product_category, google_condition, color, material, pattern,
             age_group, gender, shipping_label,
             custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4,
             excluded_destinations, ads_redirect, identifier_exists,
             model, color_family]
          );
          productId = ins.insertId;
        }

        // Inventory
        await _upsertInventory(productId, qty_on_hand, allow_back, reorder_point);

        // Primary image
        if (image_url) {
          const [[{ cnt }]] = await bvoPool.query(
            'SELECT COUNT(*) AS cnt FROM product_images WHERE product_id=? AND is_primary=1', [productId]
          );
          if (cnt === 0) {
            await bvoPool.query(
              'INSERT INTO product_images (product_id, url, alt_text, sort_order, is_primary) VALUES (?,?,?,0,1)',
              [productId, image_url, name]
            );
          } else {
            await bvoPool.query(
              'UPDATE product_images SET url=? WHERE product_id=? AND is_primary=1',
              [image_url, productId]
            );
          }
        }

        // Attributes
        const specs = [];
        for (const k of CSV_ATTR_KEYS) {
          const val = get(row, `attr_${k}`);
          if (!val) continue;
          const isNum = NUMERIC_ATTR_KEYS.has(k);
          specs.push({
            key:  k,
            // Numeric-checkbox keys (sink_count, drawer_count, faucet_holes) need value_text populated
            // so the checkbox filter (which queries value_text IN (...)) can find them.
            // size_in uses a range filter that queries value_num, so value_text stays null there.
            text: (isNum && !NUMERIC_CHECKBOX_KEYS.has(k)) ? null : val,
            num:  isNum ? (parseFloat(val) || null) : (isNaN(parseFloat(val)) ? null : parseFloat(val)),
          });
        }
        await _saveSpecs(productId, specs);

        // Documents from CSV — upsert by (product_id, doc_type)
        for (const [docType, url] of Object.entries(docUrls)) {
          if (!url) continue;
          const [[existing]] = await bvoPool.query(
            'SELECT id FROM product_documents WHERE product_id=? AND doc_type=? LIMIT 1',
            [productId, docType]
          );
          if (existing) {
            await bvoPool.query(
              'UPDATE product_documents SET url=? WHERE id=?', [url, existing.id]
            );
          } else {
            await bvoPool.query(
              'INSERT INTO product_documents (product_id, doc_type, url, label, sort_order) VALUES (?,?,?,?,0)',
              [productId, docType, url, docType.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())]
            );
          }
        }

        ok++;
      } catch (e) {
        err++;
        errs.push(`Row "${name}": ${e.message}`);
      }
    }

    req.session.flash = {
      type: err > 0 ? 'error' : 'success',
      msg:  `Import complete — ${ok} succeeded, ${err} failed.${errs.length ? ' Errors: ' + errs.slice(0,3).join('; ') : ''}`,
    };
    res.redirect('/admin/products');
  } catch (err) { next(err); }
};

/* ── James Martin XLSX Import ────────────────────────────────────────
 * Runs server-side using the existing bvoPool — the correct approach.
 * Do NOT run importJamesMartinFeed.js as a standalone local script;
 * local .env has DB_HOST=127.0.0.1 which has no MySQL. Always trigger
 * imports via this admin route so the server's DB connection is used.
 */
const _jmImporter = require('../jobs/importJamesMartinFeed');
const _xlsxLib     = require('xlsx');

exports.productImportJMMiddleware = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 50 * 1024 * 1024 }, // JM feed is ~10-15 MB
  fileFilter: (req, file, cb) => {
    const ok = /\.(xlsx|xlsm)$/i.test(file.originalname);
    cb(ok ? null : new Error('Only .xlsx files are accepted'), ok);
  },
}).single('xlsx_file');

exports.productImportJM = async (req, res, next) => {
  if (!req.file) {
    req.session.flash = { type: 'error', msg: 'No XLSX file uploaded.' };
    return res.redirect('/admin/products');
  }

  // Parse workbook synchronously (fast — just reads buffer into memory).
  let wb;
  try {
    wb = _xlsxLib.read(req.file.buffer, { cellDates: false, cellFormula: false }); // LOW-2: disable formula execution
  } catch (err) {
    req.session.flash = { type: 'error', msg: `Could not parse XLSX: ${err.message}` };
    return res.redirect('/admin/products');
  }

  // Respond immediately so Hostinger's nginx gateway doesn't time out (504).
  // The import runs in the background via setImmediate; check server logs or
  // reload /admin/products in 3–5 minutes to see updated product counts.
  req.session.flash = {
    type: 'info',
    msg: 'JM Import started in background — reload this page in 3–5 minutes to see results. Check server logs for progress.',
  };
  res.redirect('/admin/products');

  // Fire-and-forget: runs after the response is flushed.
  setImmediate(async () => {
    try {
      console.log('[JM Import] Starting background import…');
      const result = await _jmImporter.importFromWorkbook(wb);
      /* The bundle builder holds its catalogue in memory for 15 minutes —
         six queries that cost 11 seconds and change only when the feed
         lands. This import IS that change, and it runs in the web process,
         so clear the cache rather than leaving a stale builder up. The
         standalone CLI importer is a separate process and cannot do this;
         there the TTL is what eventually catches it. */
      try { require('./bundleController').bustBundleCache(); }
      catch (e) { console.warn('[JM Import] bundle cache bust failed:', e.message); }
      const type   = result.errors === 0 ? 'success' : 'warning';
      const errs   = result.errorList.slice(0, 10).join('\n  ');
      console.log(`[JM Import] ✓ Complete — ${result.imported} imported, ${result.skipped} skipped, ${result.errors} errors`);
      if (errs) console.error(`[JM Import] Errors:\n  ${errs}`);
    } catch (err) {
      console.error(`[JM Import] ✗ Fatal error: ${err.message}`, err);
    }
  });
};

function _extractProductFields(body) {
  const name    = (body.name || '').trim();
  const rawSlug = (body.slug || '').trim();
  const slug    = rawSlug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Parse dynamic spec rows submitted as spec[0][key], spec[0][text], spec[0][num]
  const specs = [];
  let i = 0;
  while (body[`spec[${i}][key]`] !== undefined) {
    const key  = (body[`spec[${i}][key]`]  || '').trim();
    const text = (body[`spec[${i}][text]`] || '').trim() || null;
    const numRaw = body[`spec[${i}][num]`];
    const num  = (numRaw !== '' && numRaw != null) ? parseFloat(numRaw) : null;
    if (key) specs.push({ key, text, num: (num != null && !isNaN(num)) ? num : null });
    i++;
  }

  // Helper — numeric field, null when blank
  const num = (v) => { const n = parseFloat(v); return (!isNaN(n) && v !== '' && v != null) ? n : null; };
  const int = (v) => { const n = parseInt(v);   return (!isNaN(n) && v !== '' && v != null) ? n : null; };

  const d = {
    // ── Basic
    name,
    slug,
    sku:               (body.sku            || '').trim() || null,
    brand:             (body.brand          || '').trim() || null,
    category_id:       int(body.category_id),
    product_type:      (body.product_type   || '').trim() || null,
    vendor_sku:        (body.vendor_sku     || '').trim() || null,
    upc:               (body.upc            || '').trim() || null,
    component_role:    (body.component_role || '').trim() || null,
    vendor_group_id:   (body.vendor_group_id|| '').trim() || null,
    // ── Descriptions
    short_desc:        (body.short_desc || '').trim() || null,
    long_desc:         (body.long_desc  || '').trim() || null,
    warranty:          (body.warranty   || '').trim() || null,
    // ── Pricing
    price:             parseFloat(body.price) || 0,
    compare_price:     num(body.compare_price),
    cost:              num(body.cost),
    // ── Dimensions
    width_in:          num(body.width_in),
    depth_in:          num(body.depth_in),
    height_in:         num(body.height_in),
    weight_lbs:        num(body.weight_lbs),
    // ── Shipping / logistics
    total_ship_weight_lbs: num(body.total_ship_weight_lbs),
    ships_ltl:         body.ships_ltl  ? 1 : 0,
    freight_class:     (body.freight_class   || '').trim() || null,
    harmonized_code:   (body.harmonized_code || '').trim() || null,
    lead_time_days:    int(body.lead_time_days),
    // ── Compliance / origin
    country_origin:    (body.country_origin || '').trim() || null,
    prop65:            body.prop65     ? 1 : 0,
    // ── Status / availability
    release_date:      (body.release_date || '').trim() || null,
    status:            (body.status || 'active').trim(),
    is_active:         body.is_active === '1' ? 1 : 0,
    is_featured:       body.is_featured  ? 1 : 0,
    is_new:            body.is_new       ? 1 : 0,
    /* is_deal — hand-pick for /collections/sale. Deliberately `? 1 : 0`
       like is_featured/is_new, NOT `=== '1'` like is_active: an unchecked
       checkbox sends no key at all, so a missing key must mean 0 and a
       present one must mean 1 whatever the value string is. */
    is_deal:           body.is_deal      ? 1 : 0,
    /* ── True per-SKU sale (MegaSale) ──────────────────────────────────
       The WRITE half of the allow-list. saleDiscount.ALLOWED_TYPES is the
       read half, and gate_sale_discount holds the two to each other, so
       neither can drift into accepting a value the other refuses.

       ⚠️ THE BODY OF THIS RULE MOVED TO saleDiscount.fieldsFromInput ON
       2026-12-18, unchanged, so the bulk "apply sale to selected" action on
       the product list could call the SAME code instead of carrying a second
       copy. Two writers, one normaliser — Rule 18 in the form that bites, a
       second CALLER rather than a second test. The full reasoning (the ENUM
       guard and why these columns are VARCHARs, why a type without a
       positive value clears the whole block, why the write clamps as well as
       the resolver) now lives beside the function. gate_sale_bulk EXECUTES
       it rather than matching its text. */
    ...saleDiscount.fieldsFromInput(body),
    sort_order:        int(body.sort_order) ?? 0,
    // ── Video
    video_url:         (body.video_url         || '').trim() || null,
    // ── Images (primary + image_2_url … image_30_url)
    primary_image_url: (body.primary_image_url || '').trim() || null,
    ...Object.fromEntries(IMG_URL_COLS.map(c => [c, (body[c] || '').trim() || null])),
    // ── Inventory
    qty_on_hand:       int(body.qty_on_hand)    ?? 0,
    allow_backorder:   body.allow_backorder ? 1 : 0,
    reorder_point:     int(body.reorder_point)  ?? 0,
    // ── SEO
    meta_title:        (body.meta_title || '').trim() || null,
    meta_desc:         (body.meta_desc  || '').trim() || null,
    // ── Google Merchant Center
    identifier_exists:        body.identifier_exists === '0' ? 0 : 1,
    mpn:                      (body.mpn                      || '').trim() || null,
    google_product_category:  (body.google_product_category  || '').trim() || null,
    google_condition:         ['new','refurbished','used'].includes(body.google_condition)
                                ? body.google_condition : 'new',
    color:                    (body.color                    || '').trim() || null,
    material:                 (body.material                 || '').trim() || null,
    pattern:                  (body.pattern                  || '').trim() || null,
    age_group:                ['newborn','infant','toddler','kids','adult','all ages'].includes(body.age_group)
                                ? body.age_group : null,
    gender:                   ['male','female','unisex'].includes(body.gender)
                                ? body.gender : null,
    shipping_label:           (body.shipping_label           || '').trim() || null,
    custom_label_0:           (body.custom_label_0           || '').trim() || null,
    custom_label_1:           (body.custom_label_1           || '').trim() || null,
    custom_label_2:           (body.custom_label_2           || '').trim() || null,
    custom_label_3:           (body.custom_label_3           || '').trim() || null,
    custom_label_4:           (body.custom_label_4           || '').trim() || null,
    excluded_destinations:    (body.excluded_destinations     || '').trim() || null,
    ads_redirect:             (body.ads_redirect              || '').trim() || null,
    // ── Model + color family
    model:                    (body.model                     || '').trim() || null,
    color_family:             (body.color_family              || '').trim() || normalizeColor((body.color || '').trim()) || null,
    specs,
  };
  applyProductSeoDefaults(d);
  return applyGmcDefaults(d);
}

/* ── Private helpers ─────────────────────────────────────────────── */

async function _upsertInventory(productId, qty, allowBackorder, reorderPoint) {
  await bvoPool.query(`
    INSERT INTO inventory (product_id, qty_on_hand, allow_backorder, reorder_point)
    VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      qty_on_hand=VALUES(qty_on_hand),
      allow_backorder=VALUES(allow_backorder),
      reorder_point=VALUES(reorder_point)
  `, [productId, qty || 0, allowBackorder ? 1 : 0, reorderPoint || 0]);
}

async function _saveSpecs(productId, specs) {
  if (!Array.isArray(specs)) return;
  await bvoPool.query('DELETE FROM product_attribute_values WHERE product_id = ?', [productId]);
  for (const s of specs) {
    if (!s.key) continue;
    await bvoPool.query(
      'INSERT INTO product_attribute_values (product_id, attr_key, value_text, value_num) VALUES (?, ?, ?, ?)',
      [productId, s.key, s.text || null, s.num != null ? s.num : null]
    );
  }
}

/* ── Product document management ────────────────────────────────── */

exports.productAddDocumentMiddleware = _docUpload.single('doc_file');

const DOC_TYPE_LABELS = {
  spec_sheet:         'Spec Sheet',
  installation_guide: 'Installation Guide',
  warranty:           'Warranty',
  rebate_form:        'Rebate Form',
  cad_drawing:        'CAD Drawing',
  measurement_guide:  'Measurement Guide',
  care_guide:         'Care Guide',
  other:              'Other',
};

exports.productAddDocument = async (req, res, next) => {
  try {
    const isAjax    = req.headers.accept && req.headers.accept.includes('application/json');
    const productId = req.params.id;
    const { doc_type, label, doc_url } = req.body;
    const validType = DOC_TYPE_LABELS[doc_type] ? doc_type : 'other';
    const docLabel  = (label || DOC_TYPE_LABELS[validType] || 'Document').trim();

    let url = (doc_url || '').trim();
    if (req.file) {
      // Uploaded file — serve from /docs/uploads/
      url = `/docs/uploads/${req.file.filename}`;
    }

    if (!url) {
      if (isAjax) return res.status(400).json({ ok: false, msg: 'Please provide a URL or upload a file.' });
      req.session.flash = { type: 'error', msg: 'Please provide a URL or upload a file.' };
      return res.redirect(`/admin/products/${productId}/edit`);
    }

    const [result] = await bvoPool.query(
      'INSERT INTO product_documents (product_id, doc_type, url, label, sort_order) VALUES (?,?,?,?,0)',
      [productId, validType, url, docLabel]
    );
    if (isAjax) return res.json({ ok: true, doc: { id: result.insertId, url, doc_type: validType, label: docLabel } });
    req.session.flash = { type: 'success', msg: 'Document added.' };
    res.redirect(`/admin/products/${productId}/edit`);
  } catch (err) { next(err); }
};

exports.productDeleteDocument = async (req, res, next) => {
  try {
    const isAjax = req.headers.accept && req.headers.accept.includes('application/json');
    const { id, docId } = req.params;
    await bvoPool.query('DELETE FROM product_documents WHERE id=? AND product_id=?', [docId, id]);
    if (isAjax) return res.json({ ok: true });
    req.session.flash = { type: 'success', msg: 'Document removed.' };
    res.redirect(`/admin/products/${id}/edit`);
  } catch (err) { next(err); }
};

/* ── Product video management ─────────────────────────────────────── */

exports.productAddVideo = async (req, res, next) => {
  try {
    const isAjax   = req.headers.accept && req.headers.accept.includes('application/json');
    const productId = req.params.id;
    const url   = (req.body.add_video_url || '').trim();
    const title = (req.body.title         || '').trim() || null;
    if (!url) {
      if (isAjax) return res.status(400).json({ ok: false, msg: 'Please provide a video URL.' });
      req.session.flash = { type: 'error', msg: 'Please provide a video URL.' };
      return res.redirect(`/admin/products/${productId}/edit`);
    }
    const [result] = await bvoPool.query(
      'INSERT INTO product_videos (product_id, url, title, sort_order) VALUES (?,?,?,0)',
      [productId, url, title]
    );
    if (isAjax) return res.json({ ok: true, video: { id: result.insertId, url, title } });
    req.session.flash = { type: 'success', msg: 'Video added.' };
    res.redirect(`/admin/products/${productId}/edit`);
  } catch (err) { next(err); }
};

exports.productDeleteVideo = async (req, res, next) => {
  try {
    const isAjax = req.headers.accept && req.headers.accept.includes('application/json');
    const { id, vidId } = req.params;
    await bvoPool.query('DELETE FROM product_videos WHERE id=? AND product_id=?', [vidId, id]);
    if (isAjax) return res.json({ ok: true });
    req.session.flash = { type: 'success', msg: 'Video removed.' };
    res.redirect(`/admin/products/${id}/edit`);
  } catch (err) { next(err); }
};

/* ── Bulk Edit (Shopify-style inline grid) ───────────────────────── */

/* GET /admin/products/bulk-edit?ids=1,2,3 */
exports.productBulkEdit = async (req, res, next) => {
  try {
    const ids = (req.query.ids || '').split(',').map(Number).filter(Boolean);
    if (!ids.length) {
      req.session.flash = { type: 'error', msg: 'No products selected for bulk edit.' };
      return res.redirect('/admin/products');
    }
    const ph = ids.map(() => '?').join(',');
    const [products, categories] = await Promise.all([
      safeQuery(
        `SELECT p.id, p.name, p.sku, p.brand, p.price, p.compare_price,
                p.status, p.is_active, p.is_featured, p.is_new,
                p.category_id, c.name AS category_name,
                COALESCE(i.qty_on_hand, 0) AS qty_on_hand
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory  i ON i.product_id = p.id
         WHERE p.id IN (${ph})
         ORDER BY p.name`,
        ids
      ),
      Category.findAll(),
    ]);
    res.render('pages/admin/bulk-edit', {
      ...LAYOUT,
      pageTitle:  'Bulk Edit | BVO Admin',
      activePage: 'products',
      flash:      req.session.flash || null,
      products,
      categories,
      ids: ids.join(','),
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/* POST /admin/products/bulk-edit */
exports.productBulkEditSave = async (req, res, next) => {
  try {
    // Body is shaped as rows[idx][field] — each row is its own object.
    // This avoids the double-send bug from the hidden-input + checkbox trick:
    // checked checkboxes now only send '1'; the submit handler injects '0'
    // for unchecked ones, so we always get exactly one value per field per row.
    // extended:false keeps bracket keys as literals (e.g. "rows[0][price]").
    // Parse them manually into a nested structure.
    const rows = {};
    for (const [key, val] of Object.entries(req.body)) {
      const m = key.match(/^rows\[(\d+)\]\[([^\]]+)\]$/);
      if (!m) continue;
      if (!rows[m[1]]) rows[m[1]] = {};
      rows[m[1]][m[2]] = val;
    }

    let saved = 0;
    for (const row of Object.values(rows)) {
      const pid = parseInt(row.product_id);
      if (!pid) continue;
      const price       = parseFloat(row.price)         || 0;
      const comp        = row.compare_price !== '' ? (parseFloat(row.compare_price) || null) : null;
      const status      = row.status        || 'active';
      const is_active   = row.is_active   === '1' ? 1 : 0;
      const is_featured = row.is_featured === '1' ? 1 : 0;
      const is_new      = row.is_new      === '1' ? 1 : 0;
      const category_id = parseInt(row.category_id) || null;
      const qty         = parseInt(row.qty_on_hand)  || 0;

      await bvoPool.query(
        `UPDATE products SET price=?, compare_price=?, status=?,
          is_active=?, is_featured=?, is_new=?, category_id=?, updated_at=NOW()
         WHERE id=?`,
        [price, comp, status, is_active, is_featured, is_new, category_id, pid]
      );
      await bvoPool.query(
        `INSERT INTO inventory (product_id, qty_on_hand, allow_backorder, reorder_point)
         VALUES (?, ?, 0, 0)
         ON DUPLICATE KEY UPDATE qty_on_hand=VALUES(qty_on_hand)`,
        [pid, qty]
      );
      saved++;
    }

    req.session.flash = { type: 'success', msg: `${saved} product(s) updated.` };
    res.redirect('/admin/products');
  } catch (err) { next(err); }
};

/* ════════════════════════════════════════════════════════════════
   ORDERS
   ════════════════════════════════════════════════════════════════ */

const ORDER_STATUSES = ['pending','processing','shipped','delivered','cancelled'];

exports.orderList = async (req, res, next) => {
  try {
    const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : '';
    const page   = Math.max(1, parseInt(req.query.page) || 1);
    const offset = (page - 1) * PER_PAGE;

    const where  = status ? 'WHERE o.status = ?' : '';
    const params = status ? [status] : [];

    const countRow = await safeQueryOne(
      `SELECT COUNT(*) AS n FROM orders o ${where}`, params
    );
    const total = countRow?.n ?? 0;
    const pages = Math.ceil(total / PER_PAGE);

    const orders = await safeQuery(
      `SELECT o.id, o.order_number, o.status, o.total, o.created_at,
              COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name,
              COALESCE(c.email, o.guest_email) AS email,
              COUNT(oi.id) AS item_count
       FROM orders o
       LEFT JOIN customers c  ON c.id = o.customer_id
       LEFT JOIN order_items oi ON oi.order_id = o.id
       ${where}
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, PER_PAGE, offset]
    );

    res.render('pages/admin/orders', {
      ...LAYOUT,
      pageTitle:  'Orders | BVO Admin',
      activePage: 'orders',
      flash:      req.session.flash || null,
      orders,
      statuses:   ORDER_STATUSES,
      status,
      total,
      page,
      pages,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

exports.orderUpdateStatus = async (req, res, next) => {
  /* FIXED 2026-09-02 — three separate lies in nine lines.

     1. The UPDATE ran through `.catch(() => {})`, so a failure was silent.
     2. The success flash fired OUTSIDE the `if`, so an invalid status —
        one not in ORDER_STATUSES — wrote nothing at all and still reported
        `Order status updated to "whatever"`.
     3. Neither case told the operator the order had not moved.

     This matters more here than almost anywhere else in the admin: order
     status drives the Ship button, the shipping dashboard and the customer's
     view of their order. We already spent this afternoon reconciling
     BVO-20260004, where an order carried booked freight while reading
     'confirmed'. A status change that silently does nothing produces
     exactly that state. */
  const { status } = req.body;

  if (!ORDER_STATUSES.includes(status)) {
    console.error('[admin] orderUpdateStatus rejected invalid status:', status);
    req.session.flash = {
      type: 'error',
      msg: `"${status}" is not a valid order status. Nothing was changed.`,
    };
    return res.redirect('/admin/orders');
  }

  try {
    await mustAffect(
      'UPDATE orders SET status=?, updated_at=NOW() WHERE id=?',
      [status, req.params.id], 'order'
    );
    req.session.flash = { type: 'success', msg: `Order status updated to "${status}".` };
  } catch (err) {
    console.error('[admin] orderUpdateStatus failed — id:', req.params.id,
                  'status:', status, err.code, err.sqlMessage || err.message);
    req.session.flash = {
      type: 'error',
      msg: `Could not update order status: ${err.sqlMessage || err.message}`,
    };
  }
  res.redirect('/admin/orders');
};

/* ════════════════════════════════════════════════════════════════
   THEME EDITOR
   ════════════════════════════════════════════════════════════════ */

/**
 * Filter vocabularies for the Featured Products / Featured Models /
 * Category Grid panels.
 *
 * Read from the database rather than hardcoded. Hardcoding is what put a
 * literal 'bathroom-vanities' inside getFeaturedModels and made a
 * "Featured Faucet Models" band impossible without a code change — the
 * lists have to grow on their own as the catalogue does.
 *
 * Failure is non-fatal: empty lists render as a plain "All" dropdown, so a
 * hiccup here costs the filter UI, not the Theme Editor.
 */
async function _themeFilterVocab() {
  const empty = { brands: [], categories: [], ptypes: [] };
  try {
    const [[brands], [categories], [ptypes]] = await Promise.all([
      bvoPool.query(
        `SELECT brand, COUNT(*) AS n FROM products
          WHERE is_active = 1 AND brand IS NOT NULL AND brand <> ''
          GROUP BY brand ORDER BY brand`),
      /* ONLY categories that actually contain active products.

         An earlier version listed every active category, which offered
         'Vanity Models' — a DISPLAY category (display_mode='model-group')
         that holds no products of its own; model-group pages source from
         bathroom-vanities. Choosing it filtered to zero products and the
         section vanished from the homepage on save, with the most
         plausible-looking option in the list for a Featured MODELS band.

         The join is the fix rather than a display_mode exclusion, because
         it also removes ordinary categories that merely happen to be
         empty. A category the user cannot pick cannot empty a section. */
      bvoPool.query(
        `SELECT c.slug, c.name, COUNT(p.id) AS n
           FROM categories c
           JOIN products p ON p.category_id = c.id AND p.is_active = 1
          WHERE c.is_active = 1
          GROUP BY c.id, c.slug, c.name
          ORDER BY c.sort_order, c.name`),
      bvoPool.query(
        `SELECT product_type, COUNT(*) AS n FROM products
          WHERE is_active = 1 AND product_type IS NOT NULL AND product_type <> ''
          GROUP BY product_type ORDER BY product_type`),
    ]);
    return {
      brands:     brands.map(r => ({ value: r.brand,        label: `${r.brand} (${r.n})` })),
      categories: categories.map(r => ({ value: r.slug,     label: `${r.name} (${r.n})` })),
      ptypes:     ptypes.map(r => ({ value: r.product_type, label: `${r.product_type} (${r.n})` })),
    };
  } catch (err) {
    console.warn('[themeEditor] filter vocabulary query failed:', err.message);
    return empty;
  }
}

exports.themeEditor = async (req, res, next) => {
  try {
    res.render('pages/admin/theme', {
      ...LAYOUT,
      pageTitle:  'Theme Editor | BVO Admin',
      activePage: 'theme',
      flash:      req.session.flash || null,
      ts:         themeSettings.get(),
      filterVocab: await _themeFilterVocab(),
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

exports.themeSave = (req, res) => {
  try {
    const settings = _buildSettingsFromBody(req.body);
    _persistSettings(settings);
    themeSettings.reload();
    req.session.flash = { type: 'success', msg: 'Theme settings saved.' };
    res.redirect('/admin/theme');
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Save failed: ' + err.message };
    res.redirect('/admin/theme');
  }
};

/* ── Shared helpers for theme save ──────────────────────────── */
function _buildSettingsFromBody(body) {
  const navLinks      = _extractIndexedArray(body, 'nav.links',               ['label','url','highlight','megaMenu']);
  /* footer.col_*_links are GONE — removed 2026-09-13. Footer links live in
     the Menu Manager (nav_menus footer-shop/help/company) and nowhere else.
     The theme-settings copy was a fallback that nothing read, holding the
     pre-migration-012 short slugs, every one a 404. See views/partials/
     footer.ejs for the full account. */
  const brandLogos    = _extractIndexedArray(body, 'brand_logos.logos',       ['name','image_url','url']);
  const tickerItems   = _extractIndexedArray(body, 'scrolling_ticker.items',  ['text']);
  /* 'avatar' added 2026-09-13. index.ejs had always rendered ti.avatar, but
     it was missing from this list AND from the editor panel, so the value had
     no way to exist — every review drew an empty circle. A field the template
     reads must be settable in the panel and listed here; two of the three is
     a field that silently does nothing. */
  const testimonials  = _extractIndexedArray(body, 'testimonials.items',      ['text','author','location','rating','avatar']);

  /* ── MEGA MENU ARRAYS — WIRED 2026-10-02 ────────────────────────────
     style_links is new (the nine ?style= links moved into settings with
     the nav rewrite). links is NOT new - it has been editable in the
     Theme Editor for months and was never extracted here.

     THE BUG THAT CAUSED, and why adding a field is not enough:
     An array key that is not listed in ARRAY_PREFIXES falls through to
     `flat`, and setDotPath writes it index by index into the array that
     is ALREADY in the settings file. Editing works. Adding works. But
     DELETING does not: remove the 3rd of 3 type links and the form posts
     indices 0-1, which overwrite 0-1 and leave index 2 untouched. The
     deleted row reappears on the next page load, and the admin has no way
     to tell whether they mis-clicked.

     _extractIndexedArray + ARRAY_PREFIXES + an explicit assignment below
     replaces the whole array, so a shorter list is actually shorter. All
     three parts are required - the existing comment above testimonials
     says the same thing about a different field, which is the second time
     this exact shape of mistake has been found in this function. */
  const megaTypeLinks  = _extractIndexedArray(body, 'nav.vanities_mega.links',       ['label','url']);
  const megaStyleLinks = _extractIndexedArray(body, 'nav.vanities_mega.style_links', ['label','url']);

  /* ── BUTTON TEMPLATES ────────────────────────────────────────────────
     All three parts are required, per the long note above testimonials and
     the mega menus: the extraction, the ARRAY_PREFIXES entry, and the
     wholesale assignment. Two of the three gives you an array where editing
     works and DELETING DOES NOT - remove the 6th of 6 templates and the form
     posts indices 0-4, which overwrite 0-4 and leave index 5 untouched, so
     the deleted button reappears on the next page load.

     This is the third time that exact shape of bug is being pre-empted in
     this function, which is why the gate for the button panel asserts the
     prefix exists the moment the panel does. */
  const buttonTemplates = _extractIndexedArray(body, 'buttons.templates',
    ['key','name','bg','border','fg','hover_bg','hover_fg','hover_effect','radius']);

  /* footer.col_*_links[ prefixes retained here ON PURPOSE. The editor no
     longer renders those fields, but a browser tab opened before this
     deployed still has them in its form and will POST them. Without these
     prefixes those keys fall through to `flat` and setDotPath writes
     "footer.col_shop_links[0].url" as a literal dotted key, corrupting the
     settings object. Keep them until you are certain no stale tab survives —
     which is never, so keep them. */
  const ARRAY_PREFIXES = ['nav.links[','footer.col_shop_links[','footer.col_help_links[',
                          'footer.col_company_links[','brand_logos.logos[',
                          'scrolling_ticker.items[','testimonials.items[',
                          'nav.vanities_mega.links[','nav.vanities_mega.style_links[',
                          'buttons.templates[',
                          'homepage_section_order'];
  const flat = {};
  for (const [k, v] of Object.entries(body)) {
    if (!ARRAY_PREFIXES.some(p => k.startsWith(p))) flat[k] = v;
  }

  // Handle section order
  let sectionOrder = null;
  if (body.homepage_section_order) {
    try { sectionOrder = JSON.parse(body.homepage_section_order); } catch(e) {}
  }

  const settings = themeSettings.save(flat);
  settings.nav.links                = navLinks;
  if (!settings.footer)         settings.footer         = {};
  if (!settings.brand_logos)    settings.brand_logos    = {};
  if (!settings.testimonials)   settings.testimonials   = {};
  if (!settings.scrolling_ticker) settings.scrolling_ticker = {};
  /* Purge, don't preserve. theme_settings.json on the server still holds the
     three dead link arrays with their pre-012 short slugs. Nothing reads them
     now, but leaving them in the file means the next person to open it sees
     what looks like live footer configuration. Deleting here means the first
     theme save after this deploys cleans the file permanently. */
  delete settings.footer.col_shop_links;
  delete settings.footer.col_help_links;
  delete settings.footer.col_company_links;
  settings.brand_logos.logos        = brandLogos;
  settings.scrolling_ticker.items   = tickerItems.map(t => t.text || '');
  settings.testimonials.items       = testimonials;

  /* Mega menu arrays assigned wholesale so a deletion is a real deletion.
     Guarded on length: the Theme Editor form is the only thing that posts
     these, so an empty extraction means "not on this form" (a different
     admin screen, or a stale tab) rather than "the admin deleted all of
     them". Overwriting with [] in that case would silently wipe the menu.
     Deleting every row one at a time still works - the panel always posts
     the heading field, so an intentional empty list is distinguishable in
     the UI, and the renderer hides the column when the array is empty. */
  if (!settings.nav.vanities_mega) settings.nav.vanities_mega = {};
  if (megaTypeLinks.length)  settings.nav.vanities_mega.links       = megaTypeLinks;
  if (megaStyleLinks.length) settings.nav.vanities_mega.style_links = megaStyleLinks;

  /* Button templates, assigned wholesale so a deletion is a real deletion.
     Guarded on length for the same reason as the mega menus: an empty
     extraction means "this form did not carry them" - a different admin
     screen, or a tab opened before the panel existed - not "the admin
     deleted every button style". Overwriting with [] there would leave the
     site with no button styles at all.

     The five built-in keys cannot be deleted from the UI, so an intentional
     empty list is not reachable anyway. */
  if (buttonTemplates.length) {
    if (!settings.buttons) settings.buttons = {};
    settings.buttons.templates = buttonTemplates;
  }
  if (sectionOrder) settings.homepage_section_order = sectionOrder;

  return settings;
}

function _persistSettings(settings) {
  /* THE FILE WRITE USED TO BE DUPLICATED HERE — its own path join, its own
     mkdir, its own writeFileSync of the FULL object. It ran after
     themeSettings.save() had already written the same file, so this copy won,
     and it was the one writing every default back as an explicit value. Both
     now go through themeSettings.writeSettingsFile(), which stores only what
     differs from the defaults. Two writers of one file is how that problem
     survived unnoticed: thinning one would have been overwritten by the other.
     See the long note on thinForStorage in src/services/themeSettings.js. */
  themeSettings.writeSettingsFile(settings);
  // Also persist to DB so settings survive a fresh Hostinger deploy (file wipe).
  // persistToDb is fire-and-forget; errors are swallowed non-fatally inside the service.
  themeSettings.persistToDb(settings);
}

function _extractIndexedArray(body, prefix, fields) {
  const result = [];
  let i = 0;
  while (body[`${prefix}[${i}].${fields[0]}`] !== undefined) {
    const item = {};
    for (const f of fields) {
      let raw = body[`${prefix}[${i}].${f}`];
      // Handle checkbox+hidden pattern: body sends ['false','true'] when checked
      if (Array.isArray(raw)) raw = raw[raw.length - 1];
      item[f] = (raw === 'true') ? true : (raw === 'false') ? false : (raw || '');
    }
    result.push(item);
    i++;
  }
  return result;
}

/* ════════════════════════════════════════════════════════════════
   THEME PREVIEW (live split-screen)
   ════════════════════════════════════════════════════════════════ */

/**
 * POST /admin/theme/preview
 * Saves settings to disk and responds with { ok: true }.
 * Called by the live editor on every debounced field change.
 */
exports.themeSavePreview = (req, res) => {
  try {
    const settings = _buildSettingsFromBody(req.body);
    _persistSettings(settings);
    themeSettings.reload();
    req.session.tePreviewSettings = settings;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/**
 * POST /admin/theme/reorder
 * Saves homepage_section_order only (from sidebar drag-drop).
 */
exports.themeSaveOrder = (req, res) => {
  try {
    let order = req.body.order;
    if (typeof order === 'string') {
      try { order = JSON.parse(order); } catch(e) { order = null; }
    }
    if (!Array.isArray(order)) return res.status(400).json({ ok: false, error: 'Invalid order' });
    const settings = themeSettings.get();
    settings.homepage_section_order = order;
    _persistSettings(settings);
    themeSettings.reload();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/**
 * POST /admin/theme/duplicate
 * Dynamically duplicates any duplicatable section type to the next available _N slot.
 * Accepts { from } — the key the user clicked Duplicate on (base or any _N copy).
 * Strips the suffix to find the base type, scans the current order for all existing
 * slots of that type, and creates baseType_N where N = existing count + 1.
 */
exports.themeDuplicate = (req, res) => {
  try {
    const { from } = req.body || {};
    /* Keep in step with _DUPL_BASES in views/pages/index.ejs and in
       views/pages/admin/theme.ejs. A base listed here but missing from
       index.ejs produces a slot the admin can create and reorder but the
       homepage refuses to render. */
    const DUPLICATABLE_BASES = new Set([
      'image_with_text', 'before_after', 'video_text',
      'trust_band', 'parallax', 'testimonials',
      // Added 2026-09-05 alongside the brand/category/type filters — a copy
      // is only useful because each one can now be scoped differently.
      'featured_section', 'featured_models', 'categories_section',
    ]);

    // Derive base type (strips _2, _3, etc.)
    const baseType = (from || '').replace(/_\d+$/, '');
    if (!from || !DUPLICATABLE_BASES.has(baseType)) {
      return res.status(400).json({ ok: false, error: 'Not a duplicatable section type' });
    }

    const settings = themeSettings.get();
    const order = Array.isArray(settings.homepage_section_order)
      ? [...settings.homepage_section_order]
      : [];

    // Find all existing slots for this base type (base key + any _N variants)
    const slotRe = new RegExp('^' + baseType + '(_\\d+)?$');
    const existing = order.filter(k => slotRe.test(k));
    const nextN = existing.length + 1;
    const newKey = baseType + '_' + nextN;

    if (order.includes(newKey)) {
      return res.status(400).json({ ok: false, error: 'Slot ' + newKey + ' already exists in order' });
    }

    // Copy from the highest existing slot (so _3 copies _2's content, etc.)
    const copyFrom = existing[existing.length - 1] || baseType;
    if (!settings[copyFrom]) {
      return res.status(400).json({ ok: false, error: 'Source section data not found' });
    }

    settings[newKey] = JSON.parse(JSON.stringify(settings[copyFrom]));
    settings[newKey].enabled = true;

    // Insert immediately after the last existing slot
    const insertAfter = order.indexOf(copyFrom);
    if (insertAfter !== -1) order.splice(insertAfter + 1, 0, newKey);
    else order.push(newKey);
    settings.homepage_section_order = order;

    _persistSettings(settings);
    themeSettings.reload();
    res.json({ ok: true, newKey });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* ════════════════════════════════════════════════════════════════
   IMAGE UPLOAD  (theme editor AJAX — POST /admin/upload)
   ════════════════════════════════════════════════════════════════ */

// Wrap multer so errors return JSON instead of going to the HTML
// error handler (which breaks fetch().json() in the browser).
exports.uploadMiddleware = (req, res, next) => {
  _upload.single('image')(req, res, (err) => {
    if (err) {
      console.error('[Upload] multer error:', err.message);
      return res.status(400).json({ ok: false, error: err.message });
    }
    if (req.file && !_imageMagicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ ok: false, error: 'File content does not match its declared type.' });
    }
    next();
  });
};

exports.uploadImage = (req, res) => {
  if (!req.file) {
    console.error('[Upload] no file in req — possible field-name mismatch or empty body');
    return res.status(400).json({ ok: false, error: 'No file received. Check field name or file size.' });
  }
  const url = `/images/uploads/${req.file.filename}`;
  console.log('[Upload] saved:', req.file.path, '→', url);
  res.json({ ok: true, url });
};

/* GET /admin/upload/probe — diagnostic: verify upload dir is writable and served */
exports.uploadProbe = (req, res) => {
  const uploadDir = process.env.UPLOADS_IMG_PATH
    || path.join(__dirname, '../../public/images/uploads');
  const testFile  = path.join(uploadDir, '_probe.txt');
  const results   = { uploadDir, writable: false, staticUrl: '/images/uploads/_probe.txt', error: null };
  try {
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(testFile, 'probe ok');
    results.writable = true;
    fs.unlinkSync(testFile);
  } catch (e) {
    results.error = e.message;
  }
  res.json(results);
};

/* ════════════════════════════════════════════════════════════════
   RFLPOS SYNC
   ════════════════════════════════════════════════════════════════ */

/* GET /admin/sync/probe — diagnostic: test PHP proxy from Node.js */
exports.syncProbe = async (req, res) => {
  const https = require('https');
  const token  = process.env.BVO_SYNC_TOKEN || '';
  const base   = process.env.BVO_SYNC_URL || 'https://rflpos.com/bvo_sync.php';

  // Show which env vars are present (masks passwords)
  const env = {
    BVO_SYNC_TOKEN:   token ? `(set, ${token.length} chars)` : '*** NOT SET ***',
    BVO_SYNC_URL:     process.env.BVO_SYNC_URL || '(using default)',
    DB_HOST:          process.env.DB_HOST  || '(not set)',
    DB_NAME:          process.env.DB_NAME  || '(not set)',
    DB_USER:          process.env.DB_USER  || '(not set)',
    DB_PASS:          process.env.DB_PASS  ? '(set)' : '(not set)',
    RFLPOS_DB_NAME:   process.env.RFLPOS_DB_NAME  || '(not set)',
    RFLPOS_DB_HOST:   process.env.RFLPOS_DB_HOST  || '(not set)',
    RFLPOS_DB_USER:   process.env.RFLPOS_DB_USER  || '(not set)',
    RFLPOS_DB_PASS:   process.env.RFLPOS_DB_PASS  ? '(set)' : '(not set)',
    RFLPOS_DB_SOCKET: process.env.RFLPOS_DB_SOCKET || '(not set)',
  };

  function fetchUrl(url) {
    return new Promise((resolve) => {
      const r = https.get(url, { rejectUnauthorized: false }, (resp) => {
        let raw = '';
        resp.on('data', c => { raw += c; });
        resp.on('end', () => resolve({ status: resp.statusCode, body: raw.slice(0, 600) }));
      });
      r.on('error', e => resolve({ status: 'NET_ERROR', body: e.message }));
      r.setTimeout(12000, () => { r.destroy(); resolve({ status: 'TIMEOUT', body: 'no response in 12s' }); });
    });
  }

  const brandsUrl   = `${base}?token=${encodeURIComponent(token)}&action=brands`;
  const productsUrl = `${base}?token=${encodeURIComponent(token)}&action=products&brands=628,26,44`;

  const [br, pr] = await Promise.all([ fetchUrl(brandsUrl), fetchUrl(productsUrl) ]);

  res.json({
    env,
    brands:   { url: brandsUrl,   status: br.status, body: br.body },
    products: { url: productsUrl, status: pr.status, body: pr.body.slice(0, 300) },
  });
};

/* GET /admin/sync */
exports.syncPage = async (req, res) => {
  try {
    const [totalRow]   = await safeQuery(
      `SELECT COUNT(*) AS cnt FROM products WHERE source_flag='rflpos'`
    );
    const [liveRow]    = await safeQuery(
      `SELECT COUNT(*) AS cnt FROM products WHERE source_flag='rflpos' AND is_active=1`
    );
    const [pendingRow] = await safeQuery(
      `SELECT COUNT(*) AS cnt FROM products WHERE source_flag='rflpos' AND is_active=0`
    );
    const [lastLog]    = await safeQuery(
      `SELECT started_at FROM rflpos_sync_log WHERE sync_type='product' ORDER BY id DESC LIMIT 1`
    );

    const pending = await safeQuery(`
      SELECT p.id, p.name, p.sku, p.price, p.brand,
             pi.url AS primary_image_url,
             c.name AS category_name,
             i.qty_on_hand AS stock_qty
      FROM products p
      LEFT JOIN categories c     ON p.category_id  = c.id
      LEFT JOIN inventory  i     ON i.product_id   = p.id
      LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
      WHERE p.source_flag='rflpos' AND p.is_active=0
      ORDER BY p.brand, p.name
      LIMIT 200
    `);

    const logs = await safeQuery(
      `SELECT * FROM rflpos_sync_log WHERE sync_type='product' ORDER BY id DESC LIMIT 10`
    );

    // Load RFLPOS brand list for the brand filter UI (non-fatal if not connected yet)
    let rflBrands = [];
    try { rflBrands = await rflposSync.getRflBrands(); } catch {}

    res.render('pages/admin/sync', {
      layout:   'layouts/admin',
      pageTitle: 'RFLPOS Sync | BVO Admin',
      activePage: 'sync',
      flash: req.session.syncFlash || null,
      stats: {
        total:    totalRow?.cnt   || 0,
        live:     liveRow?.cnt    || 0,
        pending:  pendingRow?.cnt || 0,
        lastSync: lastLog?.started_at
                    ? new Date(lastLog.started_at).toLocaleString()
                    : null,
      },
      pending,
      logs,
      rflBrands,
      syncSettings: syncSettings.get(),
    });
    delete req.session.syncFlash;
  } catch (err) {
    console.error('[SYNC PAGE]', err);
    res.status(500).send('Error loading sync page');
  }
};

/* POST /admin/sync/run */
exports.syncRun = async (req, res) => {
  try {
    const result = await rflposSync.syncProducts();
    // If autoApprove is on, activate all newly synced products
    if (syncSettings.get().autoApprove) {
      await bvoPool.query(
        `UPDATE products SET is_active=1 WHERE source_flag='rflpos' AND is_active=0`
      );
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[SYNC RUN]', err);
    res.json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* POST /admin/sync/approve/:id */
exports.syncApprove = async (req, res) => {
  try {
    await bvoPool.query(
      `UPDATE products SET is_active=1 WHERE id=? AND source_flag='rflpos'`,
      [req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* POST /admin/sync/skip/:id */
exports.syncSkip = async (req, res) => {
  try {
    // Mark with a special status so it won't keep re-appearing after every sync
    // We set source_flag to 'rflpos_skipped' so the upsert won't re-add it as pending
    await bvoPool.query(
      `UPDATE products SET source_flag='rflpos_skipped' WHERE id=? AND source_flag='rflpos'`,
      [req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* POST /admin/sync/approve-all */
exports.syncApproveAll = async (req, res) => {
  try {
    await bvoPool.query(
      `UPDATE products SET is_active=1 WHERE source_flag='rflpos' AND is_active=0`
    );
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* ════════════════════════════════════════════════════════════════
   COLOR FAMILY REPORT  (Task #35)
   GET  /admin/products/color-report  — list all products with null color_family
   POST /admin/products/color-report  — bulk-assign a family + persist to color_mappings
   ════════════════════════════════════════════════════════════════ */

/* ── Ask the bundle builder to rebuild its catalogue ──────────────────
   Since 2026-09-24 the bundle builder serves a catalogue built nightly and
   stored in `bundle_catalogue`, rather than a 15-minute in-memory cache.
   That removed a 12-second wait from the page, and introduced a new way to
   be wrong: an admin edit lands in `products` immediately, every admin
   screen reads live and looks correct, and the storefront keeps yesterday's
   copy until 06:30 UTC. Nothing errors, so it reads as "my change didn't
   save".

   It bit once already — a Pebble Oak colour remap on 2026-09-24 showed the
   old swatch on every bundle card.

   Any handler that changes something the catalogue carries — price,
   colour_family, images, is_active, model — must call this. It is
   deliberately one named helper rather than an inline require in each
   caller, so the next one is a one-liner and shows up in a grep.

   Fire-and-forget, AFTER the response is decided: a full rebuild takes
   ~85ms but the admin must never wait on it, and a failure must never
   turn a successful save into an error page. */
function _rebuildBundleCatalogue(reason) {
  setImmediate(() => {
    try {
      require('./bundleController').bustBundleCache();
    } catch (e) {
      console.warn(`[admin] bundle catalogue rebuild failed (${reason}):`, e.message);
    }
  });
}

/* GET /admin/products/color-report */
exports.colorFamilyReport = async (req, res, next) => {
  try {
    const { FAMILIES } = require('../config/colorFamilies');

    const [
      unmappedColorRows,
      nullColorRow,
      allColorRows,
      mappingRows,
    ] = await Promise.all([
      // Products that have a color string but no family assigned
      safeQuery(`
        SELECT p.color, c.name AS category_name, c.id AS category_id,
               COUNT(*) AS product_count
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        WHERE p.color_family IS NULL
          AND p.color IS NOT NULL
          AND p.color <> ''
        GROUP BY p.color, p.category_id
        ORDER BY product_count DESC, p.color ASC
      `),
      // Products with no color string at all
      safeQueryOne(`
        SELECT COUNT(*) AS n FROM products
        WHERE color_family IS NULL AND (color IS NULL OR color = '')
      `),
      // ALL distinct vendor color strings with their current BVO family + saved mapping context
      safeQuery(`
        SELECT
          p.color                  AS vendor_color,
          p.color_family           AS family_key,
          COUNT(*)                 AS product_count,
          cm.context               AS context,
          cm.notes                 AS notes
        FROM products p
        LEFT JOIN color_mappings cm ON cm.vendor_color = p.color
        WHERE p.color IS NOT NULL AND p.color <> ''
        GROUP BY p.color, p.color_family, cm.context, cm.notes
        ORDER BY p.color_family ASC, p.color ASC
      `),
      // color_mappings rows (for context/notes lookup above, also used for saved count)
      safeQuery('SELECT vendor_color, context, family_key, notes FROM color_mappings ORDER BY vendor_color'),
    ]);

    const flash = req.session.flash || null;
    delete req.session.flash;

    res.render('pages/admin/color-report', {
      ...LAYOUT,
      pageTitle:        'Color Family Report | BVO Admin',
      activePage:       'color-report',
      flash,
      unmappedColors:   unmappedColorRows,
      nullColorCount:   nullColorRow?.n ?? 0,
      allColorRows,
      families:         FAMILIES,
      existingMappings: mappingRows,
    });
  } catch (err) { next(err); }
};

/* POST /admin/products/color-report
   Body: vendor_color, context ('cabinet'|'metal'), family_key
   Action: UPDATE products.color_family WHERE color = vendor_color
           UPSERT color_mappings row
*/
exports.colorFamilyApply = async (req, res, next) => {
  try {
    const vendorColor = (req.body.vendor_color || '').trim();
    const context     = (req.body.context     || 'cabinet').trim();
    const familyKey   = (req.body.family_key  || '').trim();
    const notes       = (req.body.notes       || '').trim() || null;

    if (!vendorColor || !familyKey) {
      req.session.flash = { type: 'error', msg: 'Vendor color and family key are required.' };
      return res.redirect('/admin/products/color-report');
    }

    // 1 — Bulk-update all products with this vendor color string
    const [updateResult] = await bvoPool.query(
      `UPDATE products SET color_family = ? WHERE color = ? AND color_family IS NULL`,
      [familyKey, vendorColor]
    );

    // 2 — Persist to color_mappings so future imports resolve this automatically
    await bvoPool.query(
      `INSERT INTO color_mappings (vendor_color, context, family_key, notes)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE family_key = VALUES(family_key), notes = VALUES(notes)`,
      [vendorColor, context, familyKey, notes]
    );

    const affected = updateResult.affectedRows ?? 0;

    /* Same reason as colorMappingUpdate below: the bundle builder reads a
       catalogue built nightly, so a colour change has to ask for a
       rebuild or the swatch stays stale until 06:30 UTC. */
    if (affected > 0) _rebuildBundleCatalogue('colour assign: ' + vendorColor);

    req.session.flash = {
      type: 'success',
      msg:  `"${vendorColor}" mapped to <strong>${familyKey}</strong> — ${affected} product(s) updated. Mapping saved to color_mappings.`,
    };
    res.redirect('/admin/products/color-report');
  } catch (err) { next(err); }
};

/* POST /admin/products/color-mapping/update
   Body: vendor_color, context, family_key, notes
   Updates the mapping row AND re-applies family to ALL products with that color.
*/
exports.colorMappingUpdate = async (req, res, next) => {
  try {
    const vendorColor = (req.body.vendor_color || '').trim();
    const context     = (req.body.context     || 'cabinet').trim();
    const familyKey   = (req.body.family_key  || '').trim();
    const notes       = (req.body.notes       || '').trim() || null;

    if (!vendorColor || !familyKey) {
      req.session.flash = { type: 'error', msg: 'Vendor color and family key are required.' };
      return res.redirect('/admin/products/color-report');
    }

    await bvoPool.query(
      `INSERT INTO color_mappings (vendor_color, context, family_key, notes)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE context = VALUES(context), family_key = VALUES(family_key), notes = VALUES(notes)`,
      [vendorColor, context, familyKey, notes]
    );

    const [updateResult] = await bvoPool.query(
      `UPDATE products SET color_family = ? WHERE color = ?`,
      [familyKey, vendorColor]
    );

    const affected = updateResult.affectedRows ?? 0;

    /* color_family drives the swatch on every bundle-builder card, so a
       remap has to reach the pre-built catalogue. Without this the change
       lands in `products` immediately — the colour report reads live and
       looks right — while the builder keeps yesterday's chip until the
       06:30 UTC rebuild. Reported 2026-09-24: "I changed pebble oak to med
       wood, however the color chip is not adjusting on the card."
       See bundleController.bustBundleCache. */
    if (affected > 0) _rebuildBundleCatalogue('colour remap: ' + vendorColor);

    req.session.flash = {
      type: 'success',
      msg:  `"${vendorColor}" remapped to <strong>${familyKey}</strong> — ${affected} product(s) updated.`,
    };
    res.redirect('/admin/products/color-report');
  } catch (err) { next(err); }
};

/* POST /admin/products/color-mapping/delete
   Body: vendor_color
   Removes the mapping entry (leaves products.color_family as-is).
*/
exports.colorMappingDelete = async (req, res, next) => {
  try {
    const vendorColor = (req.body.vendor_color || '').trim();
    if (!vendorColor) {
      req.session.flash = { type: 'error', msg: 'Vendor color is required.' };
      return res.redirect('/admin/products/color-report');
    }
    await bvoPool.query(`DELETE FROM color_mappings WHERE vendor_color = ?`, [vendorColor]);
    req.session.flash = { type: 'success', msg: `Mapping for "${vendorColor}" removed from color_mappings.` };
    res.redirect('/admin/products/color-report');
  } catch (err) { next(err); }
};

/* POST /admin/sync/settings */
exports.syncSaveSettings = (req, res) => {
  try {
    const { interval, autoApprove, allowedBrands } = req.body;
    syncSettings.save({
      interval,
      autoApprove:   !!autoApprove,
      allowedBrands: Array.isArray(allowedBrands)
                       ? allowedBrands.map(Number).filter(Boolean)
                       : [],
    });
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/* ════════════════════════════════════════════════════════════════
   CATEGORIES MANAGER
   ════════════════════════════════════════════════════════════════ */

/** GET /admin/categories */
exports.categoryList = async (req, res, next) => {
  try {
    const [rows] = await bvoPool.query(
      `SELECT c.id, c.slug, c.name, c.description, c.image_url,
              c.sort_order, c.is_active, c.display_mode,
              COUNT(p.id) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
       WHERE c.parent_id IS NULL
       GROUP BY c.id
       ORDER BY c.sort_order, c.name`
    );
    res.render('pages/admin/categories', {
      ...LAYOUT,
      pageTitle:  'Categories | BVO Admin',
      activePage: 'categories',
      flash:      req.session.flash || null,
      categories: rows,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/** POST /admin/categories — create */
exports.categoryCreate = async (req, res, next) => {
  try {
    const name        = (req.body.name        || '').trim();
    const slug        = (req.body.slug        || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const description = (req.body.description || '').trim();
    const sort_order  = parseInt(req.body.sort_order) || 0;
    const is_active   = req.body.is_active ? 1 : 0;
    const display_mode = (req.body.display_mode || 'product').trim();

    if (!name || !slug) {
      req.session.flash = { type: 'error', msg: 'Name and slug are required.' };
      return res.redirect('/admin/categories');
    }
    await bvoPool.query(
      `INSERT INTO categories (slug, name, description, sort_order, is_active, display_mode, parent_id)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      [slug, name, description, sort_order, is_active, display_mode]
    );
    req.session.flash = { type: 'success', msg: `Category "${name}" created.` };
    res.redirect('/admin/categories');
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Create failed: ' + err.message };
    res.redirect('/admin/categories');
  }
};

/** POST /admin/categories/:id/delete */
exports.categoryDelete = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const [[row]] = await bvoPool.query('SELECT name FROM categories WHERE id = ?', [id]);
    if (!row) {
      req.session.flash = { type: 'error', msg: 'Category not found.' };
      return res.redirect('/admin/categories');
    }
    await bvoPool.query('DELETE FROM categories WHERE id = ?', [id]);
    req.session.flash = { type: 'success', msg: `Category "${row.name}" deleted.` };
    res.redirect('/admin/categories');
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Delete failed: ' + err.message };
    res.redirect('/admin/categories');
  }
};

/** POST /admin/categories/:id/image/ajax — AJAX upload (returns JSON) */
// The image card lives inside the main category <form>, so a nested
// <form enctype="multipart/form-data"> would be invalid HTML and ignored
// by browsers. We use fetch() from the page JS instead.
exports.categoryImageAjaxMiddleware = (req, res, next) => {
  _upload.single('image')(req, res, (err) => {
    if (err) {
      console.error('[Category Upload] multer error:', err.message);
      return res.status(400).json({ ok: false, error: err.message });
    }
    if (req.file && !_imageMagicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ ok: false, error: 'File content does not match its declared type.' });
    }
    next();
  });
};

exports.categorySetImageAjax = async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    if (!req.file) {
      console.error('[Category Upload] no file received for category', id);
      return res.status(400).json({ ok: false, error: 'No file received. Only PNG, JPG, WebP under 10 MB.' });
    }
    const url = `/images/uploads/${req.file.filename}`;
    console.log('[Category Upload] saved:', req.file.path, '→', url);
    await bvoPool.query('UPDATE categories SET image_url = ? WHERE id = ?', [url, id]);
    res.json({ ok: true, url });
  } catch (err) {
    console.error('[Category Upload] DB error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/** POST /admin/categories/:id/image/remove — clear category image (returns JSON) */
exports.categoryRemoveImage = async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    await bvoPool.query('UPDATE categories SET image_url = NULL WHERE id = ?', [id]);
    console.log('[Category Image] removed for category', id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[Category Image] remove error:', err.message);
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/** POST /admin/categories/:id/image — legacy form POST (kept for safety, redirects) */
exports.categoryImageMiddleware = (req, res, next) => {
  _upload.single('image')(req, res, (err) => {
    if (err) {
      req.session.flash = { type: 'error', msg: 'Upload failed: ' + err.message };
      return res.redirect(`/admin/categories/${req.params.id}/edit`);
    }
    if (req.file && !_imageMagicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      req.session.flash = { type: 'error', msg: 'Upload failed: file content does not match its extension.' };
      return res.redirect(`/admin/categories/${req.params.id}/edit`);
    }
    next();
  });
};

exports.categorySetImage = async (req, res, next) => {
  const id = parseInt(req.params.id);
  try {
    if (!req.file) {
      req.session.flash = { type: 'error', msg: 'No image file received.' };
      return res.redirect(`/admin/categories/${id}/edit`);
    }
    const url = `/images/uploads/${req.file.filename}`;
    await bvoPool.query('UPDATE categories SET image_url = ? WHERE id = ?', [url, id]);
    req.session.flash = { type: 'success', msg: 'Image updated.' };
    res.redirect(`/admin/categories/${id}/edit`);
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Image upload failed: ' + err.message };
    res.redirect(`/admin/categories/${id}/edit`);
  }
};

/** POST /admin/categories/:id — update */
exports.categoryUpdate = async (req, res, next) => {
  const id = parseInt(req.params.id);
  try {
    const name         = (req.body.name         || '').trim();
    const slug         = (req.body.slug         || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const description  = (req.body.description  || '').trim();
    const sort_order   = parseInt(req.body.sort_order) || 0;
    const is_active    = req.body.is_active ? 1 : 0;
    const display_mode = (req.body.display_mode  || 'product').trim();
    const meta_title   = (req.body.meta_title    || '').trim() || null;
    const meta_desc    = (req.body.meta_desc     || '').trim() || null;
    // image_url may be set by the URL paste input or left blank to keep existing.
    // Empty string = keep existing (don't overwrite with null from a blank field).
    const image_url_raw = (req.body.image_url || '').trim();

    if (!name || !slug) {
      req.session.flash = { type: 'error', msg: 'Name and slug are required.' };
      return res.redirect(`/admin/categories/${id}/edit`);
    }

    // Only update image_url when the field is non-empty (avoids wiping an
    // uploaded image if the user saves the form without touching the URL field).
    const imageClause = image_url_raw ? ', image_url=?' : '';
    const params = [name, slug, description, sort_order, is_active, display_mode, meta_title, meta_desc];
    if (image_url_raw) params.push(image_url_raw);
    params.push(id);

    await bvoPool.query(
      `UPDATE categories
          SET name=?, slug=?, description=?, sort_order=?, is_active=?,
              display_mode=?, meta_title=?, meta_desc=?${imageClause}
        WHERE id = ?`,
      params
    );
    req.session.flash = { type: 'success', msg: 'Category saved.' };
    res.redirect(`/admin/categories/${id}/edit`);
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Save failed: ' + err.message };
    res.redirect(`/admin/categories/${id}/edit`);
  }
};

/** GET /admin/categories/new */
exports.categoryNew = (req, res) => {
  res.render('pages/admin/category-edit', {
    ...LAYOUT,
    pageTitle:  'New Category | BVO Admin',
    activePage: 'categories',
    flash:      req.session.flash || null,
    category:   null,
    isNew:      true,
  });
  delete req.session.flash;
};

/** GET /admin/categories/:id/edit */
exports.categoryEditPage = async (req, res, next) => {
  try {
    const [[category]] = await bvoPool.query(
      `SELECT id, slug, name, description, image_url, sort_order, is_active,
              display_mode, meta_title, meta_desc
       FROM categories WHERE id = ?`,
      [req.params.id]
    );
    if (!category) {
      req.session.flash = { type: 'error', msg: 'Category not found.' };
      return res.redirect('/admin/categories');
    }
    res.render('pages/admin/category-edit', {
      ...LAYOUT,
      pageTitle:  `Edit: ${category.name} | BVO Admin`,
      activePage: 'categories',
      flash:      req.session.flash || null,
      category,
      isNew:      false,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/* ════════════════════════════════════════════════════════════════
   MODEL GROUPS  — /admin/models
   Curated metadata overlay on top of auto-derived product models.
   The model_groups table is BVO-only (never touched by RFLPOS sync).
   ════════════════════════════════════════════════════════════════ */

let _mgTableReady = false;
async function _ensureModelGroupsTable() {
  if (_mgTableReady) return;

  // Create base table if it doesn't exist at all
  //
  // IDENTITY IS (model_name, brand) — never model_name alone. See
  // src/utils/modelKey.js. Two brands sell a "Bristol"; a UNIQUE on the
  // name alone made it impossible to curate the second one at all (the
  // admin form rejected it as a duplicate).
  //
  // brand is NOT NULL DEFAULT '' on purpose. MySQL treats NULLs as
  // distinct inside a UNIQUE index, so a nullable brand would let two
  // (Bristol, NULL) rows coexist while the constraint appeared to be
  // doing its job.
  await bvoPool.query(`
    CREATE TABLE IF NOT EXISTS model_groups (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      model_name       VARCHAR(255) NOT NULL,
      brand            VARCHAR(255) NOT NULL DEFAULT '',
      is_featured      TINYINT(1)  NOT NULL DEFAULT 0,
      sort_order       INT         NOT NULL DEFAULT 0,
      custom_image     VARCHAR(500)         DEFAULT NULL,
      image_alt        VARCHAR(255)         DEFAULT NULL,
      video_url        VARCHAR(500)         DEFAULT NULL,
      description      TEXT                 DEFAULT NULL,
      meta_title       VARCHAR(255)         DEFAULT NULL,
      meta_description TEXT                 DEFAULT NULL,
      og_image         VARCHAR(500)         DEFAULT NULL,
      /* Which product the model card leads with. NULL = old behaviour:
         cheapest price, smallest size, and whichever image MIN() lands on
         — three things chosen independently, so they need not describe the
         same product. Set it and all four agree. */
      default_sku      VARCHAR(64)          DEFAULT NULL,
      created_at       TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at       TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_model_brand (model_name, brand)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Patch any columns missing from an older schema (safe to re-run)
  const [cols] = await bvoPool.query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'model_groups'
  `);
  const existing = new Set(cols.map(c => c.COLUMN_NAME));

  const migrations = [
    { name: 'brand',            sql: "ADD COLUMN brand VARCHAR(255) NOT NULL DEFAULT '' AFTER model_name" },
    { name: 'is_featured',      sql: 'ADD COLUMN is_featured TINYINT(1) NOT NULL DEFAULT 0 AFTER model_name' },
    { name: 'sort_order',       sql: 'ADD COLUMN sort_order INT NOT NULL DEFAULT 0 AFTER is_featured' },
    { name: 'custom_image',     sql: 'ADD COLUMN custom_image VARCHAR(500) DEFAULT NULL AFTER sort_order' },
    { name: 'image_alt',        sql: 'ADD COLUMN image_alt VARCHAR(255) DEFAULT NULL AFTER custom_image' },
    { name: 'video_url',        sql: 'ADD COLUMN video_url VARCHAR(500) DEFAULT NULL AFTER image_alt' },
    { name: 'description',      sql: 'ADD COLUMN description TEXT DEFAULT NULL AFTER video_url' },
    { name: 'meta_title',       sql: 'ADD COLUMN meta_title VARCHAR(255) DEFAULT NULL AFTER description' },
    { name: 'meta_description', sql: 'ADD COLUMN meta_description TEXT DEFAULT NULL AFTER meta_title' },
    { name: 'og_image',         sql: 'ADD COLUMN og_image VARCHAR(500) DEFAULT NULL AFTER meta_description' },
    { name: 'default_sku',      sql: 'ADD COLUMN default_sku VARCHAR(64) DEFAULT NULL AFTER og_image' },
    { name: 'created_at',       sql: 'ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP' },
    { name: 'updated_at',       sql: 'ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' },
  ];
  for (const m of migrations) {
    if (!existing.has(m.name)) {
      await bvoPool.query(`ALTER TABLE model_groups ${m.sql}`);
      console.log(`[model_groups] Added column: ${m.name}`);
    }
  }

  /* ── Identity migration: model_name → (model_name, brand) ─────────────
     The array above only knows how to add columns, so the index swap and
     the brand backfill live here.

     Sequence matters. A table that just gained `brand` has it '' on every
     row. If we swapped the index and stopped there, the column would
     exist, every query selecting it would succeed, and every curated
     overlay would quietly stop matching — a working-looking no-op. So the
     backfill runs first, and the index swap only after.

     All three steps are guarded and idempotent; on the live database the
     equivalent DDL was already applied by hand, so every guard here is
     expected to be a no-op there. */
  const [mgIdx] = await bvoPool.query(`
    SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'model_groups'
  `);
  const idxNames = new Set(mgIdx.map(r => r.INDEX_NAME));

  if (!idxNames.has('uniq_model_brand')) {
    // Backfill brand from products before the composite key starts to matter.
    // Only touches rows still holding the '' default, so re-running is safe.
    // A model name matching more than one brand cannot be resolved
    // automatically — MIN() would pick one arbitrarily — so those are left
    // at '' and reported rather than guessed.
    const [ambiguous] = await bvoPool.query(`
      SELECT mg.model_name, COUNT(DISTINCT p.brand) AS n
      FROM model_groups mg
      JOIN products p ON p.model = mg.model_name AND p.is_active = 1
      WHERE mg.brand = ''
      GROUP BY mg.model_name
      HAVING n > 1
    `);
    for (const r of ambiguous) {
      console.warn(`[model_groups] "${r.model_name}" matches ${r.n} brands — brand left blank, set it in /admin/models`);
    }

    const [bf] = await bvoPool.query(`
      UPDATE model_groups mg
      JOIN (
        SELECT model, MIN(brand) AS brand
        FROM products
        WHERE is_active = 1 AND model IS NOT NULL AND model <> ''
        GROUP BY model
        HAVING COUNT(DISTINCT brand) = 1
      ) b ON b.model = mg.model_name
      SET mg.brand = b.brand
      WHERE mg.brand = ''
    `);
    if (bf.affectedRows) console.log(`[model_groups] Backfilled brand on ${bf.affectedRows} row(s)`);

    if (idxNames.has('model_name')) {
      await bvoPool.query('ALTER TABLE model_groups DROP INDEX model_name');
      console.log('[model_groups] Dropped UNIQUE(model_name)');
    }
    await bvoPool.query('ALTER TABLE model_groups ADD UNIQUE KEY uniq_model_brand (model_name, brand)');
    console.log('[model_groups] Added UNIQUE(model_name, brand)');
  }

  _mgTableReady = true;
}

/** GET /admin/models */
exports.modelList = async (req, res, next) => {
  try {
    await _ensureModelGroupsTable();

    /* All distinct (model, brand) pairs from products DB (with stats).
       GROUPED BY BRAND TOO — grouping on model alone would fold ER
       Vanities' Bristol and James Martin's into one admin row, and the
       product_count would silently be the sum of both. */
    const [productModels] = await bvoPool.query(`
      SELECT
        p.model                           AS model_name,
        p.brand                           AS brand,
        COUNT(*)                          AS product_count,
        MIN(p.price)                      AS price_from,
        COALESCE(
          MIN(CASE WHEN p.primary_image_url IS NOT NULL THEN p.primary_image_url END),
          MIN(pi.url)
        )                                 AS auto_image
      FROM products p
      LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
      JOIN categories c ON c.id = p.category_id AND c.slug = 'bathroom-vanities'
      WHERE p.is_active = 1 AND p.model IS NOT NULL AND p.model != ''
      GROUP BY p.model, p.brand
      ORDER BY COUNT(*) DESC
    `);

    // All model_groups records
    const [mgRows] = await bvoPool.query(
      `SELECT id, model_name, brand, is_featured, sort_order, custom_image, image_alt, video_url,
              description, meta_title, meta_description, og_image
       FROM model_groups ORDER BY sort_order, model_name, brand`
    );
    /* Keyed on (model_name, brand) via the shared modelKey() helper. The
       rows carry `model_name`, not `model`, so they are adapted at the
       call site rather than the key format being forked. */
    const mgKey = r => modelKey({ model: r.model_name, brand: r.brand });
    const mgMap = {};
    for (const r of mgRows) mgMap[mgKey(r)] = r;

    // Merge: each product model gets its model_groups overlay (if any)
    const models = productModels.map(pm => ({
      ...pm,
      mg: mgMap[mgKey(pm)] || null,
    }));

    // Also surface any model_groups rows whose (model, brand) no longer exists in products
    const pmKeys = new Set(productModels.map(mgKey));
    const orphans = mgRows.filter(r => !pmKeys.has(mgKey(r)));

    res.render('pages/admin/models', {
      ...LAYOUT,
      pageTitle:  'Model Groups | BVO Admin',
      activePage: 'models',
      flash:      req.session.flash || null,
      models,
      orphans,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/** GET /admin/models/new */
exports.modelNew = async (req, res, next) => {
  try {
    await _ensureModelGroupsTable();
    /* Dropdown of all (model, brand) pairs not yet in model_groups.
       DISTINCT on model alone would list "Bristol" once, and picking it
       could only ever create a row for whichever brand happened to sort
       first — the other brand would be permanently uncreatable. */
    const [allModels] = await bvoPool.query(`
      SELECT DISTINCT p.model AS model_name, p.brand AS brand
      FROM products p
      JOIN categories c ON c.id = p.category_id AND c.slug = 'bathroom-vanities'
      WHERE p.is_active = 1 AND p.model IS NOT NULL AND p.model != ''
      ORDER BY p.model, p.brand
    `);
    const [existing] = await bvoPool.query(`SELECT model_name, brand FROM model_groups`);
    const mgKey = r => modelKey({ model: r.model_name, brand: r.brand });
    const existingSet = new Set(existing.map(mgKey));
    const available = allModels.filter(r => !existingSet.has(mgKey(r)));

    res.render('pages/admin/model-edit', {
      ...LAYOUT,
      pageTitle:  'New Model Group | BVO Admin',
      activePage: 'models',
      flash:      req.session.flash || null,
      mg:         null,
      isNew:      true,
      available,
      /* Passed empty rather than omitted. A missing EJS local is a hard
         render error, not a falsy value, so leaving it out would break the
         new-model page the moment the template mentions it. There is
         nothing to list anyway — the record has no model yet. */
      variants:   [],
      query:      req.query,   // pass ?model= pre-fill
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/** GET /admin/models/:id/edit */
exports.modelEditPage = async (req, res, next) => {
  try {
    await _ensureModelGroupsTable();
    const id = parseInt(req.params.id);
    const [[mg]] = await bvoPool.query(
      `SELECT * FROM model_groups WHERE id = ?`, [id]
    );
    if (!mg) {
      req.session.flash = { type: 'error', msg: 'Model group not found.' };
      return res.redirect('/admin/models');
    }

    /* Products this model card can lead with. Scoped by (model, brand) —
       model alone would list James Martin's Bristol SKUs on the ER
       Vanities record. Ordered smallest-and-cheapest first because that is
       what the card does today, so the current default reads as the first
       option rather than being buried. */
    let variants = [];
    try {
      const [rows] = await bvoPool.query(`
        SELECT p.sku, p.name, p.price, p.width_in, p.color, p.product_type,
               COALESCE(p.primary_image_url, pi.url) AS image_url
        FROM products p
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE p.is_active = 1 AND p.model = ? AND p.brand = ?
        GROUP BY p.id
        ORDER BY p.width_in ASC, p.price ASC
      `, [mg.model_name, mg.brand || '']);
      variants = rows;
    } catch (err) {
      console.warn('[modelEditPage] variant list failed:', err.message);
    }

    res.render('pages/admin/model-edit', {
      ...LAYOUT,
      pageTitle:  `Edit: ${mg.model_name} | BVO Admin`,
      activePage: 'models',
      flash:      req.session.flash || null,
      mg,
      isNew:      false,
      available:  [],
      variants,
    });
    delete req.session.flash;
  } catch (err) { next(err); }
};

/** POST /admin/models — create */
exports.modelCreate = async (req, res, next) => {
  try {
    await _ensureModelGroupsTable();
    /* brand is half the identity — see src/utils/modelKey.js.

       The new-record <select> posts a single "model||brand" value so the
       pair cannot be separated in transit; the free-text fallback posts
       model_name and brand as two fields. Handle both. Split on the FIRST
       separator so a brand containing "||" (none do, but) cannot swallow
       part of the model name. '' rather than NULL keeps the column NOT
       NULL and the composite UNIQUE meaningful. */
    let   model_name       = (req.body.model_name       || '').trim();
    let   brand            = (req.body.brand            || '').trim();
    const sepAt = model_name.indexOf('||');
    if (sepAt !== -1) {
      brand      = model_name.slice(sepAt + 2).trim();
      model_name = model_name.slice(0, sepAt).trim();
    }
    const is_featured      = req.body.is_featured      ? 1 : 0;
    const sort_order       = parseInt(req.body.sort_order)      || 0;
    const custom_image     = (req.body.custom_image     || '').trim() || null;
    const image_alt        = (req.body.image_alt        || '').trim() || null;
    const video_url        = (req.body.video_url        || '').trim() || null;
    const description      = (req.body.description      || '').trim() || null;
    const meta_title       = (req.body.meta_title       || '').trim() || null;
    const meta_description = (req.body.meta_description || '').trim() || null;
    const og_image         = (req.body.og_image         || '').trim() || null;

    if (!model_name) {
      req.session.flash = { type: 'error', msg: 'Model name is required.' };
      return res.redirect('/admin/models/new');
    }
    /* Reject a blank brand rather than storing one. A brand-less row
       matches no product, so it would save cleanly, appear in the admin
       list, and never affect the site — the exact failure this whole
       change exists to remove. */
    if (!brand) {
      req.session.flash = { type: 'error', msg: 'Brand is required — a model group with no brand matches no products.' };
      return res.redirect('/admin/models/new?model=' + encodeURIComponent(model_name));
    }
    const [result] = await bvoPool.query(
      `INSERT INTO model_groups
         (model_name, brand, is_featured, sort_order, custom_image, image_alt, video_url,
          description, meta_title, meta_description, og_image)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [model_name, brand, is_featured, sort_order, custom_image, image_alt, video_url,
       description, meta_title, meta_description, og_image]
    );
    req.session.flash = {
      type: 'success',
      msg:  `Model "${model_name}${brand ? ' — ' + brand : ''}" created.`,
    };
    res.redirect(`/admin/models/${result.insertId}/edit`);
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Create failed: ' + err.message };
    res.redirect('/admin/models/new');
  }
};

/** POST /admin/models/:id — update */
exports.modelUpdate = async (req, res, next) => {
  const id = parseInt(req.params.id);
  try {
    await _ensureModelGroupsTable();
    const is_featured      = req.body.is_featured      ? 1 : 0;
    const sort_order       = parseInt(req.body.sort_order)      || 0;
    const custom_image     = (req.body.custom_image     || '').trim() || null;
    const image_alt        = (req.body.image_alt        || '').trim() || null;
    const video_url        = (req.body.video_url        || '').trim() || null;
    const description      = (req.body.description      || '').trim() || null;
    const meta_title       = (req.body.meta_title       || '').trim() || null;
    const meta_description = (req.body.meta_description || '').trim() || null;
    const og_image         = (req.body.og_image         || '').trim() || null;
    // '' (the "auto" option) is stored as NULL so the card falls back to
    // its original behaviour rather than looking for a SKU named "".
    const default_sku      = (req.body.default_sku      || '').trim() || null;

    await bvoPool.query(
      `UPDATE model_groups
          SET is_featured=?, sort_order=?, custom_image=?, image_alt=?, video_url=?,
              description=?, meta_title=?, meta_description=?, og_image=?, default_sku=?
        WHERE id = ?`,
      [is_featured, sort_order, custom_image, image_alt, video_url,
       description, meta_title, meta_description, og_image, default_sku, id]
    );
    req.session.flash = { type: 'success', msg: 'Model group saved.' };
    res.redirect(`/admin/models/${id}/edit`);
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Save failed: ' + err.message };
    res.redirect(`/admin/models/${id}/edit`);
  }
};

/** POST /admin/models/:id/delete */
exports.modelDelete = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    /* brand is in the confirmation copy because two rows can now share a
       model name — "Model Bristol removed" would be ambiguous. */
    const [[row]] = await bvoPool.query('SELECT model_name, brand FROM model_groups WHERE id = ?', [id]);
    if (!row) {
      req.session.flash = { type: 'error', msg: 'Model group not found.' };
      return res.redirect('/admin/models');
    }
    await bvoPool.query('DELETE FROM model_groups WHERE id = ?', [id]);
    req.session.flash = {
      type: 'success',
      msg:  `Model "${row.model_name}${row.brand ? ' — ' + row.brand : ''}" removed from management.`,
    };
    res.redirect('/admin/models');
  } catch (err) {
    req.session.flash = { type: 'error', msg: 'Delete failed: ' + err.message };
    res.redirect('/admin/models');
  }
};

/** POST /admin/models/:id/featured — AJAX toggle is_featured */
exports.modelToggleFeatured = async (req, res) => {
  try {
    const id    = parseInt(req.params.id);
    const value = req.body.featured ? 1 : 0;
    await bvoPool.query('UPDATE model_groups SET is_featured = ? WHERE id = ?', [value, id]);
    res.json({ ok: true, featured: !!value });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/** Multer middleware for model image AJAX upload */
exports.modelImageAjaxMiddleware = (req, res, next) => {
  _upload.single('image')(req, res, (err) => {
    if (err) {
      console.error('[Model Upload] multer error:', err.message);
      return res.status(400).json({ ok: false, error: err.message });
    }
    if (req.file && !_imageMagicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ ok: false, error: 'File content does not match its declared type.' });
    }
    next();
  });
};

/** POST /admin/models/:id/image/ajax */
exports.modelSetImageAjax = async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: 'No file received.' });
    const url = `/images/uploads/${req.file.filename}`;
    await bvoPool.query('UPDATE model_groups SET custom_image = ? WHERE id = ?', [url, id]);
    res.json({ ok: true, url });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};

/** POST /admin/models/:id/image/remove */
exports.modelRemoveImage = async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    await bvoPool.query('UPDATE model_groups SET custom_image = NULL WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
  }
};
