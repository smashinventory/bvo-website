#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════
# mutate_sale_discount.sh — does gate_sale_discount actually HOLD anything?
#
# A green gate proves nothing until a broken tree makes it red. Each case
# below breaks the sale rule in one specific way and asserts the gate
# notices. The last two break NOTHING and assert it stays green, because a
# gate that fails on any edit at all is just noise.
#
# ⚠️ NEVER TOUCHES THE REAL TREE. Every case runs in a fresh temp copy with
# node_modules symlinked — if node_modules is missing the require() crashes,
# and a crash exits non-zero, which READS AS A CAUGHT MUTATION. That false
# pass is the reason the baseline below is checked first.
#
# ⚠️ PORTABLE. This machine is macOS: BSD sed, no `timeout`, no md5sum, and
# `sed 'ADDR i\text'` needs a literal newline. Every one of those cost a
# debugging round this month. Insertions go through perl or `prepend`.
# ════════════════════════════════════════════════════════════════════════
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0; FAIL=0

sedi() {
  if sed --version >/dev/null 2>&1; then command sed -i "$@"
  else command sed -i '' "$@"; fi
}

# ⚠️ A HASH, NOT A BYTE COUNT. The first version of this harness compared
# `wc -c` before and after, and a substitution of EQUAL LENGTH — `> 0`
# becoming `> ?` — slipped through as "changed nothing" while having in fact
# changed the file. The guard meant to catch a dead mutator became a dead
# guard. Content, not size.
hashf() {
  if command -v md5sum >/dev/null 2>&1; then md5sum < "$1" | cut -d' ' -f1
  elif command -v md5 >/dev/null 2>&1; then md5 -q "$1"
  else cksum < "$1" | cut -d' ' -f1
  fi
}
# ⚠️ EVERY FILE A MUTATOR TOUCHES MUST BE IN THIS LIST. The vacuity guard
# compares this hash before and after; a file missing from the list looks
# unchanged however hard a mutator edits it, and the mutation is reported as
# "?? CHANGED NOTHING" against a mutator that worked perfectly. That happened
# on 2026-12-14 when the display mutations were added — five mutators edited
# views/ and public/css/, neither of which was hashed.
treehash() {
  for f in src/config/saleDiscount.js src/utils/cartPricing.js \
           src/controllers/cartController.js src/jobs/importJamesMartinFeed.js \
           src/models/Product.js src/controllers/collectionsController.js \
           src/controllers/productsController.js \
           views/pages/collection.ejs views/pages/product.ejs \
           public/css/site-bundle.css public/css/site.css public/css/site3.css; do
    [ -f "$1/$f" ] && hashf "$1/$f"
  done | hashf /dev/stdin 2>/dev/null || true
}

newtree() {
  T="$(mktemp -d)/bvo"
  mkdir -p "$T"
  # ⚠️ views and public/css ARE COPIED because gate_sale_discount §8 reads
  # the templates and the stylesheets. Without them the gate throws ENOENT,
  # a throw exits non-zero, and non-zero reads as "mutation caught" — every
  # expect_red would pass for the wrong reason while the must-stay-GREEN
  # cases failed. Found on 2026-12-14 when §8 was added and the whole
  # harness went red at once.
  for d in src gates migrations views; do cp -R "$SRC/$d" "$T/$d"; done
  mkdir -p "$T/public"
  cp -R "$SRC/public/css" "$T/public/css"
  ln -s "$SRC/node_modules" "$T/node_modules"
  echo "$T"
}

# Run the gate in a tree. Echoes GREEN or RED.
rungate() {
  if (cd "$1" && node gates/gate_sale_discount.js >/tmp/mut_out.txt 2>&1); then
    echo GREEN
  else
    echo RED
  fi
}

