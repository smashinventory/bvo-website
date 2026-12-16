'use strict';

const siteEvents = require('../services/siteEvents');
const gaEvents   = require('../services/gaEvents');
/* Fresh consent lifts an unsubscribe block at Brevo. */
const consentUnblock = require('../services/consentUnblock');

/* ═══════════════════════════════════════════════════════════════════════
   Checkout Controller — Stripe, embedded Payment Element

   FLOW
   ────
     GET  /checkout                 review page + Payment Element mount
     POST /checkout/session  (AJAX) write the order, create a Checkout
                                    Session, return its client_secret
     GET  /checkout/return          Stripe returns the buyer here
     POST /checkout/webhook         Stripe tells US what happened — this
                                    is the authoritative path
     GET  /checkout/success         confirmation
     GET  /checkout/cancel          abandoned / failed

   Card data never touches this server. The Payment Element is an iframe
   served by Stripe; we hold only ids. That keeps BVO at PCI SAQ A, which
   is the same reason Authorize.net's AcceptUI was used before it. Custom
   card inputs against Stripe.js would be SAQ A-EP. Do not "simplify" the
   Element away.

   ── WHY THE ORDER IS WRITTEN BEFORE THE PAYMENT ────────────────────────
   The Authorize.net flow authorised the card and THEN inserted the order.
   When the insert failed it left the customer holding a transaction id and
   a message asking them to phone in — money moved, no order existed.

   Here the order row is written first as `pending`, and its id travels to
   Stripe in metadata. If the database is unreachable we never reach
   Stripe, so no card is ever touched for an order that does not exist.

   It also means the cart does not have to survive the round trip: the
   webhook has no `req.session`, and reconstructing a bundle cart from
   Stripe line items would be fragile. The order id is eight bytes.

   ── WHY THE WEBHOOK IS AUTHORITATIVE, NOT THE RETURN URL ───────────────
   The browser may never come back — closed tab, dead battery, tunnel.
   GET /checkout/return is a courtesy that shows the customer a result.
   POST /checkout/webhook is what actually moves the order forward, and
   Stripe retries it for days if we fail.

   ── PAYMENT MODEL ──────────────────────────────────────────────────────
   AUTHORISE at checkout. CAPTURE from the admin, typically within 48
   hours, once staff have verified the buyer, the delivery access and the
   stock. See docs/briefs/BVO_COMMERCE_STACK_BRIEF.md §2. This file must
   never capture.

   Required env vars:
     STRIPE_SECRET_KEY
     STRIPE_PUBLISHABLE_KEY
     STRIPE_WEBHOOK_SECRET
     SITE_URL                 absolute, for the return URL
   ═══════════════════════════════════════════════════════════════════════ */

const crypto      = require('crypto');
const { bvoPool } = require('../config/database');
const stripe      = require('../services/stripeService');
const brevo       = require('../services/brevoService');
const orderEmails = require('../services/orderEmails');
const geocode     = require('../services/geocodeService');
/* Pure function, own module — see src/utils/addressProvenance.js for why
   the delivery address's origin is decided here and not sent by the page. */
const { addressProvenance } = require('../utils/addressProvenance');
/* Server-side, own key — a verdict the page could set is one a fraudster
   could forge. See src/services/addressValidationService.js. */
const addrVal = require('../services/addressValidationService');

/* Saved addresses + the velocity signal behind items 6/9. Every method
   catches its own errors and returns {ok:false} — nothing in here may
   throw into a checkout. */
const CustomerAddress = require('../models/CustomerAddress');
/* Free-sample eligibility: one per email AND one per mailing address.
   The two unique indexes in sample_redemptions are the real enforcement;
   this model is how the cart and checkout ask politely in advance. */
const SampleRedemption = require('../models/SampleRedemption');
const SAMPLE_OFFER     = require('../config/sampleOffer');
/* Match-or-create the customer from the address typed on page 1. Needed
   since the identity gate was removed (2026-09-28) — previously
   requireIdentity guaranteed a customerId was already on the session. */
const Customer    = require('../models/Customer');
const emailVerify = require('../services/emailVerificationService');
/* Residential vs liftgate, labels and the page-2 acknowledgement — all
   derived from one table so they cannot drift apart. See the header of
   that file for the liftgate bug that prompted it. */
const deliveryLocation = require('../utils/deliveryLocation');

/* The ONE pricing module. calcTotal below used to hold its own copy of
   the formula; see the comment there for why that was dangerous. */
const pricing = require('../utils/cartPricing');
const tierService = require('../services/tierService');

/* The ONE coupon resolver. Checkout must never compute a discount itself —
   the cart page and this file have to produce the same figure, and the only
   way to guarantee that is for both to call the same function. */
const couponService = require('../services/couponService');

/* ── Helpers ────────────────────────────────────────────────────── */

function getCart(req) {
  if (!req.session.cart) req.session.cart = { items: [], count: 0, subtotal: 0 };
  return req.session.cart;
}

/* ── GET /checkout/identify ── the email-first gate ───────────────────
   Spec 7.1 (guest checkout superseded) and 7.2. Owner, 2026-09-27:
   "on cart page and they select checkout — if they do not have an
   account, we take them through a quick account setup or sign in."

   NO NEW AUTH MACHINERY. This page posts to the existing
   /account/code and /account/verify, which already carry the rate
   limits, the timing-safe comparison, the no-enumeration property and
   the Brevo blocklist check. A second code path for the same job would
   be a second place for those to drift.

   Sign-in and register are the same action here, which is why nothing
   on the page promises one or the other — the endpoint deliberately
   does not find out which it is. */
function identifyPage(req, res) {
  /* Already known: never make someone sign in twice. */
  if (req.session.customerId) return res.redirect(req.session.returnTo || '/checkout');

  /* An empty cart has nothing to identify FOR. Sending them to sign in
     and then to an empty checkout is a dead end; the cart page at least
     says so and offers a way out. */
  const cart = req.session.cart;
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    return res.redirect('/cart');
  }

  return res.render('pages/checkout-identify', {
    pageTitle: 'Sign in to check out | BathroomVanitiesOutlet.com',
    metaDesc:  '',
    /* Validated in requireIdentity before it was stored, and validated
       again by /account/verify. Defaulted here so a direct visit with no
       stored value still lands somewhere sensible. */
    returnTo:  req.session.returnTo || '/checkout',
    cartCount: cart.count || cart.items.length,
    /* Read from the service rather than typed into the template, so the
       page cannot go on promising ten minutes after the TTL moves. */
    codeTtlMinutes: require('../services/authCodeService')._limits.CODE_TTL_MINUTES,
  });
}
exports.identifyPage = identifyPage;

/** Pre-tax subtotal, recalculated server-side — never trust the client.
 *
 *  This is NOT the amount charged. Once Stripe Tax is on, the total is
 *  whatever Stripe computes for the delivery address, and `orders.total`
 *  is set from `session.amount_total` in the webhook. Writing our own
 *  figure into `total` would put the books out of step with the money. */
function calcTotal(items, opts) {
  /* ⚠️ DELEGATES. This function used to carry its own copy of the
     pricing formula, as did cartController.recalc and
     stripeService.buildLineItems — three copies of the arithmetic that
     decides what a customer pays. They were not identical: these two
     rounded the LINE TOTAL once while Stripe rounded the UNIT and
     multiplied, so any discounted line with qty > 1 and a half-cent unit
     price was DISPLAYED at one figure and CHARGED at another. Reachable
     in production, since the bundle builder carries mirror_qty and
     faucet_qty.
     cartPricing matches Stripe, because Stripe's number is the money.
     See gates/gate_cart_pricing.js, which asserts that and will fail if
     a private copy of the formula reappears in this file. */
  return pricing.priceCart(items, opts).subtotal;
}

/**
 * The cart total for THIS buyer, with the free-sample offer applied.
 *
 * ⚠️ THE DISPLAY PAGES USED TO IGNORE THE OFFER ENTIRELY. calcTotal was
 * called with no options on checkout page 1, the delivery page and the
 * payment page, so every screen showed the undiscounted figure while the
 * stored order had the discount. The customer was promised the samples
 * came off at checkout and then watched them not come off. One helper
 * now, used by all three, so they cannot drift again.
 *
 * Returns { subtotal, opts } - the opts are handed to priceCart and to
 * Stripe so the figure shown, the figure stored and the figure charged
 * are one computation.
 */
async function buyerTotal(cartItems, order) {
  const email = order && order.guest_email;
  const addr  = order ? shipAddrFromOrder(order) : null;
  const elig  = (SAMPLE_OFFER.ENABLED && email)
    ? await SampleRedemption.isEligible(email, addr)
    : { eligible: false };
  /* ⚠️ THE FROZEN RATE OFF THE ORDER, not a live resolve. buyerTotal's
     three callers are the delivery page, the pay page and the Stripe line
     items — all AFTER the order exists. They must reproduce the figure the
     order was written with, or the delivery page shows one number and the
     charge is another. tier_pct comes back from MariaDB as a string, and
     cartPricing refuses strings, hence Number(). */
  const opts = {
    sampleEligible: elig.eligible,
    tierPct: Number(order && order.tier_pct) || 0,
  };
  const subtotal = calcTotal(cartItems, opts);

  /* ── The coupon, READ BACK OFF THE ORDER rather than re-resolved ──────
   *
   * Every caller of this helper is a page that DISPLAYS a figure, and the
   * figure a checkout page must display is the one the order is actually
   * priced at — not a fresh opinion formed a second later. The order's
   * stored discount has already been checked against a live re-resolve in
   * createSession, which is the place where getting it wrong costs money;
   * repeating that work here would only create a second answer that could
   * differ from the first.
   *
   * Same reasoning as tier_pct two lines up, and the same Number() for the
   * same reason: MariaDB hands DECIMAL back as a string. */
  const couponOff  = Math.max(0, Number(order && order.coupon_discount) || 0);
  const couponCode = couponOff > 0 ? (order && order.coupon_code) || null : null;
  const payable    = Math.round((subtotal - couponOff) * 100) / 100;

  return { subtotal, opts, couponCode, couponOff, payable };
}

/** The shipping address of an ORDER, in the shape addressKey() wants.
 *
 *  ⚠️ THE PAYMENT STEP MUST REACH THE SAME ELIGIBILITY ANSWER saveInfo
 *  DID, or the cart shows one figure and the card is charged another —
 *  the exact failure the single pricing module exists to prevent, just
 *  arrived at from a different direction. saveInfo decides from the
 *  typed body; this rebuilds the same object from the columns those
 *  values were written to, so both hash to the same key.
 *
 *  Only the fields addressKey actually reads. Adding more would be
 *  harmless to the hash but would imply they matter. */
function shipAddrFromOrder(o) {
  return {
    place_id: o.ship_place_id || null,
    address1: o.ship_address1 || '',
    address2: o.ship_address2 || null,
    city:     o.ship_city     || '',
    state:    o.ship_state    || '',
    zip:      o.ship_zip      || '',
  };
}

/** BVO-YYYY-MM-DD-NNNNN. The +106 offset preserves continuity with the
 *  pre-migration numbering and must not be removed. */
function makeOrderNumber(insertId) {
  const now = new Date();
  return `BVO-${now.getFullYear()}-`
       + `${String(now.getMonth() + 1).padStart(2, '0')}-`
       + `${String(now.getDate()).padStart(2, '0')}-`
       + `${String(insertId + 106).padStart(5, '0')}`;
}

/* Origin for Stripe's return_url. ALWAYS THE CANONICAL HOST.
 *
 * ── WHAT THIS USED TO DO, AND WHY IT CHANGED, 2026-11-30 ──────────────
 *
 * It used to echo back whichever Host the request carried, so long as that
 * Host was in ALLOWED_RETURN_HOSTS. Both the www host and the apex are in
 * that list, so a buyer whose request hit the APEX got
 *
 *     return_url = https://bathroomvanitiesoutlet.com/checkout/return?...
 *
 * Stripe sent them there after payment, and server.js:610 301'd them apex
 * → www. They landed on the canonical host with document.referrer set to
 * our OWN apex — a self-referral, which starts a brand new GA4 session.
 * The purchase event is queued below at /checkout/return and flushed on
 * the page AFTER that redirect, so every sale was credited to a session
 * that began at the Stripe return, with a source GA4 cannot classify.
 *
 * Symptom, 28 days to 2026-11-28: the only key event and the whole of the
 * $86.90 revenue sat under channel "Unassigned", while Organic Search
 * showed 305 engaged sessions and $0. See
 * docs/briefs/BVO_ANALYTICS_OPPORTUNITIES.md item 5.
 *
 * ── WHY DERIVING FROM THE REQUEST WAS RIGHT ONCE, AND IS NOT NOW ──────
 *
 * The original reason was real: the site was served from the Hostinger
 * temp domain, and a return_url built from SITE_URL sent the buyer to a
 * domain that did not resolve — payment authorises, webhook fires,
 * customer sits on a spinner forever. That happened on the first live
 * test, 2026-09-25. But Hostinger performed a domain CHANGE on
 * 2026-09-30 (see the note on the allowlist below): the temp hostname no
 * longer resolves at all, and the site is on its final URL. The condition
 * the workaround existed for is gone, and the workaround is now the bug.
 *
 * ── WHAT THE ALLOWLIST IS FOR NOW ─────────────────────────────────────
 *
 * The Host header is attacker-controllable. It is no longer used to build
 * the URL at all, so the open-redirect concern it guarded against cannot
 * arise — that is the security win, not a loss. The list is kept because
 * BOTH of our hosts belong in it: an unrecognised Host is then worth a
 * log line, and that line is not drowned out by every legitimate apex
 * visit. gate_account_paths.js asserts both hosts stay listed.
 *
 * req.protocol is no longer read either: siteUrl.base() carries https.
 * One fewer attacker-influenced input on the payment path.
 */
/* The staging hostname slategrey-falcon-350174.hostingersite.com was removed
   on 2026-09-30. Hostinger performed a domain CHANGE, not an alias: the
   activity log reads "Website slategrey-falcon-350174.hostingersite.com
   domain was changed to bathroomvanitiesoutlet.com" (00:37:54). The old
   hostname now fails to connect outright — verified, ERR_HTTP2_PROTOCOL_ERROR
   — so it is not a fallback, it is a dead entry, and a dead entry in an
   allowlist is just extra surface for a forged Host header. */
const ALLOWED_RETURN_HOSTS = new Set([
  'www.bathroomvanitiesoutlet.com',
  'bathroomvanitiesoutlet.com',
]);

function returnOrigin(req) {
  const host = (req.get('host') || '').toLowerCase();
  if (!ALLOWED_RETURN_HOSTS.has(host)) {
    console.warn('[checkout] unrecognised Host header:', host,
      '— add it to ALLOWED_RETURN_HOSTS if legitimate. The return URL is ' +
      'the canonical host either way.');
  }
  /* siteUrl.base() is the SAME source server.js:592 builds CANONICAL_HOST
     from, so the URL handed to Stripe can never be the one the canonical
     redirect would 301. That identity is the whole fix, and
     gate_checkout_return_origin.js asserts it by running both. */
  return require('../utils/siteUrl').base().replace(/\/+$/, '');
}

/* Exported ONLY so a gate can run it. Rule 14: a gate has to execute the
   real decision, and a gate that re-implemented this would be asserting
   its own copy. Underscore-prefixed so it reads as internal at the call
   site; nothing in src/ imports it. */
