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

/* Tops sold on their own. The 25 years explicitly does not reach them. */
const TOP_TYPES = ['Stone Top', 'Composite Top'];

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

  if (CABINET_TYPES.includes(type)) {
    return {
      term:   JMV_TERM,
      scope:  'James Martin covers defects in material and workmanship for 25 years ' +
              'from purchase, for residential use.',
      caveat: null,
      href:   '/pages/returns-policy#warranty',
    };
  }

  if (WITH_TOP_TYPES.includes(type)) {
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

  /* Tops on their own, and anything whose product_type we do not recognise.
     Both get silence rather than a guess. */
  if (TOP_TYPES.includes(type)) return null;
  return null;
}

/* True when a claim would be false rather than merely unknown. Used by the
   gate to prove the stone-top case is excluded on purpose and not by the
   accident of an unrecognised string. */
function isExcludedTop(product) {
  return !!product && TOP_TYPES.includes(String(product.product_type || '').trim());
}

module.exports = {
  forProduct,
  isExcludedTop,
  JMV, JMV_TERM,
  CABINET_TYPES, WITH_TOP_TYPES, TOP_TYPES,
};