# expect_red <name> <mutator-fn>
expect_red() {
  local name="$1"; shift
  local T; T="$(newtree)"
  local before after
  before="$(treehash "$T")"
  "$@" "$T"
  after="$(treehash "$T")"
  # ⚠️ VACUITY GUARD. A mutation that edits nothing produces a green gate
  # and looks like a gate that failed to catch it. This has fired for real
  # twice — once on hard-coded line numbers, once on BSD sed.
  if [ "$before" = "$after" ]; then
    printf '  \033[33m?? \033[0m %-52s MUTATION CHANGED NOTHING — fix the mutator\n' "$name"
    FAIL=$((FAIL+1)); rm -rf "$(dirname "$T")"; return
  fi
  if [ "$(rungate "$T")" = "RED" ]; then
    printf '  \033[32mcaught\033[0m   %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mMISSED\033[0m   %s\n' "$name"; FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

# expect_green <name> <mutator-fn>  — a harmless edit must NOT trip the gate
expect_green() {
  local name="$1"; shift
  local T; T="$(newtree)"
  "$@" "$T"
  if [ "$(rungate "$T")" = "GREEN" ]; then
    printf '  \033[32mok\033[0m       %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mFALSE ALARM\033[0m %s\n' "$name"
    sed -n '1,12p' /tmp/mut_out.txt | sed 's/^/             /'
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
  sed -n '1,25p' /tmp/mut_out.txt | sed 's/^/      /'
  rm -rf "$(dirname "$B")"; exit 1
fi
echo "  ✔ clean copy is GREEN — mutations below mean something"
rm -rf "$(dirname "$B")"

# ── the mutations ───────────────────────────────────────────────────────
echo
echo "── pricing ──"

m_drop_sale_from_max() {
  sedi 's/return Math\.max(bundle, t, sale);/return Math.max(bundle, t);/' \
       "$1/src/utils/cartPricing.js"
}
expect_red "sale dropped from the max — the feature does nothing" m_drop_sale_from_max

m_stack_instead_of_max() {
  # The owner's decision inverted: compound the discounts instead of
  # taking the best. 20% sale + 15% bundle would become 32%.
  sedi 's/return Math\.max(bundle, t, sale);/return 100 - ((100-bundle)*(100-t)*(100-sale))\/10000;/' \
       "$1/src/utils/cartPricing.js"
}
expect_red "discounts STACK instead of best-one-wins" m_stack_instead_of_max

m_freeze_the_clock() {
  # Resolve the window once at module load instead of per call — the exact
  # "store a resolved percent" mistake the design exists to avoid.
  sedi 's/const now  = (opts \&\& opts\.now) || Date\.now();/const now = new Date("2026-12-14T12:00:00Z");/' \
       "$1/src/utils/cartPricing.js"
}
expect_red "clock frozen — an expired sale never stops" m_freeze_the_clock

echo
echo "── the resolver ──"

m_accept_empty_enum() {
  sedi "s/const ALLOWED_TYPES = new Set(\[TYPES.PERCENT, TYPES.AMOUNT\]);/const ALLOWED_TYPES = new Set([TYPES.PERCENT, TYPES.AMOUNT, '']);/" \
       "$1/src/config/saleDiscount.js"
}
expect_red "ENUM empty string accepted as a type" m_accept_empty_enum

m_truthy_type_test() {
  sedi 's/if (!ALLOWED_TYPES\.has(type)) return 0;.*$/if (!type) return 0;/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "allow-list replaced by a truthiness test" m_truthy_type_test

m_drop_window_check() {
  sedi 's/if (!isWindowOpen(row\.sale_starts_at, row\.sale_ends_at, now)) return 0;//' \
       "$1/src/config/saleDiscount.js"
}
expect_red "window check removed — every sale is eternal" m_drop_window_check

m_invalid_date_opens() {
  # The classic: treat an unparseable date as "no bound" instead of closing.
  perl -0pi -e 's/if \(!Number\.isFinite\(s\)\) return false;/if (!Number.isFinite(s)) return true;/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "unreadable start date OPENS the window" m_invalid_date_opens

m_drop_clamp() {
  sedi 's/return Math\.min(pct, MAX_SALE_PCT);/return pct;/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "typo ceiling removed — a 90% rule charges 90%" m_drop_clamp

m_ceiling_to_100() {
  sedi 's/^const MAX_SALE_PCT = 60;/const MAX_SALE_PCT = 100;/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "ceiling raised to 100 — a ceiling that catches nothing" m_ceiling_to_100

m_drop_zero_price_guard() {
  sedi 's/if (base <= 0) return 0;//' "$1/src/config/saleDiscount.js"
}
# ⚠️ THIS ONE MOVED FROM expect_red TO expect_green, AND THE REASON MATTERS.
# It was written expecting the gate to catch it. The gate did not — so I
# checked whether the guard is load-bearing, and it is not:
#
#   price 0        -> (50/0)*100   = Infinity -> !Number.isFinite -> 0
#   price negative -> (50/-5)*100  = -1000    -> pct <= 0         -> 0
#
# The two checks AFTER the division already return 0 for every case the
# guard covers, so removing it changes no behaviour whatsoever. Recording
# it as "caught" would have been a lie, and deleting the case would have
# hidden the finding. The guard stays in the source as defence-in-depth —
# it says what it means at the point of division, and a future edit to
# either later check would make it load-bearing again — but the BEHAVIOUR
# is what the gate pins, and it pins it twice over.
expect_green "divide-by-zero guard removed (redundant: two later checks cover it)" m_drop_zero_price_guard

m_badge_is_deal() {
  # Badge anything flagged for the Deals page, discounted or not — the
  # dishonesty workstream 2 exists to remove.
  perl -0pi -e 's/if \(!isOnSale\(row, price, now\)\) return null;/if (!isOnSale(row, price, now) \&\& !(row \&\& row.is_deal)) return null;/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "MegaSale badge on an is_deal row with no markdown" m_badge_is_deal

echo
echo "── the two languages ──"

m_sql_drop_a_type() {
  sedi "s/p\.sale_discount_type IN ('percent','amount')/p.sale_discount_type IN ('percent')/" \
       "$1/src/config/saleDiscount.js"
}
expect_red "SQL forgets the 'amount' type the JS accepts" m_sql_drop_a_type

m_sql_drop_null_tolerance() {
  sedi 's/AND (p\.sale_ends_at   IS NULL OR p\.sale_ends_at   >= NOW())/AND (p.sale_ends_at >= NOW())/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "SQL stops tolerating a NULL end date" m_sql_drop_null_tolerance

m_sql_add_placeholder() {
  sedi 's/AND p\.sale_discount_value > 0/AND p.sale_discount_value > ?/' \
       "$1/src/config/saleDiscount.js"
}
expect_red "a bound parameter appears in a concatenated fragment" m_sql_add_placeholder

echo
echo "── the nightly feed ──"

m_importer_wipes_sale() {
  # ONE added line clears every live markdown at 03:00 and logs nothing.
  perl -0pi -e 's/      vendor_sku            = VALUES\(vendor_sku\),/      vendor_sku            = VALUES(vendor_sku),\n      sale_discount_value   = VALUES(sale_discount_value),/' \
       "$1/src/jobs/importJamesMartinFeed.js"
}
expect_red "importer added to the sale-column UPDATE list" m_importer_wipes_sale

echo
echo "── the cart ──"

m_cart_hardcodes_columns() {
  # Four of five: the undefined sale_ends_at reads as "no bound".
  perl -0pi -e "s/\\\$\{saleDiscount\.COLUMNS\.map\(c => \`p\.\\\$\{c\}\`\)\.join\(', '\)\}/p.sale_discount_type, p.sale_discount_value, p.sale_starts_at, p.sale_label/" \
       "$1/src/controllers/cartController.js"
}
expect_red "cart query hand-lists four of the five sale columns" m_cart_hardcodes_columns

m_cart_no_refresh() {
  sedi 's/Object\.assign(existing, saleFields);//' "$1/src/controllers/cartController.js"
}
expect_red "re-added line keeps a stale sale rule" m_cart_no_refresh

echo
echo "── the display (treatment C) ──"

m_css_in_site3_only() {
  # THE MISTAKE I ACTUALLY MADE on 2026-12-14: put card rules in site3.css,
  # which is loaded conditionally and NOT on collections or products. The
  # CSS exists, looks right in the file, and reaches none of the pages that
  # have product cards.
  perl -0pi -e 's/\.card-save-badge--mega\{[^}]*\}//g' "$1/public/css/site-bundle.css"
  perl -0pi -e 's/\.card-save-badge--mega\{[^}]*\}//g' "$1/public/css/site.css"
  printf '\n.card-save-badge--mega{background:#b02a1e;color:#fff}\n' >> "$1/public/css/site3.css"
}
expect_red "MegaSale CSS moved to the conditionally-loaded site3.css" m_css_in_site3_only

m_card_strikes_msrp() {
  # Treatment C inverted: strike MSRP instead of the regular price, which
  # makes a MegaSale card the same shape as every other card on the site.
  perl -0pi -e 's/product\._sale\.regularPrice\.toLocaleString/product._sale.msrp.toLocaleString/' \
       "$1/views/pages/collection.ejs"
}
expect_red "card strikes MSRP instead of the regular price" m_card_strikes_msrp

m_badge_says_save() {
  perl -0pi -e 's/Extra <%= product\._sale\.pct %>% off/Save money/' \
       "$1/views/pages/collection.ejs"
}
expect_red "badge stops saying \"Extra N% off\"" m_badge_says_save

m_drop_columns_from_list_query() {
  perl -0pi -e 's/\$\{saleDiscount\.COLUMNS\.map\(c => `p\.\$\{c\}`\)\.join\(., .\)\},//' \
       "$1/src/models/Product.js"
}
expect_red "list query stops selecting the sale columns" m_drop_columns_from_list_query

m_no_attach() {
  sedi 's/      saleDiscount.attach(clean);//' "$1/src/models/Product.js"
}
expect_red "model stops attaching _sale, so no card ever renders a sale" m_no_attach

echo
echo "── must STAY green ──"

m_rename_local() {
  # A pure rename inside resolve(). Behaviour identical; a gate that greps
  # for implementation text rather than running it would trip here.
  #
  # ⚠️ perl, NOT sed, AND THE FIRST VERSION SHIPPED BROKEN BECAUSE OF IT.
  # It ran three sed expressions, the FIRST of which used \b:
  #     s/\bconst base = num(price);/const basePrice = .../
  # \b is a GNU extension. BSD sed does not implement it and does not
  # complain — the expression simply matches nothing. So on the owner's
  # Mac the two expressions WITHOUT \b renamed the uses while the one WITH
  # \b left the declaration alone, producing
  #     ReferenceError: basePrice is not defined
  # which crashed the gate, which reads as RED, which the harness reported
  # as FALSE ALARM against a gate that was perfectly fine.
  #
  # It passed on GNU sed in testing and failed on the machine that matters.
  # Fourth instance of this family in two days (timeout, sed -i, md5sum,
  # `ADDR i\text`), and the reason every mutator now goes through perl when
  # the pattern is anything but a plain literal.
  #
  # perl implements \b identically on both platforms, and `base` appears
  # nowhere else in the file as a standalone word except the three sites
  # being renamed (line 10 is inside a comment, as "cost base", and
  # renaming it is harmless).
  perl -0pi -e 's/\bbase\b/basePrice/g' "$1/src/config/saleDiscount.js"
}
expect_green "an internal variable renamed (no behaviour change)" m_rename_local

m_add_comment() {
  prepend_note "$1/src/config/saleDiscount.js"
}
prepend_note() {
  { printf '/* a harmless note added by the mutation harness */\n'; cat "$1"; } > "$1.pre" \
    && mv "$1.pre" "$1"
}
expect_green "a comment added at the top of the file" m_add_comment

# ── result ──────────────────────────────────────────────────────────────
echo
echo "════════════════════════════════════════════════"
printf '  %d/%d mutations behaved as expected\n' "$PASS" "$((PASS+FAIL))"
if [ "$FAIL" -ne 0 ]; then
  echo "  ✘ the gate does not hold what it claims to hold"
  exit 1
fi
echo "  ✔ gate_sale_discount holds"
