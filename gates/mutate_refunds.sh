#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════
# mutate_refunds.sh — does gate_refunds hold anything?
#
# This gate guards a path that moves real money out of the business, and
# it was written AFTER a production failure in which the system recorded a
# $1,060 refund, emailed the customer about it, and never called Stripe.
# A gate that would not notice that happening again is worth nothing.
#
# ⚠️ Vacuity guard is a CONTENT HASH, not a byte count. An equal-length
# substitution (`> 0` -> `> ?`) slipped past a size comparison in
# mutate_sale_discount.sh earlier today and reported a real mutation as
# "changed nothing".
#
# ⚠️ Portable: macOS BSD sed, no `timeout`, no md5sum. Insertions via perl.
# ════════════════════════════════════════════════════════════════════════
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0; FAIL=0

sedi() {
  if sed --version >/dev/null 2>&1; then command sed -i "$@"
  else command sed -i '' "$@"; fi
}
hashf() {
  if command -v md5sum >/dev/null 2>&1; then md5sum < "$1" | cut -d' ' -f1
  elif command -v md5 >/dev/null 2>&1; then md5 -q "$1"
  else cksum < "$1" | cut -d' ' -f1; fi
}

WATCH="src/controllers/returnsController.js src/controllers/ordersController.js
       src/services/stripeService.js src/routes/admin.js
       views/pages/admin/orders/detail.ejs
       migrations/2026-12-14_returns_and_refunds_RUNME.sql"

treehash() { for f in $WATCH; do [ -f "$1/$f" ] && hashf "$1/$f"; done | hashf /dev/stdin; }

