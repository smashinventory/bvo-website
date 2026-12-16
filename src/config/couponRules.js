/* ═══════════════════════════════════════════════════════════════════════════
   couponRules.js — what a coupon is worth, and why it sometimes is not
   worth anything.

   PURE. No database, no session, no clock of its own. The caller hands in a
   coupon row, the priced cart, and the instant; this returns a number and a
   reason. That shape is deliberate: the same function has to be callable
   from the cart page, from checkout, and from a gate with no DB at all.

   ──────────────────────────────────────────────────────────────────────────
   THE RULES, AS THE OWNER DECIDED THEM (2026-12-14)

     Coupon × sale item  — NO STACK. Sale lines are excluded from the
                           coupon's base entirely.
     Coupon × bundle     — STACKS. The only multiplication of discounts in
                           the whole model.
     Coupon × tier       — BETTER OF THE TWO, not a stack.

   ⚠️ THE THIRD ONE IS WHY THIS MODULE IS NOT A ONE-LINER, AND IT IS WORTH
   READING TWICE.

   Tier is a PER-LINE percentage, resolved inside cartPricing's Math.max
   alongside sale and bundle. A coupon is a CART-LEVEL amount applied to a
   subtotal. "Better of the two" between a per-line percentage and a
   cart-level amount has no meaning line by line, so it is resolved where
   both are comparable — in dollars, across the whole cart:

     A = the cart as priced today      (tier applied, no coupon)
     B = the cart with the TIER REMOVED, then the coupon applied

   and the customer gets min(A, B). Bundle and sale stay in B, so
   coupon × bundle still stacks exactly as decided; only the tier steps
   aside, and only when the coupon beats it.

   This is the formulation that cannot cheat the customer: whichever route
   is better for them is the one that is charged. It also explains the
   support case that WILL happen — a Platinum member with a 10% code sees
   no change, because A already beat B. That is correct, and
   reasons.TIER_WAS_BETTER exists so the page can say so in words rather
   than looking broken.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

/* Same ENUM hazard as saleDiscount: MySQL in non-strict mode writes an
   empty string for an out-of-range ENUM, so the allow-list lives here and
   is checked with .has(), never with truthiness. */
const TYPES = Object.freeze({ PERCENT: 'percent', AMOUNT: 'amount' });
const ALLOWED_TYPES = new Set([TYPES.PERCENT, TYPES.AMOUNT]);

/* A coupon only spends from 'active'. 'draft' is being written, 'paused' is
   deliberately off, 'expired' is history. Rows are NEVER deleted — a
   redemption points at one, and campaign reporting needs the row to still
   be there a year later. */
const STATUSES = Object.freeze({
  DRAFT: 'draft', ACTIVE: 'active', PAUSED: 'paused', EXPIRED: 'expired',
});
const SPENDABLE = new Set([STATUSES.ACTIVE]);

/* Same ceiling reasoning as saleDiscount.MAX_SALE_PCT: a typo guard, not a
   policy. 60% is far above anything described and far below a giveaway. */
const MAX_COUPON_PCT = 60;

/* Why a coupon produced nothing. The page turns these into sentences.
   ⚠️ A ZERO-VALUE CODE IS NOT AN INVALID CODE. Telling a Trade member their
   working code is "invalid" is untrue and generates a phone call; the owner
   chose (2026-12-14) to explain instead. Codes that genuinely do not exist
   get NOT_FOUND; everything else here means "accepted, but worth nothing
   on THIS cart, and here is why". */
const REASONS = Object.freeze({
  OK:                'ok',
  NOT_FOUND:         'not_found',
  NOT_ACTIVE:        'not_active',
  NOT_STARTED:       'not_started',
  EXPIRED:           'expired',
  BELOW_MINIMUM:     'below_minimum',
  USE_LIMIT_REACHED: 'use_limit_reached',
  CUSTOMER_LIMIT:    'customer_limit',
  ALL_LINES_ON_SALE: 'all_lines_on_sale',
  TIER_WAS_BETTER:   'tier_was_better',
  NO_ELIGIBLE_LINES: 'no_eligible_lines',
});

/* Operator-facing is not the same as customer-facing. These are the
   customer's words; the admin sees the raw reason code. */
const MESSAGES = Object.freeze({
  [REASONS.NOT_FOUND]:         'We don’t recognise that code. Check the spelling and try again.',
  [REASONS.NOT_ACTIVE]:        'That code isn’t available right now.',
  [REASONS.NOT_STARTED]:       'That code isn’t active yet.',
  [REASONS.EXPIRED]:           'That code has expired.',
  [REASONS.USE_LIMIT_REACHED]: 'That code has reached its limit.',
  [REASONS.CUSTOMER_LIMIT]:    'You’ve already used that code.',
  [REASONS.ALL_LINES_ON_SALE]: 'Your code is valid, but everything in your cart is already on sale — sale items don’t take an extra code.',
  [REASONS.TIER_WAS_BETTER]:   'Your code is valid, but your account pricing already saves you more than this code would.',
  [REASONS.NO_ELIGIBLE_LINES]: 'Your code is valid, but nothing in your cart qualifies for it.',
});

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** Cents, so a percentage never lands a tenth of a cent off. Same
 *  implementation and the same reason as cartPricing.toCents. */
