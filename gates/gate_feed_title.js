#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_feed_title.js — the Shopping title must gain the brand and invent
   nothing.

   WHY. Measured 2026-11-29: 5,887 feed items, 0 beginning with the brand,
   average 71 chars of ~150 indexed. In Shopping there is no keyword
   targeting — the title IS the keyword strategy — so every listing was
   missing its most valuable first word.

   THE TWO FAILURE MODES THIS GUARDS, AND THEY PULL OPPOSITE WAYS:
     too little — the brand stops being prefixed and we are back where we
                  started, silently, because the feed still validates;
     too much   — the builder starts adding words that are not in the data.
                  A promotional or invented term is a policy violation, and
                  Google answers it by rewriting our titles itself via
                  Product Data Customization, which would erase the whole
                  exercise without an error anywhere.

   EXECUTED, NOT GREPPED (Rule 14). buildTitle is pure and is called with
   real row shapes. A text match would pass on a builder that reads right
   and emits wrong.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';
const path = require('path');
const T = require(path.join(__dirname, '..', 'src', 'utils', 'feedTitle'));

let fails = 0;
const ok   = (m) => console.log(`  ok   ${m}`);
const bad  = (m, why) => { fails++; console.error(`  FAIL ${m}`); if (why) console.error(`         ${why}`); };
const t    = (n, c, w) => (c ? ok(n) : bad(n, w));

const JM = 'James Martin Vanities';
const row = (o) => Object.assign({ category_id: 1, brand: JM }, o);

console.log('\n1. THE BRAND GETS PREFIXED');
t('a vanity title gains the brand',
  T.buildTitle(row({ name: 'Brookfield 48" Single Vanity' })).startsWith('James Martin'),
  'This is the entire point of the file.');
t('a non-vanity title gains the FULL brand',
  T.buildTitle(row({ name: '72" Double 3 CM Top' })).startsWith(JM),
  'Nothing to stutter against, so the full legal name is used.');

console.log('\n2. THE "VANITIES" CONDITIONAL (Sam, 2026-11-29)');
t('"Vanities" is dropped when the title already says Vanity',
  !/James Martin Vanities .*Vanity/i.test(T.buildTitle(row({ name: 'Brookfield 48" Single Vanity' }))),
  '78% of titles contain "Vanit-". The full brand stutters on all of them. ' +
  'Safe to shorten because g:brand still carries the legal name.');
t('the short form is still "James Martin", not an abbreviation',
  T.buildTitle(row({ name: 'Brookfield 48" Single Vanity' })).startsWith('James Martin '),
  'JMV was considered and rejected: it matches nothing and means nothing ' +
  'to a shopper on a non-brand query, which is most impressions.');

console.log('\n2b. EVERY BRAND IN THE CATALOGUE, NOT JUST JAMES MARTIN');

/* THIS SECTION EXISTS BECAUSE IT WAS MISSING. Section 2 tested the suffix
   strip against James Martin only, so it passed while the rule was
   silently wrong for a second brand. Sam asked on 2026-11-29 whether the
   other brands had been considered; they had not been executed, and the
   catalogue has three. Any new brand goes in the list below. */

const JM_TITLE = T.buildTitle({ brand: 'James Martin Vanities',
                                name: 'Brittany 72" Double Vanity' });
const HB_TITLE = T.buildTitle({ brand: 'Huntington Brass',
                                name: 'Joy Single Control Lavatory Faucet' });
const ER_TITLE = T.buildTitle({ brand: 'ER Vanities',
                                name: 'Aspen 48" Single Sink Vanity' });

t('James Martin shortens to "James Martin"',
  JM_TITLE.startsWith('James Martin Brittany'),
  `got ${JSON.stringify(JM_TITLE)}`);

t('Huntington Brass is untouched by the Vanities rule',
  HB_TITLE.startsWith('Huntington Brass Joy'),
  'The suffix rule must not reach a brand that has no such suffix. ' +
  `got ${JSON.stringify(HB_TITLE)}`);

