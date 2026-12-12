#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_positioning_claims.sh — proves gate_positioning_claims.js can fail.
#
#   bash gates/mutate_positioning_claims.sh
#
# ⚠️ THIS NEVER EDITS THE REAL REGISTER. An earlier version of this harness
# mutated src/config/claims.js in place and restored from a backup it had
# already taken AFTER the first mutation — which silently overwrote the live
# register with its own cleaned fixture and left blocking() empty. Everything
# here happens in a temp tree built from symlinks.
#
# ⚠️ THE BASELINE MUST BE GREEN BEFORE ANY MUTATION RUNS. The real register is
# deliberately RED (two live claims need owner decisions), and a gate that is
# already red stays red no matter what you break — every mutation would report
# a false "caught". The fixture below neutralises the two real blockers so the
# baseline is green and a RED result means the mutation actually did it.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD"
RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/src/config" "$TMP/gates"
ln -s "$ROOT/views"                    "$TMP/views"
ln -s "$ROOT/src/services"             "$TMP/src/services"
cp "$ROOT/gates/gate_positioning_claims.js" "$TMP/gates/"
cp "$ROOT/src/config/claims.js"             "$TMP/src/config/"

FIX="$TMP/src/config/claims.js"
GATE="$TMP/gates/gate_positioning_claims.js"

# ── build the green fixture ──────────────────────────────────────────────────
python3 - "$FIX" <<'PY'
import sys, re
p = sys.argv[1]; s = open(p).read()
R = "receipt: 'FIXTURE receipt, present only so the harness baseline is green.',"
s = s.replace("status: 'contradicted',\n    receipt: null,",    "status: 'substantiated',\n    " + R)
s = s.replace("status: 'unsubstantiated',\n    receipt: null,",  "status: 'substantiated',\n    " + R)
open(p, 'w').write(s)
PY
cp "$FIX" "$TMP/clean.js"; cp "$GATE" "$TMP/clean_gate.js"

if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}HARNESS INVALID${OFF}  baseline fixture is not GREEN — every result below"
  echo "                 would be a false 'caught'. Fix the fixture, do not read on."
  node "$GATE" 2>&1 | tail -20
  exit 1
fi
echo "${GRN}baseline GREEN${OFF}  (fixture register, real blockers neutralised)"
echo

PASS=0; BROKE=0
mutate() { # label  python-expr-file  expect
  local label="$1" expect="$3"
  python3 - "$FIX" <<PY
import sys
p = sys.argv[1]; s = open(p).read()
$2
open(p,'w').write(s)
PY
  node "$GATE" >/dev/null 2>&1; local rc=$?
  local got; [ $rc -ne 0 ] && got=RED || got=GREEN
  if [ "$got" = "$expect" ]; then
    PASS=$((PASS+1)); printf '  %sok%s     %-46s -> %s\n' "$GRN" "$OFF" "$label" "$got"
  else
    BROKE=$((BROKE+1)); printf '  %sBROKEN%s %-46s -> got %s, want %s\n' "$RED" "$OFF" "$label" "$got" "$expect"
  fi
  cp "$TMP/clean.js" "$FIX"; cp "$TMP/clean_gate.js" "$GATE"
}

echo "must go RED — the gate has to notice these:"
mutate "a claim is flagged contradicted" \
  "s = s.replace(\"status: 'owner_stated',\", \"status: 'contradicted',\", 1)" RED
mutate "substantiated claim loses its receipt" \
  "s = s.replace(\"receipt: 'James Martin\", \"receipt_typo: 'James Martin\", 1)" RED
mutate "two claims share an id" \
  "s = s.replace(\"id: 'warranty.erv_one_year'\", \"id: 'warranty.jmv_25_year'\", 1)" RED
mutate "a claim no longer says where it is published" \
  "s = s.replace(\"surfaces: ['pages:shipping-policy'],\", 'surfaces: [],', 1)" RED
mutate "an unknown status value slips in" \
  "s = s.replace(\"status: 'owner_stated',\", \"status: 'probably_fine',\", 1)" RED
mutate "owner-stated claim stops saying what is missing" \
  "s = s.replace(\"note: 'No warranty document\", \"note_typo: 'No warranty document\", 1)" RED
mutate "blocking() is stubbed to return nothing" \
  "s = s.replace('function blocking() {', 'function blocking() { return [];', 1)" RED
mutate "a guarded phrase is published with no register entry" \
  "s = s.replace(\"text: 'Satisfaction Guaranteed.',\", \"text: 'Something else entirely here.',\", 1)" RED

echo
echo "must STAY GREEN — a gate that cries wolf gets ignored:"
mutate "a comment is reworded" \
  "s = s.replace('THE RULE: every claim', 'THE RULE - every claim', 1)" GREEN
mutate "an unused guarded phrase is added to the list" \
  "s = s.replace(\"  'price match',\", \"  'price match',\n  'bespoke concierge valet',\", 1)" GREEN
mutate "a claim's note is reworded" \
  "s = s.replace('No warranty document exists.', 'No supplier document exists.', 1)" GREEN

echo
if [ $BROKE -gt 0 ]; then
  echo "${RED}$BROKE of $((PASS+BROKE)) mutations behaved wrongly.${OFF}"
  echo "A gate that cannot fail is decoration. Fix it before trusting a green run."
  exit 1
fi
echo "${GRN}all $PASS mutations behaved correctly.${OFF}"
echo "${YEL}note${OFF}  the real register is RED on purpose — see its two blocking entries."
