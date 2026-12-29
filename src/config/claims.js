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
 *   'drafted'       — written, NOT live, and waiting on someone to verify it.
 *                     Reported loudly every run; does not fail the gate.
 *
 * ⚠️ WHY 'drafted' EXISTS. Added 2026-12-28. The owner's workflow for the
 * guide batch was "build out all the guides and lps… I will read through and
 * ask for edits then we will push them all at once." That produces a real state
 * this register could not express: copy written, figures not yet checked,
 * nothing live. The only honest status available was 'unsubstantiated', which
 * blocks — and because blocking() ignores `published`, parking one unconfirmed
 * price range there turned the gate RED for every unrelated push until it was
 * resolved. A gate that is red for a reason nobody can act on today is a gate
 * people start passing with --force.
 *
 * 'drafted' is NOT a parking space for a claim that is live. The rule is
 * mechanical: if the surface is published, the status cannot be 'drafted'.
 * The gate asserts exactly that, so the state cannot be used to smuggle an
 * unverified claim onto a customer-facing page.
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

  // ── Expertise ─────────────────────────────────────────────────────────────
  /* Added 2026-12-28. Both confirmed by the owner that day, and both are
     FACTUAL rather than puffery by this file's own test: one is an
     employment history and the other is a count, so a customer — or a
     contractor on the phone — could hold us to either. They are registered
     before any copy uses them, which is the first time that has happened in
     this file rather than the other way round.

     These two are the substantiation for the whole expertise argument in
     BVO_GOOGLE_ADS_KEYWORD_PLAN.md §2.3 and §9.2a. Everything there —
     "you won't be guessing", "you won't be explaining your job to us",
     "we know what your inspector will look for" — rests on these. If either
     stops being true, that copy has to come down with it. */
  {
    id: 'expertise.staff_includes_ex_trade',
    published: true,    // live 2026-12-28 on the vendor-choice hub
    text: 'Our team includes former builders and contractors who know the '
        + 'building codes.',
    surfaces: ['/pages/why-buy-from-bvo'],
    status: 'owner_stated',
    receipt: null,
    note: 'Confirmed by the owner 2026-12-28. No personnel record is held in '
        + 'the codebase and none is needed for this to be honest, but three '
        + 'things decide whether it STAYS honest and none is recorded yet: '
        + 'which staff, whether they are reachable on the published contact '
        + 'channels, and whether a code question actually gets an answer '
        + 'rather than a transfer. This is the strongest trade-facing '
        + 'sentence available and also the easiest to break — if the people '
        + 'it describes leave, or stop answering the phone, the claim goes '
        + 'with them. Per the §1.4 entity rule this is PEOPLE\'s experience: '
        + 'it must never be restated as a claim about the showroom business. '
        + 'Do NOT extend it into specific code figures — inches, amperages, '
        + 'article numbers vary by edition and local amendment, and one wrong '
        + 'number in front of a permit-holder discredits everything beside it.',
  },
  {
    id: 'pricing.category_ranges_2027',
    published: true,    // live on both pages since migration 020 (2026-12-29)
    text: 'Furniture-grade vanity price ranges by size: 24-30in '
        + '$1,500-$3,000; 36-48in $2,000-$4,000; 60in double '
        + '$3,000-$5,500; 72in double $3,500-$7,000; oversize or '
        + 'specialty finish $6,000-$12,000. Catalogue span $2,000-$10,000.',
    surfaces: ['/inspiration/bathroom-vanity-cost-guide',
               '/inspiration/luxury-bathroom-vanity'],
    status: 'owner_stated',
    receipt: 'Owner confirmed in chat, 2026-12-29: "I am okay with your '
           + 'price ranges." Asked and answered after the ranges had been '
           + 'read in full on both pages.',
    note: 'ORIGIN: I derived these, the owner then accepted them. '
        + 'BVO_GOOGLE_ADS_KEYWORD_PLAN.md §2.1 records a $2,000-$10,000 '
        + 'catalogue span (owner-reviewed) and per-size AOV from $2,302 '
        + 'at 30in to $5,225 at 72in double. The ranges above are MY '
        + 'brackets around those averages — an average is not a range. '
        + 'So this is owner_stated, NOT substantiated: no SKU-level check '
        + 'has confirmed that the bottom or top of each bracket matches a '
        + 'real product at MAP. If someone later wants it substantiated, '
        + 'the receipt is a MAP price list, not this entry. '
        + 'SEQUENCE, recorded honestly: migration 020 ran on 2026-12-29 '
        + 'while this was still drafted and unpublished, so the figures '
        + 'were live for a short window before the owner confirmed them. '
        + 'The confirmation closed the gap; the ordering was still wrong. '
        + 'DELIBERATELY ABSENT from both pages: our AOV and our gross '
        + 'margin. An AOV is our number, a range is the customer\'s, and '
        + 'publishing either hands a competitor our economics — the same '
        + 'reasoning that moved the public demand chart from units to '
        + 'percentages on 2026-12-28. '
        + 'The guide is also dated ("in 2027") and says "prices quoted as '
        + 'of January 2027", which is the difference between a figure '
        + 'that aged and a figure that was wrong. Re-check each January '
        + 'or drop the year.',
  },
  {
    id: 'product.cabinet_construction',
    published: true,    // live 2026-12-28 on the solid-wood priming page
    text: 'Dovetail drawers, solid wood bracing and blocks with pocket screws.',
    surfaces: ['/inspiration/solid-wood-bathroom-vanity'],
    status: 'owner_stated',
    receipt: null,
    note: 'Owner-supplied, 2026-12-28, then confirmed as covering the entire '
        + 'range in the same session: "All of our cabinets have dovetail '
        + 'drawers and solid wood bracing and blocks with pocket screws." '
        + 'SCOPE IS ALL CABINETS — that is the owner\'s own second statement, '
        + 'not an inference from the first. '
        + '⚠️ THE MOST FALSIFIABLE CLAIM ON THE SITE. Every other construction '
        + 'line here is about materials a customer cannot easily audit. This '
        + 'one names three things anyone can check by opening a drawer and '
        + 'looking underneath, and it is now stated of every cabinet we sell. '
        + 'A single model with a stapled butt-joint drawer box makes it false, '
        + 'and provably so by a customer holding the drawer. '
        + 'It is also the claim most likely to go stale silently: a vendor can '
        + 'change a drawer spec between catalogue years without announcing it, '
        + 'and nothing in the feed carries joinery. Re-confirm it whenever '
        + 'either vendor revises a line, and before adding a third brand. '
        + 'No receipt on file — if a spec sheet or vendor statement turns up, '
        + 'attach it here and move status to documented.',
  },
  {
    id: 'product.solid_wood_frames',
    published: true,    // live 2026-12-28 on the real-wood guide
    text: 'Every vanity we carry — James Martin and ER Vanities — is built '
        + 'on a solid wood frame, whatever the species of the particular '
        + 'finish.',
    surfaces: ['/inspiration/solid-wood-bathroom-vanity'],
    status: 'owner_stated',
    receipt: null,
    note: 'Confirmed by the owner 2026-12-28: "All of the ER and James Martin '
        + 'vanities are made with solid wood frames. Regardless of the species '
        + 'of wood." '
        + '⚠️ SCOPED TO THE FRAME, AND THE SCOPE IS THE WHOLE POINT. This is '
        + 'NOT "100% solid wood", NOT "all solid wood", and NOT a claim about '
        + 'drawer boxes, back panels or drawer bottoms, which are normally '
        + 'plywood in furniture-grade bathroom cabinetry and are better for '
        + 'being so. The page this appears on teaches the reader four tests '
        + 'for exactly those parts, so an over-broad version here would be '
        + 'contradicted by the paragraph above it — the fastest way to lose a '
        + 'reader who is actually checking. '
        + 'It holds only while the vanity line-up is those two brands. A third '
        + 'vanity brand makes the word "every" false on the day it is listed, '
        + 'so this claim has to be revisited with any brand addition. '
        + 'No construction specification is held in the codebase; the basis is '
        + 'the owner\'s knowledge of the two product lines.',
  },
  {
    id: 'expertise.buyers_served_12000',
    published: true,    // live 2026-12-28 on the vendor-choice hub
    text: 'Collectively, we have served over 12,000 bathroom remodeling buyers.',
    surfaces: ['/pages/why-buy-from-bvo'],
    status: 'owner_stated',
    receipt: null,
    note: 'Confirmed by the owner 2026-12-28 as "collectively over 12,000". '
        + '⚠️ THE WORD "COLLECTIVELY" IS LOAD-BEARING AND MUST NOT BE DROPPED '
        + 'IN EDITING. It is what makes the number a team total across '
        + 'careers rather than an implied 12,000 orders shipped by '
        + 'bathroomvanitiesoutlet.com, which the orders table would not '
        + 'support. Pros count, so the figure has to survive being asked how '
        + 'it is counted. No basis document exists; it cannot be reconciled '
        + 'against the BVO database because most of it predates the site. '
        + 'Never round it upward in retelling — "over 12,000" is the ceiling '
        + 'of what was stated, not a floor to grow from.',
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

  /* ── EXCLUSIVITY, added 2026-12-28 ──────────────────────────────────────
     These are measurable in the sense this file requires: "the only retailer
     who X" is checkable against a finite set of sellers, so a customer or a
     competitor can hold us to it. That is what separates them from
     "industry-leading" or "best-in-class", which are puffery by the header's
     test and are deliberately NOT listed here — adding those would be the
     exact category error the header forbids, however boastful they sound.

     ⚠️ MUCH NARROWER THAN THE BUILD PLAN ASKED FOR, AND THE NARROWING IS THE
     POINT. BVO_MARKETING_BUILD_PLAN.md item 1.3 called for a nine-phrase ban
     list. Checked against this file's own doctrine, six of those nine were
     puffery and two ('lowest price', 'lifetime warranty') were already
     guarded above, so the list collapses to the three below. The
     superlative-style phrases that ARE dangerous are already handled better
     by NEVER_PUBLISHABLE, which cannot be earned with a receipt at all.

     WHY THESE MATTER COMMERCIALLY, NOT JUST LEGALLY. The positioning method
     is to describe BVO's own standard so specifically that the reader draws
     the comparison themselves. The moment the page says "the only retailer",
     the inference becomes an assertion — the reader stops concluding and
     starts doubting, and a doubting reader checks. Specificity persuades;
     exclusivity invites refutation.

     Bare 'only' is deliberately absent: "cabinet only" is a real product
     type with 333 SKUs behind it, and guarding the bare word would fail on
     the catalogue itself. */
  'the only retailer',
  'the only seller',
  'no other retailer',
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

/** Written but unverified, and not live. Reported, never blocking. */
function drafted() {
  return CLAIMS.filter(c => c.status === 'drafted');
}

module.exports = {
  CLAIMS, GUARDED_PHRASES, NEVER_PUBLISHABLE, byId, blocking, unreceipted, drafted,
};
