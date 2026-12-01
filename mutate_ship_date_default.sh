#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_ship_date_default.sh — attack gate_ship_date_default.js.
#
#   cd "/path/to/BVO Node.js" && bash mutate_ship_date_default.sh
#
# WHAT IT PROVES. The gate freezes the clock at 8:30pm EST and asserts the
# default ship date is still THAT day. That is the right shape — the defect is
# invisible at every hour the test suite normally runs — but a time-travelling
# assertion can still be toothless if it would pass on the broken code too. So
# mutation 1 restores the original `toISOString()` expression, and the gate
# must go RED.
#
# Mutations 2-4 cover the plausible WRONG fixes: using server-local time (which
# is UTC on this host, so it looks fixed and is not), hardcoding a -5 offset
# (breaks every summer), and pointing DEFAULT_TZ at UTC.
#
# THREE FILES are mutated across the set; all three are restored on every exit
# path including Ctrl-C. Every mutation reports "BROKEN (no match)" rather than
# a reassuring CAUGHT if its anchor has moved.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")" || exit 1

RULES=src/services/carrierRules.js
CTRL=src/controllers/shippingController.js
VIEW=views/pages/admin/shipping/create.ejs
GATE=gates/gate_ship_date_default.js

RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

B1=$(mktemp); B2=$(mktemp); B3=$(mktemp)
cp "$RULES" "$B1"; cp "$CTRL" "$B2"; cp "$VIEW" "$B3"
restore() { cp "$B1" "$RULES"; cp "$B2" "$CTRL"; cp "$B3" "$VIEW"; rm -f "$B1" "$B2" "$B3"; }
trap restore EXIT INT TERM

caught=0; missed=0; broken=0

if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}ABORT:${OFF} $GATE is RED on the unmutated tree — fix that first."
  exit 1
fi
echo "${GRN}baseline${OFF}  gate is green on clean code"
echo

# $1 = name, $2 = target file, $3 = node expression on string `s`
mutate() {
  local name="$1" file="$2" expr="$3"
  restore_quiet() { cp "$B1" "$RULES"; cp "$B2" "$CTRL"; cp "$B3" "$VIEW"; }
  restore_quiet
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

echo "--- the original defect ---"

# 1. THE BUG ITSELF, restored inside the helper.
mutate "todayInTz() back to toISOString() (the UTC defect)" "$RULES" "
  const L='  return _localNow(tz).date;';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"  return new Date().toISOString().split('T')[0];\");
"

echo
echo "--- the plausible WRONG fixes ---"

# 2. Server-local time. Looks like a fix, is UTC on a UTC host — which is
#    what Hostinger runs, so the bug would survive the 'fix' untouched.
mutate "server-local date instead of a named zone" "$RULES" "
  const L='  return _localNow(tz).date;';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,
    '  const d = new Date();\n' +
    '  return d.getFullYear() + \'-\' + String(d.getMonth()+1).padStart(2,\'0\') + \'-\' + String(d.getDate()).padStart(2,\'0\');');
"

# 3. Hardcoded -5 offset. Right in winter, an hour wrong all summer.
mutate "hardcoded -5 offset instead of the IANA zone" "$RULES" "
  const L='  return _localNow(tz).date;';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,
    '  const d = new Date(Date.now() - 5*3600*1000);\n' +
    '  return d.toISOString().split(\'T\')[0];');
"

# 4. The zone itself pointed at UTC.
mutate "DEFAULT_TZ switched to UTC" "$RULES" "
  const L=\"const DEFAULT_TZ = 'America/New_York';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"const DEFAULT_TZ = 'UTC';\");
"

# 5. Helper no longer exported — the view would fall back to blank forever.
mutate "todayInTz no longer exported" "$RULES" "
  const L='  todayInTz,\n';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

echo
echo "--- the wiring ---"

# 6. Controller stops supplying it; the field silently renders empty.
mutate "controller no longer passes defaultShipDate" "$CTRL" "
  const L='    defaultShipDate:     carrierRules.todayInTz(),';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

# 7. The view goes back to computing it itself.
mutate "view computes the date itself again" "$VIEW" "
  const L=\"value=\\\"<%= typeof defaultShipDate !== 'undefined' ? defaultShipDate : '' %>\\\"\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"value=\\\"<%= new Date().toISOString().split('T')[0] %>\\\"\");
"

# 8. The client-side fallback reverts — same rollover, on the pickup date.
mutate "client-side todayLocal() reverts to toISOString" "$VIEW" "
  const L='  var today = todayLocal();';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"  var today = new Date().toISOString().split('T')[0];\");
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
