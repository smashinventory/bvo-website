#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   buildKwCampaignsCsv.js

   Emits a Google Ads Editor import CSV for the keyword campaigns in
   BVO_GOOGLE_ADS_KEYWORD_PLAN.md §5. Account 463-040-4539 (BVO).

   ── WHY A SCRIPT AND NOT CLICKING ──
   Seven campaigns, eight ad groups, ~45 exact keywords, eight RSAs at 15
   headlines each. Typed by hand that is ~200 fields, each a chance to put
   a 31-character headline in or mis-pin a position, and none of it
   reviewable afterwards except by reading it back off the screen. As a
   file it is diffable, regenerable, and the character limits are asserted
   rather than eyeballed.

   ── WHAT IS DELIBERATELY NOT IN THE CSV ──
   Location targeting and the ad schedule. Ads Editor's import format for
   both is ambiguous enough that a wrong guess creates a campaign
   targeting the wrong places, which is worse than a step done by hand.
   Both are multi-select dialogs in the UI and take one pass across all
   seven campaigns. They are listed in the checklist this script prints.

   ── EVERYTHING IS PAUSED ──
   Campaign Status = Paused on every row. Owner reviews before anything
   spends. Ad groups and keywords are Enabled so that flipping the
   campaign on is the only action needed.

   ── THE COPY ──
   BVO_AD_COPY_PSYCHOLOGY.md §6 pin architecture:
     pos 1  the keyword in the searcher's own words  (H1 literal, H2 token)
     pos 2  the emotional answer — affirmation of the decision they made
     rest   earned credentials and operational specifics, unpinned
   The affirmation trio is written fresh per ad group because a
   "60 inch double sink" buyer and a "best places to buy" buyer are
   affirming different decisions. Everything below pos 2 is the shared
   body already running on the 18 JMV model ads.

   Every line is taken from something registered in src/config/claims.js
   or already published in src/config/objectionBlock.js. Nothing new is
   claimed here. In particular "We File The Claim, Not You" is the
   objection module's own wording, not a stronger paraphrase of it.

   Run:  node scripts/buildKwCampaignsCsv.js
   ═══════════════════════════════════════════════════════════════════════ */

const fs   = require('fs');
const path = require('path');

const OUT = process.argv[2]
  || path.join(__dirname, '..', '..', 'BVO_KW_CAMPAIGNS_IMPORT.csv');

/* ── shared body headlines ───────────────────────────────────────────
   Unpinned. Identical to what is live on the 18 JMV model ads, so the
   account reads as one voice rather than eight. */
/* ⚠️ ORDER IS LOAD-BEARING. Only the first ten survive: two pinned
   position-1 slots and three position-2 leave ten of the fifteen, and
   the slice below takes them from the top. The first draft of this list
   was in no particular order and dropped "12,000+ Bathrooms Served" and
   "Solid Wood, Not Particleboard" off the end — the two strongest proof
   lines in the set, lost to an array index. Strongest proof first,
   logistics last, which is also the §5 ladder. */
const BODY = [
  'Former Builders On Our Team',
  '12,000+ Bathrooms Served',
  'Solid Wood, Not Particleboard',
  'Authorized James Martin Dealer',
  'We Check Your Fit First',
  'Top & Sink One Price',
  'We File The Claim, Not You',
  'Free Samples Before You Buy',
  'Free Shipping Most Orders',
  'Ask Us Before You Order',
  /* the tail — only reached if a future ad group pins fewer slots */
  'Same Team After The Sale',
  'Free Design Session',
  'Inspected Before Dispatch',
  'Delivery By Appointment',
];

/* ── shared descriptions ─────────────────────────────────────────────
   D1 is per-campaign and pinned to position 1; these three rotate. */
const DESC_SHARED = [
  'Cabinet, top and sink at one price. Inspected before dispatch, delivered by appointment.',
  'Damaged on arrival? You send photos and we file the carrier claim. Not you.',
  'Solid wood frames and dovetail drawers. Free samples before you buy.',
];