exports._returnOrigin = returnOrigin;

/* ═══ THREE-PAGE CHECKOUT ═══════════════════════════════════════════
   1  GET  /checkout            who you are, where it goes
      POST /checkout/info       -> writes the DRAFT order
   2  GET  /checkout/delivery   what will physically happen
      POST /checkout/delivery   -> instructions + curbside acknowledgement
   3  GET  /checkout/payment    Stripe session created HERE
      POST /checkout/session

   Why three pages rather than one: Stripe's Shipping Address Element
   cannot be pre-filled or satisfied from the API, so the only way to
   collect a ship-to without forcing the buyer to type a second address
   is to own the field ourselves — which means collecting it before
   Stripe exists. See docs/briefs/BVO_CHECKOUT_SPEC.md §0.

   The order row is created on page 1, with a real email attached. That
   is the difference between an abandoned checkout we can follow up and
   the nine anonymous `pending` rows of 2026-09-25.

   STAGE 1 is guest-only. Sign-in and registration are stage 2; no dead
   UI for them is rendered here.
   ═══════════════════════════════════════════════════════════════════ */

/** E.164 for storage. Mirrors e164() in checkout-info.ejs — the client
 *  normalises for display, this one is what actually reaches the column,
 *  because a form post can arrive without ever running the page's JS. */
/**
 * The buyer's IP, as one canonical expression.
 *
 * Rule 10: one source per fact. This was written inline in saveInfo and was
 * about to be written a second time in saveDelivery, which is how two
 * copies of one rule come to disagree.
 *
 * x-forwarded-for first, leftmost entry: `trust proxy` is set
 * (server.js:31) and Hostinger fronts the app, so req.ip alone would record
 * the proxy rather than the customer. The leftmost entry is the closest
 * thing to the real client available, and it IS client-supplied and
 * therefore spoofable — which is acceptable for evidence of what we
 * recorded at the time, and would not be acceptable for access control.
 */
function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
      || req.ip
      || null;
}

/**
 * Version of the curbside delivery terms the buyer ticks on page 2.
 *
 * WHY A VERSION AND NOT JUST A TIMESTAMP
 * A timestamp proves someone ticked a box. It does not prove WHAT they
 * agreed to, which is the only question that matters in a dispute over a
 * refused delivery. Pairing the two makes the record defensible.
 *
 * BUMP THIS whenever the curbside copy in views/pages/checkout-delivery.ejs
 * changes in substance - what the driver does, where they stop, who must be
 * present, or what signing the receipt means. Do not bump it for typos or
 * styling. A stale version silently attributes new terms to old orders.
 */
const DELIVERY_TERMS_VERSION = '2026-09-26.curbside.v1';

