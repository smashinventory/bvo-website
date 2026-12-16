'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   Coupon.js — the database half of coupons.

   The rules live in src/config/couponRules.js, which is pure and knows
   nothing about MySQL. This file does the opposite: it fetches rows and
   counts, and makes no decisions about what a coupon is worth. Keeping the
   split that way is what lets the rules be tested without a database, and
   it is why a gate can execute the whole discount calculation with no
   DB_PASS.
   ═══════════════════════════════════════════════════════════════════════════ */

const { bvoPool } = require('../config/database');
const rules = require('../config/couponRules');

const Coupon = {

  /**
   * Find a coupon by the code a customer typed, with its usage counts.
   *
   * ⚠️ ONE QUERY FOR THE ROW, ONE FOR THE COUNTS, AND THE COUNTS ARE NOT A
   * JOIN. A LEFT JOIN with COUNT() would force a GROUP BY onto the coupon
   * row, and the per-customer count needs a different filter from the total
   * — one grouped query cannot produce both without a correlated subquery
   * per row. Two small indexed reads are clearer and cheaper than being
   * clever here.
   *
   * @param {string} rawCode  as typed, in any case, with any whitespace
   * @param {number|null} customerId  null for a guest
   * @returns {{coupon, usage}|null}  null only when the code does not exist
   */
  async findForRedemption(rawCode, customerId) {
    const code = rules.normalize(rawCode);
    if (!code) return null;

    const [rows] = await bvoPool.query(
      'SELECT * FROM coupons WHERE code = ? LIMIT 1', [code]
    );
    if (!rows.length) return null;
    const coupon = rows[0];

    /* ⚠️ COUNTED FROM coupon_redemptions, WHICH IS WRITTEN ONLY ON PAYMENT
       SUCCESS. Counting attempts instead would let abandoned carts exhaust
       a coupon's limit and lock out the customers who actually completed. */
    const [[totals]] = await bvoPool.query(
      'SELECT COUNT(*) AS total FROM coupon_redemptions WHERE coupon_id = ?',
      [coupon.id]
    );

    let byCustomer = 0;
    if (customerId) {
      const [[mine]] = await bvoPool.query(
        'SELECT COUNT(*) AS n FROM coupon_redemptions WHERE coupon_id = ? AND customer_id = ?',
        [coupon.id, customerId]
      );
      byCustomer = Number(mine && mine.n) || 0;
    }
    /* A guest's per-customer count is 0 by definition — there is no identity
       to count against. The limit is therefore unenforceable for guests, and
       that is recorded in the migration rather than pretended away. */

    return {
      coupon,
      usage: { total: Number(totals && totals.total) || 0, byCustomer },
    };
  },

  /**
   * Record that a coupon was actually spent.
   *
   * ⚠️ CALLED ONLY AFTER PAYMENT SUCCEEDS. See the note on the table.
   *
   * ⚠️ INSERT IGNORE AGAINST A UNIQUE KEY ON order_id, NOT A SELECT-THEN-
   * INSERT. The Stripe webhook can fire more than once for one payment, and
   * an admin can re-run a settlement; a check-then-write has a window
   * between the two where both callers see "not yet redeemed". The unique
   * key closes that window in the database, where it cannot be raced.
   * Returns false when the row already existed, so the caller can tell the
   * difference between "recorded" and "already recorded" without treating
   * either as an error.
   */
  async recordRedemption({ couponId, orderId, customerId, codeUsed, amount, tierForgone }) {
    const [res] = await bvoPool.query(
      `INSERT IGNORE INTO coupon_redemptions
         (coupon_id, order_id, customer_id, code_used, discount_applied, tier_forgone)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [couponId, orderId, customerId || null, rules.normalize(codeUsed),
       Number(amount) || 0, Number(tierForgone) || 0]
    );
    return res.affectedRows > 0;
  },

  /** Admin list, newest first, with the redemption count alongside. */
  async listForAdmin() {
    const [rows] = await bvoPool.query(`
      SELECT c.*,
             (SELECT COUNT(*) FROM coupon_redemptions r WHERE r.coupon_id = c.id) AS times_used,
             (SELECT COALESCE(SUM(r.discount_applied), 0)
                FROM coupon_redemptions r WHERE r.coupon_id = c.id) AS total_given
        FROM coupons c
       ORDER BY c.created_at DESC, c.id DESC
    `);
    return rows;
  },

  async findById(id) {
    const [rows] = await bvoPool.query('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
    return rows[0] || null;
  },

  /** The redemptions for one coupon — the campaign's actual results. */
  async redemptionsFor(couponId, limit = 200) {
    const [rows] = await bvoPool.query(`
      SELECT r.*, o.order_number, o.total AS order_total
        FROM coupon_redemptions r
        LEFT JOIN orders o ON o.id = r.order_id
       WHERE r.coupon_id = ?
       ORDER BY r.redeemed_at DESC
       LIMIT ?`, [couponId, Number(limit) || 200]);
    return rows;
  },
};

module.exports = Coupon;
