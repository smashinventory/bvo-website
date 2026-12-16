#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_coupons.js — discount codes, workstream 3.

   WHAT IT HOLDS

   1. valueFor() EXECUTED, not matched. Every branch of the rule is run at a
      fixed instant against real fixtures (Rule 14). The ENUM-empty-string
      case, the percentage ceiling, the unparseable date, the use limits and
      the three accepted-but-zero outcomes are live assertions, not greps
      for the lines that implement them.

   2. A ZERO-VALUE CODE IS ACCEPTED, NOT REJECTED. The owner ruled on this
      specifically (2026-12-14): a Trade member whose rate already beats the
      code, or a cart of only sale items, is told WHY in words. The gate
      asserts the reason codes and that each carries a customer-facing
      sentence — a reason with no message renders as a blank paragraph,
      which is the same failure as saying nothing.

   3. THE SESSION HOLDS THE CODE, NEVER THE AMOUNT. Executed against a fake
      session: setCode must leave a string and nothing numeric behind. A
      stored amount is a stored price and goes stale the moment the cart
      moves — see the header of couponService.js.

   4. THE COUPON NEVER EXCEEDS THE SUBTOTAL. Asserted as an invariant over
      a sweep of carts and codes, not as a single example: every (cart,
      coupon) pair must leave a payable total >= 0, because a negative line
      in a total is money leaving the business through arithmetic nobody
      looked at.

   5. ONE RESOLVER, NOT TWO. resolveForRequest() must be resolveCode() plus
      "read the session" — the Rule 18 trap is a SECOND CALLER with its own
      copy, and the cart page and the payment page are exactly that pair.
      Checked by executing both against the same stubbed model and
      comparing, not by reading them.

   6. BOTH ORDER-WRITE BRANCHES NAME BOTH COLUMNS. saveInfo has an INSERT
      and an UPDATE arm writing the same row; a money column in one and not
      the other is the 2026-10-19 frozen-subtotal bug with a new column
      name. Likewise createSession's SELECT: an unselected column is
      undefined, not null, and toCents(undefined) is 0 — which would refuse
      every couponed order at payment.

      ⚠️ CHECKS 6 AND 7 ARE SOURCE ASSERTIONS AND THAT IS A KNOWN WEAKNESS.
      The SQL is a template literal inside an async DB call, and no gate
      opens a connection. They read the code's SPELLING, so they agree with
      whatever the text says — including when it is wrong. They are here
      because the failure they catch is expensive and silent, not because
      they are good tests. If that SQL is ever extracted into a pure
      builder the way buildPaymentStatusUpdate was, repoint these to
      EXECUTE it. The mutation harness exercises them accordingly.

   7. THE REDEMPTION IS WRITTEN WHERE THE MONEY IS. After the webhook's
      affectedRows guard, never at the point the code is typed — otherwise
      an abandoned cart consumes a single-use code forever.

   ⚠️ NO DATABASE. Every check is pure computation or a file read, so this
   runs without DB_PASS. gate_orders_visibility died for want of that
   (OPEN_ITEMS #407) and the lesson is cheap to apply.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* Comments stripped before any text search. A phrase matched inside a
   comment is a check that passes because someone DOCUMENTED the rule, not
   because the code does it — found repeatedly across these gates, each time
   by a mutation harness rather than by reading. */
function strip(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

let pass = 0;
const fails = [];
function ok(desc, cond) {
  if (cond) { pass += 1; } else { fails.push(desc); console.log(`  \x1b[31mFAIL\x1b[0m  ${desc}`); }
}
function eq(desc, got, want) {
  ok(`${desc}  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`,
     got === want);
}

/* ⚠️ models/Coupon IS STUBBED INTO THE MODULE CACHE BEFORE couponService IS
   LOADED, and this must stay above the require below.

   couponService requires the model at its top, and the model requires
   config/database, which calls process.exit when DB_PASS is absent. Loading
   the service without this stub does not fail the gate — it kills the
   process with "FATAL: DB_PASS is not set" before a single check runs,
   which reads like an environment problem rather than a gate. That is
   exactly how gate_orders_visibility sat dead (OPEN_ITEMS #407).

   Seeding require.cache is the narrowest fix: the service still gets the
   real couponRules and the real cartPricing, so the ARITHMETIC under test
   is untouched. Only the row lookup — the one part that genuinely needs a
   database — is replaced, and each test sets what it should return. */
const COUPON_PATH = require.resolve('../src/models/Coupon');
const couponStub  = {
  findForRedemption: async () => null,
  recordRedemption:  async () => true,
};
require.cache[COUPON_PATH] = {
  id: COUPON_PATH, filename: COUPON_PATH, loaded: true,
  exports: couponStub, children: [], paths: [],
};

const rules   = require('../src/config/couponRules');
const pricing = require('../src/utils/cartPricing');
const svc     = require('../src/services/couponService');
const R       = rules.REASONS;

/* A fixed instant. Every window assertion is relative to THIS, so the gate
   does not start failing in January because a fixture date went past. */
const NOW = new Date('2026-12-15T12:00:00Z');

/* ── Fixtures ───────────────────────────────────────────────────────────
   A coupon row as MariaDB hands it back: DECIMALs as strings, because
   that is the shape every bug in this family has worn. */
const coupon = (over) => Object.assign({
  id: 1, code: 'SAVE10', status: 'active',
  discount_type: 'percent', discount_value: '10.00',
  min_subtotal: '0.00', max_uses_total: null, max_uses_per_customer: null,
  starts_at: null, ends_at: null, excludes_sale_items: 1,
  campaign_name: null,
}, over || {});

const NO_USAGE = { total: 0, byCustomer: 0 };

/* Real carts, priced by the real pricing module — not hand-built line
   objects. A fixture that invents priceCart's output shape is a test that
   re-implements its subject. */
const item = (over) => Object.assign({
  product_id: 1, name: 'Vanity', price: 1000, qty: 1,
}, over || {});

const price = (items, opts) => pricing.priceCart(items, opts || {});

/* ══ 1. The arithmetic, executed ═══════════════════════════════════════ */
console.log('\n── 1. valueFor(), executed ──');

const plain1000 = price([item({ price: 1000 })]);

eq('10% of a $1000 cart',
   rules.valueFor(coupon(), plain1000, NO_USAGE, NOW).amount, 100);

eq('a flat $75 code',
   rules.valueFor(coupon({ discount_type: 'amount', discount_value: '75.00' }),
                  plain1000, NO_USAGE, NOW).amount, 75);

/* ⚠️ NEVER MORE THAN THE BASE. $200 off a $150 cart takes $150. */
eq('$200 code on a $150 cart is capped at $150',
   rules.valueFor(coupon({ discount_type: 'amount', discount_value: '200.00' }),
                  price([item({ price: 150 })]), NO_USAGE, NOW).amount, 150);

eq('percent 90 clamps to the ' + rules.MAX_COUPON_PCT + '% typo ceiling',
   rules.valueFor(coupon({ discount_value: '90' }), plain1000, NO_USAGE, NOW).amount,
   1000 * rules.MAX_COUPON_PCT / 100);

/* ══ 2. The ENUM hazard and the broken row ═════════════════════════════ */
console.log('\n── 2. rows that must not spend ──');

const refuses = (desc, over, wantReason) => {
  const v = rules.valueFor(coupon(over), plain1000, NO_USAGE, NOW);
  ok(`${desc} -> refused` + (v.ok ? ' (BUT IT APPLIED)' : ''), v.ok === false);
  eq(`${desc} reason`, v.reason, wantReason);
  eq(`${desc} pays nothing`, v.amount, 0);
};

refuses("discount_type '' (MySQL non-strict ENUM)", { discount_type: '' },      R.NOT_ACTIVE);
refuses('discount_type null',                        { discount_type: null },    R.NOT_ACTIVE);
refuses("discount_type 'PERCENT' (wrong case)",      { discount_type: 'PERCENT' }, R.NOT_ACTIVE);
refuses('status paused',                             { status: 'paused' },       R.NOT_ACTIVE);
refuses('status draft',                              { status: 'draft' },        R.NOT_ACTIVE);
refuses("status '' (the same ENUM hazard)",          { status: '' },             R.NOT_ACTIVE);
refuses('discount_value 0',                          { discount_value: '0' },    R.NOT_ACTIVE);
refuses('discount_value negative',                   { discount_value: '-10' },  R.NOT_ACTIVE);

/* ⚠️ INVALID DATE COMPARES FALSE TO EVERYTHING, so a naive `now >= start`
   reads garbage as "not started" while `now <= end` reads the same garbage
   as "still running" — the two disagree and the code is live on one
   surface and dead on another. Fail closed. */
refuses('an unparseable starts_at fails CLOSED', { starts_at: 'not a date' }, R.NOT_ACTIVE);
refuses('an unparseable ends_at fails CLOSED',   { ends_at: 'whenever' },     R.NOT_ACTIVE);

refuses('a window that has not opened', { starts_at: '2027-01-01T00:00:00Z' }, R.NOT_STARTED);
refuses('a window that has closed',     { ends_at:   '2026-01-01T00:00:00Z' }, R.EXPIRED);

/* A window that IS open must still pay — otherwise "fails closed" is just
   "never works", and a vacuous pass. */
eq('a window that is open still pays',
   rules.valueFor(coupon({ starts_at: '2026-12-01T00:00:00Z',
                           ends_at:   '2027-12-01T00:00:00Z' }),
                  plain1000, NO_USAGE, NOW).amount, 100);

/* ══ 3. Use limits ═════════════════════════════════════════════════════ */
console.log('\n── 3. use limits ──');

const atLimit = rules.valueFor(coupon({ max_uses_total: 50 }), plain1000,
                               { total: 50, byCustomer: 0 }, NOW);
eq('total limit reached', atLimit.reason, R.USE_LIMIT_REACHED);

const perCust = rules.valueFor(coupon({ max_uses_per_customer: 1 }), plain1000,
                               { total: 3, byCustomer: 1 }, NOW);
eq('per-customer limit reached', perCust.reason, R.CUSTOMER_LIMIT);

eq('one use below the limit still pays',
   rules.valueFor(coupon({ max_uses_total: 50 }), plain1000,
                  { total: 49, byCustomer: 0 }, NOW).amount, 100);

eq('a null limit is NOT a limit of zero',
   rules.valueFor(coupon({ max_uses_total: null }), plain1000,
                  { total: 9999, byCustomer: 9999 }, NOW).amount, 100);

/* ══ 4. Accepted, but worth nothing — and it says why ══════════════════ */
console.log('\n── 4. accepted-but-zero, with a reason in words ──');

/* The Trade case the owner called out by name. tierPct 10 against a 10%
   code: route A already beat route B, so the code changes nothing. */
const tier10 = price([item({ price: 1000 })], { tierPct: 10 });
const vTier  = rules.valueFor(coupon(), tier10, NO_USAGE, NOW);
eq('tier 10 vs code 10 -> tier was better', vTier.reason, R.TIER_WAS_BETTER);
eq('tier 10 vs code 10 -> nothing comes off', vTier.amount, 0);
ok('tier 10 vs code 10 -> is NOT called invalid',
   vTier.reason !== R.NOT_FOUND);

/* And when the code genuinely beats the tier, the customer gets the
   DIFFERENCE — the cart already has the tier in it. */
const vBeat = rules.valueFor(coupon({ discount_value: '20' }), tier10, NO_USAGE, NOW);
eq('tier 10 vs code 20 -> the extra 10% comes off', vBeat.amount, 100);
eq('tier 10 vs code 20 -> and the swap is recorded', vBeat.tierForgone, 100);

/* A cart of only sale lines. salePct is read from the PRICED line, so this
   is the real sale rule's answer, not a second resolution of its window. */
const saleCart = price([item({
  price: 1000, sale_discount_type: 'percent', sale_discount_value: 20,
  sale_starts_at: null, sale_ends_at: null, sale_label: null,
})], { now: NOW });
const vSale = rules.valueFor(coupon(), saleCart, NO_USAGE, NOW);
eq('a cart of only sale items -> all on sale', vSale.reason, R.ALL_LINES_ON_SALE);
eq('a cart of only sale items -> nothing comes off', vSale.amount, 0);

/* Below the minimum names the gap, in dollars. A bare "not eligible" makes
   the customer guess how much more to add. */
const vMin = rules.valueFor(coupon({ min_subtotal: '1500.00' }), plain1000, NO_USAGE, NOW);
eq('below the minimum', vMin.reason, R.BELOW_MINIMUM);
ok('below the minimum names the shortfall', /\$500\.00/.test(vMin.message || ''));

/* ⚠️ EVERY accepted-but-zero reason must carry a sentence. A reason with no
   message renders as an empty paragraph, which tells the customer exactly
   as much as saying nothing did. */
[R.ALL_LINES_ON_SALE, R.TIER_WAS_BETTER, R.NO_ELIGIBLE_LINES,
 R.NOT_FOUND, R.NOT_ACTIVE, R.NOT_STARTED, R.EXPIRED,
 R.USE_LIMIT_REACHED, R.CUSTOMER_LIMIT].forEach((reason) => {
  const m = rules.MESSAGES[reason];
  ok(`reason '${reason}' has a customer-facing sentence`,
     typeof m === 'string' && m.trim().length > 10);
});

/* ══ 5. Coupon × bundle STACKS, coupon × sale does NOT ═════════════════ */
console.log('\n── 5. the three stacking rules, as decided ──');

/* excludes_sale_items defaults to TRUE: a coupon that forgets to say so
   must not accidentally stack on a markdown. */
const splitDefault = rules.splitBySale(saleCart.lines, undefined);
eq('a coupon with no excludes_sale_items set still excludes sale lines',
   splitDefault.eligible, 0);
eq('and reports WHY it was zero', splitDefault.allOnSale, true);

/* ...but a coupon that explicitly opts in may discount them. */
eq('excludes_sale_items = false lets the code reach sale lines',
   rules.splitBySale(saleCart.lines, false).eligible > 0, true);

/* ══ 6. The invariant: a coupon can never exceed the subtotal ══════════ */
console.log('\n── 6. the invariant, swept ──');

let swept = 0, breaches = 0;
[1, 9.99, 150, 1000, 12345.67].forEach((p) => {
  [1, 3].forEach((qty) => {
    [0, 10, 15, 20].forEach((tierPct) => {
      ['percent', 'amount'].forEach((type) => {
        [1, 10, 60, 90, 200, 99999].forEach((value) => {
          const priced = price([item({ price: p, qty })], { tierPct });
          const v = rules.valueFor(
            coupon({ discount_type: type, discount_value: String(value) }),
            priced, NO_USAGE, NOW);
          swept += 1;
          const off = v.ok ? v.amount : 0;
          /* Both halves matter: never negative, and never more than the
             cart is worth. Either one alone passes vacuously. */
          if (!(off >= 0) || rules._internals.toCents(off) >
                             rules._internals.toCents(priced.subtotal)) {
            breaches += 1;
          }
        });
      });
    });
  });
});
ok(`${swept} cart/coupon pairs swept, none exceeds the subtotal or goes negative`
   + (breaches ? ` — ${breaches} BREACHES` : ''), breaches === 0);
ok('and the sweep is not vacuous (it priced real carts)', swept === 480);

/* ══ 7. The session holds the CODE, never the AMOUNT ═══════════════════ */
console.log('\n── 7. what the session is allowed to remember ──');

const fakeReq = { session: {} };
svc.setCode(fakeReq, '  save10  ');
eq('setCode normalises on the way in', fakeReq.session.couponCode, 'SAVE10');
eq('codeInSession reads it back', svc.codeInSession(fakeReq), 'SAVE10');

const stored = Object.keys(fakeReq.session);
ok('the session gained exactly one key', stored.length === 1);
ok('and nothing numeric was stored alongside it',
   Object.values(fakeReq.session).every(v => typeof v !== 'number'));

svc.clearCode(fakeReq);
eq('clearCode empties it', svc.codeInSession(fakeReq), '');

/* ══ 8. ONE RESOLVER — executed, not read ══════════════════════════════
   The Rule 18 trap is not a test that re-implements its subject; it is a
   SECOND CALLER with its own copy. The cart page and the payment page are
   exactly that pair, so the two entry points are run against the same
   stubbed model and their answers compared. */
console.log('\n── 8. one resolver, two entry points ──');

const Coupon = couponStub;
Coupon.findForRedemption = async () => ({ coupon: coupon(), usage: NO_USAGE });

(async () => {
  const viaSession = await svc.resolveForRequest(
    { session: { couponCode: 'SAVE10', customerId: 7 } }, plain1000, NOW);
  const viaOrder   = await svc.resolveCode('SAVE10', 7, plain1000, NOW);

  eq('the session path applies', viaSession.applied, true);
  eq('the order path applies',   viaOrder.applied,   true);
  eq('and both produce the SAME amount', viaSession.amount, viaOrder.amount);
  eq('and the same reason',              viaSession.reason, viaOrder.reason);

  /* A code that is not in the session must resolve to nothing rather than
     throwing — the cart page renders this on every load. */
  const none = await svc.resolveForRequest({ session: {} }, plain1000, NOW);
  eq('no code in session -> applied false', none.applied, false);
  eq('no code in session -> amount 0',      none.amount,  0);
  eq('no code in session -> code null',     none.code,    null);

  /* ⚠️ THE READ PATH CLEARS A DEAD CODE. Executed, because the comment in
     apply() claiming this happens was true only of apply() — and a code
     put in the session by a FAILED lookup never goes through apply()
     again. It then re-explains itself on every page load forever. Seen
     live 2026-12-16. */
  Coupon.findForRedemption = async () => null;      // the code does not exist
  const wedged = { session: { couponCode: 'GHOSTCODE' } };
  const ghost  = await svc.resolveForRequest(wedged, plain1000, NOW);
  eq('a dead code still reports NOT_FOUND once', ghost.reason, R.NOT_FOUND);
  eq('...and is cleared from the session by the read itself',
     svc.codeInSession(wedged), '');
  const ghost2 = await svc.resolveForRequest(wedged, plain1000, NOW);
  eq('so the next page load says nothing at all', ghost2.message, null);

  /* ⚠️ NEVER THROWS. A database hiccup while looking up a coupon must not
     take down the cart page or block a checkout: the customer pays full
     price, which is wrong in the safe direction. */
  Coupon.findForRedemption = async () => { throw new Error('db is down'); };
  const broke = await svc.resolveCode('SAVE10', 7, plain1000, NOW);
  eq('a DB failure resolves to no coupon rather than throwing', broke.amount, 0);
  eq('and does not claim to be applied', broke.applied, false);

  /* recordIfAny must refuse to write a redemption for nothing — a row
     claiming a $0 redemption inflates a use count against a code that
     never actually spent.
   *
   * ⚠️ THE STUB MUST SUCCEED HERE, and that is the whole point. With the
   * lookup returning null, recordIfAny returns false whatever its guard
   * says, so the assertion passed because the FIXTURE refused, not because
   * the code did — a vacuous pass. The mutation harness found it: relaxing
   * the guard to `if (!norm) return false` was MISSED. So the lookup is
   * made to succeed and the write made to report true, leaving the amount
   * guard as the only thing that can still return false. */
  Coupon.findForRedemption = async () => ({ coupon: coupon(), usage: NO_USAGE });
  Coupon.recordRedemption  = async () => true;

  eq('a real redemption writes (the fixture is not what refuses)',
     await svc.recordIfAny({ orderId: 1, code: 'SAVE10', amount: 100 }), true);
  eq('recordIfAny refuses an empty code',
     await svc.recordIfAny({ orderId: 1, code: '', amount: 10 }), false);
  eq('recordIfAny refuses a zero amount',
     await svc.recordIfAny({ orderId: 1, code: 'SAVE10', amount: 0 }), false);
  eq('recordIfAny refuses a negative amount',
     await svc.recordIfAny({ orderId: 1, code: 'SAVE10', amount: -5 }), false);

  /* Back to the inert default, so nothing below accidentally depends on
     the throwing stub still being installed. */
  Coupon.findForRedemption = async () => null;

  /* ══ 9. The wiring — SOURCE ASSERTIONS, see the header ═══════════════ */
  console.log('\n── 9. the order write and the payment re-check ──');

  const checkout = strip(read('src/controllers/checkoutController.js'));

  /* Both arms of saveInfo write the same row. A money column in one and not
     the other is the 2026-10-19 frozen-subtotal bug with a new name. */
  const updateArm = /UPDATE orders\s+SET[\s\S]{0,400}?coupon_code\s*=\s*\?[\s\S]{0,120}?coupon_discount\s*=\s*\?/;
  ok('the UPDATE arm writes coupon_code AND coupon_discount',
     updateArm.test(checkout));
  ok('the INSERT arm names coupon_code AND coupon_discount',
     /INSERT INTO orders[\s\S]{0,400}?coupon_code,\s*coupon_discount/.test(checkout));

  /* An unselected column is UNDEFINED, not null, and toCents(undefined) is
     0 — which would refuse every couponed order at payment. */
  ok("createSession's SELECT reads BOTH coupon columns",
     /SELECT[\s\S]{0,900}?coupon_code,\s*coupon_discount[\s\S]{0,400}?FROM orders/.test(checkout));
  ok('...and customer_id, which the re-resolve needs',
     /SELECT[\s\S]{0,900}?customer_id[\s\S]{0,400}?FROM orders/.test(checkout));

  /* The re-check must exist and must refuse, not adjust. */
  ok('createSession re-resolves the ORDER\'s code, not the session\'s',
     /resolveCode\(\s*order\.coupon_code/.test(checkout));
  ok('a coupon disagreement returns 409 rather than charging',
     /coupon drift[\s\S]{0,400}?status\(409\)/.test(checkout));
  ok('a coupon covering the whole order is refused, not charged as $0',
     /toCents\(payable\)\s*<=\s*0[\s\S]{0,400}?status\(409\)/.test(checkout));

  /* The redemption is written where the money is. */
  ok('the redemption is recorded AFTER the webhook affectedRows guard',
     checkout.indexOf('recordIfAny') >
     checkout.indexOf('upd.affectedRows === 0'));
  ok('...and inside the webhook, not at the point the code is typed',
     /handleSessionCompleted[\s\S]*recordIfAny/.test(checkout));

  /* orders.subtotal must stay PRE-coupon. Every existing reader of it —
     the drift guard, the KPI reports, the refund maths — means "what the
     goods came to". The coupon comes off the TOTAL. */
  ok('the order total is subtotal minus the coupon',
     /payable\s*=\s*Math\.round\(\(\s*subtotal\s*-\s*couponOff\s*\)/.test(checkout));

  /* ⚠️ AND THE TWO COLUMNS MUST BE WRITTEN FROM DIFFERENT EXPRESSIONS.
     The check above only proves `payable` was COMPUTED; it says nothing
     about which column each value lands in. The mutation harness proved
     that: swapping the subtotal parameter to payable.toFixed(2) — which
     redefines orders.subtotal as post-coupon and breaks the drift guard,
     the KPI reports and the refund maths at once — was MISSED, because
     `payable` was still being computed exactly as asserted.

     Both arms are checked. subtotal.toFixed(2) must be the value bound to
     the subtotal column and payable.toFixed(2) the one bound to total; a
     row writing the same figure to both has lost the distinction. */
  const moneyArgs = checkout.match(/subtotal\.toFixed\(2\),\s*0,\s*payable\.toFixed\(2\)/g) || [];
  ok('both order-write arms bind subtotal and total to DIFFERENT figures'
     + ` (found ${moneyArgs.length}, want 2)`,
     moneyArgs.length === 2);
  ok('neither arm writes the couponed figure into orders.subtotal',
     !/payable\.toFixed\(2\),\s*0,\s*payable\.toFixed\(2\)/.test(checkout));

  /* ══ 10. Stripe is handed a figure, never asked to decide one ════════ */
  console.log('\n── 10. the charge ──');

  const stripeSrc = strip(read('src/services/stripeService.js'));
  ok('the session carries a discount built from the caller\'s figure',
     /amount_off:\s*couponOff/.test(stripeSrc));
  ok('...keyed for idempotency, so a 3DS retry does not litter coupons',
     /idempotencyKey:\s*`bvo_coupon_\$\{p\.orderId\}_\$\{couponOff\}`/.test(stripeSrc));
  ok('the discount is OMITTED entirely when there is none',
     /discounts\s*\?\s*\{\s*discounts\s*\}\s*:\s*\{\}/.test(stripeSrc));
  ok('and Stripe\'s own view of the discount is read back for comparison',
     /amount_discount/.test(stripeSrc));

  /* ══ 11. The field, and where it is NOT ══════════════════════════════ */
  console.log('\n── 11. the surfaces ──');

  const partial  = read('views/partials/coupon-field.ejs');
  const cartEjs  = read('views/pages/cart.ejs');
  const infoEjs  = read('views/pages/checkout-info.ejs');
  const delivEjs = read('views/pages/checkout-delivery.ejs');
  const payEjs   = read('views/pages/checkout-payment.ejs');

  /* ONE copy of the apply/remove behaviour, included twice. */
  ok('the apply handler lives in the partial', /couponApply/.test(partial));
  ok('cart.ejs includes it rather than carrying its own copy',
     /include\(['"]\.\.\/partials\/coupon-field['"]\)/.test(cartEjs)
     && !/addEventListener\(['"]click['"], apply\)/.test(cartEjs));
  ok('checkout-info.ejs includes the same partial',
     /include\(['"]\.\.\/partials\/coupon-field['"]\)/.test(infoEjs));

  /* ⚠️ NO ENTRY FIELD ON PAGES 2 AND 3. The order is priced by then and
     page 3 has a live Stripe session; changing the money underneath one is
     how a buyer reaches "your order total changed" with no way out. */
  ok('checkout-delivery has NO coupon entry field',
     !/couponApply/.test(delivEjs));
  ok('checkout-payment has NO coupon entry field',
     !/couponApply/.test(payEjs));

  /* ...but both must still SHOW an applied code, or the buyer loses sight
     of a discount they are relying on. */
  ok('checkout-delivery shows an applied code', /co-sum-coupon/.test(delivEjs));
  ok('checkout-payment shows an applied code',  /co-sum-coupon/.test(payEjs));

  /* No arithmetic in a template: a subtraction written there is a second
     opinion about the price. Each page prints the controller's figure. */
  [['checkout-info', infoEjs], ['checkout-delivery', delivEjs]].forEach(([name, src]) => {
    ok(`${name} prints payableTotal rather than subtracting in the template`,
       /payableTotal/.test(src));
  });

  /* The CSS must be where these pages actually load it from. site3.css is
     loaded CONDITIONALLY and never on checkout — a rule written there would
     look perfect in the repo and do nothing in a browser. */
  const siteCss   = read('public/css/site.css');
  const bundleCss = read('public/css/site-bundle.css');
  const site3Css  = read('public/css/site3.css');
  ok('coupon CSS is in the globally-loaded bundle', /co-sum-coupon/.test(bundleCss));
  ok('coupon CSS is in its source site.css too',    /co-sum-coupon/.test(siteCss));

  /* ⚠️ THE [hidden] RESET, AND WHY IT IS A GATE AND NOT A STYLE NICETY.
   *
     .co-sum-row sets display:flex, and an author display rule beats the UA
     stylesheet's [hidden]{display:none}. Without an explicit reset the
     hidden attribute on the coupon row is INERT, and the payment page
     shows a live "Code -$0.00" to every customer who has no coupon. That
     shipped and was caught on the live site 2026-12-16 by looking at the
     rendered pixels — the page TEXT read identically either way, because
     text extraction includes hidden nodes. A gate that read the markup
     would have missed it too; this one reads the CSS that decides it.
   *
     Three sibling cases already exist (.gallery-lightbox[hidden],
     .fm-arrow[hidden], .bb-topopts-row[hidden]), so this is a recurring
     trap in this codebase rather than a one-off. */
  ok('the coupon row has an explicit [hidden] reset, or its display:flex wins',
     /\.co-sum-coupon\[hidden\]\s*\{[^}]*display\s*:\s*none/.test(bundleCss));
  ok('...and the same reset is in site.css',
     /\.co-sum-coupon\[hidden\]\s*\{[^}]*display\s*:\s*none/.test(siteCss));

  /* ⚠️ THIS CHECK WAS WRONG AND IS NARROWED. It used to assert that NO
     coupon CSS appears in site3.css, carried over from the MegaSale rule
     that card styles must not live there because site3 is not loaded on
     collections or products. But site3.css IS loaded on checkout — it is
     where .co-sum-row itself lives — so the blanket claim was false and
     would have blocked putting a checkout rule beside its siblings.
   *
     What actually matters is the CART classes: the cart page is styled
     from the global pair, so a .cart-coupon rule in site3 would not reach
     it. That, and only that, is asserted now. */
  ok('cart coupon CSS is NOT in the conditionally-loaded site3.css',
     !/cart-coupon/.test(site3Css));

  /* ══ Result ════════════════════════════════════════════════════════ */
  console.log(`\n${pass} checks passed, ${fails.length} failed.`);
  if (fails.length) {
    console.log('\x1b[31mRED.\x1b[0m The coupon rule is not behaving as specified.');
    process.exit(1);
  }
  console.log('\x1b[32mGREEN.\x1b[0m One resolver, one figure, and a zero-value code says why.');
})().catch((err) => {
  /* A throw here is a RED, not a crash to be shrugged at: the gate asserts
     that nothing in this path throws. */
  console.log('  \x1b[31mFAIL\x1b[0m  the gate itself threw: ' + err.message);
  console.log('\x1b[31mRED.\x1b[0m');
  process.exit(1);
});
