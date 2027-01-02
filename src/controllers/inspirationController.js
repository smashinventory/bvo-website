'use strict';

/**
 * inspirationController.js
 * Serves the /inspiration hub page and individual /inspiration/:slug guide pages.
 *
 * Pages are stored in the existing `pages` table with page_type = 'inspiration'.
 * Migration 013 adds the page_type column and seeds all 50 guides.
 *
 * Public routes:
 *   GET /inspiration         — hub page (card grid of all guides)
 *   GET /inspiration/:slug   — individual guide page
 */

const { bvoPool } = require('../config/database');
const { STYLE }   = require('../config/filterLandingPages');
const authors    = require('./authorsController');
const sd         = require('../utils/structuredData');
const { finishDemand } = require('../utils/jmvDemand');
const objectionBlock   = require('../config/objectionBlock');

/* ── Category groupings for hub page display ──────────────────── */
const CATEGORIES = [
  /* ⚠️ THIS LIST IS THE HUB. A guide that exists in the database but is not
     named here renders fine at its own URL and appears NOWHERE on /inspiration
     — orphaned from the one page that links to guides. It still gets into the
     sitemap, so the failure is silent: the page is indexable and has no
     internal links pointing at it, which is most of the value gone.
     Discovered 2026-12-28 when the five expertise guides went live and the hub
     still showed ten. Add the slug here whenever a guide is seeded. */
  {
    /* FIRST on the hub, deliberately. These are the pages that answer "am I
       about to make an expensive mistake", which is the question behind a
       $3-5K vanity. The style guides below are browsing; these are deciding. */
    label: 'Before You Buy',
    slugs: [
      'whats-selling-right-now',
      'bathroom-vanity-measuring-mistakes',
      'bathroom-vanity-depth-guide',
      'real-wood-bathroom-vanity-guide',
      'bathroom-vanity-top-material-guide',
      'vanity-faucet-drilling-guide',
      'narrow-shallow-bathroom-vanity-guide',
      'one-sink-or-two',
      /* how-to-choose-a-bathroom-vanity and bathroom-vanity-buying-guide
         belong here by subject but are left in "Buying Guides" below — a
         slug in two groups renders the same card twice on the hub. */
    ],
  },
  {
    /* ── The opinion pages (migration 020) ──────────────────────
       Separated from "Before You Buy" on purpose. Those answer "will
       this fit"; these answer "am I being sold to", which is a
       different anxiety and a different moment. They are the §4.1 PAA
       tree: which brand, how much, are they any good.

       ⚠️ luxury-bathroom-vanity and solid-wood-bathroom-vanity are NOT
       in this file, in this group or any other. They are paid landing
       pages, deliberately orphaned from the hub per the owner's
       instruction that an LP be "only accessed by the ad or by organic
       search results". The warning at the top of this block about
       guides missing from the hub does not apply to them — they are the
       two documented exceptions. Do not "fix" them by adding them here;
       see the headers of migrations 019 and 020. */
    label: 'Straight Answers',
    slugs: [
      'best-bathroom-vanity-brands',
      'bathroom-vanity-cost-guide',
      'james-martin-vanities-review',
    ],
  },
  {
    label: 'Style Guides',
    slugs: [
      'farmhouse-bathroom-vanity-ideas',
      'modern-bathroom-vanity-ideas',
      'traditional-bathroom-vanity-ideas',
      'contemporary-bathroom-vanity-ideas',
      'transitional-bathroom-vanity-ideas',
      'coastal-bathroom-vanity-ideas',
      'rustic-bathroom-vanity-ideas',
      'industrial-bathroom-vanity-ideas',
      'mid-century-modern-bathroom-vanity-ideas',
      'scandinavian-bathroom-vanity-ideas',
    ],
  },
  {
    label: 'Color & Finish',
    slugs: [
      'white-bathroom-vanity-ideas',
      'gray-bathroom-vanity-ideas',
      'navy-bathroom-vanity-ideas',
      'black-bathroom-vanity-ideas',
      'wood-bathroom-vanity-ideas',
      'two-tone-bathroom-vanity-ideas',
      'espresso-bathroom-vanity-ideas',
      'green-bathroom-vanity-ideas',
    ],
  },
  {
    label: 'Size & Configuration',
    slugs: [
      'small-bathroom-vanity-ideas',
      '30-inch-bathroom-vanity-ideas',
      '36-inch-bathroom-vanity-ideas',
      '48-inch-bathroom-vanity-ideas',
      '60-inch-bathroom-vanity-ideas',
      '72-inch-bathroom-vanity-ideas',
      'double-sink-bathroom-vanity-ideas',
      'floating-bathroom-vanity-ideas',
    ],
  },
  {
    label: 'Room Type',
    slugs: [
      'master-bathroom-vanity-ideas',
      'guest-bathroom-vanity-ideas',
      'powder-room-vanity-ideas',
      'kids-bathroom-vanity-ideas',
      'spa-bathroom-vanity-ideas',
      'luxury-bathroom-vanity-ideas',
    ],
  },
  {
    label: 'Buying Guides',
    slugs: [
      'how-to-choose-a-bathroom-vanity',
      'bathroom-vanity-buying-guide',
      'how-to-measure-for-a-bathroom-vanity',
      'bathroom-vanity-with-top-vs-without',
      'freestanding-vs-wall-mounted-bathroom-vanity',
      'single-vs-double-sink-bathroom-vanity',
      'how-to-style-a-bathroom-vanity',
      'bathroom-vanity-mirror-guide',
      'bathroom-faucet-buying-guide',
      'bathroom-vanity-hardware-guide',
    ],
  },
  {
    label: 'Renovation & Planning',
    slugs: [
      'budget-bathroom-vanity-ideas',
      'bathroom-remodel-ideas',
      'small-bathroom-remodel-ideas',
      'bathroom-vanity-lighting-ideas',
      'bathroom-vanity-storage-ideas',
      'bathroom-vanity-organization-ideas',
      'master-bathroom-remodel-ideas',
      'complete-bathroom-design-guide',
    ],
  },
];

