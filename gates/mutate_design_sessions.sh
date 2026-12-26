#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════
# mutate_design_sessions — does gate_design_sessions actually detect
# anything, or is it 55 checks that would stay green through a real
# defect?
#
# ⚠️ EVERY MUTATOR IS HASH-CHECKED. A mutator whose pattern no longer
# matches changes nothing, the gate stays green for the ordinary reason,
# and the harness reports "MISSED" — which reads as a hole in the gate
# when it is really a hole in the test. That mis-read has happened twice
# in this repo (the \Q interpolation defect in mutate_coupons.sh, and the
# model-edit form= mutator while gate_form_csrf was being written), so the
# hash comes first and a dead mutator is a hard FAIL, never a MISS.
#
# ⚠️ GNU vs BSD. CONSTRAINTS §27: \b \w \s \+ \? \| are GNU-only and fail
# SILENTLY on BSD sed, and `sed -i ''` (BSD) is not `sed -i` (GNU). perl is
# used throughout instead — but note perl's \Q...\E interpolates variables
# BEFORE quotemeta, so a \Q block containing ${...} never matches.
#
# The five defects below are the ones that would actually hurt:
#   1. the re-encode removed      → a polyglot reaches the disk intact
#   2. uploads land under public/ → and the web server will serve it
#   3. the slot validator neutered→ anyone books 3am Sunday
#   4. an allow-list opened up    → free text reaches the DB and the email
#   5. the escalation claim loosed→ a Passenger restart double-alerts
#   6. requireCsrf above multer   → every booking rejected, the /trade bug
# ══════════════════════════════════════════════════════════════════════
set -uo pipefail
cd "$(dirname "$0")/.."

GATE="gates/gate_design_sessions.js"
TMP="$(mktemp -d)"
trap 'restore_all; rm -rf "$TMP"' EXIT

FILES=(
  "src/utils/sessionUploads.js"
  "src/config/sessionSlots.js"
  "src/jobs/sessionReminders.js"
  "src/routes/designSession.js"
  "package.json"
  "session_reminders.sh"
  "views/pages/design-session.ejs"
)

backup_all() { for f in "${FILES[@]}"; do cp "$f" "$TMP/$(echo "$f" | tr / _)"; done; }
restore_all() { for f in "${FILES[@]}"; do
  b="$TMP/$(echo "$f" | tr / _)"; [ -f "$b" ] && cp "$b" "$f"; done; }

hash_of() { md5 -q "$1" 2>/dev/null || md5sum "$1" | cut -d' ' -f1; }

PASS=0; FAIL=0

mutate() {   # name  file  perl-expr
  local name="$1" file="$2" expr="$3"
  restore_all
  local before after
  before="$(hash_of "$file")"
  perl -0pi -e "$expr" "$file"
  after="$(hash_of "$file")"

  if [ "$before" = "$after" ]; then
    echo "  ✘ FAIL  $name"
    echo "          mutator matched NOTHING — this test proves nothing."
    FAIL=$((FAIL+1)); restore_all; return
  fi

  if node "$GATE" >/dev/null 2>&1; then
    echo "  ✘ MISSED $name"
    echo "          the gate stayed GREEN with this defect in place."
    FAIL=$((FAIL+1))
  else
    echo "  ✔ caught  $name"
    PASS=$((PASS+1))
  fi
  restore_all
}

echo "mutate_design_sessions — negative-testing gate_design_sessions"
echo

backup_all

echo "── baseline ──"
if node "$GATE" >/dev/null 2>&1; then
  echo "  ✔ gate is GREEN before any mutation"
else
  echo "  ✘ gate is already RED — fix that before trusting this harness"
  exit 1
fi
echo

echo "── mutations ──"

# 1. The load-bearing defence. Hand back the original bytes instead of a
#    re-encode: every extension and MIME check still passes, and the
#    appended <?php survives to the disk.
mutate "re-encode removed — the polyglot survives" \
  "src/utils/sessionUploads.js" \
  's{const out = await sharp\(}{const out = buf; await sharp(}'

# 2. Same re-encode, kept, but written somewhere the web server serves.
mutate "uploads redirected into public/" \
  "src/utils/sessionUploads.js" \
  "s{'private-uploads', 'sessions'}{'public', 'images', 'uploads'}"

# 3. The posted datetime treated as a fact.
mutate "isBookableSlot always true" \
  "src/config/sessionSlots.js" \
  's!  const want = new Date\(iso\);!  return true;\n  const want = new Date(iso);!'

# 4. The questionnaire allow-list opened up — free text reaches the DB and
#    the notification email.
mutate "validAnswer passes anything through" \
  "src/config/sessionSlots.js" \
  's{return Object\.prototype\.hasOwnProperty\.call\(map, v\) \? v : null;}{return v;}'

# 5. The dead-man switch loses its conditional claim: two Passenger
#    processes both alert, or a restart re-alerts on every pass.
mutate "escalation claim no longer conditional" \
  "src/jobs/sessionReminders.js" \
  's{WHERE id = \? AND escalated_at IS NULL}{WHERE id = ?}'

# 6. The defect that actually shipped: sharp used at runtime and declared
#    nowhere, so it resolves only where it happens to be installed globally.
mutate "sharp undeclared in package.json" \
  "package.json" \
  's!    "sharp": "\^0\.33\.5",\n!!'

# 7. The guard that keeps a missing sharp from taking the storefront down at
#    boot, removed.
mutate "sharp hoisted back to a top-level require" \
  "src/utils/sessionUploads.js" \
  's!function getSharp\(\) \{!function _getSharpDisabled() {!'

# 8. Half-hour slots would start off the hour, so a cron at minute 5 would no
#    longer catch the escalation promptly. The gate must notice.
mutate "SLOT_STEP_MINS dropped to 30 — slots leave the hour" \
  "src/config/sessionSlots.js" \
  's!const SLOT_STEP_MINS = 60;!const SLOT_STEP_MINS = 30;!'

# 9. The schedule in the script drifting away from the grid it depends on.
mutate "cron line changed back to every minute" \
  "session_reminders.sh" \
  's!^#   5 \* \* \* \* !#   * * * * * !m'

# 10. The defect that shipped: slots built in the PROCESS zone, which on this
#     server is UTC, publishing 7am-noon Eastern as "noon to five".
mutate "slot hours built in the process zone again" \
  "src/config/sessionSlots.js" \
  's!const slot = zonedToUtc\(cal\.year, cal\.month, cal\.day, h\);!const slot = new Date(cal.year, cal.month - 1, cal.day, h, 0, 0, 0);!'

# 11. A customer-facing time printed without naming the zone.
mutate "booking page prints a time with no zone" \
  "views/pages/design-session.ejs" \
  "s!slots\\.timeLabel\\(t\\.at\\)!t.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })!"

# 12. The exact defect that made /trade/apply reject every applicant.
mutate "requireCsrf hoisted above multer" \
  "src/routes/designSession.js" \
  's{\(req, res, next\) => sessions\.uploadMiddleware}{requireCsrf, (req, res, next) => sessions.uploadMiddleware}'

restore_all

echo
echo "$PASS caught, $FAIL not."
if [ "$FAIL" -gt 0 ]; then
  echo "RED — the gate does not detect everything it claims to."
  exit 1
fi
echo "GREEN — every planted defect was caught."