/* ── the campaigns ───────────────────────────────────────────────────
   budget      daily, USD. Sized to the cluster's available clicks at the
               bid cap, not pulled from the air — see the note per row.
   cap         the plan's §5 cap, set at the Planner LOW end.
   affirm      three pos-2 headlines: what this searcher needs to hear.
   d1          the pinned description, answering this keyword's doubt. */
const CAMPAIGNS = [
  {
    name: 'BVO | Vendor Choice',
    budget: 10,
    group: 'Vendor Choice',
    cap: 1.60,
    url: 'https://bathroomvanitiesoutlet.com/pages/why-buy-from-bvo',
    path1: 'Why-Us', path2: '',
    h1: 'Best Places To Buy Vanities',
    /* 5,540/mo across ten terms, and the organic SERP is magazine
       round-ups — the only seller on a page of articles. Plan §5.0
       ranks this above everything else. */
    keywords: [
      'best bathroom vanities',
      'best places to buy bathroom vanities',
      'high quality bathroom vanities',
      'quality bathroom vanities',
      'best quality bathroom vanities',
      'good quality bathroom vanities',
      'best quality vanities',
      'quality vanity',
      'best places to buy vanities',
      'best places for bathroom vanities',
    ],
    /* They are choosing a SELLER, not a cabinet. The affirmation is
       "you are right to vet who you buy this from". */
    affirm: ['Right To Be Careful Here', 'We Answer The Phone', 'Ask A Former Builder'],
    d1: 'Talk to someone who has built bathrooms before you spend thousands on one.',
  },
  {
    name: 'BVO | Solid Wood',
    budget: 10,
    group: 'Solid Wood',
    cap: 1.20,
    url: 'https://bathroomvanitiesoutlet.com/inspiration/solid-wood-bathroom-vanity',
    path1: 'Solid-Wood', path2: 'Vanities',
    h1: 'Solid Wood Bathroom Vanity',
    /* 13,500/mo across the two head terms. "all wood" and "real wood"
       are NOT here: plan §8.1, nothing is bought twice, and those are
       the organic real-wood guide's terms. */
    keywords: [
      'solid wood bathroom vanity',
      'solid wood bathroom vanities',
      'hardwood bathroom vanity',
      'hardwood bathroom vanities',
      'solid wood vanity',
      'hardwood vanity',
    ],
    affirm: ['Good Call On Solid Wood', 'We Know Cabinet Joinery', 'You Picked A Good One'],
    d1: 'Solid wood frames and dovetail drawers on every model, in every finish.',
  },
  {
    name: 'BVO | Luxury',
    budget: 8,
    group: 'Luxury',
    cap: 1.30,
    url: 'https://bathroomvanitiesoutlet.com/inspiration/luxury-bathroom-vanity',
    path1: 'Luxury', path2: 'Vanities',
    h1: 'Luxury Bathroom Vanities',
    keywords: [
      'luxury bathroom vanities',
      'luxury bathroom vanity',
      'high end bathroom vanities',
      'high end bathroom vanity',
      'luxury vanity',
      'high end vanity',
    ],
    affirm: ['Built As Furniture', 'You Have A Good Eye', 'We Know This End Of Market'],
    d1: 'Built as furniture, not cabinetry. Natural stone and premium quartz tops.',
  },
  {
    name: 'BVO | Double Sink',
    budget: 12,
    group: 'Double Sink',
    cap: 1.10,
    url: 'https://bathroomvanitiesoutlet.com/collections/bathroom-vanities-with-tops/sink/double',
    path1: 'Double-Sink', path2: 'Vanities',
    h1: 'Double Sink Bathroom Vanity',
    /* Best economics in the plan: $5,026 AOV, 0.09% break-even.
       #15 "double vanity bathroom" folded in here per §5 #7. */
    keywords: [
      'double sink bathroom vanity',
      'double sink bathroom vanities',
      'double vanity bathroom',
      'double bathroom vanity',
      'double sink vanity',
      'bathroom vanity double sink',
    ],
    affirm: ['Good Call On The Double', 'We Know This Layout Well', 'You Picked A Good One'],
    d1: 'Every double comes with the top and both sinks at one price. Send us your sizes.',
  },
  {
    name: 'BVO | Vanity With Sink',
    budget: 10,
    group: 'With Sink',
    cap: 0.80,
    url: 'https://bathroomvanitiesoutlet.com/collections/bathroom-vanities-with-tops/sink/single',
    path1: 'Vanity', path2: 'With-Sink',
    h1: 'Bathroom Vanity With Sink',
    /* 90,500/mo and the least qualified term in the set — it is how
       everyone searches, including the $400 shopper. Cap is deliberately
       the lowest here, and the pos-2 slots QUALIFY rather than affirm:
       plan §5 #9, "a low CTR from the wrong person is the goal". */
    keywords: [
      'bathroom vanity with sink',
      'bathroom vanities with sink',
      'vanity with sink',
      'bath vanity with sink',
      'single sink bathroom vanity',
      'single sink vanity',
    ],
    affirm: ['Solid Wood, Not Particleboard', 'One Price: Cabinet, Top, Sink', 'Furniture Grade, Not Flat Pack'],
    d1: 'Vanity, top and sink at one price. Solid wood frames, not particleboard.',
  },
  {
    name: 'BVO | 72 Inch',
    budget: 8,
    group: '72 Inch',
    cap: 1.30,
    url: 'https://bathroomvanitiesoutlet.com/collections/bathroom-vanities/size/72-inch',
    path1: '72-Inch', path2: 'Vanities',
    h1: '72 Inch Bathroom Vanities',
    keywords: [
      '72 inch bathroom vanity',
      '72 inch bathroom vanities',
      '72 bathroom vanity',
      '72 inch vanity',
      '72 vanity',
    ],
    affirm: ['Good Call On The 72', 'Nearly All Are Doubles', 'You Picked A Good One'],
    d1: 'At 72 inches nearly every vanity is a double. Top and sinks included.',
  },
  {
    name: 'BVO | Size + Config',
    budget: 12,
    /* Two ad groups, because a 60 and a 72 buyer have opposite doubts
       and the pages answer them differently. */
    groups: [
      {
        group: '60 Double',
        cap: 1.40,
        url: 'https://bathroomvanitiesoutlet.com/inspiration/60-inch-double-sink-vanity',
        path1: '60-Inch', path2: 'Double-Sink',
        h1: '60 Inch Double Sink Vanity',
        keywords: [
          '60 inch double sink vanity',
          '60 inch double vanity',
          '60 double sink vanity',
          '60 inch double sink bathroom vanity',
          '60 double vanity',
        ],
        /* The honest number is the hook, and it is the same sentence the
           landing page and the objection module already carry. */
        affirm: ['Good Call On The Double', '8 In Of Counter Each Side', 'We Know This Size Well'],
        d1: 'At 60 inches a double leaves about eight inches of counter each side.',
      },
      {
        group: '72 Double',
        cap: 1.40,
        url: 'https://bathroomvanitiesoutlet.com/inspiration/72-inch-double-sink-vanity',
        path1: '72-Inch', path2: 'Double-Sink',
        h1: '72 Inch Double Sink Vanity',
        keywords: [
          '72 inch double sink vanity',
          '72 inch double vanity',
          '72 double sink vanity',
          '72 inch double sink bathroom vanity',
          '72 double vanity',
        ],
        affirm: ['Good Call On The 72', 'Room Between The Bowls', 'You Picked A Good One'],
        d1: 'At 72 inches two sinks work properly, with counter between them.',
      },
    ],
  },
];

