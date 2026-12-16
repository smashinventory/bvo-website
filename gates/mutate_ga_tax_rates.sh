#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════
# mutate_ga_tax_rates.sh — does gate_ga_tax_rates actually hold the data?
#
# A green gate over a data file is worth even less than one over code: the
# data looks plausible whatever it says. Every mutation below is a way a
# tax table goes wrong QUIETLY — a dropped county, a flattened Atlanta, a
# state-rate flag cleared — and the gate has to notice each one.
#
# ⚠️ PORTABLE. macOS BSD sed, no GNU \b \w \s \+ \? \|, no `timeout`, no
# md5sum. CONSTRAINTS §27. perl \Q...\E only over text with no $ or @,
# because perl interpolates before quotemeta (learned 2026-12-16).
# ════════════════════════════════════════════════════════════════════════
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0; FAIL=0
MIG="migrations/2026-12-16_ga_tax_rates_RUNME.sql"

sedi() {
  if sed --version >/dev/null 2>&1; then command sed -i "$@"
  else command sed -i '' "$@"; fi
}

hashf() {
  if command -v md5sum >/dev/null 2>&1; then md5sum < "$1" | cut -d' ' -f1
  elif command -v md5 >/dev/null 2>&1; then md5 -q "$1"
  else cksum < "$1" | cut -d' ' -f1
  fi
}

# ⚠️ EVERY FILE A MUTATOR TOUCHES MUST BE HASHED, or a mutator that works
# perfectly is reported as "?? CHANGED NOTHING".
treehash() {
  # ⚠️ geocodeService IS IN THIS LIST BECAUSE A MUTATOR EDITS IT. It was
  # omitted first time round and the scope-creep mutator reported "??
  # CHANGED NOTHING" against a mutator that worked perfectly — the same
  # omission this comment block warns about, made while writing the
  # warning. The list is not decoration; add to it whenever a mutator
  # touches a new file.
  for f in "$MIG" gates/gate_ga_tax_rates.js \
           src/services/stripeService.js src/services/geocodeService.js; do
    [ -f "$1/$f" ] && hashf "$1/$f"
  done | hashf /dev/stdin 2>/dev/null || true
}

newtree() {
  T="$(mktemp -d)/bvo"
  mkdir -p "$T"
  # gate_ga_tax_rates walks src/ to prove nothing reads the table yet, so
  # src must be present or the walk throws ENOENT — and a throw exits
  # non-zero, which reads as "mutation caught". Every expect_red would
  # pass for the wrong reason.
  for d in src gates migrations; do cp -R "$SRC/$d" "$T/$d"; done
  ln -s "$SRC/node_modules" "$T/node_modules"
  echo "$T"
}

rungate() {
  if (cd "$1" && node gates/gate_ga_tax_rates.js >/tmp/mut_gatax.txt 2>&1); then
    echo GREEN
  else
    echo RED
  fi
}

