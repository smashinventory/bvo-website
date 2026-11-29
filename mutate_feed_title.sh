#!/usr/bin/env bash
# Prove gate_feed_title.js bites. A green gate is worth nothing until
# something has been broken in front of it.
#
# ⚠️ /g ON EVERY PATTERN THAT COULD ALSO APPEAR IN PROSE. feedTitle.js is
# heavily commented and quotes its own rules; a substitution without /g hits
# the comment, the file changes so it is not BROKEN, the code is untouched,
# and the harness reports NOT CAUGHT against a gate that is fine. That trap
# has cost this project twice.
set -u
cd "$(dirname "$0")"
GATE="node gates/gate_feed_title.js"; MOD="src/utils/feedTitle.js"; FAILED=0
B="$(mktemp -d)"; IN=".mutate_feedtitle_inflight"
[ -f "$IN" ] && { P=$(cat "$IN"); echo "  WARNING recovering from $P"; [ -f "$P/$(basename "$MOD")" ] && cp "$P/$(basename "$MOD")" "$MOD"; }
echo "$B" > "$IN"; cp "$MOD" "$B/"; trap 'cp "$B/$(basename "$MOD")" "$MOD"; rm -f "$IN"' EXIT
echo "Baseline:"; $GATE >/dev/null 2>&1 || { echo "  ABORT baseline red"; exit 1; }; echo "  OK green"; echo
mutate() {
  cp "$B/$(basename "$MOD")" "$MOD"
  perl -0pi -e "$2" "$MOD" 2>/dev/null || { echo "  BROKEN   $1 (errored)"; FAILED=1; return; }
  cmp -s "$MOD" "$B/$(basename "$MOD")" && { echo "  BROKEN   $1 (no match)"; FAILED=1; return; }
  if $GATE >/dev/null 2>&1; then echo "  NOT CAUGHT $1"; FAILED=1; else echo "  CAUGHT   $1"; fi
}
echo "Mutations:"
# 1. The whole point, silently removed. Feed still valid, titles back to vendor.
mutate "brand prefix dropped" "s/  return \/vanit\/i\.test\(n\) \? short : b;/  return '';/g"
# 2. The conditional inverted — every vanity title stutters again.
mutate "Vanities kept when the title already says it" "s/\/vanit\/i\.test\(n\) \? short : b/b/g"
# 3. Abbreviated to JMV, the option considered and rejected.
mutate "brand abbreviated to JMV" "s/const short = stem\.length >= MIN_BRAND_STEM \? stem : b;/const short = 'JMV';/g"

# THE ER BUG ITSELF. Dropping the floor is what turned 'ER Vanities' into
# 'ER' on every Ethan Roth product. Caught only by gate section 2b, which
# exists because section 2 tested one brand and passed while this was wrong.
mutate "brand stem floor removed (the ER Vanities bug)" "s/const short = stem\.length >= MIN_BRAND_STEM \? stem : b;/const short = stem;/g"

# The opposite failure: a floor so high it disables the rule it guards.
mutate "brand stem floor set absurdly high" "s/^const MIN_BRAND_STEM = 4;/const MIN_BRAND_STEM = 99;/m"
# 4. The ONLY double-branding guard removed. Re-aimed 2026-11-29: the
#    original targeted a full-brand check that turned out to be dead code —
#    the short-form check below subsumed it, so deleting it changed nothing
#    and the harness correctly reported NOT CAUGHT. The dead line was removed
#    rather than a test invented for it.
mutate "double-branding guard removed" "s/  if \(n\.toLowerCase\(\)\.startsWith\(short\.toLowerCase\(\)\)\) return '';//g"
# 5. A promotional word added — policy violation, invites Google to rewrite.
mutate "promotional word introduced" "s/  title = appendIfRoom\(title, r\.material\);/  title = appendIfRoom(title, 'Best Deal');/g"
# 6. Narrowed back to one category. Re-aimed 2026-11-29: this used to assert
#    the opposite, when the design still had a bogus 78/22 "control". Now the
#    failure is silently excluding 22% of the catalogue from the fix.
mutate "narrowed back to a single category" "s/^const TITLE_CATEGORIES = null;/const TITLE_CATEGORIES = [1];/m"
# 7. The length cap removed.
mutate "150-char cap removed" "s/  if \(title\.length > MAX_TITLE\) \{/  if (false) {/g"
# 8. The already-present check removed — attributes repeat.
mutate "duplicate attributes no longer suppressed" "s/  if \(!t \|\| has\(title, t\)\) return title;/  if (!t) return title;/g"
echo; echo "Restoring:"; cp "$B/$(basename "$MOD")" "$MOD"
$GATE >/dev/null 2>&1 && echo "  OK green after restore" || { echo "  PROBLEM red after restore"; FAILED=1; }
echo
[ "$FAILED" -ne 0 ] && { echo "mutate_feed_title: a mutation went UNDETECTED."; exit 1; }
echo "mutate_feed_title: every mutation was caught."
