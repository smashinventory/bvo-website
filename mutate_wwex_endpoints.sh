#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_wwex_endpoints.sh — attack gate_wwex_endpoints.js.
#
#   cd "/path/to/BVO Node.js" && bash mutate_wwex_endpoints.sh
#
# WHAT IT PROVES. The gate loads wwexService twice, once per environment, and
# asserts the three endpoints it resolved. Mutation 1 restores the exact wrong
# production host that sat in this file unexercised for three months. If the
# gate does not catch that one, nothing else here matters.
#
# The rest cover the ways this specific file goes wrong: a staging value left
# on the production branch, a production host on the staging branch (which
# would book real freight from a machine nobody thinks is live), and the
# default flipping so that an unset WWEX_ENV means production.
#
# wwexService.js is restored on every exit path, including Ctrl-C.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")" || exit 1

SVC=src/services/wwexService.js
GATE=gates/gate_wwex_endpoints.js
BAK=$(mktemp)
RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

cp "$SVC" "$BAK"
restore() { cp "$BAK" "$SVC"; rm -f "$BAK"; }
trap restore EXIT INT TERM

caught=0; missed=0; broken=0

if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}ABORT:${OFF} $GATE is RED on the unmutated tree — fix that first."
  exit 1
fi
echo "${GRN}baseline${OFF}  gate is green on clean code"
echo

mutate() {
  local name="$1" expr="$2"
  cp "$BAK" "$SVC"
  if ! node -e "
    const fs=require('fs'); const f='$SVC';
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

# 1. THE BUG. The production host derived from staging by dropping the
#    'staging-' prefix. Wrong since the integration was written.
mutate "production API base back to speedship.wwex.com (the 3-month-old bug)" "
  const L=\"  ? 'https://www.speedship.com/svc'\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"  ? 'https://speedship.wwex.com/svc'\");
"

# 2. The same mistake with a plausible near-miss — no www.
mutate "production API base missing the www" "
  const L=\"'https://www.speedship.com/svc'\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"'https://speedship.com/svc'\");
"

# 3. Trailing slash — flows are appended as \`\${API_BASE}/\${flowName}\`.
mutate "trailing slash on the production API base (double slash in the path)" "
  const L=\"'https://www.speedship.com/svc'\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"'https://www.speedship.com/svc/'\");
"

echo
echo "--- the other two endpoints ---"

# 4. Staging audience against the production token host — fails in a way
#    that reads exactly like bad credentials.
mutate "staging audience left on the production branch" "
  const L=\"const AUDIENCE = WWEX_ENV === 'production' ? 'wwex-apig' : 'staging-wwex-apig';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"const AUDIENCE = 'staging-wwex-apig';\");
"

# 5. Production token host on both branches.
mutate "production token host used for staging too" "
  const L=\"  : 'https://auth.staging-wwex.com';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"  : 'https://auth.wwex.com';\");
"

# 6. THE DANGEROUS DIRECTION — staging pointed at the production API.
#    A 'test' booking would dispatch a real carrier.
mutate "staging API base pointed at PRODUCTION (test bookings become real)" "
  const L=\"  : 'https://speedship.staging-wwex.com/svc';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"  : 'https://www.speedship.com/svc';\");
"

echo
echo "--- the default must stay staging ---"

# 7. An unset or typo'd WWEX_ENV resolving to production.
mutate "the default flipped so an unset WWEX_ENV means production" "
  const L=\"const WWEX_ENV = process.env.WWEX_ENV === 'production' ? 'production' : 'staging';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"const WWEX_ENV = process.env.WWEX_ENV === 'staging' ? 'staging' : 'production';\");
"

# 8. A loose match that lets 'prod', 'Production' etc through.
mutate "loose env match (any value starting 'prod' becomes production)" "
  const L=\"const WWEX_ENV = process.env.WWEX_ENV === 'production' ? 'production' : 'staging';\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, \"const WWEX_ENV = /^prod/i.test(process.env.WWEX_ENV || '') ? 'production' : 'staging';\");
"

echo
echo "--- the export the gate reads ---"

# 9. Unfrozen — something could rewrite the live endpoints at runtime.
mutate "endpoints no longer frozen" "
  const L='exports.endpoints = Object.freeze({';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, 'exports.endpoints = ({');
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
