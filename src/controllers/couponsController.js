'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   couponsController.js — the admin half of coupons.

   Create, edit, pause. Never delete: a redemption points at a coupon row,
   and a campaign post-mortem a year later needs the definition to still
   exist. The table has a FOREIGN KEY with ON DELETE RESTRICT so a stray
   DELETE fails loudly rather than orphaning money that was given away.

   The rules live in config/couponRules.js. This file validates input
   against the SAME allow-lists the storefront reads, which is what stops
   an admin creating a coupon the checkout will silently refuse.
   ═══════════════════════════════════════════════════════════════════════════ */

const { bvoPool } = require('../config/database');
const Coupon = require('../models/Coupon');
const rules  = require('../config/couponRules');

const LAYOUT = { layout: 'layouts/admin' };

/* Flash through the session, cleared on read — same pattern as the other
   admin pages so a refresh does not repeat the message. */
function takeFlash(req) {
  const f = req.session && req.session.couponFlash;
  if (req.session) req.session.couponFlash = null;
  return f || null;
}
function setFlash(req, type, msg) {
  if (req.session) req.session.couponFlash = { type, msg };
}

/* ── GET /admin/coupons ──────────────────────────────────────────── */
exports.list = async (req, res, next) => {
  try {
    const coupons = await Coupon.listForAdmin();
    res.render('pages/admin/coupons', {
      ...LAYOUT,
      activePage: 'coupons',
      pageTitle:  'Coupons',
      coupons,
      flash: takeFlash(req),
      /* Exported so the view never hard-codes a status string that could
         drift from what the storefront treats as spendable. */
      STATUSES: rules.STATUSES,
      now: new Date(),
    });
  } catch (err) { next(err); }
};

/* ── GET /admin/coupons/new  and  /admin/coupons/:id ─────────────── */
exports.form = async (req, res, next) => {
  try {
    const isNew = !req.params.id;
    const coupon = isNew ? null : await Coupon.findById(req.params.id);
    if (!isNew && !coupon) return res.status(404).send('Coupon not found');

    /* The results, beside the definition. A campaign's worth is the sum of
       what it actually gave away, and putting that on the edit page is the
       difference between campaign_name being a label and being a report. */
    const redemptions = coupon ? await Coupon.redemptionsFor(coupon.id, 100) : [];

    res.render('pages/admin/coupon-edit', {
      ...LAYOUT,
      activePage: 'coupons',
      pageTitle:  isNew ? 'New coupon' : `Coupon ${coupon.code}`,
      coupon, redemptions, isNew,
      flash: takeFlash(req),
      TYPES: rules.TYPES, STATUSES: rules.STATUSES,
      MAX_PCT: rules.MAX_COUPON_PCT,
    });
  } catch (err) { next(err); }
};

/**
 * Turn the form body into columns, validated.
 *
 * ⚠️ VALIDATED AGAINST couponRules' OWN ALLOW-LISTS, NOT AGAINST A LIST
 * TYPED HERE. A second copy would drift, and the drift is invisible: the
 * admin saves happily and the checkout refuses the coupon, with nothing
 * connecting the two. Same reasoning as the sale ENUM guard.
 */
