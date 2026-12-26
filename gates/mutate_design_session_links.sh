#!/bin/bash
# =============================================================================
# mutate_design_session_links.sh — negative test for gate_design_session_links
#
# The defect this guards against is a LINK THAT QUIETLY GOES AWAY. That is not
# a crash and not a test failure; the page simply stops being reachable, which
# is how /design-session shipped orphaned in the first place. So every mutation
# here is a deletion, not a break.
#
# CONSTRAINTS §27: BSD sed fails silently in harnesses. perl -0pi -e only.
# CONSTRAINTS §28 applies to commit messages, not here, but no backticks anyway.
#
# Run from the repo root:  bash gates/mutate_design_session_links.sh
# =============================================================================
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE="$ROOT/gates/gate_design_session_links.js"

FILES=(
  "src/services/themeSettings.js"
  "views/pages/index.ejs"
  "views/pages/product.ejs"
  "views/pages/bundle-builder.ejs"
  "views/pages/admin/theme.ejs"
  "views/layouts/main.ejs"
  "public/css/site-bundle.css"
)

BK=$(mktemp -d)
for f in "${FILES[@]}"; do
  mkdir -p "$BK/$(dirname "$f")"
  cp "$ROOT/$f" "$BK/$f"
done
restore() { for f in "${FILES[@]}"; do cp "$BK/$f" "$ROOT/$f"; done; }
trap 'restore; rm -rf "$BK"' EXIT

caught=0; total=0
expect_red() {
  local label="$1"
  total=$((total + 1))
  if node "$GATE" >/dev/null 2>&1; then
    echo "  ✗ NOT CAUGHT: $label"
  else
    echo "  ✓ caught: $label"
    caught=$((caught + 1))
  fi
  restore
}

echo ""
echo "mutate_design_session_links — proving the gate bites"
echo ""

if ! node "$GATE" >/dev/null 2>&1; then
  echo "  ABORT: gate is already RED before any mutation."
  exit 1
fi
echo "  (baseline green)"
echo ""

# 1-3. The original defect, one surface at a time: the link is removed and
#      the page silently stops offering the session.
perl -0pi -e 's{href="/design-session"}{href="/text-us"}' "$ROOT/views/pages/product.ejs"
expect_red "product page link removed"

perl -0pi -e 's{href="/design-session"}{href="/text-us"}' "$ROOT/views/pages/bundle-builder.ejs"
expect_red "bundle builder link removed"

perl -0pi -e 's{href="/design-session"}{href="/text-us"}' "$ROOT/views/pages/index.ejs"
expect_red "homepage section link removed"

# 4. The section renders but the editor has no panel — invisible to the owner.
perl -0pi -e 's/id="panel-design_session"/id="panel-design_session_DISABLED"/' "$ROOT/views/pages/admin/theme.ejs"
expect_red "Theme Editor panel id broken"

# 5. Dropped from _STATIC_KEYS: panel exists, sidebar never shows it.
perl -0pi -e "s/'bundle_teaser','design_session','featured_section'/'bundle_teaser','featured_section'/" "$ROOT/views/pages/admin/theme.ejs"
expect_red "design_session dropped from theme.ejs _STATIC_KEYS"

# 6. Dropped from index.ejs _DEFAULT_ORDER — the featured_models failure mode:
#    renders on this install, invisible on a fresh one.
perl -0pi -e "s/'categories_section','bundle_teaser','design_session',/'categories_section','bundle_teaser',/" "$ROOT/views/pages/index.ejs"
expect_red "design_session dropped from index.ejs _DEFAULT_ORDER"

# 7. Dropped from the settings order list.
perl -0pi -e "s/'categories_section','bundle_teaser','design_session',/'categories_section','bundle_teaser',/" "$ROOT/src/services/themeSettings.js"
expect_red "design_session dropped from homepage_section_order"

# 8. Ships ON — unapproved draft copy goes live on the next deploy.
perl -0pi -e 's/(design_session: \{.*?)enabled: false/$1enabled: true/s' "$ROOT/src/services/themeSettings.js"
expect_red "section defaults to enabled:true (unreviewed copy would go live)"

# 9. A default is blanked — the editor panel opens with an empty field.
perl -0pi -e "s/    cta_text:  'Book a Free Session',/    cta_text:  '',/" "$ROOT/src/services/themeSettings.js"
expect_red "cta_text default blanked"

# 10. THE BUNDLE DRIFT. Rules live in site2.css but never reach the file the
#     browser downloads — exactly what commit 83e81b4 did to 7,892 bytes.
perl -0pi -e 's|/\* ==== DESIGN SESSION ENTRY POINTS.*||s' "$ROOT/public/css/site-bundle.css"
expect_red "CSS present in source but missing from site-bundle.css"

# 11. Bundle changed, cache-bust not moved: returning visitors see old CSS.
perl -0pi -e 's/site-bundle\.css\?v=\d+/site-bundle.css?v=40/' "$ROOT/views/layouts/main.ejs"
expect_red "cache-busting ?v= left behind"

# 12. The two inline prompts drift apart into two structures.
perl -0pi -e 's/<p class="ds-inline-text">/<p class="ds-inline-copy">/' "$ROOT/views/pages/bundle-builder.ejs"
expect_red "product and bundle .ds-inline structures drift apart"

echo ""
if [ "$caught" -eq "$total" ]; then
  echo "  $caught/$total mutations caught — gate is real."
  echo ""
  exit 0
fi
echo "  $caught/$total caught — THE GATE HAS HOLES."
echo ""
exit 1