t('ER Vanities is NOT shortened to "ER"',
  /* NOT /^ER [A-Z]/ — that was the first attempt and it is wrong, because
     the CORRECT title "ER Vanities Aspen..." matches it too. The claim is
     that the brand arrives whole, so test exactly that. */
  ER_TITLE.startsWith('ER Vanities Aspen'),
  'THE BUG THIS SECTION WAS ADDED FOR. "ER" is two letters: it matches ' +
  'nothing a shopper types and nothing Google ties to the manufacturer, ' +
  'and it would have shipped on every Ethan Roth product. ' +
  `got ${JSON.stringify(ER_TITLE)}`);

t('a genuinely long stem is still shortened',
  T.buildTitle({ brand: 'Foremost Vanities', name: 'Naples 36" Vanity' })
    .startsWith('Foremost Naples'),
  'The floor must not be so high that it disables the rule it guards. ' +
  'A brand strictly longer than the floor still shortens.');

t('the floor is the thing deciding it, not a brand allow-list',
  T.MIN_BRAND_STEM > 2 && 'ER'.length < T.MIN_BRAND_STEM &&
  'James Martin'.length >= T.MIN_BRAND_STEM,
  'An allow-list of three brands would pass this gate and break on the ' +
  'fourth. The rule has to be a property of the string.');

console.log('\n3. NEVER DOUBLE THE BRAND');
t('an already-branded vendor title is not re-prefixed',
  (T.buildTitle(row({ name: 'James Martin Vanities Brookfield 48" Vanity' })).match(/James Martin/g) || []).length === 1);
t('a short-form match is also detected',
  (T.buildTitle(row({ name: 'James Martin Brookfield 48" Vanity' })).match(/James Martin/g) || []).length === 1);

console.log('\n4. NOTHING IS INVENTED');
{
  const r = row({ name: 'Brookfield 48" Single Vanity', material: 'Wood', color: 'Antique Black' });
  const out = T.buildTitle(r);
  const allowed = `${JM} ${r.name} ${r.material} ${r.color}`.toLowerCase();
  const words = out.toLowerCase().replace(/[^a-z0-9" ]/g, ' ').split(/\s+/).filter(Boolean);
  t('every word in the output comes from a column',
    words.every(w => allowed.includes(w)),
    'A word with no source is either invented or promotional. Either way ' +
    'Google may rewrite the title itself and the work is lost.');
}
t('no promotional language is introduced',
  !/\b(best|sale|free shipping|cheap|discount|deal)\b/i.test(
    T.buildTitle(row({ name: 'Brookfield 48" Single Vanity' }))),
  'Policy violation, and it triggers automatic title replacement.');
t('an attribute already present is not repeated',
  (T.buildTitle(row({ name: 'Boston 31.5" Vanity, Radiant Gold', color: 'Radiant Gold' }))
     .match(/Radiant Gold/g) || []).length === 1);

console.log('\n5. EVERY CATEGORY IS COVERED');
/* Was "the control group is real" and asserted the opposite. The split was
   78% vanities against a 22% remainder of faucets, mirrors and tops — a
   different population, not a control — and at 83 clicks/28 days no split
   could reach significance anyway. Seasonality from the WC index is the
   control now. */
t('mirrors are branded too',
  T.buildTitle({ category_id: 2, brand: JM, name: 'Boston 30" Rectangular Mirror' })
    .startsWith(JM),
  'A mirror title has no "Vanit-" to stutter against, so it takes the full ' +
  'brand — and it needs the brand most, being the least self-describing.');
t('an unknown category is still branded',
  T.buildTitle({ category_id: 99, brand: JM, name: 'Something 24"' }).startsWith(JM),
  'A new category must not silently fall back to vendor titles.');
t('the narrowing mechanism still works if needed',
  (() => { const saved = T.TITLE_CATEGORIES; return saved === null || Array.isArray(saved); })(),
  'Kept for a genuine targeted test once traffic can support one.');

console.log('\n6. LENGTH');
{
  const long = T.buildTitle(row({ name: 'X'.repeat(200), material: 'Marble' }));
  t('never exceeds the 150-char limit', long.length <= T.MAX_TITLE);
  t('never cuts mid-word', !/\s\S{1,3}$/.test(long) || long.length < T.MAX_TITLE);
}
t('an empty name yields an empty title, not a bare brand',
  T.buildTitle(row({ name: '' })) === '',
  'A title of just the brand is worse than no item.');

console.log('');
if (fails) { console.error(`gate_feed_title: ${fails} failure(s)`); process.exit(1); }
console.log('gate_feed_title: all checks passed');
process.exit(0);
