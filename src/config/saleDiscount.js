/* ═══════════════════════════════════════════════════════════════════════════
   saleDiscount.js — ONE definition of "this SKU is marked down right now,
   and by how much".

   WHY A RULE AND NOT A STORED PRICE (owner, 2026-12-14)

   The James Martin nightly feed OVERWRITES products.price. A stored
   `sale_price` column would be correct on the day it was typed and silently
   wrong the next time JMV moved the underlying price — a $1,000 vanity
   marked to $800 stays at $800 after the cost base rises to $900, and
   nothing errors. A percent or an amount held AGAINST whatever `price`
   currently is stays correct by construction.

   So the markdown is stored as four columns describing a RULE, and this
   module is the only thing that turns that rule into a number.

   ⚠️ TWO CONSUMERS, ONE DEFINITION. The cart prices a line in JavaScript
   (resolve, below) and the Deals page admits a row in SQL (ACTIVE_SALE_SQL,
   below). Those are two languages expressing the same predicate, which is
   exactly the Rule 18 trap saleRule.js was extracted to avoid — a second
   caller with its own copy that drifts the moment either is edited. They
   live in the same file, next to each other, and the gate executes BOTH
   against the same fixtures so a divergence fails rather than ships.

   ⚠️ THE SQL FRAGMENT TAKES NO PLACEHOLDERS and interpolates nothing. It is
   concatenated into query strings by its callers. Nothing user-supplied may
   ever be added to this constant.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

/* The two legal values of products.sale_discount_type.

   ⚠️ THE ENUM HAZARD, AND IT IS THE RECURRING DEFECT IN THIS CODEBASE.
   MySQL/MariaDB in non-strict mode stores an EMPTY STRING for an
   out-of-range ENUM rather than rejecting the write. So the value this
   module reads back can legitimately be '' — not null, not undefined, not
   one of the declared members. Every prior instance of this bug
   (ship_address_type, and the ENUM notes in OPEN_ITEMS) looked like data
   corruption and was really a silent coercion.

   Hence: an allow-list test, never a truthiness test. `if (type)` is TRUE
   for '' in no language that matters, but it is also true for 'percnt',
   'PERCENT', ' percent' and anything else a future import writes. */
const TYPES = Object.freeze({ PERCENT: 'percent', AMOUNT: 'amount' });
const ALLOWED_TYPES = new Set([TYPES.PERCENT, TYPES.AMOUNT]);

/* A ceiling on any single markdown.

   ⚠️ THIS IS A TYPO GUARD, NOT A POLICY. The failure it exists for is an
   admin who means 5% and types 50, or who means $50 and types 5000. Without
   a ceiling that mistake prices the whole catalogue at a loss and the only
   thing that notices is the bank. 60% is deliberately well above anything
   the owner has described wanting (the deepest signal on the site today is
   the 37.5% MSRP-to-MAP gap) and still far below a giveaway.

   A rule that resolves ABOVE this is CLAMPED, not ignored: ignoring it
   would show the customer a sale badge with no markdown behind it, which
   is the dishonesty workstream 2 exists to remove. Clamping shows a real,
   large discount and logs nothing — the admin sees 60% on the page and goes
   looking. Validation at write time (adminController) is where the typo
   should actually be caught; this is the backstop for rows that are already
   wrong, including any written before that validation existed. */
const MAX_SALE_PCT = 60;

/** A finite number, or 0. Never NaN.
 *
 *  Same reasoning as cartPricing.num: a DECIMAL column arrives from MariaDB
 *  as the STRING '12.50', and a NULL arrives as null. Both have to become a
 *  number here or a NaN propagates into a price and renders as "$NaN"
 *  instead of failing. */
