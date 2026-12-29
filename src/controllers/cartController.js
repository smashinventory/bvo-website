'use strict';

const { bvoPool } = require('../config/database');
/* ⚠️ THE ONLY PLACE A LINE PRICE IS DECIDED. This formula used to be
   written out here, in checkoutController.calcTotal and again in
   stripeService.buildLineItems — three copies, and the Stripe one is
   what charges the card. See the header of cartPricing.js. */
const pricing = require('../utils/cartPricing');
const tierService = require('../services/tierService');
const SAMPLE  = require('../config/sampleOffer');
const saleDiscount = require('../config/saleDiscount');
const coupons     = require('../services/couponService');
const SampleRedemption = require('../models/SampleRedemption');
/* First-party behaviour events. Recorded here rather than from the browser
   because an ad-blocker cannot drop a server-side insert, and because this
   handler has already fetched the authoritative price. Never throws - see
   the header of siteEvents.js. */
const siteEvents = require('../services/siteEvents');
const gaEvents   = require('../services/gaEvents');

/* ── Cart helpers ───────────────────────────────────────────────── */
function getCart(req) {
  if (!req.session.cart) req.session.cart = { items: [], count: 0, subtotal: 0 };
  // Self-heal: drop poisoned entries (null/empty product_id from old FormData bug
  // where Express urlencoded couldn't parse multipart bodies → req.body was {}).
  const items = req.session.cart.items || [];
  const clean = items.filter(
    i => i.product_id != null && i.product_id !== '' && String(i.product_id) !== 'undefined'
  );
  if (clean.length !== items.length) {
    req.session.cart.items = clean;
    recalc(req.session.cart);
  }
  return req.session.cart;
}

/* Recalculate the cart's own figures. Delegates to cartPricing so the
   cart page, orders.subtotal and the Stripe charge cannot disagree.
 *
 * ⚠️ NO sampleEligible HERE, deliberately. Whether this customer may take
 * free samples is a database question (has this email or address already
 * redeemed?) and recalc is called from synchronous session handlers. The
 * promotion is applied where eligibility is actually known — see
 * cartController.index and the checkout flow — so a cart mutated by a
 * route that has not asked prices at FULL price. Failing closed means a
 * customer occasionally sees the discount appear a step later; failing
 * open would mean giving samples away to everyone, forever. */
function recalc(cart) {
  const priced  = pricing.priceCart(cart.items);
  cart.count    = pricing.itemCount(cart.items);
  cart.subtotal = priced.subtotal;
}

// Strip bundle discount from all items that share the same bundle_id.
// Called when any item in a bundle is removed so the remaining items
// revert to their standard sale price.
function stripBundleGroup(cart, bundleId) {
  if (!bundleId) return;
  cart.items.forEach(i => {
    if (i.bundle_id === bundleId) i.bundle_discount_pct = 0;
  });
}


/* ── Free-sample eligibility, as one function ───────────────────────
   Extracted 2026-12-14 when the coupon endpoint needed the same answer.

   ⚠️ IT HAD TO BE EXTRACTED RATHER THAN COPIED. The coupon handler re-
   prices the cart to judge a code, and pricing needs the sample flag; a
   second copy of this rule would let the cart page and the coupon check
   disagree about whether two samples are free, which lands as a discount
   that changes when you type a code.

   Returns BOTH the boolean and the display state, because index() needs
   the state ('applied' | 'used' | 'unknown' | 'none') for its note and
   the boolean for pricing, and deriving one from the other at the call
   site is how they drift.

   Signed out returns false: eligibility is a database question about an
   email we do not have, and showing an unverified discount is how a cart
   promises $0.00 and a card gets charged $19.98. */
async function sampleEligibility(req, cart) {
  if (!SAMPLE.ENABLED) return { eligible: false, state: 'none' };
  if (!cart.items.some(i => pricing.isSample(i))) return { eligible: false, state: 'none' };
  if (!req.session.customerId) return { eligible: false, state: 'unknown' };

  const who = req.session.customer || {};
  const e = await SampleRedemption.isEligible(who.email, null);
  return { eligible: e.eligible, state: e.eligible ? 'applied' : 'used' };
}

