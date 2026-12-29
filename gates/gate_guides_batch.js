#!/usr/bin/env node
/* ============================================================
   gate_guides_batch.js — migration 020
   ------------------------------------------------------------
   Six pages: five guides and one paid landing page, from
   BVO_GOOGLE_ADS_KEYWORD_PLAN.md §8.2/§8.3.

   ⚠️ SCANS THE MIGRATION FILE, NOT THE DATABASE. Same limitation
   as every content gate here: once copy is in the `pages` table
   nothing in this repo can read it. This catches a bad commit; it
   does not catch someone editing a page in the admin afterwards.

   ⚠️ IT ALSO CUTS EACH PAGE OUT OF THE FILE INDIVIDUALLY rather
   than scanning the whole thing. The migration's own header and
   verify SELECTs discuss the banned phrases, the overclaims and
   the entity names in order to explain why they are absent. A
   whole-file scan therefore fails on the gate's own paperwork —
   which is exactly how gate_vendor_hub and the first draft of
   gate_solid_wood_guide both broke. Scan the artifact, never the
   commentary about it.
   ============================================================ */

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const ok    = m => console.log(`  ✓ ${m}`);
const bad   = m => { console.log(`  ✗ ${m}`); failed++; };
const check = (c, p, f) => c ? ok(p) : bad(f);

console.log('\ngate_guides_batch');
console.log('─'.repeat(64));

let mig, ctrl, claims;
try {
  mig    = read('database/migrations/020_guides_and_lps.sql');
  ctrl   = read('src/controllers/inspirationController.js');
  claims = read('src/config/claims.js');
} catch (e) {
  console.log(`  ✗ cannot read a required file: ${e.message}`);
  process.exit(1);
}

/* ── The manifest ─────────────────────────────────────────────
   Primary term per page comes from the keyword plan, not from
   taste. `hub: true` means the slug must appear in CATEGORIES;
   `hub: false` means it must NOT — the two LPs are deliberately
   orphaned so they are reachable only by ad or organic. */
const PAGES = [
  { slug: 'narrow-shallow-bathroom-vanity-guide',
    kw: 'narrow bathroom vanity',  kw2: 'shallow',          hub: true  },
  { slug: 'best-bathroom-vanity-brands',
    kw: 'bathroom vanity brand',   kw2: null,               hub: true  },
  { slug: 'bathroom-vanity-cost-guide',
    kw: 'bathroom vanity',         kw2: 'cost',             hub: true  },
  { slug: 'james-martin-vanities-review',
    kw: 'james martin vanities',   kw2: 'good quality',     hub: true  },

  /* ⚠️ NO TARGET TERM, ON PURPOSE. The plan is explicit that this page
     has "no direct volume" — it exists because the counter-space
     mistake is the most common regret at 60 and 72 inches, and because
     every double-sink LP can cite it. Its value is the citation, not
     its own ranking.

     The first version of this manifest gave it kw:'one', which is not a
     keyword, and the gate duly failed the meta description for not
     containing the word "one". That is the gate inventing a requirement
     the plan never set. A page with no target term is held to the
     quality checks and exempted from the placement ones. */
  { slug: 'one-sink-or-two',
    kw: null,                      kw2: null,               hub: true  },

  { slug: 'luxury-bathroom-vanity',
    kw: 'luxury bathroom vanity',  kw2: 'high end bathroom vanity', hub: false },
];

/* Cut one page's INSERT out of the file. Everything measured below
   comes from this slice and nothing from the surrounding comments. */
function slice(slug) {
  /* Ends at the row terminator, which is 'inspiration' followed by
     anything up to the closing paren — the author_id was added after
     this gate was first written and the regex ended at "'inspiration');"
     exactly, so every page silently stopped being found. A slicer that
     returns null reports "missing page", which reads as a content
     problem rather than a gate problem and sends you looking in the
     wrong file. */
  const m = mig.match(
    new RegExp(`\\('${slug}',[\\s\\S]*?'inspiration'[^)]*\\);`)
  );
  return m ? m[0] : null;
}
function fields(stmt) {
  const v = stmt.match(/'(?:[^']|'')*'/g) || [];
  return { h1: (v[1]||'').slice(1,-1), body: (v[2]||'').slice(1,-1),
           mt: (v[3]||'').slice(1,-1), md: (v[4]||'').slice(1,-1) };
}