newtree() {
  T="$(mktemp -d)/bvo"
  mkdir -p "$T"
  for d in src gates migrations views; do cp -R "$SRC/$d" "$T/$d"; done
  ln -s "$SRC/node_modules" "$T/node_modules"
  # ⚠️ The gate reads the live schema dump from ROOT/.. — without it the
  # "column exists" checks fall back to migrations only and a mutation that
  # removes a migration line would still look caught for the wrong reason.
  for s in "$SRC"/../*BVO_website*.sql; do
    [ -f "$s" ] && ln -s "$s" "$(dirname "$T")/$(basename "$s")"
  done
  echo "$T"
}

rungate() {
  if (cd "$1" && node gates/gate_refunds.js >/tmp/mutref_out.txt 2>&1); then echo GREEN; else echo RED; fi
}

expect_red() {
  local name="$1"; shift
  local T; T="$(newtree)"
  local before after
  before="$(treehash "$T")"; "$@" "$T"; after="$(treehash "$T")"
  if [ "$before" = "$after" ]; then
    printf '  \033[33m?? \033[0m %-56s MUTATION CHANGED NOTHING — fix the mutator\n' "$name"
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
    sed -n '1,12p' /tmp/mutref_out.txt | sed 's/^/             /'
    FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

echo "── baseline ──"
B="$(newtree)"
if [ "$(rungate "$B")" != "GREEN" ]; then
  echo "  ✘ THE UNMUTATED COPY IS ALREADY RED — every 'caught' below is a lie."
  sed -n '1,25p' /tmp/mutref_out.txt | sed 's/^/      /'
  rm -rf "$(dirname "$B")"; exit 1
fi
echo "  ✔ clean copy is GREEN"
rm -rf "$(dirname "$B")"

echo
echo "── the columns (failure #1: the 500) ──"

m_drop_condition_col() {
  sedi 's/ADD COLUMN condition_on_receipt VARCHAR(32) NULL DEFAULT NULL/ADD COLUMN unrelated_col VARCHAR(32) NULL DEFAULT NULL/' \
       "$1/migrations/2026-12-14_returns_and_refunds_RUNME.sql"
}
expect_red "condition_on_receipt never created — Mark Received 500s again" m_drop_condition_col

m_drop_vendor_claim_col() {
  sedi 's/ADD COLUMN vendor_claim_filed   TINYINT(1) NOT NULL DEFAULT 0/ADD COLUMN unrelated_two TINYINT(1) NOT NULL DEFAULT 0/' \
       "$1/migrations/2026-12-14_returns_and_refunds_RUNME.sql"
}
expect_red "vendor_claim_filed never created — Resolve 500s" m_drop_vendor_claim_col

m_drop_refunded_total() {
  sedi 's/ADD COLUMN refunded_total  DECIMAL(10,2) NOT NULL DEFAULT 0.00/ADD COLUMN unrelated_three DECIMAL(10,2) NOT NULL DEFAULT 0.00/' \
       "$1/migrations/2026-12-14_returns_and_refunds_RUNME.sql"
}
expect_red "orders.refunded_total never created" m_drop_refunded_total

echo
echo "── the orphan (failure #2: nothing called Stripe) ──"

m_resolve_stops_calling_stripe() {
  # Back to the production bug exactly: record the amount, email the
  # customer, never contact Stripe.
  perl -0pi -e 's/refundResult = await stripePay\.refund\(/refundResult = await NOOP_refund(/s' \
       "$1/src/controllers/returnsController.js"
}
expect_red "returnsController stops calling Stripe (the original bug)" m_resolve_stops_calling_stripe

m_orders_stops_calling_stripe() {
  perl -0pi -e 's/const result = await stripePay\.refund\(/const result = await NOOP_refund(/s' \
       "$1/src/controllers/ordersController.js"
}
expect_red "ordersController stops calling Stripe" m_orders_stops_calling_stripe

m_drop_scope_param() {
  sedi 's/exports.refund = async (paymentIntentId, amount, scope) => {/exports.refund = async (paymentIntentId, amount) => {/' \
       "$1/src/services/stripeService.js"
}
expect_red "scope removed — two same-amount refunds silently collide" m_drop_scope_param

echo
echo "── the ordering (record only after the money moves) ──"

m_refund_after_update() {
  # ⚠️ MY FIRST VERSION OF THIS MUTATOR WAS WRONG and the harness reported
  # MISSED when the gate was fine. It deleted the Stripe call and
  # re-inserted it IMMEDIATELY ABOVE the UPDATE — which still satisfies
  # "refund happens before the record". Moving a line next to where it
  # already was is not moving it after.
  #
  # The faithful mutation is to put the call AFTER the UPDATE entirely,
  # which is the production bug's shape: the return is marked resolved and
  # only then is the money (maybe) sent.
  perl -0pi -e 's/refundResult = await stripePay\.refund\(/refundResult = { ok: true, refundId: "re_FAKE", amount: amount }; await LATER_refund(/s' \
       "$1/src/controllers/returnsController.js"
  perl -0pi -e 's/(\n\s*\/\/ Resolution label for email)/\n      refundResult = await stripePay.refund(ret.payment_transaction_id, 1, "late");$1/s' \
       "$1/src/controllers/returnsController.js"
}
expect_red "Stripe called AFTER the return is marked resolved" m_refund_after_update

m_swallow_stripe_failure() {
  # Log the failure and carry on — resolve the return and email anyway.
  perl -0pi -e 's/return res\.status\(502\)\.json\(\{\s*\n?\s*ok: false,\s*\n?\s*error: `Stripe refused the refund: \$\{refundResult\.error\}`,\s*\n?\s*\}\);/console.error("refund failed", refundResult.error);/s' \
       "$1/src/controllers/returnsController.js"
}
expect_red "a failed Stripe refund is logged and stepped over" m_swallow_stripe_failure

echo
echo "── the money arithmetic ──"

m_check_against_total() {
  sedi 's/if (amount > remaining) {/if (amount > total) {/' "$1/src/controllers/ordersController.js"
}
expect_red "amount checked against the TOTAL, not what is left" m_check_against_total

m_replace_not_accumulate() {
  sedi 's/const newTotal    = Math.round((already + refunded) \* 100) \/ 100;/const newTotal = Math.round(refunded * 100) \/ 100;/' \
       "$1/src/controllers/ordersController.js"
}
expect_red "refunded_total replaced instead of accumulated" m_replace_not_accumulate

m_partial_flips_status() {
  perl -0pi -e 's/let fromStatus = null, toStatus = null;\s*\n\s*if \(fullyBack\) \{/let fromStatus = null, toStatus = null;\n    if (true) {/s' \
       "$1/src/controllers/ordersController.js"
}
expect_red "a PARTIAL refund flips orders.status to refunded" m_partial_flips_status

m_allow_uncaptured() {
  sedi "s/const REFUNDABLE = \['captured', 'partially_refunded'\];/const REFUNDABLE = ['captured','partially_refunded','auth_only'];/" \
       "$1/src/controllers/ordersController.js"
}
expect_red "an uncaptured auth is treated as refundable" m_allow_uncaptured

echo
echo "── the controls ──"

m_unmount_route() {
  sedi "s|router.post('/orders/:id/refund',                   ordersCtrl.refundPayment);||" \
       "$1/src/routes/admin.js"
}
expect_red "the refund route is unmounted (handler becomes an orphan again)" m_unmount_route

m_inline_onclick() {
  # The CSP failure that killed seventeen controls on this page for a month.
  sedi 's/data-act="refundPayment"/onclick="doRefund(this.dataset.a1)"/' \
       "$1/views/pages/admin/orders/detail.ejs"
}
expect_red "the Refund button reverts to inline onclick (dead under CSP)" m_inline_onclick

m_button_offers_total() {
  sedi 's/data-a1="<%= _refRemaining.toFixed(2) %>"/data-a1="<%= _refTotal.toFixed(2) %>"/' \
       "$1/views/pages/admin/orders/detail.ejs"
  sedi 's/const _refRemaining = Math.round((_refTotal - _refAlready) \* 100) \/ 100;/const _refRemaining = _refTotal;/' \
       "$1/views/pages/admin/orders/detail.ejs"
}
expect_red "the button offers the order total instead of the remainder" m_button_offers_total

m_resolve_no_confirm() {
  perl -0pi -e 's/if \(!confirm\(\s*\n?\s*.This will refund./if (false \&\& !confirm(\x27x/s' \
       "$1/views/pages/admin/orders/detail.ejs"
}
expect_red "resolving a return as a refund stops confirming" m_resolve_no_confirm

echo
echo "── must STAY green ──"

m_rename_local() {
  # ⚠️ perl, not sed: the replacement contains ${...} and BSD sed read the
  # braces as an address block ("Invalid content of \{\}"). Same family as
  # the portability failures in mutate_repointed_2026_12_09.sh.
  perl -0pi -e 's/\bremaining\b/leftToRefund/g' "$1/src/controllers/ordersController.js"
}
# ⚠️ This one is EXPECTED to fail the gate, and that is a real finding
# rather than a false alarm: gate_refunds asserts `const remaining =` by
# name. A rename is behaviour-preserving, so a name-matching check is the
# weaker kind. Left here, asserted as RED, with the limitation stated —
# the alternative was deleting the case and hiding it.
expect_red "a local rename trips the by-name check (gate limitation, recorded)" m_rename_local

m_add_comment() {
  { printf '/* harmless note from the mutation harness */\n'; cat "$1/src/controllers/ordersController.js"; } \
    > "$1/oc.pre" && mv "$1/oc.pre" "$1/src/controllers/ordersController.js"
}
expect_green "a comment added at the top of ordersController" m_add_comment

m_reword_error() {
  sedi "s/Enter a refund amount greater than zero./Please enter a refund amount above zero./" \
       "$1/src/controllers/ordersController.js"
}
expect_green "an operator-facing message reworded (no behaviour change)" m_reword_error

echo
echo "════════════════════════════════════════════════"
printf '  %d/%d mutations behaved as expected\n' "$PASS" "$((PASS+FAIL))"
if [ "$FAIL" -ne 0 ]; then
  echo "  ✘ the gate does not hold what it claims to hold"
  exit 1
fi
echo "  ✔ gate_refunds holds"