/* ═══════════════ PUBLIC ══════════════════════════════════════════ */

/**
 * GET /inspiration
 * Renders the inspiration hub — a curated grid of all 50 guides.
 */
exports.hub = async (req, res) => {
  const siteUrl = require('../utils/siteUrl').base();

  try {
    const [pages] = await bvoPool.query(
      `SELECT slug, title, meta_desc
       FROM pages
       WHERE page_type = 'inspiration' AND is_visible = 1
       ORDER BY sort_order ASC, id ASC`
    );

    // Build a slug→page lookup for fast grouping
    const bySlug = {};
    for (const p of pages) bySlug[p.slug] = p;

    // Build categorized groups, filtering to only pages that actually exist in DB
    const groups = CATEGORIES.map(cat => ({
      label: cat.label,
      pages: cat.slugs.map(s => bySlug[s]).filter(Boolean),
    })).filter(g => g.pages.length > 0);

    /* NO BreadcrumbList. inspiration-hub.ejs renders no visible trail, and
       Google requires markup to match what the user sees — the same call
       made for author.ejs. Add `trail:` here if a visible trail is ever
       added to the view and the node appears on its own.

       A plain WebPage, not CollectionPage: sd.collectionPage() builds
       /products/<slug> URLs for its ItemList and these are guides, not
       products. Bending it would be a second method for one job. */
    const jsonLd = sd.scriptTag(sd.pageGraph({
      url:         '/inspiration',
      name:        'Bathroom Vanity Ideas & Inspiration',
      description: 'Browse expert bathroom vanity guides — styles, sizes and buying advice.',
      settings:    res.locals.settings,
    }));

    res.render('pages/inspiration-hub', {
      jsonLd,
      layout:       'layouts/main',
      pageTitle:    'Bathroom Vanity Ideas & Inspiration | BathroomVanitiesOutlet.com',
      metaDesc:     'Browse 50+ expert bathroom vanity guides — from farmhouse and floating styles to size charts and buying advice. Find the perfect vanity for your bathroom.',
      canonicalUrl: `${siteUrl}/inspiration`,
      style:        '',
      script:       '',
      groups,
      totalCount:   pages.length,
    });
  } catch (err) {
    console.error('[inspirationController] hub:', err.message);
    res.status(500).render('pages/error', { pageTitle: 'Error', message: 'An error occurred.' });
  }
};

/* ── Slug → product filter mapping ───────────────────────────── */
// Maps slug prefixes to a color_family LIKE filter for the product showcase.
const _COLOR_FAMILY_MAP = [
  ['white-bathroom',    'white'],
  ['gray-bathroom',     'gray'],
  ['navy-bathroom',     'blue'],
  ['black-bathroom',    'black'],
  ['wood-bathroom',     'wood'],
  ['espresso-bathroom', 'brown'],
  ['green-bathroom',    'green'],
  ['two-tone-bathroom', null],
];

