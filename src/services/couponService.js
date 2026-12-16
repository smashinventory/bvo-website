'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   couponService.js — the ONE place a request turns a typed code into money
   off.

   Three layers, and the split matters:
     config/couponRules.js  pure arithmetic, no DB, no session, no clock
     models/Coupon.js       rows and counts, no decisions
     this file              joins them to a request

   ⚠️ CALL resolveForRequest() FROM EVERY SURFACE THAT SHOWS A TOTAL. The
   cart page, the checkout summary and the order write must all get their
   coupon figure from here. The site already carries a scar from the
   opposite approach — the cart subtotal formula written out three times,
   which is why cartPricing.js exists. A coupon shown on the cart page and
   recomputed differently at checkout is the same bug with a worse ending.

   ⚠️ THE SESSION HOLDS THE CODE, NEVER THE AMOUNT. A stored amount is a
   stored price, and it goes stale the moment the cart changes — add an
   item, remove one, have a sale expire underneath you, and the discount is
   wrong in whichever direction nobody checked. Re-resolving on every read
   costs one indexed lookup and cannot drift.
   ═══════════════════════════════════════════════════════════════════════════ */

const Coupon = require('../models/Coupon');
const rules  = require('../config/couponRules');

/** The code the customer has typed, if any. Normalised on the way out. */
function codeInSession(req) {
  return rules.normalize(req && req.session && req.session.couponCode);
}

function setCode(req, code) {
  if (req && req.session) req.session.couponCode = rules.normalize(code) || null;
}

function clearCode(req) {
  if (req && req.session) req.session.couponCode = null;
}

/**
 * Resolve the session's coupon against a priced cart.
 *
 * Returns a stable shape whether or not a code is present, so callers
 * never branch on undefined:
 *
 *   { code, applied, amount, reason, message, couponId, tierForgone }
 *
 * `applied` false with a `message` means "accepted but worth nothing here,
 * and here is why" — the Trade-member case the owner specifically asked to
 * explain rather than reject.
 *
 * ⚠️ NEVER THROWS. A coupon is a convenience; a database hiccup while
 * looking one up must not take down the cart page or block a checkout. On
 * error it returns "no coupon" and logs — the customer pays full price,
 * which is wrong in the safe direction.
 */
const NONE = Object.freeze({ code: null, applied: false, amount: 0, reason: null,
                             message: null, couponId: null, tierForgone: 0 });

/**
 * Resolve ANY code — from the session or from a stored order row — against a
 * priced cart.
 *
 * ⚠️ THE ONE RESOLVER. resolveForRequest() below is this function plus
 * "read the code out of the session", and createSession() calls this
 * directly with the code the ORDER stored. Two entry points, one
 * definition, deliberately: the figure the payment page charges and the
 * figure the cart page displayed have to be produced by the same code or
 * they will eventually disagree. That is not a hypothetical in this
 * codebase — see the three copies of the subtotal formula that cartPricing
 * exists to have replaced.
 */
async function resolveCode(code, customerId, priced, now) {
  const norm = rules.normalize(code);
  if (!norm) return { ...NONE };

  try {
    const found = await Coupon.findForRedemption(norm, customerId || null);

    if (!found) {
      return { ...NONE, code: norm, reason: rules.REASONS.NOT_FOUND,
               message: rules.MESSAGES[rules.REASONS.NOT_FOUND] };
    }

    const v = rules.valueFor(found.coupon, priced, found.usage, now);
    return {
      code:        norm,
      applied:     v.ok,
      amount:      v.ok ? v.amount : 0,
      reason:      v.reason,
      message:     v.message,
      couponId:    found.coupon.id,
      tierForgone: v.tierForgone || 0,
      campaign:    found.coupon.campaign_name || null,
    };
  } catch (err) {
    console.error('[couponService.resolveCode]', norm, err.message);
    return { ...NONE };
  }
}