/* ── 1. Every page is present and parseable ───────────────── */
console.log('\n1. All six pages present');
const cut = {};
for (const p of PAGES) {
  const s = slice(p.slug);
  cut[p.slug] = s;
  check(!!s, `${p.slug}`, `${p.slug} — no INSERT found in the migration`);
}
if (PAGES.some(p => !cut[p.slug])) {
  console.log('\nFAIL — cannot continue with a missing page\n');
  process.exit(1);
}

/* ── 2. Nothing that would embarrass us in front of a customer ─ */
console.log('\n2. Banned phrases, overclaims and template leaks');
const BANNED = ['lowest price', 'best price', 'unbeatable', 'outlet prices',
                'cheapest', '#1 ', 'world class', 'second to none'];
const OVERCLAIM = ['all solid wood', '100% solid wood', 'solid wood throughout',
                   'entirely solid wood'];
/* §1.4 entity segregation — the showroom business is never named. */
const ENTITY = ['globalvaluesupply', 'bathvanitiesplus',
                'global value supply', 'bath vanities plus'];

for (const p of PAGES) {
  const all = cut[p.slug].toLowerCase();
  const hitB = BANNED.filter(b => all.includes(b));
  const hitO = OVERCLAIM.filter(o => all.includes(o));
  const hitE = ENTITY.filter(e => all.includes(e));
  check(hitB.length === 0, `${p.slug}: no banned phrase`,
    `${p.slug}: banned phrase(s) ${JSON.stringify(hitB)}`);
  check(hitO.length === 0, `${p.slug}: construction claim stays scoped`,
    `${p.slug}: overclaim(s) ${JSON.stringify(hitO)} — the frame claim is frame-only`);
  check(hitE.length === 0, `${p.slug}: no other entity named`,
    `${p.slug}: §1.4 breach — names ${JSON.stringify(hitE)}`);
  check(!/<%/.test(cut[p.slug]), `${p.slug}: no EJS syntax in the HTML`,
    `${p.slug}: EJS tag or comment inside page HTML — it would print to the customer`);
  /* US spelling. The owner has corrected this before. */
  check(!/\bcolour|\bfavourite|\bcentre\b/i.test(cut[p.slug]),
    `${p.slug}: US spelling`, `${p.slug}: British spelling found`);
}

/* ── 3. Service hours come from the one setting ───────────── */
console.log('\n3. Service hours are tokenised, never typed');
for (const p of PAGES) {
  check(cut[p.slug].includes('{{contact_hours}}'),
    `${p.slug}: uses the {{contact_hours}} token`,
    `${p.slug}: no token — if it states hours in prose that is the second copy that caused the Saturday-4pm bug`);
  check(!/\b9\s*am\s*[-–—]\s*5:?3?0?\s*pm/i.test(cut[p.slug]),
    `${p.slug}: no hard-coded hours`, `${p.slug}: hours typed into the copy`);
}

/* ── 4. Quality Score placement, per page ─────────────────── */
console.log('\n4. Keyword placement (owner\'s five signals)');
for (const p of PAGES) {
  if (!p.kw) { ok(`${p.slug}: no target term by design — placement not applicable`); continue; }
  const f = fields(cut[p.slug]);
  const has = s => String(s).toLowerCase().includes(p.kw);
  check(has(f.h1), `${p.slug}: term in H1`, `${p.slug}: H1 missing "${p.kw}"`);
  check(has(f.mt), `${p.slug}: term in page title`, `${p.slug}: title missing "${p.kw}"`);
  check(has(f.md), `${p.slug}: term in meta description`, `${p.slug}: meta missing "${p.kw}"`);
  const p1 = (f.body.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
  check(has(p1), `${p.slug}: term in paragraph one`,
    `${p.slug}: paragraph one never says "${p.kw}"`);
  if (p.kw2) {
    check(cut[p.slug].toLowerCase().includes(p.kw2),
      `${p.slug}: secondary term "${p.kw2}" present`,
      `${p.slug}: secondary term "${p.kw2}" absent — it shares this page`);
  }
}

/* ── 5. Hub membership — and the two deliberate orphans ───── */
console.log('\n5. Guides on the hub, LPs orphaned');
const cats = (ctrl.match(/const CATEGORIES[\s\S]*?\n\];/) || [''])[0];
for (const p of PAGES) {
  const inHub = cats.includes(`'${p.slug}'`);
  if (p.hub) {
    check(inHub, `${p.slug}: listed on the hub`,
      `${p.slug}: not in CATEGORIES — an unlinked guide is a guide nobody reads`);
  } else {
    check(!inHub, `${p.slug}: deliberately orphaned (ad + organic only)`,
      `${p.slug}: added to CATEGORIES — it is a paid LP and must stay off the hub`);
  }
}
/* The other LP, from migration 019, must also still be orphaned. */
check(!cats.includes("'solid-wood-bathroom-vanity'"),
  'solid-wood-bathroom-vanity still orphaned',
  'solid-wood-bathroom-vanity was added to the hub — it is a paid LP');

