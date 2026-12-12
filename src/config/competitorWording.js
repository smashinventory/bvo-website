'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * competitorWording.js — how competitors word delivery and service promises.
 * Plan item D1. DATA, NOT A DOCUMENT. Every row carries its source URL.
 *
 * Checked 2026-12-07. Competitor policies change; re-read before quoting.
 *
 * ⚠️ READ THESE ROWS AS WORDING PATTERNS, NOT AS A COMPETITIVE SET. The owner
 * does not consider these brands peers and is not trying to match their
 * offers. What is useful here is the STRUCTURE their pages use, not their
 * prices. Do not write copy that positions BVO against any of them by name,
 * and do not treat their pricing as a benchmark BVO must beat.
 *
 * BVO's white-glove price and scope are PENDING VENDOR QUOTES (as of
 * 2026-12-07) and will be published once those land. "Quoted by phone" is a
 * deliberate placeholder, not an oversight — do not flag it as a gap.
 * ─────────────────────────────────────────────────────────────────────────── */

const CHECKED = '2026-12-07';

const COMPETITORS = [
  {
    name: 'UniqueVanities',
    url: 'https://www.uniquevanities.com/shipping.html',
    baseTier: 'Free curbside LTL freight; residential delivery, inside delivery '
            + 'explicitly not guaranteed.',
    whiteGlove: {
      priced: true,
      price: 'Free on all double vanities; $99 on all single-sink vanities.',
      scope: 'Inside placement, up to two flights of stairs, unpacking, debris '
           + 'removal, set-up capped at 15 minutes, no tools used.',
    },
    damageWindow: '3 business days to report freight damage.',
    note: 'Smaller online retailer, not a brand BVO competes with. Included '
        + 'only because its scope wording is the most specific found — the '
        + 'bounded list (placement, stairs, unpacking, debris, time cap) is a '
        + 'useful template. Its pricing is not a benchmark.',
  },
  {
    name: 'Bathgems',
    url: 'https://bathgems.com/policies/shipping-policy',
    baseTier: 'Curbside freight. States plainly that the driver will not bring '
            + 'the piece inside, up stairs, around corners, or into the room.',
    whiteGlove: {
      priced: false,
      price: 'Must be arranged and paid for before the order ships.',
      scope: 'Not published in detail.',
    },
    damageWindow: null,
    note: 'Blunt curbside wording — closest in tone to BVO\'s current page. '
        + 'Same "arrange before shipping" constraint BVO has.',
  },
  {
    name: 'Willow Bath & Vanity',
    url: 'https://willowbathandvanity.com/shipping-and-delivery/',
    baseTier: 'Curbside default; reverts to curbside when site conditions '
            + 'prevent white glove.',
    whiteGlove: {
      priced: true,
      price: 'Shown and assigned at checkout where the ZIP supports it.',
      scope: 'Explicitly EXCLUDES assembly, plumbing, electrical, wall '
           + 'mounting, and haul-away of old fixtures.',
    },
    damageWindow: null,
    note: 'Only competitor found that offers white glove as a checkout option '
        + 'rather than a phone call. Page was ~623 days old at time of check, '
        + 'so treat as possibly stale.',
  },
];

/* What BVO publishes today, for comparison. Not a competitor row. */
const BVO_TODAY = {
  baseTier: 'Free curbside LTL with liftgate, continental US, no minimum.',
  whiteGlove: {
    priced: false,
    price: 'Quoted by phone on (877) 777-1948 before ordering. PENDING VENDOR '
         + 'QUOTES — price and scope to be published once they land.',
    scope: 'Not yet published, by decision rather than omission.',
    checkoutOption: false,
  },
  damageWindow: '48 hours visible, 21 days concealed.',
};

/* The recurring structure across every competitor read. Useful as a checklist
 * for any BVO delivery copy, not as a claim about the whole industry. */
const COMMON_PATTERN = [
  'curbside freight as the default tier, stated plainly',
  'a white glove tier with its scope spelled out',
  'a price or a clear "quoted before shipping" rule',
  'availability qualified by ZIP or site conditions',
  'a damage-reporting window',
];

module.exports = { COMPETITORS, BVO_TODAY, COMMON_PATTERN, CHECKED };
