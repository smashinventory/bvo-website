#!/usr/bin/env node
/* ══════════════════════════════════════════════════════════════════════
 * gate_sale_bulk — one normaliser, two writers, and a bulk action that
 *                  cannot quietly become a mass clear
 *
 * WHAT THIS GUARDS
 * ----------------
 * WS1 added a second writer of the five sale columns: the "apply sale to
 * selected" bulk action on the product list, alongside the single-product
 * save that already existed. The spec's reason for it is that setting a
 * markdown one SKU at a time "is the thing that makes a sale not happen".
 *
 * Two writers of one rule is the Rule 18 shape that actually bites — not a
 * test that re-implements its subject, but a second CALLER that does. So
 * the normalising logic lives in saleDiscount.fieldsFromInput and BOTH
 * paths call it. This gate EXECUTES that function (Rule 14) rather than
 * grepping for its name, and separately asserts that neither caller has
 * grown its own copy.
 *
 * ⚠️ THE ASYMMETRY THAT MATTERS MOST. fieldsFromInput answers "all five
 * columns NULL" for two different questions: "clear this sale" and "that
 * input was not a usable sale". On the single-product form those are safely
 * the same — the admin is looking at the one row they edited. In bulk they
 * are not: a blank value box would wipe the markdown off every selected SKU
 * and the flash would say it worked. The bulk handler therefore REFUSES a
 * non-live result, and clearing is a separately named action. That refusal
 * is the single most important thing in this file, because the failure it
 * prevents is silent, destructive and plausible.
 * ════════════════════════════════════════════════════════════════════════ */

'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sd   = require(path.join(ROOT, 'src/config/saleDiscount'));

const ADMIN_CTRL = path.join(ROOT, 'src/controllers/adminController.js');
const PRODUCTS   = path.join(ROOT, 'views/pages/admin/products.ejs');

let passed = 0;
const failures = [];
function check(label, cond, detail) {
  if (cond) { passed++; return true; }
  failures.push(detail ? `${label}\n      ${detail}` : label);
  return false;
}

const ctrl = fs.readFileSync(ADMIN_CTRL, 'utf8');
const view = fs.readFileSync(PRODUCTS, 'utf8');

/* Strip comments before asserting anything about code. This codebase
   documents heavily, and more than one gate has matched its own subject's
   prose — gate_sale_offer did exactly that. */
const code = ctrl
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

console.log('gate_sale_bulk — one normaliser, two writers\n');

/* ── 1. the normaliser, executed ───────────────────────────────────────── */
console.log('── 1. fieldsFromInput, executed ──');

check('fieldsFromInput is exported',
  typeof sd.fieldsFromInput === 'function',
  'saleDiscount.fieldsFromInput is missing. Both the product save and the '
  + 'bulk action call it; without it neither can write a sale.');

const F = (o) => sd.fieldsFromInput(o);

/* The 60% ceiling, clamped at the WRITE. */
const over = F({ sale_discount_type: 'percent', sale_discount_value: '90' });
check('a percent above the ceiling is clamped, not rejected',
  over.sale_discount_value === sd.MAX_SALE_PCT,
  `90% came back as ${over.sale_discount_value}, expected ${sd.MAX_SALE_PCT}. `
  + 'Clamping at the write is what makes the admin see what will actually '
  + 'apply, instead of typing 90 and being quietly charged 60 later.');

check('a percent below the ceiling is untouched',
  F({ sale_discount_type: 'percent', sale_discount_value: '20' }).sale_discount_value === 20,
  'A 20% sale must store 20.');

/* ⚠️ AMOUNT IS NOT CLAMPED BY THE PERCENT CEILING, deliberately. $90 off is
   a perfectly ordinary markdown; MAX_SALE_PCT is a percentage ceiling and
   applying it to dollars would silently turn $90 off into $60 off. */
check('a dollar amount is NOT clamped by the percent ceiling',
  F({ sale_discount_type: 'amount', sale_discount_value: '90' }).sale_discount_value === 90,
  '$90 off was clamped to the percent ceiling. MAX_SALE_PCT is a percentage, '
  + 'and applying it to a dollar figure turns a legitimate $90 markdown into '
  + '$60 with nothing to show for it.');

