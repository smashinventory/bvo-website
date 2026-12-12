#!/usr/bin/env bash
# Mutation harness for gate_entity_segregation.js.
#
# A gate nobody has watched fail is not evidence. Each case below breaks ONE
# thing the gate claims to protect and asserts the gate notices. Two cases
# assert the opposite — that the gate stays GREEN where it should, because a
# gate that fails on correct code gets switched off within a week.
#
# The first run of this gate shipped with a false red: it searched
# gate_structured_data.js for a bare 'Store' literal, which that file does not
# contain because its check reads "@type":"Store". Case 7 exists so that
# class of mistake is caught by machine rather than by eye.
#
# Usage:  bash gates/mutate_entity_segregation.sh
set -uo pipefail
cd "$(dirname "$0")/.."

GATE=gates/gate_entity_segregation.js
CFG=config/segregation.json
SIB=gates/gate_structured_data.js
VIEW=views/pages/cart.ejs
PUBJS=public/js/site.js

pass=0; fail=0
TMP=$(mktemp -d)

# Snapshot everything any case touches, and put it all back no matter how we
# leave. Without this a failed assertion mid-run leaves the repo mutated, and
# the next thing to read it is a person who thinks it is real.
[ -f "$CFG" ] && cp "$CFG" "$TMP/cfg.json"
cp "$SIB" "$TMP/sib.js"; cp "$VIEW" "$TMP/view.ejs"; cp "$PUBJS" "$TMP/pub.js"
restore() {
  if [ -f "$TMP/cfg.json" ]; then cp "$TMP/cfg.json" "$CFG"; else rm -f "$CFG"; fi
  cp "$TMP/sib.js" "$SIB"; cp "$TMP/view.ejs" "$VIEW"; cp "$TMP/pub.js" "$PUBJS"
}
trap 'restore; rm -rf "$TMP"' EXIT

# A sane baseline the mutations are applied on top of: configured, clean.
baseline() {
  cat > "$CFG" <<'JSON'
{ "terms": ["Northgate Bath Gallery"], "domains": ["northgate-example.com"],
  "phones": ["7705550100"], "acknowledged": false }
JSON
}

# want=CATCH -> the gate must exit non-zero.  want=GREEN -> it must exit zero.
check() {
  local name="$1" want="$2"
  local out rc
  out=$(node "$GATE" 2>&1); rc=$?
  if { [ "$want" = CATCH ] && [ $rc -ne 0 ]; } || { [ "$want" = GREEN ] && [ $rc -eq 0 ]; }; then
    echo "  ok     $name"; pass=$((pass+1))
  else
    echo "  BROKEN $name  (wanted $want, gate exited $rc)"
    echo "$out" | sed 's/^/           /' | tail -6
    fail=$((fail+1))
  fi
  restore
}

echo "--- mutations that must be CAUGHT ---"

baseline; rm -f "$CFG"
check "config file missing" CATCH

baseline; echo '{ "terms": [' > "$CFG"
check "config file is not valid JSON" CATCH

baseline
cat > "$CFG" <<'JSON'
{ "terms": [], "domains": [], "phones": [], "acknowledged": false }
JSON
check "empty list with acknowledged false (undecided, not decided-empty)" CATCH

baseline
cat > "$CFG" <<'JSON'
{ "terms": ["X"], "domains": [], "phones": [], "acknowledged": false }
JSON
check "a one-character term that would match everything" CATCH

baseline
printf '\n<p>Visit Northgate Bath Gallery in person</p>\n' >> "$VIEW"
check "the entity named in rendered view markup" CATCH

baseline
printf '\n/* see northgate-example.com */\n' >> "$PUBJS"
check "the entity domain in client-side JS (ships verbatim, never stripped)" CATCH

baseline
printf '\n<!-- call 770-555-0100 for the showroom -->\n' >> "$VIEW"
check "the entity phone in an HTML comment (HTML comments reach the browser)" CATCH

baseline
perl -0pi -e "s/for \(const forbidden of \['LocalBusiness', 'openingHours'\]\)/for (const forbidden of ['openingHours'])/" "$SIB"
check "sibling gate stops forbidding LocalBusiness" CATCH

baseline
perl -0pi -e "s/never declares \@type Store/never declares a storefront type/" "$SIB"
check "sibling gate's Store assertion renamed away" CATCH

echo
echo "--- things that must stay GREEN (a gate that cries wolf gets deleted) ---"

baseline
cat > "$CFG" <<'JSON'
{ "terms": [], "domains": [], "phones": [], "acknowledged": true }
JSON
check "empty list that is empty ON PURPOSE" GREEN

baseline
printf '\n<%%# Northgate Bath Gallery must never be named here %%>\n' >> "$VIEW"
check "the entity named in a SERVER-SIDE EJS comment (never reaches the browser)" GREEN

baseline
check "a configured list with nothing to find" GREEN

echo
echo "pass=$pass broken=$fail"
[ "$fail" -eq 0 ] || exit 1
