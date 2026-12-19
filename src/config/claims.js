'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * claims.js — the positioning claims register.
 *
 * THIS IS DATA, NOT A DOCUMENT. gates/gate_positioning_claims.js executes
 * against it. Do not write a parallel prose write-up of what is in here;
 * the register is the record.
 *
 * THE RULE: every claim published to a customer needs a receipt. A receipt is
 * a document, a contract clause, a supplier's own published terms, or a
 * database fact — never "we have always said this".
 *
 * status:
 *   'substantiated' — receipt exists and is named in `receipt`
 *   'owner_stated'  — the owner asserts it; no document exists yet
 *   'unsubstantiated' — published with nothing behind it. THE GATE FAILS ON THESE.
 *   'contradicted'  — published text conflicts with other published text.
 *                     THE GATE FAILS ON THESE.
 * ─────────────────────────────────────────────────────────────────────────── */

const CLAIMS = [
  // ── Delivery ──────────────────────────────────────────────────────────────
  {
    id: 'delivery.standard_is_curbside',
    text: 'Standard delivery is to the end of the driveway by liftgate; moving '
        + 'the item inside is the customer\'s responsibility.',
    surfaces: ['pages:shipping-policy'],
    status: 'substantiated',
    receipt: 'LTL freight is booked curbside by default; no inside-delivery '
           + 'accessorial is purchased on the standard rate. See '
           + 'src/services/wwexService.js and the liftgate derivation in '
           + 'src/controllers/shippingController.js.',
  },
  {
    id: 'delivery.white_glove_is_paid_upgrade',
    text: 'White glove delivery into the home is available by calling before '
        + 'ordering.',
    surfaces: ['pages:shipping-policy'],
    status: 'owner_stated',
    receipt: null,
    note: 'No priced accessorial, no carrier-side configuration and no booking '
        + 'path for this exists in the codebase. It is handled by phone. The '
        + 'claim is honest only while someone actually answers that number and '
        + 'can arrange it.',
  },

  // ── Warranty ──────────────────────────────────────────────────────────────
  {
    id: 'warranty.jmv_25_year',
    text: '25-year limited warranty on James Martin Vanities cabinetry.',
    surfaces: ['pages:returns-policy', 'product:warranty-block'],
    status: 'substantiated',
    receipt: 'James Martin Vanities 25 Year Limited Warranty document, supplied '
           + 'by the owner 2026-12. Stone tops are excluded in plain words, '
           + 'which is why src/utils/warranty.js returns a caveat for any item '
           + 'sold with a top and null where it cannot substantiate a term.',
  },
  {
    id: 'warranty.erv_one_year',
    text: 'ER Vanities: 1 year on glides, hinges, and dead-on-arrival '
        + 'manufacturer defects.',
    surfaces: ['pages:returns-policy'],
    status: 'owner_stated',
    receipt: null,
    note: 'No warranty document exists. Published on the owner\'s statement '
        + 'alone (2026-12). This is the weakest receipt in the register and '
        + 'should be upgraded to a supplier document or withdrawn.',
  },
  {
    id: 'warranty.remedy_is_manufacturers_choice',
    text: 'The manufacturer chooses the remedy for transit or defect damage; '
        + 'it is capped at the purchase price, and installation and labor are '
        + 'not covered.',
    surfaces: ['pages:returns-policy'],
    status: 'substantiated',
    receipt: 'James Martin Vanities 25 Year Limited Warranty: remedy is '
           + 'repair, replacement or credit at JMV\'s sole discretion, capped '
           + 'at original purchase price, installation and labour excluded. '
           + 'The wording strategy is docs/reference/POLICY_ANSWERS.md R7 — '
           + 'mirror their discretion rather than promise an outcome. The '
           + 'paste-ready text is docs/policy/DAMAGE_RESOLUTION_SECTION_DRAFT.md.',
    note: '⚠️ "professional in-home repair" is NOT a BVO over-promise, and a '
        + 'future session should not re-flag it as one. JMV offer Furniture '
        + 'Medics in-home repair themselves (POLICY_ANSWERS R7), so listing it '
        + 'parrots their terms. It was wrongly flagged as a BVO-funded remedy '
        + 'on 2026-12-18; what was genuinely missing was whose choice the '
        + 'remedy is, and the labour exclusion. Both are in the draft above.',
  },
  {
    id: 'warranty.hb_authorized_dealer',
    text: 'Huntington Brass warranty terms apply; BVO is an authorized dealer.',
    surfaces: ['pages:returns-policy', 'pages:terms-and-conditions'],
    status: 'substantiated',
    receipt: 'huntingtonbrass.com published warranty terms; authorized-dealer '
           + 'status confirmed by the owner, product drop-ships direct from HB.',
  },

  // ── Shipping price ────────────────────────────────────────────────────────
  {
    id: 'shipping.free_most_orders',
    text: 'Free shipping on most orders.',
    surfaces: [
      'themeSettings:home_description',
      'themeSettings:free_shipping_label',
      'themeSettings:brand_desc',
      'pages:about-us',
    ],
    status: 'owner_stated',
    receipt: null,
    note: 'Hedged with "most", which is what keeps it defensible. There is no '
        + 'published threshold and no rule in code that decides which orders '
        + 'qualify. If a threshold is ever stated as a number, it needs a '
        + 'receipt in cartPricing and this entry must be re-derived.',
  },

  // ── Returns ───────────────────────────────────────────────────────────────
  {
    id: 'returns.30_day_hassle_free',
    text: '30-day hassle-free returns on all items.',
    surfaces: ['themeSettings:trust_band.item3_text', 'pages:returns-policy'],
    status: 'owner_stated',
    receipt: null,
    note: 'Owner reviewed 2026-12-07 and accepts the wording as published. '
        + 'The returns policy (effective 2026-09-08) runs the 30 days from the '
        + 'ORDER DATE, not from delivery, and requires an RA before any return. '
        + 'On freight furniture with multi-week lead times a customer can lose '
        + 'most of the window before the vanity arrives, so "30-day returns" '
        + 'shown without that qualifier reads as longer than it is. The policy '
        + 'does grant at least 10 days from receipt when delivery runs past the '
        + 'published timeframe. Fix is wording, not policy: say "30 days from '
        + 'order date" on the trust band, or move the window to delivery date.',
  },
  // ── Order acceptance ──────────────────────────────────────────────────────
  {
    id: 'acceptance.resale_refusal_is_retail_channel_only',
    text: 'We may decline an order placed for resale through another retail '
        + 'channel. Designers, builders and contractors buying for their own '
        + 'residential projects or clients are welcome, and Trade Program '
        + 'accounts are expected to order in project quantities.',
    surfaces: ['pages:shipping-policy'],
    status: 'substantiated',
    receipt: 'Owner decision 2026-12-14 (OPEN_ITEMS #372): the refusal right '
           + 'targets retailers reselling our SKUs, not trade buyers. Published '
           + 'by migrations/2026-12-14_shipping_policy_resale_clause_RUNME.sql, '
           + 'run against the live `pages` row the same day; backup table '
           + 'pages_backup_20261214 holds the prior text and the migration file '
           + 'carries the rollback. Verified on the rendered page, not the DB '
           + 'echo. The second sentence is what keeps it consistent with the '
           + 'Trade Program, which invites exactly the buyers the old wording '
           + 'caught.',
    note: 'The same edit retired "unusual quantities" from this sentence. That '
        + 'phrase was not scoped to resale and would have caught a contractor '
        + 'ordering eight vanities — the customer the Trade Program recruits. '
        + 'Retiring it was not requested; it was flagged to the owner and '
        + 'approved before the migration ran.',
  },

  {
    id: 'returns.satisfaction_guaranteed',
    text: 'Satisfaction Guaranteed.',
    surfaces: ['product:trust-bar (views/pages/product.ejs:1246)'],
    status: 'owner_stated',
    receipt: null,
    note: 'Owner reviewed 2026-12-07 and accepts the wording as published. '
        + 'Live on every product page. Nothing defines what the guarantee is, '
        + 'what it entitles a customer to, or how to invoke it. An unqualified '
        + 'guarantee is the broadest promise on the site and the only one with '
        + 'no terms at all. Either define it in the returns policy and link it, '
        + 'or remove the badge.',
  },
];

