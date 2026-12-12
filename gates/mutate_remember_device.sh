#!/usr/bin/env bash
# Negative test for the 2026-12-09 repointing of gate_remember_device.js.
#
# ⚠️ WHY. Three assertions in this gate stopped measuring anything when
# OPEN_ITEMS #377 moved session.regenerate() and the carry-list out of
# accountController and into src/utils/sessionIdentities.js:
#   - "exactly ONE session.regenerate() call site"  -> counted 0, went RED
#   - "the cart is carried across"                  -> literal gone, RED
#   - "customerId is NOT carried"                   -> literal gone, and
#       !/customerId/.test('') is TRUE, so it went GREEN. The FIXATION
#       guard was asserting nothing, inside a gate already red on its
#       neighbours and therefore being skimmed.
# The last one is the dangerous shape: a check that passes because its
# subject vanished. Every must-go-RED case below exists to prove the
# replacement cannot do that again.
#
# ⚠️ NEVER EDIT THE REAL TREE. Temp dir of symlinks (node_modules
# included — without it node crashes and the empty output reads as a
# pass), with only src/ and gates/ replaced by writable copies.
set -u

# ── PORTABILITY ───────────────────────────────────────────────────────
# ⚠️ WRITTEN ON LINUX, RUN ON macOS, AND THAT COST A FALSE ALARM.
# The first version of the push script used GNU `timeout`, which macOS
# does not ship. Every gate returned "command not found", so all 122
# reported RED and it looked like catastrophic breakage. Two more of the
# same kind were waiting in here:
#   sedi EXPR FILE   GNU edits in place; BSD reads EXPR as the backup
#                      SUFFIX and then fails on the real expression.
#   md5sum             GNU only; macOS has `md5 -q`.
# Both are wrapped rather than assumed. A harness that only runs on the
# machine it was written on is a harness nobody runs.
sedi() {
  # ⚠️ CALLS `sed`, NOT `sedi`. Writing this helper and then running a
  # blanket `sed -i` -> `sedi` rewrite over the file replaced the body
  # with a call to itself: infinite recursion, SIGSEGV, exit 139. The
  # harness died three lines in and the tail of the output looked like
  # it had simply stopped. Order the edits, or hand-write the helper.
  if sed --version >/dev/null 2>&1; then command sed -i "$@"
  else command sed -i '' "$@"; fi
}
# ⚠️ `sed 'ADDR i\text'` IS NOT PORTABLE AND THIS COST A FOURTH ROUND TRIP.
# GNU sed accepts the text on the same line. BSD/macOS sed demands a
# literal newline after `i\` and otherwise fails with
#   "extra characters after \ at the end of i command"
# Six mutations across these harnesses used it. Insertion is now done
# with this helper (pure POSIX, no sed) or with perl, which behaves
# identically everywhere. Do not reintroduce `sed i`.
#
# prepend <file> <line> [line...]
prepend() {
  local f="$1"; shift
  { for l in "$@"; do printf '%s\n' "$l"; done; cat "$f"; } > "$f.pre" \
    && mv "$f.pre" "$f"
}
hashf() {
  if   command -v md5sum >/dev/null 2>&1; then md5sum < "$1"
  elif command -v md5    >/dev/null 2>&1; then md5 -q "$1"
  else cksum < "$1"
  fi
}

REPO="$(cd "$(dirname "$0")/.." && pwd)"
GATE="gates/gate_remember_device.js"
SI="src/utils/sessionIdentities.js"
ACCT="src/controllers/accountController.js"
PASS=0; FAIL=0

