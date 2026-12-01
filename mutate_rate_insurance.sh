#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# mutate_rate_insurance.sh — attack gate_rate_insurance.js.
#
#   cd "/path/to/BVO Node.js" && bash mutate_rate_insurance.sh
#
# WHAT IT PROVES. The gate runs the real renderRates() out of create.ejs and
# asserts on the HTML it produces. That is the right shape for this defect —
# it was an assignment-order bug no regex could see — but an executing gate
# can still be toothless if its assertions happen to hold under the broken
# code too. So each mutation below reintroduces one specific wrong behaviour,
# starting with the exact 2026-11-30 defect, and the gate must go RED.
#
# Mutation 1 IS THE ORIGINAL BUG, restored verbatim: two slots, two-way test,
# else-overwrites-std. If the gate does not catch that one, nothing else here
# matters.
#
# Markers are explicit and every mutation FAILS LOUDLY as "BROKEN (no match)"
# if its anchor has moved, rather than reporting a reassuring CAUGHT.
# create.ejs is restored on every exit path, including Ctrl-C.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail
cd "$(dirname "$0")" || exit 1

VIEW=views/pages/admin/shipping/create.ejs
GATE=gates/gate_rate_insurance.js
BAK=$(mktemp)
RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; OFF=$'\033[0m'

cp "$VIEW" "$BAK"
restore() { cp "$BAK" "$VIEW"; rm -f "$BAK"; }
trap restore EXIT INT TERM

caught=0; missed=0; broken=0

if ! node "$GATE" >/dev/null 2>&1; then
  echo "${RED}ABORT:${OFF} $GATE is RED on the unmutated tree — fix that first."
  exit 1
fi
echo "${GRN}baseline${OFF}  gate is green on clean code"
echo

# $1 = name, $2 = node expression operating on the string `s`
mutate() {
  local name="$1" expr="$2"
  cp "$BAK" "$VIEW"
  if ! node -e "
    const fs=require('fs'); const f='$VIEW';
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

echo "--- the original defects ---"

# 1. THE 2026-12-01 BUG. Key the offer bucket on CARRIER instead of
#    offerId. Every surcharge the carrier returned then lands in one pile
#    and gets summed — $70 where $35 is owed — and the insured/uninsured
#    twins collapse into a single slot.
mutate "offers keyed by carrier again (the 2026-12-01 double-count)" "
  const L=\"    var oid = String(r.offerId || ('__no_offer_' + offerIds.length));\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '    var oid = titleCase(strField(r.carrier));');
"

# 2. THE ONE THAT SHIPS FREIGHT UNINSURED. Drop the mode preference, so
#    the first offer encountered wins — which is the uninsured twin.
mutate "mode preference removed (books the UNINSURED twin)" "
  const A='    var curFits = (cur.extras > 0) === wantInsured;';
  const B='    g.conflicts.push(slot);                             // genuinely ambiguous';
  const a=s.indexOf(A), b=s.indexOf(B);
  if(a<0||b<0||b<a) process.exit(3);
  s = s.slice(0,a) + '    return;\n' + s.slice(b+B.length);
"

# 3. Prefer the WRONG variant — insured mode picks the plain offer.
mutate "insured/uninsured preference inverted" "
  const L='  var wantInsured = (_insuranceMode === \'insured\');';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '  var wantInsured = (_insuranceMode !== \'insured\');');
"

# 4. Treat everything as a shipping service — the insurance row becomes a
#    rate again and lands in a price column.
mutate "every product treated as a service (surcharges become rates)" "
  const A='    var isService = (r.transitDays !== null && r.transitDays !== undefined)';
  const B='                 || !!r.estimatedDelivery;';
  const a=s.indexOf(A), b=s.indexOf(B);
  if(a<0||b<0||b<a) process.exit(3);
  s = s.slice(0,a) + '    var isService = true;' + s.slice(b+B.length);
"

# 5. Two services inside one offer stop being flagged.
mutate "duplicate service inside one offer no longer counted" "
  const L='    if (o.service) { o.dupes++; return; }';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'    if (o.service) { return; }');
"

echo
echo "--- the money must agree in three places ---"

# 6. Stop carrying the chosen offer's surcharge onto its service rate.
mutate "surcharge no longer attached to the chosen offer (booking wrong)" "
  const L='      o.service.insuranceCharge = o.extras;';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

# 7. The row note sums across the carrier's offers again rather than
#    reading the offer actually on screen.
mutate "row note sums across offers instead of reading the shown one" "
  const L='    var offExtras  = shownOffer ? shownOffer.extras : 0;';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '    var offExtras  = (g.std?g.std.extras:0)+(g.gtd?g.gtd.extras:0);');
"

