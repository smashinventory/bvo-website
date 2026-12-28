#!/bin/bash
# =============================================================================
# mutate_trade_uploads.sh — negative test for gate_trade_uploads.js
#
# Every mutation below is a plausible way the #464 hardening could be undone,
# and most of them look harmless in a diff. The dangerous property they share
# is that the application still WORKS afterwards — documents upload, the queue
# fills, nobody notices. Only a gate catches that.
#
# CONSTRAINTS §27: macOS/BSD sed fails silently in mutation harnesses.
#                  Use perl -0pi -e throughout.
#
# Run from the repo root:  bash gates/mutate_trade_uploads.sh
# =============================================================================
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TU="$ROOT/src/utils/tradeUploads.js"
SU="$ROOT/src/utils/sessionUploads.js"
TC="$ROOT/src/controllers/tradeController.js"
GATE="$ROOT/gates/gate_trade_uploads.js"

BK=$(mktemp -d)
cp "$TU" "$BK/tradeUploads.js"
cp "$SU" "$BK/sessionUploads.js"
cp "$TC" "$BK/tradeController.js"

restore() {
  cp "$BK/tradeUploads.js"    "$TU"
  cp "$BK/sessionUploads.js"  "$SU"
  cp "$BK/tradeController.js" "$TC"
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
echo "mutate_trade_uploads — proving the gate bites"
echo ""

if ! node "$GATE" >/dev/null 2>&1; then
  echo "  ABORT: gate is already RED before any mutation. Fix that first."
  exit 1
fi
echo "  (baseline green)"
echo ""

# 1. THE BIG ONE. Store the uploaded bytes instead of sharp's output. The
#    application still works; the polyglot is simply kept.
perl -0pi -e 's/const out = await reencodeToWebp\(buf, \{ width: OUT_WIDTH, quality: OUT_QUALITY \}\);/const out = buf;/' "$TU"
expect_red "stores the uploaded bytes instead of the re-encoded ones"

# 2. The sniff is skipped, so anything sharp will touch gets through.
perl -0pi -e 's/if \(!sniff\(buf\)\) return null;/;/' "$SU"
expect_red "magic-byte sniff removed from the shared re-encode"

# 3. Re-encode failure falls through to writing the original — the exact
#    "just this once" that reopens the hole.
perl -0pi -e 's/if \(!out\) return null;/const out2 = out || buf; if (!out2) return null;/' "$TU"
perl -0pi -e 's/await fs\.promises\.writeFile\(path\.join\(destDir, name\), out,/await fs.promises.writeFile(path.join(destDir, name), (typeof out2 !== "undefined" ? out2 : out),/' "$TU"
expect_red "falls back to writing the original when the re-encode fails"

# 4. Back to diskStorage — bytes hit disk before inspection.
perl -0pi -e 's/storage: multer\.memoryStorage\(\),/storage: multer.diskStorage({ destination: (q,f,cb)=>cb(null, require("os").tmpdir()), filename: (q,f,cb)=>cb(null, "x-"+Date.now()) }),/' "$TU"
expect_red "multer switched back to diskStorage"

# 5. The generated name is replaced by the uploader's own.
perl -0pi -e 's/const name = `trade-\$\{Date\.now\(\)\}-\$\{crypto\.randomBytes\(8\)\.toString\(.hex.\)\}\.webp`;/const name = file.originalname;/' "$TU"
expect_red "stored filename taken from the upload instead of generated"

# 6. PDF quietly allowed through again by widening the sniff.
#    ⚠️ NOTE, 2026-12-27: this mutation exposed that the PDF refusal was
#    ACCIDENTAL — sharp happened to lack a PDF loader, so widening the sniff
#    changed no observable behaviour and the gate stayed green. Two fixes
#    followed: VipsForeignLoadPdf is now blocked, and the gate pins the
#    sniff allow-list directly instead of only testing it through sharp.
perl -0pi -e "s/if \(buf\[0\] === 0xFF && buf\[1\] === 0xD8 && buf\[2\] === 0xFF\) return 'jpeg';/if (buf.slice(0,5).toString('ascii') === '%PDF-') return 'jpeg';\n  if (buf[0] === 0xFF \&\& buf[1] === 0xD8 \&\& buf[2] === 0xFF) return 'jpeg';/" "$SU"
expect_red "PDF accepted by widening the sniff"

# 10. The PDF loader block is removed, so the refusal goes back to being a
#     property of how libvips happens to be compiled.
perl -0pi -e "s/'VipsForeignLoadPdfFile',//" "$SU"
perl -0pi -e "s/'VipsForeignLoadPdfBuffer',//" "$SU"
perl -0pi -e "s/'VipsForeignLoadPdf',//" "$SU"
expect_red "PDF loader block removed from libvips"

# 7. The admin viewer stops serving legacy PDFs — documents already on disk
#    become unreadable, which is a different kind of breakage but still one.
perl -0pi -e "s/'\.pdf': 'application\/pdf',//" "$TC"
expect_red "admin viewer no longer serves legacy .pdf documents"

# 8. A rejected upload still writes something.
perl -0pi -e 's/if \(!out\) return null;/if (!out) { await fs.promises.mkdir(destDir, { recursive: true }); await fs.promises.writeFile(path.join(destDir, "leak-" + Date.now()), buf); return null; }/' "$TU"
expect_red "a rejected upload leaves a file behind"

# 9. canAcceptUploads lies, so the controller would store nothing silently.
perl -0pi -e 's/function canAcceptUploads\(\) \{/function canAcceptUploads() { return true;/' "$TU"
perl -0pi -e 's/_sharp = require\(.sharp.\);/_sharp = null;/' "$SU"
expect_red "canAcceptUploads claims yes while sharp is missing"

echo ""
if [ "$caught" -eq "$total" ]; then
  echo "  $caught/$total mutations caught — gate is real."
  echo ""
  exit 0
fi
echo "  $caught/$total caught — THE GATE HAS HOLES."
echo ""
exit 1
