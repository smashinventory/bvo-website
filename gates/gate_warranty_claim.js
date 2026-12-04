'use strict';
/* THE WARRANTY TERM WE PRINT IS TRUE FOR THE PRODUCT IT SITS ON.
 *
 * ⚠️ THE BUG THIS EXISTS TO PREVENT, which was live until 2026-12-04:
 *
 * /pages/returns-policy stated James Martin products carry a ONE YEAR
 * warranty. The warranty document, dated 10/01/2026, is headed TWENTY
 * FIVE-YEAR LIMITED PRODUCT WARRANTY. Twenty-five times short, on the
 * largest brand in the catalogue.
 *
 * ⚠️ AND THE BUG THE FIX COULD EASILY INTRODUCE. The obvious correction is a
 * "25-Year Warranty" badge on every James Martin product. That is FALSE on
 * thousands of listings, because the same document says:
 *
 *     "For vanity tops, this Warranty does not apply to any stone tops,
 *      which have a separate manufacturer warranty."
 *
 * A vanity sold WITH a stone top is covered on the vanity and not on the
 * top. A stone top sold on its own is not covered at all. So the honest
 * answer depends on product_type, and the first instinct — brand-level
 * badge — is the thing to guard against.
 *
 * RULE 14. This gate does not grep the view for the string "25". It calls
 * the real util with real product shapes, and renders the real template
 * block through EJS, then reads what came out.
 */

const fs   = require('fs');
const path = require('path');
const ejs  = require('ejs');

if (!process.env.DB_PASS) process.env.DB_PASS = 'gate-placeholder-never-dialled';

const ROOT = path.join(__dirname, '..');
let fail = 0;
const ok = (n, c, d) => {
  console.log((c ? '  ok   ' : '  FAIL ') + n + (c ? '' : '   <- ' + d));
  if (!c) fail += 1;
};
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const js   = p => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const W = require(path.join(ROOT, 'src/utils/warranty.js'));

/* ── 1. The util decides correctly, per product_type ──────────────────── */

console.log('--- the util answers per product, not per brand ---');

const jmv = (type) => W.forProduct({ brand: 'James Martin Vanities', product_type: type });

const cab = jmv('Single Sink Cabinet Only');
ok('a cabinet-only vanity gets a term', !!cab, 'no warranty returned for a covered product');
ok('that term is 25 years, not 1', !!cab && /\b25\b/.test(cab.term) && !/\b1[\s-]?year/i.test(cab.term),
   cab ? `term reads "${cab.term}"` : 'no term');
ok('a cabinet-only vanity carries NO stone caveat', !!cab && cab.caveat === null,
   'a cabinet has no top, so a top caveat there is noise that trains people to ignore caveats');

const withTop = jmv('Double Sink Vanity With Top');
ok('a vanity WITH a top still gets the 25-year term', !!withTop && /\b25\b/.test(withTop.term),
   'the cabinet is covered even though the top is not');
ok('a vanity WITH a top carries the stone caveat', !!withTop && !!withTop.caveat && /stone/i.test(withTop.caveat),
   'without it the badge claims 25 years on a stone top, which the document denies');
ok('its scope sentence says the cover is on the vanity', !!withTop && /vanity/i.test(withTop.scope),
   'the scope must name what is covered, not just assert a number');

/* The two that must produce silence. Null here is a decision, not an
   oversight — see the util's header. */
for (const t of W.TOP_TYPES) {
  ok(`a "${t}" sold on its own gets NO warranty claim`, jmv(t) === null,
     'the 25 years explicitly does not reach tops; printing it here is a false claim');
}

ok('a non-James-Martin product gets no claim',
   W.forProduct({ brand: 'Huntington Brass', product_type: 'Faucet' }) === null,
   'HB terms vary by cartridge type and finish, which we do not model per SKU');

/* ⚠️ THE ASSERTION ABOVE DOES NOT EXERCISE THE BRAND CHECK, and that was a
   hole in this gate until the mutation harness found it. 'Faucet' matches
   none of the type lists, so it returns null down the fall-through path
   whether or not the brand is tested. Deleting `if (brand !== JMV)` left the
   gate green. These two use a JAMES-MARTIN-SHAPED product_type on another
   brand, which is the only way the brand check is load-bearing — and it is a
   real shape, since a cabinet from any manufacturer could carry that type. */
