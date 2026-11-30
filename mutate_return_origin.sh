#!/usr/bin/env bash
# Mutation harness for gate_checkout_return_origin.js — proves it bites.
#
# The mutation that matters is #1: it is the code that was live until
# 2026-11-30, and it is why every sale was attributed to "Unassigned".
# If the gate does not catch that exact shape, the gate is decoration.
#
# A substitution that stops matching reports BROKEN (no match), never a pass.
set -u
MOD="src/controllers/checkoutController.js"
GATE="node gates/gate_checkout_return_origin.js"
B=$(mktemp -d); cp "$MOD" "$B/"; FAILED=0
restore() { cp "$B/$(basename "$MOD")" "$MOD"; }
trap restore EXIT

mutate() {
  cp "$B/$(basename "$MOD")" "$MOD"
  perl -0pi -e "$2" "$MOD" 2>/dev/null || { echo "  BROKEN   $1 (errored)"; FAILED=1; return; }
  cmp -s "$MOD" "$B/$(basename "$MOD")" && { echo "  BROKEN   $1 (no match)"; FAILED=1; return; }
  if $GATE >/dev/null 2>&1; then echo "  NOT CAUGHT $1"; FAILED=1; else echo "  CAUGHT   $1"; fi
}

echo "Mutations:"

# ── 1. THE ORIGINAL BUG, restored verbatim ──────────────────────────────
mutate "the apex echo is back (THE BUG — sales land in Unassigned)" \
  "s/  if \(!ALLOWED_RETURN_HOSTS\.has\(host\)\) \{/  if (ALLOWED_RETURN_HOSTS.has(host)) return \`\\\${req.protocol}:\/\/\\\${host}\`;\n  if (!ALLOWED_RETURN_HOSTS.has(host)) {/"

# ── 2. Worse: echo ANY host, allowlist ignored entirely ─────────────────
mutate "any Host header is echoed back (open redirect on checkout)" \
  "s/  return require\('\.\.\/utils\/siteUrl'\)\.base\(\)\.replace\(\/\\\\\/\+\\\$\/, ''\);/  return \`\\\${req.protocol}:\/\/\\\${host}\`;/"

# ── 3. The canonical host hardcoded — passes by coincidence today, and
#       silently sends a future staging deploy's returns to production.
mutate "canonical host hardcoded instead of derived from siteUrl" \
  "s/  return require\('\.\.\/utils\/siteUrl'\)\.base\(\)\.replace\(\/\\\\\/\+\\\$\/, ''\);/  return 'https:\/\/www.bathroomvanitiesoutlet.com';/"

# ── 4. Apex dropped from the allowlist. The return URL stays correct, but
#       every legitimate apex visit now logs a false "unrecognised Host",
#       which is how a real forged-host line gets lost in the noise.
mutate "apex dropped from the allowlist (false warnings on every apex visit)" \
  "s/  'bathroomvanitiesoutlet\.com',\n\]\);/];/"

# ── 5. Trailing slash returns — the caller appends /checkout/return, so
#       Stripe would be handed a URL with a double slash.
mutate "trailing slash no longer stripped" \
  "s/\.base\(\)\.replace\(\/\\\\\/\+\\\$\/, ''\);/.base() + '\/';/"

# ── 6. The export the gate runs disappears, so the gate cannot execute
#       anything. It must fail loudly, not skip.
mutate "the _returnOrigin export is removed" \
  "s/^exports\._returnOrigin = returnOrigin;\n//m"

echo; echo "Restoring:"; restore
$GATE >/dev/null 2>&1 && echo "  OK green after restore" || { echo "  BROKEN not green after restore"; FAILED=1; }
echo
[ "$FAILED" -eq 0 ] && echo "mutate_return_origin: every mutation was caught." \
                    || echo "mutate_return_origin: a mutation went UNDETECTED."
exit $FAILED
