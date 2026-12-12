#!/usr/bin/env bash
# Negative test for the four gates repointed on 2026-12-09:
#   gate_cutover_config, gate_saved_bundles,
#   gate_customer_outreach, gate_deals_banners
#
# ⚠️ WHY THIS EXISTS AT ALL. Twelve gates were red. Eight were assumed
# "stale" from a single failing line each, and that assumption was wrong
# in three different ways:
#   - gate_cutover_config was CORRECT. Four newer files had copied the
#     canonical host back in, which is the exact defect it was built for.
#   - gate_deals_banners had seven checks that executed a COPY of
#     fracFromSetting written inside the gate. They could not fail.
#   - gate_remember_device's fixation check passed on an empty string.
# A gate that is red for the wrong reason gets skimmed, and the checks
# sitting next to it stop being read at all. So passing is not evidence.
# Each repointed check has to go RED when its property is removed, and
# stay GREEN under the kind of refactor that broke the old version.
#
# ⚠️ NEVER EDIT THE REAL TREE. Temp dir of symlinks (node_modules
# included — without it node crashes and empty output reads as a pass),
# with only src/, gates/, config/, views/ and migrations/ replaced by
# writable copies.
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
PASS=0; FAIL=0
WRITABLE="src gates config views migrations"

# ⚠️ THE TREE NEEDS A PARENT, NOT JUST A DIRECTORY. gate_customer_outreach
# reads ROOT/.. looking for a uNNN_BVO_website*.sql schema dump. Under a
# bare `mktemp -d` the parent is /tmp, the dump is absent, and the gate
# fails at baseline for a reason that has nothing to do with the mutation.
# So build the copy one level down and link the siblings it expects.
newtree() {
  local P T
  P="$(mktemp -d)"
  T="$P/repo"
  mkdir -p "$T"
  for s in "$REPO"/../*.sql; do
    [ -e "$s" ] && ln -s "$s" "$P/$(basename "$s")"
  done
  mk "$T"
  echo "$T"
}

mk() {
  local T="$1"
  for e in "$REPO"/* "$REPO"/.[!.]*; do
    [ -e "$e" ] || continue
    ln -s "$e" "$T/$(basename "$e")" 2>/dev/null
  done
  for d in $WRITABLE; do
    [ -d "$REPO/$d" ] || continue
    rm -f "$T/$d"; cp -R "$REPO/$d" "$T/$d"
  done
}

verdict() { ( cd "$1" && node "$2" >/dev/null 2>&1 ) && echo green || echo red; }

check_baseline() {
  local T; T="$(newtree)"
  for g in "$@"; do
    if [ "$(verdict "$T" "$g")" != "green" ]; then
      echo "ABORT: $g is not green at baseline."
      ( cd "$T" && node "$g" 2>&1 | grep -E '^\s+FAIL|^ *FAIL|FAILED' | head -4 )
      rm -rf "$(dirname "$T")"; exit 1
    fi
  done
  rm -rf "$(dirname "$T")"
  echo "baseline green for: $*"
  echo
}

GC=gates/gate_cutover_config.js
GS=gates/gate_saved_bundles.js
GO=gates/gate_customer_outreach.js
GD=gates/gate_deals_banners.js
check_baseline "$GC" "$GS" "$GO" "$GD"

run() {   # run <gate> <want> <label> <cmd using $F> <file>
  local gate="$1" want="$2" label="$3" cmd="$4" file="$5"
  local T; T="$(newtree)"
  local F="$T/$file" before after got
  if [ ! -f "$F" ]; then
    echo "  ?? $label — NO SUCH FILE $file"; FAIL=$((FAIL+1)); rm -rf "$(dirname "$T")"; return
  fi
  before="$(hashf "$F")"
  eval "$cmd"
  after="$(hashf "$F")"
  if [ "$before" = "$after" ]; then
    echo "  ?? $label — MUTATION CHANGED NOTHING (vacuous, not a pass)"
    FAIL=$((FAIL+1)); rm -rf "$(dirname "$T")"; return
  fi
  got="$(verdict "$T" "$gate")"
  if [ "$got" = "$want" ]; then
    echo "  ok $label -> $got"; PASS=$((PASS+1))
  else
    echo "  XX $label -> $got (wanted $want)"; FAIL=$((FAIL+1))
    ( cd "$T" && node "$gate" 2>&1 | grep -E '^\s+FAIL|^ *FAIL' | sed 's/^/       /' | head -4 )
  fi
  rm -rf "$(dirname "$T")"
}

echo "── gate_cutover_config ───────────────────────────────────────"
# The regression that actually happened, four times over.
run "$GC" red "a job copies the canonical host back in as a literal" \
  'prepend "$F" "const X = \"https://www.bathroomvanitiesoutlet.com\";"' \
  src/jobs/stockNotify.js
run "$GC" red "a controller reintroduces a SITE_URL || fallback" \
  'prepend "$F" "const B = process.env.SITE_URL || \"https://bathroomvanitiesoutlet.com\";"' \
  src/controllers/tradeController.js
run "$GC" red "the shipped default stops being the www host" \
  'perl -0pi -e "s|DEFAULT_SITE_URL = .https://www\.|DEFAULT_SITE_URL = \x27https://|" "$F"' \
  src/utils/siteUrl.js
# ⚠️ This is the change that made the gate red on MY OWN comment today.
run "$GC" green "a comment documents the SITE_URL || rule it forbids" \
  'prepend "$F" "/* never write process.env.SITE_URL || a literal here */"' \
  src/jobs/cartRecovery.js

echo
echo "── gate_saved_bundles ────────────────────────────────────────"
run "$GS" red "the insert stops recording which customer owns the row" \
  'perl -0pi -e "s/\(customer_id, cabinet_id/(cabinet_id/" "$F"' \
  src/services/pendingBundle.js
run "$GS" red "the cap is checked AFTER the row is written" \
  'perl -0pi -e "s/(if \(n >= MAX_SAVED\) return \{ ok: false, error: .too-many-saved. \};\n)//; s/(  return \{ ok: true, id: r\.insertId \};)/  if (n >= MAX_SAVED) return { ok: false, error: qq{too-many-saved} };\n\$1/" "$F"' \
  src/services/pendingBundle.js
run "$GS" red "a second INSERT appears outside the service" \
  'prepend "$F" "// x" "const Q = \"INSERT INTO saved_bundles (cabinet_id) VALUES (?)\";"' \
  src/controllers/bundleController.js
run "$GS" red "saveBundle stops delegating to the shared insert" \
  'sedi "s/await pendingBundle\.insert(customerId, row)/await Promise.resolve({ ok: true, id: 1 })/" "$F"' \
  src/controllers/bundleController.js

echo
echo "── gate_customer_outreach ────────────────────────────────────"
run "$GO" red "the INSERT loses a column but keeps 13 placeholders" \
  'perl -0pi -e "s/subject, body_html, sent_ok, outcome/subject, body_html, sent_ok/" "$F"' \
  src/controllers/customerOutreachController.js
run "$GO" red "the INSERT names a column no migration defines" \
  'perl -0pi -e "s/\(customer_id, order_id/(totally_invented_column, order_id/" "$F"' \
  src/controllers/customerOutreachController.js
run "$GO" red "server.js stops mounting the global CSRF guard" \
  "sedi \"s|app.use(require('./middleware/csrf').globalGuard);|// unmounted|\" \"\$F\"" \
  src/server.js
run "$GO" red "the token compare stops being constant-time" \
  'sedi "s/crypto\.timingSafeEqual(a, b)/a.toString() === b.toString()/" "$F"' \
  src/utils/csrfToken.js
run "$GO" red "a failed CSRF check stops being a 403" \
  'sedi "s/if (!t\.verify(req)) return _reject(req, res);/\/\/ no reject/" "$F"' \
  src/middleware/csrf.js

echo
echo "── gate_deals_banners ───────────────────────────────────────"
# The defect the threshold rule exists to prevent: Number('') === 0.
run "$GD" red "an empty Theme Editor box becomes a threshold of ZERO" \
  'perl -0pi -e "s/const pct = \(raw === .. \|\| raw === null \|\| raw === undefined\) \? NaN : Number\(raw\);/const pct = Number(raw);/" "$F"' \
  src/config/saleRule.js
run "$GD" red "the range guard is dropped" \
  'perl -0pi -e "s/Number\.isFinite\(pct\) && pct >= 0 && pct <= 100/Number.isFinite(pct)/" "$F"' \
  src/config/saleRule.js
run "$GD" red "the shipped default drifts from themeSettings" \
  'sedi "s/DEFAULT_DEALS_FRAC = 0\.375/DEFAULT_DEALS_FRAC = 0.25/" "$F"' \
  src/config/saleRule.js
run "$GD" red "hand-picks stop being admitted regardless of discount" \
  'perl -0pi -e "s/p\.is_deal = 1\n    OR \(/(/" "$F"' \
  src/config/saleRule.js
run "$GD" red "compare_price > 0 weakened to NOT NULL only" \
  'sedi "/AND p\.compare_price > 0/d" "$F"' \
  src/config/saleRule.js
run "$GD" red "a second placeholder shifts every bound parameter" \
  'sedi "s/p\.is_active = 1/p.is_active = ?/" "$F"' \
  src/config/saleRule.js
run "$GD" red "the page stops importing the shared rule" \
  'sedi "s|require(.*config/saleRule.*)|{}|" "$F"' \
  src/controllers/collectionsController.js
run "$GD" red "is_deal falls out of the sort entirely" \
  'sedi "s/p\.is_deal DESC, p\.is_featured DESC/p.is_featured DESC/" "$F"' \
  src/controllers/collectionsController.js
run "$GD" red "the sort stops being total (p.id DESC removed)" \
  'sedi "s/p\.created_at DESC, p\.id DESC/p.created_at DESC/" "$F"' \
  src/controllers/collectionsController.js
run "$GD" red "COALESCE dropped, so a NULL compare_price sorts as a value" \
  'sedi "s/(COALESCE(p\.compare_price, p\.price) - p\.price)/(p.compare_price - p.price)/" "$F"' \
  src/controllers/collectionsController.js
# A reformat of the shared fragment must not read as a regression.
run "$GD" green "SALE_WHERE reindented" \
  'perl -0pi -e "s/^  p\.is_active = 1$/    p.is_active = 1/m" "$F"' \
  src/config/saleRule.js

echo
echo "=== $PASS correct, $FAIL wrong ==="
[ "$FAIL" -eq 0 ] || exit 1