/* ── Per-slug showcase overrides ──────────────────────────────
   The showcase is a four-product strip on all 50 guides, with a
   "View All <label> Vanities" button. That is right for a guide
   whose job is to teach: the strip is a courtesy, not the point.

   A priming page is the opposite — the products ARE the point, and
   the reader arrived ready to look rather than ready to read. This
   map is how one slug gets a longer strip and its own button text
   WITHOUT moving the default and changing 49 pages nobody asked
   about. Keyed by exact slug, not prefix, deliberately: a prefix
   would catch future guides silently.

   count    — how many products in the strip (default 4)
   label    — overrides the heading noun (default from _SHOP_LABELS)
   allLabel — overrides the footer button text (default "View All …")
   types    — restrict products.product_type (default: no restriction)

   ── WHY `types` EXISTS, FOUND LIVE 2027-01-02 ──
   The showcase query matches width and sink_count and nothing else, so
   on /inspiration/60-inch-double-sink-vanity it returned nine
   COUNTERTOPS — "60in Double Top, 3 CM White Zeus Silestone w/ Sink",
   $1,465 — under a heading reading "60 Inch Double Sink Bathroom
   Vanities", on a page whose own copy says most land between $3,000 and
   $5,500. A 60in double top is 60 inches wide and has two sink
   cutouts, so it matches every filter the query had, and it outranks
   the cabinets on demand_score, so it took all nine slots.
   Nothing looked broken: the strip was full.

   The gate could not have caught this. It reads code; this is a
   property of the data. It was found by fetching the live page and
   reading the product names.

   ── WHY PER-SLUG AND NOT A DEFAULT ──
   The same argument as `count` directly above: the default governs 49
   other guides nobody asked about. A style guide showing a matching
   countertop is at worst odd; on a paid landing page it is a message
   mismatch the ad is paying for. So the restriction goes on the four
   ad destinations, and the wider question — whether the other 49 should
   carry it too — is the owner's to decide, not mine to slip in.
   ⚠️ These two strings are products.product_type verbatim, and they are
   the same two src/config/pathFilters.js maps its `sink` facet onto.
   They are not invented here; if they ever change, change them there. */
const _VANITY_WITH_TOP = ['Single Sink Vanity With Top', 'Double Sink Vanity With Top'];
const _SHOWCASE_OVERRIDES = {
  'solid-wood-bathroom-vanity': {
    count:    9,
    label:    'Solid Wood',
    allLabel: 'See more models',
    types:    _VANITY_WITH_TOP,
  },
  'luxury-bathroom-vanity': {
    count:    9,
    label:    'Luxury',
    allLabel: 'See more models',
    types:    _VANITY_WITH_TOP,
  },
  '60-inch-double-sink-vanity': {
    count:    9,
    label:    '60 Inch Double Sink',
    allLabel: 'See more models',
    types:    _VANITY_WITH_TOP,
  },
  '72-inch-double-sink-vanity': {
    count:    9,
    label:    '72 Inch Double Sink',
    allLabel: 'See more models',
    types:    _VANITY_WITH_TOP,
  },
};

/* ── The paid landing pages ───────────────────────────────────
   Four slugs, and every one of them is an ad destination that is
   deliberately absent from the hub and from every menu. They are
   listed here for one reason: keyword plan §8.5a, gate item 3 —
   "the objection block is live on every paid LP".

   ── WHY THIS LIST AND NOT A FLAG ON THE ROW ──
   objectionBlock.forRender() returns null unless it is handed a
   landing record, which is the guard that keeps six reassurance
   panels off /collections/bathroom-vanities — a browse, not a
   decision. A guide is the same case: someone reading the depth
   guide is three weeks from buying and does not need the freight
   terms under it. So the module goes on the four pages where the
   reader arrived on a commercial term with money in hand, and
   nowhere else. An is_visible-style column on `pages` would put
   that decision in the CMS, where no gate can read it.

   ── KEYED BY EXACT SLUG, DELIBERATELY ──
   A prefix would catch future guides silently, which is the same
   mistake _SHOWCASE_OVERRIDES avoids directly above.

   Value is the per-page block ORDER. objectionBlock.resolve()
   forces `expert` first and `construction` last whatever is asked
   for, so these only choose the middle — which of the remaining
   fears that keyword is really carrying, per §2.4. */
