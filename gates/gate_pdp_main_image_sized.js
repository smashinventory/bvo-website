'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * gate_pdp_main_image_sized.js
 *
 * The PDP main image is the LCP element of the highest-traffic template on the
 * site. Measured 2026-12-29: the masters are 3500x3500 / 308 KB, and the box
 * they fill is never wider than ~600 CSS px. At ?width=800 the same file is
 * 19 KB — a 16x overdraw, on the exact pages the Google Ads spend will land on.
 *
 * It was missed for a simple reason: nothing looked broken. The thumbnails
 * already carried ?width=160, the page is fast on wifi, and Bunny edge-caches
 * the master. A human spot-check on a phone reports "fine". Only the byte count
 * shows it, which is why this is a gate and not a comment.
 *
 * ⚠️ THE LIGHTBOX IS DELIBERATELY EXCLUDED. Zoom reads data-full and must keep
 * the native 3500px file — that is the one place those bytes are the product.
 * A check that forced every image through the optimizer would break zoom, so
 * this gate asserts the opposite for lb-img: that it is NOT resized.
 *
 * ⚠️ srcset AND src MUST BOTH BE REBUILT on thumbnail select. The browser
 * prefers srcset over src, so setting src alone leaves the first photo on
 * screen for every subsequent click — a silent defect that looks like a
 * caching bug. The JS check below exists for that failure specifically.
 * ─────────────────────────────────────────────────────────────────────────── */

const fs   = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'views', 'pages', 'product.ejs');
const src  = fs.readFileSync(file, 'utf8');

let checks = 0, fails = 0;
function check(cond, label, detail) {
  checks++;
  if (cond) { console.log('  ok   ' + label); return; }
  fails++;
  console.log('  FAIL ' + label);
  if (detail) console.log('         ' + detail);
}

console.log('\ngate_pdp_main_image_sized — the LCP image is not served at 3500px\n');

/* ── 1. The server-rendered main image ─────────────────────────────────── */
/* ⚠️ DO NOT match to the first '>'. The attributes are EJS expressions and
   every `<%= … %>` contains a '>', so a non-greedy match to '>' stops inside
   the first interpolation and reports the ladder missing when it is there.
   Anchor on the tag's real closing attribute instead. Found the hard way
   2026-12-29: the gate failed 4 of 12 on a file that was correct. */
const mainTag = (src.match(/<img class="gallery-main-img"[\s\S]*?draggable="false">/) || [''])[0];

check(!!mainTag, 'the gallery-main-img tag is present');

/* ⚠️ TEST THE src ATTRIBUTE, NOT THE WHOLE TAG. The first version of this
   check was /\?width=/.test(mainTag), which the srcset's own ?width=600
   satisfied — so deleting ?width= from src passed the gate. Mutation M1
   found it. The src is what a browser without srcset support uses, and
   what Googlebot's simpler fetches take, so it has to be checked alone. */
const srcAttr = (mainTag.match(/\ssrc="([\s\S]*?)"\n/) || ['',''])[1];
check(/\?width=\d+/.test(srcAttr),
  'the main image SRC itself goes through the Bunny optimizer',
  'no ?width= in the src attribute — a no-srcset client gets the 3500px master');
check(/srcset=/.test(mainTag),
  'the main image carries a srcset ladder');
check(/sizes=/.test(mainTag),
  'the main image declares sizes',
  'without sizes the browser assumes 100vw and picks the largest candidate');

/* ⚠️ THE DESKTOP SLOT MUST BE RELATIVE, NOT A FIXED px. This is the exact
   mistake that shipped on 2026-12-29: sizes said "600px" while the gallery
   column measured 1022px at a 1878px viewport. The browser obeyed, picked
   the 600 rung, and painted a 600px image into a 1022px box — smaller
   files and visibly softer product photos, which is worse than the
   oversized master it replaced. The column is a fraction of a fluid grid,
   so the slot has to be expressed in vw and kept in step with the layout.
   A px value here is a number somebody guessed. */
const sizesAttr = (mainTag.match(/sizes="([^"]*)"/) || ['',''])[1];
const desktopSlot = sizesAttr.split(',').pop().trim();
check(/vw$/.test(desktopSlot),
  'the desktop sizes slot is relative (vw), not a guessed pixel width',
  'desktop slot is "' + desktopSlot + '" — measure the gallery column and '
  + 'express it as vw, or the browser will under-pick and upscale');

const widths = [...mainTag.matchAll(/\?width=(\d+)\s+\d+w/g)].map(m => +m[1]);
check(widths.length >= 3,
  'the ladder has at least three candidates (' + widths.length + ')');
check(widths.every(w => w <= 1600),
  'no ladder rung exceeds 1600px',
  'a rung above 1600 defeats the point — found ' + widths.join(', '));

/* ── 2. The JS swap must rebuild srcset, not just src ──────────────────── */
/* ⚠️ Window must comfortably exceed the function body. At {0,900} this
   silently stopped mid-function the moment a fourth srcset rung was added,
   and reported three checks failing on a correct file. Anchor on the next
   function instead of guessing a character budget. */
const selectFn = (src.match(/function select\(idx\)[\s\S]*?function showMore/) || [''])[0];

check(/\.src\s*=/.test(selectFn),
  'select() sets src');
check(/\.srcset\s*=/.test(selectFn),
  'select() ALSO sets srcset',
  'src alone is ignored when a stale srcset is present — every thumbnail '
  + 'click would keep showing the first photo');
check(/\?width=/.test(selectFn),
  'the swapped-in URL is optimizer-sized too',
  'the first paint would be small and every click after it 308 KB');

/* ── 3. The lightbox must NOT be resized ───────────────────────────────── */
/* Match the whole statement, however it is written, so that the "not
   resized" check below is the one that fires when somebody appends a
   ?width= here — rather than the presence check failing and reporting
   that data-full is gone, which it is not. */
const lbLine = (src.match(/img\.src\s*=[^\n;]*data-full[^\n;]*;?/) || [''])[0];

check(!!lbLine,
  'the lightbox still reads data-full');
check(!/\?width=/.test(lbLine),
  'the lightbox is NOT optimizer-resized',
  'zoom needs the native master — resizing it defeats the feature');

/* ── 4. Thumbnails keep their own smaller size ─────────────────────────── */
check(/data-full="[^"]*"/.test(src) && /\?width=160/.test(src),
  'thumbnails stay at ?width=160 with data-full intact');

console.log('\n' + (fails
  ? 'gate_pdp_main_image_sized: FAILED ' + fails + ' of ' + checks
  : 'gate_pdp_main_image_sized: all ' + checks + ' checks pass'));
process.exit(fails ? 1 : 0);
