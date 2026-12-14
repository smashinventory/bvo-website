'use strict';

/**
 * returnsController.js
 * Returns workflow: request, approve/deny, receive, inspect, resolve.
 *
 * Admin routes:
 *   GET  /admin/returns                   — returns queue (RAG)
 *   GET  /admin/returns/:id               — return detail
 *   POST /admin/orders/:orderId/returns   — open a new return request (admin-initiated)
 *   POST /admin/returns/:id/approve       — approve + issue RA number
 *   POST /admin/returns/:id/deny          — deny with notes
 *   POST /admin/returns/:id/receive       — mark received + capture condition
 *   POST /admin/returns/:id/resolve       — set resolution AND issue the
 *                                           Stripe refund for a
 *                                           full_refund / partial_refund
 */

const { bvoPool } = require('../config/database');
const brevo       = require('../services/brevoService');
/* The refund path. Until 2026-12-14 this controller recorded refund
   amounts and emailed customers about them without ever calling Stripe. */
const stripePay   = require('../services/stripeService');

const LAYOUT = { layout: 'layouts/admin' };

/* Was `.catch(() => [])` — every DB error swallowed with no log and no
   signal, so a broken query was indistinguishable from an empty table.
   See src/db/query.js for what that cost us. */
const { safeQuery, safeQueryOne, mustQuery, mustAffect } =
  require('../db/query')('returns');

/* ── Helpers ──────────────────────────────────────────────────── */
function genReturnNumber() {
  const d = new Date();
  return `RET-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${Math.floor(Math.random()*9000)+1000}`;
}

function genRaNumber() {
  return `RA-${Date.now().toString(36).toUpperCase()}`;
}

function computeRag(ret) {
  const now = Date.now();
  const age = (now - new Date(ret.requested_at).getTime()) / 36e5; // hours

  if (ret.status === 'resolved' || ret.status === 'denied') return 'green';
  if (ret.status === 'requested' && age > 24) return 'red';
  if (ret.status === 'approved'  && !ret.ra_number) return 'red';
  if (ret.status === 'received'  && !ret.condition_on_receipt) return 'yellow';
  if (ret.status === 'inspected' && age > 5 * 24) return 'red'; // 5 days since requested
  if (['requested','approved','in_transit'].includes(ret.status)) return 'yellow';
  return 'green';
}

/* ═══════════════════════════════════════════════════════════════
   RETURNS QUEUE
   ═══════════════════════════════════════════════════════════════ */
exports.list = async (req, res, next) => {
  try {
    const status = req.query.status || '';
    let where = 'WHERE 1=1';
    const params = [];
    if (status) { where += ' AND r.status = ?'; params.push(status); }

    const returns = await safeQuery(
      `SELECT r.*, o.order_number, o.id AS order_id,
              COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       ${where}
       ORDER BY r.requested_at DESC`, params
    );

    returns.forEach(r => { r.rag = computeRag(r); });
    const ragCounts = { red: 0, yellow: 0, green: 0 };
    returns.forEach(r => ragCounts[r.rag]++);

    res.render('pages/admin/orders/returns', {
      ...LAYOUT,
      activePage: 'returns',
      pageTitle:  'Returns Queue',
      flash:      null,
      returns,
      status,
      ragCounts,
    });
  } catch (err) { next(err); }
};

/* ═══════════════════════════════════════════════════════════════
   OPEN A RETURN (admin-initiated on behalf of customer)
   ═══════════════════════════════════════════════════════════════ */
exports.openReturn = async (req, res) => {
  try {
    const orderId = parseInt(req.params.orderId);
    const { reason, customer_notes } = req.body;
    const VALID_REASONS = ['damaged','defective','wrong_item','changed_mind','not_as_described','other'];
    if (!VALID_REASONS.includes(reason)) return res.status(400).json({ ok: false, error: 'Invalid reason' });

    const returnNumber = genReturnNumber();
    await bvoPool.query(
      `INSERT INTO order_returns (order_id, return_number, status, reason, customer_notes)
       VALUES (?, ?, 'requested', ?, ?)`,
      [orderId, returnNumber, reason, customer_notes || null]
    );
    return res.json({ ok: true, return_number: returnNumber });
  } catch (err) {
    console.error('[returnsController.openReturn]', err);
    return res.status(500).json({ ok: false, error: 'Could not open return' });
  }
};

/* ═══════════════════════════════════════════════════════════════
   APPROVE + ISSUE RA NUMBER
   ═══════════════════════════════════════════════════════════════ */