function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Is the sale window open at `now`?
 *
 * Both bounds are OPTIONAL and open-ended when absent, which is the
 * common case: most sales the owner described have no end date, and a few
 * are scheduled to start later.
 *
 *   starts_at NULL  -> started already (no "not yet" state)
 *   ends_at   NULL  -> runs until someone turns it off
 *
 * ⚠️ AN UNPARSEABLE DATE CLOSES THE WINDOW. `new Date('whenever')` is
 * Invalid Date, and EVERY comparison against Invalid Date is false — so a
 * naive `now >= start` test treats garbage as "not started" while a naive
 * `now <= end` test treats the same garbage as "already ended". Those two
 * disagree, which is how a rule ends up live on one surface and dead on
 * another. Checked explicitly, and the answer is NO SALE: a markdown that
 * fails to parse must not apply, because the alternative is discounting
 * off a date nobody can read.
 */
function isWindowOpen(startsAt, endsAt, now) {
  const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
  if (!Number.isFinite(t)) return false;

  if (startsAt !== null && startsAt !== undefined && startsAt !== '') {
    const s = new Date(startsAt).getTime();
    if (!Number.isFinite(s)) return false;   // unreadable start -> no sale
    if (t < s) return false;                 // scheduled, not yet live
  }
  if (endsAt !== null && endsAt !== undefined && endsAt !== '') {
    const e = new Date(endsAt).getTime();
    if (!Number.isFinite(e)) return false;   // unreadable end -> no sale
    if (t > e) return false;                 // expired
  }
  return true;
}

/**
 * Resolve a product's sale columns to a PERCENTAGE off `price`.
 *
 * Returns 0 — meaning "not on sale" — for every invalid, absent, expired
 * or nonsensical rule. There is no error path and no exception: this sits
 * between a catalogue row and a charge, and the safe failure is full
 * price. A customer shown no discount asks a question; a customer charged
 * for something shown as discounted files a chargeback.
 *
 * ⚠️ RETURNS A PERCENT, NOT A PRICE, so it drops straight into
 * cartPricing.effectiveDiscountPct alongside bundle% and tier% and is
 * compared against them by the same Math.max. Returning a price would have
 * forced a second subtraction path and a second place for the three
 * discounts to disagree.
 *
 * @param {object} row    a product row (or cart item) carrying
 *                        sale_discount_type / sale_discount_value /
 *                        sale_starts_at / sale_ends_at
 * @param {number} price  the MAP price the discount is taken against.
 *                        Passed in rather than read from the row because
 *                        the cart's authoritative price lives on the cart
 *                        item, and this module must not have an opinion
 *                        about which field is the real one.
 * @param {Date|number} [now]  injectable so a gate can EXECUTE the window
 *                        rule at a fixed instant rather than matching its
 *                        text (Rule 14). Defaults to the real clock.
 * @returns {number} 0–MAX_SALE_PCT
 */
function resolve(row, price, now) {
  if (!row) return 0;

  const type = row.sale_discount_type;
  if (!ALLOWED_TYPES.has(type)) return 0;      // covers '', null, typos, case

  const value = num(row.sale_discount_value);
  if (value <= 0) return 0;                    // 0 or negative is "no sale"

  if (!isWindowOpen(row.sale_starts_at, row.sale_ends_at, now)) return 0;

  const base = num(price);
  /* A non-positive base returns 0 rather than dividing.
     cartController.add already refuses non-positive prices into a cart, so
     this is the belt to that braces — and it matters because this module is
     also called from the product page, which has no such guard.

     ⚠️ CURRENTLY REDUNDANT, DELIBERATELY KEPT. The mutation harness proved
     this line is not load-bearing: the two checks after the division
     already cover every case it covers —
         price 0        -> (v/0)*100  = Infinity -> !Number.isFinite -> 0
         price negative -> (v/-5)*100 = negative -> pct <= 0         -> 0
     It stays because it says what it means AT THE POINT OF DIVISION, and
     because an edit to either later check would make it load-bearing again
     with nothing to announce that. Recorded here rather than removed so
     nobody "discovers" it is dead code and deletes the one line that keeps
     the invariant local to where it is needed.
     See gates/mutate_sale_discount.sh, which asserts it as must-stay-GREEN
     rather than pretending the gate catches its removal. */
  if (base <= 0) return 0;

  let pct;
  if (type === TYPES.PERCENT) {
    pct = value;
  } else {
    /* AMOUNT -> percent, against the CURRENT price. This is the whole
       reason the owner wanted a rule: "$50 off" stays $50 off after the
       feed moves the price, where a stored sale price would not. */
    pct = (value / base) * 100;
  }

  if (!Number.isFinite(pct) || pct <= 0) return 0;
  /* Clamped, never rejected — see MAX_SALE_PCT. An `amount` larger than the
     price lands here (a $500 rule on a $400 item is 125%) and becomes the
     ceiling rather than a negative line total. */
  return Math.min(pct, MAX_SALE_PCT);
}