const _PAID_LP_OBJECTIONS = {
  /* Construction proof is the page's own argument, so the module
     leads into fit and freight instead of repeating it. */
  'solid-wood-bathroom-vanity': ['expert', 'fit', 'delivery', 'damage', 'cost', 'construction'],
  'luxury-bathroom-vanity':     ['expert', 'cost', 'delivery', 'damage', 'fit', 'construction'],
  /* A measured wall is the whole premise of both size pages, and
     "will a 300-pound cabinet this wide get to my bathroom" is the
     fear immediately behind it. Fit, then freight. */
  '60-inch-double-sink-vanity': ['expert', 'fit', 'delivery', 'damage', 'cost', 'construction'],
  '72-inch-double-sink-vanity': ['expert', 'fit', 'delivery', 'damage', 'cost', 'construction'],
};
const _SHOWCASE_DEFAULT_COUNT = 4;
const _SHOWCASE_MAX_COUNT     = 12;   // cap: the strip is a strip, not a collection

// Maps slug prefixes to a human-readable shop label used in the showcase heading.
const _SHOP_LABELS = {
  'farmhouse':    'Farmhouse',
  'modern':       'Modern',
  'traditional':  'Traditional',
  'contemporary': 'Contemporary',
  'transitional': 'Transitional',
  'coastal':      'Coastal',
  'rustic':       'Rustic',
  'industrial':   'Industrial',
  'mid-century':  'Mid-Century Modern',
  'scandinavian': 'Scandinavian',
  'white':        'White',
  'gray':         'Gray',
  'navy':         'Navy Blue',
  'black':        'Black',
  'wood':         'Wood Finish',
  'espresso':     'Espresso',
  'green':        'Green',
  'two-tone':     'Two-Tone',
  'small':        'Small',
  'floating':     'Floating',
  'double-sink':  'Double Sink',
  'master':       'Master Bathroom',
  'luxury':       'Luxury',
  'spa':          'Spa-Style',
  '30-inch':      '30-Inch',
  '36-inch':      '36-Inch',
  '48-inch':      '48-Inch',
  '60-inch':      '60-Inch',
  '72-inch':      '72-Inch',
};

/* ── SLUG → PRODUCT MATCH ──────────────────────────────────────────────

   Which products belong on which guide. Three of the four dimensions in
   these slugs map onto data we actually hold:

     color   products.color_family              white / gray / navy / black / wood
     width    products.width_in                  "60-inch", "small"
     sinks    product_attribute_values.sink_count  "double-sink"

     style    product_attribute_values.style     "farmhouse", "modern", ...

   ⚠️ I GOT THIS WRONG ON FIRST WRITE and said no style attribute
   existed, because I grepped for a COLUMN on products rather than for an
   attr_key — ten minutes after finding sink_count that exact way. It is
   there: a MULTI-VALUE EAV attribute written by insertStyleAttrs() in
   importJamesMartinFeed.js, and the same data behind the "Shop by Style"
   filter on collection pages.

   The style names come from src/config/filterLandingPages.js, which is
   already the single source for them (the filter landing pages, the
   collection sidebar and now this all read the same nine). A second list
   here would drift from it the first time a style was renamed. */
/* slug prefix -> canonical style value. Only the prefixes that differ
   from a simple lowercase of the style name need listing; the rest are
   derived, so adding a tenth style to filterLandingPages needs no edit
   here. */
const _STYLE_ALIASES = {
  'contemporary': 'Modern',            // the guide's word for it
  'rustic':       'Farmhouse',         // closest bucket we actually carry
  'mid-century':  'Mid-Century Modern',
  'european':     'European / Old World',
  'old-world':    'European / Old World',
};

function _slugToStyle(slug) {
  for (const [prefix, value] of Object.entries(_STYLE_ALIASES)) {
    if (slug.startsWith(prefix + '-')) return value;
  }
  for (const value of Object.keys(STYLE)) {
    const prefix = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '');
    if (slug.startsWith(prefix + '-')) return value;
  }
  return null;
}