/* ── campaign-level negatives ────────────────────────────────────────
   Plan §3 and §6. 24-inch is the big one: 22,200/mo against zero
   inventory, so every click is a bounce bought at full price. */
const NEGATIVES = {
  phrase: [
    '24 inch', '24 in', 'custom', 'used', 'makeup', 'vanity table',
    'cabinet only', 'near me', 'cheap', 'clearance', 'discount',
    'how to build', 'plans', 'diy', 'repair', 'paint',
    'lowes', 'home depot', 'wayfair', 'ikea', 'amazon', 'costco',
    'menards', 'overstock', 'craigslist', 'facebook marketplace',
    'rental', 'mobile home', 'rv ', 'commercial', 'ada',
  ],
  exact: [
    'vanity', 'vanities', 'bathroom vanity', 'bathroom vanities',
  ],
};

/* ═══════════════════════════════════════════════════════════════════ */

const HEADLINE_MAX    = 30;
const DESCRIPTION_MAX = 90;
const PATH_MAX        = 15;

const problems = [];

/* {KeyWord:...} is measured on the FALLBACK only — Google counts what it
   would actually print. The raw token is longer than 30 and that is
   correct, which is exactly the thing that looks like a bug to anyone
   reviewing this file without the context. */
function visibleLength(s) {
  const m = /^\{KeyWord:(.*)\}$/.exec(s);
  return (m ? m[1] : s).length;
}