exports.approve = async (req, res) => {
  const conn = await bvoPool.getConnection();
  try {
    const id = parseInt(req.params.id);
    const { admin_notes } = req.body;
    const raNumber = genRaNumber();

    const [[ret]] = await conn.query(
      `SELECT r.*, o.guest_email, c.email AS customer_email,
              COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name,
              oi.name AS product_name
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE r.id = ? LIMIT 1`, [id]
    );
    if (!ret) return res.status(404).json({ ok: false, error: 'Return not found' });

    await conn.query(
      `UPDATE order_returns SET status='approved', ra_number=?, admin_notes=?, approved_at=NOW()
       WHERE id=?`, [raNumber, admin_notes || null, id]
    );

    // Send RA email to customer
    const customerEmail = ret.customer_email || ret.guest_email;
    if (customerEmail) {
      await brevo.sendTemplate('return_approved', customerEmail, {
        customer_first_name: (ret.customer_name || '').split(' ')[0] || 'there',
        ra_number:           raNumber,
        resolution_type:     'refund or replacement',
        refund_timeline:     '5–7',
      });
    }

    return res.json({ ok: true, ra_number: raNumber });
  } catch (err) {
    console.error('[returnsController.approve]', err);
    return res.status(500).json({ ok: false, error: 'Server error' });
  } finally {
    conn.release();
  }
};

/* ═══════════════════════════════════════════════════════════════
   DENY RETURN
   ═══════════════════════════════════════════════════════════════ */
exports.deny = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { admin_notes } = req.body;

    await bvoPool.query(
      `UPDATE order_returns SET status='denied', resolution='denied', admin_notes=?, resolved_at=NOW()
       WHERE id=?`, [admin_notes || null, id]
    );

    return res.json({ ok: true });
  } catch (err) {
    console.error('[returnsController.deny]', err);
    return res.status(500).json({ ok: false, error: 'Server error' });
  }
};

/* ═══════════════════════════════════════════════════════════════
   MARK RECEIVED + CAPTURE CONDITION
   ═══════════════════════════════════════════════════════════════ */
exports.receive = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { condition_on_receipt, admin_notes } = req.body;
    const VALID = ['good','minor_damage','major_damage','missing_parts'];
    if (!VALID.includes(condition_on_receipt)) return res.status(400).json({ ok: false, error: 'Invalid condition' });

    await bvoPool.query(
      `UPDATE order_returns
       SET status='received', condition_on_receipt=?, admin_notes=CONCAT(COALESCE(admin_notes,''), '\n[Received] ', ?), received_at=NOW()
       WHERE id=?`,
      [condition_on_receipt, admin_notes || 'No notes.', id]
    );

    return res.json({ ok: true });
  } catch (err) {
    console.error('[returnsController.receive]', err);
    return res.status(500).json({ ok: false, error: 'Server error' });
  }
};

/* ═══════════════════════════════════════════════════════════════
   RESOLVE RETURN
   ═══════════════════════════════════════════════════════════════ */