/**
 * Does this product have a live sale rule at all?
 *
 * ⚠️ NOT `resolve(...) > 0`, AND THE DIFFERENCE IS THE BADGE. The MegaSale
 * badge keys off THIS, and the price keys off resolve(). They agree today;
 * they are separate functions so that a future clamp, floor or rounding
 * change to the price cannot silently remove the badge from an item that
 * genuinely is on sale. A badge that disappears because of an arithmetic
 * edge is a support ticket nobody can reproduce.
 */
function isOnSale(row, price, now) {
  return resolve(row, price, now) > 0;
}

/**
 * The customer-facing label for the badge.
 *
 * Falls back to the owner's word, 'MegaSale', when the row carries none —
 * so a sale set through the bulk action, which does not ask for a label,
 * still badges. Returns null when there is no live sale, so a caller
 * cannot render a badge by forgetting to check.
 */
function labelFor(row, price, now) {
  if (!isOnSale(row, price, now)) return null;
  const raw = (row && row.sale_label ? String(row.sale_label) : '').trim();
  return raw || 'MegaSale';
}

/**
 * Everything a template needs to render the price block, from one call.
 *
 * ⚠️ ONE FUNCTION FOR CARD, PDP AND CART, AND THAT IS THE WHOLE POINT. The
 * same markdown has to read identically in a collection grid, on the
 * product page and in the cart, and the way that goes wrong is three
 * templates each doing their own arithmetic on compare_price and price.
 * The site already carries a scar from exactly that shape — the cart
 * subtotal formula written out three times (see cartPricing.js).
 *
 * TREATMENT C, chosen by the owner 2026-12-14. The struck-through figure
 * beside the sale price is the REGULAR SELLING PRICE, not MSRP, and the
 * badge says "Extra N% off". That pairing is deliberate:
 *
 *   · Every MAP product on this site already shows a struck MSRP and a
 *     "Save $X" badge, because compare_price > price for the whole
 *     catalogue. A MegaSale card that struck MSRP too would be the same
 *     shape as every other card, just with bigger numbers — nothing would
 *     tell a shopper scrolling a grid that this one is actually marked
 *     down.
 *   · Striking the REGULAR price instead makes the word "Extra" literally
 *     true: it is extra off the price this item normally sells at.
 *
 * `msrp` is still returned so a surface with room (the PDP) can show the
 * third point. The card does not use it.
 *
 * @returns {null|{pct, label, salePrice, regularPrice, msrp, saveVsMsrp}}
 *          null when the item is not on sale — so a template cannot
 *          render a sale block by forgetting to check.
 */
function priceBlock(row, price, comparePrice, now) {
  const pct = resolve(row, price, now);
  if (pct <= 0) return null;

  const regular = num(price);
  /* Rounded to the cent at the point of DISPLAY, from the same percent the
     cart charges. Not recomputed from a stored sale price — there is no
     stored sale price, which is the whole design. */
  const sale = Math.round(regular * (1 - pct / 100) * 100) / 100;

  const msrp = num(comparePrice);
  return {
    pct:         Math.round(pct),
    label:       labelFor(row, price, now),
    salePrice:   sale,
    regularPrice: regular,
    /* 0 when compare_price is unset or below price — a template must not
       print "Save $-200". */
    msrp:        msrp > regular ? msrp : 0,
    saveVsMsrp:  msrp > sale ? Math.round((msrp - sale) * 100) / 100 : 0,
  };
}