/* The ENUM guard: anything outside the allow-list becomes NULL, never ''. */
for (const bad of ['', 'PERCENT', 'free', 'percent ', null, undefined, 0, 'dollars']) {
  const r = F({ sale_discount_type: bad, sale_discount_value: '20' });
  check(`type ${JSON.stringify(bad)} is refused as NULL`,
    r.sale_discount_type === null,
    `Got ${JSON.stringify(r.sale_discount_type)}. MySQL in non-strict mode `
    + `stores '' for an out-of-range value; the only real protection is `
    + `refusing it before the query. NULL reads as "not on sale", '' reads `
    + `as a markdown of unknown size.`);
}

/* Both halves or neither. */
for (const v of ['', '0', '-5', 'abc', null, undefined]) {
  const r = F({ sale_discount_type: 'percent', sale_discount_value: v,
                sale_starts_at: '2027-01-01T00:00', sale_label: 'MegaSale' });
  check(`value ${JSON.stringify(v)} clears the WHOLE block`,
    r.sale_discount_type === null && r.sale_discount_value === null
      && r.sale_starts_at === null && r.sale_ends_at === null
      && r.sale_label === null,
    `Got ${JSON.stringify(r)}. A type without a positive value is not a sale, `
    + `and half a rule is the thing that resolves differently on two surfaces: `
    + `the window or label would survive with no discount attached.`);
}

check('the label is cut to 40 characters',
  F({ sale_discount_type: 'percent', sale_discount_value: '20',
      sale_label: 'x'.repeat(60) }).sale_label.length === 40,
  'sale_label is VARCHAR(40); an over-long label must be sliced here rather '
  + 'than truncated by MySQL, which in non-strict mode does it silently.');

check('a blank label becomes NULL rather than an empty string',
  F({ sale_discount_type: 'percent', sale_discount_value: '20',
      sale_label: '   ' }).sale_label === null,
  "A whitespace-only label must be NULL so labelFor() falls back to the site "
  + "default, rather than rendering an empty badge.");

check('every call returns all five columns, never a partial',
  sd.COLUMNS.every(c => Object.prototype.hasOwnProperty.call(F({}), c))
    && sd.COLUMNS.every(c => Object.prototype.hasOwnProperty.call(
         F({ sale_discount_type: 'percent', sale_discount_value: '20' }), c)),
  'A partial return lets a caller spread three of five columns into an '
  + 'UPDATE and leave the other two stale — the undefined-column family in '
  + 'SESSION_HANDOFF §6.');

/* ── 2. both writers go through it ─────────────────────────────────────── */
console.log('\n── 2. one normaliser, two callers ──');