/* ── 6. The LP follows the LP pattern ─────────────────────── */
console.log('\n6. Luxury LP matches the solid-wood pattern');
const lp = cut['luxury-bathroom-vanity'];
const lpBody = fields(lp).body;
const lis = (lpBody.match(/<li>/g) || []).length;
check(/<ul>[\s\S]*<\/ul>/.test(lpBody), 'LP uses bullets',
  'LP has no <ul> — the owner asked for bullets, not paragraphs');
check(lis >= 3 && lis <= 6, `LP has ${lis} bullets`,
  `LP has ${lis} bullets — the brief was a short list, not an essay`);
const lpWords = lpBody.replace(/<[^>]+>/g,' ').trim().split(/\s+/).filter(Boolean).length;
check(lpWords <= 180, `LP is ${lpWords} words — a page you skim`,
  `LP is ${lpWords} words — too long for a priming page`);

/* ⚠️ THE BULLET-COUNT CHECK ABOVE IS NOT ENOUGH, AND A MUTATION TEST
   PROVED IT. Converting one bullet back into a paragraph left four
   bullets, still inside the 3-6 range, and the gate passed — so the
   page could rot back into prose one bullet at a time while every
   check stayed green.

   Count the paragraphs instead. The LP is allowed exactly three: the
   opening line, the price line, and the CTA line inside .inspo-cta.
   A fourth means a bullet became prose. "I need bullets not
   paragraphs" is a shape requirement, so the gate measures the shape. */
const lpParas = (lpBody.match(/<p>/g) || []).length;
check(lpParas <= 3, `LP has ${lpParas} paragraphs — intro, price, CTA`,
  `LP has ${lpParas} paragraphs — a bullet has turned back into prose`);
const ovr = (ctrl.match(/_SHOWCASE_OVERRIDES\s*=\s*\{[\s\S]*?\n\};/) || [''])[0];
check(/luxury-bathroom-vanity/.test(ovr) && /count:\s*9/.test(ovr),
  'LP showcase overridden to 9 models',
  'LP is not in _SHOWCASE_OVERRIDES — it would show the default 4');
check(/_SHOWCASE_DEFAULT_COUNT\s*=\s*4/.test(ctrl),
  'default count still 4 — the 50 other guides are untouched',
  'the default showcase count moved: this batch must change only the LPs');

/* ── 7. Internal links resolve ────────────────────────────── */
console.log('\n7. Every internal guide link points at a real page');
const seeded = new Set();
for (const f of fs.readdirSync(path.join(ROOT, 'database/migrations'))) {
  if (!f.endsWith('.sql')) continue;
  for (const m of read(`database/migrations/${f}`).matchAll(/\('([a-z0-9-]+)',/g)) {
    seeded.add(m[1]);
  }
}
let dead = [];
for (const p of PAGES) {
  for (const m of cut[p.slug].matchAll(/href="\/inspiration\/([a-z0-9-]+)"/g)) {
    if (!seeded.has(m[1])) dead.push(`${p.slug} -> /inspiration/${m[1]}`);
  }
}
check(dead.length === 0, 'all internal guide links resolve',
  `dead internal link(s): ${JSON.stringify(dead)}`);

/* ── 8. The price figures are backed by whoever stands behind them ── */
console.log('\n8. Published price ranges carry a named source');
/* THE POINT OF THIS CHECK: the cost guide is the only page in the batch
   carrying dollar figures, and I derived them from AOV averages rather
   than being told them. The register entry is the record of that.
   The owner accepted the figures on 2026-12-29, so the entry moved from
   drafted/unpublished to owner_stated/published. What the gate now
   enforces is that it cannot be published on nobody's word: a published
   price claim needs a status that names a source AND a receipt recording
   who said it. Flipping published to true while leaving receipt null —
   the exact shortcut that makes a register worthless — fails here. */
check(/pricing\.category_ranges_2027/.test(claims),
  'price ranges are registered as a claim',
  'the cost guide carries dollar figures with no register entry');
const entry = (claims.match(/id: 'pricing\.category_ranges_2027'[\s\S]*?\n  \},/) || [''])[0];
const pricePublished = /published: true/.test(entry);
check(/status: '(owner_stated|substantiated)'/.test(entry) === pricePublished,
  'price-range status and published flag agree',
  'the price-range claim is published without an owner_stated/substantiated status, or carries one without being published');