/* ── GET /cart ──────────────────────────────────────────────────── */
exports.index = async (req, res, next) => {
  try {
    const cart = getCart(req);

    /* ── THE FREE-SAMPLE OFFER ON THE CART PAGE ────────────────────
       Three states, and the distinction matters because one of them is
       a promise we cannot yet keep.

       signed in  -> we know their email, so eligibility is a real
                     answer and the discount is applied and priced.
       signed out  -> we know nothing. The samples price at full value
                     and the page says the first two come off at
                     checkout. NOT applied to the total, because showing
                     a discount we have not verified is how a cart ends
                     up promising $0.00 and a card gets charged $19.98.
       ineligible  -> already redeemed on this email. Say so, quietly.

       ⚠️ THE CART IS NEVER THE AUTHORITY. checkoutController recomputes
       this from the typed address as well as the email, because the rule
       is one per email AND one per mailing address and the address does
       not exist yet at this point. */
    const _se = await sampleEligibility(req, cart);
    const sampleEligible = _se.eligible;
    const sampleState    = _se.state;

    /* ⚠️ priceOptsFor, NOT a bare { sampleEligible }. It resolves the
       customer's tier and returns the SAME opts object the checkout and
       the Stripe line items use. Building opts by hand here is how the
       cart page and the charge drift apart. */
    const priceOpts = await tierService.priceOptsFor(req, sampleEligible);
    const priced = pricing.priceCart(cart.items, priceOpts);
    /* Rendered figures come from the SAME call that priced the cart, not
       from cart.subtotal, which was computed without eligibility. */
    /* ⚠️ RESOLVED FROM THE CODE IN SESSION, NEVER FROM A STORED AMOUNT.
       The cart can change between page loads — items added, a sale
       expiring — and a stored discount would be stale in whichever
       direction nobody checked. One indexed lookup, always current. */
    const coupon = await coupons.resolveForRequest(req, priced);

    res.render('pages/cart', {
      coupon,
      /* What the customer actually pays. The coupon comes off the
         already-priced subtotal; priceCart does not know about coupons and
         deliberately never will — it prices LINES, and a coupon is a
         cart-level instrument. */
      payableTotal: Math.max(0, Math.round((priced.subtotal - coupon.amount) * 100) / 100),
      /* Named, not anonymous: "Platinum Trade - 15%" beats an unexplained
         deduction, which generates a support email instead of a sale. */
      tier: priceOpts._tier,
      /* The absolute saving, summed from per-line cents by priceCart.
         Passed separately so the view never recomputes it from a
         percentage and lands a cent away from the charge. */
      tierDiscount: priced.tierDiscount,
      pageTitle: `Cart (${cart.count}) | BathroomVanitiesOutlet.com`,
      metaDesc:  '',
      cart,
      freeShipping: true, // BVO always free
      sampleState,
      sampleDiscount: priced.discount,
      sampleSubtotal: priced.subtotal,
      sampleFreeUnits: priced.freeUnits,
      sampleOffer: SAMPLE,
    });
  } catch (err) { next(err); }
};

