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

/** The median competitor term, in years, from the rows above.
 *  Lifetime terms are excluded from the median (they have no number) but they
 *  are the reason "longest" is unavailable — see anyMatchesOrBeatsUs(). */
function medianCompetitorYears() {
  const ys = ROWS.filter(r => !r.isUs && typeof r.termYears === 'number')
                 .map(r => r.termYears).sort((a, b) => a - b);
  if (!ys.length) return null;
  const m = Math.floor(ys.length / 2);
  return ys.length % 2 ? ys[m] : (ys[m - 1] + ys[m]) / 2;
}

/** How many times the median JMV's term is. Computed, never typed into copy. */
function multipleOfMedian() {
  const us = ROWS.find(r => r.isUs);
  const med = medianCompetitorYears();
  if (!us || !med) return null;
  return Math.round(us.termYears / med);
}

/** How JMV ranks: equal-best on a fixed term, behind only an open-ended one. */
function standing() {
  const us    = ROWS.find(r => r.isUs);
  const comps = ROWS.filter(r => !r.isUs);
  return {
    total:      ROWS.length,
    beatUs:     comps.filter(r => r.termYears === null || r.termYears > us.termYears).length,
    equalUs:    comps.filter(r => r.termYears === us.termYears).length,
    behindUs:   comps.filter(r => typeof r.termYears === 'number' && r.termYears < us.termYears).length,
    medianYears: medianCompetitorYears(),
    multiple:    multipleOfMedian(),
  };
}

/* ── WHAT WE CAN SAY ────────────────────────────────────────────────────────
 * ⚠️ THIS LIST IS THE POINT OF THE FILE. It was missing until 2026-12-25, and
 * its absence was a real failure, not an oversight of detail: the module
 * shipped with FORBIDDEN_SUPERLATIVES and no approved alternative at all. A
 * ban list with no alternative reads as "say nothing", and that is how a
 * defensible 25-year term ended up with no headline for three weeks.
 *
 * Every line below is TRUE against ROWS and is stronger than the superlative
 * it replaces, because it is specific. "Longest in the industry" is a boast a
 * reader discounts on sight. "25 years where most of this category gives you
 * one" is a fact they can check, and checking it is the point.
 *
 * Rule for anything added here: it must be verifiable from ROWS alone. If a
 * phrase needs a fact not in the table, it does not belong in this list. */
const APPROVED_CLAIMS = [
  {
    text: 'Backed by one of the strongest warranties in the category.',
    basis: 'Equal-best fixed term of the seven brands in ROWS; only an '
         + 'open-ended lifetime term on some CNC lines exceeds it.',
    replaces: 'longest / best warranty in the industry',
  },
  {
    text: 'Among the longest warranties in the industry.',
    basis: 'Tied first on fixed term with Signature Hardware. "Among" is '
         + 'accurate where "the" is not.',
    replaces: 'the longest warranty in the industry',
  },
  {
    text: '25 years, where most of this category offers one.',
    basis: 'Median competitor term is 1 year (Kohler, Vanity Atelier, big-box '
         + 'channel). This is the strongest line available and the easiest to '
         + 'verify — it invites the comparison rather than asserting a rank.',
    replaces: 'unmatched / nobody else comes close',
  },
  {
    text: 'A 25-year limited warranty on cabinetry — 25 times the industry median.',
    basis: 'multipleOfMedian() computes the figure from ROWS so it cannot '
         + 'drift from the sources. Re-check before publishing if ROWS change.',
    replaces: 'industry-leading warranty',
  },
  {
    text: 'Twenty-five years on the cabinet. Ninety days is not unusual in this category.',
    basis: 'Vanity & Co. publishes 90 days. Naming the floor is fair comment '
         + 'and lands harder than naming ourselves best.',
    replaces: 'any superlative about our own position',
  },
];

/** The approved line to use instead of a banned phrase. */
function useInstead(bannedPhrase) {
  const hit = APPROVED_CLAIMS.find(c => c.replaces.includes(String(bannedPhrase).toLowerCase()));
  return (hit || APPROVED_CLAIMS[0]).text;
}

/** Phrases that are false given the data above.
 *  Never surface one of these without useInstead() alongside it. */
const FORBIDDEN_SUPERLATIVES = [
  'longest warranty',
  'longest in the industry',
  'unmatched warranty',
  'best warranty in the industry',
  'nobody else comes close',
  'no one else offers',
  'industry-leading warranty',
];

module.exports = {
  ROWS, CHECKED, renderable, anyMatchesOrBeatsUs, FORBIDDEN_SUPERLATIVES,
  APPROVED_CLAIMS, useInstead, medianCompetitorYears, multipleOfMedian, standing,
};
