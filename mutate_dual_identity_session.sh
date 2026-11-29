#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════════
# mutate_dual_identity_session.sh — prove gate_session_identities.js bites.
#
# A green gate means nothing until something has been broken in front of it.
# Each mutation below is a plausible edit — valid JS, no crash, page still
# renders — that reintroduces OPEN_ITEMS #377 or weakens the fixation
# defence it was careful to keep.
#
# ── A TRAP, RECORDED (learned on mutate_wc_inventory.sh, 2026-11-26) ──────
# perl without /g substitutes the FIRST match in the file, which is very
# often a COMMENT describing the code rather than the code. The file changes
# so it is not reported BROKEN, the behaviour is untouched, and the harness
# reports NOT CAUGHT against a gate that is actually fine. sessionIdentities
# is heavily commented and quotes its own key names in prose, so every
# pattern here either takes /g or anchors on syntax that cannot appear in a
# sentence.
# ══════════════════════════════════════════════════════════════════════════
set -u
cd "$(dirname "$0")"

GATE="node gates/gate_dual_identity_session.js"
MOD="src/utils/sessionIdentities.js"
CTRL="src/controllers/accountController.js"
FAILED=0

BACKUP_DIR="$(mktemp -d)"
INFLIGHT=".mutate_dual_identity_inflight"

# Crash recovery: a run killed mid-mutation leaves a mutated file on disk.
# Same sentinel pattern as mutate_wc_inventory.sh, added there after a
# timeout left DEFAULT_SCOPE='all' in a controller.
if [ -f "$INFLIGHT" ]; then
  PREV=$(cat "$INFLIGHT")
  echo "  WARNING   previous run did not restore (killed?). Recovering from $PREV"
  [ -f "$PREV/$(basename "$MOD")" ]  && cp "$PREV/$(basename "$MOD")"  "$MOD"
  [ -f "$PREV/$(basename "$CTRL")" ] && cp "$PREV/$(basename "$CTRL")" "$CTRL"
fi
echo "$BACKUP_DIR" > "$INFLIGHT"

cp "$MOD" "$BACKUP_DIR/$(basename "$MOD")"
cp "$CTRL" "$BACKUP_DIR/$(basename "$CTRL")"
trap 'cp "$BACKUP_DIR/$(basename "$MOD")" "$MOD"; cp "$BACKUP_DIR/$(basename "$CTRL")" "$CTRL"; rm -f "$INFLIGHT"' EXIT

echo "Baseline — gate must be GREEN before mutating:"
if ! $GATE >/dev/null 2>&1; then
  echo "  ABORT     baseline is already red; fix the gate or the code first"
  exit 1
fi
echo "  OK        baseline green"
echo ""

pass() { echo "  CAUGHT    $1"; }
miss() { echo "  NOT CAUGHT $1"; FAILED=1; }

mutate() {
  local label="$1" expr="$2" target="${3:-$MOD}"
  # Restore BOTH tracked files before every mutation, so one mutation can
  # never leak into the next.
  cp "$BACKUP_DIR/$(basename "$MOD")" "$MOD"
  cp "$BACKUP_DIR/$(basename "$CTRL")" "$CTRL"
  if ! perl -0pi -e "$expr" "$target" 2>/dev/null; then
    echo "  BROKEN    $label (mutation errored — re-aim the pattern)"; FAILED=1; return
  fi
  if cmp -s "$target" "$BACKUP_DIR/$(basename "$target")"; then
    echo "  BROKEN    $label (file unchanged — pattern no longer matches)"
    FAILED=1
    cp "$BACKUP_DIR/$(basename "$target")" "$target"; return
  fi
  if $GATE >/dev/null 2>&1; then miss "$label"; else pass "$label"; fi
}

echo "Mutations:"

# 1. The cart dropped from the carry list — the original 2026-09-28 bug,
#    which is silent: sign in, basket empty, nothing logged.
mutate "cart dropped from ANON_KEYS" \
  "s/^  'cart',\$//m"

