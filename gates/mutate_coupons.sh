#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════
# mutate_coupons.sh — does gate_coupons actually HOLD anything?
#
# A green gate proves nothing until a broken tree makes it red. Each case
# below breaks the coupon rule in one specific way and asserts the gate
# notices. The last few break NOTHING and assert it stays green, because a
# gate that fails on any edit at all is just noise.
#
# ⚠️ NEVER TOUCHES THE REAL TREE. Every case runs in a fresh temp copy with
# node_modules symlinked — if node_modules is missing the require() crashes,
# and a crash exits non-zero, which READS AS A CAUGHT MUTATION. That false
# pass is the reason the baseline below is checked first.
#
# ⚠️ PORTABLE. This machine is macOS: BSD sed, no `timeout`, no md5sum, and
# \b \w \s \+ \? \| are GNU-only and FAIL SILENTLY here. CONSTRAINTS §27 has
# the full table; it was written after a `\b` in this harness's sibling
# renamed a variable's uses but not its declaration, crashed the gate, and
# reported a FALSE ALARM against correct code. Word-boundary work goes
# through perl.
# ════════════════════════════════════════════════════════════════════════
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0; FAIL=0

sedi() {
  if sed --version >/dev/null 2>&1; then command sed -i "$@"
  else command sed -i '' "$@"; fi
}

# ⚠️ A HASH, NOT A BYTE COUNT. An equal-length substitution — `> 0` becoming
# `> ?` — slips through a `wc -c` comparison as "changed nothing" while
# having in fact changed the file, turning the guard against a dead mutator
# into a dead guard. Content, not size.
hashf() {
  if command -v md5sum >/dev/null 2>&1; then md5sum < "$1" | cut -d' ' -f1
  elif command -v md5 >/dev/null 2>&1; then md5 -q "$1"
  else cksum < "$1" | cut -d' ' -f1
  fi
}

# ⚠️ EVERY FILE A MUTATOR TOUCHES MUST BE IN THIS LIST. The vacuity guard
# compares this hash before and after; a file missing from the list looks
# unchanged however hard a mutator edits it, and the mutation is reported as
# "?? CHANGED NOTHING" against a mutator that worked perfectly.
treehash() {
  for f in src/config/couponRules.js src/services/couponService.js \
           src/models/Coupon.js src/utils/cartPricing.js \
           src/controllers/checkoutController.js \
           src/controllers/cartController.js \
           src/services/stripeService.js \
           views/partials/coupon-field.ejs views/pages/cart.ejs \
           views/pages/checkout-info.ejs views/pages/checkout-delivery.ejs \
           views/pages/checkout-payment.ejs \
           public/css/site-bundle.css public/css/site.css public/css/site3.css; do
    [ -f "$1/$f" ] && hashf "$1/$f"
  done | hashf /dev/stdin 2>/dev/null || true
}

newtree() {
  T="$(mktemp -d)/bvo"
  mkdir -p "$T"
  # ⚠️ views AND public/css ARE COPIED because gate_coupons §11 reads the
  # templates and the stylesheets. Without them the gate throws ENOENT, a
  # throw exits non-zero, and non-zero reads as "mutation caught" — every
  # expect_red would pass for the wrong reason while the must-stay-GREEN
  # cases failed. That exact failure hit the sale harness on 2026-12-14.
  for d in src gates migrations views; do cp -R "$SRC/$d" "$T/$d"; done
  mkdir -p "$T/public"
  cp -R "$SRC/public/css" "$T/public/css"
  ln -s "$SRC/node_modules" "$T/node_modules"
  echo "$T"
}

rungate() {
  if (cd "$1" && node gates/gate_coupons.js >/tmp/mut_coupons.txt 2>&1); then
    echo GREEN
  else
    echo RED
  fi
}