/* ── POST /cart/add ─────────────────────────────────────────────── */
exports.add = async (req, res) => {
  const cart = getCart(req);
  const {
    product_id, slug, name, image, qty: rawQty,
    bundle_discount_pct, bundle_id,
  } = req.body;
  // price, original_price, compare_price intentionally NOT read from req.body —
  // monetary values must come from the DB, never from the client.

  // Reject add if product_id is missing — happens when FormData is sent instead
  // of application/x-www-form-urlencoded (Express urlencoded can't parse multipart).
  if (!product_id) {
    if (req.headers['x-requested-with'] === 'XMLHttpRequest' ||
        req.headers.accept?.includes('application/json')) {
      return res.status(400).json({ ok: false, error: 'Missing product_id' });
    }
    return res.redirect('/cart');
  }

  // ── Fetch authoritative price from DB — never trust client-supplied prices ──
  let pricef, comparePricef, isSample, dbImage, saleFields;
  try {
    const [rows] = await bvoPool.query(
      /* category_id joins the same authoritative row the price comes from.

         ⚠️ THE IMAGE COMES FROM HERE TOO, AS OF 2026-10-24, and that is a
         fix not a tidy-up. It used to be taken from req.body alone, so
         every caller had to remember to send it — and one did not. The
         saved-bundles page sent `it.image` while its controller supplies
         the field as `primary_image_url`, so the value was undefined,
         `undefined || ''` became an empty string, and every item added
         from a saved bundle showed a blank tile in the cart. Nothing
         errored; items added straight from the builder looked fine,
         because that page happens to send `item.primary_image`.

         The project's signature defect in another costume: a field that
         was never there, coerced into a plausible-looking empty value.
         Reading it from the product row removes the whole class — a
         caller can no longer forget it, in this path or a future one. */
      /* ⚠️ THE SALE COLUMNS COME FROM saleDiscount.COLUMNS, NOT A HAND-
         WRITTEN LIST. Selecting four of the five would give the cart item
         a silently-undefined window — `undefined` reads as "no bound" in
         saleDiscount.isWindowOpen, so a forgotten sale_ends_at would make
         an expired sale eternal. That is the undefined-column family that
         produced the blank cart tiles two comments above; taking the list
         from the module removes the chance to get it wrong here or in any
         future query. */
      `SELECT p.price, p.compare_price, p.category_id,
              ${saleDiscount.COLUMNS.map(c => `p.${c}`).join(', ')},
              COALESCE(p.primary_image_url, pi.url) AS primary_image
         FROM products p
         LEFT JOIN product_images pi
                ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE p.id = ? AND p.is_active = 1`,
      [product_id]
    );
    if (!rows.length) {
      return res.status(400).json({ ok: false, error: 'Product not found' });
    }
    pricef        = parseFloat(rows[0].price)         || 0;
    comparePricef = parseFloat(rows[0].compare_price) || 0;  // MSRP — 0 means not set
    /* ⚠️ A FREE SAMPLE IS WORTH MONEY, so what counts as a sample is
       decided HERE, from the database row, for the same reason the price
       is. Never from the name or the SKU: "Sample" appears in product
       names outside category 10, and a name test would hand out free
       vanities. Never from req.body: the client would simply claim it. */
    isSample = Number(rows[0].category_id) === SAMPLE.CATEGORY_ID;
    /* ⚠️ THE RULE, NOT A RESOLVED PERCENT. fieldsFrom copies the four
       columns verbatim so cartPricing re-evaluates the WINDOW on every
       render — a sale that ends overnight stops discounting a cart that
       has been open since yesterday, with no re-add required. Storing a
       resolved number here would freeze the markdown into the session, and
       the session is what gets charged (checkoutController prices
       cart.items, and its drift check compares the session against the
       stored order — neither re-reads the catalogue).

       It carries all five fields including sale_label, so the MegaSale
       badge on the cart page comes from the same row as the price rather
       than from a second lookup that could disagree with it. */
    saleFields = saleDiscount.fieldsFrom(rows[0]);
    /* Client value kept only as a fallback, so no path that works today can
       regress if a product genuinely has no image row. The DB wins. */
    dbImage  = rows[0].primary_image || null;
  } catch (err) {
    console.error('[cart/add] DB price lookup failed:', err.message);
    if (req.headers['x-requested-with'] === 'XMLHttpRequest' ||
        req.headers.accept?.includes('application/json')) {
      return res.status(500).json({ ok: false, error: 'Unable to add item. Please try again.' });
    }
    return res.redirect('/cart');
  }

  /* ── NOTHING WITH NO PRICE GETS INTO A CART ──────────────────────────
     A standing commercial control, not a response to a live defect: as of
     2026-10-05 all 6,059 active products carry a real price and none is
     null, zero or negative. This exists so that the day someone adds a
     product and forgets the price, the site cannot take an order for it.

     ⚠️ THE LINE ABOVE IS WHY THIS IS NEEDED. `parseFloat(rows[0].price)
     || 0` turns a NULL price into the NUMBER 0, so an unpriced row does
     not error - it silently becomes free and is perfectly addable. The
     coercion that makes the rest of the handler safe is the same one that
     would hand away stock.

     NO EXEMPTION FOR SAMPLES, deliberately. All 69 samples carry a real
     price (they are $10); the free-sample promotion discounts the two
     most expensive UNITS IN THE CART inside cartPricing.js, after this
     point. So a sample reaching here at zero is itself a defect, and
     blocking it is right. Adding an is_sample bypass would open the exact
     hole this closes.

     Fails CLOSED and says little: the customer gets a neutral message
     rather than "this product has no price", which is an invitation.
     The real reason goes to the log for whoever has to fix the data. */
  if (!Number.isFinite(pricef) || pricef <= 0) {
    console.error(
      `[cart/add] BLOCKED: product_id=${product_id} has a non-positive price ` +
      `(${pricef}). A product is live with no usable price - fix the catalogue row.`
    );
    if (req.headers['x-requested-with'] === 'XMLHttpRequest' ||
        req.headers.accept?.includes('application/json')) {
      return res.status(400).json({
        ok: false,
        error: 'This item is not available to order right now. Please contact us and we will help.',
      });
    }
    return res.redirect('/cart');
  }

  const qty = Math.min(99, Math.max(1, parseInt(rawQty || '1', 10) || 1));

  // Validate bundle discount is exactly one of the allowed tier values (0, 5, 10, 15%).
  // Any other value (e.g. client-supplied 99) is silently reset to 0.
  const ALLOWED_BUNDLE_DISC = new Set([0, 5, 10, 15]);
  const rawDisc      = parseFloat(bundle_discount_pct) || 0;
  const bundleDiscPct = ALLOWED_BUNDLE_DISC.has(rawDisc) ? rawDisc : 0;

  const existing = cart.items.find(i => i.product_id === product_id);
  if (existing) {
    existing.qty            += qty;
    // Refresh price from DB in case it changed since the item was first added
    existing.price           = pricef;
    existing.compare_price   = comparePricef;
    existing.original_price  = comparePricef || pricef;
    /* Refreshed alongside the price, and for the same reason: a line
       added before this flag existed, or before the product was moved
       into/out of category 10, must not keep a stale answer to "is this
       free?". */
    existing.is_sample       = isSample;
    /* Refreshed with the price, and this is the ONLY thing that heals a
       stale sale VALUE. The window self-heals on every render, but an
       admin who corrects a typo'd 50% to 5% does not reach carts already
       in flight until the line is touched. Object.assign rather than a
       field-by-field copy so a future column added to saleDiscount.COLUMNS
       cannot be forgotten here — the omission would be silent. */
    Object.assign(existing, saleFields);
    /* SELF-HEALS A BLANK TILE. Carts already in flight hold items saved
       with image:null from the saved-bundles path. Refreshing on re-add
       repairs those lines instead of leaving a customer looking at a gap
       until they empty the cart. Only fills a MISSING image — it never
       overwrites one that is already there, so a deliberate client value
       survives. */
    if (!existing.image && dbImage) existing.image = dbImage;
  } else {
    cart.items.push({
      product_id,
      slug:                slug      || '',
      name:                name      || '',
      price:               pricef,
      /* Boolean, not the raw category_id: cartPricing requires === true,
         so a truthy string from anywhere cannot buy a free sample. */
      is_sample:           isSample,
      /* DB first, client only as a fallback — see the query above. */
      image:               dbImage   || image || null,
      qty,
      original_price:      comparePricef || pricef,  // MSRP, falls back to sale price
      compare_price:       comparePricef,             // MSRP (0 = not set)
      bundle_discount_pct: bundleDiscPct,
      bundle_id:           bundle_id || null,         // groups items from the same bundle
      /* The sale RULE, spread from the DB row — see the comment at the
         query. Never from req.body: a client-supplied markdown would be a
         client-supplied price, which is the one thing this handler exists
         to refuse. */
      ...saleFields,
    });
  }

  recalc(cart);
  req.session.cart = cart;

  // Explicitly save session before responding. express-session with
  // saveUninitialized:false doesn't flush to MySQL until after the response
  // is sent. On the very first visit (no session in MySQL yet) the bundle
  // builder's sequential fetches + immediate redirect race against the async
  // INSERT — GET /cart arrives before the write completes and sees an empty cart.
  // session.save() blocks the response until MySQL confirms the write.
  const isAjax = req.headers['x-requested-with'] === 'XMLHttpRequest' ||
                 req.headers.accept?.includes('application/json');

  /* RECORDED HERE, past every guard, so the number means "a line was
     actually added to a cart". Recording it earlier would count the blocked
     $0-price adds and the missing-product_id rejects as cart adds, which is
     exactly the kind of flattering-but-wrong metric a dashboard should not
     invent. Not awaited: the customer waits for the cart, not for analytics. */
  siteEvents.record(req, 'add_to_cart', {
    product_id: product_id,
    qty:        qty,
    value:      pricef * qty,
  });
  /* GA4's copy. This handler either redirects to /cart or answers JSON, so
     there is no render to attach a gtag call to - the event waits in the
     session and goes out on the next page the shopper loads. */
  gaEvents.addToCart(req, { product_id: product_id, name: name, price: pricef, qty: qty });

  /* ── Sample request, as its own signal ──────────────────────────────
     Added 2026-12-29 for the funnel model (BVO_GOOGLE_ADS_KEYWORD_PLAN
     §8 / Stage 6). A sample costs the shopper nothing, so it is a weaker
     signal than a cart add of a real vanity — but it is a strong FURNITURE
     BUYING signal: nobody orders finish samples for a bathroom they are
     not about to renovate, and the request carries a shipping address.

     ⚠️ DELIBERATELY FIRES ALONGSIDE add_to_cart, NOT INSTEAD OF IT. A
     sample IS a cart add and must keep appearing in cart-add counts, or
     the funnel's first step quietly loses rows. The consequence is that
     these two events overlap by design: any funnel that sums them is
     double-counting, and any query comparing them must say which it
     means. Recorded here, past the same guards, for the same reason the
     add_to_cart above is. */
  if (isSample) {
    siteEvents.record(req, 'sample_request', {
      product_id: product_id,
      qty:        qty,
      /* No value. A free sample has a list price but earns nothing, and
         putting a dollar figure on it would let it inflate any report
         that sums value_cents across events. */
    });
    gaEvents.queue(req, 'sample_request', {
      currency: 'USD',
      value:    0,
      items:    [{ item_id: String(product_id), item_name: String(name || '').slice(0, 100), quantity: qty }],
    });
  }

  req.session.save(err => {
    if (err) console.error('[cart/add] session save error:', err.message);
    if (isAjax) return res.json({ ok: true, count: cart.count, subtotal: cart.subtotal });
    res.redirect('/cart');
  });
};

