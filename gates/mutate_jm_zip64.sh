#!/bin/bash
# =============================================================================
# mutate_jm_zip64.sh — negative test for gate_jm_zip64.js
#
# A gate that cannot fail is decoration. This breaks the ZIP64 fix in each way
# it could realistically rot and asserts the gate goes RED every time.
#
# CONSTRAINTS §27: macOS/BSD sed fails silently in mutation harnesses.
#                  Use perl -0pi -e throughout.
#
# Run from the repo root:  bash gates/mutate_jm_zip64.sh
# =============================================================================
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UTIL="$ROOT/src/utils/zip64.js"
SYNC="$ROOT/src/jobs/syncJMFeed.js"
ROLL="$ROOT/src/jobs/jmvMovementRollup.js"
GATE="$ROOT/gates/gate_jm_zip64.js"

BK=$(mktemp -d)
cp "$UTIL" "$BK/zip64.js"
cp "$SYNC" "$BK/syncJMFeed.js"
cp "$ROLL" "$BK/jmvMovementRollup.js"

restore() {
  cp "$BK/zip64.js" "$UTIL"
  cp "$BK/syncJMFeed.js" "$SYNC"
  cp "$BK/jmvMovementRollup.js" "$ROLL"
}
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
echo "mutate_jm_zip64 — proving the gate bites"
echo ""

# Baseline: the gate must be GREEN before we start, or the run proves nothing.
if ! node "$GATE" >/dev/null 2>&1; then
  echo "  ABORT: gate is already RED before any mutation. Fix that first."
  exit 1
fi
echo "  (baseline green)"
echo ""

# 1. The original bug: patch local headers only, leave the central directory.
#    This is the exact mistake made during development on 2026-12-26.
perl -0pi -e 's/if \(buf\.readUInt32LE\(p \+ 20\) === SENTINEL\)/if (false)/' "$UTIL"
perl -0pi -e 's/if \(buf\.readUInt32LE\(p \+ 24\) === SENTINEL\)/if (false)/' "$UTIL"
expect_red "central directory left saturated (the 'Bad compressed size' bug)"

# 2. Inverse: patch the central directory only, leave local headers.
perl -0pi -e 's/if \(lCsize === SENTINEL\)/if (false)/' "$UTIL"
perl -0pi -e 's/if \(lUsize === SENTINEL\)/if (false)/' "$UTIL"
expect_red "local headers left saturated"

# 3. Stop re-tagging the ZIP64 extra field, so a reader re-applies 64-bit sizes.
perl -0pi -e 's/buf\.writeUInt16LE\(NEUTRALISED, q\);/;/g' "$UTIL"
expect_red "ZIP64 extra field left tagged 0x0001"

# 4. Detector goes blind — normaliser then treats every ZIP64 file as plain.
perl -0pi -e 's/function bufferIsZip64\(buf\) \{/function bufferIsZip64(buf) { return false;/' "$UTIL"
expect_red "bufferIsZip64() always returns false"

# 5. Detector cries wolf — a plain zip would be needlessly rewritten.
perl -0pi -e 's/function bufferIsZip64\(buf\) \{/function bufferIsZip64(buf) { return true;/' "$UTIL"
expect_red "bufferIsZip64() always returns true"

# 6. Normalisation silently does nothing.
perl -0pi -e 's/function normaliseBuffer\(buf\) \{/function normaliseBuffer(buf) { return { changed: false, patched: 0, entries: 0 };/' "$UTIL"
expect_red "normaliseBuffer() is a no-op"

# 7. The fix is unwired from the job entirely.
perl -0pi -e 's/^.*normaliseFile\(filePath.*$//m' "$SYNC"
expect_red "syncJMFeed.js no longer calls normaliseFile()"

# 8. Wired, but AFTER readFile — useless, because readFile is what gets killed.
restore
perl -0pi -e 's/(\n\s*\/\* 1b\. ZIP64 guard.*?\n\s*\}\n)//s' "$SYNC"
perl -0pi -e 's/(wb = XLSX\.readFile\(parsePath, \{ cellDates: false \}\);)/$1\n    normaliseFile(filePath, filePath + ".z64fix");/' "$SYNC"
expect_red "normaliseFile() called after XLSX.readFile()"

# 9. The require is dropped.
restore
perl -0pi -e "s/^const \{ normaliseFile \}.*\$//m" "$SYNC"
expect_red "zip64 require removed from syncJMFeed.js"

# --- the rollup side -------------------------------------------------------
# syncJMFeed archives the ORIGINAL file, so every archive from 2026-12-27 is
# ZIP64 and the rollup reads straight from it. Fixing only the importer leaves
# the rollup dying the same silent death the next morning.

# 10. The rollup reverts to a raw XLSX.readFile on the archive path.
restore
perl -0pi -e 's/const wb   = openFeedWorkbook\(filepath\);/const wb   = XLSX.readFile(filepath, { dense: false });/' "$ROLL"
expect_red "readXlsxFeedFile() reverted to an unguarded XLSX.readFile()"

# 11. The dimensions reader is left unguarded.
restore
perl -0pi -e 's/const wb  = openFeedWorkbook\(filepath\);/const wb  = XLSX.readFile(filepath, { dense: false });/' "$ROLL"
expect_red "readXlsxDimensions() reverted to an unguarded XLSX.readFile()"

# 12. openFeedWorkbook stops normalising.
restore
perl -0pi -e 's/    normaliseBuffer\(buf\);/    ;/' "$ROLL"
expect_red "openFeedWorkbook() no longer calls normaliseBuffer()"

# 13. The require is dropped from the rollup.
restore
perl -0pi -e "s/^const \{ normaliseBuffer \} = require\('\.\.\/utils\/zip64'\);\$//m" "$ROLL"
expect_red "zip64 require removed from jmvMovementRollup.js"

echo ""
if [ "$caught" -eq "$total" ]; then
  echo "  $caught/$total mutations caught — gate is real."
  echo ""
  exit 0
fi
echo "  $caught/$total caught — THE GATE HAS HOLES."
echo ""
exit 1