check(!pricePublished || /receipt: '/.test(entry),
  'published price ranges name who confirmed them',
  'the price-range claim is published with receipt: null — no record of who stood behind the figures');
/* It must never be upgraded past what was actually done. The owner said
   the brackets were acceptable; nobody has checked them against MAP. */
check(!/status: 'substantiated'/.test(entry),
  'price ranges not overstated as substantiated',
  "price ranges marked substantiated — that needs a MAP price list, not an owner's say-so");
/* Our own economics must never reach a customer page. */
for (const p of PAGES) {
  check(!/gross margin|\bAOV\b|average order value/i.test(cut[p.slug]),
    `${p.slug}: no internal economics published`,
    `${p.slug}: publishes our AOV or margin — that is our number, not the customer's`);
}

/* ── 9. Bylines: guides yes, landing pages no ─────────────── */
console.log('\n9. Author byline on guides, not on landing pages');
check(/SET @author_id = \(SELECT id FROM authors WHERE slug = 'sam-nazer'/.test(mig),
  'author resolved by slug, not a hardcoded id',
  'author_id is hardcoded or missing — ids differ between databases, so a literal would attach the wrong byline');
for (const p of PAGES) {
  const byline = /'inspiration',\s*@author_id\s*\)/.test(cut[p.slug]);
  if (p.hub) {
    check(byline, `${p.slug}: carries the byline`,
      `${p.slug}: guide has no author — it would publish anonymous and nothing would error`);
  } else {
    /* A byline is a claim of authorship over an article. A five-bullet ad
       destination is not one, and attaching a founder's name to it both
       cheapens the byline elsewhere and inflates the guide count shown on
       /admin/authors. */
    check(!byline, `${p.slug}: no byline, correct for a landing page`,
      `${p.slug}: a paid LP carries an author byline — it is not an article`);
  }
}

/* ── 10. Hero images come from our own CDN ────────────────── */
console.log('\n10. Hero images, and the host they are served from');

/* ⚠️ THIS IS THE CHECK THAT MATTERS MOST IN THIS FILE.
   The farmhouse guide's hero is served from usbathstore.com, a
   competitor's Shopify CDN. HOTLINKED_IMAGES_HANDOFF.md logged that on
   2026-09-23 as a cutover blocker, recorded that THREE NEW competitor
   hosts had appeared while the original fourteen were being cleaned, and
   predicted the list would regrow without a control at the point of
   entry. That control was raised and not approved. It is still live.

   This batch adds six more image URLs to the same table. The gate is
   that control, scoped to what it can see. */
const OWN_HOSTS = ['images.bathroomvanitiesoutlet.com'];
for (const p of PAGES) {
  const urls = [...cut[p.slug].matchAll(/'(https?:\/\/[^']+)'/g)].map(m => m[1]);
  const hero = urls.find(u => /\.(webp|jpe?g|png)/i.test(u));
  check(!!hero, `${p.slug}: has a hero image`,
    `${p.slug}: og_image is empty — the page renders as a bare headline`);
  if (!hero) continue;
  let host = '';
  try { host = new URL(hero).host; } catch (_e) {}
  check(OWN_HOSTS.includes(host),
    `${p.slug}: served from ${host}`,
    `${p.slug}: hero served from ${host || 'an unparseable URL'} — not a host we control. A third party can swap or kill the image on a commercial page.`);
  check(/^https:\/\//.test(hero), `${p.slug}: hero URL is absolute https`,
    `${p.slug}: hero URL is relative or insecure — og:image must be absolute for crawlers`);
}

/* ── Result ───────────────────────────────────────────────── */
console.log('\n' + '─'.repeat(64));
if (failed) { console.log(`FAIL — ${failed} check(s) failed\n`); process.exit(1); }
console.log('PASS — six pages verified\n');