/* ── POST /cart/update ──────────────────────────────────────────── */
exports.update = (req, res) => {
  const cart = getCart(req);
  const { product_id, qty: rawQty } = req.body;
  // NaN (non-numeric input) → 0 → removes item; valid values capped at 99.
  const qty = Math.min(99, parseInt(rawQty, 10) || 0);

  if (qty <= 0) {
    const removed = cart.items.find(i => i.product_id === product_id);
    cart.items = cart.items.filter(i => i.product_id !== product_id);
    // If this item was part of a bundle, strip discounts from its bundle-mates.
    if (removed?.bundle_discount_pct > 0) stripBundleGroup(cart, removed.bundle_id);
  } else {
    const item = cart.items.find(i => i.product_id === product_id);
    if (item) item.qty = qty;
  }

  /* ── BELT AND BRACES ON THE $0 RULE ──────────────────────────────────
     cart/add refuses to put a non-positive price in the cart, which is
     the control that matters. This is the second line: a line item can
     reach this handler at zero WITHOUT ever passing through that check.

     Two ways it happens, neither hypothetical:
       * a session that predates the add-guard, still live in the session
         store, carrying an item priced before anyone was looking;
       * a product that was correctly priced when it was added and has
         since been edited to zero. The add-guard ran, and passed, before
         the mistake existed.

     Quantity changes are the moment to re-check, because that is the
     customer actively moving toward checkout with that line.

     Removed rather than zero-priced: leaving it visible at $0 invites
     the order this exists to prevent. Logged with the product id so the
     catalogue row can be fixed.

     ⚠️ Number() FIRST. Cart lines are session JSON, so a price can come
     back as the STRING "0.00", which is truthy. A bare `!item.price`
     check would pass it straight through. */
  const _zeroLines = cart.items.filter(i => {
    const p = Number(i && i.price);
    return !Number.isFinite(p) || p <= 0;
  });
  if (_zeroLines.length) {
    _zeroLines.forEach(l => console.error(
      `[cart/update] DROPPED zero-priced line: product_id=${l.product_id} ` +
      `price=${l.price} - a live product has no usable price, fix the catalogue row.`
    ));
    const _drop = new Set(_zeroLines.map(l => l.product_id));
    cart.items = cart.items.filter(i => !_drop.has(i.product_id));
    /* Bundle-mates lose their discount, same as any other removal. */
    _zeroLines.forEach(l => {
      if (l.bundle_discount_pct > 0) stripBundleGroup(cart, l.bundle_id);
    });
  }

  recalc(cart);
  req.session.cart = cart;
  req.session.save(err => {
    if (err) console.error('[cart/update] session save error:', err.message);
    res.redirect('/cart');
  });
};

