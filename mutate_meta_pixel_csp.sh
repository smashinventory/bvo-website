#!/usr/bin/env bash
# Mutation harness for the Meta-pixel CSP assertions in gate_analytics_tags.js
# (section 5). Proves the gate bites on the exact shapes that shipped the bug.
#
# WHY IT EXISTS. The pixel ran for a month delivering nothing while
# gate_analytics_tags.js was green the whole time — it asserted connect-src
# and never the transport fbevents actually uses. Assertions were added for
# frame-src and form-action; this harness is what shows they are real.
#
# A substitution that stops matching reports BROKEN (no match), never a pass.
set -u
MOD="src/server.js"
GATE="node gates/gate_analytics_tags.js"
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

# ── THE ORIGINAL BUG, both halves ───────────────────────────────────────
# Revert frame-src: fbevents cannot open its delivery iframe.
mutate "frame-src loses www.facebook.com (the original bug)" \
  "s/'https:\/\/www\.google\.com',\n(?:[^\n]*\n)*?                   'https:\/\/www\.facebook\.com'\]/'https:\/\/www.google.com']/s"

# Revert form-action to helmet's invisible default: the /tr POST is blocked.
mutate "form-action drops www.facebook.com (the original bug)" \
  "s/  formAction:     \[\"'self'\", 'https:\/\/www\.facebook\.com'\],/  formAction:     [\"'self'\"],/"

# Delete the declaration entirely — helmet still supplies 'self', so the
# policy is unchanged and the failure is once again invisible in this file.
mutate "form-action declaration removed, left to helmet again" \
  "s/^  formAction:     \[\"'self'\", 'https:\/\/www\.facebook\.com'\],\n//m"

# ── THE PRECEDENCE TRAP ─────────────────────────────────────────────────
# A copy in CSP_META_EXTRA wins the Object.assign and silently re-narrows the
# meta policy while the header stays correct. This is the subtle one: both
# objects look right in isolation.
mutate "formAction re-added to CSP_META_EXTRA (overrides the fix)" \
  "s/const CSP_META_EXTRA = \{\n  baseUri:                 \[\"'self'\"\],/const CSP_META_EXTRA = {\n  baseUri:                 [\"'self'\"],\n  formAction:              [\"'self'\"],/"

# ── OVER-CORRECTION ─────────────────────────────────────────────────────
# Dropping 'self' would break every ordinary form on the site, checkout
# included, while still "allowing the pixel".
mutate "form-action loses 'self' (breaks every form on the site)" \
  "s/  formAction:     \[\"'self'\", 'https:\/\/www\.facebook\.com'\],/  formAction:     ['https:\/\/www.facebook.com'],/"

# ── THE PRE-EXISTING ASSERTIONS STILL BITE ──────────────────────────────
mutate "connect-src loses www.facebook.com" \
  "s/                   'https:\/\/www\.facebook\.com',\n                   'https:\/\/connect\.facebook\.net'\]/                   'https:\/\/connect.facebook.net']/"

echo; echo "Restoring:"; restore
$GATE >/dev/null 2>&1 && echo "  OK green after restore" || { echo "  BROKEN not green after restore"; FAILED=1; }
echo
[ "$FAILED" -eq 0 ] && echo "mutate_meta_pixel_csp: every mutation was caught." \
                    || echo "mutate_meta_pixel_csp: a mutation went UNDETECTED."
exit $FAILED