function toCents(amount) {
  return Math.round(num(amount) * 100);
}

/**
 * Normalise a typed code for comparison.
 *
 * ⚠️ UPPERCASED AND TRIMMED, AND THE COLUMN IS UNIQUE ON THE SAME FORM. A
 * customer types "save10 " with a trailing space from a copy-paste; the
 * admin created "SAVE10". Comparing raw strings fails that, invisibly, and
 * the customer is told their code does not exist.
 */
function normalize(code) {
  return String(code == null ? '' : code).trim().toUpperCase();
}

/**
 * Is the coupon usable at all, ignoring the cart?
 *
 * Separate from valueFor() because the admin needs this answer for a
 * coupon with no cart in front of it, and because the two failure families
 * read differently to a customer: "that code is finished" versus "that code
 * is fine but does nothing here".
 *
 * @param {object} coupon        row from `coupons`
 * @param {object} usage         { total, byCustomer } redemption counts
 * @param {Date|number} [now]    injectable clock, for gates
 */
function eligibility(coupon, usage, now) {
  if (!coupon) return { ok: false, reason: REASONS.NOT_FOUND };

  if (!SPENDABLE.has(coupon.status)) return { ok: false, reason: REASONS.NOT_ACTIVE };
  if (!ALLOWED_TYPES.has(coupon.discount_type)) {
    /* An out-of-range ENUM read back as ''. Not the customer's problem and
       not something to explain to them — it is a broken row. */
    return { ok: false, reason: REASONS.NOT_ACTIVE };
  }
  if (num(coupon.discount_value) <= 0) return { ok: false, reason: REASONS.NOT_ACTIVE };

  const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
  if (!Number.isFinite(t)) return { ok: false, reason: REASONS.NOT_ACTIVE };

  /* ⚠️ AN UNPARSEABLE DATE CLOSES THE WINDOW, same as saleDiscount. Every
     comparison against Invalid Date is false, so a naive `t < start` reads
     garbage as "started" while a naive `t > end` reads it as "not expired" —
     the two disagree and the coupon is live on one surface and dead on
     another. Fail closed: a coupon whose dates cannot be read does not
     spend. */
  if (coupon.starts_at != null && coupon.starts_at !== '') {
    const s = new Date(coupon.starts_at).getTime();
    if (!Number.isFinite(s)) return { ok: false, reason: REASONS.NOT_ACTIVE };
    if (t < s) return { ok: false, reason: REASONS.NOT_STARTED };
  }
  if (coupon.ends_at != null && coupon.ends_at !== '') {
    const e = new Date(coupon.ends_at).getTime();
    if (!Number.isFinite(e)) return { ok: false, reason: REASONS.NOT_ACTIVE };
    if (t > e) return { ok: false, reason: REASONS.EXPIRED };
  }

  const u = usage || {};
  const maxTotal = parseInt(coupon.max_uses_total, 10);
  if (Number.isFinite(maxTotal) && maxTotal > 0 && num(u.total) >= maxTotal) {
    return { ok: false, reason: REASONS.USE_LIMIT_REACHED };
  }
  const maxPer = parseInt(coupon.max_uses_per_customer, 10);
  if (Number.isFinite(maxPer) && maxPer > 0 && num(u.byCustomer) >= maxPer) {
    return { ok: false, reason: REASONS.CUSTOMER_LIMIT };
  }

  return { ok: true, reason: REASONS.OK };
}

/**
 * Split a priced cart into the part a coupon may discount and the part it
 * may not.
 *
 * ⚠️ READS `line.salePct` FROM priceCart, NOT THE RAW ITEM. The sale rule
 * has a time window; deciding "is this line on sale" from the item's
 * columns here would be a second resolution of that window, able to
 * disagree with the one that set the price. One source: whatever priceCart
 * decided when it priced the line.
 *
 * `excludes_sale_items` defaults to TRUE — a coupon that forgets to say so
 * must not accidentally stack on a markdown.
 */
function splitBySale(pricedLines, excludeSale) {
  const lines = Array.isArray(pricedLines) ? pricedLines : [];
  const exclude = excludeSale !== false;
  let eligibleCents = 0, saleCents = 0;
  lines.forEach((l) => {
    const cents = toCents(l && l.lineTotal);
    if (exclude && num(l && l.salePct) > 0) saleCents += cents;
    else eligibleCents += cents;
  });
  return {
    eligible: eligibleCents / 100,
    onSale:   saleCents / 100,
    /* True when a coupon was blocked by sale status alone — the difference
       between "nothing qualifies" and "everything here is already reduced",
       which read very differently to a customer. */
    allOnSale: eligibleCents === 0 && saleCents > 0,
  };
}

/**
 * The raw face value of a coupon against an eligible base, before any
 * comparison with the tier.
 */