/* ── POST /cart/remove ──────────────────────────────────────────── */
exports.remove = (req, res) => {
  const cart    = getCart(req);
  const removed = cart.items.find(i => i.product_id === req.body.product_id);
  cart.items    = cart.items.filter(i => i.product_id !== req.body.product_id);
  // If this item was part of a bundle, strip discounts from its bundle-mates.
  if (removed?.bundle_discount_pct > 0) stripBundleGroup(cart, removed.bundle_id);
  recalc(cart);
  req.session.cart = cart;
  req.session.save(err => {
    if (err) console.error('[cart/remove] session save error:', err.message);
    res.redirect('/cart');
  });
};

/* ── POST /cart/coupon ──────────────────────────────────────────────
   Apply a typed code.

   ⚠️ THE CART IS RE-PRICED BEFORE THE CODE IS JUDGED. A coupon's value
   depends on what is in the cart right now — which lines are on sale,
   what the tier is worth — so judging it against a stale price is how a
   customer gets told their code is worth $0 when it is not.

   Always 200 with a JSON body. A code that does nothing is not an HTTP
   error; it is a normal outcome with an explanation, and the page needs
   the explanation more than it needs a status code. */
exports.applyCoupon = async (req, res) => {
  try {
    const cart = getCart(req);
    const { eligible: sampleEligible } = await sampleEligibility(req, cart);
    const priceOpts = await tierService.priceOptsFor(req, sampleEligible);
    const priced = pricing.priceCart(cart.items, priceOpts);

    const result = await coupons.apply(req, req.body && req.body.code, priced);

    return res.json({
      ok:      result.ok,
      message: result.message,
      reason:  result.reason,
      amount:  (result.state && result.state.amount) || 0,
      code:    (result.state && result.state.code) || null,
    });
  } catch (err) {
    console.error('[cart.applyCoupon]', err);
    /* Fails to NO coupon, never to a wrong one. */
    return res.status(500).json({ ok: false, message: 'Could not check that code. Please try again.' });
  }
};

/* ── POST /cart/coupon/remove ───────────────────────────────────── */
exports.removeCoupon = (req, res) => {
  coupons.clearCode(req);
  return res.json({ ok: true });
};
