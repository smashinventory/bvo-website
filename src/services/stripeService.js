'use strict';

/* ═══════════════════════════════════════════════════════════════════════
   stripeService.js — payments via the Checkout Sessions API

   WHY CHECKOUT SESSIONS AND NOT PAYMENTINTENTS
   ────────────────────────────────────────────
   The obvious choice for an embedded form is a PaymentIntent + Payment
   Element. It is also the wrong one here, because of tax.

   Stripe Tax on a bare PaymentIntent means running the Tax API by hand:
   create a Calculation, collect the address first, recalculate when it
   changes, update the PaymentIntent amount, then record a Tax Transaction
   after the payment succeeds. Every one of those steps is a place to drift
   out of sync, and the failure mode is undercharged sales tax that nobody
   notices until a filing.

   A Checkout Session with `ui_mode: 'elements'` backs the SAME embedded
   Payment Element, on our own page, with our own styling — but Stripe owns
   the tax calculation via `automatic_tax`. We get the embedded form without
   owning the tax maths.

   Docs: https://docs.stripe.com/tax/checkout/elements

   THE ORDER IS WRITTEN BEFORE THE PAYMENT, NOT AFTER
   ──────────────────────────────────────────────────
   The Authorize.net flow authorised the card and THEN inserted the order in
   the same request. When that insert failed it left the customer holding a
   transaction ID and a message asking them to phone in
   (checkoutController.js:310-319, now removed) — money moved, no order.

   Here the order row is written first with `payment_status = 'pending'`,
   and its id travels to Stripe in `metadata.order_id`. The webhook flips it
   to paid. If the DB is down we never reach Stripe, so no card is ever
   charged for an order that does not exist.

   It also means the cart does not have to survive the round trip. A webhook
   has no `req.session`, so reconstructing a bundle cart from Stripe line
   items — or stuffing it into metadata, capped at 500 chars per value —
   would both be fragile. The order id is eight bytes.

   AMOUNTS ARE STRIPE'S, NOT OURS
   ──────────────────────────────
   Once `automatic_tax` is on, the final total is whatever Stripe computes
   for the customer's address. `calcTotal()` in the controller is the
   PRE-TAX subtotal and nothing more. `orders.total` must be set from
   `session.amount_total` in the webhook. Writing our own figure there would
   mean the books disagree with the money.

   Required env vars:
     STRIPE_SECRET_KEY        sk_test_… / sk_live_…
     STRIPE_PUBLISHABLE_KEY   pk_test_… / pk_live_…   (read by the controller)
     STRIPE_WEBHOOK_SECRET    whsec_…                 (signature verification)
   ═══════════════════════════════════════════════════════════════════════ */

const Stripe = require('stripe');
const stripeKeys = require('../utils/stripeKeys');
/* The ONE pricing module. buildLineItems below used to carry its own
   copy of the formula — and it was the copy that charges the card. */
const pricing = require('../utils/cartPricing');

/* Lazily constructed so that requiring this file cannot crash boot when the
   key is absent — the same reason brevoService and wwexService defer their
   clients. A missing key should break checkout, loudly, not the whole site. */
let _stripe = null;
function client() {
  if (_stripe) return _stripe;
  /* Resolved by STRIPE_MODE, not read raw — see utils/stripeKeys.js.
     assertCoherent throws if the live/sandbox sets are mixed, which
     is the failure that otherwise looks exactly like success. */
  stripeKeys.assertCoherent();
  const key = stripeKeys.secretKey();
  _stripe = new Stripe(key, {
    /* Pinned deliberately. Stripe rolls the default API version with the
       account, so leaving this out means a dashboard-side change can alter
       response shapes under a running deploy. Bump it on purpose, having
       read the changelog — never by accident.

       MUST MATCH THREE OTHER THINGS, or payloads drift apart silently:
         · the account default (Workbench → Events shows it)
         · the webhook destination's API version
         · the client SDK — views/pages/checkout.ejs loads
           js.stripe.com/dahlia/stripe.js and calls
           initCheckoutElementsSdk, which is the dahlia generation

       Set to basil on 2026-09-25 from memory rather than from the account,
       which left the server a year behind the webhook and the browser.
       paymentDetailsFrom() reads nested charge fields
       (payment_method_details.card.checks, outcome.risk_score) — if any of
       those moved between versions it would have written NULLs with no
       error anywhere. Corrected the same day. */
    apiVersion: '2026-08-26.dahlia',
    maxNetworkRetries: 2,
    timeout: 20000,
    appInfo: { name: 'BathroomVanitiesOutlet', version: '1.0.0' },
  });
  return _stripe;
}