exports.resolve = async (req, res) => {
  const conn = await bvoPool.getConnection();
  try {
    const id = parseInt(req.params.id);
    /* `refund_amount` is LET, not const: it is overwritten below with the
       figure Stripe actually paid back, so the return row records what
       happened rather than what the form asked for. */
    let   { refund_amount } = req.body;
    const { resolution, admin_notes, vendor_claim_filed, vendor_claim_number } = req.body;
    const VALID = ['full_refund','partial_refund','replacement','denied'];
    if (!VALID.includes(resolution)) return res.status(400).json({ ok: false, error: 'Invalid resolution' });

    const [[ret]] = await conn.query(
      `SELECT r.*, o.guest_email, c.email AS customer_email,
              o.total AS order_total, o.order_number,
              o.payment_transaction_id, o.payment_status,
              COALESCE(o.refunded_total, 0) AS already_refunded,
              COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name,
              oi.name AS product_name
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE r.id = ? LIMIT 1`, [id]
    );
    if (!ret) return res.status(404).json({ ok: false, error: 'Return not found' });

    /* ══════════════════════════════════════════════════════════════════
       MOVE THE MONEY FIRST, THEN RECORD THE RESOLUTION.
       ──────────────────────────────────────────────────────────────────
       ⚠️ ORDER MATTERS AND IT IS NOT ARBITRARY. Until 2026-12-14 this
       handler wrote refund_amount into the row and sent the customer a
       "Full Refund of $1,060.00" email WITHOUT EVER CALLING STRIPE —
       stripeService.refund existed, complete, and nothing in the codebase
       called it. So the return said refunded, the customer was told
       refunded, and the money was still in the account.

       Refunding first means a Stripe failure stops here: the return stays
       in 'received', nothing is recorded, and no email goes out claiming
       money that did not move. The admin sees Stripe's own error and can
       act on it. The reverse order would leave a resolved return with a
       refund_amount and no refund behind it — the exact state this code
       was already producing.
       ══════════════════════════════════════════════════════════════════ */
    const WANTS_MONEY = ['full_refund', 'partial_refund'].includes(resolution);
    let refundResult = null;

    if (WANTS_MONEY) {
      const orderTotal = parseFloat(ret.order_total) || 0;
      const already    = parseFloat(ret.already_refunded) || 0;
      const remaining  = Math.round((orderTotal - already) * 100) / 100;

      /* full_refund with no amount typed means the rest of the order.
         partial_refund REQUIRES a figure — "partial" with no number is not
         a decision anyone can act on, and defaulting it to the remainder
         would turn a mis-click into a full refund. */
      let amount;
      if (resolution === 'full_refund'
          && (refund_amount === undefined || refund_amount === null
              || String(refund_amount).trim() === '')) {
        amount = remaining;
      } else {
        amount = parseFloat(refund_amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({
            ok: false,
            error: 'Enter the refund amount (greater than zero).',
          });
        }
        amount = Math.round(amount * 100) / 100;
      }

      if (!['captured', 'partially_refunded'].includes(ret.payment_status)) {
        return res.status(400).json({
          ok: false,
          error: ret.payment_status === 'auth_only'
            ? `Order ${ret.order_number} was authorized but never captured — `
              + 'nothing was charged, so there is nothing to refund. Release the hold instead.'
            : `Order ${ret.order_number} has payment status '${ret.payment_status}' — `
              + 'only a captured payment can be refunded.',
        });
      }
      if (!ret.payment_transaction_id) {
        return res.status(400).json({ ok: false, error: 'No PaymentIntent on the order.' });
      }
      if (remaining <= 0) {
        return res.status(400).json({
          ok: false,
          error: `Order ${ret.order_number} is already fully refunded `
               + `($${already.toFixed(2)} of $${orderTotal.toFixed(2)}).`,
        });
      }
      if (amount > remaining) {
        return res.status(400).json({
          ok: false,
          error: `Only $${remaining.toFixed(2)} is left to refund on order ${ret.order_number}`
               + (already > 0 ? ` ($${already.toFixed(2)} already refunded).` : '.'),
        });
      }

      /* Scoped to THIS return, so resolving two returns on one order for
         the same amount does not collide on Stripe's idempotency key and
         silently refund once. See stripeService.refund. */
      refundResult = await stripePay.refund(
        ret.payment_transaction_id, amount, `ret${id}`
      );
      if (!refundResult.ok) {
        /* Nothing written, nothing emailed. */
        return res.status(502).json({
          ok: false,
          error: `Stripe refused the refund: ${refundResult.error}`,
        });
      }

      const paidBack  = Number.isFinite(refundResult.amount) ? refundResult.amount : amount;
      const newTotal  = Math.round((already + paidBack) * 100) / 100;
      const fullyBack = newTotal >= orderTotal - 0.005;

      await conn.query(
        `UPDATE orders
            SET refunded_total = ?, refunded_at = NOW(), last_refund_id = ?,
                payment_status = ?
          WHERE id = ?`,
        [newTotal, refundResult.refundId,
         fullyBack ? 'refunded' : 'partially_refunded', ret.order_id]
      );
      /* Only a FULL refund moves the order's own status. A delivered order
         with one item back is still delivered. */
      if (fullyBack) {
        await conn.query(
          `UPDATE orders SET status = 'refunded' WHERE id = ? AND status <> 'refunded'`,
          [ret.order_id]
        );
      }
      await conn.query(
        `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
         VALUES (?, 'payment_refunded', NULL, ?, ?, ?)`,
        [ret.order_id, fullyBack ? 'refunded' : null,
         req.session?.adminUser || 'admin',
         `Refunded $${paidBack.toFixed(2)} for return ${ret.return_number} — ${refundResult.refundId}`]
      );

      /* The figure recorded on the return is now what STRIPE paid back,
         not what the form asked for. */
      refund_amount = paidBack;
    }

    await conn.query(
      `UPDATE order_returns
       SET status='resolved', resolution=?, refund_amount=?, admin_notes=?,
           vendor_claim_filed=?, vendor_claim_number=?, resolved_at=NOW(),
           refund_id=?, refunded_at=${refundResult ? 'NOW()' : 'refunded_at'}
       WHERE id=?`,
      [resolution, refund_amount || null, admin_notes || null,
       vendor_claim_filed ? 1 : 0, vendor_claim_number || null,
       refundResult ? refundResult.refundId : null, id]
    );

    // Resolution label for email
    const resolutionLabel = {
      full_refund:     'Full Refund',
      partial_refund:  'Partial Refund',
      replacement:     'Replacement Order',
      denied:          'Return Denied',
    }[resolution];

    const refundDetail = refund_amount
      ? `${resolutionLabel} of $${parseFloat(refund_amount).toFixed(2)}`
      : resolutionLabel;

    const customerEmail = ret.customer_email || ret.guest_email;
    if (customerEmail) {
      await brevo.sendTemplate('return_resolved', customerEmail, {
        customer_first_name: (ret.customer_name || '').split(' ')[0] || 'there',
        product_name:        ret.product_name || 'your item',
        resolution_type:     resolutionLabel,
        resolution_detail:   refundDetail,
        refund_amount:       refund_amount ? parseFloat(refund_amount).toFixed(2) : '',
      });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error('[returnsController.resolve]', err);
    return res.status(500).json({ ok: false, error: 'Server error' });
  } finally {
    conn.release();
  }
};
