'use strict';
/* ONE SOURCE OF TRUTH FOR WHAT WE MAY SAY ABOUT A PRODUCT'S WARRANTY.
 *
 * ⚠️ THE MISTAKE THIS EXISTS TO PREVENT, which was live until 2026-12-04:
 *
 * /pages/returns-policy stated that James Martin products carry a ONE YEAR
 * limited warranty. The James Martin warranty document, dated 10/01/2026,
 * is headed TWENTY FIVE-YEAR LIMITED PRODUCT WARRANTY. We were publishing a
 * figure twenty-five times short, on our largest brand, and talking
 * customers out of the single best reason to buy from an authorized dealer.
 *
 * A warranty term is a CLAIM. It needs a receipt, it needs to be right, and
 * it must not be restated from memory in three templates that then drift
 * apart. Every surface that mentions a term reads it from here.
 *
 * ⚠️ THE EXCLUSION THAT MAKES THIS NON-TRIVIAL. The 25 years does not cover
 * stone tops:
 *
 *     "For vanity tops, this Warranty does not apply to any stone tops,
 *      which have a separate manufacturer warranty."
 *
 * A large share of what BVO sells is a vanity WITH a stone top. So the same
 * brand yields three different honest answers depending on product_type, and
 * a flat brand-level badge would be a false claim on thousands of listings.
 * That is why this takes product_type and not just brand.
 *
 * WHAT IS DELIBERATELY ABSENT:
 *   - Huntington Brass. Their terms are real and often better than James
 *     Martin's (limited lifetime on ceramic cartridges and on chrome/PVD
 *     finishes), but they vary by CARTRIDGE TYPE and FINISH, and we do not
 *     model either per SKU. Claiming a term we cannot determine per product
 *     is the same error in a new coat. Returns null until the data exists.
 *   - Any comparative claim ("best warranty in the industry"). Nothing has
 *     been compared yet.
 *   - Any suggestion BVO extends or backs the coverage. We help file. The
 *     manufacturer warrants.
 *
 * Sources: docs/policy/WARRANTY_SECTION_DRAFT.md
 */

const JMV = 'James Martin Vanities';

/* ⚠️ These two lists are duplicated from src/controllers/productsController.js
   (CABINET_TYPES / WITH_TOP_TYPES). They are NOT imported, because importing a
   controller into a util inverts the dependency and drags the DB pool in with
   it. gate_warranty_claim.js asserts the two copies still agree, so drift is
   caught by machine rather than by somebody noticing a wrong badge. */
const CABINET_TYPES  = ['Single Sink Cabinet Only', 'Double Sink Cabinet Only'];
const WITH_TOP_TYPES = ['Single Sink Vanity With Top', 'Double Sink Vanity With Top'];

/* ⚠️ CORRECTED 2026-12-04, AFTER THE FIRST VERSION SHIPPED TOO NARROW.
 *
 * v1 covered cabinets and vanities-with-tops and nothing else, so 14 of 60
 * sampled James Martin products showed no warranty at all — mirrors, linen
 * cabinets and console vanities among them. That under-claimed on roughly a
 * quarter of the brand, including the mirrors and linen cabinets the
 * "Complete the Look" strip pushes people toward.
 *
 * The document does not say "vanities". It says "James Martin Vanities
 * PRODUCTS are warrantied ... for twenty-five (25) years", with one carve-out
 * for stone tops. So the covered set is nearly everything.
 *
 * ⚠️ BUT NOT A BLANKET DEFAULT-ALLOW, which was the obvious next move and is
 * wrong. The importer's own type map can emit 'MAP Price', 'MSRP', 'Product
 * Name' and 'General Products' — spreadsheet header rows and catch-alls that
 * reach the column as real values. Defaulting unknown types to "covered"
 * would print a 25-year warranty on those. The list stays explicit and
 * unknown still fails closed to silence; it is simply the RIGHT list now.
 * Every value below is taken from CATEGORY_TYPE_MAP and the productType
 * assignments in src/jobs/importJamesMartinFeed.js. */
const COVERED_PLAIN = [
  'Single Sink Cabinet Only', 'Double Sink Cabinet Only',
  'Single Sink Console',      'Double Sink Console',
  'Mirror', 'Medicine Cabinet', 'Linen Cabinet', 'Side Cabinet',
  'Storage Cabinet', 'Shelf', 'Hutch', 'Drawer Unit', 'Bench',
  'Metal Base', 'Pedestal Sink', 'Pull',
];