mk() {
  local T="$1"
  for e in "$REPO"/* "$REPO"/.[!.]*; do
    [ -e "$e" ] || continue
    ln -s "$e" "$T/$(basename "$e")" 2>/dev/null
  done
  rm -f "$T/src" "$T/gates"
  cp -R "$REPO/src" "$T/src"
  cp -R "$REPO/gates" "$T/gates"
}

# This gate prints "ALL GATES PASS" / "*** n GATE(S) FAILED ***" and exits
# with that status, so the exit code is the verdict.
verdict() { ( cd "$1" && node "$GATE" >/dev/null 2>&1 ) && echo green || echo red; }

BASE="$(mktemp -d)"; mk "$BASE"
if [ "$(verdict "$BASE")" != "green" ]; then
  echo "ABORT: baseline is not green. Fix the gate before negative-testing."
  ( cd "$BASE" && node "$GATE" 2>&1 | grep -E '^\s+FAIL|FAILED' | head )
  rm -rf "$BASE"; exit 1
fi
rm -rf "$BASE"
echo "baseline green — proceeding"
echo

run() {   # run <want> <label> <command using $F> <file>
  local want="$1" label="$2" cmd="$3" file="$4"
  local T; T="$(mktemp -d)"; mk "$T"
  local F="$T/$file" before after got
  before="$(hashf "$F")"
  eval "$cmd"
  after="$(hashf "$F")"
  if [ "$before" = "$after" ]; then
    echo "  ?? $label — MUTATION CHANGED NOTHING (vacuous, not a pass)"
    FAIL=$((FAIL+1)); rm -rf "$T"; return
  fi
  got="$(verdict "$T")"
  if [ "$got" = "$want" ]; then
    echo "  ok $label -> $got"; PASS=$((PASS+1))
  else
    echo "  XX $label -> $got (wanted $want)"; FAIL=$((FAIL+1))
    ( cd "$T" && node "$GATE" 2>&1 | grep -E '^\s+FAIL' | sed 's/^/       /' )
  fi
  rm -rf "$T"
}

echo "MUST GO RED — the property is really gone:"

# ── the fixation guard. THE one that used to pass vacuously. ──────────
run red "customerId added to the anonymous carry list (fixation)" \
  'perl -0pi -e "s/const ANON_KEYS = \[/const ANON_KEYS = [\n  \x27customerId\x27,/" "$F"' "$SI"
run red "an authority flag added to the anonymous carry list" \
  'perl -0pi -e "s/const ANON_KEYS = \[/const ANON_KEYS = [\n  \x27isAdmin\x27,/" "$F"' "$SI"

# ── the cart. The bug that shipped on 2026-09-28. ────────────────────
run red "cart dropped from the carry list" \
  'perl -0pi -e "s/^  \x27cart\x27,\n//m" "$F"' "$SI"
run red "regenerateKeeping stops restoring (carries nothing)" \
  'sedi "s/^  restore(session, saved);/  \/\/ restore(session, saved);/" "$F"' "$SI"

# ── the fixation defence itself ───────────────────────────────────────
run red "regenerateKeeping stops rotating the id" \
  'perl -0pi -e "s/await new Promise\(\(resolve, reject\) =>\s*\n\s*session\.regenerate\(err => \(err \? reject\(err\) : resolve\(\)\)\)\s*\n\s*\);/\/* id not rotated *\//" "$F"' "$SI"

# ── one call site, measured across all of src/ ───────────────────────
run red "a second regenerate() call site appears in a controller" \
  'perl -0pi -e "s/exports\.logout = async \(req, res\) => \{/exports.logout = async (req, res) => {\n  req.session.regenerate(() => {});/" "$F"' "$ACCT"

# ── logout ordering ──────────────────────────────────────────────────
run red "logout ends the session BEFORE revoking the device" \
  'perl -0pi -e "s/(exports\.logout = async \(req, res\) => \{\n)/\$1  await sessionIdentities.signOutIdentity(req.session, qq{customer});\n/" "$F"' "$ACCT"
run red "logout stops revoking the device at all" \
  'sedi "s/await device\.revokeThis(req, res);/\/\/ revoke removed/" "$F"' "$ACCT"
run red "logout stops ending the session at all" \
  'sedi "s/await sessionIdentities\.signOutIdentity(req\.session, .customer.);/\/\/ sign-out removed/" "$F"' "$ACCT"

echo
echo "MUST STAY GREEN — a refactor is not a regression:"
# The exact class of change that broke the old gate: moving the call and
# renaming things around it, with no defence removed.
# ⚠️ Keep $2. The first attempt at this dropped the capture group and so
# DELETED the cart line, and the gate correctly went red — which for a
# moment looked like a gate bug. A must-stay-GREEN mutation that quietly
# removes the defence is indistinguishable from a false positive.
run green "ANON_KEYS reordered (cart no longer first)" \
  'perl -0pi -e "s/^(const ANON_KEYS = \[\n)(  .cart.,\n)/\$1  \x27checkoutOld\x27,\n\$2/m" "$F"' "$SI"
run green "comments mentioning session.regenerate added to a controller" \
  'prepend "$F" "/* carry note: establishSession owns session.regenerate( */"' "$ACCT"
run green "signOutIdentity call reformatted onto two lines" \
  'perl -0pi -e "s/sessionIdentities\.signOutIdentity\(req\.session, (.customer.)\)/sessionIdentities.signOutIdentity(\n    req.session, \$1)/" "$F"' "$ACCT"

echo
echo "=== $PASS correct, $FAIL wrong ==="
[ "$FAIL" -eq 0 ] || exit 1