/* Stripe Tax product codes.

   txcd_99999999 — "General - Tangible Goods". Correct for vanities, tops,
   faucets and mirrors: ordinary taxable tangible personal property.

   txcd_92010001 — shipping. Several states tax delivery charges and several
   do not; giving shipping its own code lets Stripe apply each state's rule
   instead of us guessing. Only matters once shipping is actually charged —
   calcTotal() does not add it today.

   Full list: https://docs.stripe.com/tax/tax-codes */
const TAX_CODE_GOODS    = 'txcd_99999999';
const TAX_CODE_SHIPPING = 'txcd_92010001';

/** Money → integer minor units. Stripe rejects floats.
 *
 *  Math.round, not truncation: 16.49 * 100 is 1648.9999999999998 in IEEE 754,
 *  and | 0 would silently bill a cent short on every such line.
 */
function toCents(amount) {
  return Math.round(parseFloat(amount || 0) * 100);
}

/**
 * Build Stripe line items from cart rows.
 *
 * price_data is used rather than pre-created Price objects because the
 * catalogue is 10k+ SKUs synced nightly from a vendor feed, and bundle
 * pricing applies a per-line discount that does not exist as a Price.
 * Mirroring all of that into Stripe would be a second source of truth for
 * money — the thing most worth having only one of.
 *
 * The discount is folded into unit_amount rather than sent as a Stripe
 * coupon: the customer is being shown one net price per line on our cart
 * page, and the invoice should say the same thing.
 */
function buildLineItems(items, opts) {
  /* ⚠️ PRICES COME FROM cartPricing, NOT FROM A COPY OF THE FORMULA HERE.
     This function's own arithmetic was one of three copies; it was also
     the only one of the three that rounded per unit, which is what
     Stripe actually bills (unit_amount * quantity). The other two
     therefore displayed and stored a figure that could differ from this
     one by a cent or two. cartPricing adopted THIS behaviour and the
     other two now follow it, so the cart page, orders.subtotal and the
     charge agree by construction.
 *
     Free units (the sample offer) are expressed as a REDUCED QUANTITY,
     not a zero-amount line: a $0.00 line on the invoice invites "why am
     I being charged nothing for this" and Stripe Tax has nothing to do
     with it. A line whose units are all free drops out entirely, which
     is filtered below. */
  return pricing.priceCart(items, opts).lines
    .filter(l => l.paidQty > 0)
    .map(l => {
    const it   = l.item;
    const unit = l.unitPrice;
    return {
      quantity: l.paidQty,
      price_data: {
        currency: 'usd',
        unit_amount: toCents(unit),
        product_data: {
          name: String(it.name || 'Product').slice(0, 250),
          /* SKU in metadata, not in the name. It shows on the Stripe
             dashboard line and in exports, which is where reconciliation
             against order_items actually happens. */
          metadata: { sku: String(it.slug || it.sku || '').slice(0, 500) },
          tax_code: TAX_CODE_GOODS,
        },
      },
    };
  });
}

/* Exposed ONLY so gate_cart_pricing can call it and assert that the
   free-sample discount actually reaches the amount charged. A text
   search for "pricing.priceCart" in this file passed while the options
   argument had been dropped — the line items looked right and the card
   was still billed in full. Behaviour has to be executed to be gated. */
exports._internals = { buildLineItems, toCents };

/**
 * Create a Checkout Session in Elements mode.
 *
 * @param {Object} p
 * @param {number} p.orderId      internal orders.id — the webhook's only key
 * @param {string} p.orderNumber  BVO-YYYY-MM-DD-NNNNN, for the dashboard
 * @param {Array}  p.items        cart rows
 * @param {string} p.email        customer email
 * @param {string} p.returnUrl    absolute; must contain {CHECKOUT_SESSION_ID}
 * @param {string} [p.couponCode]      the code, for the dashboard only
 * @param {number} [p.couponDiscount]  DOLLARS off, already decided and
 *                                     already stored in orders.coupon_discount
 *
 * @returns {{ ok: boolean, clientSecret?: string, sessionId?: string, error?: string }}
 */