# 2. ADMIN_KEYS added back to the customer sign-in carry — the exact edit
#    SESSION_HANDOFF.md §8 forbids and that this project already made once,
#    on 2026-11-28, before finding the instruction. On a shared machine the
#    second person to sign in inherits the first person's admin.
mutate "customer sign-in carries ADMIN_KEYS" \
  "s/  await sessionIdentities\.regenerateKeeping\(req\.session, \[\n    \.\.\.sessionIdentities\.ANON_KEYS,\n  \]\);/  await sessionIdentities.regenerateKeeping(req.session, [...sessionIdentities.ANON_KEYS, ...sessionIdentities.ADMIN_KEYS]);/" \
  "src/controllers/accountController.js"

# 2b. Admin keys emptied, so sign-out cannot identify what to drop.
mutate "ADMIN_KEYS emptied" \
  "s/const ADMIN_KEYS = \[[^\]]*\]/const ADMIN_KEYS = []/"

# 3. Only the flag carried, not the audit actor. Admin stays signed in but
#    every audit row afterwards records the fallback string instead of them
#    — authority with no accountability, and invisible until someone reads
#    the audit trail months later.
mutate "adminUser dropped, isAdmin kept" \
  "s/const ADMIN_KEYS = \['isAdmin', 'adminUser'\]/const ADMIN_KEYS = ['isAdmin']/"

# 4. THE DANGEROUS ONE. Keys preserved in place without regenerating, so
#    everything still works and the session fixation defence is quietly
#    gone. No symptom whatsoever.
mutate "regenerate skipped, keys left in place" \
  "s/  await new Promise\(\(resolve, reject\) =>\n    session\.regenerate\(err => \(err \? reject\(err\) : resolve\(\)\)\)\n  \);\n//"

# 5. signOutIdentity drops the keys but never rotates the id, leaving the
#    logged-out identity's session id valid and still in the browser —
#    exactly what the destroy() it replaced existed to prevent.
mutate "sign-out keeps the old session id" \
  "s/  await regenerateKeeping\(session, keep\);/  for (const k of dropping) delete session[k];/"

# 6. Sign-out destroys unconditionally — the old behaviour, i.e. #377 back
#    on the logout path while login looks fixed.
mutate "sign-out destroys even when the other identity is live" \
  "s/  if \(!otherPresent\) \{/  if (true) {/"

# 7. The carry made unconditional, so an ANONYMOUS session is handed admin.
#    This is the one mutation here that is a privilege escalation rather
#    than a lost-state bug.
mutate "carry invents an admin flag it was not given" \
  "s/function restore\(session, saved\) \{/function restore(session, saved) {\n  session.isAdmin = true;/"

# 8. The sign-out fallback removed, so a store hiccup during logout rejects
#    out of the route: no response, and a browser still holding a live
#    admin session. The symptom is "logout hung", which nobody reads as
#    "you are still signed in".
mutate "failing sign-out rejects instead of destroying" \
  "s/  try \{\n    await regenerateKeeping\(session, keep\);\n  \} catch \(err\) \{/  if (false) { } else if (false) {/"

echo ""
echo "Restoring and re-running the gate:"
cp "$BACKUP_DIR/$(basename "$MOD")" "$MOD"
cp "$BACKUP_DIR/$(basename "$CTRL")" "$CTRL"
if $GATE >/dev/null 2>&1; then
  echo "  OK        gate green again after restore"
else
  echo "  PROBLEM   gate is RED after restore — the file was not put back"
  FAILED=1
fi

echo ""
if [ "$FAILED" -ne 0 ]; then
  echo "mutate_dual_identity_session: at least one mutation went UNDETECTED — the gate has a hole."
  exit 1
fi
echo "mutate_dual_identity_session: every mutation was caught."
exit 0