async function resolveForRequest(req, priced, now) {
  const code = codeInSession(req);
  if (!code) return { ...NONE };
  const customerId = (req && req.session && req.session.customerId) || null;
  const state = await resolveCode(code, customerId, priced, now);

  /* ⚠️ SELF-HEALING, AND IT HAD TO BE. apply() clears a NOT_FOUND code so
     it cannot "re-explain itself on every page for the rest of the visit"
     — but apply() is only one way a code reaches the session, and it is
     not the way that matters.
   *
     resolveCode() swallows a lookup FAILURE and returns the no-coupon
     shape, whose reason is null — NOT NOT_FOUND. So when the database
     hiccups, apply()'s clearCode never fires and the code is wedged in the
     session. Every later render then resolves it properly to NOT_FOUND and
     prints "We don't recognise that code" on a cart where nothing has been
     typed, forever, with no control to clear it.
   *
     Observed on the live site 2026-12-16: a code typed while the coupons
     table did not yet exist stuck, and survived reloads. Clearing on the
     READ path closes it, because the read happens on every page. */
  if (state.reason === rules.REASONS.NOT_FOUND) clearCode(req);

  return state;
}

/**
 * Apply a typed code, or report why it cannot be applied.
 *
 * ⚠️ A ZERO-VALUE CODE IS STILL STORED IN THE SESSION, and that is
 * deliberate. A customer whose cart is all sale items types a valid code;
 * if it were discarded, the explanation would vanish on the next page load
 * and they would type it again. Keeping it means the page can keep saying
 * "valid, but everything here is already on sale" — and if they then add a
 * non-sale item, it starts working on its own, which is what they expect.
 *
 * Only a code that does not EXIST is refused outright.
 */
async function apply(req, rawCode, priced, now) {
  const code = rules.normalize(rawCode);
  if (!code) {
    return { ok: false, reason: 'empty', message: 'Enter a code first.' };
  }

  setCode(req, code);
  const state = await resolveForRequest(req, priced, now);

  if (state.reason === rules.REASONS.NOT_FOUND) {
    /* Do not leave a code that does not exist sitting in the session — it
       would re-explain itself on every page for the rest of the visit. */
    clearCode(req);
    return { ok: false, reason: state.reason, message: state.message, state: null };
  }

  return { ok: state.applied, reason: state.reason, message: state.message, state };
}

/**
 * Persist the redemption once payment has succeeded.
 *
 * ⚠️ RE-RESOLVED FROM THE ORDER, NOT TRUSTED FROM THE SESSION. By the time
 * this runs the session may be gone, and the figure that matters is the one
 * the order was actually charged at. The caller passes the order's own
 * stored code and discount.
 *
 * Idempotent: the unique key on order_id means a webhook that fires twice
 * records once. Returns false when the row already existed, which is
 * information, not an error.
 */
async function recordIfAny({ orderId, customerId, code, amount, tierForgone }) {
  const norm = rules.normalize(code);
  if (!norm || !(Number(amount) > 0)) return false;
  try {
    const found = await Coupon.findForRedemption(norm, customerId);
    if (!found) {
      /* The coupon was deleted between order and capture. Should be
         impossible — rows are never deleted, by design — so it is worth a
         loud log rather than a silent skip. */
      console.error('[couponService.recordIfAny] order', orderId,
                    'used code', norm, 'which no longer exists');
      return false;
    }
    return await Coupon.recordRedemption({
      couponId: found.coupon.id, orderId, customerId,
      codeUsed: norm, amount, tierForgone,
    });
  } catch (err) {
    /* ⚠️ NEVER THROWS INTO THE PAYMENT PATH. The money has already moved;
       failing to write a redemption row must not turn a successful order
       into an error for the customer. It is logged loudly because the
       consequence — a coupon's use limit under-counting — is real. */
    console.error('[couponService.recordIfAny] order', orderId, norm, err.message);
    return false;
  }
}

module.exports = {
  resolveForRequest, resolveCode, apply, recordIfAny,
  codeInSession, setCode, clearCode,
};