exports.createCheckoutSession = async (p) => {
  try {
    /* ── The coupon, as a Stripe discount ─────────────────────────────────
     *
     * ⚠️ THIS SERVICE DOES NOT DECIDE THE AMOUNT. It is handed a figure the
     * caller has already stored on the order and already re-verified
     * against a live re-resolve. Same rule as priceOpts above: two opinions
     * about a discount is how the cart and the charge diverge.
     *
     * ⚠️ A STRIPE COUPON OBJECT, NOT A REDUCED unit_amount. Reducing the
     * line amounts cannot express an arbitrary dollar figure: Stripe bills
     * unit_amount × quantity, so a line of qty 3 can only give up whole
     * multiples of 3 cents, and an exact allocation of (say) $85 across
     * mixed quantities is not generally reachable. The charge would land a
     * cent or two off orders.total — small, invisible, and permanent.
     * amount_off is applied by Stripe to the session total, which hits the
     * figure exactly, and Stripe prorates it across the lines for
     * automatic_tax on its own.
     *
     * ⚠️ IDEMPOTENCY KEYED ON ORDER + AMOUNT. A buyer who fails 3DS and
     * retries re-enters this function; without the key every attempt would
     * leave another Coupon object behind in the account. Keyed this way a
     * retry at the same figure reuses the same coupon, and a genuinely
     * different figure — the cart moved, so the order was re-priced —
     * correctly gets its own. */
    let discounts;
    const couponOff = toCents(p.couponDiscount);
    if (couponOff > 0) {
      const coupon = await client().coupons.create({
        amount_off: couponOff,
        currency:   'usd',
        duration:   'once',
        /* What a human reconciling the payment sees next to the discount. */
        name:       String(p.couponCode || 'Discount').slice(0, 40),
        metadata: {
          order_id:     String(p.orderId),
          order_number: String(p.orderNumber || ''),
          bvo_code:     String(p.couponCode || ''),
        },
      }, { idempotencyKey: `bvo_coupon_${p.orderId}_${couponOff}` });
      discounts = [{ coupon: coupon.id }];
    }

    const session = await client().checkout.sessions.create({
      /* Omitted entirely when there is no coupon: Stripe rejects an empty
         array, and `undefined` keys are dropped from the request. */
      ...(discounts ? { discounts } : {}),

      mode: 'payment',
      ui_mode: 'elements',

      /* p.priceOpts carries the free-sample eligibility the caller
         already decided and already stored in orders.subtotal. Passed
         through rather than recomputed here: this service has no
         database access and must not develop an opinion about who is
         eligible — two opinions is how the cart and the charge diverge.
         Absent means not eligible, so a caller that forgets charges full
         price rather than giving product away. */
      line_items: buildLineItems(p.items, p.priceOpts),

      /* Stripe owns the tax maths — the whole reason for Checkout Sessions
         over a bare PaymentIntent. Requires the address, collected below. */
      automatic_tax: { enabled: true },

      /* OFF, explicitly.
         Adaptive Pricing converts prices into the buyer's local currency.
         BVO sells domestic and ships LTL freight within the US, so it can
         only add a currency selector nobody needs and a conversion spread
         on the rare international card.

         Set here rather than in the Dashboard because it defaults to ON at
         the account level — a live session on 2026-09-25 came back with
         "adaptive_pricing": {"enabled": true} despite nobody turning it on.
         An explicit false in the request cannot drift when someone changes
         an account setting. */
      adaptive_pricing: { enabled: false },

      /* 'auto', not 'required'. Owner-approved 2026-09-26.

         Under the three-page checkout the buyer gives their name and full
         delivery address on page 1. 'required' then asks the same person
         the same seven questions again on page 3, and there is no way to
         prefill the answer: the billing element is a cross-origin iframe
         on js.stripe.com, and Stripe rejects defaultValues on it outright.
         The only lever is to ask for less.

         'auto' collects the minimum automatic_tax needs - country and
         postcode - which is two fields instead of seven.

         AVS TRADE, made deliberately: street-level AVS needs line1, so
         this drops to postcode AVS plus CVC. That is what most
         card-not-present retail runs on. The compensating controls are in
         BVO_PAYMENT_RISK_AND_CHECKOUT_SCOPE.md - EFW webhook, 3DS outcome
         captured, ship-to/bill-to comparison, and a capture checklist
         that blocks the click on a failed check.

         Reverting is one word here. */
      billing_address_collection: 'auto',

      /* NO shipping_address_collection. Enabled 2026-09-26 and removed the
         same day.

         It moves the tax basis to the delivery address, which is correct
         for tangible goods, but it also makes canConfirm depend on a
         MOUNTED, COMPLETE Shipping Address Element. Measured on the live
         page:

           - actions.updateShippingAddress() sets session.shippingAddress
             but leaves the mounted element empty and complete:false
           - createShippingAddressElement() rejects defaultValues outright:
             "options.defaultValues is not an accepted parameter"

         So there is no way to satisfy it without the buyer typing a second
         address by hand. With the "different address" box unticked, the
         element was never mounted, canConfirm stayed false forever, and
         Place Order could not be clicked however complete the card was.

         Ship-to is collected by BVO instead and written to ship_* directly;
         shippingFrom() falls back to the billing address when no separate
         one was given, which is the overwhelming majority.

         Keeping the billing address as the only thing Stripe sees is also
         the safer side of the AVS trade: what goes to the card network is
         the cardholder's own address, so a delivery to a jobsite cannot
         cause a mismatch decline. */

      /* Needed for the delivery appointment. LTL carriers will not schedule
         residential delivery without a consignee phone, so an order without
         one cannot be dispatched however complete the rest of it is.
         Arrives as customer_details.phone on the same webhook.

         THIS DOES NOT RENDER A PHONE FIELD IN ELEMENTS MODE. Verified on
         the live page 2026-09-26: with this enabled, the Contact Details
         Element still renders email and nothing else, and it accepts
         {phone:'always'} without complaint while ignoring it. The flag
         renders a field in Stripe's HOSTED checkout only.

         So checkout.ejs renders its own phone input and pushes the value
         in with actions.updatePhoneNumber(), which does work. This stays
         enabled because that is what permits the session to carry a phone
         at all. */
      phone_number_collection: { enabled: true },

      /* customer_email IS set, from the order written on checkout page 1.

         It used to be deliberately omitted, and the reasoning was sound at
         the time: the page mounted a Contact Details Element that collected
         the email, pre-setting customer_email LOCKS that field so a typo
         could not be corrected, and the session was created before we knew
         the address anyway.

         All three premises died with the three-page rewrite. Page 1 now
         collects the email and writes it to the draft, so the session is
         created knowing it. Page 3 mounts no Contact Details Element, so
         there is no field left to lock.

         WHAT BREAKS WITHOUT IT - measured on the live page 2026-09-26:

           change: canConfirm=false ... email=false billing=false phone=false

         `canConfirm` gates on the session carrying an email. Nothing on
         page 3 supplies one, so it stayed false forever, Place Order stayed
         disabled, and because the gold button has no :disabled styling it
         looked clickable and simply did nothing. No error, no network call,
         no PaymentIntent - the order sat at payment_status 'pending'.

         The three-page checkout could not take a payment at all between
         482a465 and this commit. */
      customer_email: p.email || undefined,

      /* Both, deliberately. client_reference_id is what shows in the Stripe
         dashboard and in exports, so a human reconciling a payment sees the
         order number. metadata.order_id is what the webhook reads, because
         an integer PK cannot be mistyped or reformatted the way a string
         order number can. */
      client_reference_id: String(p.orderNumber || p.orderId),
      metadata: {
        order_id:     String(p.orderId),
        order_number: String(p.orderNumber || ''),
      },

      /* Copied onto the PaymentIntent, so it survives into the payment and
         into any dispute. Session metadata alone does not reach a chargeback
         record, which is exactly when someone needs the order number. */
      payment_intent_data: {
        /* AUTHORISE NOW, CAPTURE WITHIN 48 HOURS.
           The card is held at checkout and captured from the admin once the
           order is accepted. Card authorisations are valid 7 days online, so
           a 48-hour working window sits comfortably inside it.

           Note this restricts the payment methods Stripe will offer: ACH,
           iDEAL and SEPA cannot authorise and capture separately, so Stripe
           filters them out of the form automatically. If those are wanted
           later they need their own immediate-capture path — they cannot
           share a manual-capture session. */
        capture_method: 'manual',

        metadata: {
          order_id:     String(p.orderId),
          order_number: String(p.orderNumber || ''),
        },
        /* What the customer sees on their card statement. A descriptor that
           does not look like the site they bought from is a leading cause of
           "I don't recognise this charge" disputes.

           This is the SUFFIX only. Stripe builds the full descriptor as
           `PREFIX* SUFFIX` from the account's shortened descriptor, and caps
           the WHOLE thing at 22 characters including the asterisk and space.

           Account settings, set 2026-09-26 during activation:
             Statement descriptor (static, non-card)  BVO BATHROOM VANITIES
             Shortened descriptor (card prefix)       BVO

           So a card charge reads: BVO* BATH VANITIES  (18 chars).

           Was 'BVOUTLET', which rendered as "BVO* BVOUTLET" - the brand
           twice and the product never. If the prefix is ever lengthened,
           this must shrink to match: prefix + 2 + suffix <= 22. */
        statement_descriptor_suffix: 'BATH VANITIES',
      },

      return_url: p.returnUrl,
    });

    return { ok: true, clientSecret: session.client_secret, sessionId: session.id };
  } catch (err) {
    /* Stripe errors carry a customer-safe `message` for card problems and an
       internal one for integration bugs. The caller decides what to surface;
       we log the type so a misconfiguration is not mistaken for a decline. */
    console.error('[stripe.createCheckoutSession]', err.type || 'error', err.message);
    return { ok: false, error: err.message, type: err.type };
  }
};

