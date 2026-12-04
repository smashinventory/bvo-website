#!/usr/bin/env bash
# Mutation harness for gate_warranty_claim.js.
#
# The gate guards a claim that was wrong on the live site for months (one
# year printed where the document says twenty-five) and a claim that would
# be wrong the moment someone simplified it (a flat brand badge on products
# whose stone tops are excluded). Both failure modes are cheap to reintroduce
# and invisible in review, so each gets a case here.
#
# Usage:  bash gates/mutate_warranty_claim.sh
set -uo pipefail
cd "$(dirname "$0")/.."

GATE=gates/gate_warranty_claim.js
UTIL=src/utils/warranty.js
VIEW=views/pages/product.ejs
CTRL=src/controllers/productsController.js

pass=0; fail=0
TMP=$(mktemp -d)
cp "$UTIL" "$TMP/util.js"; cp "$VIEW" "$TMP/view.ejs"; cp "$CTRL" "$TMP/ctrl.js"
restore() { cp "$TMP/util.js" "$UTIL"; cp "$TMP/view.ejs" "$VIEW"; cp "$TMP/ctrl.js" "$CTRL"; }
trap 'restore; rm -rf "$TMP"' EXIT

check() {
  local name="$1" want="$2" out rc
  out=$(node "$GATE" 2>&1); rc=$?
  if { [ "$want" = CATCH ] && [ $rc -ne 0 ]; } || { [ "$want" = GREEN ] && [ $rc -eq 0 ]; }; then
    echo "  ok     $name"; pass=$((pass+1))
  else
    echo "  BROKEN $name  (wanted $want, gate exited $rc)"
    echo "$out" | grep -E '^  (FAIL|ok)' | tail -4 | sed 's/^/           /'
    fail=$((fail+1))
  fi
  restore
}

echo "--- mutations that must be CAUGHT ---"

perl -0pi -e "s/const JMV_TERM = '25-Year Manufacturer Warranty';/const JMV_TERM = '1-Year Manufacturer Warranty';/" "$UTIL"
check "the term regresses to one year (the original live bug)" CATCH

# Drop the stone caveat from the with-top branch: the badge then claims 25
# years on a stone top, which the warranty document denies in plain words.
perl -0pi -e "s/caveat: 'Stone and quartz tops carry a separate warranty from the top\\\\'s manufacturer\.',/caveat: null,/" "$UTIL"
check "the stone-top caveat is dropped from vanities sold with tops" CATCH

# The carve-out stops being applied: the exclusion line is removed AND a stone
# product is added to the covered list. Both are needed — removing the
# exclusion alone changes nothing, because anything not in COVERED_PLAIN
# already falls through to null. That subtlety is why the first version of
# this case was a no-op that reported BROKEN.
perl -0pi -e "s/  if \(TOP_TYPES\.includes\(type\) \|\| TOP_PATTERN\.test\(type\)\) return null;//" "$UTIL"
perl -0pi -e "s/'Metal Base', 'Pedestal Sink', 'Pull',/'Metal Base', 'Pedestal Sink', 'Pull', 'Stone Top',/" "$UTIL"
check "the stone-top carve-out stops being applied" CATCH

perl -0pi -e "s/  if \(brand !== JMV\) return null;//" "$UTIL"
check "the brand check is removed, so every brand claims James Martin's term" CATCH

perl -0pi -e "s/'Single Sink Cabinet Only'/'Single Cabinet Only'/" "$UTIL"
check "the type list drifts from productsController's copy" CATCH

# v1's actual bug: the covered set shrinks back to vanities only, and mirrors,
# linen cabinets and consoles silently lose their warranty again.
perl -0pi -e "s/'Mirror', 'Medicine Cabinet', 'Linen Cabinet', 'Side Cabinet',//" "$UTIL"
check "mirrors and linen cabinets drop out of the covered set" CATCH

# THE ORDER TRAP. Moving the exclusion above the covered-with-caveat branch
# removes the warranty from every vanity sold with a top, because those type
# names contain the word "Top". Largest covered group, fails invisibly.
perl -0pi -e "s/  if \(COVERED_WITH_CAVEAT\.includes\(type\)\) \{/  if (TOP_TYPES.includes(type) || TOP_PATTERN.test(type)) return null;\n  if (COVERED_WITH_CAVEAT.includes(type)) {/" "$UTIL"
check "the top exclusion is moved ahead of the covered-with-caveat branch" CATCH

# The tempting simplification once the covered list got long: default-allow.
# It would print a 25-year warranty on 'MAP Price' and 'MSRP'.
perl -0pi -e "s/  \/\* Unknown, blank, and the importer's non-product values.*?\n  return null;\n\}/  return { term: JMV_TERM, scope: 'Covered.', caveat: null, href: '\/pages\/returns-policy#warranty' };\n}/s" "$UTIL"
check "unknown types default to covered instead of failing closed" CATCH

# The pattern backstop is what catches surface types nobody has listed yet.
perl -0pi -e "s/const TOP_PATTERN = .*?;/const TOP_PATTERN = \/\\\$a^\/;/" "$UTIL"
check "TOP_PATTERN is neutered so future surface types slip through" CATCH

# View-side: the caveat exists in the data but never reaches the page.
perl -0pi -e "s/<span class=\"pw-caveat\"><%= warranty\.caveat %><\/span>/<span class=\"pw-caveat\"><\/span>/" "$VIEW"
check "the caveat is computed but not rendered" CATCH

perl -0pi -e "s/<span class=\"pw-term\"><%= warranty\.term %><\/span>/<span class=\"pw-term\">25-Year Warranty<\/span>/" "$VIEW"
check "the term is hard-coded into the markup instead of read from the util" CATCH

perl -0pi -e "s/      warranty:     warrantyUtil\.forProduct\(product\),//" "$CTRL"
check "the controller stops passing warranty to the view" CATCH

perl -0pi -e "s/<% if \(typeof warranty !== 'undefined' && warranty\) \{ %>/<% if (warranty) { %>/" "$VIEW"
check "the undefined guard is removed from the block" CATCH

echo
echo "--- must stay GREEN ---"
check "the code as it stands" GREEN

echo
echo "pass=$pass broken=$fail"
[ "$fail" -eq 0 ] || exit 1
