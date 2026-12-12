'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * warrantyComparison.js — sourced industry warranty terms, for the
 * industry-vs-JMV comparison graphic (plan item F4).
 *
 * DATA, NOT A DOCUMENT. Every row carries the URL it came from. A row with no
 * source must not render.
 *
 * ⚠️ READ THIS BEFORE WRITING ANY HEADLINE. JMV's 25 years is strong but it is
 * NOT the longest in the industry and NOT unique:
 *   - Signature Hardware lists 25 years on vanity cabinetry — equal to JMV.
 *   - CNC Cabinetry offers a limited LIFETIME warranty on some lines.
 * So "longest warranty in the industry", "unmatched", "nobody else comes
 * close" and similar are false. What IS defensible: 25 years is many times the
 * 1-year term that the volume brands and big-box retail channel offer.
 * Compare against the MEDIAN, not against the best.
 *
 * Terms change. `checked` is when the figure was read from the source.
 * ─────────────────────────────────────────────────────────────────────────── */

const CHECKED = '2026-12-07';

const ROWS = [
  {
    brand: 'James Martin Vanities',
    isUs: true,
    cabinetryTerm: '25 years',
    termYears: 25,
    note: 'Limited warranty on cabinetry. Stone tops are excluded in the '
        + 'document, which is why the product-page badge carries a caveat.',
    source: 'JMV 25 Year Limited Warranty document (supplied by the owner, '
          + 'not published at a public URL)',
    sourceUrl: null,
    checked: CHECKED,
  },
  {
    brand: 'Signature Hardware',
    isUs: false,
    cabinetryTerm: '25 years',
    termYears: 25,
    note: 'Listed on the Ayanna cabinet-only vanity; 5-year commercial term. '
        + 'Equal to JMV — do not imply we beat them.',
    source: 'Wayfair product listing, Signature Hardware 30" Ayanna',
    sourceUrl: 'https://www.wayfair.com/home-improvement/pdp/signature-hardware-30-ayanna-single-bathroom-vanity-cabinet-only-sgre4705.html',
    checked: CHECKED,
  },
  {
    brand: 'Kohler',
    isUs: false,
    cabinetryTerm: '1 year',
    termYears: 1,
    note: 'One year from purchase, normal residential use. Repair/replace at '
        + "Kohler's election; removal and installation costs excluded. "
        + 'Consistent across Charlemont, Seer, Hadron, Hearthaven, Tresham, '
        + 'Spacity and Jute listings.',
    source: 'Wayfair product listings quoting Kohler Co. warranty policy',
    sourceUrl: 'https://www.wayfair.com/home-improvement/pdp/kohler-archer-petite-bathroom-vanity-cabinet-koh12592.html',
    checked: CHECKED,
  },
  {
    brand: 'Vanity Atelier',
    isUs: false,
    cabinetryTerm: '1 year',
    termYears: 1,
    note: 'One year each on cabinetry, tops and hardware. Excludes improper '
        + 'installation, misuse, and normal wear including scratches and dents.',
    source: 'Vanity Atelier published warranty',
    sourceUrl: 'https://www.vanityatelier.com/vanity-atelier-warranty',
    checked: CHECKED,
  },
  {
    brand: 'Big-box retail channel (typical)',
    isUs: false,
    cabinetryTerm: '1 year',
    termYears: 1,
    note: 'One year against defects in materials and workmanship, normal '
        + 'residential use, repair or replacement as sole remedy.',
    source: 'Bathroom vanity limited warranty hosted on Lowe\'s product documents',
    sourceUrl: 'https://pdf.lowes.com/productdocuments/fd9a43e7-de2f-418d-9819-6714164c67b8/82362289.pdf',
    checked: CHECKED,
  },
  {
    brand: 'Vanity & Co.',
    isUs: false,
    cabinetryTerm: '90 days',
    termYears: 0.25,
    note: 'Ninety days on cabinetry, original purchaser, original site of '
        + 'installation. The short end of the range.',
    source: 'Vanity & Co. published warranty',
    sourceUrl: 'https://vanityandco.com/pages/warranty',
    checked: CHECKED,
  },
  {
    brand: 'CNC Cabinetry',
    isUs: false,
    cabinetryTerm: 'Lifetime (some lines)',
    termYears: null,
    note: 'Limited lifetime on some lines, limited 5-year on the Bedford line. '
        + 'LONGER THAN JMV. Included so nobody writes "longest in the industry".',
    source: 'CNC Cabinetry published warranty',
    sourceUrl: 'https://www.cnccabinetry.com/warranty',
    checked: CHECKED,
  },
];

/** Rows safe to render: every non-JMV row must carry a public URL. */
function renderable() {
  return ROWS.filter(r => r.isUs || (typeof r.sourceUrl === 'string' && r.sourceUrl.length > 0));
}

/** True when any competitor matches or beats JMV — kills "longest/unmatched" copy. */
function anyMatchesOrBeatsUs() {
  const us = ROWS.find(r => r.isUs);
  return ROWS.some(r => !r.isUs && (r.termYears === null || r.termYears >= us.termYears));
}

/** Phrases that are false given the data above. */
const FORBIDDEN_SUPERLATIVES = [
  'longest warranty',
  'longest in the industry',
  'unmatched warranty',
  'best warranty in the industry',
  'nobody else comes close',
  'no one else offers',
  'industry-leading warranty',
];

module.exports = { ROWS, CHECKED, renderable, anyMatchesOrBeatsUs, FORBIDDEN_SUPERLATIVES };