/**
 * Attach `_sale` to every row of a result set, in place, and return it.
 *
 * ⚠️ THE TEMPLATES MUST NOT DO THIS ARITHMETIC. A view that computes its own
 * sale price is a fourth definition of the markdown, and the three that
 * already exist (resolve, ACTIVE_SALE_SQL, priceBlock) are deliberately
 * held together by a gate. Controllers call this once after their query;
 * templates read `product._sale` and render, or render nothing when it is
 * null.
 *
 * Reads `price` and `compare_price` off the row itself, so a caller cannot
 * pass the wrong pair by accident.
 */
function attach(rows, now) {
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    if (r) r._sale = priceBlock(r, r.price, r.compare_price, now);
  });
  return rows;
}

/* ───────────────────────────────────────────────────────────────────────────
   The SAME predicate in SQL, over `products p`.

   Used by saleRule.SALE_WHERE to admit marked-down rows to /collections/sale
   and by any report that has to count them. Deliberately mirrors resolve()
   clause for clause:

     type in the allow-list     ->  IN ('percent','amount')   (excludes '')
     value > 0                  ->  > 0
     window open                ->  NULL-tolerant NOW() bounds

   ⚠️ IT DOES NOT MIRROR THE CEILING, and that is correct rather than an
   omission. MAX_SALE_PCT clamps what a customer is CHARGED; it is not a
   condition of being on sale. A row with a typo'd 90% rule is still on
   sale — it appears on the Deals page and is charged at 60%. Making the
   SQL filter on the ceiling too would hide exactly the rows an admin most
   needs to see.

   ⚠️ NOW() IS THE DATABASE SERVER'S CLOCK, resolve() uses Node's. They are
   the same machine in this deployment. If that ever stops being true, a
   sale can be live on the Deals page and dead in the cart for the length
   of the skew — recorded here because it would present as "the page lies"
   rather than as a clock problem.
   ─────────────────────────────────────────────────────────────────────── */
const ACTIVE_SALE_SQL = `(
    p.sale_discount_type IN ('percent','amount')
    AND p.sale_discount_value IS NOT NULL
    AND p.sale_discount_value > 0
    AND (p.sale_starts_at IS NULL OR p.sale_starts_at <= NOW())
    AND (p.sale_ends_at   IS NULL OR p.sale_ends_at   >= NOW())
  )`;

/* The columns every query that wants to price or badge a product must
   select. Exported as a list so a caller cannot select three of the four
   and get a silently-undefined window — the defect pattern that produced
   the blank cart tiles (cartController.add, 2026-10-24) and the
   undefined-column family in SESSION_HANDOFF §6. */
const COLUMNS = Object.freeze([
  'sale_discount_type',
  'sale_discount_value',
  'sale_starts_at',
  'sale_ends_at',
  'sale_label',
]);

/** Copy just the sale fields off a DB row. Used by cartController.add so
 *  the cart item carries the RULE rather than a resolved number — the
 *  window then re-resolves on every render, so an expiry self-heals in a
 *  cart that has been sitting in a session since before it lapsed. */
function fieldsFrom(row) {
  const out = {};
  COLUMNS.forEach(c => { out[c] = (row && row[c] !== undefined) ? row[c] : null; });
  return out;
}