/* Covered, but the top they ship with is not. These need the caveat.
   'Vanity' is the importer's generic fallback and may or may not include a
   top, so it takes the caveated form — the caveat is true either way. */
const COVERED_WITH_CAVEAT = WITH_TOP_TYPES.concat(['Vanity']);

/* Stone and surface products. The 25 years explicitly does not reach them.
   Backsplashes are here deliberately: they are cut from the same stone and
   composite as the tops, so claiming the furniture warranty on one would be
   the stone-top error wearing a different product_type. */
const TOP_TYPES = ['Stone Top', 'Composite Top', 'Vanity Top',
                   'Countertop Unit', 'Backsplash'];

/* Belt and braces for values nobody has added yet. A future 'Quartz Top' or
   'Counter Insert' must fail to silence even if someone forgets this file. */
const TOP_PATTERN = /\btops?\b|counter|backsplash|splash/i;

const JMV_TERM = '25-Year Manufacturer Warranty';

/* What the customer may be told, by (brand, product_type).
 *
 * Returns null when we cannot substantiate a term. Null means SAY NOTHING —
 * it does not mean "fall back to something vague". A reassuring sentence we
 * cannot back is worth less than silence, because it converts once and then
 * produces a refund and a bad review. */
function forProduct(product) {
  if (!product) return null;

  const brand = String(product.brand || '').trim();
  const type  = String(product.product_type || '').trim();

  if (brand !== JMV) return null;

  /* ⚠️ ORDER MATTERS. 'Single Sink Vanity With Top' contains the word "Top"
     and would be caught by TOP_PATTERN below, so the covered-with-caveat
     case has to be answered BEFORE any exclusion runs. Reversing these two
     blocks silently removes the warranty from every vanity sold with a top —
     the largest covered group in the catalogue. */
  if (COVERED_WITH_CAVEAT.includes(type)) {
    return {
      term:   JMV_TERM,
      scope:  'James Martin covers defects in material and workmanship on the vanity ' +
              'for 25 years from purchase, for residential use.',
      /* Not a footnote we can drop when space is tight. Without it the badge
         claims 25 years on a stone top, which the warranty document denies in
         plain words. */
      caveat: 'Stone and quartz tops carry a separate warranty from the top\'s manufacturer.',
      href:   '/pages/returns-policy#warranty',
    };
  }

  /* Stone and surface products — the one carve-out in the document. The
     named list and the pattern are both checked: the list is the truth for
     today's values, the pattern catches a value added later by someone who
     did not read this file. */
  if (TOP_TYPES.includes(type) || TOP_PATTERN.test(type)) return null;

  if (COVERED_PLAIN.includes(type)) {
    return {
      term:   JMV_TERM,
      scope:  'James Martin covers defects in material and workmanship for 25 years ' +
              'from purchase, for residential use.',
      caveat: null,
      href:   '/pages/returns-policy#warranty',
    };
  }

  /* Unknown, blank, and the importer's non-product values — 'MAP Price',
     'MSRP', 'Product Name', 'General Products', 'Sample'. All fail closed to
     silence. This is why the covered set is a LIST and not a default. */
  return null;
}

/* True when a claim would be false rather than merely unknown. Used by the
   gate to prove the stone-top case is excluded on purpose and not by the
   accident of an unrecognised string. */
function isExcludedTop(product) {
  if (!product) return false;
  const type = String(product.product_type || '').trim();
  /* Mirrors forProduct's order: a vanity WITH a top is covered, not excluded,
     even though its name contains the word. */
  if (COVERED_WITH_CAVEAT.includes(type)) return false;
  return TOP_TYPES.includes(type) || TOP_PATTERN.test(type);
}

module.exports = {
  forProduct,
  isExcludedTop,
  JMV, JMV_TERM,
  CABINET_TYPES, WITH_TOP_TYPES, TOP_TYPES,
  COVERED_PLAIN, COVERED_WITH_CAVEAT, TOP_PATTERN,
  /* The importer's non-product values. Exported so the gate can assert they
     stay uncovered rather than restating the list and drifting from it. */
  NON_PRODUCT_TYPES: ['MAP Price', 'MSRP', 'Product Name', 'General Products', 'Sample'],
};