function fieldsFromBody(body, actor) {
  const str = (v, max) => {
    const s = String(v == null ? '' : v).trim();
    return s ? s.slice(0, max) : null;
  };
  const numOrNull = (v) => {
    const s = String(v == null ? '' : v).trim();
    if (s === '') return null;
    const n = parseFloat(s);
    /* ⚠️ Number('') === 0 and Number(null) === 0 — both finite, both
       "valid" by accident. The blank case is handled above precisely so
       that a cleared box becomes NULL (no limit) rather than 0 (a limit
       of zero, which would make the coupon unusable on its first try). */
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const type = rules.ALLOWED_TYPES.has(body.discount_type) ? body.discount_type : null;
  let value = numOrNull(body.discount_value);
  if (type === rules.TYPES.PERCENT && value != null) {
    /* Clamped at the WRITE as well as the read, so the admin sees the
       figure that will actually apply instead of typing 90 and quietly
       getting 60. */
    value = Math.min(value, rules.MAX_COUPON_PCT);
  }

  const status = Object.values(rules.STATUSES).includes(body.status)
    ? body.status : rules.STATUSES.DRAFT;

  return {
    code:          rules.normalize(body.code).slice(0, 40),
    campaign_name: str(body.campaign_name, 120),
    notes:         str(body.notes, 65535),
    discount_type:  type,
    discount_value: value,
    starts_at:     str(body.starts_at, 32),
    ends_at:       str(body.ends_at, 32),
    status,
    min_subtotal:          numOrNull(body.min_subtotal),
    max_uses_total:        numOrNull(body.max_uses_total),
    max_uses_per_customer: numOrNull(body.max_uses_per_customer),
    /* Default ON. An unchecked checkbox sends no key at all, so a missing
       key must mean... TRUE here, which is the opposite of the usual
       checkbox rule and is deliberate: the owner's decision is that a
       coupon does NOT stack on a sale unless someone deliberately says it
       may. `=== '0'` makes the permissive case the one that must be
       explicitly chosen. */
    excludes_sale_items: body.excludes_sale_items === '0' ? 0 : 1,
    created_by: actor || 'admin',
  };
}

/* ── POST /admin/coupons  and  /admin/coupons/:id ────────────────── */
exports.save = async (req, res, next) => {
  try {
    const isNew = !req.params.id;
    const d = fieldsFromBody(req.body, req.session && req.session.adminUser);

    if (!d.code) {
      setFlash(req, 'error', 'A code is required.');
      return res.redirect(isNew ? '/admin/coupons/new' : `/admin/coupons/${req.params.id}`);
    }
    if (!d.discount_type || !(d.discount_value > 0)) {
      setFlash(req, 'error', 'Choose a discount type and enter an amount greater than zero.');
      return res.redirect(isNew ? '/admin/coupons/new' : `/admin/coupons/${req.params.id}`);
    }

    if (isNew) {
      const cols = Object.keys(d);
      await bvoPool.query(
        `INSERT INTO coupons (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map(c => d[c])
      );
      setFlash(req, 'success', `Coupon ${d.code} created. It is ${d.status} — only an active code can be used.`);
    } else {
      delete d.created_by;          // never rewrite who made it
      const cols = Object.keys(d);
      await bvoPool.query(
        `UPDATE coupons SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`,
        [...cols.map(c => d[c]), req.params.id]
      );
      setFlash(req, 'success', `Coupon ${d.code} saved.`);
    }
    return res.redirect('/admin/coupons');

  } catch (err) {
    /* The one error an admin will actually hit: two coupons with the same
       code. The UNIQUE key is doing its job; say so in words rather than
       showing a stack trace. */
    if (err && err.code === 'ER_DUP_ENTRY') {
      setFlash(req, 'error', 'That code already exists. Codes must be unique.');
      return res.redirect(req.params.id ? `/admin/coupons/${req.params.id}` : '/admin/coupons/new');
    }
    return next(err);
  }
};

/* ── POST /admin/coupons/:id/status ──────────────────────────────── */
/* Pause or re-activate from the list, without opening the editor. The
   fast path for "turn that off now", which is what someone wants when a
   code is being abused. */
exports.setStatus = async (req, res) => {
  try {
    const status = String(req.body && req.body.status || '');
    if (!Object.values(rules.STATUSES).includes(status)) {
      return res.status(400).json({ ok: false, error: 'Unknown status' });
    }
    await bvoPool.query('UPDATE coupons SET status = ? WHERE id = ?', [status, req.params.id]);
    return res.json({ ok: true, status });
  } catch (err) {
    console.error('[couponsController.setStatus]', err);
    return res.status(500).json({ ok: false, error: 'Could not change the status.' });
  }
};
