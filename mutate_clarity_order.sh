#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_clarity_order.sh — attack section 6 of gate_analytics_tags.js.
#
#   cd "/path/to/BVO Node.js" && bash mutate_clarity_order.sh
#
# WHAT IT PROVES. Section 6 asserts tag ORDER by rendering the layout head and
# measuring byte offsets in the HTML. An assertion like that is easy to write
# in a way that can never fail — compare two offsets that are always in the
# same order, or slice a block that is always found. So each mutation below
# reintroduces one specific wrong state and the gate must go RED for it.
#
# WHY NODE AND NOT sed. These mutations move a 40-line EJS block between two
# places in the file. sed on multi-line blocks is how you get a mutation that
# silently does nothing and reports a false pass. Each mutation here matches on
# explicit markers and FAILS LOUDLY if the markers have moved, printing
# "BROKEN (no match)" rather than a reassuring CAUGHT.
#
# The layout is restored on every exit path, including Ctrl-C.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")" || exit 1

LAY=views/layouts/main.ejs
GATE=gates/gate_analytics_tags.js
BAK=$(mktemp)
RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

cp "$LAY" "$BAK"
restore() { cp "$BAK" "$LAY"; rm -f "$BAK"; }
trap restore EXIT INT TERM

caught=0; missed=0; broken=0

# Confirm the gate is GREEN before any mutation. A gate that is already red
# would "catch" every mutation for the wrong reason.
if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}ABORT:${OFF} $GATE is RED on the unmutated tree — fix that first."
  exit 1
fi
echo "${GRN}baseline${OFF}  gate is green on clean code"
echo

# $1 = name, $2 = node expression operating on the string `s`
mutate() {
  local name="$1" expr="$2"
  cp "$BAK" "$LAY"
  if ! node -e "
    const fs=require('fs'); const f='$LAY';
    let s=fs.readFileSync(f,'utf8'); const before=s;
    $expr
    if (s===before) { process.exit(3); }
    fs.writeFileSync(f,s);
  " 2>/dev/null; then
    echo "  ${YEL}BROKEN (no match)${OFF}  $name"
    echo "        the mutation changed nothing — its markers have moved."
    echo "        This is NOT a pass. Repair the marker before trusting the gate."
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

# Shared helper: lift the Clarity block out, return [rest, block].
LIFT="
  const A='  <!-- Microsoft Clarity -->';
  const B='  <!-- SEO -->';
  const a=s.indexOf(A), b=s.indexOf(B);
  if(a<0||b<0||b<a) process.exit(3);
  const block=s.slice(a,b);
  const rest=s.slice(0,a)+s.slice(b);
"

echo "--- the reordering itself ---"

# 1. Put it back where it was: below the GA4 flush, above the csrf meta.
#    This is the exact state shipped before 2026-11-30.
mutate "Clarity moved back to the bottom of <head> (the pre-fix state)" "
  $LIFT
  const CSRF='  <meta name=\"csrf-token\"';
  const c=rest.indexOf(CSRF);
  if(c<0) process.exit(3);
  s = rest.slice(0,c) + block + rest.slice(c);
"

# 2. Hoisted ABOVE the CSP meta tag. Reads as 'even earlier, even better' and
#    quietly drops the first third-party script out of the meta policy.
mutate "Clarity hoisted above the CSP meta tag (outside the policy)" "
  $LIFT
  const CSP='  <%/* CSP as a meta tag';
  const c=rest.indexOf(CSP);
  if(c<0) process.exit(3);
  s = rest.slice(0,c) + block + rest.slice(c);
"

# 3. Behind GA4 only. A half-revert is the likely accident, and it must fail
#    just as hard as a full one.
mutate "Clarity dropped behind the GA4 bootstrap only" "
  $LIFT
  const GA='  <!-- Meta Pixel -->';
  const c=rest.indexOf(GA);
  if(c<0) process.exit(3);
  s = rest.slice(0,c) + block + rest.slice(c);
"

echo
echo "--- the preconnect ---"

# 4. The mistake caught while writing this change.
mutate "crossorigin added to the preconnect (warms the wrong pool)" "
  const P='<link rel=\"preconnect\" href=\"https://www.clarity.ms\">';
  if(s.indexOf(P)<0) process.exit(3);
  s = s.replace(P, '<link rel=\"preconnect\" href=\"https://www.clarity.ms\" crossorigin>');
"

# 5. Dropped entirely.
mutate "preconnect deleted" "
  const P='  <link rel=\"preconnect\" href=\"https://www.clarity.ms\">\n';
  if(s.indexOf(P)<0) process.exit(3);
  s = s.replace(P,'');
"

# 6. Preconnect left AFTER the injection, where it warms nothing.
mutate "preconnect moved below the script (warms nothing)" "
  const P='  <link rel=\"preconnect\" href=\"https://www.clarity.ms\">\n';
  const E='  <% } %>';
  if(s.indexOf(P)<0) process.exit(3);
  s = s.replace(P,'');
  const ci=s.indexOf('clarity.ms/tag/');
  const e=s.indexOf(E, ci);
  if(ci<0||e<0) process.exit(3);
  s = s.slice(0,e) + P + s.slice(e);
"

echo
echo "--- the trail back ---"

# 7. The marker at the old location is the only thing telling the next reader
#    that this position is deliberate.
mutate "the 'WAS HERE' marker at the old location removed" "
  if(s.indexOf('MICROSOFT CLARITY WAS HERE')<0) process.exit(3);
  s = s.replace('MICROSOFT CLARITY WAS HERE','(removed)');
"

# 8. The guard itself. Section 1 owns this, but a mutation that deletes the
#    guard while leaving the tag must not sail through section 6 either.
mutate "the clarityId guard removed (tag emits with an empty id)" "
  const G='<% if (typeof clarityId !== \'undefined\' && clarityId) { %>';
  if(s.indexOf(G)<0) process.exit(3);
  s = s.replace(G,'<% if (true) { %>');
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