function _slugToProductMatch(slug) {
  const m = { colorFamily: null, widthMin: null, widthMax: null, sinkCount: null,
              style: _slugToStyle(slug) };

  for (const [prefix, family] of _COLOR_FAMILY_MAP) {
    if (slug.startsWith(prefix) && family) { m.colorFamily = family; break; }
  }

  /* "60-inch-bathroom-vanity-ideas" etc. Read the number out of the slug
     rather than listing every size, so a new size guide needs no code. */
  const size = slug.match(/^(\d{2})-inch-/);
  if (size) {
    const n = parseInt(size[1], 10);
    m.widthMin = n - 2;   // a 60" guide should show 60" vanities, and
    m.widthMax = n + 2;   // tolerate the 59/61 the catalogue actually has
  }

  if (slug.startsWith('small-'))  m.widthMax = 36;
  if (slug.startsWith('master-')) m.widthMin = 60;

  /* ⚠️ ANCHORED AT EITHER END, NOT JUST THE START.
     The original pair matched a prefix only, which is right for
     "double-sink-vanity-ideas" and wrong for the paid size pages:
     "60-inch-double-sink-vanity" leads with the width, so a
     startsWith test leaves sinkCount null and the nine-product
     showcase fills with single-sink 60s under a headline that
     promises doubles. Found before launch; it would have been
     invisible afterwards, because the strip would still be full. */
  if (/(^|-)double-sink(-|$)/.test(slug)) m.sinkCount = 2;
  if (/(^|-)single-sink(-|$)/.test(slug)) m.sinkCount = 1;

  return m;
}

function _slugToShopMeta(slug) {
  // Determine color_family filter
  let colorFamily = null;
  for (const [prefix, family] of _COLOR_FAMILY_MAP) {
    if (slug.startsWith(prefix)) { colorFamily = family; break; }
  }

  // Determine display label
  let shopLabel = 'Featured';
  for (const [prefix, label] of Object.entries(_SHOP_LABELS)) {
    if (slug.startsWith(prefix)) { shopLabel = label; break; }
  }

  return { colorFamily, shopLabel };
}

/**
 * GET /inspiration/:slug
 * Renders a single inspiration/style guide page.
 */
