#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════
# mutate_sale_bulk — does gate_sale_bulk actually detect anything?
#
# ⚠️ EVERY MUTATOR IS HASH-CHECKED. A mutator whose pattern no longer
# matches changes nothing, the gate stays green for the ordinary reason,
# and the harness reports "MISSED" — which reads as a hole in the gate
# when it is really a hole in the test. That mis-read has happened twice
# in this repo (the \Q interpolation defect in mutate_coupons.sh, and the
# model-edit form= mutator while gate_form_csrf was being written), so the
# hash comes first and a dead mutator is a hard FAIL, never a MISS.
#
# ⚠️ GNU vs BSD. CONSTRAINTS §27: \b \w \s \+ \? \| are GNU-only and fail
# SILENTLY on BSD sed, and `sed -i ''` (BSD) is not `sed -i` (GNU). perl is
# used throughout instead — but note perl's \Q...\E interpolates variables
# BEFORE quotemeta, so a \Q block containing ${...} never matches.
# ══════════════════════════════════════════════════════════════════════
set -uo pipefail
cd "$(dirname "$0")/.."

GATE="gates/gate_sale_bulk.js"
TMP="$(mktemp -d)"
trap 'restore_all; rm -rf "$TMP"' EXIT

FILES=(
  "src/config/saleDiscount.js"
  "src/controllers/adminController.js"
  "views/pages/admin/products.ejs"
)

backup_all() { for f in "${FILES[@]}"; do cp "$f" "$TMP/$(echo "$f" | tr / _)"; done; }
restore_all() { for f in "${FILES[@]}"; do
  b="$TMP/$(echo "$f" | tr / _)"; [ -f "$b" ] && cp "$b" "$f"; done; }

hash_of() { md5 -q "$1" 2>/dev/null || md5sum "$1" | cut -d' ' -f1; }

PASS=0; FAIL=0

mutate() {   # name  file  perl-expr
  local name="$1" file="$2" expr="$3"
  restore_all
  local before after
  before="$(hash_of "$file")"
  perl -0pi -e "$expr" "$file"
  after="$(hash_of "$file")"

  if [ "$before" = "$after" ]; then
    echo "  ✘ FAIL  $name"
    echo "          mutator matched NOTHING — this test proves nothing."
    FAIL=$((FAIL+1)); restore_all; return
  fi

  if node "$GATE" >/dev/null 2>&1; then
    echo "  ✘ MISSED $name"
    echo "          the gate stayed GREEN with this defect in place."
    FAIL=$((FAIL+1))
  else
    echo "  ✔ caught  $name"
    PASS=$((PASS+1))
  fi
  restore_all
}

echo "mutate_sale_bulk — negative-testing gate_sale_bulk"
echo

backup_all

echo "── baseline ──"
if node "$GATE" >/dev/null 2>&1; then
  echo "  ✔ GREEN before any mutation"
else
  echo "  ✘ BASELINE IS ALREADY RED. Every result below would be meaningless."
  node "$GATE" 2>&1 | tail -20
  exit 1
fi
echo
echo "── mutations ──"

# ── the normaliser itself ──────────────────────────────────────────────
mutate "ceiling clamp removed" \
  "src/config/saleDiscount.js" \
  's/const capped = \(t === TYPES\.PERCENT\) \? Math\.min\(v, MAX_SALE_PCT\) : v;/const capped = v;/'

mutate "ceiling applied to dollar amounts too" \
  "src/config/saleDiscount.js" \
  's/const capped = \(t === TYPES\.PERCENT\) \? Math\.min\(v, MAX_SALE_PCT\) : v;/const capped = Math.min(v, MAX_SALE_PCT);/'

mutate "allow-list dropped (bad type survives)" \
  "src/config/saleDiscount.js" \
  's/const t = ALLOWED_TYPES\.has\(body\.sale_discount_type\)\s*\n\s*\? body\.sale_discount_type : null;/const t = body.sale_discount_type || null;/s'

mutate "zero accepted as a live sale" \
  "src/config/saleDiscount.js" \
  's/const live = t !== null && v !== null && v > 0;/const live = t !== null \&\& v !== null;/'

mutate "block no longer clears together (window survives)" \
  "src/config/saleDiscount.js" \
  's/sale_starts_at: null, sale_ends_at: null, sale_label: null,\n    \};/sale_starts_at: (body.sale_starts_at || null), sale_ends_at: null, sale_label: null,\n    };/s'

mutate "label slice removed" \
  "src/config/saleDiscount.js" \
  "s/\\.trim\\(\\)\\.slice\\(0, 40\\) \\|\\| null/.trim() || null/"

# ── the two-writers invariant ──────────────────────────────────────────
mutate "single-product save grows its own copy" \
  "src/controllers/adminController.js" \
  's/\.\.\.saleDiscount\.fieldsFromInput\(body\),/...(() => { const t = saleDiscount.ALLOWED_TYPES.has(body.sale_discount_type) ? body.sale_discount_type : null; return { sale_discount_type: t, sale_discount_value: null, sale_starts_at: null, sale_ends_at: null, sale_label: null }; })(),/'

# ── the refusal ────────────────────────────────────────────────────────
mutate "invalid bulk sale no longer refuses (mass clear)" \
  "src/controllers/adminController.js" \
  's/if \(fields\.sale_discount_type === null\) \{/if (false) {/'

mutate "clear-sale action removed" \
  "src/controllers/adminController.js" \
  "s/action === 'clear-sale'/action === 'clear-sale-disabled'/g"

mutate "clear-sale leaves the window behind" \
  "src/controllers/adminController.js" \
  's/sale_starts_at = NULL, sale_ends_at = NULL, sale_label = NULL,/sale_label = NULL,/'

# ── blast radius ───────────────────────────────────────────────────────
mutate "bulk sale also writes price" \
  "src/controllers/adminController.js" \
  's/SET sale_discount_type = \?, sale_discount_value = \?,/SET price = ?, sale_discount_type = ?, sale_discount_value = ?,/'

# ── the UI ─────────────────────────────────────────────────────────────
mutate "sale panel becomes a nested form" \
  "views/pages/admin/products.ejs" \
  's/<div class="adm-sale-panel" id="salePanel" hidden>/<form class="adm-sale-panel" id="salePanel" hidden>/'

mutate "a sale column stops being carried to the server" \
  "views/pages/admin/products.ejs" \
  "s/\\['sale_label',          'saleLabelInp'\\]/['nope', 'saleLabelInp']/"

mutate "saleApply unregistered from the dispatcher" \
  "views/pages/admin/products.ejs" \
  's/  saleApply:  \(\)       => saleApply\(\),\n//'

echo
echo "── result ──"
echo "  $PASS caught, $FAIL not caught"
if [ "$FAIL" -ne 0 ]; then
  echo "  ✘ harness FAILED"
  exit 1
fi
echo "  ✔ every mutation detected, and every mutator verified to have fired"