function checkHeadline(where, s) {
  if (visibleLength(s) > HEADLINE_MAX) {
    problems.push(`${where}: headline ${visibleLength(s)} chars > ${HEADLINE_MAX} — "${s}"`);
  }
}
function checkDescription(where, s) {
  if (s.length > DESCRIPTION_MAX) {
    problems.push(`${where}: description ${s.length} chars > ${DESCRIPTION_MAX} — "${s}"`);
  }
}

/* The superlative ban list, applied to ad copy as well as page copy. An
   ad headline is a published claim like any other. */
const BANNED = ['the best', 'best price', 'lowest price', 'the only',
                'unmatched', 'industry-leading', 'best-in-class', '#1',
                'no other', 'guaranteed lowest'];
function checkBanned(where, s) {
  const low = s.toLowerCase();
  for (const b of BANNED) {
    if (low.includes(b)) problems.push(`${where}: banned phrase "${b}" — "${s}"`);
  }
}

/* ── build the rows ──────────────────────────────────────────────── */

const COLUMNS = [
  'Campaign', 'Campaign Type', 'Campaign Daily Budget', 'Bid Strategy Type',
  'Networks', 'Campaign Status',
  'Ad Group', 'Max CPC', 'Ad Group Status',
  'Keyword', 'Criterion Type', 'Status',
  'Ad type', 'Final URL', 'Path 1', 'Path 2',
  ...Array.from({ length: 15 }, (_, i) => [`Headline ${i + 1}`, `Headline ${i + 1} position`]).flat(),
  ...Array.from({ length: 4 }, (_, i) => [`Description ${i + 1}`, `Description ${i + 1} position`]).flat(),
];

const rows = [];
const blank = () => Object.fromEntries(COLUMNS.map(c => [c, '']));

function addGroup(campaignName, g) {
  const where = `${campaignName} / ${g.group}`;

  /* ad group */
  const ag = blank();
  ag['Campaign']        = campaignName;
  ag['Ad Group']        = g.group;
  ag['Max CPC']         = g.cap.toFixed(2);
  ag['Ad Group Status'] = 'Enabled';
  rows.push(ag);

  /* keywords — exact match, one promise one page, per the plan */
  for (const kw of g.keywords) {
    const r = blank();
    r['Campaign']       = campaignName;
    r['Ad Group']       = g.group;
    r['Keyword']        = kw;
    r['Criterion Type'] = 'Exact';
    r['Max CPC']        = g.cap.toFixed(2);
    r['Status']         = 'Enabled';
    rows.push(r);
  }

  /* the responsive search ad */
  const headlines = [
    { text: g.h1,                   pos: '1' },
    { text: `{KeyWord:${g.h1}}`,    pos: '1' },
    ...g.affirm.map(t => ({ text: t, pos: '2' })),
    ...BODY.slice(0, 15 - 2 - g.affirm.length).map(t => ({ text: t, pos: '' })),
  ];
  if (headlines.length !== 15) {
    problems.push(`${where}: ${headlines.length} headlines, expected 15`);
  }
  headlines.forEach((h, i) => {
    checkHeadline(`${where} H${i + 1}`, h.text);
    checkBanned(`${where} H${i + 1}`, h.text);
  });

  const descriptions = [
    { text: g.d1, pos: '1' },
    ...DESC_SHARED.map(t => ({ text: t, pos: '' })),
  ];
  descriptions.forEach((d, i) => {
    checkDescription(`${where} D${i + 1}`, d.text);
    checkBanned(`${where} D${i + 1}`, d.text);
  });

  if (g.path1.length > PATH_MAX) problems.push(`${where}: Path 1 too long`);
  if (g.path2.length > PATH_MAX) problems.push(`${where}: Path 2 too long`);

  const ad = blank();
  ad['Campaign']  = campaignName;
  ad['Ad Group']  = g.group;
  ad['Ad type']   = 'Responsive search ad';
  ad['Final URL'] = g.url;
  ad['Path 1']    = g.path1;
  ad['Path 2']    = g.path2;
  ad['Status']    = 'Enabled';
  headlines.forEach((h, i) => {
    ad[`Headline ${i + 1}`] = h.text;
    ad[`Headline ${i + 1} position`] = h.pos;
  });
  descriptions.forEach((d, i) => {
    ad[`Description ${i + 1}`] = d.text;
    ad[`Description ${i + 1} position`] = d.pos;
  });
  rows.push(ad);
}

