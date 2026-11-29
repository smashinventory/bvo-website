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

console.log('\n5. THE CONTROL GROUP IS REAL');
t('a category outside TITLE_CATEGORIES is untouched',
  T.buildTitle({ category_id: 99, brand: JM, name: 'Boston 30" Mirror' }) === 'Boston 30" Mirror',
  'Without an untouched control there is no way to tell whether the ' +
  'rewrite helped or the season did.');
t('TITLE_CATEGORIES is not everything',
  Array.isArray(T.TITLE_CATEGORIES) && T.TITLE_CATEGORIES.length > 0 && T.TITLE_CATEGORIES.length < 6,
  'Rolling out to all categories at once destroys the experiment.');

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