for (const other of ['Huntington Brass', 'ER Vanities', '']) {
  ok(`"${other || '(blank brand)'}" with a James Martin product_type still gets no claim`,
     W.forProduct({ brand: other, product_type: 'Single Sink Cabinet Only' }) === null &&
     W.forProduct({ brand: other, product_type: 'Double Sink Vanity With Top' }) === null,
     'the brand check is not gating the term — another brand is being given James Martin\'s warranty');
}
ok('an unrecognised product_type gets no claim',
   jmv('Some New Type We Added Later') === null,
   'a new type must fail closed to silence, never to a default term');
ok('a missing product returns null rather than throwing',
   W.forProduct(null) === null && W.forProduct(undefined) === null, 'it threw or returned a value');

/* ── 2. The duplicated type lists have not drifted ────────────────────── */

console.log('\n--- the util and the controller still agree on the type names ---');

const ctrl = js('src/controllers/productsController.js');
for (const [name, list] of [['CABINET_TYPES', W.CABINET_TYPES], ['WITH_TOP_TYPES', W.WITH_TOP_TYPES]]) {
  const m = ctrl.match(new RegExp(`const\\s+${name}\\s*=\\s*(\\[[^\\]]*\\])`));
  let parsed = null;
  try { parsed = m ? JSON.parse(m[1].replace(/'/g, '"')) : null; } catch (e) { parsed = null; }
  ok(`${name} matches productsController's copy`,
     !!parsed && JSON.stringify(parsed) === JSON.stringify(list),
     parsed ? `controller has ${JSON.stringify(parsed)}, util has ${JSON.stringify(list)}`
            : `could not read ${name} from the controller`);
}

/* ── 3. The view prints what the util said, and nothing of its own ────── */

console.log('\n--- the template renders the util\'s answer and hard-codes nothing ---');

const view = read('views/pages/product.ejs');

/* The block, lifted from the real file. Rendering the whole page would need
   the full locals of a product page; this is the same template text. */
const START = '<% if (typeof warranty !== \'undefined\' && warranty) { %>';
const sIdx  = view.indexOf(START);
/* ⚠️ ANCHOR ON </div> + <% } %>, NOT ON THE FIRST <% } %>.
   The block contains an inner `<% if (warranty.caveat) { %>`, so the first
   <% } %> after the start closes the CAVEAT, not the block. Slicing there
   hands EJS a fragment with an unclosed brace, and the gate dies with
   "Unexpected token 'catch'" — which it did, first run. The caveat's closer
   is preceded by </span>; only the block's closer follows a </div>. */
const endM  = sIdx === -1 ? null : view.slice(sIdx).match(/<\/div>\s*<% \} %>/);
const eIdx  = endM ? sIdx + endM.index + endM[0].length : -1;
ok('the warranty block is present in product.ejs', sIdx !== -1 && eIdx !== -1,
   'the block is gone — the term reaches no customer');

if (sIdx !== -1 && eIdx !== -1) {
  const block = view.slice(sIdx, eIdx);

  const render = (w) => ejs.render(block, { warranty: w });

  const outCab = render(cab);
  ok('rendering a cabinet-only product prints the 25-year term',
     /25-Year/.test(outCab), 'the term did not reach the markup');
  ok('and prints no stone caveat', !/stone/i.test(outCab),
     'a caveat appeared where the util said there was none');

  const outTop = render(withTop);
  ok('rendering a with-top product prints the stone caveat',
     /stone/i.test(outTop) && /separate/i.test(outTop),
     'the caveat was dropped in the markup even though the util supplied it');

  const outNull = render(null);
  ok('a null warranty renders nothing at all',
     outNull.trim() === '' || !/pdp-warranty/.test(outNull),
     'something was printed for a product we cannot substantiate');

  /* The whole point of the util. A number typed into the template is a
     number that cannot be corrected in one place. */
  const blockNoComments = block.replace(/<!--[\s\S]*?-->/g, '');
  ok('the template hard-codes no warranty term of its own',
     !/\b\d+\s*-?\s*Year\b/i.test(blockNoComments.replace(/<%[\s\S]*?%>/g, '')),
     'a literal term is typed into the markup; it must come from the util');
  ok('the block is guarded so a page without the local cannot crash',
     block.includes("typeof warranty !== 'undefined'"),
     'any other page rendering this partial would throw on an undefined local');
}

/* ── 4. The controller actually passes it ─────────────────────────────── */

console.log('\n--- the controller computes it and hands it to the view ---');

ok('productsController requires the util', /require\(['"]\.\.\/utils\/warranty['"]\)/.test(ctrl),
   'the util is not wired in');
ok('it passes warranty into the product render',
   /warranty:\s*warrantyUtil\.forProduct\(product\)/.test(ctrl),
   'computed and discarded, or never computed — the view will always see undefined');

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