for (const c of CAMPAIGNS) {
  const cr = blank();
  cr['Campaign']              = c.name;
  cr['Campaign Type']         = 'Search';
  cr['Campaign Daily Budget'] = c.budget.toFixed(2);
  /* Owner's permanent preference, recorded: manual CPC with hard
     per-keyword caps. Never uncapped automated bidding. */
  cr['Bid Strategy Type']     = 'Manual CPC';
  /* Search only. The showroom account's experience with the Display
     Network on vanity terms is in the plan; it is not repeated here. */
  cr['Networks']              = 'Google search';
  cr['Campaign Status']       = 'Paused';
  rows.push(cr);

  for (const [type, list] of Object.entries(NEGATIVES)) {
    for (const kw of list) {
      const r = blank();
      r['Campaign']       = c.name;
      r['Keyword']        = kw;
      r['Criterion Type'] = type === 'phrase' ? 'Campaign Negative Phrase'
                                              : 'Campaign Negative Exact';
      rows.push(r);
    }
  }

  if (c.groups) { for (const g of c.groups) addGroup(c.name, g); }
  else          { addGroup(c.name, c); }
}

/* ── refuse to write a file with a known-bad field ───────────────── */
if (problems.length) {
  console.error('\nREFUSING TO WRITE — fix these first:\n');
  for (const p of problems) console.error('  ' + p);
  console.error('');
  process.exit(1);
}

/* ── emit ────────────────────────────────────────────────────────── */
const esc = v => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v;
const csv = [COLUMNS.join(','), ...rows.map(r => COLUMNS.map(c => esc(r[c])).join(','))].join('\n');
fs.writeFileSync(OUT, csv + '\n', 'utf8');

const groups = CAMPAIGNS.reduce((n, c) => n + (c.groups ? c.groups.length : 1), 0);
const kwCount = CAMPAIGNS.reduce((n, c) =>
  n + (c.groups ? c.groups.reduce((m, g) => m + g.keywords.length, 0) : c.keywords.length), 0);

console.log(`\nWrote ${OUT}`);
console.log(`  ${CAMPAIGNS.length} campaigns, ${groups} ad groups, ${kwCount} exact keywords, ${groups} RSAs`);
console.log(`  ${(NEGATIVES.phrase.length + NEGATIVES.exact.length) * CAMPAIGNS.length} campaign negatives`);
console.log(`  ${rows.length} rows total. Every campaign Paused.\n`);
console.log('STILL TO DO BY HAND IN ADS EDITOR, because the import format for');
console.log('both is ambiguous and a wrong guess is worse than a manual step:');
console.log('  1. Location targeting: United States, excluding Alaska, Hawaii,');
console.log('     Puerto Rico, Guam, US Virgin Islands, American Samoa and the');
console.log('     Northern Mariana Islands.');
console.log('  2. Ad schedule: 6:00 AM - 10:00 PM, all seven days, matching');
console.log('     BVO | JMV Models.\n');
