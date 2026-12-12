#!/usr/bin/env bash
# Negative test for the 2026-12-09 repointing of gate_tiers_and_trade.js.
#
# ⚠️ WHY THIS EXISTS. Both assertions repointed today were red on CORRECT
# code: one compared string positions and broke when a legitimate demote
# site was added above adminDecide; the other matched a header's spelling
# across a line wrap. A gate that is red for the wrong reason is worse
# than no gate — it trains you to ignore it, so the day it goes red for
# the RIGHT reason you shrug. Passing is therefore not evidence. The only
# evidence is that each rewritten check goes RED when the property it
# claims to defend is actually removed, and STAYS GREEN under a reformat.
#
# ⚠️ NEVER EDIT THE REAL TREE. Builds a temp dir that symlinks every
# top-level entry (node_modules included — without it node crashes and
# empty output reads as a pass) and replaces only src/ and gates/ with
# real copies that sed can touch.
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

# ⚠️ NO LINE NUMBERS. The first version of this file addressed lines 837,
# 915 and 800 of tradeController. Adding a three-line `require(siteUrl)`
# to that file later the same day shifted every one of them, and three
# mutations silently stopped matching. They did not become false passes —
# the "MUTATION CHANGED NOTHING" guard caught them — but a harness that
# breaks when an unrelated require is added is a harness nobody will run.
# Anchor on the code being mutated, never on where it currently sits.

REPO="$(cd "$(dirname "$0")/.." && pwd)"
GATE="gates/gate_tiers_and_trade.js"
TARGET="src/controllers/tradeController.js"
PASS=0; FAIL=0

mk() {                      # mk <tmpdir>
  local T="$1"
  for e in "$REPO"/* "$REPO"/.[!.]*; do
    [ -e "$e" ] || continue
    ln -s "$e" "$T/$(basename "$e")" 2>/dev/null
  done
  rm -f "$T/src" "$T/gates"
  cp -R "$REPO/src" "$T/src"
  cp -R "$REPO/gates" "$T/gates"
}

# Verify the baseline is GREEN before trusting a single RED below.
BASE="$(mktemp -d)"; mk "$BASE"
if ! ( cd "$BASE" && node "$GATE" 2>&1 ) | grep -q '^GREEN'; then
  echo "ABORT: baseline is not GREEN. Fix the gate before negative-testing."
  ( cd "$BASE" && node "$GATE" 2>&1 | grep -E '^(FAIL|RED)' | head )
  rm -rf "$BASE"; exit 1
fi
rm -rf "$BASE"
echo "baseline GREEN — proceeding"
echo

# run <must:red|green> <label> <command> [file]
# ⚠️ The command is eval'd with $F bound to the COPY, never the real file.
# It takes a command rather than a bare sed expression because a sed script
# subtle enough to hit the second of two identical lines is itself easy to
# get wrong — and a mutation that silently edits the wrong line produces a
# GREEN that looks like a gate failure. $F makes the target explicit.
run() {
  local want="$1" label="$2" cmd="$3" file="${4:-$TARGET}"
  local T; T="$(mktemp -d)"; mk "$T"
  local before after out verdict F
  F="$T/$file"
  before="$(hashf "$F")"
  eval "$cmd"
  after="$(hashf "$F")"
  if [ "$before" = "$after" ]; then
    echo "  ?? $label — SED MATCHED NOTHING (test is vacuous, not a pass)"
    FAIL=$((FAIL+1)); rm -rf "$T"; return
  fi
  out="$( cd "$T" && node "$GATE" 2>&1 )"
  if   echo "$out" | grep -q '^RED';   then verdict=red
  elif echo "$out" | grep -q '^GREEN'; then verdict=green
  else verdict="crashed"; fi

  if [ "$verdict" = "$want" ]; then
    echo "  ok $label -> $verdict"; PASS=$((PASS+1))
  else
    echo "  XX $label -> $verdict (wanted $want)"; FAIL=$((FAIL+1))
    echo "$out" | grep -E '^(FAIL|RED|GREEN)' | sed 's/^/       /'
  fi
  rm -rf "$T"
}

echo "MUST GO RED — the property is really gone:"
# --- the grant check -------------------------------------------------
# Turn the demote at 837 into a grant: drop the NONE argument so the CASE
# sets the tier TO platinum_trade. This is the escalation the rule exists
# to catch, and the shape the old positional check could never see.
run red "a grant of platinum_trade moved outside adminDecide" \
  'sedi "s/tiers\.STORED\.PLATINUM_TRADE, tiers\.STORED\.NONE, app\.customer_id/tiers.STORED.PLATINUM_TRADE, app.customer_id/" "$F"'
# Vacuity trip: if adminDecide stops granting at all, "no grant sits
# outside adminDecide" becomes trivially true. The gate must still object.
run red "adminDecide stops granting it at all (vacuity trip)" \
  'sedi "s/\[tiers\.STORED\.PLATINUM_TRADE, customerId\]/[tiers.STORED.NONE, customerId]/" "$F"'

# --- the document checks --------------------------------------------
# ⚠️ There are TWO identical nosniff lines, one per branch. Removing the
# wrong one proves nothing, so target the SECOND by ordinal in perl
# rather than by a sed address that happens to land somewhere.
run red "nosniff dropped from the inline branch" \
  'perl -0pi -e "my \$n=0; s{^(\s*)res\.setHeader\(.X-Content-Type-Options.*\n}{++\$n==2 ? qq{\$1// removed\n} : \$&}gme" "$F"'
run red "content-type taken from the forgeable client mimetype" \
  'sedi "s/INLINE_TYPES\[ext\]/INLINE_TYPES[ext] || req.files[0].mimetype/" "$F"'
run red "unlisted extensions render inline instead of downloading" \
  'sedi "s/req\.query\.download === .1. || !inlineType/req.query.download === \"1\"/" "$F"'
run red "the CSP sandbox removed" \
  'sedi "s/sandbox; default-src/default-src/" "$F"'
run red "Cache-Control left at the Express default" \
  'sedi "s/.private, no-store./\"public, max-age=0\"/g" "$F"'

echo
echo "MUST STAY GREEN — a reformat is not a regression:"
# ⚠️ These three are the point of the exercise. Each is a change that broke
# or would have broken the OLD assertions while removing no defence at all.
run green "Content-Disposition joined onto one line (broke the old gate)" \
  'perl -0pi -e "s/res\.setHeader\(.Content-Disposition.,\s*\n\s*(.attachment)/res.setHeader(qq{Content-Disposition}, \$1/" "$F"'
run green "a comment naming platinum_trade added above adminDecide" \
  'TXT="/* the only grant is in adminDecide: tiers.STORED.PLATINUM_TRADE */" perl -0pi -e "s/^(exports\.adminDecide)/\$ENV{TXT}\n\$1/m" "$F"'
run green "the demote site reformatted but still a demote" \
  'sedi "s/tiers\.STORED\.NONE, app\.customer_id\])/tiers.STORED.NONE, app.customer_id ])/" "$F"'

echo
echo "=== $PASS correct, $FAIL wrong ==="
[ "$FAIL" -eq 0 ] || exit 1
