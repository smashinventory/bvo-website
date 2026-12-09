#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────
# MUTATION HARNESS — gate_shipment_assignment.js
# ─────────────────────────────────────────────────────────────────
# Breaks the rule on purpose, one way at a time, and checks the gate
# notices. A gate nobody has seen fail is a gate nobody knows works.
#
# ⚠️ NEVER EDITS THE REAL FILES. Everything happens in a temp tree whose
# unchanged directories are symlinks back to the repo. A previous harness
# in this project sed'd the real config in place, crashed mid-run, and
# left the working tree corrupt — the backup it had taken was itself
# already mutated.
#
# ⚠️ VERIFIES A GREEN BASELINE FIRST. Mutating a red baseline makes every
# "caught" result meaningless: the gate was failing before the mutation.
#
# MUST-STAY-GREEN cases are as important as the must-RED ones. A gate that
# fires on harmless edits gets switched off within a week.
#
# Run: bash gates/mutate_shipment_assignment.sh
# ─────────────────────────────────────────────────────────────────
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
UTIL_REL="src/utils/shipmentAssignment.js"
CTRL_REL="src/controllers/shippingController.js"
GATE_REL="gates/gate_shipment_assignment.js"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Mirror the repo with symlinks, then replace ONLY the two directories
# holding files we mutate with real copies.
build_tree() {
  rm -rf "$WORK/t"; mkdir -p "$WORK/t"
  for entry in "$REPO"/*; do
    ln -s "$entry" "$WORK/t/$(basename "$entry")"
  done
  rm -f "$WORK/t/src" "$WORK/t/gates"
  mkdir -p "$WORK/t/src" "$WORK/t/gates"
  cp -R "$REPO/src/." "$WORK/t/src/"
  cp -R "$REPO/gates/." "$WORK/t/gates/"
}

run_gate() { ( cd "$WORK/t" && node "$GATE_REL" >/dev/null 2>&1 ); }

pass=0; fail=0

# ── Baseline ──────────────────────────────────────────────────────
build_tree
if run_gate; then
  echo "BASELINE: GREEN — safe to mutate"
else
  echo "BASELINE: RED — the gate fails on unmodified code."
  echo "Fix that first; every result below would be meaningless."
  ( cd "$WORK/t" && node "$GATE_REL" | tail -25 )
  exit 1
fi
echo

# must_red <label> <sed-target-file> <sed-expression>
must_red() {
  local label="$1" target="$2" expr="$3"
  build_tree
  if ! sed -i.bak "$expr" "$WORK/t/$target" 2>/dev/null; then
    echo "  ?? $label — sed failed to apply (pattern no longer matches?)"; ((fail++)); return
  fi
  if cmp -s "$WORK/t/$target" "$WORK/t/$target.bak"; then
    echo "  ?? $label — sed matched nothing, file unchanged"; ((fail++)); return
  fi
  if run_gate; then
    echo "  MISS  $label — gate still GREEN"; ((fail++))
  else
    echo "  caught  $label"; ((pass++))
  fi
}

# must_green <label> <sed-target-file> <sed-expression>
must_green() {
  local label="$1" target="$2" expr="$3"
  build_tree
  sed -i.bak "$expr" "$WORK/t/$target" 2>/dev/null
  if cmp -s "$WORK/t/$target" "$WORK/t/$target.bak"; then
    echo "  ?? $label — sed matched nothing, nothing tested"; ((fail++)); return
  fi
  if run_gate; then
    echo "  ok      $label (stayed GREEN, as it should)"; ((pass++))
  else
    echo "  FALSE+  $label — gate cried wolf on a harmless edit"; ((fail++))
  fi
}

echo "MUST BE CAUGHT:"

# 1. The core rule: stop refusing over-asks.
must_red "over-ask accepted instead of refused" "$UTIL_REL" \
  's/if (want > room) {/if (false) {/'

# 2. Clamp instead of reject — the exact failure the file warns against.
must_red "over-ask silently clamped to what is left" "$UTIL_REL" \
  's/const want = Number.isInteger(qty) \&\& qty > 0 ? qty : 1;/const want = Math.min(Number.isInteger(qty) \&\& qty > 0 ? qty : 1, cap.get(id) || 1);/'

# 3. Drop the running tally — two pallets each pass alone, pair over-ships.
must_red "running tally ignored across repeats of one line" "$UTIL_REL" \
  's/const room  = cap.get(id) - (used.get(id) || 0);/const room  = cap.get(id);/'

# 4. Stop checking the line belongs to this order.
must_red "a line from another order accepted" "$UTIL_REL" \
  's/if (!cap.has(id)) {/if (false) {/'

# 5. A bad qty becomes "all of it" rather than 1.
must_red "malformed qty treated as the whole line" "$UTIL_REL" \
  's/? qty : 1;/? qty : (cap.get(id) || 1);/'

# 6. Emit duplicate rows instead of merging — would throw on the UNIQUE key.
must_red "same line emitted twice instead of merged" "$UTIL_REL" \
  's/if (prior) prior.qty += want;/if (false) prior.qty += want;/'

# 7. Non-numeric ids let through.
must_red "unusable order line id accepted" "$UTIL_REL" \
  's/if (!Number.isInteger(id) || id <= 0) {/if (false) {/'

# 8. STRUCTURAL — controller stops delegating and goes back to raw input.
must_red "controller bypasses the planner" "$CTRL_REL" \
  's#const { accepted, rejected } = shipmentAssignment.planAssignments(lineItems, capMap);#const accepted = lineItems; const rejected = [];#'

echo
echo "MUST STAY GREEN:"

# 9. A comment edit must not fire the gate.
must_green "a comment reworded" "$UTIL_REL" \
  's#WHICH ORDER LINES GO ON WHICH SHIPMENT#WHICH ORDER LINES TRAVEL ON WHICH SHIPMENT#'

# 10. Rewording a rejection message must not fire it — the gate asserts on
#     the NUMBERS in the message, not on its prose.
must_green "rejection wording changed but numbers kept" "$UTIL_REL" \
  's#`line \${id}: asked for \${want}, only \${room} left unshipped`#`order line \${id}: asked for \${want}, only \${room} left unshipped on this order`#'

# 11. Whitespace.
must_green "blank line added" "$UTIL_REL" \
  's#^  const accepted = \[\];#\n  const accepted = [];#'

echo
echo "─────────────────────────────────────────"
echo "caught/correct: $pass    problems: $fail"
if [ "$fail" -eq 0 ]; then
  echo "The gate detects every way of breaking the rule, and nothing else."
  exit 0
fi
echo "Gate is not trustworthy yet — see the lines above."
exit 1