const callCount = (code.match(/saleDiscount\.fieldsFromInput\s*\(/g) || []).length;
check('adminController calls fieldsFromInput at least twice',
  callCount >= 2,
  `Found ${callCount} call(s). The single-product save and the bulk sale `
  + `action must BOTH route through it. One call means a writer has grown `
  + `its own copy.`);

/* ⚠️ THE REAL TEST OF "NO SECOND COPY". Grepping for the function name only
   proves someone calls it; it says nothing about whether a hand-rolled
   duplicate sits alongside. The duplicate would have to re-derive the
   allow-list and the ceiling, so look for those instead. */
check('no second copy of the allow-list check in the controller',
  (code.match(/ALLOWED_TYPES\.has\s*\(/g) || []).length === 0,
  'adminController tests ALLOWED_TYPES directly. That check belongs to '
  + 'fieldsFromInput now — a second one here is the start of the drift this '
  + 'gate exists to prevent.');

check('no second copy of the ceiling clamp in the controller',
  !/Math\.min\s*\([^)]*MAX_SALE_PCT/.test(code),
  'adminController clamps with MAX_SALE_PCT directly. The clamp lives in '
  + 'fieldsFromInput.');

/* ── 3. the bulk action refuses rather than mass-clearing ──────────────── */
console.log('\n── 3. an invalid bulk sale refuses ──');

const saleBlock = code.slice(
  code.indexOf("action === 'sale'"),
  code.indexOf("action === 'clear-sale'") >= 0
    ? code.indexOf("action === 'clear-sale'")
    : undefined
);

check("the bulk 'sale' action exists",
  code.includes("action === 'sale'"),
  'No bulk sale action in productBulkAction.');

check("the separate 'clear-sale' action exists",
  code.includes("action === 'clear-sale'"),
  "Clearing must be its own named action. If the only way to clear were to "
  + "submit an empty sale, then every mistyped sale would clear instead — "
  + "which is exactly the behaviour the refusal below prevents.");

check('the bulk sale refuses when the normaliser returns no type',
  /sale_discount_type\s*===\s*null/.test(saleBlock)
    && /return\s+res\.redirect/.test(saleBlock),
  'The bulk handler does not check for a null type before its UPDATE. '
  + 'fieldsFromInput returns all-NULL for BOTH "clear this" and "that was '
  + 'not a usable sale" — in bulk that would wipe the markdown off every '
  + 'selected SKU because one box was left blank, and report success.');

check('the refusal happens BEFORE any UPDATE in the sale branch',
  saleBlock.indexOf('sale_discount_type === null') < saleBlock.indexOf('UPDATE products'),
  'The null check must precede the UPDATE, or it guards nothing.');

check('the clear-sale branch nulls all five columns',
  (() => {
    const clear = code.slice(code.indexOf("action === 'clear-sale'"));
    const upd = clear.slice(clear.indexOf('UPDATE products'), clear.indexOf('WHERE id IN'));
    return sd.COLUMNS.every(c => new RegExp(`${c}\\s*=\\s*NULL`).test(upd));
  })(),
  'clear-sale must null every one of the five columns. Leaving a window or '
  + 'label behind is a rule half-deleted.');

/* ── 4. the UI cannot reintroduce the shapes already fixed ─────────────── */
console.log('\n── 4. the product-list UI ──');

check('the sale panel exists on the product list',
  /id="salePanel"/.test(view),
  'No sale panel in products.ejs — the bulk action has no way to be reached.');

/* ⚠️ The panel must NOT be a <form>. products.ejs already has #bulkForm,
   and a second form here is how the Danger Zone delete buttons ended up
   posting to the save endpoint (fixed 2026-12-17). gate_form_csrf catches
   nesting generally; this pins the specific element. */
check('the sale panel is not itself a <form>',
  !/<form[^>]*id="salePanel"/.test(view),
  'The sale panel is a <form>. Its values are copied into #bulkForm at '
  + 'submit time precisely so there is only one form on this page.');

check('the sale fields are carried into the bulk form',
  sd.COLUMNS.every(c => view.includes(`'${c}'`)),
  'Not every sale column is copied into #bulkForm before submit, so one of '
  + 'them silently arrives empty and the normaliser clears the block.');

check('no inline onclick on the new controls (CSP)',
  !/data-act="sale(Toggle|Apply)"[^>]*onclick=/.test(view)
    && /data-act="saleToggle"/.test(view)
    && /data-act="saleApply"/.test(view),
  'The new buttons must go through the delegated data-act dispatcher; '
  + 'inline handlers are blocked by the CSP.');

check('both new actions are registered in the dispatcher',
  /saleToggle\s*:/.test(view) && /saleApply\s*:/.test(view),
  'A data-act with no entry in the dispatcher map is a dead button — it '
  + 'looks live and does nothing.');

/* ── 5. nothing here touches what prices an existing order ─────────────── */
console.log('\n── 5. blast radius ──');

check('the bulk action writes only the five sale columns',
  (() => {
    const upd = saleBlock.slice(saleBlock.indexOf('UPDATE products'),
                                saleBlock.indexOf('WHERE id IN'));
    const assigned = (upd.match(/(\w+)\s*=\s*\?/g) || []).map(s => s.split(/\s*=/)[0].trim());
    return assigned.every(c => sd.COLUMNS.includes(c));
  })(),
  'The bulk sale UPDATE assigns a column outside saleDiscount.COLUMNS. A '
  + 'bulk action that reaches price, compare_price or is_active would change '
  + 'far more than the admin asked for, across every selected row at once.');

/* ── report ────────────────────────────────────────────────────────────── */
console.log('');
if (failures.length) {
  console.log(`\x1b[31m${passed} checks passed, ${failures.length} FAILED.\x1b[0m\n`);
  failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  console.log('');
  process.exit(1);
}
console.log(`${passed} checks passed, 0 failed.`);
console.log('\x1b[32mGREEN.\x1b[0m One normaliser, two writers, and an invalid bulk sale refuses.');
