#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_shipment_charge_split.sh — attack gate_shipment_charge_split.js.
#
#   cd "/path/to/BVO Node.js" && bash mutate_shipment_charge_split.sh
#
# WHAT IT PROVES. The gate's job is to catch a positional INSERT going out of
# step, because mysql2 binds by position: a missing placeholder does not throw,
# it shifts every later value one column left and writes plausible nonsense.
# Mutation 1 is exactly that — drop one placeholder — and the gate must go RED.
#
# The rest cover the other ways this goes quietly wrong: a column removed from
# the list, the values reordered, NULL collapsed to 0 (which would claim a
# shipment carried no insurance), a NOT NULL column in the migration, the
# canonical CREATE left out of step with the ALTER, and the view guarding on
# truthiness so a pre-migration NULL renders "$NaN freight".
#
# FOUR FILES are mutated; all are restored on every exit path including Ctrl-C.
# Anchors that have moved report "BROKEN (no match)", never a quiet pass.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")" || exit 1

CTRL=src/controllers/shippingController.js
MIG=migrations/2026-12-01_shipment_charge_split.sql
CREATE=migrations/shipments_table.sql
VIEW=views/pages/admin/shipping/index.ejs
GATE=gates/gate_shipment_charge_split.js

RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

B1=$(mktemp); B2=$(mktemp); B3=$(mktemp); B4=$(mktemp)
cp "$CTRL" "$B1"; cp "$MIG" "$B2"; cp "$CREATE" "$B3"; cp "$VIEW" "$B4"
restore() { cp "$B1" "$CTRL"; cp "$B2" "$MIG"; cp "$B3" "$CREATE"; cp "$B4" "$VIEW"; }
cleanup() { restore; rm -f "$B1" "$B2" "$B3" "$B4"; }
trap cleanup EXIT INT TERM

caught=0; missed=0; broken=0

if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}ABORT:${OFF} $GATE is RED on the unmutated tree — fix that first."
  exit 1
fi
echo "${GRN}baseline${OFF}  gate is green on clean code"
echo

mutate() {
  local name="$1" file="$2" expr="$3"
  restore
  if ! node -e "
    const fs=require('fs'); const f='$file';
    let s=fs.readFileSync(f,'utf8'); const before=s;
    $expr
    if (s===before) process.exit(3);
    fs.writeFileSync(f,s);
  " 2>/dev/null; then
    echo "  ${YEL}BROKEN (no match)${OFF}  $name"
    echo "        the mutation changed nothing — its anchor has moved."
    echo "        This is NOT a pass. Repair the anchor before trusting the gate."
    broken=$((broken+1)); return
  fi
  if node "$GATE" >/dev/null 2>&1; then
    echo "  ${RED}NOT CAUGHT${OFF}  $name"
    missed=$((missed+1))
  else
    echo "  ${GRN}CAUGHT${OFF}      $name"
    caught=$((caught+1))
  fi
}

echo "--- the positional INSERT ---"

# 1. THE CLASSIC. One placeholder short. Binds every later value one column
#    left; MySQL does not complain.
mutate "one placeholder dropped from VALUES" "$CTRL" "
  const L='VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, NOW(), NOW())';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, L.replace('?,?,?,', '?,?,'));
"

# 2. A column listed with no value behind it.
mutate "a column listed but no value supplied" "$CTRL" "
  const L='        (insured         === null || insured         === undefined) ? null : (insured ? 1 : 0),';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

# 3. Column removed from the list while the value stays — the mirror image.
mutate "insurance_charge removed from the column list" "$CTRL" "
  const L='          freight_charge, insurance_charge, insured, status,';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '          freight_charge, insured, status,');
"

# 4. Order swapped. Counts still agree; freight lands in the insurance
#    column and vice versa. Only a positional assertion sees this.
mutate "freight and insurance columns swapped" "$CTRL" "
  const L='          freight_charge, insurance_charge, insured, status,';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '          insurance_charge, freight_charge, insured, status,');
"

echo
echo "--- NULL vs zero ---"

# 5. The semantic one. An absent field becomes 0, which asserts the
#    shipment carried no insurance rather than that nobody recorded it.
mutate "absent insuranceCharge collapses to 0 instead of NULL" "$CTRL" "
  const L='        (insuranceCharge === null || insuranceCharge === undefined) ? null : Number(insuranceCharge),';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '        Number(insuranceCharge) || 0,');
"

# 6. insured false stops being recorded as a decision.
mutate "insured false treated as absent" "$CTRL" "
  const L='        (insured         === null || insured         === undefined) ? null : (insured ? 1 : 0),';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '        insured ? 1 : null,');
"

echo
echo "--- the migration and the drift guard ---"

# 7. NOT NULL on an existing table — needs a default, and any default here
#    lies about every row booked before today.
mutate "freight_charge declared NOT NULL" "$MIG" "
  const L='  ADD COLUMN freight_charge   DECIMAL(10,2) NULL';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '  ADD COLUMN freight_charge   DECIMAL(10,2) NOT NULL DEFAULT 0');
"

# 8. THE DRIFT. The ALTER ships, the canonical CREATE does not — exactly how
#    the status ENUM mismatch happened.
mutate "shipments_table.sql left out of step with the ALTER" "$CREATE" "
  const L='  insurance_charge        DECIMAL(10,2) NULL,\n';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

echo
echo "--- the view ---"

# 9. Truthiness instead of a positive number: a NULL row renders NaN.
mutate "view guards on truthiness, so NULL renders \$NaN" "$VIEW" "
  const L='<% if (Number(s.insurance_charge) > 0) { %>';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '<% if (s.insurance_charge) { %>');
"

echo
echo "═══ result ═════════════════════════════════════════════════════════════"
echo "  caught: $caught   not caught: $missed   broken: $broken"
if [ "$missed" -eq 0 ] && [ "$broken" -eq 0 ]; then
  echo "${GRN}every mutation was caught.${OFF}"
  exit 0
fi
echo "${RED}the gate has holes — do not push.${OFF}"
exit 1