/** Retrieve a session, expanded far enough to record the payment. */
exports.retrieveSession = async (sessionId) => {
  try {
    const session = await client().checkout.sessions.retrieve(sessionId, {
      expand: ['payment_intent', 'payment_intent.latest_charge'],
    });
    return { ok: true, session };
  } catch (err) {
    console.error('[stripe.retrieveSession]', err.message);
    return { ok: false, error: err.message };
  }
};

/**
 * Verify and parse a webhook.
 *
 * MUST be handed the RAW body. Express's json() parser destroys the exact
 * bytes Stripe signed, so the webhook route needs express.raw() mounted
 * BEFORE the global json parser or every event fails signature checks with
 * a misleading "No signatures found matching the expected signature".
 */
exports.constructEvent = (rawBody, signature) => {
  try {
    const event = client().webhooks.constructEvent(
      rawBody, signature, stripeKeys.webhookSecret()
    );
    return { ok: true, event };
  } catch (err) {
    /* Signature failure is the one case we must NOT treat as transient.
       Returning 200 here would tell Stripe the event was handled and it
       would never retry; returning 400 is correct and keeps forged events
       out. */
    console.error('[stripe.constructEvent] signature verification failed:', err.message);
    return { ok: false, error: err.message };
  }
};

/**
 * Pull the fields the orders table wants out of a completed session.
 *
 * Returns amounts in DOLLARS as fixed-2 strings, matching the DECIMAL
 * columns. Everything is null-guarded: a session for a non-card payment
 * method has no card object at all, and reading `.card.last4` off it would
 * throw inside the webhook handler — which Stripe would then retry forever.
 */