expect_red() {
  local name="$1"; shift
  local T; T="$(newtree)"
  local before after
  before="$(treehash "$T")"
  "$@" "$T"
  after="$(treehash "$T")"
  if [ "$before" = "$after" ]; then
    printf '  \033[33m?? \033[0m %-56s MUTATION CHANGED NOTHING — fix the mutator\n' "$name"
    FAIL=$((FAIL+1)); rm -rf "$(dirname "$T")"; return
  fi
  if [ "$(rungate "$T")" = "RED" ]; then
    printf '  \033[32mcaught\033[0m   %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mMISSED\033[0m   %s\n' "$name"; FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

expect_green() {
  local name="$1"; shift
  local T; T="$(newtree)"
  "$@" "$T"
  if [ "$(rungate "$T")" = "GREEN" ]; then
    printf '  \033[32mok\033[0m       %s\n' "$name"; PASS=$((PASS+1))
  else
    printf '  \033[31mFALSE ALARM\033[0m %s\n' "$name"
    sed -n '1,14p' /tmp/mut_gatax.txt | sed 's/^/             /'
    FAIL=$((FAIL+1))
  fi
  rm -rf "$(dirname "$T")"
}

# ── baseline ────────────────────────────────────────────────────────────
echo "── baseline ──"
B="$(newtree)"
if [ "$(rungate "$B")" != "GREEN" ]; then
  echo "  ✘ THE UNMUTATED COPY IS ALREADY RED. Every 'caught' below would be"
  echo "    a lie. Fix this first:"
  sed -n '1,25p' /tmp/mut_gatax.txt | sed 's/^/      /'
  rm -rf "$(dirname "$B")"; exit 1
fi
echo "  ✔ clean copy is GREEN — mutations below mean something"
rm -rf "$(dirname "$B")"

# ── the quiet corruptions ───────────────────────────────────────────────
echo
echo "── a county goes missing ──"

m_drop_one_county() {
  # The failure that hides. One county vanishes; nothing looks wrong, and
  # every address in it resolves to no row.
  perl -0pi -e "s/^  \('077', [^\n]*\n//m" "$1/$MIG"
}
expect_red "one county (077 Irwin) dropped from a quarter" m_drop_one_county

m_drop_whole_quarter() {
  perl -0pi -e "s/^  \('\d{3}A?', [^\n]*'2027-01-01'[^\n]*\n//mg" "$1/$MIG"
}
expect_red "the entire 2027 quarter dropped" m_drop_whole_quarter

echo
echo "── Atlanta gets flattened ──"

m_atlanta_equals_fulton() {
  # The spec's named wrinkle: Atlanta spans Fulton AND DeKalb at a rate
  # neither county charges. Setting it to the parent county's rate is how
  # a county-only resolver would "fix" it.
  sedi "s/('060A', 'Fulton (Atlanta)', 8.900/('060A', 'Fulton (Atlanta)', 7.750/g" "$1/$MIG"
}
expect_red "Atlanta set to Fulton's own rate" m_atlanta_equals_fulton

m_drop_atlanta_rows() {
  perl -0pi -e "s/^  \('044A', [^\n]*\n//mg" "$1/$MIG"
}
expect_red "the DeKalb/Atlanta split removed entirely" m_drop_atlanta_rows

echo
echo "── the 4% state portion ──"

m_state_flag_cleared() {
  # 803 and 805 are the only rows where DOR excludes the state portion.
  # Flipping them to 1 understates those jurisdictions by 4 points.
  sedi "s/('803', 'Fulton (Cent. Yards)', 3.900, 0/('803', 'Fulton (Cent. Yards)', 3.900, 1/g" "$1/$MIG"
}
expect_red "803 wrongly marked as including the state rate" m_state_flag_cleared

m_state_flag_set_everywhere() {
  sedi "s/, 3.900, 0,/, 3.900, 1,/g" "$1/$MIG"
}
expect_red "every row marked as including the state rate" m_state_flag_set_everywhere

echo
echo "── a wrong rate ──"

m_fulton_rate_typo() {
  # The plausible typo: 7.75 -> 7.5. Small, and wrong on every Fulton order.
  sedi "s/('060', 'Fulton', 7.750/('060', 'Fulton', 7.500/g" "$1/$MIG"
}
expect_red "Fulton mistyped as 7.5" m_fulton_rate_typo

m_absurd_rate() {
  sedi "s/('033', 'Cobb', 6.000/('033', 'Cobb', 60.000/g" "$1/$MIG"
}
expect_red "a decimal slip puts Cobb at 60%" m_absurd_rate

m_quarters_identical() {
  # Loading the same chart twice. The table would look complete and the
  # January rate changes would silently never arrive.
  perl -0pi -e "s/\('014', 'Brooks', 9\.000/('014', 'Brooks', 8.000/g" "$1/$MIG"
}
expect_red "a January rate change reverted to the old quarter's value" m_quarters_identical

echo
echo "── the schema decisions ──"

m_code_as_int() {
  sedi "s/jurisdiction_code   VARCHAR(8)   NOT NULL/jurisdiction_code   INT UNSIGNED NOT NULL/" "$1/$MIG"
}
expect_red "jurisdiction_code changed to INT (044A and leading zeros die)" m_code_as_int

m_drop_unique_key() {
  perl -0pi -e "s/^  UNIQUE KEY uq_ga_rate_period[^\n]*\n//m" "$1/$MIG"
}
expect_red "the per-quarter unique key removed (double-load possible)" m_drop_unique_key

m_empty_fips_column() {
  # The trap the header warns about: a column that reads as ready and is
  # empty. FIPS = 2*code-1 is wrong (Fulton is 13121, not 13119).
  perl -0pi -e "s/\Q  effective_from      DATE         NOT NULL,\E/  county_fips         CHAR(5)      NULL DEFAULT NULL,\n  effective_from      DATE         NOT NULL,/" "$1/$MIG"
}
expect_red "an empty county_fips column added" m_empty_fips_column

m_information_schema_back() {
  perl -0pi -e "s/\QSHOW TABLES LIKE 'ga_tax_rates';\E/SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'ga_tax_rates';/" "$1/$MIG"
}
expect_red "verification reverts to INFORMATION_SCHEMA" m_information_schema_back

echo
echo "── scope 1 stays scope 1 ──"

m_something_reads_the_table() {
  # If anything starts reading the table before a fail-loud resolver
  # exists, this gate is what should notice.
  printf '\n/* scope creep */ const q = "SELECT rate FROM ga_tax_rates";\n' \
    >> "$1/src/services/geocodeService.js"
}
expect_red "application code starts reading ga_tax_rates" m_something_reads_the_table

m_stripe_tax_switched_off() {
  sedi 's/automatic_tax: { enabled: true }/automatic_tax: { enabled: false }/' \
       "$1/src/services/stripeService.js"
}
expect_red "automatic_tax switched off while nothing replaces it" m_stripe_tax_switched_off

# ── must stay GREEN ─────────────────────────────────────────────────────
echo
echo "── harmless edits must NOT trip the gate ──"

m_add_comment() {
  { printf -- '-- a harmless note added by the mutation harness\n'; cat "$1/$MIG"; } \
    > "$1/$MIG.pre" && mv "$1/$MIG.pre" "$1/$MIG"
}
expect_green "a comment added at the top of the migration" m_add_comment

m_reword_a_column_comment() {
  sedi "s/kept for audit, not used in arithmetic/retained for audit purposes/" "$1/$MIG"
}
expect_green "a column COMMENT reworded" m_reword_a_column_comment

m_rename_the_index() {
  sedi "s/idx_ga_rate_window/idx_ga_rate_period_window/g" "$1/$MIG"
}
expect_green "a non-unique index renamed" m_rename_the_index

# ── result ──────────────────────────────────────────────────────────────
echo
echo "════════════════════════════════════════════════"
printf '  %d/%d mutations behaved as expected\n' "$PASS" "$((PASS+FAIL))"
if [ "$FAIL" -ne 0 ]; then
  echo "  ✘ the gate does not hold what it claims to hold"
  exit 1
fi
echo "  ✔ gate_ga_tax_rates holds"
