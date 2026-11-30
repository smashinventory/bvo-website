#!/usr/bin/env bash
# Mutation harness for gate_text_us.js — proves the gate bites.
#
# Multi-file, unlike the single-file harnesses in this repo: the "Text us"
# path spans a script, a layout, a router, a controller, a template and a
# binary QR image, and the failures worth catching live in the seams between
# them (QR vs route, tag vs surface, nonce vs policy). A harness that only
# mutated the script would prove nothing about the three of those.
#
# A substitution that stops matching reports BROKEN (no match), never a pass.
set -u
GATE="node gates/gate_text_us.js"
FILES=(
  "public/js/text-us.js"
  "views/layouts/main.ejs"
  "src/routes/index.js"
  "src/controllers/textUsController.js"
  "views/pages/text-us.ejs"
  "public/images/bvo_qr.svg"
)
B=$(mktemp -d); FAILED=0
for f in "${FILES[@]}"; do mkdir -p "$B/$(dirname "$f")"; cp "$f" "$B/$f"; done
restore() { for f in "${FILES[@]}"; do cp "$B/$f" "$f"; done; }
trap restore EXIT

# mutate <label> <file> <perl-expr>
mutate() {
  restore
  perl -0pi -e "$3" "$2" 2>/dev/null || { echo "  BROKEN   $1 (errored)"; FAILED=1; return; }
  cmp -s "$2" "$B/$2" && { echo "  BROKEN   $1 (no match)"; FAILED=1; return; }
  if $GATE >/dev/null 2>&1; then echo "  NOT CAUGHT $1"; FAILED=1; else echo "  CAUGHT   $1"; fi
}

echo "Mutations:"

# ── 1. CSP: the silent live-only break the write-up would have shipped ──
mutate "nonce dropped from the script tag" "views/layouts/main.ejs" \
  "s/<script nonce=\"<%= cspNonce %>\" src=\"\/js\/text-us\.js\?v=1\" defer>/<script src=\"\/js\/text-us.js?v=1\" defer>/g"

mutate "cache-buster dropped from the script tag" "views/layouts/main.ejs" \
  "s/text-us\.js\?v=1/text-us.js/g"

mutate "script tag removed entirely" "views/layouts/main.ejs" \
  "s/^.*src=\"\/js\/text-us\.js.*\n//m"

# ── 2. The ref tags — the only real volume measurement ──
mutate "phone tag changed (BVO-M -> BVO-P)" "public/js/text-us.js" \
  "s/RM = 'BVO-M'/RM = 'BVO-P'/g"

mutate "QR and plain-page tags collapsed onto one" "public/js/text-us.js" \
  "s/RQ = 'BVO-QR'/RQ = 'BVO-P'/g"

mutate "scan event removed (QR volume stops being counted)" "public/js/text-us.js" \
  "s/if \(qr\) ev\('rfl_text_qr_scan'\);//g"

mutate "the scan event fires on EVERY visit, not only scans" "public/js/text-us.js" \
  "s/if \(qr\) ev\('rfl_text_qr_scan'\);/ev('rfl_text_qr_scan');/g"

# ── 3. The route, which a printed QR cannot follow ──
mutate "script's page route renamed" "public/js/text-us.js" \
  "s/P = '\/text-us'/P = '\/text-me'/g"

mutate "router's path renamed" "src/routes/index.js" \
  "s/router\.get\('\/text-us'/router.get('\/text-me'/g"

mutate "router line removed (QR leads to a 404)" "src/routes/index.js" \
  "s/^router\.get\('\/text-us'.*\n//m"

# ── 4. The QR file itself: swapped, so it no longer matches what was decoded.
#       One flipped module is enough — a real swap would be a whole new image.
mutate "QR image altered (no longer the file that was decoded)" "public/images/bvo_qr.svg" \
  "s/<rect width=\"37\" height=\"37\" fill=\"#fff\"\/>/<rect width=\"37\" height=\"37\" fill=\"#fefefe\"\/>/g"

# ── 5. The corner collision ──
mutate "button moved back to bottom:16px, under #scrollTopBtn" "public/js/text-us.js" \
  "s/right:16px;bottom:80px/right:16px;bottom:16px/g"

mutate "floating button also added on /text-us itself" "public/js/text-us.js" \
  "s/if \(location\.pathname !== P && !document\.getElementById\('rfl-tx-btn'\)\)/if (!document.getElementById('rfl-tx-btn'))/g"

# ── 6. The page's own contract ──
mutate "noindex removed from the utility page" "src/controllers/textUsController.js" \
  "s/noindex:      true,//g"

mutate "canonical made the ?src=qr variant" "src/controllers/textUsController.js" \
  "s/\\\$\{siteUrl\}\/text-us/\\\${siteUrl}\/text-us?src=qr/g"

mutate "the id the script binds to removed from the template" "views/pages/text-us.ejs" \
  "s/id=\"rfl-tx-start\" //g"

mutate "no-JS fallback points at the wrong number" "views/pages/text-us.ejs" \
  "s/href=\"sms:\+18777771948\"/href=\"sms:+15555555555\"/g"

echo; echo "Restoring:"; restore
$GATE >/dev/null 2>&1 && echo "  OK green after restore" || { echo "  BROKEN not green after restore"; FAILED=1; }
echo
[ "$FAILED" -eq 0 ] && echo "mutate_text_us: every mutation was caught." \
                    || echo "mutate_text_us: a mutation went UNDETECTED."
exit $FAILED
