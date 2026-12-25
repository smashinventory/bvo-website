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
 *   'puffery'       — subjective praise, not a factual claim. Needs no receipt,
 *                     and the gate does not count it as unreceipted. See below.
 *
 * ⚠️ PUFFERY IS NOT A CLAIM, AND THIS REGISTER TREATED IT AS ONE.
 * Added 2026-12-25 after the owner pointed out, correctly, that "marketing is
 * often a creative positioning of exaggerated claims." The register had no
 * concept of puffery at all, so every strong sentence arrived here as a thing
 * needing evidence. That is a category error, and it cost real copy: see
 * returns.satisfaction_guaranteed below, which was flagged as "the broadest
 * promise on the site" when it is a trust-bar badge every retailer carries.
 *
 * THE LINE IS MEASURABLE vs SUBJECTIVE — not bold vs cautious:
 *
 *   PUFFERY — no receipt, write it freely. Vague, subjective, not checkable
 *   against a benchmark. "Satisfaction guaranteed." "The finest vanities
 *   anywhere." "Nobody cares more about how your bathroom turns out."
 *   "Service you will talk about." Courts treat this as non-actionable
 *   because no reasonable buyer reads it as a measurable undertaking.
 *
 *   FACTUAL — needs a receipt. Measurable against a finite, checkable set, or
 *   naming a specific term, number, or operational undertaking. "The longest
 *   warranty in the industry" (warranty length is a number and the field is
 *   checkable). "Lowest price" (a number). "Free installation" (something we
 *   either do or don't). "Lifetime warranty" (a defined term).
 *
 * So "the finest bathroom vanities you can buy" is fine and needs nothing.
 * "The longest warranty in the industry" is not, because it is arithmetic.
 * Strength is not the problem; falsifiability is. When a superlative is
 * wanted and the factual version fails, reach for the subjective register —
 * warrantyComparison.APPROVED_CLAIMS does this for the warranty line.
 *
 * DO NOT add a phrase to GUARDED_PHRASES because it sounds boastful. Add it
 * only if a customer could hold us to a number, a date, or a service.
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
    status: 'puffery',
    receipt: null,
    note: '⚠️ RECLASSIFIED 2026-12-25. This was logged as owner_stated with the '
        + 'note "an unqualified guarantee is the broadest promise on the site '
        + 'and the only one with no terms at all — either define it in the '
        + 'returns policy and link it, or remove the badge." That was wrong. '
        + 'It is a three-word trust-bar badge sitting beside "Free Shipping" '
        + 'and "Secure Checkout", not a term of sale, and no reasonable buyer '
        + 'reads it as one. Treating it as an undefined contractual guarantee '
        + 'was the category error described in the header. Keep it, write more '
        + 'like it, and do not ask it for a receipt.',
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

/* ⚠️ EVERY PHRASE HERE IS GUARDED BECAUSE IT IS MEASURABLE, NOT BECAUSE IT IS
 * BOLD. Re-audited 2026-12-25 against the puffery test in the header. If you
 * cannot name the number, date, or service a customer could hold us to, the
 * phrase does not belong in this list.
 *
 * RELEASED on that audit: 'satisfaction guaranteed' — subjective praise, now
 * status 'puffery'. It was guarded for sounding sweeping, which is exactly the
 * reasoning the header now forbids. */
const GUARDED_PHRASES = [
  // operational undertakings — we either perform these or we do not
  'white glove',        // blocked on 0.6: what the carrier actually supports
  'white-glove',
  'inside delivery',
  'free installation',
  // arithmetic — a customer can check these against other sellers
  'lowest price',
  'best price',
  'price match',
  'lifetime warranty',  // a defined term, and false for JMV cabinetry
  // procedural promises contradicted by our own published terms
  'no questions asked', // the returns policy charges 25% restocking
  'risk-free',          // same reason. Kept deliberately: this one is NOT
                        // puffery, because "risk" has a specific referent a
                        // customer will point at — the 25% fee, the return
                        // freight, and the non-returnable categories. Want the
                        // feeling without the exposure? "Buy with confidence"
                        // is subjective and carries no term. Use that.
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