function toE164(raw) {
  const s = String(raw || '').trim()
    .replace(/[\s,;]*(?:ext|extension|xt|x|#)\.?\s*\d+\s*$/i, '');
  let d = s.replace(/[^\d+]/g, '');
  if (d.charAt(0) === '+') return d;
  d = d.replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.charAt(0) === '1') return '+' + d;
  return d ? '+' + d : '';
}

/* DELIVERABLE STATES — the continental US, plus DC.

   AK AND HI ARE DELIBERATELY ABSENT, removed 2026-10-01. The published
   Shipping Policy says: "We do not currently ship to Alaska, Hawaii, Puerto
   Rico, US territories, or international addresses." Until this change the
   code disagreed with the page — both lists carried AK and HI, so an
   Anchorage or Honolulu shopper could pay and receive a confirmation for an
   order that was never going to ship.

   Territories (PR VI GU AS MP) were already absent and stay absent.
   There is no country field anywhere in checkout, so international is
   blocked by construction rather than by a rule.

   THIS LIST IS DUPLICATED, ON PURPOSE AND UNAVOIDABLY, in
   views/pages/checkout-info.ejs as STATES — one is the dropdown the buyer
   sees, this one is what decides what enters the database. They must stay
   identical: a state in the dropdown but not here fails on submit with no
   explanation, and a state here but not in the dropdown is unreachable.
   gate_shipping_exclusions.js asserts they match, character for character. */
const US_STATES = new Set(('AL AZ AR CA CO CT DE FL GA ID IL IN IA KS KY LA ME MD MA MI '
  + 'MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC')
  .split(' '));

/* ZIP prefixes for the two states above. Dropping the state codes alone
   leaves a hole: the form posts state and ZIP independently, so picking a
   neighbouring state with a Honolulu ZIP would pass. Checking both closes it
   and also catches an honest typo.
     Alaska  995-999
     Hawaii  967-968  */
const NON_DELIVERABLE_ZIP3 = new Set(['995', '996', '997', '998', '999', '967', '968']);

/* Freight forwarders and storage facilities, also excluded by the published
   policy.

   BE HONEST ABOUT WHAT THIS IS. A forwarder is a business, not an address
   shape — there is no rule that separates "ShipToUSA Freight Forwarding, 123
   Industrial Blvd" from any other commercial address. This matches operator
   names and obvious keywords, which stops the careless case and will not stop
   a determined one. It is a speed bump, not a gate, and the real enforcement
   is a human noticing a suspect consignee before the pallet moves.

   Kept deliberately narrow. A regex greedy enough to catch every forwarder
   would also reject real customers on Storage Road, and a blocked genuine
   order costs more than a forwarder that slips through. */
const NON_DELIVERABLE_PATTERNS = [
  { re: /\bfreight\s*forward(?:er|ing)?\b/i,  why: 'freight forwarder' },
  { re: /\bshipping\s*agent\b/i,              why: 'freight forwarder' },
  { re: /\bcargo\s*agent\b/i,                 why: 'freight forwarder' },
  { re: /\bself[-\s]*storage\b/i,             why: 'storage facility' },
  { re: /\bpublic\s*storage\b/i,              why: 'storage facility' },
  { re: /\bextra\s*space\s*storage\b/i,       why: 'storage facility' },
  { re: /\bcubesmart\b/i,                     why: 'storage facility' },
  { re: /\blife\s*storage\b/i,                why: 'storage facility' },
  { re: /\bu-?haul\b/i,                       why: 'storage facility' },
  { re: /\bstorage\s*(?:unit|facility|center|centre)\b/i, why: 'storage facility' },
];

/** The first exclusion a set of address lines trips, or null. */
function nonDeliverableReason(lines) {
  const hay = lines.filter(Boolean).join(' \n ');
  for (const p of NON_DELIVERABLE_PATTERNS) if (p.re.test(hay)) return p.why;
  return null;
}

/** Server-side validation. The page validates too, for the buyer's sake;
 *  this is the copy that decides what enters the database. */
function validateInfo(b) {
  const errors = {};
  const v = k => String(b[k] || '').trim();

  /* EMAIL IS BACK ON THIS FORM (2026-09-28). It was removed on 09-27
     when /checkout/identify proved it by code; that gate is gone,
     because Brevo delivered a sign-in code eleven minutes late and a
     checkout cannot wait on Gmail.

     Shape only. There is no "does this address exist" check and there
     must not be one — that is the enumeration leak authCodeService goes
     to some trouble to avoid, and it would be pointless here anyway
     since ownership is proven AFTER the order, not before. */
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email')))
    errors.email = 'Enter a valid email address so we can send your order confirmation.';

  if (v('ship_name').length < 2)
    errors.ship_name = 'Enter the name of the person receiving the delivery.';
  if (!v('ship_address1'))
    errors.ship_address1 = 'Enter a street address.';
  if (!v('ship_city'))
    errors.ship_city = 'Enter a city.';
  /* The message names the reason when the state is a real one we do not
     serve. "Choose a state" in front of someone who just chose Hawaii reads
     as a broken form; they retry, fail again, and leave without knowing why. */
  if (!US_STATES.has(v('ship_state').toUpperCase())) {
    errors.ship_state = ['AK', 'HI'].includes(v('ship_state').toUpperCase())
      ? 'We ship by freight truck to the continental US only, so we cannot deliver to Alaska or Hawaii.'
      : 'Choose a state.';
  }
  if (!/^\d{5}(-\d{4})?$/.test(v('ship_zip')))
    errors.ship_zip = 'Enter a 5-digit ZIP code.';
  else if (NON_DELIVERABLE_ZIP3.has(v('ship_zip').slice(0, 3)))
    errors.ship_zip = 'That ZIP code is in Alaska or Hawaii, which we cannot deliver to by freight.';
  if (!/^\+1\d{10}$/.test(toE164(v('ship_phone'))))
    errors.ship_phone = 'Enter a 10-digit phone number, e.g. (404) 555-1234.';
  /* THREE VALUES NOW, and isValid deliberately does NOT accept the
     legacy 'commercial'. Legacy mapping exists for READING old rows;
     accepting it from a live form post would let the page keep
     submitting a value whose meaning is now ambiguous. A stale cached
     page gets a visible validation error rather than a silent
     mis-booking. */
  if (!deliveryLocation.isValid(v('ship_address_type')))
    errors.ship_address_type = 'Choose where the truck is delivering to.';

  /* PO boxes cannot take a freight delivery. Catching it here saves a
     cancelled order and a refund three days from now. */
  if (/\bP\.?\s*O\.?\s*BOX\b/i.test(v('ship_address1')))
    errors.ship_address1 = 'We ship by freight truck and cannot deliver to a PO box.';

  /* Freight forwarders and storage facilities — also excluded by the
     published policy. Checked across BOTH address lines and the recipient
     name, because "CubeSmart" lands in ship_name as often as in the street.
     See NON_DELIVERABLE_PATTERNS for why this is a speed bump, not a gate. */
  {
    const why = nonDeliverableReason([v('ship_address1'), v('ship_address2'), v('ship_name')]);
    if (why === 'freight forwarder')
      errors.ship_address1 = 'We cannot deliver to a freight forwarder. Please give us the final delivery address.';
    else if (why === 'storage facility')
      errors.ship_address1 = 'We cannot deliver to a storage facility. Freight delivery needs someone present to inspect and sign for the shipment.';
  }

  return errors;
}

/**
 * One address, one string — the key that decides whether we have already
 * validated and already warned about this exact address.
 *
 * Normalised the same way addressProvenance normalises, so retyping the
 * same address in capitals is not a different address and does not buy a
 * second billable validation call.
 */
function addressKey(f) {
  return ['ship_address1', 'ship_address2', 'ship_city', 'ship_state', 'ship_zip']
    .map(k => String(f[k] || '').trim().toLowerCase().replace(/\s+/g, ' '))
    .join('|');
}

/** Splits "Mary Anne Fitzgerald-Smith" on the LAST space. A single word
 *  is a first name — a mononym is not a surname. */
function splitName(full) {
  const s = String(full || '').trim();
  const cut = s.lastIndexOf(' ');
  return cut > 0
    ? { first: s.slice(0, cut), last: s.slice(cut + 1) }
    : { first: s, last: '' };
}

/**
 * Consume the one-shot checkout messages. READ AND DELETE IN ONE STEP.
 *
 * THE BUG THIS FIXES (2026-09-27)
 * Both checkout GET handlers used to read these into the render call and
 * delete them on the line AFTER res.render(). Both handlers also begin
 * with early returns - an empty cart redirects to /cart, and page 2's
 * requireDraft() bails when there is no draft order. On any of those paths
 * the function returned before the deletes ran, so the message was never
 * consumed.
 *
 * The cart is emptied on a completed purchase, so the commonest way to
 * reach that state is to finish an order. Sessions live seven days. The
 * result: a buyer who hit any error, or who simply completed a purchase
 * after one, came back days later to buy a mirror and was shown the old
 * banner - plus their previously typed address prefilled and red
 * validation errors on a form they had not submitted.
 *
 * It presents as a caching problem because the page looks stale. It is
 * not: Cache-Control is already 'no-store' on every HTML response. It was
 * a flash message that nothing ever cleared.
 *
 * Called at the TOP of both handlers, before any early return, so the
 * messages are consumed whether or not the page renders. A message
 * discarded on an empty-cart redirect is the right outcome: "we could not
 * save your details" is meaningless once there is nothing in the cart.
 */
function takeCheckoutFlash(req) {
  const s = req.session || {};
  const flash = {
    errors: s.checkoutErrors || {},
    old:    s.checkoutOld    || {},
    error:  s.checkoutError  || null,
    /* The address warning is one-shot for exactly the same reason as the
       rest of these: left behind on an early-return path it would greet a
       returning buyer weeks later with a caution about an address they
       already delivered to. Same bug, same fix - consumed here, before
       anything can bail out. */
    addrWarning: s.addrWarning || null,
  };
  delete req.session.checkoutErrors;
  delete req.session.checkoutOld;
  delete req.session.checkoutError;
  delete req.session.addrWarning;
  return flash;
}

/* ── GET /checkout — page 1 ─────────────────────────────────────── */
exports.show = async (req, res) => {
  /* FIRST, before the empty-cart return below can skip it. */
  const flash = takeCheckoutFlash(req);

  const cart = getCart(req);
  if (cart.items.length === 0) return res.redirect('/cart');

  /* Coming back to edit: repopulate from the draft rather than making
     them retype. */
  let draft = null;
  if (req.session.checkoutDraft?.orderId) {
    const [[row]] = await bvoPool.query(
      `SELECT guest_email, ship_first_name, ship_last_name, ship_phone,
              ship_phone_ext, ship_address1, ship_address2, ship_city,
              ship_state, ship_zip, ship_address_type
         FROM orders WHERE id = ? AND ${EDITABLE}`,
      [req.session.checkoutDraft.orderId]
    ).catch(() => [[null]]);
    draft = row || null;
  }

  /* ── AUTHENTICATED ONLY, AND THIS DISTINCTION IS LOad-BEARING ─────
     req.session.customerId means PROVEN identity — a code sign-in or a
     recognised device. It is NOT set merely because somebody typed an
     address into the email field on this page.

     Everything below reads customerId rather than orderCustomerId for
     exactly that reason. Prefilling a saved address, or pre-ticking a
     consent box, from an UNVERIFIED email would mean anyone who guesses
     a customer's address gets shown that customer's home address and
     marketing choices. That is the leak the gate used to prevent, and
     removing the gate must not reintroduce it.

     So an unidentified buyer gets an empty form and types their address.
     A returning buyer on the same laptop is recognised by the device
     cookie and gets everything prefilled with no code and no wait. That
     is the trade, and it is the right way round.

     A failed read degrades to the spec defaults rather than throwing: an
     unavailable database must not take checkout down over a checkbox. */
  let customerRow = null;
  try {
    if (req.session.customerId) {
    const [[row]] = await bvoPool.query(
      /* The *_consent_at timestamps come along because both consent
         flags are NOT NULL DEFAULT 0 — the flag alone cannot tell
         "never asked" from "asked and declined", and the checkbox
         default depends on that difference. */
      `SELECT id, email, first_name,
              accepts_marketing, marketing_consent_at,
              delivery_sms_consent, delivery_sms_consent_at
         FROM customers WHERE id = ? LIMIT 1`,
      [req.session.customerId]
    );
    customerRow = row || null;
    }
  } catch (err) {
    console.error('[checkout.show] customer read failed:', err && err.message);
  }

  /* Item 28 — prefill for a returning buyer.
     Only consulted when there is no draft and nothing bounced back from
     a failed submit: a saved address must never overwrite what the buyer
     has already typed on THIS order.

     Returns null on any failure. An empty form is a poor experience; a
     500 is a lost sale.

     customerId, NOT orderCustomerId — see the block above. A saved
     address may only be shown to someone who PROVED they are that
     customer, never to someone who merely typed their address into the
     email field. Prefilling from an unverified address would hand a
     stranger's home address to anyone who can guess their email. */
  const savedAddress = (req.session.customerId && !draft && !flash.old.ship_address1)
    ? await CustomerAddress.mostRecent(req.session.customerId, 'shipping')
    : null;

  /* ── Page 1's figures ────────────────────────────────────────────────
   *
   * ⚠️ RESOLVED ABOVE THE siteEvents.record CALL, NOT BETWEEN IT AND THE
   * RENDER. gate_site_analytics asserts that begin_checkout sits with
   * checkout-info rather than with the checkout-identify email gate, and it
   * measures that by proximity in the source. Putting forty lines between
   * the record and the render pushed them apart and turned that gate red —
   * a brittle check, but its point is sound and this placement costs
   * nothing. Keep new work for this page above the record call.
   *
   * ⚠️ COMPUTED HERE RATHER THAN BY buyerTotal(), because buyerTotal reads
   * the FROZEN tier and the STORED coupon off an order — and on page 1
   * there may be no order yet. So this is the one checkout surface that
   * resolves both live. See the two comments below for why each half has
   * to be live here and frozen everywhere after.
   *
   * Hoisted out of the inline IIFE it used to be: the coupon needs the
   * priced cart the subtotal came from, and an expression that has to
   * produce two values is a function, not an argument. */
  const infoFigures = await (async () => {
    const em = (customerRow && customerRow.email)
            || (draft && draft.guest_email) || '';
    const el = (SAMPLE_OFFER.ENABLED && em)
      ? await SampleRedemption.isEligible(em, null)
      : { eligible: false };
    /* The LIVE tier here, deliberately: no order exists yet, so there
       is no frozen rate to read. Page 1 showing retail and page 2
       showing the discount is the same inconsistency the sample-offer
       comment below warns about. */
    const po = await tierService.priceOptsFor(req, el.eligible);
    const subtotal = calcTotal(cart.items, po);

    /* The LIVE coupon, for the same reason and with the same caveat. Once
       saveInfo writes the order, every later page reads the STORED figure
       instead — what is displayed after that point has to be what the card
       will be charged, and only the order knows that. */
    const st = await couponService.resolveForRequest(
      req, pricing.priceCart(cart.items, po), new Date());
    const off = st.applied ? Number(st.amount) || 0 : 0;

    return {
      subtotal,
      couponCode:   off > 0 ? st.code : null,
      couponOff:    off,
      /* Accepted but worth nothing here — the Trade-member and all-on-sale
         cases. The page says why rather than calling a real code invalid. */
      couponNote:   (st.code && !st.applied) ? st.message : null,
      payableTotal: Math.round((subtotal - off) * 100) / 100,
    };
  })();

  /* begin_checkout — recorded on checkout-info, the first step where the
     shopper has a cart and has committed to buying. NOT on checkout-identify,
     which is only an email gate and is reached by people who then leave. The
     step that is counted decides what the funnel means, so it is named here
     rather than left to whoever reads the chart. */
  siteEvents.record(req, 'begin_checkout', {
    qty:   (req.session.cart && req.session.cart.count) || 0,
    value: (req.session.cart && req.session.cart.subtotal) || 0,
  });
  gaEvents.fromCart(req, 'begin_checkout', req.session.cart);


  res.render('pages/checkout-info', {
    pageTitle: 'Checkout | BathroomVanitiesOutlet.com',
    metaDesc:  '',
    noindex:   true,
    /* Shadows res.locals.customer deliberately — the view needs the
       consent columns, and two objects called `customer` with different
       shapes is exactly how a template ends up reading undefined. */
    customer:  customerRow,
    /* The most recent shipping address, or null. The view prefills from
       it AND says so — silent prefill sends a trade buyer's vanity to
       last month's jobsite. Spec §7 Stage 3, item 28. */
    savedAddress,
    cart,
    /* ⚠️ EMAIL ONLY HERE, address deliberately null. This is the page
       where the address is typed, so the address half of the rule is not
       knowable yet - but the email half is, and showing the
       undiscounted total on page 1 and a discounted one on page 2 is
       exactly the inconsistency that made this feel untrustworthy. If
       the address turns out to be already-redeemed, saveInfo rechecks
       with both halves and the figure corrects itself before payment. */
    subtotal:     infoFigures.subtotal,
    couponCode:   infoFigures.couponCode,
    couponOff:    infoFigures.couponOff,
    couponNote:   infoFigures.couponNote,
    payableTotal: infoFigures.payableTotal,
    draft,
    errors:    flash.errors,
    old:       flash.old,
    checkoutError: flash.error,
    /* Empty string, never undefined: the page branches on truthiness to
       decide whether to load the Places library at all, and an undefined
       would throw inside the template instead of quietly degrading to a
       plain text input. */
    mapsKey:   process.env.GOOGLE_MAPS_API_KEY || '',
    /* Null unless the previous submit produced a fix/suspect verdict.
       The page renders nothing at all when it is null. */
    addrWarning: flash.addrWarning,
    /* The radio options render from this rather than being typed into
       the template — one source for the label, the acknowledgement, and
       the liftgate rule. */
    deliveryLocation,
  });
};

/* ── POST /checkout/info ────────────────────────────────────────── */
/**
 * Creates or updates the DRAFT order. No Stripe, no order number, no
 * money — just the facts about the buyer and the destination.
 */
exports.saveInfo = async (req, res) => {
  const cart = getCart(req);
  if (cart.items.length === 0) return res.redirect('/cart');

  const errors = validateInfo(req.body);
  if (Object.keys(errors).length) {
    req.session.checkoutErrors = errors;
    req.session.checkoutOld    = req.body;
    return res.redirect('/checkout');
  }

  const name  = splitName(req.body.ship_name);
  const phone = toE164(req.body.ship_phone);
  const ext   = String(req.body.ship_phone_ext || '').replace(/\D/g, '').slice(0, 8) || null;
  const customerIp = clientIp(req);
  const prov  = addressProvenance(req.body);

  /* ── CONSENT, RECORDED AS EVIDENCE ────────────────────────────────
     Spec 9.2 / 9.2a. Two separate legal instruments, two separate
     columns, never collapsed: email marketing is CAN-SPAM (opt-out)
     and delivery SMS is TCPA (express consent, four-year records,
     $500–$1,500 per message). Conflating them is where retailers get
     sued (spec 9.4).

     PRESENCE, NOT TRUTHINESS. An unchecked box submits nothing, so
     `'1' === body[k]` is the only correct test. Anything that treats
     absence as "keep the previous value" would make opting OUT
     impossible — the buyer could tick but never untick.

     A timestamp, a source and an IP go with each flag because "accepts
     = 1" is not a record anyone can produce four years later. The copy
     version pins WHICH wording they agreed to; bump it whenever the
     text in checkout-info.ejs changes. */
  const CONSENT_COPY_VERSION = '2026-09-27a';
  const wantsMarketing = req.body.marketing_opt_in === '1';
  const wantsSms       = req.body.delivery_sms_opt_in === '1';

  /* ── RESOLVE THE CUSTOMER FROM THE TYPED ADDRESS ──────────────────
     Replaces the session read that requireIdentity used to guarantee.

     TWO SESSION KEYS, AND THE DIFFERENCE IS THE WHOLE SECURITY MODEL:

       req.session.customerId       PROVEN identity. Set only by a code
                                    sign-in or a recognised device.
                                    Grants account access and address
                                    prefill.

       req.session.orderCustomerId  the customer row THIS ORDER hangs
                                    on, derived from a typed address.
                                    Grants NOTHING.

     Writing a typed address into customerId would mean anyone who types
     a stranger's email is signed in as that stranger — their order
     history, their saved addresses. That is not a hypothetical; it is
     the single thing that makes removing the gate safe or unsafe.

     findOrCreateByEmail matches on the address and otherwise inserts, so
     orders attach to one customer row per address and history follows
     the customer_id rather than the email string. */
  const buyerEmail = String(req.body.email || '').trim().toLowerCase();

  /* The shipping address, ONCE, in the shape addressKey() and
     CustomerAddress.record both want. It used to be built inline inside
     the record() call; it is hoisted because the free-sample eligibility
     check needs the same object, and a second hand-built copy of an
     address shape is how two callers end up hashing to different keys. */
  const shipAddr = {
    place_id:          prov.placeId || null,
    formatted_address: prov.formatted || null,
    first_name:        name.first,
    last_name:         name.last || null,
    address1:          String(req.body.ship_address1 || '').trim(),
    address2:          String(req.body.ship_address2 || '').trim() || null,
    city:              String(req.body.ship_city || '').trim(),
    state:             String(req.body.ship_state || '').trim().toUpperCase(),
    zip:               String(req.body.ship_zip || '').trim(),
    phone, phone_ext:  ext,
    address_type:      req.body.ship_address_type || null,
  };

  /* ── FREE SAMPLES: may this buyer still take them? ──────────────────
     One per email AND one per mailing address — see
     src/models/SampleRedemption.js. Decided here because this is the
     first point both halves are known: the email from page 1 and the
     address they just typed.

     ⚠️ NOT RECORDED YET. The redemption is written only once payment
     succeeds, in the webhook. Recording it here would mean the payment
     step — which recomputes eligibility from the stored order so the
     charge matches the cart — would find the redemption already present,
     turn the samples back to full price, and bill a card for an amount
     the buyer never saw. It would also burn someone's one-time offer on
     a checkout they abandoned.

     Fails closed: isEligible returns not-eligible on any error. */
  /* ⚠️ SAMPLE_OFFER.ENABLED IS THE KILL SWITCH and it is checked FIRST,
     before the database is even asked. With it false the promotion
     cannot fire anywhere: no $0 orders, no empty Stripe line items, and
     checkout behaves exactly as it did before the offer existed.
     See the header of src/config/sampleOffer.js for what broke. */
  const sampleElig = SAMPLE_OFFER.ENABLED
    ? await SampleRedemption.isEligible(buyerEmail, shipAddr)
    : { eligible: false, reason: 'offer_disabled' };
  /* ⚠️ THE TIER JOINS THE SAME OPTS OBJECT, NOT A SECOND PATH.
     PRICE_OPTS feeds orders.subtotal, the order_items rows AND the Stripe
     line items. Resolving the tier anywhere else would let the stored
     total and the charge disagree — the exact failure cartPricing's
     header exists to prevent. */
  const PRICE_OPTS = await tierService.priceOptsFor(req, sampleElig.eligible);
  const ORDER_TIER = PRICE_OPTS._tier || tierService.RETAIL;

  let orderCustomerId = req.session.customerId || null;
  if (!orderCustomerId) {
    try {
      /* 'checkout' only ever lands on a customer created HERE — an address
         that already exists keeps whatever acquired it first. Someone who
         saved a bundle in March and buys in June stays attributed to the
         bundle, which is the question the field exists to answer. */
      const found = await Customer.findOrCreateByEmail(buyerEmail, 'checkout');
      orderCustomerId = found ? found.id : null;

      /* The buyer just typed their name into the shipping form. Copying it
         onto the customer row costs nothing and means most people are never
         asked for it again — the name is the one piece of personalisation
         every email template already expects.

         setNameIfMissing, so a checkout under a different name (a gift, a
         contractor ordering for a client) cannot overwrite the account
         holder's own name. Fire-and-forget for the same reason the customer
         resolve is: a name is worth having, never worth failing a sale. */
      if (orderCustomerId) {
        Customer.setNameIfMissing(orderCustomerId, name.first, name.last)
          .catch(e => console.error('[checkout.saveInfo] name copy failed:', e && e.message));
      }
    } catch (err) {
      /* Never fail an order over this. A NULL customer_id costs us the
         saved-address and velocity signals on one order; a 500 costs the
         sale. The webhook fills guest_email either way. */
      console.error('[checkout.saveInfo] customer resolve failed:', err && err.message);
    }
  }
  req.session.orderCustomerId = orderCustomerId;

  /* ⚠️ OUTSIDE the if(!orderCustomerId) block above, deliberately.
     The name copy sits inside it because it is wired to the customer
     RESOLVE. The phone must not be: a signed-in buyer skips that whole
     branch, and a signed-in buyer with no phone on file is the same gap —
     the number is on the order and nowhere else.

     Added 2026-10-19. Until then nothing copied the phone at all, so
     customer 11's detail page read "no phone number" while his order held
     the validated +1 number he had typed in himself. setPhoneIfMissing, so
     a delivery number given for a jobsite cannot overwrite the account
     holder's own. Fire-and-forget, like the name copy: a phone number is
     worth having, never worth failing a sale. */
  if (orderCustomerId && phone) {
    Customer.setPhoneIfMissing(orderCustomerId, phone)
      .catch(e => console.error('[checkout.saveInfo] phone copy failed:', e && e.message));
  }

  if (orderCustomerId) {
    try {
      await bvoPool.query(
        `UPDATE customers
            SET accepts_marketing           = ?,
                marketing_consent_at        = NOW(),
                marketing_consent_source    = 'checkout_info',
                marketing_consent_ip        = ?,
                delivery_sms_consent        = ?,
                delivery_sms_consent_at     = NOW(),
                delivery_sms_consent_source = 'checkout_info',
                delivery_sms_consent_ip     = ?,
                consent_copy_version        = ?
          WHERE id = ?`,
        [wantsMarketing ? 1 : 0, customerIp,
         wantsSms ? 1 : 0, customerIp,
         CONSENT_COPY_VERSION, orderCustomerId]
      );

      /* ⚠️ THE FLAG ABOVE IS OURS. THE BLOCK IS BREVO'S.
         Ticking this box used to change nothing for a customer Brevo had
         blocklisted: we recorded consent, Brevo kept refusing every send,
         and they received no confirmation for the order they had just
         placed. Owner, 2026-10-24.

         Only lifts an UNSUBSCRIBE block — a hard bounce or a spam report
         is deliberately left in place. See consentUnblock.js.

         FIRE AND FORGET. A Brevo outage must never fail a checkout over a
         courtesy unblock, so this is not awaited and cannot reject. */
      if (wantsMarketing) {
        consentUnblock.restoreOnConsent(buyerEmail)
          .catch(e => console.error('[checkout.saveInfo] consent unblock failed:',
                                    e && e.message));
      }
      /* Both *_at are stamped even on a NO. The date they declined is
         as much a record as the date they agreed, and it is what tells
         the checkout page not to re-tick a box they cleared. */
    } catch (err) {
      /* Never fail an order over a checkbox. The buyer is mid-checkout
         and the consent can be re-collected; a 500 here cannot. */
      console.error('[checkout.saveInfo] consent write failed:', err && err.message);
    }

    /* ── REMEMBER THIS DELIVERY ADDRESS (items 27/28, velocity for 6/9)
       Fire-and-forget by design: CustomerAddress.record catches its own
       errors and returns {ok:false}. A saved address is a convenience
       and a fraud signal; neither is worth failing an order.

       Written HERE rather than at order creation because this is the
       point the buyer confirmed the address — a draft that never
       reaches payment is still a real address they typed, and the
       velocity signal wants it. */
    CustomerAddress.record(orderCustomerId, 'shipping', shipAddr).catch(() => {});
  }

  const fields = {
    /* FROM THE BODY AGAIN, as of 2026-09-28. It was read from the
       session between 09-27 and 09-28, while /checkout/identify proved
       it by code before this page was reachable. That gate is gone.

       This is safe precisely BECAUSE the address is no longer treated as
       proof of anything: it is where the confirmation goes, and it is
       verified afterwards by a link or a code. What would NOT be safe is
       letting a typed address unlock a customer's saved data — see the
       two-session-key note above.

       The column keeps the name guest_email: renaming it means touching
       the webhook, the order emails, the admin order list and four other
       queries, for no behavioural gain. */
    guest_email:       buyerEmail,
    /* customer_id IS NOT IN THIS OBJECT, DELIBERATELY. The INSERT below
       already names it in its own column list and then appends
       ${cols.join(', ')} — putting it here too produces
       "Duplicate column name 'customer_id'" on every new draft order.
       Caught by reading the INSERT, before it ran. */
    ship_first_name:   name.first,
    ship_last_name:    name.last || null,
    ship_phone:        phone,
    ship_phone_ext:    ext,
    ship_address1:     String(req.body.ship_address1).trim(),
    ship_address2:     String(req.body.ship_address2 || '').trim() || null,
    ship_city:         String(req.body.ship_city).trim(),
    ship_state:        String(req.body.ship_state).trim().toUpperCase(),
    ship_zip:          String(req.body.ship_zip).trim(),
    ship_address_type: req.body.ship_address_type,
    /* The buyer typed this address themselves — it is not a copy of the
       billing address, which is what the flag distinguishes. */
    ship_address_confirmed: 1,

    /* Provenance (item 17). Written on every save, including the re-edit
       path: a buyer who comes back and retypes the address by hand must
       flip from 'autocomplete' to 'typed', so these cannot be left out of
       the UPDATE or a stale verdict would outlive the address it
       described. */
    ship_place_id:          prov.placeId,
    ship_formatted_address: prov.formatted,
    ship_address_source:    prov.source,
  };

  /* ── Address Validation (item 16) ──────────────────────────────────
     ONE CALL PER DISTINCT ADDRESS, and never on a resubmit of an address
     the buyer has already been warned about. The free allowance is 1,000
     a month — the tightest cap in the Google stack — and re-validating on
     every submit would burn it on the same address twice.

     acked holds the address keys already settled: the one they typed AND
     the corrected one we offered. Accepting our suggestion must not cost
     a second call to be told the corrected address is fine.

     Never throws, never blocks. A null result means NOT ASKED — no key,
     quota tripped, Google down — and the order proceeds untouched. */
  const key   = addressKey(fields);
  const acked = Array.isArray(req.session.addrValAcked) ? req.session.addrValAcked : [];
  let val = null;

  if (!acked.includes(key)) {
    val = await addrVal.validateUsAddress({
      address1: fields.ship_address1,
      address2: fields.ship_address2,
      city:     fields.ship_city,
      state:    fields.ship_state,
      zip:      fields.ship_zip,
      /* Live token only. The page clears it once a suggestion is picked,
         because Place Details has already terminated that session. */
      sessionToken: req.body.ship_autocomplete_session,
    });
  }

  if (val) {
    fields.ship_validated_at           = new Date();
    fields.ship_validation_verdict     = val.verdict;
    fields.ship_validation_granularity = val.granularity;
    fields.ship_validation_flags       = val.flags;
    fields.ship_usps_dpv               = val.uspsDpv;
    fields.ship_usps_flags             = val.uspsFlags;
    fields.ship_usps_carrier_route     = val.uspsRoute;

    /* Google's rooftop point beats the Census street interpolation, and
       the service only offers it at PREMISE or finer. Written here so the
       admin delivery panel is centred on the building rather than the
       street, and so the fire-and-forget Census call at authorisation —
       guarded on ship_lat IS NULL — never overwrites it. */
    if (val.lat != null && val.lng != null) {
      fields.ship_lat             = val.lat;
      fields.ship_lng             = val.lng;
      fields.ship_geocode_source  = 'google';
      fields.ship_geocoded_at     = new Date();
    }
  }

  const conn = await bvoPool.getConnection();
  try {
    await conn.beginTransaction();

    let orderId = req.session.checkoutDraft?.orderId || null;

    /* Only ever reuse a row that is still a draft. Once payment has been
       attempted the row belongs to the webhook, and editing it from a
       stale browser tab would rewrite an authorised order. */
    if (orderId) {
      const [[still]] = await conn.query(
        `SELECT id FROM orders WHERE id = ? AND ${EDITABLE}`, [orderId]);
      if (!still) orderId = null;
    }

    const cols = Object.keys(fields);

    /* PRICE_OPTS, not a bare call: orders.subtotal must reflect the
       free samples or the stored order disagrees with the charge.
     *
     * ⚠️ HOISTED OUT OF THE INSERT BRANCH, 2026-10-19. It used to be
     * computed only when inserting, so the UPDATE branch below refreshed
     * the address fields and re-wrote order_items while leaving
     * orders.subtotal frozen at whatever the FIRST pass stored.
     *
     * That is every repeat trip through page 1: editing an address,
     * pressing Back, or retrying after any validation error. The cart
     * moved, the line items moved, the order's money columns did not.
     *
     * createSession then compared the live cart against that stale figure
     * and returned 409 "Your order total changed" on every attempt, with
     * both Stripe iframes left empty. Order 17 was stored at 0.00 against
     * a 9.99 cart; orders 14-16 the same against 657.
     *
     * The guard was right and must stay. Keeping this value truthful is
     * what makes it pass. If a money column is ever added to the INSERT,
     * add it to the UPDATE in the same commit - the two branches write
     * the same row and must agree. */
    const subtotal = calcTotal(cart.items, PRICE_OPTS);

    /* ── The coupon, resolved HERE and nowhere else on this request ──────
     *
     * Resolved against the SAME priced cart the subtotal came from, so the
     * discount can never be computed off a different basis than the figure
     * it is subtracted from.
     *
     * ⚠️ orders.total = subtotal - coupon_discount, and `subtotal` STAYS
     * PRE-COUPON. Every existing reader of orders.subtotal — the drift
     * guard in createSession, the KPI reports, the refund maths — means
     * "what the goods came to", and quietly redefining it to mean "after a
     * coupon" would change all of them at once with nothing to catch it.
     * The coupon lives in its own column and comes off the total.
     *
     * A code that resolves to nothing writes NULL/0.00, not the code with a
     * zero: a stored code is a claim that money came off. */
    const couponState = await couponService.resolveForRequest(
      req, pricing.priceCart(cart.items, PRICE_OPTS), new Date());
    const couponOff  = couponState.applied ? Number(couponState.amount) || 0 : 0;
    const couponCode = couponOff > 0 ? couponState.code : null;
    const payable    = Math.round((subtotal - couponOff) * 100) / 100;

    if (orderId) {
      await conn.query(
        `UPDATE orders
            SET ${cols.map(c => `${c} = ?`).join(', ')},
                subtotal = ?, tax = ?, total = ?,
                coupon_code = ?, coupon_discount = ?
          WHERE id = ?`,
        [...cols.map(c => fields[c]),
         subtotal.toFixed(2), 0, payable.toFixed(2),
         couponCode, couponOff.toFixed(2),
         orderId]
      );
      await conn.query('DELETE FROM order_items WHERE order_id = ?', [orderId]);
    } else {
      const [result] = await conn.query(
        `INSERT INTO orders
           (order_number, customer_id, status, payment_status,
            subtotal, tax, total, customer_ip,
            coupon_code, coupon_discount,
            tier_pct, tier_at_order,
            order_source, order_referrer,
            order_utm_campaign, order_utm_medium, order_utm_source,
            ${cols.join(', ')})
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,${cols.map(() => '?').join(',')})`,
        [
          /* A throwaway placeholder, NOT a real order number. order_number
             is NOT NULL UNIQUE, so it cannot be left empty - and the real
             BVO-YYYY-MM-DD-NNNNN is not assigned until the Stripe session
             is created, so a buyer who never reaches payment does not
             consume one. Nine were burned in one evening by a buyer
             retrying against the old page-load behaviour. */
          'DRAFT-' + crypto.randomUUID(),
          /* orderCustomerId — resolved from the typed address above, and
             equal to customerId when the buyer is actually signed in.
             May legitimately be null if the customer lookup failed; the
             order still goes through, it just loses the saved-address
             and velocity signals. */
          orderCustomerId,
          /* status is an ENUM and has no 'draft' member. The draft marker
             lives on payment_status, which is a plain varchar - and this
             way drafts inherit the status='pending' exclusion the admin
             already applies, rather than needing a second one. */
          'pending',
          'draft',
          subtotal.toFixed(2), 0, payable.toFixed(2),
          customerIp,
          /* ⚠️ MUST MATCH THE UPDATE BRANCH ABOVE. Both branches write the
             same row; a money column present in one and absent from the
             other is the 2026-10-19 frozen-subtotal bug with a different
             column name. */
          couponCode, couponOff.toFixed(2),
          /* ⚠️ FROZEN HERE, READ BACK AT PAYMENT. The tier is a live
             calculation — a second order capturing, or a trade account
             crossing $20,000 mid-session, changes it between placing and
             paying. Re-resolving at payment would make expected !=
             order.subtotal and REFUSE a legitimate charge. */
          Number(ORDER_TIER.pct) || 0,
          ORDER_TIER.tier || null,
          req.body.order_source   || null,
          req.body.order_referrer || null,
          req.body.utm_campaign   || null,
          req.body.utm_medium     || null,
          req.body.utm_source     || null,
          ...cols.map(c => fields[c]),
        ]
      );
      orderId = result.insertId;
    }

    /* ⚠️ A FOURTH COPY OF THE PRICING FORMULA LIVED HERE and was found by
       gate_cart_pricing, which asserts no file computes it privately.
       These rows are what the admin order screen and any reconciliation
       against Stripe read, so a freebie missing here would show
       order_items totalling 19.98 against a charge of 0.00.

       No sampleEligible yet: the free-sample offer is a separate change.
       Omitting it means freeQty is always 0 here, so this loop writes
       exactly the rows it wrote before — one per cart line. The two-row
       branch below is dormant until eligibility is wired, which is how
       this commit stays a no-op. */
    const pricedLines = pricing.priceCart(cart.items, PRICE_OPTS).lines;
    for (const l of pricedLines) {
      const item = l.item;
      /* A part-free line is written as TWO rows, not one row with
         confusing arithmetic. "4 @ $9.99 = $19.98" plus "2 @ $0.00 =
         $0.00" is an invoice a human can check; one row reading
         "4 @ $9.99 = $19.98" when 19.98 was charged for 2 of them is
         not. It also matches what Stripe receives, which is the paid
         quantity only. */
      if (l.freeQty > 0) {
        await conn.query(
          `INSERT INTO order_items
             (order_id, product_id, sku, name, qty, unit_price, line_total)
           VALUES (?,?,?,?,?,?,?)`,
          [orderId, item.product_id || null, item.slug || '',
           String(item.name || 'Product') + ' (free sample)', l.freeQty,
           '0.00', '0.00']
        );
      }
      if (l.paidQty > 0) {
        await conn.query(
          `INSERT INTO order_items
             (order_id, product_id, sku, name, qty, unit_price, line_total)
           VALUES (?,?,?,?,?,?,?)`,
          [orderId, item.product_id || null, item.slug || '',
           item.name || 'Product', l.paidQty,
           l.unitPrice.toFixed(2), l.lineTotal.toFixed(2)]
        );
      }
    }

    await conn.commit();
    req.session.checkoutDraft = { orderId };

    /* WARN, NEVER BLOCK — and warn exactly once.
       The order is already written and the verdict already stored, so
       this is purely a chance for the buyer to correct a typo before a
       freight truck is booked. Whatever they do next, the second submit
       proceeds: both the typed key and the corrected one are marked
       settled, so neither re-validates and neither warns again.

       A prompt that reappears after the buyer has said "keep mine" is a
       loop, and at 1,000 free calls a month it would be an expensive one. */
    if (val && (val.verdict === 'fix' || val.verdict === 'suspect')) {
      const settled = [key];
      if (val.corrected) settled.push(addressKey({
        ship_address1: val.corrected.address1,
        ship_address2: fields.ship_address2,
        ship_city:     val.corrected.city,
        ship_state:    val.corrected.state,
        ship_zip:      val.corrected.zip,
      }));
      req.session.addrValAcked = acked.concat(settled).slice(-8);

      req.session.addrWarning = {
        verdict:   val.verdict,
        flags:     val.flags,
        uspsFlags: val.uspsFlags,
        dpv:       val.uspsDpv,
        corrected: val.corrected,
        typed: {
          address1: fields.ship_address1,
          address2: fields.ship_address2 || '',
          city:     fields.ship_city,
          state:    fields.ship_state,
          zip:      fields.ship_zip,
        },
      };
      return res.redirect('/checkout');
    }

    return res.redirect('/checkout/delivery');
  } catch (err) {
    await conn.rollback();
    console.error('[checkout.saveInfo]', err.message);
    req.session.checkoutError =
      'We could not save your details. Nothing has been charged. Please try again.';
    req.session.checkoutOld = req.body;
    return res.redirect('/checkout');
  } finally {
    conn.release();
  }
};

/* The checkout owns the order row while payment_status is 'draft' or
   'pending', and loses it the moment the webhook writes 'auth_only'.

   Both states, not just 'draft': createSession flips draft -> pending, so
   a guard that demands 'draft' disqualifies the payment page the instant
   it creates its own Stripe session. Every reload, back-navigation and
   retry then threw the buyer back to step 1 with their details gone.

   ⚠️ AND 'failed', for exactly the same reason one step later. A declined
   card writes payment_status='failed', and the buyer is still standing on
   the payment page about to try another card — which is the single most
   common thing to happen after a decline. Without 'failed' here that
   buyer is bounced to step 1 with their details gone, at the precise
   moment they were most likely to abandon. A decline is not the end of a
   checkout; it is the middle of one. */
const EDITABLE = "payment_status IN ('draft','pending','failed')";

/** Loads the in-progress order or sends the buyer back to step 1.
 *  Every page after the first depends on this. */
async function requireDraft(req, res) {
  const id = req.session.checkoutDraft?.orderId;
  if (!id) { res.redirect('/checkout'); return null; }

  const [[order]] = await bvoPool.query(
    `SELECT * FROM orders WHERE id = ? AND ${EDITABLE}`, [id]);
  if (!order) {
    delete req.session.checkoutDraft;
    res.redirect('/checkout');
    return null;
  }
  return order;
}

/* ── GET /checkout/delivery — page 2 ────────────────────────────── */
exports.deliveryPage = async (req, res) => {
  /* FIRST. This handler has TWO early returns below - an empty cart and a
     missing draft - and the delete used to sit after res.render(), so
     either one left the errors in the session for up to seven days. */
  const flash = takeCheckoutFlash(req);

  const cart = getCart(req);
  if (cart.items.length === 0) return res.redirect('/cart');

  const order = await requireDraft(req, res);
  if (!order) return;

  /* buyerTotal, not calcTotal: the delivery page used to show the
     undiscounted figure while the stored order carried the discount. */
  const dTot = await buyerTotal(cart.items, order);

  res.render('pages/checkout-delivery', {
    pageTitle: 'Delivery | BathroomVanitiesOutlet.com',
    metaDesc:  '', noindex: true,
    cart, subtotal: dTot.subtotal, order,
    /* The same three figures on every checkout summary, all from the one
       helper, so no page can show a discount the next page disagrees
       with. */
    couponCode: dTot.couponCode, couponOff: dTot.couponOff,
    payableTotal: dTot.payable,
    errors: flash.errors,
    /* The acknowledgement sentence and the address label both depend on
       what they chose on page 1. A buyer with a forklift must not be
       asked to agree they will "arrange help" — a form that ignores
       what it was just told stops being believed. */
    deliveryLocation,
  });
};

/* ── POST /checkout/delivery ────────────────────────────────────── */
exports.saveDelivery = async (req, res) => {
  const order = await requireDraft(req, res);
  if (!order) return;

  /* The acknowledgement is required. Curbside is the single biggest
     expectation gap in this business - a buyer who pictures two people
     carrying a vanity to the bathroom, and watches a crate come off a
     lift gate onto the driveway, refuses the delivery. A ticked box with
     a timestamp is the record that they were told. */
  if (!req.body.delivery_ack) {
    req.session.checkoutErrors = {
      delivery_ack: 'Please confirm you understand how curbside delivery works.',
    };
    return res.redirect('/checkout/delivery');
  }

  /* NOT fire-and-forget. This write is what lets the buyer reach payment:
     the payment page refuses to render without delivery_terms_ack_at, so
     a swallowed failure sends them back here with an empty checkbox and
     no explanation, forever. That is exactly what happened before the
     columns existed - the error went to the log and the buyer saw a page
     that simply would not advance. */
  try {
    const [upd] = await bvoPool.query(
      `UPDATE orders
          SET ship_instructions      = ?,
              delivery_terms_ack_at  = NOW(),
              delivery_terms_ip      = ?,
              delivery_terms_version = ?
        WHERE id = ? AND ${EDITABLE}`,
      [
        String(req.body.ship_instructions || '').trim().slice(0, 500) || null,
        clientIp(req),
        DELIVERY_TERMS_VERSION,
        order.id,
      ]
    );
    if (upd.affectedRows === 0) throw new Error('in-progress order row not updated');
  } catch (e) {
    console.error('[checkout.saveDelivery]', e.message);
    req.session.checkoutErrors = {
      delivery_ack: 'We could not save your delivery preferences. '
                  + 'Nothing has been charged. Please try again, or contact us if it keeps happening.',
    };
    return res.redirect('/checkout/delivery');
  }

  return res.redirect('/checkout/payment');
};

/* ── GET /checkout/payment — page 3 ─────────────────────────────── */
exports.paymentPage = async (req, res) => {
  const cart = getCart(req);
  if (cart.items.length === 0) return res.redirect('/cart');

  const order = await requireDraft(req, res);
  if (!order) return;

  /* Page 2 must have been completed. Without the acknowledgement the
     buyer has not seen the curbside terms, and this page is the last
     point before money moves. */
  if (!order.delivery_terms_ack_at) return res.redirect('/checkout/delivery');

  /* ⚠️ A $0 ORDER TAKES NO CARD. Two free samples is a $0.00 total and
     Stripe cannot process one - it was handed zero line items and
     refused the session, which left the Payment Element and the Billing
     Address Element as empty grey boxes under "We could not reach our
     payment provider". Nobody could buy samples.
     So the payment section is not rendered at all for a free order: the
     page shows the summary and a Place Order button that completes it
     directly. Asking for a card to charge nothing is the thing that felt
     unprofessional. */
  const payTot = await buyerTotal(cart.items, order);
  const paySubtotal = payTot.subtotal;
  /* ⚠️ STILL THE SUBTOTAL, NOT THE COUPONED TOTAL. isFreeOrder routes to
     completeFreeOrder, which writes subtotal = 0 — truthful for free
     samples, a lie for goods a coupon paid for. See the note in
     createSession; a 100%-off coupon is refused there, in the open. */
  const isFreeOrder = pricing.toCents(paySubtotal) === 0;

  res.render('pages/checkout-payment', {
    pageTitle: 'Payment | BathroomVanitiesOutlet.com',
    metaDesc:  '', noindex: true,
    cart, subtotal: paySubtotal, order, isFreeOrder,
    couponCode: payTot.couponCode, couponOff: payTot.couponOff,
    payableTotal: payTot.payable,
    /* NO checkoutError here. It belongs to page 1 - "We could not save
       your details" - and a stale one rendered above the card form telling
       a buyer a payment failed when none had been attempted. Page 1 sets
       it, page 1 shows it, page 1 clears it. */
    /* Publishable key is public by design — it identifies the account and
       can only create, never read or charge. The secret key must never
       reach a template. */
    stripePublishableKey: require('../utils/stripeKeys').publishableKey(),
  });
};

/* ── POST /checkout/free-order ──────────────────────────────────── */
/**
 * Complete a $0.00 order without touching Stripe.
 *
 * ⚠️ WHY THIS EXISTS. Two free samples is a $0.00 total and Stripe cannot
 * process one: buildLineItems correctly drops fully-free lines, so the
 * session request carried zero line items and was refused. With no
 * session the Payment Element and the Billing Address Element - both
 * Stripe iframes - rendered as empty grey boxes under "We could not
 * reach our payment provider", and nobody could get samples.
 *
 * Asking for a card in order to charge nothing is the wrong answer. A
 * free order takes no card: the payment page hides the card and billing
 * sections and Place Order posts here.
 *
 * ⚠️⚠️ THE TOTAL IS RECOMPUTED HERE FROM THE DATABASE AND THE ORDER IS
 * REFUSED UNLESS IT IS GENUINELY ZERO. This endpoint completes an order
 * without payment, so it is the single most abusable route on the site:
 * anyone can POST to it with a cart full of vanities. It therefore trusts
 * NOTHING from the request - not a flag, not a total, not the cart as
 * displayed. It reloads the draft, reprices it server-side with the same
 * helper every other page uses, and bails on anything that is not 0.
 *
 * Idempotent. A double-click, or a retry on a slow connection, must not
 * produce two orders or two emails: the UPDATE is guarded on the row
 * still being a draft, and a second call finds nothing to update and
 * simply returns the same redirect.
 */
exports.completeFreeOrder = async (req, res) => {
  const cart = getCart(req);
  if (cart.items.length === 0) return res.status(409).json({ ok: false, error: 'Your cart is empty.' });

  const order = await requireDraft(req, res);
  if (!order) return;

  if (!order.delivery_terms_ack_at) {
    return res.status(409).json({ ok: false, error: 'Please confirm the delivery terms first.' });
  }

  /* THE GUARD. Recomputed, not read from the row and not from the page. */
  const { subtotal, opts } = await buyerTotal(cart.items, order);
  if (pricing.toCents(subtotal) !== 0) {
    console.error('[checkout.completeFreeOrder] refused: total is',
      subtotal, 'for order', order.id);
    return res.status(409).json({
      ok: false,
      error: 'This order has a balance due. Please refresh and pay by card.',
    });
  }

  const orderId = order.id;
  const orderNumber = (order.order_number && !order.order_number.startsWith('DRAFT-'))
    ? order.order_number
    : makeOrderNumber(orderId);

  try {
    /* Guarded on payment_status = 'draft' so a second submit updates
       zero rows. affectedRows tells us which call we are. */
    const [upd] = await bvoPool.query(
      `UPDATE orders
          SET order_number = ?, status = 'confirmed',
              payment_status = 'no_payment_due',
              subtotal = 0, total = 0, tax = 0,
              payment_captured_at = NOW()
        WHERE id = ? AND payment_status = 'draft'`,
      [orderNumber, orderId]
    );

    if (upd.affectedRows === 0) {
      /* Already completed - a retry or a double click. Not an error. */
      req.session.cart = { items: [], count: 0, subtotal: 0 };
      delete req.session.checkoutDraft;
      return res.json({ ok: true, redirect: '/checkout/success?order=' + encodeURIComponent(orderNumber) });
    }

    /* Rewrite the lines with the freebie applied, so order_items match
       the $0 total rather than the pre-discount figures page 1 wrote. */
    await bvoPool.query('DELETE FROM order_items WHERE order_id = ?', [orderId]);
    for (const l of pricing.priceCart(cart.items, opts).lines) {
      const it = l.item;
      if (l.freeQty > 0) {
        await bvoPool.query(
          `INSERT INTO order_items (order_id, product_id, sku, name, qty, unit_price, line_total)
           VALUES (?,?,?,?,?,?,?)`,
          [orderId, it.product_id || null, it.slug || '',
           String(it.name || 'Product') + ' (free sample)', l.freeQty, '0.00', '0.00']);
      }
      if (l.paidQty > 0) {
        await bvoPool.query(
          `INSERT INTO order_items (order_id, product_id, sku, name, qty, unit_price, line_total)
           VALUES (?,?,?,?,?,?,?)`,
          [orderId, it.product_id || null, it.slug || '', it.name || 'Product',
           l.paidQty, l.unitPrice.toFixed(2), l.lineTotal.toFixed(2)]);
      }
    }

    bvoPool.query(
      `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
       VALUES (?, 'order_placed', 'pending', 'confirmed', 'system', 'Free order - no payment due')`,
      [orderId]
    ).catch(() => {});

    /* Burn the offer. Same place and same reasoning as the webhook: only
       once the order is real. Fire-and-forget - the unique indexes mean a
       missed write costs at most one extra freebie, while throwing here
       would leave a placed order looking failed. */
    SampleRedemption.record({
      email:      order.guest_email,
      address:    shipAddrFromOrder(order),
      customerId: order.customer_id,
      orderId,
      freeQty:    pricing.priceCart(cart.items, opts).freeUnits,
    }).catch(err => console.error('[checkout.completeFreeOrder] redemption failed for order',
      orderId, '—', err && err.message));

    /* Same confirmation the paid path sends. Not awaited: the order
       exists, and a mail failure must not look like an order failure. */
    const [[row]] = await bvoPool.query(
      `SELECT order_number, guest_email, ship_first_name, ship_last_name, total
         FROM orders WHERE id = ?`, [orderId]);
    const [items] = await bvoPool.query(
      'SELECT name, qty, line_total FROM order_items WHERE order_id = ?', [orderId]);
    const confirmToken = await emailVerify.issueOrderToken(orderId);
    sendConfirmation(row, items, confirmToken);

    /* ⚠️ THE FREE PATH NEVER SET lastOrder, AND THE SUCCESS PAGE READS IT.
       The paid path writes req.session.lastOrder (line ~2229) from the
       Stripe session; this one only redirected. So success() fell back to
       `{}` and rendered with no order number, no name and total 0 — or,
       worse, with the STALE values from a previous paid order still in the
       session, which is how a sample order could show someone else's
       figures back to them.

       `free: true` is carried explicitly rather than inferred from
       total === 0, because an empty lastOrder ALSO gives 0 and the two
       must not be confused: one means "nothing to pay", the other means
       "we lost the order details". The success page shows materially
       different copy for each. */
    req.session.lastOrder = {
      orderNumber,
      email:     row ? row.guest_email : (order.guest_email || ''),
      firstName: row ? (row.ship_first_name || '') : '',
      total:     0,
      free:      true,
    };

    req.session.cart = { items: [], count: 0, subtotal: 0 };
    delete req.session.checkoutDraft;
    return res.json({ ok: true, redirect: '/checkout/success?order=' + encodeURIComponent(orderNumber) });
  } catch (err) {
    console.error('[checkout.completeFreeOrder] failed for order', orderId, '—', err && err.message);
    return res.status(500).json({
      ok: false,
      error: 'We could not place your order. Nothing has been charged. Please try again.',
    });
  }
};

/* ── POST /checkout/session ─────────────────────────────────────── */
/**
 * Turn the draft into a payable order and ask Stripe for a session.
 *
 * The order row already exists - page 1 created it with the buyer's
 * email, name, phone and ship-to. This step only:
 *   - assigns the order number (so a buyer who never got here did not
 *     consume one)
 *   - flips draft -> pending, which is what hands the row to the webhook
 *   - creates the Stripe session
 *
 * Returns JSON; the page mounts the Payment Element against
 * `clientSecret` rather than navigating.
 */
exports.createSession = async (req, res) => {
  const cart = getCart(req);
  if (cart.items.length === 0) {
    return res.status(400).json({ ok: false, error: 'Your cart is empty.' });
  }

  const orderId = req.session.checkoutDraft?.orderId;
  if (!orderId) {
    return res.status(409).json({
      ok: false, error: 'Your checkout session expired. Please start again.',
    });
  }

  /* Guarded on draft, and on the acknowledgement from page 2. A request
     that skips straight here - stale tab, hand-rolled POST - must not
     produce a payable order that never saw the curbside terms. */
  const [[order]] = await bvoPool.query(
    /* ⚠️ EVERY COLUMN THIS FUNCTION READS MUST BE LISTED HERE.
     *
     * 2026-10-19: it wasn't, and it broke checkout outright for every
     * order — vanities and samples alike. The list was id, order_number,
     * delivery_terms_ack_at, guest_email, ship_phone. Missing were
     * `subtotal` and the five ship_* columns.
     *
     * A column that is not SELECTed is not null on the row object, it is
     * UNDEFINED, and nothing here throws on undefined:
     *
     *   toCents(undefined) -> Number(undefined) = NaN -> !isFinite -> 0
     *
     * So the drift guard below compared the real cart total against 0,
     * never matched, and returned 409 on every attempt. The buyer saw
     * both Stripe iframes stay empty under "Your order total changed",
     * and because each reload recomputed the same two numbers it could
     * never clear. Observed live on orders 14-17.
     *
     * The ship_* columns fed shipAddrFromOrder() for the free-sample
     * eligibility check, which was therefore keying on an empty address
     * and always answering "eligible" (sampleReason: null in the log).
     * That masked the real fault and sent the first diagnosis chasing the
     * sample offer, which was never involved.
     *
     * The log line that found it prints `stored: order.subtotal`. The key
     * was ABSENT from the output, not null — JSON.stringify drops
     * undefined. A NULL column would have printed "stored":null. That
     * difference is the whole diagnosis; keep the field in the log. */
    `SELECT id, order_number, delivery_terms_ack_at,
            guest_email, ship_phone,
            subtotal,
            /* ⚠️ tier_pct MUST BE SELECTED, and the comment above this
               query is the reason. An unselected column is UNDEFINED on
               the row object, not null — so Number(order.tier_pct) || 0
               would silently be 0, the re-check would price at full rate,
               expected would not match the discounted subtotal, and EVERY
               discounted order would be refused at payment. The exact
               failure shape that cost orders 14-17. */
            tier_pct,
            /* ⚠️ BOTH COUPON COLUMNS, and the comment above this query is
               the reason. coupon_discount unselected is UNDEFINED, which
               toCents() turns into 0 without throwing — so the re-check
               below would compare the live coupon against 0, refuse every
               couponed order at payment, and leave the buyer staring at
               "Your order total changed" with no way to clear it. Exactly
               the shape of the orders 14-17 failure. */
            coupon_code, coupon_discount,
            customer_id,
            ship_place_id, ship_address1, ship_address2,
            ship_city, ship_state, ship_zip
       FROM orders WHERE id = ? AND ${EDITABLE}`, [orderId]);

  if (!order) {
    delete req.session.checkoutDraft;
    return res.status(409).json({
      ok: false, error: 'Your checkout session expired. Please start again.',
    });
  }
  if (!order.delivery_terms_ack_at) {
    return res.status(409).json({
      ok: false, error: 'Please confirm the delivery terms first.',
    });
  }

  /* Reuse the number if this is a retry - a buyer who fails 3DS and tries
     again should not walk the sequence forward each time. The DRAFT-
     placeholder is not a number, so it is replaced rather than reused. */
  const orderNumber = (order.order_number && !order.order_number.startsWith('DRAFT-'))
    ? order.order_number
    : makeOrderNumber(orderId);

  try {
    await bvoPool.query(
      `UPDATE orders SET order_number = ?, status = 'pending',
                         payment_status = 'pending'
        WHERE id = ? AND ${EDITABLE}`,
      [orderNumber, orderId]
    );
  } catch (dbErr) {
    console.error('[checkout.createSession] DB error BEFORE payment:', dbErr.message);
    /* Nothing was charged - Stripe has not been called yet. This is the
       whole point of writing the order first: the buyer can try again. */
    return res.status(500).json({
      ok: false,
      error: 'We could not start your order. Nothing has been charged. Please try again.',
    });
  }

  /* Eligibility RECOMPUTED from the stored order, not carried in the
     session or trusted from the client. The redemption is not written
     until payment succeeds, so this returns the same answer saveInfo got
     and the amount Stripe is asked for equals orders.subtotal.

     If it somehow differs — someone at the same address redeemed in the
     seconds between — this fails CLOSED and the buyer is charged full
     price for samples they were shown as free. That is the wrong way
     round for them, so the amount is compared below rather than assumed. */
  const payElig = SAMPLE_OFFER.ENABLED
    ? await SampleRedemption.isEligible(order.guest_email, shipAddrFromOrder(order))
    : { eligible: false, reason: 'offer_disabled' };
  /* ⚠️ THE FROZEN RATE FROM THE ORDER ROW — NEVER A FRESH RESOLVE.
     This is the re-check that refuses to charge a figure the buyer has
     not seen, so it must reconstruct the price EXACTLY as it was when the
     order was written. Calling tierService here instead would re-run a
     live calculation:
       · a second order captures in between -> Platinum Member drops to
         retail -> expected != subtotal -> the charge is REFUSED
       · a trade account crosses $20,000 mid-session -> 15% becomes 20%
         -> same refusal
     Both are legitimate orders. orders.tier_pct is what priced them. */
  const PAY_OPTS = {
    sampleEligible: payElig.eligible,
    /* Number(), because the column comes back as a string from MariaDB and
       cartPricing REFUSES strings by design. A DECIMAL read as '15.00'
       would silently price at full rate without this. */
    tierPct: Number(order.tier_pct) || 0,
  };

  const pricedNow = pricing.priceCart(cart.items, PAY_OPTS);
  const expected  = pricedNow.subtotal;
  if (pricing.toCents(expected) !== pricing.toCents(order.subtotal)) {
    /* Refuse rather than charge a figure the buyer has not seen. Nothing
       has been sent to Stripe at this point. */
    console.error('[checkout.createSession] subtotal drift:',
      { orderId, stored: order.subtotal, expected, sampleReason: payElig.reason });
    return res.status(409).json({
      ok: false,
      error: 'Your order total changed. Please review your cart and try again.',
    });
  }

  /* ── The coupon, re-checked the same way the subtotal just was ────────
   *
   * ⚠️ RE-RESOLVED FROM THE ORDER'S OWN CODE, NOT FROM THE SESSION. The
   * session is the buyer's side of the conversation and may have moved on
   * — a code cleared in another tab, a different code typed since. What
   * priced this order is orders.coupon_code, and that is what has to still
   * be worth orders.coupon_discount before the card is touched.
   *
   * ⚠️ FAILS CLOSED. Any disagreement refuses the charge rather than
   * guessing which figure is right. Both directions are wrong to charge:
   *   · live value LOWER  → the buyer would be charged more than the page
   *     showed them, which is the one outcome no checkout may ever produce
   *   · live value HIGHER → the buyer overpays relative to the code they
   *     hold, and finds out from their statement
   * Nothing has been sent to Stripe at this point, so refusing costs a
   * retry and nothing else. */
  const storedOff = Number(order.coupon_discount) || 0;
  if (order.coupon_code || storedOff > 0) {
    const live = await couponService.resolveCode(
      order.coupon_code, order.customer_id, pricedNow, new Date());
    const liveOff = live.applied ? Number(live.amount) || 0 : 0;

    if (pricing.toCents(liveOff) !== pricing.toCents(storedOff)) {
      console.error('[checkout.createSession] coupon drift:',
        { orderId, code: order.coupon_code, stored: storedOff,
          live: liveOff, reason: live.reason });
      return res.status(409).json({
        ok: false,
        error: 'Your discount code is no longer valid for this order. '
             + 'Please review your cart and try again.',
      });
    }
  }

  /* The figure the card is actually charged, before tax. */
  const payable = Math.round((Number(order.subtotal) - storedOff) * 100) / 100;

  /* ⚠️ A COUPON MAY NOT CONSUME THE WHOLE ORDER. Stripe cannot authorise a
     zero-amount PaymentIntent, so a 100%-off cart would fail inside the
     Stripe call with an integration error the buyer cannot act on. Caught
     here, explicitly, and said out loud — a code that covers everything is
     a real thing the owner may issue, and it needs a human, not a crash.
     couponRules already clamps the discount to the eligible base, so this
     can only be reached at exactly 100%.

     ⚠️ DELIBERATELY NOT ROUTED THROUGH completeFreeOrder. That path exists
     for the free-sample case and writes `subtotal = 0, total = 0`, which
     is truthful when the goods really are free and a LIE when a coupon
     paid for them — it would erase what was sold and at what price. It
     also bypasses the webhook, so the redemption would never be counted
     and a single-use code would stay spendable. Sending a couponed order
     down it is a bigger change than it looks; until it is built properly,
     refusing in the open beats completing an order wrongly in silence.
     Logged as an open item. */
  if (pricing.toCents(payable) <= 0) {
    console.error('[checkout.createSession] coupon covers the full order:',
      { orderId, code: order.coupon_code, subtotal: order.subtotal, storedOff });
    return res.status(409).json({
      ok: false,
      error: 'This code covers your whole order, so there is nothing left to '
           + 'charge. Please contact us and we will complete it for you.',
    });
  }

  const session = await stripe.createCheckoutSession({
    orderId,
    orderNumber,
    /* The SAME options the stored subtotal was computed with. */
    priceOpts: PAY_OPTS,
    /* Dollars, already verified against the order above. The service turns
       it into a Stripe discount; it does NOT decide the figure itself. */
    couponCode:     order.coupon_code || null,
    couponDiscount: storedOff,
    /* REQUIRED for canConfirm. Page 3 has no email field - page 1 owns
       that fact - so without this the session's email is never set,
       canConfirm never turns true, and Place Order is permanently dead
       while looking enabled. See stripeService.customer_email. */
    email:     order.guest_email || '',
    items:     cart.items,
    returnUrl: `${returnOrigin(req)}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  });

  if (!session.ok) {
    /* Back to draft rather than cancelled: the buyer is still standing at
       the payment page and can retry without retyping anything. */
    await bvoPool.query(
      `UPDATE orders SET payment_status = 'draft'
        WHERE id = ? AND payment_status IN ('pending', 'failed')`, [orderId]
    ).catch(e => console.error('[checkout] could not revert to draft:', e.message));

    return res.status(502).json({
      ok: false,
      error: 'We could not reach our payment provider. Nothing has been charged.',
    });
  }

  await bvoPool.query('UPDATE orders SET stripe_session_id = ? WHERE id = ?',
    [session.sessionId, orderId])
    .catch(e => console.error('[checkout] could not store session id:', e.message));

  /* Server-side handle on the row being paid for. setOrderDetails() writes
     through this rather than an id from the request body - a posted order
     id would let anyone edit any order by guessing integers. */
  req.session.pendingOrderId = orderId;

  return res.json({ ok: true, clientSecret: session.clientSecret, orderNumber });
};

/* ── POST /checkout/order-details ───────────────────────────────── */
/**
 * The two facts Stripe has no field for: the delivery type and the phone
 * extension. Written straight to our own order row rather than riding
 * along as session metadata, which is writable by anyone holding the
 * publishable key.
 *
 * Either key may be sent on its own — the page saves the extension and the
 * radio independently — so each is applied only when present. Sending
 * neither is a no-op rather than an error.
 *
 * Fire-and-forget from the page: the buyer must never be blocked from
 * paying because this did not save. An unanswered delivery type stays
 * NULL, which reads as "never asked" and is honestly different from
 * either answer.
 */
exports.setOrderDetails = async (req, res) => {
  const sets = [];
  const args = [];

  if (req.body?.type !== undefined) {
    const type = String(req.body.type || '');
    if (type !== 'residential' && type !== 'commercial') {
      return res.status(400).json({ ok: false });
    }
    sets.push('ship_address_type = ?');
    args.push(type);
  }

  if (req.body?.phone_ext !== undefined) {
    /* Digits only, capped at the column width. An extension is never
       anything else, and this value is read by a human dialling a phone. */
    const ext = String(req.body.phone_ext || '').replace(/\D/g, '').slice(0, 8);
    sets.push('ship_phone_ext = ?');
    args.push(ext || null);
  }

  if (!sets.length) return res.json({ ok: true });

  const orderId = req.session.pendingOrderId;
  if (!orderId) return res.status(409).json({ ok: false });

  try {
    /* Guarded on the OPEN states: once the webhook has authorised the
       order these must not move, or a buyer could change the delivery
       class of an order already booked with the carrier. 'failed' is open
       — a declined buyer changing their delivery choice before retrying is
       editing a checkout in progress, not an authorised order. */
    await bvoPool.query(
      `UPDATE orders SET ${sets.join(', ')}
        WHERE id = ? AND payment_status IN ('pending', 'failed')`,
      [...args, orderId]
    );
    return res.json({ ok: true });
  } catch (e) {
    console.error('[checkout.setOrderDetails]', e.message);
    return res.status(500).json({ ok: false });
  }
};

/* ── POST /checkout/webhook ─────────────────────────────────────── */
/**
 * The authoritative path.
 *
 * MOUNTED WITH express.raw() BEFORE the global JSON parser. Stripe signs
 * the exact bytes; express.json() reserialises them and every signature
 * check then fails with a misleading "No signatures found matching".
 *
 * Idempotency: Stripe retries, and duplicates are normal, not an error
 * condition. Every write below is guarded on the CURRENT state, so a
 * replay is a no-op rather than a second email or a status regression.
 */
exports.webhook = async (req, res) => {
  const parsed = stripe.constructEvent(req.body, req.headers['stripe-signature']);

  if (!parsed.ok) {
    /* 400, never 200. Returning 200 would tell Stripe the event was
       handled and it would never retry — and it would let a forged
       request through. */
    return res.status(400).send(`Webhook signature verification failed`);
  }

  const event = parsed.event;

  /* Acknowledge FIRST, work after. Stripe times out at 20s and retries;
     a slow Brevo call must not cause a duplicate delivery. Anything that
     throws below is logged, not surfaced — Stripe has already been told
     we have it. */
  res.json({ received: true });

  try {
    switch (event.type) {
      case 'checkout.session.completed':
        await handleSessionCompleted(event.data.object);
        break;

      /* The PI id is passed so a terminal event for a SUPERSEDED attempt
         cannot move an order that a later attempt already authorised.
         See markPaymentStatus. */
      case 'payment_intent.canceled':
        await markPaymentStatus(event.data.object.metadata?.order_id,
          'canceled', CANCELABLE_FROM, event.data.object.id);
        break;

      /* 'failed' is allowed to arrive from 'failed': a buyer who is
         declined twice produces two of these, and the second must not be
         discarded as an out-of-order write. */
      case 'payment_intent.payment_failed':
        await markPaymentStatus(event.data.object.metadata?.order_id,
          'failed', OPEN_PAYMENT_STATES, event.data.object.id);
        break;

      /* The issuer says the card was used fraudulently — BEFORE any
         chargeback exists. Under manual capture this is the most valuable
         event Stripe sends us: the money is still only held, so cancelling
         the authorisation costs nothing and there is no dispute to fight.
         Captured first, and the same facts arrive later as a dispute. */
      case 'radar.early_fraud_warning.created':
        await handleEarlyFraudWarning(event.data.object);
        break;

      /* Disputes. All three types land in one handler because they write
         the same row; `status` is what distinguishes them. */
      case 'charge.dispute.created':
      case 'charge.dispute.updated':
      case 'charge.dispute.closed':
        await handleDispute(event.data.object, event.type);
        break;

      default:
        /* Unhandled types are normal — the endpoint may be subscribed to
           more than it acts on. Logged at debug volume, not as an error. */
        break;
    }
  } catch (err) {
    console.error('[checkout.webhook]', event.type, '—', err.message);
  }
};

/**
 * Which order does this charge belong to?
 *
 * EFW and dispute events identify the transaction by CHARGE id, not by our
 * order id, and they carry no metadata — the metadata we set lives on the
 * PaymentIntent, and Stripe does not copy it onto these events. So the only
 * route back to an order is the id we stored at authorisation.
 *
 * Two columns are tried because they are written at different moments and
 * either can be the one that is populated:
 *   stripe_charge_id       written by handleSessionCompleted
 *   payment_transaction_id the PaymentIntent, written at the same time
 *
 * Returns null rather than throwing when nothing matches. An unmatched
 * event is not necessarily a bug — it may belong to a test-mode charge, or
 * to an order placed before these columns existed — but it IS logged,
 * because a fraud warning we cannot attach to an order is a fraud warning
 * nobody will see.
 */
async function orderIdForCharge(chargeId, paymentIntentId) {
  if (!chargeId && !paymentIntentId) return null;

  const [rows] = await bvoPool.query(
    `SELECT id FROM orders
      WHERE (? IS NOT NULL AND stripe_charge_id = ?)
         OR (? IS NOT NULL AND payment_transaction_id = ?)
      ORDER BY id DESC LIMIT 1`,
    [chargeId || null, chargeId || null,
     paymentIntentId || null, paymentIntentId || null]
  );
  return rows[0]?.id || null;
}

/**
 * Early Fraud Warning.
 *
 * Writes the flag and nothing else. It deliberately does NOT cancel the
 * authorisation automatically, for two reasons: Stripe's Chargeback
 * Protection terms void coverage on a transaction a merchant manually
 * intervenes in, and a false positive that auto-cancels a good order costs
 * a customer. A human decides; this makes sure the human can see it.
 *
 * Guarded on payment_efw_at IS NULL so a Stripe redelivery is a no-op and
 * cannot overwrite the first warning's timestamp with a later one.
 */
async function handleEarlyFraudWarning(efw) {
  const chargeId = typeof efw.charge === 'string' ? efw.charge : efw.charge?.id;
  const piId     = typeof efw.payment_intent === 'string'
                 ? efw.payment_intent : efw.payment_intent?.id;

  const orderId = await orderIdForCharge(chargeId, piId);
  if (!orderId) {
    console.error('[checkout.webhook] EFW with no matching order —',
      'efw:', efw.id, 'charge:', chargeId, 'pi:', piId);
    return;
  }

  await bvoPool.query(
    `UPDATE orders
        SET payment_efw_at     = NOW(),
            payment_efw_id     = ?,
            payment_efw_reason = ?
      WHERE id = ? AND payment_efw_at IS NULL`,
    [efw.id || null, efw.fraud_type || null, orderId]
  );

  /* Loud on purpose. There is no admin alert channel in this codebase yet,
     so the server log is the only place this surfaces until someone opens
     the order. */
  console.error('[FRAUD] Early Fraud Warning on order', orderId,
    '— reason:', efw.fraud_type || 'unknown',
    '— if still auth_only, cancel the authorisation rather than capturing.');
}

/**
 * Dispute created, updated or closed.
 *
 * `evidence_details.due_by` is the field that costs real money: Stripe
 * closes a dispute as LOST when the deadline passes with nothing submitted,
 * and a default loss cannot be appealed. It arrives as a unix timestamp in
 * SECONDS — multiplying by 1000 is not optional, and getting it wrong dates
 * the deadline to 1970 and hides it.
 *
 * Not guarded on a null check: unlike EFW, a dispute legitimately changes
 * over its life (needs_response to under_review to won or lost), so each
 * event overwrites. dispute_opened_at is written once via COALESCE so the
 * original date survives every later update.
 */
async function handleDispute(dispute, eventType) {
  const chargeId = typeof dispute.charge === 'string'
                 ? dispute.charge : dispute.charge?.id;
  const piId     = typeof dispute.payment_intent === 'string'
                 ? dispute.payment_intent : dispute.payment_intent?.id;

  const orderId = await orderIdForCharge(chargeId, piId);
  if (!orderId) {
    console.error('[checkout.webhook] dispute with no matching order —',
      'dispute:', dispute.id, 'charge:', chargeId, 'pi:', piId);
    return;
  }

  /* Unix SECONDS to a MySQL DATETIME. Null-safe: `due_by` is absent on some
     statuses (a won dispute has no deadline left to meet). */
  const dueBy = dispute.evidence_details?.due_by
    ? new Date(dispute.evidence_details.due_by * 1000)
    : null;

  const closed = eventType === 'charge.dispute.closed';

  await bvoPool.query(
    `UPDATE orders
        SET dispute_id              = ?,
            dispute_status          = ?,
            dispute_reason          = ?,
            dispute_amount          = ?,
            dispute_evidence_due_at = ?,
            dispute_opened_at       = COALESCE(dispute_opened_at, NOW()),
            dispute_closed_at       = ?
      WHERE id = ?`,
    [
      dispute.id     || null,
      dispute.status || null,
      dispute.reason || null,
      /* Stripe amounts are in the currency's minor unit. */
      dispute.amount != null ? (dispute.amount / 100).toFixed(2) : null,
      dueBy,
      closed ? new Date() : null,
      orderId,
    ]
  );

  console.error('[DISPUTE]', eventType, 'on order', orderId,
    '— status:', dispute.status,
    '— reason:', dispute.reason,
    dueBy ? `— evidence due ${dueBy.toISOString().slice(0, 10)}` : '');
}

/**
 * Narrow status write, guarded on the states it is allowed to move from.
 *
 * ⚠️ `piId` IS NOT OPTIONAL DECORATION — WITHOUT IT A SUPERSEDED ATTEMPT
 * CAN KILL A LIVE ORDER.
 *
 * One order can own several PaymentIntents: a buyer whose card is declined
 * retries, and each attempt is a new PI carrying the SAME order_id in its
 * metadata. Stripe then sends terminal events for the ABANDONED attempts,
 * and nothing orders them against the successful one. Order 00125 took
 * three payment_failed events on 2026-10-21 before the attempt that
 * worked; any of those PIs can still emit a terminal event afterwards,
 * and an unused PaymentIntent is cancelled by Stripe automatically.
 *
 * Matched on order_id alone, such a trailing event moves the order it
 * names regardless of which attempt it describes — so a cancel belonging
 * to a dead attempt would mark an order holding a live authorisation
 * 'canceled', with the money still held at Stripe and nothing on the site
 * saying so.
 *
 * NOT YET OBSERVED, and the distinction matters: the payment_intent.canceled
 * logged at 19:09 that day was raised by hand from the Stripe Dashboard
 * against a DIFFERENT order's PI, at that customer's request. It is
 * recorded here only so nobody later reads this guard as a fix for that
 * event and removes it. The hazard is structural, not historical.
 *
 * So a terminal event may only move the order when it concerns the PI the
 * order is actually on. payment_transaction_id is NULL until the
 * authorisation is recorded, which is why NULL still matches: before
 * authorisation every attempt is the current one, and a decline must
 * still register.
 */
/* ⚠️ THE STATEMENT IS BUILT BY A PURE FUNCTION SO A GATE CAN EXECUTE IT.
   Rule 14: no gate opens a database connection, so a guard that exists
   only as a template literal inside an async DB call can be tested only by
   grepping the source for the string — and a test that greps for a string
   agrees with whatever the string says, including when it is wrong. That
   is how the 'pending'-only guard survived. Returning {sql, params} lets
   gate_payment_retry CALL this and assert on the real output. */
function buildPaymentStatusUpdate(orderId, next, allowedFrom, piId) {
  const ph = allowedFrom.map(() => '?').join(',');
  const params = [next, orderId, ...allowedFrom];
  let piClause = '';
  if (piId) {
    piClause = ' AND (payment_transaction_id IS NULL OR payment_transaction_id = ?)';
    params.push(piId);
  }
  return {
    sql: `UPDATE orders SET payment_status = ?
      WHERE id = ? AND payment_status IN (${ph})${piClause}`,
    params,
  };
}

async function markPaymentStatus(orderId, next, allowedFrom, piId) {
  if (!orderId) return;
  const { sql, params } = buildPaymentStatusUpdate(orderId, next, allowedFrom, piId);
  await bvoPool.query(sql, params);
}

/* The allowed-from sets, named once. A terminal event may only move an
   order that is still open; 'auth_only', 'captured', 'refunded' and
   'canceled' are decided and must never be re-opened by a late event. */
const OPEN_PAYMENT_STATES = ['pending', 'failed'];
const CANCELABLE_FROM     = ['auth_only', 'pending', 'failed'];

/**
 * The hold exists. Move the order to auth_only and record the payment.
 *
 * With manual capture the session completes while the money is still
 * only held, so `session.payment_status` reads 'unpaid' here. That is
 * correct and expected — do NOT treat it as a failure. The PaymentIntent
 * sitting at `requires_capture` is what says the authorisation succeeded.
 */
async function handleSessionCompleted(sessionStub) {
  const orderId = sessionStub.metadata?.order_id;
  if (!orderId) {
    console.error('[checkout.webhook] session with no order_id:', sessionStub.id);
    return;
  }

  /* Re-fetch expanded. The webhook payload carries the PaymentIntent as a
     bare id string, and we need the charge underneath it for the card
     brand, the Radar outcome and the check results. */
  const fetched = await stripe.retrieveSession(sessionStub.id);
  if (!fetched.ok) {
    console.error('[checkout.webhook] could not retrieve session', sessionStub.id);
    return;
  }

  const d  = stripe.paymentDetailsFrom(fetched.session);
  const pi = fetched.session.payment_intent;
  const authorized = typeof pi === 'object' && pi?.status === 'requires_capture';

  /* The customer's details arrive HERE, not at session creation — the
     Contact Details, Billing Address and Shipping Address Elements collect
     them on the page after the session exists. This is the only point at
     which we learn who placed the order and where it goes. */
  const who = stripe.shippingFrom(fetched.session);


  /* ── SHIP-TO vs BILL-TO, COMPUTED HERE AND NOWHERE ELSE ───────────
     who.shipBillMismatch is PERMANENTLY FALSE and cannot be used:
     shipping_address_collection was removed from the session on
     2026-09-26, so Stripe never returns a shipping address and
     shippingFrom() returns on its first line every time. The flag read 0
     on every order from that day until this was written, silently.

     The comparison was also between the wrong two things. Stripe only
     knows the BILLING address; the DELIVERY address is BVO's, collected
     on checkout page 1. The webhook is the only place both exist — so
     the order's stored ship_* is read back here and compared against
     Stripe's bill_*.

     Read BEFORE the UPDATE, because the UPDATE's COALESCE would
     otherwise let Stripe's billing fall into ship_* on an order that had
     none, and then it would be comparing a value with itself. */
  let shipBillMismatch = false;
  try {
    const [[prior]] = await bvoPool.query(
      'SELECT ship_address1, ship_zip FROM orders WHERE id = ?', [orderId]);
    if (prior) {
      shipBillMismatch = stripe.compareShipBill({
        shipLine1: prior.ship_address1,
        shipZip:   prior.ship_zip,
        billLine1: who.billAddress1,
        billZip:   who.billZip,
      });
    }
  } catch (err) {
    /* Fails to FALSE. An unknown must never read as a mismatch — this
       flag is context for a human, and a false alarm on every order
       trains everyone to ignore it. */
    console.error('[checkout.webhook] ship/bill compare failed for order',
                  orderId, '—', err && err.message);
  }
  const conn = await bvoPool.getConnection();
  try {
    /* Guarded on the OPEN payment states, which makes the whole handler
       idempotent: a redelivery finds 'auth_only', affects 0 rows and
       returns early before the email.

       ⚠️ 'failed' IS IN THAT SET, AND LEAVING IT OUT COST TWO REAL ORDERS.
       The guard read `payment_status = 'pending'` until 2026-10-21. A
       buyer whose card is declined and who then retries successfully
       arrives here on 'failed', not 'pending' — payment_intent.payment_failed
       moved it. The UPDATE matched nothing, affectedRows was 0, and the
       handler returned down the replay path: HTTP 200 to Stripe, no order,
       no confirmation email, and a live authorisation nobody could see.

       It happened to order 00125 ($2,694.60) and to order 00122 ($657, a
       real customer) before anyone noticed, because every outward sign is
       correct — Stripe shows the hold, the success page reads the
       PaymentIntent directly and says "authorised", and the webhook log
       shows 200 OK. Only the admin list, where the order never appears,
       disagrees.

       A declined first attempt is ordinary behaviour, not an error state.
       What must NOT be in this set is 'auth_only', 'captured', 'canceled'
       or 'refunded': those are decided, and re-opening them is how a
       refunded order silently becomes live again. */
    const [upd] = await conn.query(
      `UPDATE orders
          SET payment_status        = ?,
              status                = ?,
              /* COALESCE(NULLIF(col,''), ?) - the buyer typed these on
                 page 1 and they are the destination the freight is booked
                 to. Stripe's copy comes from the BILLING address and must
                 only ever fill a gap, never overwrite. Before the
                 three-page flow these were plain assignments, which was
                 correct then and would be data loss now. */
              guest_email     = COALESCE(NULLIF(guest_email,''), ?),
              ship_first_name = COALESCE(NULLIF(ship_first_name,''), ?),
              ship_last_name  = COALESCE(NULLIF(ship_last_name,''), ?),
              ship_phone      = COALESCE(NULLIF(ship_phone,''), ?),
              ship_address1   = COALESCE(NULLIF(ship_address1,''), ?),
              ship_address2   = COALESCE(NULLIF(ship_address2,''), ?),
              ship_city       = COALESCE(NULLIF(ship_city,''), ?),
              ship_state      = COALESCE(NULLIF(ship_state,''), ?),
              ship_zip        = COALESCE(NULLIF(ship_zip,''), ?),
              ship_address_confirmed = GREATEST(ship_address_confirmed, ?),
              bill_address1         = ?,
              bill_city             = ?,
              bill_state            = ?,
              bill_zip              = ?,
              payment_transaction_id= ?,
              stripe_charge_id      = ?,
              payment_brand         = ?,
              payment_last4         = ?,
              payment_risk_score    = ?,
              payment_risk_level    = ?,
              payment_seller_message= ?,
              payment_check_cvc     = ?,
              payment_check_zip     = ?,
              payment_check_line1   = ?,
              /* 3DS. All three stay NULL when 3DS was not invoked, which is
                 the normal case. NULL means "not attempted", not "failed". */
              payment_3ds_result    = ?,
              payment_3ds_flow      = ?,
              payment_3ds_eci       = ?,
              /* Recorded at authorisation on purpose, so a later edit to
                 either address cannot rewrite what was true at the time. */
              ship_bill_mismatch    = ?,
              subtotal              = COALESCE(?, subtotal),
              tax            = COALESCE(?, tax),
              total                 = COALESCE(?, total),
              payment_authorized_at = NOW()
        WHERE id = ? AND payment_status IN ('pending', 'failed')`,
      [
        authorized ? 'auth_only' : 'pending',
        /* 'confirmed' here means "authorised and validated enough to work
           on", which is what staff act from. It does NOT mean paid —
           payment_status is the field that says that. */
        authorized ? 'confirmed' : 'pending',
        who.email,
        who.firstName,
        who.lastName,
        who.phone,
        /* SHIP-TO. Previously never written, while shippingController read
           these four columns to book the freight — so every order arrived
           at the ship screen with a null destination. */
        who.shipAddress1,
        who.shipAddress2,
        who.shipCity,
        who.shipState,
        who.shipZip,
        who.shippingWasCollected ? 1 : 0,
        who.billAddress1,
        who.billCity,
        who.billState,
        who.billZip,
        d.paymentIntentId, d.chargeId,
        d.brand, d.last4,
        d.riskScore, d.riskLevel, d.sellerMessage,
        d.cvcCheck, d.avsZip, d.avsLine1,
        d.tdsResult, d.tdsFlow, d.tdsEci,
        shipBillMismatch ? 1 : 0,
        d.subtotal, d.tax, d.total,
        orderId,
      ]
    );

    if (upd.affectedRows === 0) return;   // replay — already handled

    /* ── RECORD THE COUPON REDEMPTION ──────────────────────────────────
     *
     * ⚠️ HERE, AND ONLY HERE. The redemption row is what use limits count,
     * so it must be written exactly once per order and only once the money
     * is actually held. Writing it when the code was typed would let an
     * abandoned cart consume a single-use code forever.
     *
     * Placed AFTER the affectedRows guard on purpose: that guard is what
     * makes this handler idempotent, so a webhook redelivery returns above
     * and never reaches this line. The unique key on
     * coupon_redemptions.order_id is the second belt — INSERT IGNORE, so a
     * row that somehow arrives twice records once rather than erroring
     * inside a successful payment.
     *
     * Read back from the ORDER, never from a session: a webhook has no
     * session, and the figure that matters is the one the card was charged
     * at. Awaited rather than fire-and-forget — unlike the geocode below,
     * an uncounted redemption is a code that can be spent again. */
    try {
      const [[paid]] = await conn.query(
        `SELECT customer_id, coupon_code, coupon_discount
           FROM orders WHERE id = ?`, [orderId]);

      if (paid && paid.coupon_code) {
        /* Stripe's own view of the discount, compared against ours. They
           are set from the same figure, so a disagreement means the two
           have diverged somewhere and the order needs a human — but the
           payment has already succeeded, so this LOGS and does not throw. */
        if (d.discount != null
            && pricing.toCents(d.discount) !== pricing.toCents(paid.coupon_discount)) {
          console.error('[checkout.webhook] coupon disagreement on order', orderId,
            { code: paid.coupon_code, bvo: paid.coupon_discount, stripe: d.discount });
        }

        await couponService.recordIfAny({
          orderId:     Number(orderId),
          customerId:  paid.customer_id || null,
          code:        paid.coupon_code,
          amount:      paid.coupon_discount,
          tierForgone: 0,
        });
      }
    } catch (err) {
      /* Never throws into the payment path. The money is held; a missing
         redemption row undercounts a use limit, which is worth a loud log
         and is not worth failing a paid order over. */
      console.error('[checkout.webhook] coupon redemption failed for order',
                    orderId, '—', err && err.message);
    }

    /* Geocode the delivery address. Deliberately NOT awaited.

       This is a convenience for the admin delivery screen, not part of
       taking the order: the Census service is free and has no SLA, and a
       slow or dead lookup must never delay the confirmation email or
       leave this handler half-finished. Failure writes nothing, so
       ship_geocoded_at stays null and the columns can be filled later.

       Guarded on the ship-to actually existing. The guard matters: on an
       order where nothing was collected, shippingFrom() falls back to the
       billing address, and geocoding that would silently pin the map to
       the cardholder's home rather than the delivery address. */
    if (who.shipAddress1 && (who.shipZip || (who.shipCity && who.shipState))) {
      geocode.geocodeUsAddress({
        address1: who.shipAddress1,
        city:     who.shipCity,
        state:    who.shipState,
        zip:      who.shipZip,
      })
        .then(g => g && bvoPool.query(
          `UPDATE orders
              SET ship_lat = ?, ship_lng = ?,
                  ship_geocode_source = ?, ship_geocoded_at = NOW()
            WHERE id = ? AND ship_lat IS NULL`,
          [g.lat, g.lng, g.source, orderId]
        ))
        .catch(err => console.error('[checkout] geocode failed for order',
          orderId, '—', err && err.message));
    }

    /* ── REMEMBER THE BILLING ADDRESS (velocity, items 6/9) ──────────
       Billing only ever arrives here — Stripe collects it, BVO never
       asks for it — which is why this write lives in the webhook while
       the shipping one lives in saveInfo.

       There is NO SESSION in a webhook, so customer_id is read back off
       the order rather than taken from req. An order placed before the
       identity gate existed has a NULL customer_id; record() rejects
       that and returns {ok:false} rather than writing an orphan row.

       Fire-and-forget, like the geocode above: a fraud signal must not
       delay or fail the handler that confirms a paid order. */
    if (who.billAddress1) {
      bvoPool.query('SELECT customer_id FROM orders WHERE id = ?', [orderId])
        .then(([[row]]) => row && row.customer_id && CustomerAddress.record(
          row.customer_id, 'billing', {
            first_name: who.firstName,
            last_name:  who.lastName,
            address1:   who.billAddress1,
            city:       who.billCity,
            state:      who.billState,
            zip:        who.billZip,
          }))
        .catch(err => console.error('[checkout] billing address record failed for order',
          orderId, '—', err && err.message));
    }

    /* ── BURN THE FREE-SAMPLE OFFER ──────────────────────────────────
       HERE, and nowhere earlier. This is the first moment the samples
       have actually been paid for and are going to be shipped.

       Recording at saveInfo instead would be the obvious place and is
       wrong twice over:
         1. createSession recomputes eligibility from the stored order so
            the Stripe amount matches orders.subtotal. It would find the
            redemption already written, price the samples at full value,
            and bill a card for a figure the buyer never saw.
         2. An abandoned checkout would consume someone's one-time offer.

       Driven off order_items rather than the cart: the cart is gone by
       the time a webhook runs, and the '(free sample)' rows are the
       durable record of what was actually given. Keyed on the ORDER's
       email and address, never a session — a webhook has neither.

       Fire-and-forget. A ledger write must not fail the handler that
       confirms a paid order; the unique indexes mean a missed write can
       only ever cost one extra freebie, while a thrown error here would
       leave a paid order unconfirmed. */
    bvoPool.query(
      `SELECT o.guest_email, o.customer_id,
              o.ship_place_id, o.ship_address1, o.ship_address2,
              o.ship_city, o.ship_state, o.ship_zip,
              COALESCE(SUM(CASE WHEN oi.unit_price = 0 THEN oi.qty END), 0) AS free_qty
         FROM orders o
         LEFT JOIN order_items oi ON oi.order_id = o.id
        WHERE o.id = ?
        GROUP BY o.id`,
      [orderId]
    )
      .then(([[row]]) => {
        if (!row || !Number(row.free_qty)) return null;
        return SampleRedemption.record({
          email:      row.guest_email,
          address:    shipAddrFromOrder(row),
          customerId: row.customer_id,
          orderId,
          freeQty:    Number(row.free_qty),
        });
      })
      .then(r => {
        /* A duplicate is a normal outcome — Stripe retries this webhook.
           Logged at info, not error, so it does not look like a fault. */
        if (r && r.duplicate) {
          console.log('[checkout] sample redemption already recorded for order', orderId);
        }
      })
      .catch(err => console.error('[checkout] sample redemption failed for order',
        orderId, '—', err && err.message));

    await conn.query(
      `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
       VALUES (?, 'payment_authorized', 'pending', 'auth_only', 'stripe', ?)`,
      [orderId, `Authorized $${d.total || '?'} — ${d.paymentIntentId}`]
    ).catch(() => {});   // audit trail must never block the order

    const [[order]] = await conn.query(
      `SELECT order_number, guest_email, ship_first_name, ship_last_name, total
         FROM orders WHERE id = ?`, [orderId]
    );
    const [items] = await conn.query(
      'SELECT name, qty, line_total FROM order_items WHERE order_id = ?', [orderId]
    );

    /* The confirm token is minted BEFORE the mail goes out, because the
       link travels inside that one message. Awaited — unlike the send
       itself — so the button is either correct or absent, never a dead
       URL. issueOrderToken returns null rather than throwing, and a null
       simply renders no button. */
    const confirmToken = await emailVerify.issueOrderToken(orderId);
    sendConfirmation(order, items, confirmToken);
  } finally {
    conn.release();
  }
}

/**
 * Order confirmation — sent on AUTHORISATION, not capture.
 *
 * The copy must not imply the card has been charged. It has not: funds
 * are held while staff verify the buyer, the delivery access and the
 * stock. The template says so (see the brief §10) — this function only
 * supplies the variables.
 *
 * Deliberately NOT awaited by the caller. The authorisation already
 * exists; a mail failure must not look to anyone like an order failure.
 */
/* ⚠️ THE BODY MOVED to src/services/orderEmails.js on 2026-10-19.
   Verbatim — gate_customer_outreach.js asserts the HTML this produces is
   byte-identical to what the old body produced, the same way
   cartPricing.js and inventory.js were proven no-ops when they moved.

   It moved because it was unreachable. A private function in a 2,300-line
   controller, called from one webhook, with no way for an operator to
   re-send a receipt to a customer who mistyped their own address — the
   single most common support request on the sister sites.

   This wrapper stays so the call site above keeps reading the way it did,
   and so the fire-and-forget contract documented here is stated where the
   checkout path can see it. Do not make it awaited: see the note above. */
function sendConfirmation(order, items, confirmToken) {
  orderEmails.send(order, items, confirmToken);
}

/* ── GET /checkout/return ───────────────────────────────────────── */
/**
 * Where Stripe sends the buyer back.
 *
 * ⚠️ THIS HANDLER SETTLES THE ORDER. It used to be deliberately read-only,
 * on the reasoning — written in this comment until 2026-10-21 — that "the
 * webhook owns that, and racing it here would double-send the confirmation
 * email."
 *
 * THAT REASONING WAS OBSOLETE AND NOBODY RE-CHECKED IT. handleSessionCompleted
 * is idempotent by construction: its UPDATE is guarded on the open payment
 * states, and `if (upd.affectedRows === 0) return;` is the FIRST thing after
 * it — 130 lines before sendConfirmation. The UPDATE is atomic and InnoDB
 * row-locks it, so of two concurrent callers exactly one matches a row and
 * the other returns before the email. The double-send it warns about cannot
 * happen.
 *
 * The cost of believing it was severe. It made the webhook the ONLY path
 * from "Stripe is holding the money" to "an order exists", with no second
 * trigger — so a single missed delivery meant a paid order that no screen on
 * this site knew about. Orders 00122 and 00125 were found by the owner
 * counting rows in the admin list.
 *
 * There are now THREE independent triggers into ONE idempotent handler:
 *   1. HERE — the buyer's own browser, in the same second as the payment.
 *      This is the normal path and needs no Stripe infrastructure at all.
 *   2. The webhook — covers a buyer who closes the tab before returning.
 *   3. reconcileStripeOrders — covers both failing.
 *
 * Settlement is awaited so the order is real before the success page renders,
 * and wrapped so that a failure here NEVER costs the buyer their confirmation
 * screen. They have paid; the webhook and the reconciler are still behind it.
 */
exports.returnFromStripe = async (req, res) => {
  const sessionId = req.query.session_id;
  if (!sessionId) return res.redirect('/checkout/cancel');

  const fetched = await stripe.retrieveSession(sessionId);
  if (!fetched.ok) return res.redirect('/checkout/cancel');

  const s  = fetched.session;
  const pi = s.payment_intent;
  const ok = typeof pi === 'object'
    && ['requires_capture', 'succeeded', 'processing'].includes(pi?.status);

  if (!ok) {
    req.session.checkoutError =
      'Your payment was not completed. Nothing has been charged.';
    return res.redirect('/checkout');
  }

  /* ── SETTLE THE ORDER, HERE, NOW ──────────────────────────────────
     The buyer is standing in front of us and Stripe has just told us the
     money is committed. Waiting for a webhook to tell us the same thing is
     how a paid order becomes invisible.

     AWAITED, so /checkout/success renders against an order that exists and
     the admin list is correct before the buyer's page has even painted.

     WRAPPED, because the buyer has already paid: if this throws, they must
     still see their confirmation. The webhook and reconcileStripeOrders are
     both still behind it, and the error is logged loudly because reaching
     this catch means two of the three triggers are now resting on the
     third. */
  const settleId = s.metadata?.order_id;
  if (settleId) {
    try {
      await handleSessionCompleted({ id: s.id, metadata: { order_id: settleId } });
    } catch (err) {
      console.error('[checkout.return] SETTLEMENT FAILED for order',
        settleId, '—', err && err.message,
        '— falling back to the webhook and the reconciler');
    }
  } else {
    /* Cannot happen through createCheckoutSession, which always sets it.
       Logged rather than ignored: if it ever does, the webhook cannot
       settle this order either, because it reads the same field. */
    console.error('[checkout.return] session', s.id, 'carries no order_id metadata');
  }

  req.session.lastOrder = {
    orderNumber: s.metadata?.order_number || '',
    /* customer_details, not customer_email. The latter is only populated
       when the session was CREATED with an email, and this one deliberately
       is not — so it is always null here and the success page was greeting
       an empty string. */
    email:       s.customer_details?.email || '',
    firstName:   (s.customer_details?.name || '').split(' ')[0] || '',
    total:       s.amount_total != null ? s.amount_total / 100 : 0,
  };

  /* GA4 purchase — QUEUED HERE, one line before the basket is wiped, which
     is the last moment the purchased items still exist in the session. The
     orders table is the source of truth for revenue; this is GA4's copy,
     and it is what makes attribution reports able to say which channel
     produced a sale.

     transaction_id is the order number, so GA4 de-duplicates by itself if
     the success page is refreshed or re-opened from history.

     value comes from Stripe's amount_total (already divided to dollars in
     lastOrder above), not from the cart subtotal - that is the figure the
     card was actually charged, including shipping and tax. */
  gaEvents.fromCart(req, 'purchase', req.session.cart, {
    transaction_id: req.session.lastOrder.orderNumber || undefined,
    value:          req.session.lastOrder.total || 0,
  });

  /* Cleared only once the payment is known good, so an abandoned attempt
     leaves the customer's basket intact. */
  req.session.cart = { items: [], count: 0, subtotal: 0 };

  /* And the draft handle, or the next visit to /checkout would reopen the
     order that was just paid for and let it be edited. */
  delete req.session.checkoutDraft;
  delete req.session.pendingOrderId;

  return res.redirect('/checkout/success');
};

/* ── GET /checkout/success ──────────────────────────────────────── */
exports.success = async (req, res) => {
  const order = req.session.lastOrder || {};

  /* Decides whether the confirm-your-email panel renders at all. A
     buyer who signed in with a code is ALREADY verified and must not be
     asked to prove the same thing twice.

     Defaults to TRUE on any failure — i.e. show nothing. A page that
     wrongly nags a paying customer is worse than one that quietly omits
     an optional prompt, and this must never throw on the one page a
     buyer reaches after their card has been authorised. */
  let emailVerified = true;
  try {
    const id = req.session.orderCustomerId || req.session.customerId || null;
    if (id) {
      const s = await emailVerify.statusForCustomer(id);
      emailVerified = !!s.verified;
    }
  } catch (err) {
    console.error('[checkout.success] verify status failed:', err && err.message);
  }

  res.render('pages/checkout-success', {
    pageTitle:   'Order Received | BathroomVanitiesOutlet.com',
    metaDesc:    '',
    noindex:     true,
    email:       order.email       || '',
    firstName:   order.firstName   || '',
    subtotal:    order.total       || 0,
    orderNumber: order.orderNumber || '',
    emailVerified,
    /* Set only by completeFreeOrder. The success panel promises a card
       hold, "your vanity" and a curbside delivery appointment — none of
       which happen for two wood swatches, and the card sentence is simply
       untrue when no card was collected. Owner saw this live 2026-10-20
       after the first free order ever to complete. */
    isFreeOrder: !!order.free,
  });
};

/* ── GET /checkout/cancel ───────────────────────────────────────── */
exports.cancel = (req, res) => {
  res.render('pages/checkout-cancel', {
    pageTitle: 'Payment Not Completed | BathroomVanitiesOutlet.com',
    metaDesc:  '',
    noindex:   true,
  });
};

/* Exported for gates. */
exports._calcTotal       = calcTotal;
exports._makeOrderNumber = makeOrderNumber;

/* ⚠️ EXPORTED SO gate_payment_retry CAN EXECUTE THE GUARD RATHER THAN
   READ IT. The 'pending'-only webhook guard that stranded orders 00122 and
   00125 was plain, correct-looking SQL; no amount of reading it would have
   revealed the missing state, because the question is not "what does this
   say" but "which states does it accept". Only calling it answers that. */
exports._buildPaymentStatusUpdate = buildPaymentStatusUpdate;

/* ⚠️ EXPORTED FOR THE RECONCILER, NOT FOR CONVENIENCE.
   src/jobs/reconcileStripeOrders.js settles orders whose webhook never
   arrived. It MUST drive this exact function rather than writing its own
   UPDATE: two implementations of "turn an authorisation into an order"
   would drift, and the second one would be the one nobody tests. Rule 18.

   Safe to call repeatedly — the UPDATE is guarded on the open states, so a
   settled order yields affectedRows 0 and the handler returns before the
   confirmation email. */
exports._handleSessionCompleted = handleSessionCompleted;
exports._OPEN_PAYMENT_STATES      = OPEN_PAYMENT_STATES;
exports._CANCELABLE_FROM          = CANCELABLE_FROM;
exports._EDITABLE                 = EDITABLE;
