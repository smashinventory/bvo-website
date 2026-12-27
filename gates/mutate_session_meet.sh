#!/bin/bash
# =============================================================================
# mutate_session_meet.sh — negative test for gate_session_meet.js
#
# A gate that cannot fail is decoration. Every mutation here is a way this
# feature could realistically rot, and most of them FAIL OPEN in production:
# the booking still succeeds, the customer still gets an email, and the only
# symptom is that sessions quietly stop being video. That is the same shape as
# the JM ZIP64 outage, which is why these have to be caught by a gate rather
# than by someone noticing.
#
# CONSTRAINTS §27: macOS/BSD sed fails silently in mutation harnesses.
#                  Use perl -0pi -e throughout.
#
# Run from the repo root:  bash gates/mutate_session_meet.sh
# =============================================================================
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MEETING="$ROOT/src/config/sessionMeeting.js"
GCAL="$ROOT/src/services/googleCalendar.js"
GATE="$ROOT/gates/gate_session_meet.js"

BK=$(mktemp -d)
cp "$MEETING" "$BK/sessionMeeting.js"
cp "$GCAL"    "$BK/googleCalendar.js"

restore() { cp "$BK/sessionMeeting.js" "$MEETING"; cp "$BK/googleCalendar.js" "$GCAL"; }
trap 'restore; rm -rf "$BK"' EXIT

caught=0
total=0

expect_red() {
  local label="$1"
  total=$((total + 1))
  if node "$GATE" >/dev/null 2>&1; then
    echo "  ✗ NOT CAUGHT: $label"
  else
    echo "  ✓ caught: $label"
    caught=$((caught + 1))
  fi
  restore
}

echo ""
echo "mutate_session_meet — proving the gate bites"
echo ""

if ! node "$GATE" >/dev/null 2>&1; then
  echo "  ABORT: gate is already RED before any mutation. Fix that first."
  exit 1
fi
echo "  (baseline green)"
echo ""

# 1. Video switched back off. The form stops offering it entirely.
perl -0pi -e 's/^const VIDEO_ENABLED = true;/const VIDEO_ENABLED = false;/m' "$MEETING"
expect_red "VIDEO_ENABLED flipped back to false"

# 2. Default flips to video. Silent behaviour change for every booking.
perl -0pi -e "s/\\? \\['phone', 'google_meet'\\]/? ['google_meet', 'phone']/" "$MEETING"
expect_red "google_meet became the default mode instead of phone"

# 3. Allow-list removed — any posted string becomes the provider.
perl -0pi -e 's/return offeredModes\(\)\.includes\(s\) \? s : .phone.;/return s || "phone";/' "$MEETING"
expect_red "validMode stopped enforcing the allow-list"

# 4. THE BIG ONE. provision rethrows instead of degrading, so a Google
#    outage takes the whole booking down with it.
perl -0pi -e 's/console\.error\(.\[sessions\] Meet provisioning failed[^\n]*\n\s*return \{ provider: .phone., url: null, calendarEventId: null \};/throw e;/s' "$MEETING"
expect_red "provision() rethrows instead of degrading to phone"

# 5. conferenceDataVersion dropped. Google answers 200, creates the event,
#    and returns no Meet link at all. Fails completely open.
perl -0pi -e 's/\?conferenceDataVersion=1//' "$GCAL"
expect_red "conferenceDataVersion=1 dropped from the request URL"

# 6. Wrong conference solution key. Same silent no-link outcome.
perl -0pi -e "s/type: 'hangoutsMeet'/type: 'eventNamedHangout'/" "$GCAL"
expect_red "conferenceSolutionKey changed off hangoutsMeet"

# 7. requestId no longer tied to the booking ref, so a retry mints a
#    second conference for one appointment.
perl -0pi -e 's/requestId: `bvo-\$\{appt\.ref\}`/requestId: String(Date.now())/' "$GCAL"
expect_red "requestId no longer derived from the booking ref"

# 8. Attendees added back. Google then emails its own invite next to our
#    branded confirmation and our .ics — three messages, one appointment.
perl -0pi -e 's/(    start: \{ dateTime)/    attendees: [{ email: appt.email }],\n$1/' "$GCAL"
expect_red "attendees added, so Google duplicates our confirmation email"

# 9. describe() stops escaping, which is stored XSS in the customer's inbox.
perl -0pi -e 's/\$\{esc\(url\)\}/\${url}/' "$MEETING"
expect_red "describe() stopped escaping meeting_url"

# 10. describe() renders a Meet link even with no url behind it.
perl -0pi -e "s/if \(provider === 'google_meet' && url\)/if (provider === 'google_meet')/" "$MEETING"
expect_red "describe() offers a Meet link with no url"

# 11. The Meet link is never read off the response.
perl -0pi -e 's/const url = j\.hangoutLink/const url = null || j.nothingHere/' "$GCAL"
expect_red "hangoutLink no longer read from the Calendar response"

# 12. healthCheck claims healthy regardless — the loud alarm goes quiet.
perl -0pi -e 's/async function healthCheck\(\) \{/async function healthCheck() { return { ok: true, reason: "fine" };/' "$GCAL"
expect_red "healthCheck always reports ok"

echo ""
if [ "$caught" -eq "$total" ]; then
  echo "  $caught/$total mutations caught — gate is real."
  echo ""
  exit 0
fi
echo "  $caught/$total caught — THE GATE HAS HOLES."
echo ""
exit 1