/**
 * The WRITE side: an admin form body (or any {sale_*} object) normalised
 * into the five columns, ready to hand to an UPDATE.
 *
 * ⚠️ THIS IS THE WRITE HALF OF THE ALLOW-LIST, and the reason it lives here
 * rather than in a controller is that there are now TWO writers: the
 * single-product save in adminController.productSave, and the bulk
 * "apply sale to selected" action on the product list. Lifted verbatim from
 * the former on 2026-12-18 so the latter could call it instead of carrying
 * its own copy.
 *
 * Rule 18, in the form that actually bites: not a test that re-implements
 * its subject, but a SECOND CALLER that does. Two copies of this logic would
 * sit in the same file, look alike, and drift the first time one of them is
 * corrected — and the drift would be invisible, because each path is
 * exercised by a different admin screen.
 *
 * ⚠️ MySQL in non-strict mode writes an EMPTY STRING for an out-of-range
 * ENUM rather than failing — the defect behind orders.ship_address_type and
 * the ENUM notes in OPEN_ITEMS. That is why these columns are VARCHARs and
 * why the only real protection is refusing the value before the query.
 * Anything not in ALLOWED_TYPES becomes NULL, which reads as "not on sale"
 * rather than as a markdown of unknown size.
 *
 * ⚠️ THE BLOCK CLEARS TOGETHER. With no type there is no sale, so leaving a
 * stale value or window behind would be a rule half-deleted — and half a
 * rule is precisely the thing that resolves differently on two surfaces.
 *
 * @param {object} input  anything with sale_discount_type / _value /
 *                        sale_starts_at / sale_ends_at / sale_label
 * @returns {object} all five columns, always; never a partial
 */
function fieldsFromInput(input) {
  const body = input || {};

  const t = ALLOWED_TYPES.has(body.sale_discount_type)
              ? body.sale_discount_type : null;

  /* ⚠️ DELIBERATELY NOT THIS MODULE'S num(). That one returns 0 for a blank
     or unparseable value; this one returns null, which is the semantics the
     product save was written against. Both happen to reach the same verdict
     below, because the liveness test is `v > 0` and 0 fails it just as null
     does — but that is a coincidence of the current predicate, not a
     property anyone guaranteed. Spelling it out here means a future change
     to the liveness test cannot quietly alter what a blank field means. */
  const rawV = body.sale_discount_value;
  const parsed = parseFloat(rawV);
  const v = (!Number.isNaN(parsed) && rawV !== '' && rawV != null) ? parsed : null;

  /* ⚠️ A POSITIVE VALUE IS REQUIRED FOR THE TYPE TO SURVIVE. A type with a
     blank or zero value is not a sale, and keeping the type would show a
     sale on the product edit form that ACTIVE_SALE_SQL refuses to admit —
     which is how an owner concludes the feature is broken. Both halves or
     neither. */
  const live = t !== null && v !== null && v > 0;
  if (!live) {
    return {
      sale_discount_type: null, sale_discount_value: null,
      sale_starts_at: null, sale_ends_at: null, sale_label: null,
    };
  }

  /* Clamped at the WRITE too, not only in resolve(). The resolver's ceiling
     stops a bad row being CHARGED; clamping here stops the bad row EXISTING,
     so the admin sees what will actually apply instead of typing 90 and
     being quietly charged 60. */
  const capped = (t === TYPES.PERCENT) ? Math.min(v, MAX_SALE_PCT) : v;

  return {
    sale_discount_type:  t,
    sale_discount_value: capped,
    sale_starts_at:      (body.sale_starts_at || '').trim() || null,
    sale_ends_at:        (body.sale_ends_at   || '').trim() || null,
    sale_label:          (body.sale_label     || '').trim().slice(0, 40) || null,
  };
}

module.exports = {
  resolve, isOnSale, labelFor, fieldsFrom, fieldsFromInput, priceBlock, attach,
  TYPES, ALLOWED_TYPES, MAX_SALE_PCT, ACTIVE_SALE_SQL, COLUMNS,
  /* Exported for the gate, which executes the window rule at fixed
     instants rather than matching its text. Not for callers. */
  _internals: { num, isWindowOpen },
};