/* ── Claims that may NEVER be published without an entry above ──────────────
 * Phrases the gate hunts for across templates and settings defaults. Finding
 * one is not automatically a failure — it is a failure when no CLAIMS entry
 * covers it.
 *
 * ⚠️ NOT THE `pages` TABLE, THOUGH THIS COMMENT USED TO SAY SO. The policy
 * copy that carries the most legal weight — shipping-policy, returns-policy —
 * lives in the database, and the gate reads files. It cannot see those rows
 * without DB_PASS, so a phrase pasted straight into a policy page through the
 * admin editor is NOT caught here. Corrected 2026-12-13; the claim was
 * untrue when written. Until a DB-aware check exists, the `surfaces` field on
 * each claim is the only record of what is published where, and it is
 * maintained by hand. */
/* ── Phrases that are FALSE, not merely unreceipted ────────────────────────
 * ⚠️ A DIFFERENT RULE FROM GUARDED_PHRASES, AND THE DIFFERENCE IS THE POINT.
 * A guarded phrase is allowed once a substantiated claim covers it — the
 * register is how you earn the right to say it. These cannot be earned,
 * because the sourced data says they are untrue: Signature Hardware matches
 * JMV's 25 years and CNC Cabinetry beats it with a limited lifetime term.
 * No receipt can make "longest in the industry" accurate.
 *
 * ⚠️ IMPORTED, NOT RETYPED. The list lives next to the evidence in
 * warrantyComparison.js, where each competitor row carries the URL it was
 * read from. Copying the phrases here would be a second definition that
 * drifts the first time a term is re-checked — the saleRule.js problem in a
 * new place. The ban follows from the data, so it is sourced from the data.
 *
 * Added 2026-12-13 after finding that FORBIDDEN_SUPERLATIVES had no consumer
 * at all: the research named the dangerous phrases and nothing enforced them. */
const NEVER_PUBLISHABLE = require('./warrantyComparison').FORBIDDEN_SUPERLATIVES;

const GUARDED_PHRASES = [
  'white glove',
  'white-glove',
  'lowest price',
  'best price',
  'price match',
  'lifetime warranty',
  'satisfaction guaranteed',
  'risk-free',
  'no questions asked',
  'inside delivery',
  'free installation',
];

function byId(id) {
  return CLAIMS.find(c => c.id === id) || null;
}

/** Claims that must block a release. */
function blocking() {
  return CLAIMS.filter(c => c.status === 'unsubstantiated' || c.status === 'contradicted');
}

/** Claims carried on the owner's word alone — allowed, but tracked. */
function unreceipted() {
  return CLAIMS.filter(c => c.status === 'owner_stated');
}

module.exports = {
  CLAIMS, GUARDED_PHRASES, NEVER_PUBLISHABLE, byId, blocking, unreceipted,
};
