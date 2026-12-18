#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_sale_discount.js — the true per-SKU sale (MegaSale), workstream 1.

   WHAT IT HOLDS

   1. resolve() EXECUTED, not matched. Every branch of the rule is run at a
      fixed instant against real fixtures (Rule 14). The ENUM-empty-string
      case, the typo ceiling, the divide-by-zero and the unparseable date
      are all live assertions, not greps for the lines that implement them.

   2. THE NO-OP. A cart item with no sale columns must price EXACTLY as it
      did before this feature existed. The old max(bundle, tier) formula is
      re-run here and compared, the same way gate_cart_pricing proved the
      original extraction.

   3. ONE RULE, TWO LANGUAGES. The SQL fragment is derived from the same
      ALLOWED_TYPES set the JS reads, so renaming a type in one place fails
      the other. That is the Rule 18 trap saleRule.js names: not a test that
      re-implements its subject, but a second caller with its own copy.

   4. THE FEED CANNOT WIPE A SALE. importJamesMartinFeed's ON DUPLICATE KEY
      UPDATE must name no sale_* column. If one is ever added, every active
      markdown is cleared at 03:00 and nothing is logged.

   5. THE BADGE CANNOT LIE. is_deal admits a product to the Deals page and
      discounts nothing. A MegaSale badge on such a row would promise a
      markdown that does not exist — the precise dishonesty workstream 2
      exists to remove — so the gate asserts the badge is ABSENT for it.

   ⚠️ NO DATABASE. Every check is pure computation or a file read, so this
   runs without DB_PASS. gate_orders_visibility died for want of that
   (OPEN_ITEMS #407) and the lesson is cheap to apply.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* Comments stripped before any text search. A phrase matched inside a
   comment is a check that passes because someone DOCUMENTED the rule, not
   because the code does it — found three times this month across these
   gates, each time by a mutation harness rather than by reading. */
function strip(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

let pass = 0;
const fails = [];
function ok(desc, cond) {
  if (cond) { pass += 1; } else { fails.push(desc); console.log(`  \x1b[31mFAIL\x1b[0m  ${desc}`); }
}
function eq(desc, got, want) {
  ok(`${desc}  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`,
     got === want);
}

const SD      = require('../src/config/saleDiscount');
const pricing = require('../src/utils/cartPricing');

/* A fixed instant. Every window assertion is relative to THIS, so the gate
   does not start failing in January because a fixture date went past. */
const NOW   = new Date('2026-12-14T12:00:00Z');
const AFTER = new Date('2027-06-01T12:00:00Z');

/* ══ 1. resolve() — executed across every branch ═══════════════════════ */
console.log('\n── 1. resolve(), executed ──');

const R = (row, price, now) => SD.resolve(row, price, now === undefined ? NOW : now);

eq('percent 10 of 1000',            R({ sale_discount_type: 'percent', sale_discount_value: 10 }, 1000), 10);
eq('amount 50 of 1000 -> 5%',       R({ sale_discount_type: 'amount',  sale_discount_value: 50 }, 1000), 5);
/* The whole reason the owner wanted a rule rather than a stored price: the
   same $50 rule follows the price when the JM feed moves it. */
eq('amount 50 of 500 -> 10%',       R({ sale_discount_type: 'amount',  sale_discount_value: 50 }, 500), 10);
eq('DECIMAL arrives as a string',   R({ sale_discount_type: 'percent', sale_discount_value: '12.50' }, 1000), 12.5);

console.log('   the ENUM hazard:');
eq("type '' (MySQL non-strict)",    R({ sale_discount_type: '',        sale_discount_value: 10 }, 1000), 0);
eq('type null',                     R({ sale_discount_type: null,      sale_discount_value: 10 }, 1000), 0);
eq('type undefined',                R({ sale_discount_value: 10 }, 1000), 0);
eq("type 'PERCENT' (wrong case)",   R({ sale_discount_type: 'PERCENT', sale_discount_value: 10 }, 1000), 0);
eq("type ' percent' (padded)",      R({ sale_discount_type: ' percent', sale_discount_value: 10 }, 1000), 0);

console.log('   values that are not a sale:');
eq('value 0',                       R({ sale_discount_type: 'percent', sale_discount_value: 0 }, 1000), 0);
eq('value negative',                R({ sale_discount_type: 'percent', sale_discount_value: -10 }, 1000), 0);
eq('value null',                    R({ sale_discount_type: 'percent', sale_discount_value: null }, 1000), 0);
eq('null row entirely',             R(null, 1000), 0);

console.log('   the typo ceiling:');
eq('percent 90 clamps to MAX',      R({ sale_discount_type: 'percent', sale_discount_value: 90 }, 1000), SD.MAX_SALE_PCT);
eq('amount 500 on a $400 item',     R({ sale_discount_type: 'amount',  sale_discount_value: 500 }, 400), SD.MAX_SALE_PCT);
ok('MAX_SALE_PCT is between 1 and 99',
   SD.MAX_SALE_PCT > 0 && SD.MAX_SALE_PCT < 100);
/* ⚠️ A CEILING OF 100 WOULD BE A CEILING THAT DOES NOTHING: a 100% rule
   prices the item at zero and the clamp would not have caught the typo it
   exists for. Asserted as a RANGE so raising the ceiling is a deliberate
   act rather than an edit nothing notices. */
ok('MAX_SALE_PCT still caps a 90% typo', SD.MAX_SALE_PCT < 90);

console.log('   price base:');
eq('price 0 -> no divide by zero',  R({ sale_discount_type: 'amount',  sale_discount_value: 50 }, 0), 0);
eq('price negative',                R({ sale_discount_type: 'amount',  sale_discount_value: 50 }, -5), 0);
eq('price null',                    R({ sale_discount_type: 'amount',  sale_discount_value: 50 }, null), 0);

console.log('   the window:');
const win = v => Object.assign({ sale_discount_type: 'percent', sale_discount_value: 10 }, v);
eq('no bounds -> live',             R(win({}), 1000), 10);
eq('starts in the future',          R(win({ sale_starts_at: '2026-12-20' }), 1000), 0);
eq('started in the past',           R(win({ sale_starts_at: '2026-12-01' }), 1000), 10);
eq('already ended',                 R(win({ sale_ends_at: '2026-12-01' }), 1000), 0);
eq('ends in the future',            R(win({ sale_ends_at: '2026-12-31' }), 1000), 10);
eq('inside both bounds',            R(win({ sale_starts_at: '2026-12-01', sale_ends_at: '2026-12-31' }), 1000), 10);
eq('outside both bounds',           R(win({ sale_starts_at: '2026-12-01', sale_ends_at: '2026-12-31' }), 1000, AFTER), 0);
/* ⚠️ INVALID DATE COMPARES FALSE TO EVERYTHING, so a naive `now >= start`
   reads garbage as "not started" while a naive `now <= end` reads the SAME
   garbage as "still running". Those two disagree, which is how a sale ends
   up live on one surface and dead on another. Both must close. */
eq('unreadable start closes',       R(win({ sale_starts_at: 'whenever' }), 1000), 0);
eq('unreadable end closes',         R(win({ sale_ends_at: 'whenever' }), 1000), 0);
eq('empty-string bounds are open',  R(win({ sale_starts_at: '', sale_ends_at: '' }), 1000), 10);

/* ══ 2. The badge ══════════════════════════════════════════════════════ */
console.log('\n── 2. the badge cannot lie ──');

eq('default label when none set',
   SD.labelFor({ sale_discount_type: 'percent', sale_discount_value: 10 }, 1000, NOW), 'MegaSale');
eq('custom label honoured',
   SD.labelFor({ sale_discount_type: 'percent', sale_discount_value: 10, sale_label: 'Boxing Day' }, 1000, NOW), 'Boxing Day');
eq('blank label falls back',
   SD.labelFor({ sale_discount_type: 'percent', sale_discount_value: 10, sale_label: '   ' }, 1000, NOW), 'MegaSale');
eq('no sale -> null, not a default',
   SD.labelFor({ sale_discount_type: 'percent', sale_discount_value: 0 }, 1000, NOW), null);
/* THE ONE THAT MATTERS. is_deal admits to the Deals page and discounts
   nothing. Badging it would advertise a markdown that is not there. */
eq('is_deal=1 alone gets NO badge', SD.labelFor({ is_deal: 1 }, 1000, NOW), null);
eq('is_deal=1 alone gets NO discount', R({ is_deal: 1 }, 1000), 0);
eq('expired sale loses its badge',
   SD.labelFor(win({ sale_ends_at: '2026-12-01' }), 1000, NOW), null);

/* ══ 3. cartPricing — the no-op, then the max ══════════════════════════ */
console.log('\n── 3. cartPricing ──');

/* The formula as it stood BEFORE sale existed, written out here on purpose.
   This is the one place a gate may re-state its subject: the point is to
   compare today's code against the OLD behaviour, so the old behaviour has
   to be stated somewhere. It is frozen — it must never be "fixed" to match
   a change in cartPricing, because then it proves nothing. */
const OLD_MAX = (it, t) => {
  const raw = parseFloat(it.bundle_discount_pct) || 0;
  const b = [0, 5, 10, 15].includes(raw) ? raw : 0;
  const tp = (typeof t === 'number' && Number.isFinite(t) && t > 0 && t <= 100) ? t : 0;
  return Math.max(b, tp);
};

const PLAIN = [
  { product_id: 1, price: 1000, qty: 1, bundle_discount_pct: 0 },
  { product_id: 2, price: 500,  qty: 2, bundle_discount_pct: 15 },
  { product_id: 3, price: 9.99, qty: 3, bundle_discount_pct: 0, is_sample: true },
  { product_id: 4, price: 250,  qty: 1, bundle_discount_pct: 99 },   // invalid, clamps to 0
];
[0, 5, 10, 15, 20, 25].forEach((tier) => {
  PLAIN.forEach((it) => {
    eq(`no-op: sku ${it.product_id} @ tier ${tier}`,
       pricing.effectiveDiscountPct(it, tier, NOW), OLD_MAX(it, tier));
  });
});

const plainNow   = pricing.priceCart(PLAIN, { tierPct: 10, sampleEligible: true, now: NOW });
const plainLater = pricing.priceCart(PLAIN, { tierPct: 10, sampleEligible: true, now: AFTER });
eq('no-op: subtotal is clock-independent without sale columns',
   plainNow.subtotal, plainLater.subtotal);
ok('no-op: every plain line reports salePct 0',
   plainNow.lines.every(l => l.salePct === 0));
ok('no-op: every plain line reports saleLabel null',
   plainNow.lines.every(l => l.saleLabel === null));

console.log('   sale joins the SAME max (owner 2026-12-14):');
const s20 = { product_id: 9, price: 1000, qty: 1, bundle_discount_pct: 15,
              sale_discount_type: 'percent', sale_discount_value: 20 };
eq('sale 20 vs bundle 15 -> 20, NOT 32',  pricing.effectiveDiscountPct(s20, 0, NOW), 20);
eq('sale 20 vs tier 10 -> 20',            pricing.effectiveDiscountPct(s20, 10, NOW), 20);
eq('sale 20 vs tier 25 -> 25, tier wins', pricing.effectiveDiscountPct(s20, 25, NOW), 25);
eq('unit price 1000 -> 800',              pricing.unitPrice(s20, 0, NOW), 800);

const saleCart = pricing.priceCart([s20], { tierPct: 10, now: NOW });
eq('line carries salePct',   saleCart.lines[0].salePct, 20);
eq('line carries the label', saleCart.lines[0].saleLabel, 'MegaSale');
eq('subtotal 800',           saleCart.subtotal, 800);
/* When the sale beats the tier, the tier contributed nothing and the cart
   must say so rather than reclassifying a markdown as a member benefit.
   The same fact workstream 3 has to put into words for a losing coupon. */
eq('tierDiscount is 0 when the sale beats the tier', saleCart.tierDiscount, 0);

console.log('   expiry self-heals in a stale session:');
const expiring = { product_id: 10, price: 1000, qty: 1, bundle_discount_pct: 0,
                   sale_discount_type: 'percent', sale_discount_value: 20,
                   sale_ends_at: '2026-12-14T23:59:59Z' };
eq('before the end -> 800',
   pricing.priceCart([expiring], { now: new Date('2026-12-14T10:00:00Z') }).subtotal, 800);
eq('after the end -> 1000, with no re-add',
   pricing.priceCart([expiring], { now: new Date('2026-12-15T10:00:00Z') }).subtotal, 1000);

console.log('   the typo cannot empty the till:');
eq('a 90% rule charges MAX, not 90',
   pricing.priceCart([{ product_id: 11, price: 1000, qty: 1, bundle_discount_pct: 0,
                        sale_discount_type: 'percent', sale_discount_value: 90 }],
                     { now: NOW }).subtotal,
   1000 * (1 - SD.MAX_SALE_PCT / 100));

/* ══ 4. One rule, two languages ════════════════════════════════════════ */
console.log('\n── 4. the SQL mirrors the JS ──');

const sql = SD.ACTIVE_SALE_SQL;
/* DERIVED FROM THE SET, NOT TYPED OUT. Rename a member of ALLOWED_TYPES
   and this fails until the SQL is renamed too — which is the only reason
   the two definitions are allowed to exist at all. */
[...SD.ALLOWED_TYPES].forEach((t) => {
  ok(`SQL admits the '${t}' type`, sql.includes(`'${t}'`));
});
eq('SQL names exactly as many types as the JS allows',
   (sql.match(/'[a-z]+'/g) || []).length, SD.ALLOWED_TYPES.size);
ok('SQL requires a positive value',          /sale_discount_value\s*>\s*0/.test(sql));
ok('SQL tolerates a NULL start',             /sale_starts_at\s+IS\s+NULL/.test(sql));
ok('SQL tolerates a NULL end',               /sale_ends_at\s+IS\s+NULL/.test(sql));
ok('SQL bounds the start on NOW()',          /sale_starts_at\s*<=\s*NOW\(\)/.test(sql));
ok('SQL bounds the end on NOW()',            /sale_ends_at\s*>=\s*NOW\(\)/.test(sql));
/* ⚠️ THE FRAGMENT IS CONCATENATED INTO QUERY STRINGS BY ITS CALLERS. A
   placeholder or an interpolation here becomes an injection point in every
   one of them. saleRule.SALE_WHERE carries the same warning for the same
   reason — and it takes exactly one placeholder, so "no ? at all" is the
   correct assertion for THIS constant specifically. */
eq('SQL takes no bound parameters', (sql.match(/\?/g) || []).length, 0);
ok('SQL interpolates nothing',      !sql.includes('${'));
/* The ceiling is a charging rule, not an admission rule. A typo'd 90% row
   must still SHOW on the Deals page — hiding it is hiding the thing the
   admin most needs to find. */
ok('SQL does NOT filter on the ceiling', !sql.includes(String(SD.MAX_SALE_PCT)));

/* ══ 5. The nightly feed cannot wipe a sale ════════════════════════════ */
console.log('\n── 5. the JM importer leaves sale columns alone ──');

const imp = strip(read('src/jobs/importJamesMartinFeed.js'));
const odku = imp.slice(imp.indexOf('ON DUPLICATE KEY UPDATE'));
ok('importer file was found and has an ON DUPLICATE KEY UPDATE',
   imp.includes('ON DUPLICATE KEY UPDATE'));
SD.COLUMNS.forEach((c) => {
  /* ⚠️ THE FAILURE THIS CATCHES IS SILENT AND TOTAL. One line added to
     that UPDATE list — `sale_discount_value = VALUES(sale_discount_value)`
     — clears every live markdown at 03:00 and logs nothing. The sale
     columns are safe today only by OMISSION, which is not a safeguard
     until something asserts it. */
  ok(`importer never writes ${c}`, !odku.includes(c));
});

/* ══ 6. Write path and read path share one allow-list ══════════════════ */
console.log('\n── 6. admin write path ──');

const admin = strip(read('src/controllers/adminController.js'));
ok('adminController requires saleDiscount',
   /require\(['"]\.\.\/config\/saleDiscount['"]\)/.test(admin));

/* ⚠️ REPOINTED 2026-12-18, DELIBERATELY — read this before "fixing" it.
   These eight checks used to match the normalising logic as TEXT inside
   adminController: ALLOWED_TYPES.has(...), Math.min(...MAX_SALE_PCT),
   each column name followed by a colon, and the all-null clear. That logic
   moved verbatim into saleDiscount.fieldsFromInput when the bulk "apply
   sale to selected" action arrived and needed the same rule, so the text
   searches went red against code that had not changed behaviour at all.

   A prior version of gate_deals_banners was once found enforcing a
   SUPERSEDED owner decision, so a gate going red after a refactor gets
   repointed on purpose and with a note, never quietly relaxed.

   The repoint makes these STRONGER, not weaker. Matching text only ever
   proved the controller contained some characters; executing the function
   proves the rule. The one thing text can still tell us — that the
   controller DELEGATES rather than carrying its own copy — is kept, and
   gate_sale_bulk §2 covers the no-second-copy half in more depth. */
ok('admin delegates the sale columns to saleDiscount.fieldsFromInput',
   /\.\.\.saleDiscount\.fieldsFromInput\(\s*body\s*\)/.test(admin));
ok('admin does NOT re-implement the allow-list check',
   !/ALLOWED_TYPES\.has\(/.test(admin));
ok('admin does NOT re-implement the ceiling clamp',
   !/Math\.min\([^)]*MAX_SALE_PCT/.test(admin));

/* The rule itself, EXECUTED rather than matched (Rule 14). */
const wIn = (o) => SD.fieldsFromInput(o);
ok('the write path validates against the allow-list',
   wIn({ sale_discount_type: 'free', sale_discount_value: '20' }).sale_discount_type === null);
ok('the write path clamps a percent at MAX_SALE_PCT',
   wIn({ sale_discount_type: 'percent', sale_discount_value: '90' }).sale_discount_value === SD.MAX_SALE_PCT);
SD.COLUMNS.forEach((c) => {
  ok(`the write path returns ${c}`,
     Object.prototype.hasOwnProperty.call(wIn({}), c));
});
/* Both halves or neither: a type with no value, or a window with no type,
   is a rule that resolves differently depending on who reads it. */
ok('the write path clears the whole block when the rule is not live',
   SD.COLUMNS.every(c => wIn({ sale_discount_type: 'percent',
                               sale_discount_value: '0',
                               sale_starts_at: '2027-01-01T00:00',
                               sale_label: 'MegaSale' })[c] === null));

/* ══ 7. The cart carries the RULE, not a resolved number ═══════════════ */
console.log('\n── 7. cart carries the rule ──');

const cartSrc = strip(read('src/controllers/cartController.js'));
ok('cartController requires saleDiscount',
   /require\(['"]\.\.\/config\/saleDiscount['"]\)/.test(cartSrc));
/* Derived from COLUMNS so four-of-five is impossible. An omitted
   sale_ends_at reads as "no bound" and makes an expired sale eternal —
   the undefined-column family that produced the blank cart tiles. */
ok('the add query selects the sale columns from saleDiscount.COLUMNS',
   /saleDiscount\.COLUMNS\.map/.test(cartSrc));
ok('new lines spread the sale fields',    /\.\.\.saleFields/.test(cartSrc));
ok('re-added lines refresh the sale fields',
   /Object\.assign\(\s*existing\s*,\s*saleFields\s*\)/.test(cartSrc));
/* fieldsFrom must hand back all five keys even from an empty row, or a
   caller gets a partial rule. */
const ff = SD.fieldsFrom({});
eq('fieldsFrom returns every column', Object.keys(ff).length, SD.COLUMNS.length);
ok('fieldsFrom nulls what is absent', SD.COLUMNS.every(c => ff[c] === null));
ok('fieldsFrom copies what is present',
   SD.fieldsFrom({ sale_discount_type: 'percent' }).sale_discount_type === 'percent');

/* ⚠️ THE CART MUST NOT STORE A RESOLVED PERCENT. If it did, a sale that
   ended overnight would keep discounting a session opened yesterday — and
   the session is what gets charged. Asserted by behaviour, not by text:
   the same item priced at two instants must differ. */
const ruleItem = { product_id: 12, price: 1000, qty: 1, bundle_discount_pct: 0,
                   sale_discount_type: 'percent', sale_discount_value: 20,
                   sale_ends_at: '2026-12-31T23:59:59Z' };
ok('the same cart item prices differently before and after expiry',
   pricing.priceCart([ruleItem], { now: NOW }).subtotal
   !== pricing.priceCart([ruleItem], { now: AFTER }).subtotal);

/* ══ 8. The display, treatment C ═══════════════════════════════════════ */
console.log('\n── 8. the storefront display ──');

const SALE_ROW = { sale_discount_type: 'percent', sale_discount_value: 20 };
const blk = SD.priceBlock(SALE_ROW, 1060, 1766, NOW);
ok('priceBlock returns a block for a live sale', !!blk);
eq('sale price is 20% off the REGULAR price', blk.salePrice, 848);
eq('regular price is carried through',          blk.regularPrice, 1060);
eq('msrp is carried for the PDP third point',   blk.msrp, 1766);
eq('percent is rounded for the badge',          blk.pct, 20);
eq('no sale -> null, not an empty object',      SD.priceBlock({}, 1060, 1766, NOW), null);
eq('is_deal alone -> null',                     SD.priceBlock({ is_deal: 1 }, 1060, 1766, NOW), null);
/* ⚠️ A compare_price BELOW the selling price must not print "Save $-200".
   Catalogue data has been wrong in this direction before. */
eq('msrp below price is suppressed', SD.priceBlock(SALE_ROW, 1060, 900, NOW).msrp, 0);

const attached = SD.attach([
  { price: 1060, compare_price: 1766, ...SALE_ROW },
  { price: 500,  compare_price: 800 },
], NOW);
ok('attach sets _sale on a sale row',      !!attached[0]._sale);
ok('attach sets _sale null on a plain row', attached[1]._sale === null);

/* The queries must carry the columns, or `_sale` is computed from
   undefined and silently null on every card. */
const prodModel = strip(read('src/models/Product.js'));
ok('Product.js list query selects the sale columns from COLUMNS',
   /saleDiscount\.COLUMNS\.map/.test(prodModel));
ok('Product.js attaches the block after the numeric cast',
   /parseFloat\(p\.price\)[\s\S]{0,1200}saleDiscount\.attach\(clean\)/.test(prodModel));

const collSrc = strip(read('src/controllers/collectionsController.js'));
ok('collectionsController Deals query selects the sale columns',
   /saleDiscount\.COLUMNS\.map/.test(collSrc));

const pdpCtl = strip(read('src/controllers/productsController.js'));
ok('productsController attaches the block to the PDP product',
   /saleDiscount\.attach\(\[product\]\)/.test(pdpCtl));

/* ⚠️ TREATMENT C IS "EXTRA N% OFF" AGAINST THE REGULAR PRICE, and the
   templates must not drift back to striking MSRP. Striking MSRP would make
   a MegaSale card identical in shape to the ordinary card every product in
   this catalogue already renders — which is the whole thing the owner
   chose this treatment to avoid. */
const cardTpl = read('views/pages/collection.ejs');
ok('card has a MegaSale branch keyed on _sale', /product\._sale/.test(cardTpl));
ok('card badge reads "Extra N% off"',           /Extra <%= product\._sale\.pct %>% off/.test(cardTpl));
ok('card strikes the REGULAR price, not MSRP',
   /card-price__was[\s\S]{0,120}product\._sale\.regularPrice/.test(cardTpl));
ok('the MegaSale branch comes BEFORE the ordinary _onSale branch',
   cardTpl.indexOf('product._sale') < cardTpl.indexOf('} else if (_onSale)'));

const pdpTpl = read('views/pages/product.ejs');
ok('PDP has a MegaSale branch', /product\._sale/.test(pdpTpl));
ok('PDP shows the third point (MSRP line)', /detail-msrp-line/.test(pdpTpl));

/* ⚠️ THE CSS MUST BE WHERE THE PAGES ACTUALLY LOAD IT. site3.css is
   conditional and NOT loaded on collections or products — putting card
   rules there is invisible on every page that has cards. Caught before it
   shipped on 2026-12-14; asserted so it cannot come back. */
const bundleCss = read('public/css/site-bundle.css');
const siteCss   = read('public/css/site.css');
const site3Css  = read('public/css/site3.css');
ok('MegaSale CSS is in site-bundle.css (loaded on every page)',
   /card-save-badge--mega/.test(bundleCss));
ok('MegaSale CSS is in its source site.css too',
   /card-save-badge--mega/.test(siteCss));
ok('MegaSale CSS is NOT in the conditionally-loaded site3.css',
   !/card-save-badge--mega/.test(site3Css));

/* ══ Result ════════════════════════════════════════════════════════════ */
console.log(`\n${pass} checks passed, ${fails.length} failed.`);
if (fails.length) {
  console.log('\x1b[31mRED.\x1b[0m The sale rule is not behaving as specified.');
  process.exit(1);
}
console.log('\x1b[32mGREEN.\x1b[0m One sale rule, two languages, and the feed cannot wipe it.');