exports.guide = async (req, res) => {
  const { slug } = req.params;
  const siteUrl  = require('../utils/siteUrl').base();

  try {
    /* ⚠️ THE COLUMNS MAY NOT EXIST YET, AND THAT MUST NOT 500 THE PAGE.
       author_id and published_at arrive with
       migrations/2026-10-05_authors_RUNME.sql. Code deploys and SQL runs
       are separate steps with a gap between them, and whichever order
       they happen in, these 50 guides have to keep serving.

       Naming a missing column is not a soft failure in MySQL - it throws
       ER_BAD_FIELD_ERROR and takes the whole request with it. The first
       version of this change had the new columns in the SELECT with no
       guard, which would have turned every guide into an error page for
       the length of that gap. It was caught by the owner asking a
       question about dates, not by a test, because the test I wrote
       exercised the TEMPLATE with no author and never the QUERY.

       So: try the full list, and on that one error fall back to the
       column list that has always existed. The fallback leaves author_id
       and published_at undefined, which every consumer below already
       handles - the byline is conditional and the schema dates are
       spread-guarded. */
    const _BASE_COLS = 'id, slug, title, content, meta_title, meta_desc, og_image, updated_at';
    const _NEW_COLS  = _BASE_COLS + ', author_id, published_at';
    const _fetch = cols => bvoPool.query(
      `SELECT ${cols}
       FROM pages
       WHERE slug = ? AND page_type = 'inspiration' AND is_visible = 1`,
      [slug]
    );

    let page;
    try {
      [[page]] = await _fetch(_NEW_COLS);
    } catch (e) {
      if (e && e.code === 'ER_BAD_FIELD_ERROR') {
        console.warn('[inspiration] authors migration not applied yet - serving without byline');
        [[page]] = await _fetch(_BASE_COLS);
      } else {
        throw e;
      }
    }

    if (!page) {
      return res.status(404).render('pages/404', {
        pageTitle: '404 — Page Not Found | BathroomVanitiesOutlet.com',
      });
    }

    /* ── {{contact_hours}} SUBSTITUTION ───────────────────────────
       Added 2026-12-28. The same token pagesController fills for CMS
       pages — see the long note there for why the hours are a token and
       not typed copy (two disagreeing copies once meant a customer could
       call at 4pm on a Saturday and reach nobody).

       It is duplicated here rather than shared because the value, not
       the four lines of substitution, is the thing that must have one
       source: both read settings.global.contact_hours, so changing that
       setting still moves every surface together.

       This runs BEFORE wordCount so the reading estimate counts the
       rendered sentence, and before render so no guide can print the raw
       braces to a customer. Still deliberately one token — adding a
       second makes this a template language fed by an admin textarea. */
    if (page.content && page.content.includes('{{contact_hours}}')) {
      const _hours = (res.locals.settings && res.locals.settings.global
                   && res.locals.settings.global.contact_hours) || '';
      page.content = page.content.split('{{contact_hours}}').join(_hours);
    }

    // Estimate reading time (~200 wpm)
    const wordCount = (page.content || '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    page.readTime   = Math.max(1, Math.round(wordCount / 200));

    /* ── LIVE DATA PANEL ──────────────────────────────────────────
       Added 2026-12-28. A guide can opt into a live panel by carrying
       a marker in its body:

           <div data-bvo-panel="finish-demand"></div>

       Driven by a MARKER rather than a slug on purpose. A slug check
       means every future panel needs another branch here and a second
       place to keep in sync; a marker means the page itself decides,
       and an editor can move the panel up or down the article without
       touching code.

       ⚠️ QUILL WILL EAT THIS MARKER. The admin page editor keeps only
       the formats it knows, and a bare div with a data attribute is
       not one of them. Open one of these guides in the admin editor,
       save, and the panel silently disappears — the page still renders,
       just without its chart. Until the editor is fixed, these pages
       are edited through SQL. Same hazard as the .inspo-cta blocks.

       Failure is deliberately quiet: finishDemand() returns an empty
       array on any problem and the view renders nothing. A marketing
       page must not 500 because a reporting table is mid-rollup, and
       showing no claim beats showing a wrong one. */
    let demandPanel = null;
    if (/data-bvo-panel=["']finish-demand["']/.test(page.content || '')) {
      demandPanel = await finishDemand(bvoPool, { days: 90, limit: 12 });
    }

    /* ── Related guides ───────────────────────────────────────────
       ⚠️ A SECOND RAND(), found 2026-10-05 only because the first one
       was being fixed. Same three costs: the internal links out of this
       guide changed on every request, so no link between two guides ever
       became a stable signal; the page could not be checked twice; and a
       returning reader saw a different "related" list each visit.

       Internal linking is the one thing a ten-article library can do for
       itself - a stable, sensible web of links between related guides is
       worth more here than almost any markup. Random links are not a web.

       NEWEST FIRST, then id. Deterministic, and it surfaces the most
       recently published guides, which is also the more useful default
       now that every article carries a real published_at. */
    /* Guarded the same way the main fetch is, and for the same reason:
       published_at arrives with the authors migration, and an unguarded
       reference to a missing column is ER_BAD_FIELD_ERROR, which takes
       the whole page down. Same pattern rather than a second one. */
    const _relatedSql = order => `
      SELECT slug, title, meta_desc, og_image
      FROM pages
      WHERE page_type = 'inspiration' AND is_visible = 1 AND id <> ?
      ORDER BY ${order}
      LIMIT 4`;
    let related;
    try {
      [related] = await bvoPool.query(
        _relatedSql('published_at DESC, sort_order ASC, id ASC'), [page.id]);
    } catch (e) {
      if (e && e.code !== 'ER_BAD_FIELD_ERROR') throw e;
      [related] = await bvoPool.query(_relatedSql('sort_order ASC, id ASC'), [page.id]);
    }

    // Product showcase — filtered by slug-derived color family (or featured).
    // Count, heading noun and button text are overridable per slug; see
    // _SHOWCASE_OVERRIDES. Everything not listed there keeps the old behaviour.
    const _meta = _slugToShopMeta(slug);
    const colorFamily = _meta.colorFamily;
    const _ovr = _SHOWCASE_OVERRIDES[slug] || {};
    const shopLabel = _ovr.label || _meta.shopLabel;
    const shopAllLabel = _ovr.allLabel || null;
    const _shopCount = Math.min(
      Math.max(parseInt(_ovr.count, 10) || _SHOWCASE_DEFAULT_COUNT, 1),
      _SHOWCASE_MAX_COUNT
    );
    const match = _slugToProductMatch(slug);
    let shopProducts = [];
    try {
      /* ── WHAT THIS PICKS, AND WHY IT IS NOT RANDOM ─────────────────
         This was `ORDER BY p.is_featured DESC, RAND() LIMIT 4`. Four
         different vanities on every single page load, which costs three
         things that are easy to miss:

           * Google saw a different set on every crawl, so no image ever
             built an association with the page and none of them could
             surface in Google Images.
           * The page could not be screenshotted, cached or debugged
             reproducibly - "it showed the wrong vanity" was untestable.
           * A reader who returned to a guide saw different products,
             which reads as a glitch rather than a selection.

         Deterministic now: demand first (the analytics signal we already
         compute), then featured, then id as the tie-break so the order is
         total and stable. Same page, same products, until the catalogue
         or the demand data actually changes - which is the kind of
         "dynamic" that helps rather than churns. */
      const where  = ['p.is_active = 1'];
      const params = [];
      const joins  = [];

      /* Product type, when the slug's override names one. Absent on the
         49 guides that do not set it, so their strip is unchanged.
         See _SHOWCASE_OVERRIDES for why a 60in countertop matched every
         other filter on a page selling 60in cabinets. */
      if (Array.isArray(_ovr.types) && _ovr.types.length) {
        where.push(`p.product_type IN (${_ovr.types.map(() => '?').join(',')})`);
        params.push(..._ovr.types);
      }

      if (match.colorFamily) { where.push('LOWER(p.color_family) LIKE ?'); params.push(`%${match.colorFamily}%`); }
      if (match.widthMin != null) { where.push('p.width_in >= ?'); params.push(match.widthMin); }
      if (match.widthMax != null) { where.push('p.width_in <= ?'); params.push(match.widthMax); }
      if (match.style) {
        /* Multi-value: a vanity can be both Transitional and Farmhouse,
           so this is a join against one of its style rows, not equality
           on a single column. */
        joins.push(`JOIN product_attribute_values pav_st
                      ON pav_st.product_id = p.id AND pav_st.attr_key = 'style'`);
        where.push('pav_st.value_text = ?');
        params.push(match.style);
      }
      if (match.sinkCount != null) {
        /* sink_count lives in the EAV table, same as the collection
           filters read it - not a column on products. */
        joins.push(`JOIN product_attribute_values pav_sc
                      ON pav_sc.product_id = p.id AND pav_sc.attr_key = 'sink_count'`);
        where.push('pav_sc.value_text = ?');
        params.push(String(match.sinkCount));
      }

      const [rows] = await bvoPool.query(
        `SELECT p.id, p.slug, p.name, p.price, p.compare_price, p.brand,
                COALESCE(p.primary_image_url, pi.url) AS primary_image
         FROM products p
         LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
         ${joins.join('\n         ')}
         WHERE ${where.join(' AND ')}
         ORDER BY COALESCE(p.demand_score, 0) DESC, p.is_featured DESC, p.id ASC
         /* _shopCount is interpolated, not bound. It is safe because it was
            parseInt'd and clamped to 1.._SHOWCASE_MAX_COUNT above and comes
            from a hard-coded map, never from the request. Do not copy this
            pattern for any value a user can reach. */
         LIMIT ${_shopCount}`,
        params
      );
      shopProducts = rows.map(p => ({
        ...p,
        price:         parseFloat(p.price) || 0,
        compare_price: p.compare_price != null ? parseFloat(p.compare_price) : null,
      }));
    } catch (_e) {
      // Non-fatal — page renders without product showcase if query fails
      console.warn('[inspirationController] product showcase query failed:', _e.message);
    }

    // Collection link for "View All" button
    const shopCollectionUrl = colorFamily
      ? `/collections/bathroom-vanities?color_family=${encodeURIComponent(colorFamily)}`
      : '/collections/bathroom-vanities';

    /* ── The author ──────────────────────────────────────────────
       Fails soft: byId() returns null if the authors table is absent or
       the row is hidden, and every use below is conditional. A guide must
       render without a byline rather than 500 because a migration has not
       been run yet. */
    const author = await authors.byId(page.author_id);
    page.author  = author;

    /* Human-readable dates for the byline. Formatted here rather than in
       the template so the schema's ISO strings and the visible text come
       from the SAME parsed value - two formatters reading the same column
       is how a page ends up claiming two different dates. */
    const _fmt = d => {
      const x = d instanceof Date ? d : d ? new Date(d) : null;
      return x && !isNaN(x)
        ? x.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
        : null;
    };
    page.publishedLabel = _fmt(page.published_at);
    /* Only show "Updated" when it is meaningfully after publication -
       every row's updated_at ticks on any edit, and "Published 4 March ·
       Updated 4 March" is noise that makes the real signal worthless. */
    const _pubT = page.published_at ? new Date(page.published_at).getTime() : 0;
    const _modT = page.updated_at   ? new Date(page.updated_at).getTime()   : 0;
    page.updatedLabel = (_modT && _pubT && _modT - _pubT > 86400000) ? _fmt(page.updated_at) : null;

    /* ── Article JSON-LD ─────────────────────────────────────────
       THREE CHANGES FROM THE ORGANIZATION-ONLY VERSION, each a thing
       Google names in its Article guidance and each previously absent:

         author        was { Organization }. A Person with a `url`
                       pointing at a real profile page is the whole point
                       of the byline — it makes the author an entity that
                       can be linked and cited rather than a string.
         datePublished when it first appeared.
         dateModified  that it is being maintained. These are separate on
                       purpose: collapsing them into one loses the
                       freshness signal that makes evergreen content
                       worth re-crawling.

       Dates are emitted ONLY when the column holds a value. An invented
       date is worse than no date — it claims a maintenance history that
       does not exist, and it is the exact thing a backfill-to-today would
       have produced. */
    const _iso = d => (d instanceof Date ? d : d ? new Date(d) : null);
    const _pub = _iso(page.published_at);
    const _mod = _iso(page.updated_at);

    /* ⚠️ THIS BLOCK NEVER RENDERED. It was built as a standalone Article
       object and passed to res.render as `script:`. express-ejs-layouts
       runs with `layout extractScripts` enabled (server.js:504) and its
       extractor does `locals.script = ''` and then refills it ONLY from
       <script> tags found in the rendered view
       (express-ejs-layouts/lib/express-layouts.js:98-99). Anything a
       controller passes as `script:` is discarded before the layout sees
       it.

       So every guide page has been serving with NO structured data at
       all - no Article, no author, no dates - which is exactly what the
       owner's SEO audit reported as "No Schema.org data found". The
       authors work shipped earlier today was invisible to Google.

       Two things change here:
         1. the tag is emitted by the VIEW (inspiration-guide.ejs) from
            the `jsonLd` local, so the extractor finds it;
         2. the Article joins the shared @graph instead of standing
            alone, so its publisher and author resolve by @id against the
            one OnlineStore node rather than re-declaring the company.

       The Article's own fields are unchanged - same headline, image,
       Person author, datePublished and dateModified, all still guarded
       on presence. */
    const _article = {
      '@type':    'Article',
      '@id':      `${siteUrl}/inspiration/${page.slug}#article`,
      headline:   page.title,
      description: page.meta_desc || '',
      image:      page.og_image || `${siteUrl}/images/og-default.jpg`,
      author: author
        ? {
            '@type': 'Person',
            '@id':   `${siteUrl}/authors/${author.slug}#person`,
            name:    author.name,
            url:     `${siteUrl}/authors/${author.slug}`,
            ...(author.image_base ? { image: `${siteUrl}${author.image_base}-320.png` } : {}),
          }
        : sd.ref(sd.ID.organization),
      ...(_pub && !isNaN(_pub) ? { datePublished: _pub.toISOString() } : {}),
      ...(_mod && !isNaN(_mod) ? { dateModified:  _mod.toISOString() } : {}),
      publisher:        sd.ref(sd.ID.organization),
      mainEntityOfPage: sd.ref(sd.ID.webPage(`${siteUrl}/inspiration/${page.slug}`)),
    };

    /* The breadcrumb mirrors the trail already rendered at the top of
       inspiration-guide.ejs: Home > Inspiration > <title>. Google requires
       the markup to match what the user sees, and it does because both
       read the same three values. */
    const jsonLd = sd.scriptTag(sd.pageGraph({
      url:          `/inspiration/${page.slug}`,
      name:         page.title,
      description:  page.meta_desc || '',
      primaryImage: page.og_image || null,
      settings:     res.locals.settings,
      trail: [
        { name: 'Home',        url: '/' },
        { name: 'Inspiration', url: '/inspiration' },
        { name: page.title },
      ],
      nodes: [_article],
    }));

    res.render('pages/inspiration-guide', {
      layout:            'layouts/main',
      /* null unless the page carries the marker — the view renders
         nothing at all when it is null or has no rows. */
      demandPanel,
      pageTitle:         page.meta_title || `${page.title} | BathroomVanitiesOutlet.com`,
      metaDesc:          page.meta_desc || '',
      canonicalUrl:      `${siteUrl}/inspiration/${page.slug}`,
      style:             '',
      jsonLd,
      page,
      related,
      shopProducts,
      shopLabel,
      shopAllLabel,
      shopCollectionUrl,
      /* §2.4(ii) objection module. Null on all 50 guides and on any
         page not in _PAID_LP_OBJECTIONS, and the partial renders
         nothing at all when it is null. The second argument is the
         "is this a landing page" guard forRender() requires; it is
         the presence of an order, not a database record, because
         these four pages ARE the landing-page list. */
      objectionBlocks: _PAID_LP_OBJECTIONS[page.slug]
        ? objectionBlock.forRender(res, true, _PAID_LP_OBJECTIONS[page.slug])
        : null,
    });
  } catch (err) {
    console.error('[inspirationController] guide:', err.message);
    res.status(500).render('pages/error', { pageTitle: 'Error', message: 'An error occurred.' });
  }
};