function faceValue(coupon, eligibleBase) {
  const base = num(eligibleBase);
  if (base <= 0) return 0;

  const v = num(coupon && coupon.discount_value);
  if (v <= 0) return 0;

  let off;
  if (coupon.discount_type === TYPES.PERCENT) {
    off = base * (Math.min(v, MAX_COUPON_PCT) / 100);
  } else {
    off = v;
  }
  /* ⚠️ NEVER MORE THAN THE BASE. A $200 code on a $150 eligible subtotal
     takes $150, not $200 — the alternative is a negative line, and a
     negative line in a total is money leaving the business through
     arithmetic nobody looked at. */
  return Math.min(Math.round(off * 100) / 100, Math.round(base * 100) / 100);
}

/**
 * What this coupon is actually worth on this cart, and why.
 *
 * @param {object} coupon
 * @param {object} priced      the object priceCart returned
 * @param {object} usage       { total, byCustomer }
 * @param {Date|number} [now]
 * @returns {{ok, reason, message, amount, eligibleBase, tierForgone}}
 *   amount is what comes off the total. 0 with ok:false means the code does
 *   nothing; 0 with ok:true never happens.
 */
function valueFor(coupon, priced, usage, now) {
  const el = eligibility(coupon, usage, now);
  if (!el.ok) {
    return { ...el, message: MESSAGES[el.reason] || MESSAGES[REASONS.NOT_ACTIVE],
             amount: 0, eligibleBase: 0, tierForgone: 0 };
  }

  const p = priced || {};
  const split = splitBySale(p.lines, coupon.excludes_sale_items !== 0 && coupon.excludes_sale_items !== false);

  /* min_subtotal is measured against the WHOLE subtotal the customer sees,
     not the coupon-eligible slice. "Spend $500" means what it says on the
     cart; measuring it against a hidden slice would reject a $900 cart for
     failing a $500 minimum, which is indefensible on the page. */
  const minSub = num(coupon.min_subtotal);
  if (minSub > 0 && num(p.subtotal) < minSub) {
    return { ok: false, reason: REASONS.BELOW_MINIMUM,
             message: `Add $${(minSub - num(p.subtotal)).toFixed(2)} more to use this code.`,
             amount: 0, eligibleBase: split.eligible, tierForgone: 0 };
  }

  if (split.eligible <= 0) {
    const reason = split.allOnSale ? REASONS.ALL_LINES_ON_SALE : REASONS.NO_ELIGIBLE_LINES;
    return { ok: false, reason, message: MESSAGES[reason],
             amount: 0, eligibleBase: 0, tierForgone: 0 };
  }

  /* ── COUPON vs TIER: BETTER OF THE TWO, COMPARED IN DOLLARS ────────────
     Route A is what the cart costs today: tier applied, no coupon. Its
     advantage over the no-tier price is priced.tierDiscount, already
     computed by priceCart.

     Route B drops the tier and takes the coupon instead. Bundle and sale
     stay, so coupon × bundle still stacks.

     The customer gets whichever is worth more. Comparing in CENTS, not
     dollars: 0.1 + 0.2 is not 0.3 in IEEE 754, and a half-cent difference
     deciding which route a customer gets is the kind of bug that is
     reported as "it changed when I refreshed". */
  const tierDiscount = num(p.tierDiscount);

  /* Route B's eligible base must be measured WITHOUT the tier, or the
     coupon is being taken off an already-tier-reduced figure and the
     comparison is unfair to the coupon. priceCart exposes listSubtotal
     (pre-tier); the eligible slice scales with it. */
  const postTier = num(p.subtotal);
  const preTier  = num(p.listSubtotal) || postTier;
  const scale    = postTier > 0 ? preTier / postTier : 1;
  const baseNoTier = Math.round(split.eligible * scale * 100) / 100;

  const couponValue = faceValue(coupon, baseNoTier);

  if (toCents(couponValue) <= toCents(tierDiscount)) {
    /* ⚠️ ACCEPTED, NOT REJECTED. The code is real and the customer is not
       at fault — they simply already have better pricing. Saying "invalid"
       here is the untrue message the owner specifically ruled out. */
    return { ok: false, reason: REASONS.TIER_WAS_BETTER,
             message: MESSAGES[REASONS.TIER_WAS_BETTER],
             amount: 0, eligibleBase: split.eligible, tierForgone: 0 };
  }

  /* The coupon wins. What comes off the total is the coupon's value MINUS
     the tier discount the customer is giving up, because the cart they are
     looking at already has the tier in it. */
  const amount = Math.round((couponValue - tierDiscount) * 100) / 100;

  return {
    ok: true, reason: REASONS.OK, message: null,
    amount,
    eligibleBase: split.eligible,
    /* Recorded so the order can show what the swap actually was, and so a
       support question about "why did my trade discount disappear" has an
       answer in the data rather than in someone's memory. */
    tierForgone: tierDiscount,
  };
}

module.exports = {
  normalize, eligibility, valueFor, splitBySale, faceValue,
  TYPES, ALLOWED_TYPES, STATUSES, SPENDABLE, MAX_COUPON_PCT, REASONS, MESSAGES,
  _internals: { num, toCents },
};
