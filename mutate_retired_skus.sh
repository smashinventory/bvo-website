#!/usr/bin/env bash
# Mutation harness for gate_retired_skus.js — proves the gate bites.
# A substitution that stops matching reports BROKEN (no match), never a pass.
set -u
MOD="src/jobs/importJamesMartinFeed.js"
GATE="node gates/gate_retired_skus.js"
B=$(mktemp -d); cp "$MOD" "$B/"; FAILED=0
restore() { cp "$B/$(basename "$MOD")" "$MOD"; }
trap restore EXIT

mutate() {
  cp "$B/$(basename "$MOD")" "$MOD"
  perl -0pi -e "$2" "$MOD" 2>/dev/null || { echo "  BROKEN   $1 (errored)"; FAILED=1; return; }
  cmp -s "$MOD" "$B/$(basename "$MOD")" && { echo "  BROKEN   $1 (no match)"; FAILED=1; return; }
  if $GATE >/dev/null 2>&1; then echo "  NOT CAUGHT $1"; FAILED=1; else echo "  CAUGHT   $1"; fi
}

echo "Mutations:"

# THE ORIGINAL BUG: revert to the bare assignment that un-retired 9 SKUs.
mutate "guard removed (the overnight-revert bug)" \
  "s/is_active\s+= IF\(excluded_destinations = 'all', 0, VALUES\(is_active\)\),/is_active             = VALUES(is_active),/g"

# Guard inverted: retired SKUs would be forced ACTIVE.
mutate "guard inverted (retired SKUs forced active)" \
  "s/IF\(excluded_destinations = 'all', 0, VALUES\(is_active\)\)/IF(excluded_destinations = 'all', 1, VALUES(is_active))/g"

# Over-correction: dropping is_active entirely breaks normal deactivation.
mutate "is_active dropped from the UPDATE list" \
  "s/^\s+is_active\s+= IF\(excluded_destinations = 'all', 0, VALUES\(is_active\)\),\n//m"

# The switch becomes feed-writable, so a feed can clear a retirement.
mutate "importer starts writing the kill switch" \
  "s/(  is_active\s+= IF\(excluded_destinations = 'all', 0, VALUES\(is_active\)\),)/\1\n      excluded_destinations = VALUES(excluded_destinations),/g"

echo; echo "Restoring:"; restore
$GATE >/dev/null 2>&1 && echo "  OK green after restore" || { echo "  BROKEN not green after restore"; FAILED=1; }
echo
[ "$FAILED" -eq 0 ] && echo "mutate_retired_skus: every mutation was caught." \
                    || echo "mutate_retired_skus: a mutation went UNDETECTED."
exit $FAILED