expect_red() {
  local name="$1"; shift
  local T; T="$(newtree)"
  local before after
  before="$(treehash "$T")"
  "$@" "$T"
  after="$(treehash "$T")"
  if [ "$before" = "$after" ]; then
    printf '  \033[33m?? \033[0m %-54s MUTATION CHANGED NOTHING — fix the mutator\n' "$name"
    FAIL=$((FAIL+1)); rm -rf "$(dirname "$T")"; return
  fi
  if [ "$(rungate "$T")" = "RED" ]; then
    printf '  \033[32mcaught\033[0m   %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mMISSED\033[0m   %s\n' "$name"; FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

expect_green() {
  local name="$1"; shift
  local T; T="$(newtree)"
  "$@" "$T"
  if [ "$(rungate "$T")" = "GREEN" ]; then
    printf '  \033[32mok\033[0m       %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mFALSE ALARM\033[0m %s\n' "$name"
    sed -n '1,14p' /tmp/mut_coupons.txt | sed 's/^/             /'
    FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

# ── baseline ────────────────────────────────────────────────────────────
echo "── baseline ──"
B="$(newtree)"
if [ "$(rungate "$B")" != "GREEN" ]; then
  echo "  ✘ THE UNMUTATED COPY IS ALREADY RED. Every 'caught' below would be"
  echo "    a lie. Fix this first:"
  sed -n '1,25p' /tmp/mut_coupons.txt | sed 's/^/      /'
  rm -rf "$(dirname "$B")"; exit 1
fi
echo "  ✔ clean copy is GREEN — mutations below mean something"
rm -rf "$(dirname "$B")"

# ── the arithmetic ──────────────────────────────────────────────────────
echo
echo "── the arithmetic ──"

m_uncap_face_value() {
  # The clamp to the eligible base removed: a $200 code on a $150 cart
  # would take $200 and hand $50 back to the customer.
  sedi 's/return Math\.min(Math\.round(off \* 100) \/ 100, Math\.round(base \* 100) \/ 100);/return Math.round(off * 100) \/ 100;/' \
       "$1/src/config/couponRules.js"
}
expect_red "the coupon may exceed the cart — money leaves the business" m_uncap_face_value

m_drop_pct_ceiling() {
  # The typo guard removed. A '90' typed into discount_value becomes a 90%
  # discount rather than being clamped.
  sedi 's/off = base \* (Math\.min(v, MAX_COUPON_PCT) \/ 100);/off = base * (v \/ 100);/' \
       "$1/src/config/couponRules.js"
}
expect_red "the percentage ceiling removed — a typo becomes a giveaway" m_drop_pct_ceiling

m_coupon_stacks_on_tier() {
  # The owner's decision inverted: coupon and tier STACK instead of
  # better-of-the-two. A Platinum member gets both.
  sedi 's/const amount = Math\.round((couponValue - tierDiscount) \* 100) \/ 100;/const amount = Math.round(couponValue * 100) \/ 100;/' \
       "$1/src/config/couponRules.js"
}
expect_red "coupon STACKS on the tier instead of best-one-wins" m_coupon_stacks_on_tier

m_coupon_stacks_on_sale() {
  # excludes_sale_items defaults the wrong way: a coupon that does not say
  # so would stack on a markdown.
  sedi 's/const exclude = excludeSale !== false;/const exclude = excludeSale === true;/' \
       "$1/src/config/couponRules.js"
}
expect_red "sale exclusion defaults OFF — codes stack on markdowns" m_coupon_stacks_on_sale

# ── the ENUM hazard and the clock ───────────────────────────────────────
echo
echo "── rows that must not spend ──"

m_truthy_type() {
  # The allow-list replaced with truthiness — the recurring defect in this
  # codebase. An out-of-range ENUM read back as '' is falsy so this one
  # survives, but any other junk string would now spend.
  sedi 's/if (!ALLOWED_TYPES\.has(coupon\.discount_type)) {/if (!coupon.discount_type) {/' \
       "$1/src/config/couponRules.js"
}
expect_red "the type allow-list replaced with truthiness" m_truthy_type

m_truthy_status() {
  sedi 's/if (!SPENDABLE\.has(coupon\.status)) return { ok: false, reason: REASONS\.NOT_ACTIVE };/if (coupon.status === "expired") return { ok: false, reason: REASONS.NOT_ACTIVE };/' \
       "$1/src/config/couponRules.js"
}
expect_red "a paused or draft coupon becomes spendable" m_truthy_status

m_bad_date_opens_window() {
  # The fail-closed guard on an unparseable starts_at removed. Invalid Date
  # compares false to everything, so `t < s` is false and the window reads
  # as OPEN.
  perl -0pi -e 's/\Qif (!Number.isFinite(s)) return { ok: false, reason: REASONS.NOT_ACTIVE };\E\n//' \
       "$1/src/config/couponRules.js"
}
expect_red "an unparseable starts_at fails OPEN instead of closed" m_bad_date_opens_window

m_ignore_use_limit() {
  sedi 's/if (Number\.isFinite(maxTotal) \&\& maxTotal > 0 \&\& num(u\.total) >= maxTotal) {/if (false) {/' \
       "$1/src/config/couponRules.js"
}
expect_red "the total use limit is not enforced" m_ignore_use_limit

m_ignore_customer_limit() {
  sedi 's/if (Number\.isFinite(maxPer) \&\& maxPer > 0 \&\& num(u\.byCustomer) >= maxPer) {/if (false) {/' \
       "$1/src/config/couponRules.js"
}
expect_red "the per-customer limit is not enforced" m_ignore_customer_limit

# ── the honest explanation ──────────────────────────────────────────────
echo
echo "── a valid code is never called invalid ──"

m_tier_case_says_invalid() {
  # The owner ruled this out by name: telling a Trade member their working
  # code is "invalid" is untrue and generates a phone call.
  sedi 's/return { ok: false, reason: REASONS\.TIER_WAS_BETTER,/return { ok: false, reason: REASONS.NOT_FOUND,/' \
       "$1/src/config/couponRules.js"
}
expect_red "the tier-was-better case reports NOT_FOUND" m_tier_case_says_invalid

m_blank_message() {
  # A reason with no sentence renders as an empty paragraph — which tells
  # the customer exactly as much as saying nothing did.
  sedi "s/\[REASONS.TIER_WAS_BETTER\]:   'Your code is valid, but your account pricing already saves you more than this code would.',/[REASONS.TIER_WAS_BETTER]: '',/" \
       "$1/src/config/couponRules.js"
}
expect_red "an accepted-but-zero reason loses its sentence" m_blank_message

m_minimum_hides_the_gap() {
  sedi "s/message: \`Add \\\$\${(minSub - num(p\.subtotal))\.toFixed(2)} more to use this code\.\`,/message: 'Not eligible.',/" \
       "$1/src/config/couponRules.js"
}
expect_red "below-minimum stops naming the shortfall" m_minimum_hides_the_gap

# ── the session ─────────────────────────────────────────────────────────
echo
echo "── what the session remembers ──"

m_session_holds_amount() {
  # The failure the service header warns about: a stored amount is a stored
  # price and goes stale the moment the cart moves.
  perl -0pi -e 's/\Qif (req && req.session) req.session.couponCode = rules.normalize(code) || null;\E/if (req \&\& req.session) { req.session.couponCode = rules.normalize(code) || null; req.session.couponAmount = 0; }/' \
       "$1/src/services/couponService.js"
}
expect_red "the session starts holding an amount as well as the code" m_session_holds_amount

m_no_normalize() {
  # "save10 " pasted with a trailing space no longer matches "SAVE10", and
  # the customer is told their code does not exist.
  sedi 's/return String(code == null ? .. : code)\.trim()\.toUpperCase();/return String(code == null ? "" : code);/' \
       "$1/src/config/couponRules.js"
}
expect_red "codes are no longer trimmed and uppercased" m_no_normalize

m_resolver_throws() {
  # A DB hiccup must not take down the cart page or block a checkout.
  perl -0pi -e 's/\Qconsole.error('"'"'[couponService.resolveCode]'"'"', norm, err.message);\E\n(\s*)\Qreturn { ...NONE };\E/console.error("[couponService.resolveCode]", norm, err.message);\n$1throw err;/' \
       "$1/src/services/couponService.js"
}
expect_red "a DB failure now throws into the cart page" m_resolver_throws

m_record_zero() {
  # A row claiming a $0 redemption inflates a use count against a code that
  # never actually spent.
  sedi 's/if (!norm || !(Number(amount) > 0)) return false;/if (!norm) return false;/' \
       "$1/src/services/couponService.js"
}
expect_red "a zero-value redemption gets written to the ledger" m_record_zero

m_second_resolver() {
  # The Rule 18 trap: not a test that re-implements its subject, but a
  # SECOND CALLER with its own copy. resolveForRequest stops delegating.
  # ⚠️ REPOINTED 2026-12-16. resolveForRequest gained the NOT_FOUND
  # self-heal, which moved the line this used to match — so it silently
  # edited nothing and the vacuity guard said so. Match the delegation
  # itself, which is the thing under test, rather than its surroundings.
  perl -0pi -e 's/\Qconst state = await resolveCode(code, customerId, priced, now);\E/const state = { ...NONE, code, applied: true, amount: 1 };/' \
       "$1/src/services/couponService.js"
}
expect_red "the session path stops delegating to the one resolver" m_second_resolver

# ── the order write and the charge ──────────────────────────────────────
echo
echo "── the order write and the charge ──"

m_drop_update_arm() {
  # The 2026-10-19 frozen-subtotal bug with a new column name: the INSERT
  # keeps the coupon, the UPDATE arm forgets it, and every repeat trip
  # through page 1 silently drops the discount.
  perl -0pi -e 's/\Q                coupon_code = ?, coupon_discount = ?\E\n//' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "the UPDATE arm stops writing the coupon columns" m_drop_update_arm

m_unselect_coupon_discount() {
  # An unselected column is UNDEFINED, not null, and toCents(undefined) is
  # 0 — so the re-check compares the live coupon against 0 and refuses
  # every couponed order at payment.
  sedi 's/            coupon_code, coupon_discount,/            coupon_code,/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "createSession stops selecting coupon_discount" m_unselect_coupon_discount

m_trust_the_session_at_payment() {
  # The session is the buyer's side of the conversation and may have moved
  # on. What priced the order is orders.coupon_code.
  sedi 's/      order\.coupon_code, order\.customer_id, pricedNow, new Date());/      req.session.couponCode, order.customer_id, pricedNow, new Date());/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "payment re-resolves the SESSION's code, not the order's" m_trust_the_session_at_payment

m_drift_adjusts_instead_of_refusing() {
  # Charging the live figure instead of refusing means charging something
  # the buyer has not seen.
  perl -0pi -e 's/\Qreturn res.status(409).json({\E\n(\s*)\Qok: false,\E\n(\s*)\Qerror: '"'"'Your discount code is no longer valid for this order. '"'"'\E/storedOff = liveOff; if (false) return res.status(500).json({\n$1ok: false,\n$2error: "x"/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "a coupon drift adjusts the charge instead of refusing it" m_drift_adjusts_instead_of_refusing

m_zero_order_reaches_stripe() {
  sedi 's/  if (pricing\.toCents(payable) <= 0) {/  if (false) {/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "a 100%-off order is sent to Stripe as a \$0 charge" m_zero_order_reaches_stripe

m_subtotal_absorbs_the_coupon() {
  # orders.subtotal must stay PRE-coupon: the drift guard, the KPI reports
  # and the refund maths all read it as "what the goods came to".
  sedi 's/         subtotal\.toFixed(2), 0, payable\.toFixed(2),/         payable.toFixed(2), 0, payable.toFixed(2),/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "orders.subtotal is redefined to mean post-coupon" m_subtotal_absorbs_the_coupon

m_redemption_before_the_guard() {
  # Recorded at the point the code is typed rather than where the money is,
  # so an abandoned cart consumes a single-use code forever.
  perl -0pi -e 's/\Qexports.applyCoupon\E/exports.applyCoupon_recordIfAny_moved/' \
       "$1/src/controllers/cartController.js"
  perl -0pi -e 's/\Qawait couponService.recordIfAny({\E/await 0; await couponService.notRecorded({/' \
       "$1/src/controllers/checkoutController.js"
}
expect_red "the redemption is no longer recorded in the webhook" m_redemption_before_the_guard

m_stripe_decides_the_amount() {
  # This service must be handed a figure, never form its own opinion — two
  # opinions about a discount is how the cart and the charge diverge.
  sedi 's/        amount_off: couponOff,/        percent_off: 10,/' \
       "$1/src/services/stripeService.js"
}
expect_red "stripeService invents its own discount" m_stripe_decides_the_amount

m_drop_idempotency_key() {
  # Without it, every 3DS retry leaves another Coupon object in the account.
  #
  # ⚠️ sed, NOT perl \Q...\E. Perl interpolates variables in a regex BEFORE
  # quotemeta is applied, so a \Q block containing `${p.orderId}` is read as
  # a perl variable rather than as literal text — the pattern never matches
  # and the mutator silently edits nothing. It reported "?? CHANGED NOTHING"
  # against what looked like a correct mutator until the vacuity guard said
  # so. \Q is safe only over text with no $ or @ in it.
  sedi 's/idempotencyKey: `bvo_coupon_/idempotencyKeyTYPO: `bvo_coupon_/' \
       "$1/src/services/stripeService.js"
}
expect_red "the Stripe coupon loses its idempotency key" m_drop_idempotency_key

# ── the surfaces ────────────────────────────────────────────────────────
echo
echo "── the surfaces ──"

m_field_on_the_payment_page() {
  # Changing the money underneath a live Stripe session is how a buyer
  # reaches "your order total changed" with no way out.
  perl -0pi -e 's/\Q<h2 class="checkout-card-title">Order Summary<\/h2>\E/<h2 class="checkout-card-title">Order Summary<\/h2>\n        <button type="button" data-act="couponApply">Apply<\/button>/' \
       "$1/views/pages/checkout-payment.ejs"
}
expect_red "an entry field appears on the payment page" m_field_on_the_payment_page

m_second_copy_of_the_handler() {
  # cart.ejs stops including the partial and grows its own copy — the
  # second one is the one that silently stops matching the first.
  perl -0pi -e "s/\Q<%- include('..\/partials\/coupon-field') %>\E/<script>applyBtn.addEventListener('click', apply);<\/script>/" \
       "$1/views/pages/cart.ejs"
}
expect_red "cart.ejs grows its own copy of the apply handler" m_second_copy_of_the_handler

m_delivery_hides_the_code() {
  # A buyer who loses sight of the discount they are relying on has no way
  # to tell whether it survived.
  sedi 's/co-sum-row co-sum-coupon/co-sum-row co-sum-hidden/' \
       "$1/views/pages/checkout-delivery.ejs"
}
expect_red "the delivery page stops showing an applied code" m_delivery_hides_the_code

m_drop_hidden_reset() {
  # The live bug of 2026-12-16: without this reset .co-sum-row's display:flex
  # beats the UA [hidden]{display:none} and every customer without a coupon
  # sees "Code -$0.00" on the payment page.
  perl -0pi -e 's/\Q.co-sum-coupon[hidden]{display:none}\E//' \
       "$1/public/css/site-bundle.css"
}
expect_red "the [hidden] reset removed — a \$0.00 coupon row goes live" m_drop_hidden_reset

m_session_keeps_dead_code() {
  # Stop clearing a NOT_FOUND code on the READ path. A code wedged in the
  # session by a failed lookup then re-explains itself on every page load
  # for the rest of the visit, with no control to clear it.
  perl -0pi -e 's/\Qif (state.reason === rules.REASONS.NOT_FOUND) clearCode(req);\E//' \
       "$1/src/services/couponService.js"
}
expect_red "a dead code is never cleared on the render path" m_session_keeps_dead_code

m_css_into_site3() {
  # ⚠️ REPOINTED 2026-12-16, and the reason is the finding. This used to
  # move .co-sum-coupon into site3.css and expect a RED. That expectation
  # was built on a false belief — site3.css IS loaded on checkout, it is
  # where .co-sum-row itself lives — so the gate's blanket "no coupon CSS
  # in site3" assertion was wrong and has been narrowed. With the
  # assertion corrected this mutator stopped being caught, which is the
  # harness doing its job: it flagged that a check had been removed.
  #
  # The real rule is about the CART, which is styled from the global pair,
  # so a .cart-coupon rule parked in site3 would never reach it.
  sedi 's/^\.cart-coupon-row{display:flex;gap:\.45rem}$//' "$1/public/css/site-bundle.css"
  printf '\n.cart-coupon-row{display:flex;gap:.45rem}\n' >> "$1/public/css/site3.css"
}
expect_red "CART coupon CSS moved to the conditionally-loaded site3.css" m_css_into_site3

# ── must stay GREEN ─────────────────────────────────────────────────────
echo
echo "── harmless edits must NOT trip the gate ──"

m_rename_local() {
  # ⚠️ perl WITH \b, NOT sed. GNU sed understands \b; BSD sed does not and
  # fails SILENTLY, which in the sibling harness renamed a variable's uses
  # but not its declaration and reported a FALSE ALARM against correct code.
  perl -0pi -e 's/\bminSub\b/minimumSpend/g' "$1/src/config/couponRules.js"
}
expect_green "an internal variable renamed (no behaviour change)" m_rename_local

prepend_note() {
  { printf '/* a harmless note added by the mutation harness */\n'; cat "$1"; } > "$1.pre" \
    && mv "$1.pre" "$1"
}
m_add_comment() { prepend_note "$1/src/config/couponRules.js"; }
expect_green "a comment added at the top of the rules file" m_add_comment

m_reword_a_customer_message() {
  # The gate asserts a sentence EXISTS, not its wording. Copy is the
  # owner's to change without a gate arguing about it.
  sedi "s/That code has expired\./That code is no longer available./" \
       "$1/src/config/couponRules.js"
}
expect_green "customer-facing copy reworded" m_reword_a_customer_message

m_raise_the_ceiling() {
  # The ceiling is a typo guard, not a policy. Moving it is a decision the
  # owner may make; the gate derives its expectation from the constant.
  sedi 's/const MAX_COUPON_PCT = 60;/const MAX_COUPON_PCT = 70;/' \
       "$1/src/config/couponRules.js"
}
expect_green "the typo ceiling raised (gate derives it, not hard-codes it)" m_raise_the_ceiling

# ── result ──────────────────────────────────────────────────────────────
echo
echo "════════════════════════════════════════════════"
printf '  %d/%d mutations behaved as expected\n' "$PASS" "$((PASS+FAIL))"
if [ "$FAIL" -ne 0 ]; then
  echo "  ✘ the gate does not hold what it claims to hold"
  exit 1
fi
echo "  ✔ gate_coupons holds"
