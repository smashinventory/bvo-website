#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# mutate_size_config_lps.sh — negative test for gate_size_config_lps.js
#
# A gate that has never failed is a gate nobody has tested. Each mutation
# below breaks exactly one thing the gate claims to defend; the gate must
# go red for every one, and the file must be byte-identical afterwards.
#
# Run:  bash gates/mutate_size_config_lps.sh
# ═══════════════════════════════════════════════════════════════════════
set -u
cd "$(dirname "$0")/.." || exit 1

GATE="node gates/gate_size_config_lps.js"
CTRL="src/controllers/inspirationController.js"
VIEW="views/pages/inspiration-guide.ejs"
MIG="database/migrations/037_size_config_lps.sql"

pass=0; fail=0

# $1 file  $2 sed expression  $3 description
mutate () {
  local file="$1" expr="$2" desc="$3"
  cp "$file" "$file.mutbak"
  perl -0pi -e "$expr" "$file"
  if cmp -s "$file" "$file.mutbak"; then
    echo "  SKIP (mutation did not apply) — $desc"
    mv "$file.mutbak" "$file"; fail=$((fail+1)); return
  fi
  if $GATE >/dev/null 2>&1; then
    echo "  FAIL (gate stayed green) — $desc"; fail=$((fail+1))
  else
    echo "  ok   (gate went red)      — $desc"; pass=$((pass+1))
  fi
  mv "$file.mutbak" "$file"
}

echo "baseline:"
if $GATE >/dev/null 2>&1; then echo "  ok   gate is green before mutating"
else echo "  FAIL gate is already red — fix that first"; exit 1; fi

# Snapshot the three files as they are RIGHT NOW. The leak check below
# compares against this, not against HEAD: on the commit that introduces
# these files they are new or modified, so `git diff --quiet` is red
# before a single mutation runs and proves nothing.
SNAP=$(mktemp -d)
for f in "$CTRL" "$VIEW" "$MIG"; do
  mkdir -p "$SNAP/$(dirname "$f")"; cp "$f" "$SNAP/$f"
done
trap 'rm -rf "$SNAP"' EXIT

echo
echo "mutations:"

# 1 — the original bug: double-sink matched as a prefix only.
mutate "$CTRL" \
  "s/\\/\\(\\^\\|-\\)double-sink\\(-\\|\\\$\\)\\/\\.test\\(slug\\)/slug.startsWith('double-sink-')/" \
  "showcase: double-sink back to a prefix-only match"

# 2 — the objection module stops being threaded onto the render.
mutate "$CTRL" \
  "s/objectionBlocks: _PAID_LP_OBJECTIONS\\[page\\.slug\\]/objectionBlocksXX: _PAID_LP_OBJECTIONS[page.slug]/" \
  "objection module: no longer passed to the view"

# 3 — a typo'd block key, which renders a panel silently missing.
mutate "$CTRL" \
  "s/'72-inch-double-sink-vanity': \\['expert', 'fit'/'72-inch-double-sink-vanity': ['expert', 'fitt'/" \
  "objection module: unknown block key in the order map"

# 4 — a paid LP gets added to the hub, breaking the orphan rule.
mutate "$CTRL" \
  "s/'luxury-bathroom-vanity-ideas',/'luxury-bathroom-vanity-ideas', '60-inch-double-sink-vanity',/" \
  "hub: a paid LP added to CATEGORIES"

# 5 — the showcase drops back to the four-product courtesy strip.
mutate "$CTRL" \
  "s/'60-inch-double-sink-vanity': \\{\\n    count:    9/'60-inch-double-sink-vanity': {\\n    count:    4/" \
  "showcase: 60in strip cut to 4 products"

# 6 — the view stops including the partial.
mutate "$VIEW" \
  "s/include\\('\\.\\.\\/partials\\/objection-block'\\)/include('..\\/partials\\/social-share')/" \
  "view: objection partial removed"

# 7 — the H1 drifts off the exact keyword.
mutate "$MIG" \
  "s/'60 Inch Double Sink Vanity',\\n '<p>Good call/'60in Double Sink Vanity',\\n '<p>Good call/" \
  "copy: 60in H1 no longer the exact keyword"

# 8 — hours typed instead of tokenised, the two-copies bug themeSettings records.
mutate "$MIG" \
  "s/\\{\\{contact_hours\\}\\}/Mon-Sat 9am-6pm ET/g" \
  "copy: service hours hard-typed instead of the token"

# 9 — a superlative lands in the copy.
mutate "$MIG" \
  "s/Good call on the double\\./The lowest price on every double./" \
  "copy: a banned superlative in the body"

# 10 — the migration starts mutating rows that are already live.
mutate "$MIG" \
  "s/INSERT IGNORE INTO pages\\n  \\(slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type\\)\\nVALUES\\n\\('60-inch/UPDATE pages SET sort_order = 1 WHERE slug = 'luxury-bathroom-vanity';\\nINSERT IGNORE INTO pages\\n  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type)\\nVALUES\\n('60-inch/" \
  "blast radius: migration starts UPDATEing pages"

# 11 — the countertop bug: type restriction dropped from a paid LP.
#      This is the one the gate could not see until 2027-01-02.
mutate "$CTRL" \
  's/types:    _VANITY_WITH_TOP,\n//' \
  "showcase: a paid LP loses its vanity type restriction"

# 12 — the restriction is declared but never reaches the SQL.
mutate "$CTRL" \
  's/p\.product_type IN/p.producttype IN/' \
  "showcase: type restriction declared but not applied to the query"

echo
echo "restored files are identical to the originals:"
leaked=0
for f in "$CTRL" "$VIEW" "$MIG"; do
  cmp -s "$f" "$SNAP/$f" || { echo "  FAIL $f differs from its pre-mutation snapshot"; leaked=1; }
done
[ "$leaked" -eq 0 ] && echo "  ok   no mutation leaked" || fail=$((fail+1))
# A stray .mutbak left behind means a mutation aborted mid-flight.
if ls "$CTRL.mutbak" "$VIEW.mutbak" "$MIG.mutbak" >/dev/null 2>&1; then
  echo "  FAIL a .mutbak file was left behind"; fail=$((fail+1))
else
  echo "  ok   no .mutbak files left behind"
fi

echo
echo "final check:"
if $GATE >/dev/null 2>&1; then echo "  ok   gate is green again"
else echo "  FAIL gate is red after restore"; fail=$((fail+1)); fi

echo
echo "$pass passed, $fail failed"
exit $([ "$fail" -eq 0 ] && echo 0 || echo 1)