exports.paymentDetailsFrom = (session) => {
  const pi     = session.payment_intent || {};
  const charge = pi.latest_charge || {};
  const card   = charge.payment_method_details?.card || {};

  return {
    paymentIntentId: typeof pi === 'string' ? pi : (pi.id || null),
    chargeId:        charge.id || null,
    brand:           card.brand    || null,
    last4:           card.last4    || null,
    /* Stripe's own AVS/CVC equivalents. Different value domain from
       Authorize.net's letter codes — these are 'pass' | 'fail' |
       'unavailable' | 'unchecked'. */
    avsLine1:        card.checks?.address_line1_check      || null,
    avsZip:          card.checks?.address_postal_code_check || null,
    cvcCheck:        card.checks?.cvc_check                || null,
    /* Radar. risk_score is only populated on Radar for Fraud Teams; on Lite
       both are absent and the columns stay null rather than reading zero,
       which would look like a perfect score. */
    riskScore:       charge.outcome?.risk_score ?? null,
    riskLevel:       charge.outcome?.risk_level || null,
    sellerMessage:   charge.outcome?.seller_message || null,

    /* 3DS outcome, recorded as EVIDENCE and nothing more.

       Stripe's own documentation is explicit that a successful 3DS
       authentication does not GUARANTEE a liability shift, so nothing
       built on these three columns may tell staff the order is safe.

       All three are null whenever 3DS was not invoked, which is the
       normal case on a low-risk card under `automatic`. Null therefore
       means "not attempted", never "failed" — a screen that renders the
       absence as a failure will have staff cancelling good orders. */
    tdsResult: card.three_d_secure?.result || null,
    tdsFlow:   card.three_d_secure?.authentication_flow || null,
    tdsEci:    card.three_d_secure?.electronic_commerce_indicator || null,

    /* amount_subtotal is the line items BEFORE discounts and tax, which is
       exactly what orders.subtotal means — so a coupon does not change
       this field, and must not. The discount lives in its own column and
       comes off the total. */
    subtotal: session.amount_subtotal != null
      ? (session.amount_subtotal / 100).toFixed(2) : null,
    tax: session.total_details?.amount_tax != null
      ? (session.total_details.amount_tax / 100).toFixed(2) : null,
    /* amount_total is subtotal − discount + tax: the figure actually
       authorised. */
    total: session.amount_total != null
      ? (session.amount_total / 100).toFixed(2) : null,
    /* What STRIPE thinks came off, so the caller can check it against what
       BVO decided. Not used to set the figure — only to notice a
       disagreement, which would mean the two have diverged. */
    discount: session.total_details?.amount_discount != null
      ? (session.total_details.amount_discount / 100).toFixed(2) : null,
    currency: session.currency || 'usd',
  };
};