# 8. Insurance asked for, none offered, and the row says nothing — an
#    uninsured price under an \"includes insurance\" banner.
mutate "the 'no insured rate' warning removed" "
  const L='      + (g.uninsuredFallback';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '      + (false');
"

# 5. Table shows the bare carrier rate while the surcharge is still billed.
mutate "price column drops the surcharge" "
  const L='      var tot = (Number(r.totalCharge) || 0) + (Number(r.insuranceCharge) || 0);';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'      var tot = Number(r.totalCharge) || 0;');
"

# 6. The single definition of 'what gets billed' quietly loses the surcharge.
mutate "selectedTotal() returns freight only" "
  const L='  return (Number(r.totalCharge) || 0) + (Number(r.insuranceCharge) || 0);';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'  return Number(r.totalCharge) || 0;');
"

# 7. Booking reverts to the bare rate — the stored cost drifts below invoice.
mutate "booking sends the bare freight rate" "
  const L='      totalCharge:          selectedTotal(_selected),';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'      totalCharge:          _selected.totalCharge,');
"

# 8. Confirm screen and booking disagree: approve one figure, book another.
mutate "confirm screen shows a different figure from the booking" "
  const L='money(selectedTotal(r))';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'money(r.totalCharge)');
"

echo
echo "--- the two quotes, and the toggle ---"

# 9. The insured payload built independently instead of copied from body.
mutate "insured payload hand-built instead of copied from body" "
  const L='var payload = Object.assign({}, body, {';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'var payload = Object.assign({}, {');
"

# 10. Quotes fired sequentially — the two states no longer share a moment.
mutate "quotes fired sequentially rather than together" "
  const L='Promise.all([ shop(false), wantInsured ? shop(true) : Promise.resolve(null) ])';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'shop(false).then(function(u){ return (wantInsured?shop(true):Promise.resolve(null)).then(function(i){ return [u,i]; }); })');
"

# 11. Declared value left on the uninsured leg — both quotes insured.
mutate "declaredValue not zeroed on the uninsured quote" "
  const L='declaredValue: insure ? _declaredValue : 0,';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'declaredValue: _declaredValue,');
"

# 12. Selection survives a mode flip — books an offer ID from the other quote.
mutate "selection kept across a mode flip (offer ID from the other quote)" "
  const M='function applyRateMode(mode) {';
  const i=s.indexOf(M); if(i<0) process.exit(3);
  const L='  _selected      = null;';
  const j=s.indexOf(L,i); if(j<0) process.exit(3);
  s = s.slice(0,j) + s.slice(j+L.length);
"

# 13. Toggle enabled regardless of whether an insured quote exists.
mutate "toggle enabled even when the insured quote failed" "
  const L='    box.disabled = true;';
  if(s.split(L).length < 3) process.exit(3);
  s = s.split(L).join('    box.disabled = false;');
"

echo
echo "--- the unbookable UPS rate ---"

# 14. The rule gone entirely — the $118 line becomes clickable again.
mutate "the UPS rule removed (the broken rate becomes bookable)" "
  const A='var _UNBOOKABLE_RULES = [';
  const B='];';
  const a=s.indexOf(A); if(a<0) process.exit(3);
  const b=s.indexOf(B,a); if(b<0) process.exit(3);
  s = s.slice(0,a) + 'var _UNBOOKABLE_RULES = [' + s.slice(b);
"

# 15. THE SCOPE MISTAKE. Drop productType from the rule and every
#     legitimate UPS SMALLPACK rate is greyed out too.
mutate "rule no longer scoped to LTL (greys out valid SMALLPACK UPS)" "
  const L=\"    productType:  'LTL',\";
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
"

# 16. Blocked rates hidden instead of shown — the silent-drop failure.
mutate "blocked rate hidden rather than shown struck through" "
  const L='        return \'<span class=\"ship-rate-blocked\">\$\' + money(tot) + \'</span>\';';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L, '        return \'\';');
"

# 17. Still rendered as a button — looks disabled, is not.
mutate "blocked rate still rendered as a clickable button" "
  const L='      if (unbookableReason(r, _pt)) {';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'      if (false) {');
"

# 18. The reason line dropped — greyed out with no explanation teaches
#     the next person nothing, which is the entire purpose here.
mutate "the on-row reason removed (greyed with no explanation)" "
  const L='\'<div class=\"ship-rate-blocked-why\">&#9888; \' + esc(blockedWhy) + \'</div>\'';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,\"''\");
"

# 19. The guard inside selectRate removed — markup is then the only
#     defence, which is one refactor from none.
mutate "selectRate() guard removed (markup is the only defence)" "
  const L='  if (why) { alert(why); return; }';
  if(s.indexOf(L)<0) process.exit(3);
  s = s.replace(L,'');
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