/**
 * Who the order is for, and where it physically goes.
 *
 * Kept apart from paymentDetailsFrom() on purpose: that function answers
 * "what happened to the money", this one answers "who and where", and the
 * two have different failure modes. A missing card brand is cosmetic; a
 * missing ship-to address means the freight cannot be booked.
 *
 * Stripe has moved shipping between shapes across API versions —
 * `shipping_details` on older ones, `collected_information.shipping_details`
 * on newer. Both are read rather than picking one, because the wrong guess
 * writes NULL silently and nothing surfaces until someone tries to ship.
 *
 * Falls back to the billing address when no shipping address came back.
 * That is the correct default here: the checkbox defaults to ship-to-billing,
 * and an order with a null destination is useless. `shippingWasCollected`
 * records which of the two it was, so nobody later mistakes a copied
 * address for one the customer actually confirmed.
 */
/**
 * Does the freight go somewhere other than the cardholder's own address?
 *
 * ⚠️ THIS EXISTS BECAUSE shippingFrom() CANNOT ANSWER IT.
 *
 * `shipping_address_collection` was removed from the Checkout Session on
 * 2026-09-26 (it blocked Place Order — spec §9). So Stripe never returns
 * a shipping address, `shipAddr` inside shippingFrom() is ALWAYS null,
 * and its shipBillMismatch returned false on its first line every single
 * time. The flag was structurally dead from that day until 2026-09-28,
 * and nothing said so: it simply read 0 on every order.
 *
 * The comparison was also between the wrong two things. Stripe only ever
 * knows the BILLING address. The DELIVERY address is BVO's — collected on
 * checkout page 1 and written to orders.ship_*. So the pairing that
 * matters exists only in the webhook, after the order row is read.
 *
 * ON LINE1 + POSTAL CODE ONLY. City and state are derivable from a ZIP
 * and add nothing; line2 is an apartment number buyers type in a
 * different place each time and would produce a stream of false
 * positives.
 *
 * RETURNS FALSE, NOT NULL, when there is nothing to compare. An unknown
 * must never read as a mismatch. With billing_address_collection:'auto'
 * Stripe often gives only country + postal code, so a ZIP-only
 * comparison is the common case and is still worth having.
 */
exports.compareShipBill = ({ shipLine1, shipZip, billLine1, billZip } = {}) => {
  const norm = v => String(v || '')
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const zip5 = v => String(v || '').trim().slice(0, 5);

  const sL = norm(shipLine1), bL = norm(billLine1);
  const sZ = zip5(shipZip),   bZ = zip5(billZip);

  /* Street beats ZIP when both sides have one: two different houses can
     share a postcode. */
  if (sL && bL) return sL !== bL;
  /* ZIP-only fallback — the common case under 'auto' billing collection. */
  if (sZ && bZ) return sZ !== bZ;
  return false;   // nothing comparable
};

exports.shippingFrom = (session) => {
  const cd = session.customer_details || {};
  const ci = session.collected_information || {};

  const shipDetails = session.shipping_details
                   || ci.shipping_details
                   || session.shipping
                   || null;

  const shipAddr = shipDetails?.address || null;
  const billAddr = cd.address || {};
  const addr     = shipAddr || billAddr;

  /* One name string, two columns. Split on the LAST space so multi-part
     given names survive: "Mary Anne Fitzgerald-Smith" gives
     "Mary Anne" / "Fitzgerald-Smith". A single word is a first name — a
     mononym is not a surname. */
  const full  = (shipDetails?.name || cd.name || '').trim();
  const cut   = full.lastIndexOf(' ');

  return {
    email:     cd.email || null,
    /* Stripe returns E.164 (+14045551234). Stored as given — reformatting
       for display is the view's job, and the carrier API wants the digits. */
    phone:     cd.phone || null,
    firstName: (cut > 0 ? full.slice(0, cut) : full) || null,
    lastName:  (cut > 0 ? full.slice(cut + 1) : '') || null,

    shipAddress1: addr.line1      || null,
    shipAddress2: addr.line2      || null,
    shipCity:     addr.city       || null,
    shipState:    addr.state      || null,
    shipZip:      addr.postal_code|| null,

    billAddress1: billAddr.line1       || null,
    billCity:     billAddr.city        || null,
    billState:    billAddr.state       || null,
    billZip:      billAddr.postal_code || null,

    shippingWasCollected: !!shipAddr,

    /* Does the freight go somewhere other than the cardholder's own
       address?

       On its own this is NOT fraud — gifts, job sites, second homes and
       contractors buying for a client are all ordinary. It earns its place
       because it is the single strongest correlate of card-not-present
       fraud, and because `billing_address_collection: 'auto'` means Stripe
       often gives us only country + postal code, so AVS is checking less
       than it used to. This flag is what is left.

       Compared on line1 + postal code only. City and state are derivable
       from a ZIP and add nothing; line2 is an apartment number that buyers
       routinely type in a different place each time and would produce a
       stream of false positives.

       Returns FALSE, not null, when there is nothing to compare — no
       shipping was collected, or Stripe withheld the billing line1. An
       unknown must not read as a mismatch, because a mismatch is what
       blocks the Capture button. */
    /* ⚠️ ALWAYS FALSE. Kept only so existing callers do not break.
       shipping_address_collection was removed on 2026-09-26, so shipAddr
       is permanently null and the first line below always returns.
       USE exports.compareShipBill() INSTEAD — it compares BVO's own
       ship-to against Stripe's billing, which is the real question. */
    shipBillMismatch: (() => {
      if (!shipAddr) return false;               // ship-to IS the bill-to
      if (!billAddr.line1 || !addr.line1) return false;  // nothing to compare
      const norm = v => String(v || '')
        .toLowerCase()
        .replace(/[.,#]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const zip = v => String(v || '').replace(/\D/g, '').slice(0, 5);
      return norm(addr.line1) !== norm(billAddr.line1)
          || zip(addr.postal_code) !== zip(billAddr.postal_code);
    })(),
  };
};

/**
 * Capture an authorised payment.
 *
 * Replaces authorizeNetService.captureTransaction. Called from
 * ordersController.capturePayment once the order is accepted.
 *
 * Takes a PaymentIntent id — NOT a Checkout Session id. The two are easy to
 * confuse because the session is what checkout created; capture only works
 * on the PaymentIntent inside it, which is why paymentDetailsFrom() writes
 * `paymentIntentId` to orders.payment_transaction_id rather than the
 * session id.
 *
 * @param {string} paymentIntentId  pi_…
 * @param {number} [amount]         dollars; omit to capture the full hold.
 *                                  A partial capture RELEASES the remainder
 *                                  and cannot be topped up later — there is
 *                                  only one capture per authorisation.
 */
exports.capturePayment = async (paymentIntentId, amount) => {
  try {
    const pi = await client().paymentIntents.capture(paymentIntentId, {
      ...(amount != null ? { amount_to_capture: toCents(amount) } : {}),
    });
    return {
      ok: true,
      status: pi.status,                         // 'succeeded' when captured
      amountCaptured: (pi.amount_received / 100).toFixed(2),
    };
  } catch (err) {
    /* The expiry case deserves its own signal. Once an authorisation lapses
       the PaymentIntent is `canceled` and capture fails permanently — retrying
       will never help, and the admin needs to be told to re-take payment
       rather than shown a generic gateway error. */
    const expired = err.code === 'payment_intent_unexpected_state';
    console.error('[stripe.capturePayment]', err.type || 'error', err.message);
    return { ok: false, error: err.message, expired };
  }
};

/**
 * Cancel an authorisation, releasing the hold without charging.
 *
 * This is the correct action for an order rejected before capture. Using
 * refund() instead would fail — there is no charge to refund until the
 * payment is captured.
 */
exports.cancelAuthorization = async (paymentIntentId) => {
  try {
    const pi = await client().paymentIntents.cancel(paymentIntentId);
    return { ok: true, status: pi.status };
  } catch (err) {
    console.error('[stripe.cancelAuthorization]', err.type || 'error', err.message);
    return { ok: false, error: err.message };
  }
};

/**
 * Refund a payment, whole or partial.
 *
 * Only valid AFTER capture. Before capture, use cancelAuthorization().
 *
 * Deliberately takes a PaymentIntent id rather than a charge id — that is
 * what orders.payment_transaction_id holds, so callers never have to walk
 * the object graph to issue a refund.
 */
exports.refund = async (paymentIntentId, amount, scope) => {
  try {
    /* ⚠️ THE IDEMPOTENCY KEY HAS TO CARRY A CALLER SCOPE, AND THE REASON IS
       A MONEY BUG THAT WAS SITTING IN HERE UNUSED.

       Stripe treats a repeated (payment_intent, amount) pair as a NEW
       refund, so a double-submitted admin form refunds twice. The original
       key was `refund_<pi>_<cents>`, which stops that — and also silently
       stops a SECOND, GENUINE refund of the same amount. Two $100 items
       returned separately off one order: the first refunds, the second
       gets handed back Stripe's cached copy of the first. The admin sees a
       success message and a refund id, the customer is $100 short, and
       nothing anywhere reports an error. The original comment claimed only
       that a DIFFERENT amount still goes through, which is true and was
       not the dangerous half.

       `scope` is a short caller-supplied string that makes the key unique
       per intended refund — a return id, or an order id plus a timestamp
       for an ad-hoc one. Double-submitting ONE form still collides and is
       still deduped, which is the protection worth keeping; two separate
       decisions no longer do.

       Omitting scope keeps the old behaviour rather than throwing, so this
       cannot break a caller that has not been updated. There are none
       today — nothing called this function until 2026-12-14 — but a
       refund path that fails closed on a missing argument would be worse
       than one that merely deduplicates too eagerly. */
    const key = `refund_${paymentIntentId}_${amount != null ? toCents(amount) : 'full'}`
              + (scope ? `_${String(scope).slice(0, 64)}` : '');

    const refund = await client().refunds.create({
      payment_intent: paymentIntentId,
      ...(amount != null ? { amount: toCents(amount) } : {}),
    }, { idempotencyKey: key });

    return {
      ok: true,
      refundId: refund.id,
      status: refund.status,
      /* The amount Stripe actually returned, in dollars — NOT the amount
         asked for. A caller that records its own request figure records
         what it intended; this records what happened. */
      amount: refund.amount / 100,
    };
  } catch (err) {
    console.error('[stripe.refund]', err.type || 'error', err.message);
    /* `charge_already_refunded` and an over-refund both arrive as ordinary
       StripeInvalidRequestError. Passed through verbatim because Stripe's
       own wording ("Charge ch_... has already been refunded.") tells the
       admin more than anything generic this could substitute. */
    return { ok: false, error: err.message, code: err.code || null };
  }
};

exports.TAX_CODE_GOODS    = TAX_CODE_GOODS;
exports.TAX_CODE_SHIPPING = TAX_CODE_SHIPPING;
exports._toCents          = toCents;        // exported for gates
exports._buildLineItems   = buildLineItems; // exported for gates
