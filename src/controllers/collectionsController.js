'use strict';

/* ─────────────────────────────────────────────────────────────────────
 * VANITY SIDEBAR: see VANITY_SIDEBAR_FILTERS.md before changing facets.
 *
 * Two render paths below, both vanities:
 *   display_mode = 'model-group'  → /collections/vanity-models
 *   everything else (grid)        → /collections/bathroom-vanities
 * Both must produce the same approved filter order. A change to one that
 * is not made to the other ships a broken sidebar with green gates.
 *
 * VANITY STYLE DOES FILTER — corrected 2026-10-02.
 * This note previously said the opposite, and §5 of the document still did
 * too until the same date. Both were wrong, and the error was reasonable:
 * there is no literal `req.query.style` in this file, so a grep finds
 * nothing. The GENERIC attribute loop below reads req.query[def.attr_key]
 * for every attribute definition, and `style` is not in its exclusion list
 * (only brand, size_in and color swatches are) — so ?style= is parsed and
 * applied without ever being named.
 *
 * Verified live, not inferred: ?style=ZZZNotARealStyle returns 0 products
 * while a genuinely ignored parameter (?qqq=123) returns all 4,604. The
 * sidebar checkbox posts name="style", so that works too.
 * ───────────────────────────────────────────────────────────────────── */


const sd                                                = require('../utils/structuredData');
const Category                                          = require('../models/Category');
const Product                                           = require('../models/Product');
const Customer                                          = require('../models/Customer');
const { FAMILIES, normalize, getFamily, CABINET_KEYS, METAL_KEYS } = require('../config/colorFamilies');
const { SIZE_BUCKETS }                                  = require('../config/sizeBuckets');
const { buildSaleView }                                 = require('../utils/saleFacets');
/* ONE definition of "on sale", shared with the sitemap. See its header. */
const saleDiscount = require('../config/saleDiscount');
const saleRule                                          = require('../config/saleRule');
const tierService                                       = require('../services/tierService');
/* Which product a model card leads with — shared with homeController so
   the carousel and this page cannot pick different heroes. */
const { fetchModelHeroes, heroFields }                  = require('../utils/modelHero');
/* One definition of which products a model card may be built from —
   shared with homeController so the two cannot scope differently. */
const { createScope }                                   = require('../utils/modelScope');
/* Corner badge — shared with homeController so a card cannot claim one
   thing on the homepage and another here. */
const { pickBadge }                                     = require('../utils/cardBadge');
const { bvoPool }                                       = require('../config/database');
/* Clean-path builder. Used here ONLY to build a model page's self-canonical,
   from the same function that emits the hrefs — so the canonical and the
   links cannot drift apart. */
const pathFilters                                       = require('../config/pathFilters');
/* Title/meta/H1/intro per filter value, plus the lookup. Separate file so
   the copy can be reviewed and gated without reading controller logic. */
const filterLandingPages                                = require('../config/filterLandingPages');
const filterLanding                                     = require('../utils/filterLanding');
const objectionBlock                                    = require('../config/objectionBlock');
const jmvReviewService                                  = require('../services/jmvReviewService');

/* ── Color family hex lookup: family_key → hex / border ──────────── */
const FAMILY_HEX = {};
FAMILIES.forEach(f => { FAMILY_HEX[f.key] = f.hex; FAMILY_HEX[f.key + '_border'] = f.border; });

const MODELS_PER_PAGE = 12;

/* ── MODEL CARD IDENTITY — read before touching any model-keyed map ──
   A model is identified by (model, brand), NEVER by model alone.

   ER Vanities and James Martin Vanities both sell a "Bristol". Keying a
   per-model lookup on the name alone makes one brand overwrite the other
   (assignment) or concatenate with it (push). The push case is the nastier
   one: the card shows a merged finish list, and clicking a swatch loads the
   other brand's photography.

   THE TRAP: the row must actually CARRY brand. If a query does not SELECT
   p.brand, r.brand is undefined, the key degrades to "Bristol||undefined",
   and the collision returns while looking fixed.

   The same string is built in views/pages/collection.ejs — if this format
   ever changes, that template changes with it. */
const mk = r => `${r.model}||${r.brand}`;
// SIZE_BUCKETS imported from src/config/sizeBuckets.js — shared with megaMenuData middleware

/* ── Windowed pagination ─────────────────────────────────────────── *
 * Returns page numbers with null for ellipsis gaps.
 * e.g. page=16, pages=177 → [1, null, 14, 15, 16, 17, 18, null, 177]
 */
/**
 * Structured-data context for a collection render.
 *
 * ⚠️ ONE HELPER, THREE CALL SITES. pages/collection is rendered from three
 * places in this file - the sale pseudo-category, model-group mode, and the
 * main listing - and each passes a different shape. Writing the trail out
 * three times is how two of them end up subtly different six months from
 * now, which is the pattern catalogued in docs/briefs/ONE_OFF_PATTERNS.md.
 *
 * THE TRAIL MIRRORS THE VISIBLE ONE in views/pages/collection.ejs:78-87 -
 * Home > Collections > <category>, with the category becoming a link and
 * the model label taking the last place when modelSeo is set. Google
 * requires BreadcrumbList to match what the user sees, so both read the
 * same two values rather than being written twice.
 *
 * @param {object} res        for res.locals.settings (sameAs)
 * @param {object} category   the category row, or the sale pseudo-category
 * @param {string} canonical  the page's OWN canonical, so the WebPage @id
 *                            agrees with the canonical tag. The filter
 *                            landing pages set this deliberately; deriving a
 *                            URL here instead would disagree with them.
 * @param {object} modelSeo   present only on model-scoped listings
 */
function sdCollectionCtx(res, category, canonical, modelSeo, landing) {
  const name = modelSeo ? modelSeo.label
             : landing  ? landing.h1
             : (category && category.name) || 'Collections';
  const trail = [
    { name: 'Home',        url: '/' },
    { name: 'Collections', url: '/collections' },
  ];

  /* As an INTERMEDIATE step the category is a level in the hierarchy, so the
     "- All" suffix is wrong there: "Bathroom Vanities- All > Farmhouse" says
     all-of-them and then a subset of them in the same breath. As the LEAF on
     the unfiltered page it stays whole, because that page really is the
     all-vanities page. Display only — the category name itself is untouched,
     and Rule 12 slugs are not involved. */
  const parentLabel = String((category && category.name) || 'Collections')
    .replace(/\s*[-–—]\s*All\s*$/i, '')
    .trim();
  if (modelSeo && category && category.slug) {
    trail.push({ name: parentLabel, url: `/collections/${category.slug}` });
    trail.push({ name: modelSeo.label });
  } else if (landing && landing.crumb && category && category.slug) {
    /* A filter landing page is a page in its own right - own title, H1, meta
       and self-canonical. The trail still said "Bathroom Vanities- All" while
       the H1 said "Farmhouse Bathroom Vanities", so the page contradicted
       itself on screen AND in the BreadcrumbList - which is what Google
       renders in place of the URL on the result line, on exactly the 27 URLs
       with the highest commercial intent.

       Same shape as the model branch above: category becomes a link, the
       filter takes the leaf. `crumb` is a SHORT label ("Farmhouse", `60"`),
       not the H1 - a leaf reading "60 Inch Bathroom Vanities" inside a trail
       that already says Bathroom Vanities reads as a stutter. */
    trail.push({ name: parentLabel, url: `/collections/${category.slug}` });
    trail.push({ name: landing.crumb });
  } else {
    trail.push({ name: (category && category.name) || 'Collections' });
  }
  return {
    url:         canonical || '/collections',
    name,
    description: (category && (category.meta_desc || category.description)) || '',
    settings:    res.locals.settings,
    trail,
  };
}

function buildPageWindow(page, pages) {
  if (pages <= 9) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  if (page > 4)          out.push(null);
  for (let i = Math.max(2, page - 2); i <= Math.min(pages - 1, page + 2); i++) out.push(i);
  if (page < pages - 3)  out.push(null);
  out.push(pages);
  return out;
}

/* ── /collections ────────────────────────────────────────────────── */
exports.index = async (req, res, next) => {
  try {
    const categories = await Category.findAll();
    res.render('pages/collections', {
      pageTitle: 'All Collections | BathroomVanitiesOutlet.com',
      metaDesc:  'Browse our full range of bathroom vanities, mirrors, faucets, lighting, and accessories.',
      categories,
    });
  } catch (err) { next(err); }
};

/* ── /collections/:slug ──────────────────────────────────────────── */
exports.show = async (req, res, next) => {
  try {
    const { slug } = req.params;

    // ── Virtual "sale" collection ──────────────────────────────────
    if (slug === 'sale') {
      /* ⚠️ THIS USED TO ADMIT THE ENTIRE CATALOGUE. The WHERE clause was
         `p.compare_price > p.price` — any discount at all — and measured
         live on 2026-10-21 that is 5,222 of 5,297 active products. A Sale
         page listing almost everything is not a sale page.

         The reason is that the discount is not BVO's. importJamesMartin-
         Feed.js:1063: `price` is James Martin's MAP, `compare_price` is
         their MSRP, and MAP = MSRP x 0.66 — so every JM product is 34% off
         by construction. The measured ceiling across the whole catalogue
         is 34.6%; nothing reaches 35%.

         So the threshold is set ABOVE ordinary pricing (default 37.5%).
         Nothing qualifies automatically, and the section fills only when
         something is genuinely marked down. An EMPTY deals section is the
         correct resting state, not a fault.

         Two ways in, deliberately:
           is_deal = 1   the owner ticked the box. Ignores the threshold.
           discount >= threshold   a real markdown, admitted automatically.

         The flag is not a nicety: with the threshold above the catalogue
         ceiling it is the only way to seed the section at all. */
      const _dealsRaw = ((res.locals.settings || {}).seo || {}).deals_min_discount_pct;

      /* The empty-is-not-zero trap, the range guard and the shipped
         default all live in src/config/saleRule.js now, so the sitemap
         uses the SAME threshold this page does. See that file's header
         for why Number('') === 0 made this wrong once already. */
      const dealsFrac = saleRule.fracFromSetting(_dealsRaw);

      const [saleRows] = await bvoPool.query(`
        SELECT p.id, p.slug, p.name, p.brand, p.price, p.compare_price,
               p.is_new, p.is_featured,
               /* The sale rule, from saleDiscount.COLUMNS — see the note in
                  Product.js on why this is not hand-listed. */
               ${saleDiscount.COLUMNS.map(c => `p.${c}`).join(', ')},
               /* product_type and width_in feed the sidebar facets. They are
                  selected, not separately queried: the qualifying set is
                  small and capped, so faceting it in JS costs one query
                  instead of four and avoids the cross-table text
                  comparisons Rule 14 warns about. */
               p.product_type, p.width_in,
               COALESCE(p.primary_image_url, pi.url) AS primary_image,
               (SELECT pi2.url FROM product_images pi2
                WHERE pi2.product_id = p.id
                ORDER BY pi2.sort_order ASC, pi2.id ASC
                LIMIT 1 OFFSET 1) AS hover_image,
               /* ⚠️ WITHOUT THIS JOIN EVERY DEAL READS "QTY: 0".
                  Found 2026-10-24 from a screenshot: the same Bristol SKUs
                  showed QTY: 0 on /collections/sale and QTY: 3-6 on the
                  model page. All 22 cards on the Deals page were affected.

                  It is the project's signature defect. qty lives in the
                  inventory table, not on products, so an unjoined
                  qty_on_hand is UNDEFINED, not an error — and
                  collection.ejs does parseInt(product.qty_on_hand || 0),
                  which turns undefined into a confident 0. The card then
                  also picks up product-card--no-stock. Nothing logged,
                  nothing threw: the page told shoppers that every
                  discounted product was out of stock.

                  WHY ONLY THIS QUERY. Every other product-card listing
                  goes through src/models/Product.js, which has joined
                  inventory all along. This branch hand-writes its own SQL
                  — the Rule 18 failure in its other form: not a test that
                  re-implements its subject, but a caller that does.
                  COALESCE to 0 matches modelHero.js so a product with no
                  inventory row reads as genuinely zero rather than blank. */
               COALESCE(inv.qty_on_hand, 0) AS qty_on_hand,
               'sale' AS badge
        FROM products p
        LEFT JOIN inventory inv ON inv.product_id = p.id
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE ${saleRule.SALE_WHERE}
        /* Hand-picked first: they are deliberate choices, so they lead.
           Then the existing order, unchanged. */
        /* ── BEST ABSOLUTE SAVINGS FIRST (owner, 2026-10-24) ──────────────
           Was: is_deal DESC, is_featured DESC, created_at DESC — which led
           the page with whatever happened to be newest, so 18 faucets sat
           above every vanity and the biggest discount on the site was below
           the fold.

           DOLLARS, NOT PERCENT, and that was the owner's explicit choice.
           It needs no category ranking to put vanities first: a vanity
           saving $1,000 outranks a faucet saving $50 on its own. The
           alternative considered and rejected was a hardcoded
           vanity-category-first rank, which would have needed the slug list
           ('bathroom-vanities', 'bathroom-vanities-with-tops',
           'bathroom-vanity-cabinets') hardcoded here — and note
           'bathroom-vanity-tops' is NOT a vanity, so any prefix match on
           'bathroom-vanit' would have silently promoted countertops. Sorting
           by money avoids inventing a taxonomy this query does not own.

           COALESCE IS LOAD-BEARING. compare_price is NULL on a hand-picked
           product that carries no markdown, and NULL - price is NULL, which
           MariaDB sorts as a value rather than erroring. COALESCE to price
           makes that an honest 0 saving instead.

           ⚠️ CONSEQUENCE, NAMED RATHER THAN HIDDEN: is_deal no longer leads.
           A hand-picked SKU with small or no markdown now sorts by its real
           saving, so it can land anywhere on the page. It is kept as the
           first tiebreak, so hand-picks still win among equal savings. If
           hand-picks must always lead again, move p.is_deal DESC back to
           the front of this clause — one line, no other change.

           p.id DESC last so the order is total: without a unique final key
           the pool order is undefined between full ties, and the facet
           counts and the 48-row page slice both read this array. */
        ORDER BY (COALESCE(p.compare_price, p.price) - p.price) DESC,
                 p.is_deal DESC, p.is_featured DESC, p.created_at DESC, p.id DESC
        /* ⚠️ 300, NOT 48, AND THE DIFFERENCE MATTERS NOW THAT FILTERS EXIST.
           This is the QUALIFYING POOL, not the page. It is faceted and
           filtered below, then paged at 48.

           At LIMIT 48 the facets would describe a truncated set: flag 60
           products and the Brand list would omit brands that genuinely
           qualify, and filtering would search 48 of 60. footer.ejs already
           recorded the 48-cap as a defect — "the 49th discounted product is
           unreachable" — and a filter over a truncated set turns that from
           a missing product into a wrong answer.

           300 is a ceiling, not a target: the page is hand-curated plus
           genuine markdowns, so the real figure is tens. It exists so one
           runaway markdown cannot pull the whole catalogue into memory. */
        LIMIT 300
      `, [dealsFrac]).catch(err => {
        /* Was `.catch(() => [[]])` — silent. The Sale page would render
           completely empty and look like a legitimately empty promotion
           rather than a broken query. */
        console.error('[collections] sale query FAILED:', err.code, err.sqlMessage || err.message);
        return [[]];
      });
      const pool = Array.isArray(saleRows[0]) ? saleRows[0] : saleRows;

      /* ⚠️ WITHOUT THIS THE MEGASALE TREATMENT CANNOT RENDER HERE.
         collection.ejs gates the "Extra N% off" block on `product._sale`,
         which saleDiscount.attach puts there — and attach is called in
         src/models/Product.js, which THIS BRANCH DOES NOT USE. The Deals
         page hand-writes its own SQL (the Rule 18 caller named in the
         comments above), so it selects saleDiscount.COLUMNS and then
         renders them as nothing.
         Survivable until 2026-12-18, because no row carried a sale rule.
         The moment the WS2 clause admits real markdowns, a marked-down SKU
         would sit on the page in the plain treatment — visually identical
         to a wide-MSRP-gap item, which is the exact confusion this
         workstream exists to remove. */
      saleDiscount.attach(pool);

      /* ── SIDEBAR FACETS ──────────────────────────────────────────────
         Brand, Type, Size and Price, on the owner's instruction
         (2026-10-21). The page carried Price Range alone before — not a
         decision, a placeholder untouched since the project began.

         The logic lives in src/utils/saleFacets.js so a gate can EXECUTE
         it rather than re-implement it. See that file's header for why the
         Product model cannot serve this page (category.id is null here)
         and for the Rule 10 rule each facet obeys. */
      /* The Elite Trade meter. Supplied ONLY for an approved trade
         account — collection.ejs guards on `typeof tradeMeter`, so retail
         visitors render nothing and the markup stays dormant exactly as
         it has since the banners shipped. */
      const _saleTier = await tierService.forRequest(req).catch(() => null);
      const tradeMeter = (_saleTier && _saleTier.meter) ? _saleTier.meter : undefined;

      const saleView = buildSaleView(pool, req.query);
      const products = saleView.products;

      /* ── CANONICAL AND noindex — ADDED WITH THE FACETS, NOT BEFORE ─────
         This branch previously passed NEITHER, which was survivable while
         the page had no filters: one URL, nothing to duplicate. The moment
         Brand/Type/Size exist, every combination is a distinct crawlable
         URL — ?brand=X, ?brand=X&size_in=30, and so on — and with no
         canonical they would all be independently indexable thin pages.
         That is the duplication §11 of VANITY_SIDEBAR_FILTERS.md and task
         #304 were written to prevent, and adding facets without this would
         have re-created it on a domain that ranks top-5.

         Both rules are COPIED from the grid path, not invented here:
         canonical is the clean collection URL, so filtered variants
         consolidate onto it, and noindex trips at two or more active
         filter groups exactly as line ~1255 does. */
      const _saleSiteUrl = require('../utils/siteUrl').base();
      const saleCanonical = `${_saleSiteUrl}/collections/sale`;
      const saleNoindex = saleView.activeGroups >= 2;

      return res.render('pages/collection', {
        sd,
        sdCtx: sdCollectionCtx(res, { slug: 'sale', name: 'Sale' }, '/collections/sale', null),
        pageTitle:    'Sale | BathroomVanitiesOutlet.com',
        metaDesc:     'Shop discounted bathroom vanities, mirrors, faucets and accessories.',
        tradeMeter,
        canonicalUrl: saleCanonical,
        noindex:      saleNoindex,
        category:     { id: null, slug: 'sale', name: 'Sale', description: 'Discounted products — limited time offers', meta_title: 'Sale', meta_desc: '' },
        isVanityCategory: false,
        products,
        /* `total` is the MATCHED count, not the page's length. The pager and
           the "N products" line both read it, so products.length would have
           read "48 products" on every full page regardless of the real
           total. */
        total: saleView.total,
        page: saleView.page, pages: saleView.pages, perPage: saleView.perPage,
        pageWindow: buildPageWindow(saleView.page, saleView.pages),
        sort: 'featured',
        /* Selected values. Brand renders FIRST here because
           isVanityCategory is false — VANITY_SIDEBAR_FILTERS.md §2: Brand
           is fifth on vanities and first everywhere else, and this page
           goes through the non-vanity call site at the top of
           collection.ejs. No fourth call site was added. */
        brands: saleView.brands,
        /* §11 trap 1: `productTypes` reads req.query.type, and the legacy
           Type group is what renders when a collection has no
           product_type attribute_definitions row. This one has none, so
           the legacy group is the right one — keying off anything else
           would promote nothing, silently. */
        productTypes: saleView.productTypes,
        activeSizes: saleView.activeSizes,
        attrFilters: {}, activeAttrFilters: {},
        rangeFilters: {},
        minPrice: saleView.minPrice,
        maxPrice: saleView.maxPrice,
        priceRange: saleView.priceRange,
        availableSizes: saleView.availableSizes,
        availableBrands: saleView.availableBrands,
        availableProductTypes: saleView.availableProductTypes,
        attributeDefs: [],
        availableAttrValues: {},
        hasActiveFilters: saleView.hasActiveFilters,
        // Primary color filter — not applicable on sale page
        colorFamiliesConfig: [],
        colorFamilyActive: [],
        colorExactActive: [],
        availFinishes: [],
        // Hardware finish filter — not applicable on sale page
        hwColorFamiliesConfig: [],
        hwColorFamilyActive: [],
        hwColorExactActive: [],
        availHardwareFinishes: [],
      });
    }

    // ── Regular category collection ────────────────────────────────

    // Fetch category first — needed to determine color context before param parsing
    const category = await Category.findBySlug(slug);
    if (!category) {
      return res.status(404).render('pages/404', { pageTitle: '404 | BathroomVanitiesOutlet.com' });
    }

    // ── Model-group display mode ──────────────────────────────────
    // Categories with display_mode = 'model-group' group products by model.
    // Uses SIZE_BUCKETS (Rule 10) and the same color-family infrastructure as
    // every other collection page. Products are sourced from bathroom-vanities
    // (not from the display category itself — see mgProductCatId below).
    if (category.display_mode === 'model-group') {
      // Products for model-group pages live in bathroom-vanities, not in the
      // display category (vanity-models). Look up the source category by slug
      // so we're not relying on a hardcoded ID. (Rule 12 — canonical slugs)
      const mgSourceCat    = await Category.findBySlug('bathroom-vanities');
      const mgProductCatId = mgSourceCat ? mgSourceCat.id : 1;

      /* ── MODEL CARD IDENTITY ────────────────────────────────────────
         A model card is identified by (model, brand) — NEVER by model
         alone. ER Vanities and James Martin Vanities both sell a
         "Bristol"; keying on model alone makes one overwrite the other,
         or worse, concatenates their finishes so a swatch click loads the
         other brand's photography.

         MOVED HERE 2026-09-05 from line ~355. It was declared below its
         first use once mgModelSinkMap started using it, which is a TDZ
         ReferenceError at runtime — and `node --check` does not catch it,
         because it is a scope error rather than a syntax error. Declared
         once, at the top of the block, so every map below can use it.

         The trap when applying this: the row must actually CARRY brand.
         If the query does not SELECT p.brand, r.brand is undefined, the
         key silently degrades to "Bristol||undefined", and the collision
         comes back looking exactly like it was never fixed.

         mk() is declared at module scope — see the note at the top. */

      const mgPage = Math.max(1, parseInt(req.query.page || '1', 10));

      // Active filter values — sizes are bucket labels (strings), not raw numbers
      const mgActiveSizes      = [].concat(req.query.size_in      || []).filter(Boolean);
      const mgActiveBrands     = [].concat(req.query.brand         || []).filter(Boolean);
      let   mgActiveTypes      = [].concat(req.query.type          || []).filter(Boolean);
      // Taxonomy overhaul 2026-07-31: auto-inject product_type filters for new SEO display
      // categories so they show only the correct sub-type without requiring a ?type= param.
      // Products physically live in bathroom-vanities; these slugs are routing/display only.
      const SLUG_DEFAULT_TYPES = {
        'bathroom-vanities-with-tops': ['Single Sink Vanity With Top', 'Double Sink Vanity With Top'],
        'bathroom-vanity-cabinets':    ['Single Sink Cabinet Only',    'Double Sink Cabinet Only'],
      };
      if (SLUG_DEFAULT_TYPES[slug] && mgActiveTypes.length === 0) {
        mgActiveTypes = SLUG_DEFAULT_TYPES[slug];
      }
      const mgColorFamilyParam = [].concat(req.query.color_family  || []).filter(Boolean);
      const mgColorExactParam  = [].concat(req.query.color_exact   || []).filter(Boolean);
      const mgMinPrice         = req.query.min_price ? parseFloat(req.query.min_price) : undefined;
      const mgMaxPrice         = req.query.max_price ? parseFloat(req.query.max_price) : undefined;

      // Color context — vanities use cabinet context for exact-color normalization
      // (same as isVanityCategory = true in the regular collection route)
      const mgExactFamilyKeys = new Set();
      mgColorExactParam.forEach(v => {
        const fam = normalize(v, 'cabinet') || normalize(v, 'metal');
        if (fam) mgExactFamilyKeys.add(fam);
      });
      const mgFamilyLevelKeys = mgColorFamilyParam.filter(f => !mgExactFamilyKeys.has(f));
      const mgHasColorFilter  = mgColorFamilyParam.length > 0 || mgColorExactParam.length > 0;

      const mgHasActiveFilters = !!(
        mgActiveSizes.length || mgActiveBrands.length || mgActiveTypes.length ||
        mgHasColorFilter || mgMinPrice != null || mgMaxPrice != null
      );

      // Filter option universe — all active products that have a model assigned.
      // No width_in constraint here so all colors (including gray products that
      // may lack a width) appear in the color filter options.
      // product_type + model included so we can detect Single/Double Sink configs per size bucket.
      const [mgOptRows] = await bvoPool.query(`
        SELECT DISTINCT p.model, p.width_in AS size_in, p.brand, p.color, p.color_family, p.product_type
        FROM products p
        WHERE p.is_active = 1 AND p.model IS NOT NULL AND p.category_id = ?
      `, [mgProductCatId]);

      // ── S/D size chip detection ───────────────────────────────────────────
      // For each size bucket, check whether BOTH Single Sink AND Double Sink
      // products exist. When both exist, emit "60S" and "60D" chips instead of
      // a single "60" chip so shoppers can filter by sink configuration.
      // Per-model map is also built here for use in the post-query size filter.
      const mgBktSinkPresent  = {}; // { '60': { S: true, D: true } }
      const mgModelSinkMap    = {}; // { modelName: { '60': { S: true, D: true } } }
      mgOptRows.forEach(r => {
        if (!r.size_in || r.size_in <= 0) return;
        const bkt = SIZE_BUCKETS.find(b => r.size_in >= b.min && r.size_in <= b.max);
        if (!bkt) return;
        const pt   = r.product_type || '';
        const sink = pt.includes('Single') ? 'S' : pt.includes('Double') ? 'D' : null;
        // Global (category-level) presence
        if (!mgBktSinkPresent[bkt.label]) mgBktSinkPresent[bkt.label] = {};
        mgBktSinkPresent[bkt.label][sink || 'none'] = true;
        /* Per-model presence (used when filtering mgModels by S/D chip).

           Keyed by mk(r) — (model, brand) — NOT by model alone. James
           Martin's Bristol has Double Sink widths that ER Vanities'
           Bristol does not, so a bare [r.model] let a 60D chip match the
           ER card on the strength of JM inventory that does not exist
           under that name. mgOptRows already SELECTs p.brand, so mk()
           resolves properly here — no query change needed. */
        if (r.model) {
          const k = mk(r);
          if (!mgModelSinkMap[k])             mgModelSinkMap[k] = {};
          if (!mgModelSinkMap[k][bkt.label])  mgModelSinkMap[k][bkt.label] = {};
          mgModelSinkMap[k][bkt.label][sink || 'none'] = true;
        }
      });

      // Emit chip labels: "60S" + "60D" when both configs exist, plain "60" otherwise.
      const mgAvailSizes = [];
      SIZE_BUCKETS.forEach(bkt => {
        const sinks = mgBktSinkPresent[bkt.label];
        if (!sinks) return; // no products in this bucket
        if (sinks['S'] && sinks['D']) {
          mgAvailSizes.push(bkt.label + 'S');
          mgAvailSizes.push(bkt.label + 'D');
        } else {
          mgAvailSizes.push(bkt.label);
        }
      });
      const mgAllBrands          = [...new Set(mgOptRows.map(r => r.brand).filter(Boolean))].sort();
      const mgAvailFinishes      = [...new Set(mgOptRows.map(r => r.color).filter(Boolean))].sort();
      // color_family keys directly — used as primary visibility signal so families
      // whose products have non-standard color strings still appear in the sidebar.
      const mgAvailColorFamilies = [...new Set(mgOptRows.map(r => r.color_family).filter(Boolean))];
      // Available product_types for the Configuration filter sidebar.
      // Scoped to SLUG_DEFAULT_TYPES[slug] when on a display category (bathroom-vanities-with-tops,
      // bathroom-vanity-cabinets) so cabinet types never appear on the with-tops page and vice versa.
      // On bathroom-vanities (all vanities) all types are shown.
      const mgRawAvailTypes      = [...new Set(mgOptRows.map(r => r.product_type).filter(Boolean))].sort();
      const mgAvailTypes         = SLUG_DEFAULT_TYPES[slug]
        ? mgRawAvailTypes.filter(t => SLUG_DEFAULT_TYPES[slug].includes(t))
        : mgRawAvailTypes;

      // Color families config — ALL families (cabinet + metallic-finish vanities).
      // Same pool as the regular vanity collection route. The template's
      // visibleFamilies check hides any family with no matching products.
      const mgColorFamiliesConfig = FAMILIES.map(fam => ({
        ...fam,
        isActive:    mgColorFamilyParam.includes(fam.key) || mgExactFamilyKeys.has(fam.key),
        isOpen:      mgColorFamilyParam.includes(fam.key) || mgExactFamilyKeys.has(fam.key),
        activeExact: mgColorExactParam.filter(e =>
          (normalize(e, 'cabinet') || normalize(e, 'metal')) === fam.key
        ),
      }));

      // Build model query — two-layer filter strategy:
      //
      //   WHERE:  row-level filters that narrow which PRODUCTS enter the GROUP BY.
      //           Only brand goes here; color does NOT — see HAVING note below.
      //
      //   HAVING: model-level filters that discard entire model groups after
      //           aggregation.  Color filtering belongs here so that:
      //             (a) one card per model/brand is produced (correct grouping), and
      //             (b) sizes_csv / price_from / price_to reflect the FULL model
      //                 range, not just the filtered color's variants.
      //
      let mgWhere        = 'p.is_active = 1 AND p.model IS NOT NULL AND p.category_id = ?';
      const mgWhereParams = [mgProductCatId];
      const mgHavingParts  = [];
      const mgHavingParams = [];

      if (mgActiveBrands.length) {
        mgWhere += ` AND p.brand IN (${mgActiveBrands.map(() => '?').join(',')})`;
        mgWhereParams.push(...mgActiveBrands);
      }

      // Product type → WHERE (model must contain at least one SKU of the selected type)
      if (mgActiveTypes.length) {
        mgWhere += ` AND p.product_type IN (${mgActiveTypes.map(() => '?').join(',')})`;
        mgWhereParams.push(...mgActiveTypes);
      }

      // Color → HAVING (keeps full model data, filters model groups not individual rows)
      //
      // Dual-match strategy: check BOTH p.color_family AND p.color against member
      // strings.  Products imported before color_family normalization was in place
      // may have color_family = NULL but a correct p.color value (e.g. 'Radiant Gold',
      // 'Matte Black').  Checking only color_family would silently miss them — the
      // swatch appears (via the template's p.color fallback) but filtering returns 0.
      if (mgHasColorFilter) {
        const colorHavingParts = [];

        if (mgFamilyLevelKeys.length) {
          // 1a. color_family key match (products with correctly normalized color_family)
          colorHavingParts.push(
            `SUM(CASE WHEN p.color_family IN (${mgFamilyLevelKeys.map(() => '?').join(',')}) THEN 1 ELSE 0 END) > 0`
          );
          mgHavingParams.push(...mgFamilyLevelKeys);

          // 1b. p.color member-string match (products where color_family is NULL but
          //     p.color is a known member of one of the selected families)
          const familyMembers = mgFamilyLevelKeys.flatMap(fk => {
            const fam = FAMILIES.find(f => f.key === fk);
            return fam ? fam.members : [];
          });
          if (familyMembers.length) {
            colorHavingParts.push(
              `SUM(CASE WHEN p.color IN (${familyMembers.map(() => '?').join(',')}) THEN 1 ELSE 0 END) > 0`
            );
            mgHavingParams.push(...familyMembers);
          }
        }

        if (mgColorExactParam.length) {
          colorHavingParts.push(
            `SUM(CASE WHEN p.color IN (${mgColorExactParam.map(() => '?').join(',')}) THEN 1 ELSE 0 END) > 0`
          );
          mgHavingParams.push(...mgColorExactParam);
        }

        if (colorHavingParts.length) {
          mgHavingParts.push(`(${colorHavingParts.join(' OR ')})`);
        }
      }

      // Price → HAVING (compare starting price against user's range)
      // MIN(price) is the model's entry price; filter models whose entry price is in range.
      if (mgMinPrice != null) {
        mgHavingParts.push('MIN(p.price) >= ?');
        mgHavingParams.push(mgMinPrice);
      }
      if (mgMaxPrice != null) {
        mgHavingParts.push('MIN(p.price) <= ?');
        mgHavingParams.push(mgMaxPrice);
      }

      const mgHavingClause = mgHavingParts.length
        ? `HAVING ${mgHavingParts.join(' AND ')}`
        : '';
      const mgAllParams = [...mgWhereParams, ...mgHavingParams];

      // Fetch models (one row per model/brand group)
      const [mgModelRows] = await bvoPool.query(`
        SELECT
          p.model,
          p.brand,
          MIN(p.price)                                     AS price_from,
          MAX(p.price)                                     AS price_to,
          MIN(p.compare_price)                             AS compare_price_from,
          GROUP_CONCAT(DISTINCT CAST(p.width_in AS UNSIGNED)
            ORDER BY p.width_in SEPARATOR ',')             AS sizes_csv,
          COALESCE(
            MIN(CASE WHEN p.primary_image_url IS NOT NULL THEN p.primary_image_url END),
            MIN(pi.url)
          )                                                AS image_url,
          MIN(CASE WHEN p.video_url IS NOT NULL THEN p.video_url END)
                                                           AS video_url,
          /* Collection-level national demand — the summed movement of
             every SKU in the model. Same measure the homepage uses, so
             "See All" opens on the same ranking the carousel showed
             rather than reshuffling into alphabetical order. */
          SUM(p.demand_score)                              AS model_demand
        FROM products p
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE ${mgWhere}
        GROUP BY p.model, p.brand
        ${mgHavingClause}
        /* Was ORDER BY p.brand, p.model — alphabetical, which buried the
           models that actually sell behind whatever starts with A.

           demand_score is INT UNSIGNED NOT NULL DEFAULT 0, so unscored
           models read 0 and sink to the bottom, where brand and name keep
           them in a stable, predictable order. */
        ORDER BY SUM(p.demand_score) DESC, p.brand, p.model
      `, mgAllParams);

      // Color × size image map — one image per model+color+size combination.
      // Drives synchronized image preview: swatch click respects active size,
      // size chip click respects active color. One query replaces the old
      // separate swatch-image and size-image queries.
      // KEYED BY MODEL **AND BRAND**, not model alone. The model query above
      // groups by (model, brand), so two brands that happen to share a model
      // name produce two separate cards — but until 2026-09-05 every map below
      // was keyed on model only, so the second brand's rows silently overwrote
      // the first's. ER Vanities Bristol and James Martin Bristol collided the
      // day ER Vanities loaded: the ER card rendered James Martin's
      // images.salsify.com photography, its swatches and its prices.
      //
      // mk(row) is the only key that may be used for these maps. A bare
      // [r.model] is the bug.
      //
      // mk() is declared at the top of this block (see the note there) —
      // mgModelSinkMap above needs it too, and a const cannot be used
      // before its declaration.

      const mgModelNames    = [...new Set(mgModelRows.map(r => r.model).filter(Boolean))];
      const mgModelBrands   = [...new Set(mgModelRows.map(r => r.brand).filter(Boolean))];
      const mgColorSizeMap  = {}; // [model||brand][color][size] = image_url
      const mgSizeImageMap  = {}; // [model||brand][size] = image_url (first-color fallback for chips)
      const mgSwatchMap     = {}; // [model||brand] = [{color, hex, border, image_url, sizeImages}]

      if (mgModelNames.length) {
        // Build mgCsRows WHERE dynamically so product_type filter applies when mgActiveTypes
        // is set (either by user ?type= param or by SLUG_DEFAULT_TYPES auto-injection above).
        // Without this, Cabinet Only model cards would still show Single/Double Sink swatches
        // when browsing bathroom-vanity-cabinets or filtering by type on bathroom-vanities.
        let   mgCsWhere    = `p.is_active = 1 AND p.category_id = ? AND p.model IN (${mgModelNames.map(() => '?').join(',')}) AND p.color IS NOT NULL`;
        const mgCsParams   = [mgProductCatId, ...mgModelNames];
        if (mgActiveTypes.length) {
          mgCsWhere += ` AND p.product_type IN (${mgActiveTypes.map(() => '?').join(',')})`;
          mgCsParams.push(...mgActiveTypes);
        }
        // Scope to the brands actually on this page. Derived from mgModelRows,
        // NOT from mgActiveBrands — the ?brand= param is empty on the unfiltered
        // page, and that is exactly the page where both Bristols appear.
        if (mgModelBrands.length) {
          mgCsWhere += ` AND p.brand IN (${mgModelBrands.map(() => '?').join(',')})`;
          mgCsParams.push(...mgModelBrands);
        }
        const [mgCsRows] = await bvoPool.query(`
          SELECT p.model, p.brand, p.color, p.color_family, p.width_in AS size_in,
            COALESCE(
              MIN(CASE WHEN p.primary_image_url IS NOT NULL THEN p.primary_image_url END),
              MIN(pi.url)
            ) AS image_url,
            MIN(p.price) AS price
          FROM products p
          LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
          WHERE ${mgCsWhere}
          GROUP BY p.model, p.brand, p.color, p.color_family, p.width_in
          ORDER BY p.brand, p.model, p.color, p.width_in
        `, mgCsParams);

        const mgColorSizePriceMap = {}; // [model||brand][color][bucketKey] = min price
        const mgSizePriceMap      = {}; // [model||brand][bucketKey] = min price across all colors

        // Build color×size map and derive the downstream maps from it
        for (const r of mgCsRows) {
          const k       = mk(r);
          const sizeKey = r.size_in != null ? Math.round(Number(r.size_in)) : null;

          // Resolve raw width → bucket key for price and image maps
          const bkt       = sizeKey ? SIZE_BUCKETS.find(b => sizeKey >= b.min && sizeKey <= b.max) : null;
          const bucketKey = bkt ? (parseInt(bkt.label, 10) || 0) : 0;

          // color × size image map
          if (!mgColorSizeMap[k]) mgColorSizeMap[k] = {};
          if (!mgColorSizeMap[k][r.color]) mgColorSizeMap[k][r.color] = {};
          if (sizeKey > 0 && r.image_url) {
            mgColorSizeMap[k][r.color][sizeKey] = r.image_url;
          }

          // size fallback image map (first-seen color wins for each size)
          if (sizeKey > 0 && r.image_url) {
            if (!mgSizeImageMap[k]) mgSizeImageMap[k] = {};
            if (!mgSizeImageMap[k][sizeKey]) {
              mgSizeImageMap[k][sizeKey] = r.image_url;
            }
          }

          // color × size price map (keep minimum price per bucket)
          if (bucketKey > 0 && r.price != null) {
            if (!mgColorSizePriceMap[k])               mgColorSizePriceMap[k] = {};
            if (!mgColorSizePriceMap[k][r.color])      mgColorSizePriceMap[k][r.color] = {};
            const curCP = mgColorSizePriceMap[k][r.color][bucketKey];
            if (curCP == null || r.price < curCP) mgColorSizePriceMap[k][r.color][bucketKey] = r.price;

            // size-level min price (across all colors)
            if (!mgSizePriceMap[k]) mgSizePriceMap[k] = {};
            const curSP = mgSizePriceMap[k][bucketKey];
            if (curSP == null || r.price < curSP) mgSizePriceMap[k][bucketKey] = r.price;
          }
        }

        // Build swatch list (one entry per model+brand+color, preserving order)
        // Includes per-color size image map AND per-color size price map for JS price updates.
        const seenSwatchKey = new Set();
        for (const r of mgCsRows) {
          const k   = mk(r);
          const key = `${k}||${r.color}`;
          if (seenSwatchKey.has(key)) continue;
          seenSwatchKey.add(key);
          if (!mgSwatchMap[k]) mgSwatchMap[k] = [];
          const swatchFamilyKey = r.color_family || normalize(r.color, 'all') || '';
          const colorImgRow = mgCsRows.find(x => mk(x) === k && x.color === r.color && x.image_url);
          mgSwatchMap[k].push({
            color:        r.color,
            color_family: r.color_family,
            hex:          FAMILY_HEX[swatchFamilyKey]              || '#ccc',
            border:       FAMILY_HEX[swatchFamilyKey + '_border']  || '#aaa',
            image_url:    colorImgRow ? colorImgRow.image_url : null,
            sizeImages:   mgColorSizeMap[k][r.color]        || {},
            sizePrices:   mgColorSizePriceMap[k]?.[r.color] || {},
          });
        }

        // Expose size-level price map for hydration below
        mgModelRows.forEach(r => { r._sizePriceMap = mgSizePriceMap[mk(r)] || {}; });
      }

      // Hydrate model rows with parsed sizes + sizeImages + finishes arrays
      /* ── Which product each card leads with ──────────────────────────
         Same rule as the homepage carousel (src/utils/modelHero.js): a
         hand-picked model_groups.default_sku if there is one, otherwise
         the best-selling variant nationally.

         model_groups is read here purely for the overrides. Skipping it
         would mean a hero pinned by hand shows on the homepage but not on
         "See All" — the two views disagreeing about the same card, which
         is the exact failure the shared helper exists to prevent. */
      const mgHeroOverrides = {};
      try {
        const [mgDefRows] = await bvoPool.query(
          `SELECT model_name, brand, default_sku FROM model_groups WHERE default_sku IS NOT NULL AND default_sku <> ''`
        );
        for (const d of mgDefRows) {
          mgHeroOverrides[mk({ model: d.model_name, brand: d.brand })] = d.default_sku;
        }
      } catch (err) {
        // Column or table absent — heroes fall back to demand ranking.
        console.warn('[collections] default_sku overrides unavailable:', err.message);
      }

      /* ── THE SCOPE. Read src/utils/modelScope.js before changing it. ──
         CATEGORY is the load-bearing half and the half that was missing.
         Until 2026-09-29 this call passed only mgActiveTypes, and on
         /collections/vanity-models that array is empty — so the hero was
         ranked across the ENTIRE catalogue. The Bristol card led with a
         mirror sitting correctly in the mirrors category, at $388, over a
         model whose real range here is $1,608-$4,237.

         vanity-models deliberately gets NO type list: mirrors and storage
         cabinets live in their own categories, so the category alone is
         sufficient, and a second list of types to keep in sync is how
         SLUG_DEFAULT_TYPES-shaped drift starts. */
      const mgScope = createScope({
        categoryId:   mgProductCatId,
        productTypes: mgActiveTypes,
        label:        `collections/${slug}`,
      });
      const mgHeroes = await fetchModelHeroes(bvoPool, mgModelRows, mgHeroOverrides, mgScope);

      let mgModels = mgModelRows.map(r => {
        const _hero  = heroFields(mgHeroes[mk(r)]);
        const _finis = mgSwatchMap[mk(r)] || [];
        return {
        ...r,
        ..._hero,
        /* Corner badge, same rule as the homepage. Material and stock come
           from the hero because that is the product on the card. */
        cardBadge: pickBadge({
          key:         mk(r),
          onSale:      !!(r.compare_price_from && r.price_from && r.compare_price_from > r.price_from),
          qty:         _hero.heroQty,
          colorCount:  _finis.length,
          material:    _hero.heroMaterial,
          demandScore: Number(r.model_demand) || 0,
        }),
        sizes:      r.sizes_csv
          ? [...new Map(
              r.sizes_csv.split(',').map(Number).filter(Boolean)
                .map(rawSize => {
                  const bucket = SIZE_BUCKETS.find(b => rawSize >= b.min && rawSize <= b.max);
                  if (!bucket) return null;
                  const key = parseInt(bucket.label, 10) || 0;
                  // priceFrom = min price across all colors for this size bucket
                  const priceFrom = r._sizePriceMap?.[key] ?? null;
                  return key ? [key, { label: bucket.label, key, priceFrom }] : null;
                })
                .filter(Boolean)
            ).values()]
          : [],
        sizeImages: mgSizeImageMap[mk(r)] || {},
        finishes:   _finis,
        };
      });

      // Size bucket filter — post-query because sizes live per-product not per-model
      // Rule 10: compare against SIZE_BUCKETS ranges, not raw widths (±2" approximation)
      // Handles plain labels ("60") and S/D chip labels ("60S", "60D").
      if (mgActiveSizes.length) {
        // Parse each chip label into { bucketLabel, sink }
        const parsedChips = mgActiveSizes.map(chip => {
          if (chip.endsWith('S')) return { bucketLabel: chip.slice(0, -1), sink: 'S' };
          if (chip.endsWith('D')) return { bucketLabel: chip.slice(0, -1), sink: 'D' };
          return { bucketLabel: chip, sink: null };
        });
        mgModels = mgModels.filter(m =>
          parsedChips.some(({ bucketLabel, sink }) => {
            const bucket = SIZE_BUCKETS.find(b => b.label === bucketLabel);
            if (!bucket) return false;
            // Must have the right width in sizes_csv
            if (!m.sizes.some(ms => ms >= bucket.min && ms <= bucket.max)) return false;
            // If no sink filter, width match is sufficient
            if (!sink) return true;
            // Check per-model sink map so "60S" only matches models with Single Sink 60".
            // mk(m) — the card row carries brand (mgModelRows SELECTs p.brand),
            // so this reads the same (model, brand) key the map was written with.
            const sinkMap = mgModelSinkMap[mk(m)];
            return sinkMap && sinkMap[bucketLabel] && sinkMap[bucketLabel][sink];
          })
        );
      }

      const mgAllPrices = mgModelRows.map(r => r.price_from).filter(Boolean);
      const mgPriceMin  = mgAllPrices.length ? Math.min(...mgAllPrices) : 0;
      const mgPriceMax  = mgAllPrices.length ? Math.max(...mgAllPrices) : 9999;

      const mgTotal  = mgModels.length;
      const mgPages  = Math.ceil(mgTotal / MODELS_PER_PAGE) || 1;
      const mgOffset = (mgPage - 1) * MODELS_PER_PAGE;
      const mgPaged  = mgModels.slice(mgOffset, mgOffset + MODELS_PER_PAGE);

      const mgSiteUrl      = require('../utils/siteUrl').base();
      const mgCanonicalUrl = `${mgSiteUrl}/collections/${slug}`;
      const mgFilterCount  = (mgActiveSizes.length > 0 ? 1 : 0)
                           + (mgActiveBrands.length > 0 ? 1 : 0)
                           + (mgHasColorFilter ? 1 : 0)
                           + (mgMinPrice != null || mgMaxPrice != null ? 1 : 0);
      const mgNoindex = mgFilterCount >= 2;

      /* ── FILTER LANDING on the MODEL-GROUP path ───────────────────────
         Added 2026-12-28. This branch returns below, so the landing block
         further down the file never ran for a model-group collection —
         which is every page under bathroom-vanities-with-tops, including
         /sink/single and /sink/double, the two URLs carrying the largest
         terms in the keyword set (90,500 and 33,100 a month). They
         resolved 200 and rendered the PARENT's title and H1.

         Same helper as the product path, so the two cannot drift.

         THE CANDIDATE IS THE TYPE, AND ONLY THE TYPE. mgFilterCount above
         counts sizes, brands, color and price but NOT mgActiveTypes, so
         "exactly one filter group" here means: no other group active, and
         exactly one type. Reusing mgFilterCount rather than recomputing
         keeps this honest if that list ever changes.

         `total` is mgTotal — MODEL COLLECTIONS, not products. Deliberate,
         and documented in the helper: 28 model collections is not a thin
         page even though 28 products would be. */
      const mgLanding = filterLanding.resolve({
        slug,
        candidates: (mgFilterCount === 0 && mgActiveTypes.length === 1)
                      ? [['type', mgActiveTypes[0]]]
                      : [],
        total: mgTotal,
        minProducts: filterLanding.thresholdFrom(res),
      });

      /* Self-canonical to the clean path when promoted, exactly as the
         product path does. pathFor() is the same function the links are
         built with, so the canonical and the href cannot disagree; a value
         with no clean path falls back to the ?param= form rather than
         inventing a URL. */
      const mgEffectiveCanonical = mgLanding
        ? (() => {
            const p = pathFilters.pathFor(slug, mgLanding.param, mgLanding.value);
            return p ? `${mgSiteUrl}${p}`
                     : `${mgCanonicalUrl}?${mgLanding.param}=${encodeURIComponent(mgLanding.value)}`;
          })()
        : mgCanonicalUrl;

      return res.render('pages/collection', {
        sd,
        /* §2.4(ii) objection module. Threaded HERE and in the general
           path below. This branch returns 573 lines before that one, so
           anything added only there never runs for a model-group
           collection — the exact bug the sink pages hit on 2026-12-28.
           See objectionBlock.forRender's header. */
        objectionBlocks: objectionBlock.forRender(res, mgLanding),
        /* mgLanding threaded through all four, mirroring the product path.
           When null every value below is byte-identical to what this branch
           served before, which is the no-op guarantee for the other
           model-group collections. */
        sdCtx: sdCollectionCtx(res, category, mgEffectiveCanonical, null, mgLanding),
        pageTitle:    mgLanding
                        ? mgLanding.title
                        : `${category.meta_title || category.name} | BathroomVanitiesOutlet.com`,
        metaDesc:     mgLanding
                        ? mgLanding.meta
                        : (category.meta_desc || category.description || ''),
        canonicalUrl: mgEffectiveCanonical,
        noindex:      mgNoindex,
        landing:      mgLanding,
        category,
        displayMode:  'model-group',
        // Model data
        models:      mgPaged,
        total:       mgTotal,
        page:        mgPage,
        pages:       mgPages,
        perPage:     MODELS_PER_PAGE,
        pageWindow:  buildPageWindow(mgPage, mgPages),
        hasActiveFilters: mgHasActiveFilters,
        // Filter sidebar — model-group specific variable names exposed to template
        availableSizes:      mgAvailSizes,
        activeSizes:         mgActiveSizes,
        allBrands:           mgAllBrands,
        activeBrands:        mgActiveBrands,
        mgActiveTypes,       // product_type filter (e.g. ['Cabinet Only'])
        mgAvailTypes,        // all product_types present in this category
        colorFamiliesConfig: mgColorFamiliesConfig,
        colorFamilyActive:   mgColorFamilyParam,
        colorExactActive:    mgColorExactParam,
        availFinishes:       mgAvailFinishes,
        availColorFamilies:  mgAvailColorFamilies,
        // Price filter
        minPrice:    mgMinPrice,
        maxPrice:    mgMaxPrice,
        priceRange:  { min: mgPriceMin, max: mgPriceMax },
        // Stubs — satisfy template vars used by regular-collection blocks
        // (those blocks are guarded by displayMode !== 'model-group', but
        //  EJS will error if variables are undefined, so we stub them out)
        isVanityCategory:      true,
        products:              [],
        sort:                  'featured',
        brands:                mgActiveBrands,
        productTypes:          [],
        model:                 null,
        modelColorMap:         {},
        modelSizeMap:          {},
        attrFilters:           {},
        rangeFilters:          {},
        availableBrands:       mgAllBrands,
        // Model-group path has its own Configuration facet driven by
        // mgAvailTypes — it must not render the standard Type group too.
        availableProductTypes: [],
        attributeDefs:         [],
        availableAttrValues:   {},
        familyHex:             FAMILY_HEX,
        hwColorFamiliesConfig: [],
        hwColorFamilyActive:   [],
        hwColorExactActive:    [],
        availHardwareFinishes: [],
        savedProductIds:       new Set(),
      });
    }

    const isVanityCategory  = category.id === 1;
    // Tops (cat 7) also support size/width chips — same SIZE_BUCKETS mechanism
    // as vanities since width_in is stored on all JM products including tops.
    const isSizableCategory = isVanityCategory || category.id === 7;

    // ── Parse standard query params ──────────────────────────────
    const page         = Math.max(1, parseInt(req.query.page  || '1', 10));
    /* null (not 'featured') when the visitor has not chosen a sort, so the
       model can pick the default AFTER counting results: popularity on a
       long list, featured on a short one. An explicit ?sort= always wins.
       The effective value comes back on the result and is what the dropdown
       renders — see below. */
    const sort         = req.query.sort || null;
    const brands       = [].concat(req.query.brand        || []).filter(Boolean);
    const productTypes = [].concat(req.query.type         || []).filter(Boolean);

    // Auto-inject product_type defaults for select slugs on the regular (non-model-group)
    // collection path — mirrors SLUG_DEFAULT_TYPES on the model-group path (line ~126).
    // bathroom-vanity-tops: Stone Tops only. Composite Tops are excluded from a la carte
    // browsing — they surface only as part of vanity+top combo product listings.
    const SLUG_DEFAULT_PRODUCT_TYPES = {
      'bathroom-vanity-tops': ['Stone Top'],
    };
    if (SLUG_DEFAULT_PRODUCT_TYPES[slug] && productTypes.length === 0) {
      productTypes.push(...SLUG_DEFAULT_PRODUCT_TYPES[slug]);
    }

    const model        = req.query.model || null;
    const minPrice     = req.query.min_price ? parseFloat(req.query.min_price) : undefined;
    const maxPrice     = req.query.max_price ? parseFloat(req.query.max_price) : undefined;

    // ── Primary color filter params ───────────────────────────────
    // Vanities: cabinet color (White, Navy, Walnut…)
    // All other categories: metallic finish (Chrome, Nickel, Bronze…)
    const colorFamilyParam = [].concat(req.query.color_family || []).filter(Boolean);
    const colorExactParam  = [].concat(req.query.color_exact  || []).filter(Boolean);

    // ── Hardware finish filter params (vanities only) ─────────────
    // Secondary color layer — cabinet pulls, handles, hardware
    const hwColorFamilyParam = [].concat(req.query.hw_color_family || []).filter(Boolean);
    const hwColorExactParam  = [].concat(req.query.hw_color_exact  || []).filter(Boolean);

    // ── Context-aware normalization ───────────────────────────────
    // Vanities primary = cabinet context; all other categories = metal context
    const primaryColorContext = isVanityCategory ? 'cabinet' : 'metal';

    // Primary color — exact sub-chip mode detection
    const exactFamilyKeys = new Set();
    colorExactParam.forEach(v => {
      const fam = normalize(v, primaryColorContext);
      if (fam) exactFamilyKeys.add(fam);
    });
    const familyLevelKeys = colorFamilyParam.filter(f => !exactFamilyKeys.has(f));
    const hasColorFilter  = colorFamilyParam.length > 0 || colorExactParam.length > 0;

    // Hardware finish — always metal context
    const hwExactFamilyKeys = new Set();
    hwColorExactParam.forEach(v => {
      const fam = normalize(v, 'metal');
      if (fam) hwExactFamilyKeys.add(fam);
    });
    const hwFamilyLevelKeys = hwColorFamilyParam.filter(f => !hwExactFamilyKeys.has(f));
    const hasHwColorFilter  = hwColorFamilyParam.length > 0 || hwColorExactParam.length > 0;

    // ── Color family configs for view ─────────────────────────────
    // Primary: ALL families for vanities (cabinet paint + metallic-finish vanities
    // such as Radiant Gold, Matte Black, Brushed Nickel which are stored in
    // products.color and map to metal family keys).
    // Metal-only for faucets, lighting, accessories, storage — those are
    // genuinely metallic.
    // The template's visibleFamilies check gates display: a family only renders
    // if fam.members.some(m => availFinishesLower.includes(m)) — so metal families
    // with no vanity products stay hidden automatically. See Task #34-C.
    //
    // MIRRORS GET THE FULL POOL (2026-09-16). They were in the metal-only
    // branch, which is why the Frame Finish filter was useless: mirror frames
    // are painted and wood — Bright White, Honey Oak, Burnished Mahogany,
    // Whitewashed Walnut — and every one of those is a CABINET family that
    // mirrors never received. The sidebar offered seven metal swatches that
    // matched almost nothing, and no wood-framed mirror was filterable.
    //
    // Mirrors carry metal frames too (Champagne Brass, Brushed Nickel,
    // Radiant Gold), so the answer is the full pool, not a swap to cabinet.
    // visibleFamilies still hides any family with no matching products, so
    // this adds no empty swatches.
    const FULL_POOL_CATEGORIES = new Set(['bathroom-mirrors']);
    const primaryFamilyPool = (isVanityCategory || FULL_POOL_CATEGORIES.has(slug))
      ? FAMILIES                              // cabinet + metallic finishes
      : FAMILIES.filter(f => f.type === 'metal');

    const colorFamiliesConfig = primaryFamilyPool.map(fam => ({
      ...fam,
      isActive:    colorFamilyParam.includes(fam.key) || exactFamilyKeys.has(fam.key),
      isOpen:      colorFamilyParam.includes(fam.key) || exactFamilyKeys.has(fam.key),
      activeExact: colorExactParam.filter(e => normalize(e, primaryColorContext) === fam.key),
    }));

    // Hardware finish config — metallic families, vanities only
    const hwColorFamiliesConfig = isVanityCategory
      ? FAMILIES.filter(f => f.type === 'metal').map(fam => ({
          ...fam,
          isActive:    hwColorFamilyParam.includes(fam.key) || hwExactFamilyKeys.has(fam.key),
          isOpen:      hwColorFamilyParam.includes(fam.key) || hwExactFamilyKeys.has(fam.key),
          activeExact: hwColorExactParam.filter(e => normalize(e, 'metal') === fam.key),
        }))
      : [];

    // colorFilters → primary (products.color_family column)
    const colorFilters = {
      families: familyLevelKeys,
      exact:    colorExactParam,
    };

    // hwColorFilters → EAV-based hardware_finish filtering (vanities only)
    const hwColorFilters = {
      families: hwFamilyLevelKeys,
      exact:    hwColorExactParam,
    };

    // ── Load attribute defs + filter option values ────────────────
    const [
      attributeDefs,
      availableBrands,
      availableAttrValues,
      [finishRows],
      [hwFinishRows],
      [productTypeRows],
      [cfKeyRows],
      [cfAltRows],
    ] = await Promise.all([
      Category.getAttributeDefinitions(category.id),
      Category.getBrandsForCategory(category.id),
      Product.getAllAttributeValues(category.id),
      // Primary finish options — from products.color column (vendor color strings)
      bvoPool.query(
        'SELECT DISTINCT color FROM products WHERE category_id = ? AND is_active = 1 AND color IS NOT NULL ORDER BY color',
        [category.id]
      ),
      // Hardware finish options — from EAV (vanities only; empty for other categories)
      bvoPool.query(
        `SELECT DISTINCT pav.value_text
         FROM product_attribute_values pav
         JOIN products p ON p.id = pav.product_id
         WHERE p.category_id = ? AND pav.attr_key = 'hardware_finish'
           AND pav.value_text IS NOT NULL
         ORDER BY pav.value_text`,
        [category.id]
      ),
      // Type facet options — distinct product_type in this category.
      //
      // Deliberately scoped to the CATEGORY, not to the current result set.
      // If it were scoped to the filtered rows, selecting "Bathroom Faucets"
      // would leave Bathroom Faucets as the only option in the list and the
      // shopper could never switch to Kitchen — a filter that disables its
      // own alternatives is a dead end. Brand does the same thing for the
      // same reason (Category.getBrandsForCategory takes category.id only).
      bvoPool.query(
        `SELECT product_type, COUNT(*) AS n
           FROM products
          WHERE category_id = ? AND is_active = 1
            AND product_type IS NOT NULL AND product_type <> ''
          GROUP BY product_type
          ORDER BY n DESC, product_type ASC`,
        [category.id]
      ),
      /* Distinct color_family keys present in this category — primary swatch
         visibility signal. Using color_family directly (not fam.members) means
         admin-remapped colors like "Silver Oak → gray" cause the Gray swatch
         to appear even though "Silver Oak" is not in gray's static members.

         The UNION picks up dual-bucket products (Sam, 2026-09-16). A product's
         ADDITIONAL swatches live in EAV 'color_family_alt' — see DUAL_BUCKET
         in colorFamilies.js. Reading only the column would hide any swatch
         whose products all reach it as an alt: on the mirrors page the eight
         Champagne Brass mirrors are primarily Gold, so Cream would never
         appear and the bleed Sam asked for would be unreachable. The filter
         would exist, match rows, and have no way to be clicked. */
      bvoPool.query(
        'SELECT DISTINCT color_family FROM products WHERE category_id = ? AND is_active = 1 AND color_family IS NOT NULL',
        [category.id]
      ),
      /* Alt families as a SEPARATE query, merged in JS below.
         ⚠ DO NOT "tidy" these two back into one UNION. That is what was here
         on 2026-09-16 and it took every collection page down with
         "Illegal mix of collations for operation 'UNION'":
         products.color_family and product_attribute_values.value_text are
         declared with different collations, so MySQL refuses to combine them.
         Adding COLLATE would work but hard-codes a collation this code has no
         business knowing. Two queries and a Set cannot have the problem at
         all, and the second one is an indexed lookup on a handful of rows. */
      bvoPool.query(
        `SELECT DISTINCT pav.value_text
           FROM product_attribute_values pav
           JOIN products p ON p.id = pav.product_id
          WHERE p.category_id = ? AND p.is_active = 1
            AND pav.attr_key = 'color_family_alt'
            AND pav.value_text IS NOT NULL`,
        [category.id]
      ),
    ]);
    // Type facet options. Hidden when a category has only one type — a filter
    // with a single choice that is already applied is noise, not a control.
    const availableProductTypes = productTypeRows.length > 1
      ? productTypeRows.map(r => ({ value: r.product_type, count: r.n }))
      : [];
    const availFinishes         = finishRows.map(r => r.color);
    const availHardwareFinishes = hwFinishRows.map(r => r.value_text);
    /* BVO family keys that actually have products in this category, and so
       get a clickable swatch. Two sources, merged here rather than in SQL:
       the primary column, plus the dual-bucket alt rows. See the queries
       above for why this is not a UNION. */
    const availColorFamilies    = [...new Set([
      ...cfKeyRows.map(r => r.color_family),
      ...cfAltRows.map(r => r.value_text),
    ])].filter(Boolean);

    // ── Parse dynamic attribute filters ──────────────────────────
    // ALL color_swatch attrs are handled by colorFilters / hwColorFilters above —
    // skip them here so they don't appear as checkbox/text filters.
    const attrFilters  = {};
    const rangeFilters = {};

    /* ── size_in: parsed unconditionally, NOT via attributeDefs ───────
       Size buckets used to be read inside the loop below, which meant the
       whole feature hung off one attribute_definitions row. With that row
       missing or inactive, ?size_in=36 was silently dropped: the grid did
       not filter, the checkbox did not render checked, and the group
       collapsed on every click. The sidebar chips have the same
       independence now (collection.ejs), so both halves agree.

       SIZE_BUCKETS, getAvailableWidths and the S/D suffixes are unchanged —
       this only decides whether the value is read at all.               */
    {
      const sizeVals = [].concat(req.query.size_in || []).filter(Boolean);
      if (sizeVals.length) attrFilters.size_in = sizeVals;
    }

    for (const def of attributeDefs) {
      if (def.attr_key === 'brand')           continue; // handled separately
      if (def.attr_key === 'size_in')         continue; // handled above, unconditionally
      if (def.filter_type === 'color_swatch') continue; // handled by color filter system

      if (def.filter_type === 'range') {
        {
          const lo = req.query[`${def.attr_key}_min`];
          const hi = req.query[`${def.attr_key}_max`];
          if (lo != null || hi != null) {
            rangeFilters[def.attr_key] = {
              min: lo != null ? parseFloat(lo) : undefined,
              max: hi != null ? parseFloat(hi) : undefined,
            };
          }
        }
      } else {
        const vals = [].concat(req.query[def.attr_key] || []).filter(Boolean);
        if (vals.length) attrFilters[def.attr_key] = vals;
      }
    }

    // ── Stone material filter — tops (category 7) ─────────────────
    // Passed as ?countertop_material=<val>; applied as an EAV filter via
    // Product.findByCategory() which handles arbitrary EAV attr keys.
    // Stone sample images (category_id=10) are fetched here for the sidebar
    // swatch grid, matched to products by name keyword overlap at render time.
    let stoneMaterialActive   = [];
    let stoneMaterialSwatches = [];
    if (category.id === 7) {
      stoneMaterialActive = [].concat(req.query.countertop_material || []).filter(Boolean);
      if (stoneMaterialActive.length) attrFilters['countertop_material'] = stoneMaterialActive;

      const [sampleRows] = await bvoPool.query(`
        SELECT p.name,
          COALESCE(
            (SELECT pi.url FROM product_images pi
             WHERE pi.product_id = p.id
             ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1),
            p.primary_image_url
          ) AS img_url
        FROM products p
        WHERE p.brand       = 'James Martin Vanities'
          AND p.category_id = 10
          AND p.name        LIKE 'Stone Sample -%'
          AND p.is_active   = 1
        ORDER BY p.name ASC
      `);
      stoneMaterialSwatches = sampleRows.map(r => ({
        material: r.name.replace(/^Stone Sample\s*-\s*/i, '').trim(),
        imgUrl:   r.img_url || null,
      }));
    }

    const mergedAttrFilters = { ...attrFilters };
    for (const [key, { min, max }] of Object.entries(rangeFilters)) {
      mergedAttrFilters[key] = [min, max];
    }

    const hasActiveFilters = !!(
      brands.length || productTypes.length ||
      Object.keys(attrFilters).length || Object.keys(rangeFilters).length ||
      minPrice != null || maxPrice != null ||
      hasColorFilter || hasHwColorFilter || model
    );

    // ── SEO ───────────────────────────────────────────────────────
    const siteUrl      = require('../utils/siteUrl').base();
    const canonicalUrl = `${siteUrl}/collections/${slug}`;

    const activeFilterGroupCount = [
      brands.length > 0,
      productTypes.length > 0,
      ...Object.keys(attrFilters).map(k => attrFilters[k].length > 0),
      Object.keys(rangeFilters).length > 0,
      minPrice != null || maxPrice != null,
      hasColorFilter,
      hasHwColorFilter,
    ].filter(Boolean).length;
    const noindex = activeFilterGroupCount >= 2;

    // ── Fetch products, price range, and available size buckets ──
    // getAvailableWidths runs the same filters as the main query but WITHOUT
    // the size_in condition — so the sidebar only shows sizes that have products
    // in the current filtered view (e.g. black vanities → only their sizes).
    const [result, priceRange, availableWidths] = await Promise.all([
      Product.findByCategory(category.id, {
        page, sort, brands, productTypes,
        attrFilters: mergedAttrFilters,
        colorFilters,
        hwColorFilters,
        minPrice, maxPrice,
        model,
        /* Accessories live in the bathroom-vanities category alongside the
           vanities and carry no product_type, so they surfaced in the
           shopping grid: at 25" wide, ten of the first twelve cards were
           Bellshire Drawer Units.

           Scoped to the vanity category, not applied globally — other
           categories may legitimately hold untyped products and this
           would hide them silently.

           KNOWN COST: console vanities (Auburn, Boston 20", Brooklyn) are
           untyped on purpose — importJamesMartinFeed.js leaves them NULL
           by design, see the comment at its product_type block — so this
           hides roughly 28 real vanities too. Typing the accessories
           properly is the fix that costs nothing; this is the immediate
           one. */
        requireProductType: isVanityCategory,
      }),
      Product.getPriceRange(category.id),
      isSizableCategory
        ? Product.getAvailableWidths(category.id, { brands, productTypes, colorFilters, hwColorFilters, minPrice, maxPrice, model,
            // Same scope as the listing above, or the sidebar offers
            // widths the grid cannot show.
            requireProductType: isVanityCategory })
        : Promise.resolve([]),
    ]);

    // Map raw width_in values → bucket labels; only populated buckets are passed to template
    const availableSizes = SIZE_BUCKETS
      .filter(b => availableWidths.some(w => w >= b.min && w <= b.max))
      .map(b => b.label);

    /* ── Model → color swatches map ──────────────────────────────────
       BRAND-SCOPED 2026-09-05. These three queries matched on p.model
       alone, so the ER Vanities Bristol card listed its own Natural White
       Ash swatch followed by James Martin's three — and clicking one of
       those loaded a James Martin image onto an ER card. modelColorMap
       PUSHES, which is why this instance concatenated rather than
       overwrote, and why it was the worst of the set.

       Matching is now on the (model, brand) PAIR via a row constructor:
         WHERE (p.model, p.brand) IN ((?,?),(?,?),...)

       Category scope was considered and deliberately NOT added. Brand
       scope is a bug fix; category scope is a behaviour change — a model
       spanning categories would silently lose swatches, and that loss
       looks identical to the bug being fixed here. Kept separate on
       purpose. */
    const pageModelPairs = [...new Map(
      result.products
        .filter(p => p.model)
        .map(p => [mk(p), [p.model, p.brand]])
    ).values()];
    // Flattened for the row-constructor placeholders: [m1,b1,m2,b2,...]
    const pageModelParams = pageModelPairs.flat();
    const pagePairSql     = pageModelPairs.map(() => '(?,?)').join(',');
    let modelColorMap = {};
    if (pageModelPairs.length) {
      const [mcRows] = await bvoPool.query(`
        SELECT
          p.model,
          p.brand,
          p.color,
          p.color_family,
          COALESCE(
            MIN(CASE WHEN p.primary_image_url IS NOT NULL THEN p.primary_image_url END),
            MIN(pi.url)
          ) AS image_url
        FROM products p
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE (p.model, p.brand) IN (${pagePairSql})
          AND p.color IS NOT NULL AND p.is_active = 1
        GROUP BY p.model, p.brand, p.color, p.color_family
        ORDER BY p.model, p.brand, p.color
      `, pageModelParams);
      for (const r of mcRows) {
        const k = mk(r);
        if (!modelColorMap[k]) modelColorMap[k] = [];
        const swatchFamilyKey = r.color_family || normalize(r.color, 'all') || '';
        modelColorMap[k].push({
          color:        r.color,
          color_family: r.color_family,
          hex:          FAMILY_HEX[swatchFamilyKey]              || '#ccc',
          border:       FAMILY_HEX[swatchFamilyKey + '_border']  || '#aaa',
          image_url:    r.image_url || null,
        });
      }
    }

    // ── Model → size list map (bucketed via SIZE_BUCKETS Rule 10) ───
    // Each entry is {label, key} — label is the display string ('30', '20-', '84+'),
    // key is the numeric value used as data-size and as the sizeImages dict key.
    let modelSizeMap = {};
    if (pageModelPairs.length) {
      const [msRows] = await bvoPool.query(`
        SELECT DISTINCT p.model, p.brand, CAST(p.width_in AS UNSIGNED) AS size_in
        FROM products p
        WHERE (p.model, p.brand) IN (${pagePairSql})
          AND p.is_active = 1 AND p.width_in IS NOT NULL AND p.width_in > 0
        ORDER BY p.model, p.brand, p.width_in
      `, pageModelParams);
      for (const r of msRows) {
        const bucket = SIZE_BUCKETS.find(b => r.size_in >= b.min && r.size_in <= b.max);
        if (!bucket) continue;
        const bKey = parseInt(bucket.label, 10) || 0;
        if (!bKey) continue;
        const k = mk(r);
        if (!modelSizeMap[k]) modelSizeMap[k] = [];
        if (!modelSizeMap[k].some(s => s.key === bKey))
          modelSizeMap[k].push({ label: bucket.label, key: bKey });
      }
    }

    // ── Model → color × size image map (product-card size chips) ────
    // Keys use the same numeric bucket key as modelSizeMap entries.
    // First image encountered for a bucket wins (ORDER BY width_in ensures smallest first).
    let modelColorSizeMap = {};
    let modelSizeImageMap = {};
    if (pageModelPairs.length) {
      const [mcSizeRows] = await bvoPool.query(`
        SELECT p.model, p.brand, p.color, CAST(p.width_in AS UNSIGNED) AS size_in,
          COALESCE(
            MIN(CASE WHEN p.primary_image_url IS NOT NULL THEN p.primary_image_url END),
            MIN(pi.url)
          ) AS image_url
        FROM products p
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE (p.model, p.brand) IN (${pagePairSql})
          AND p.color IS NOT NULL AND p.is_active = 1
          AND p.width_in IS NOT NULL AND p.width_in > 0
        GROUP BY p.model, p.brand, p.color, p.width_in
        ORDER BY p.model, p.brand, p.color, p.width_in
      `, pageModelParams);
      for (const r of mcSizeRows) {
        const rawSize = Math.round(Number(r.size_in));
        if (!rawSize || !r.image_url) continue;
        const bucket = SIZE_BUCKETS.find(b => rawSize >= b.min && rawSize <= b.max);
        if (!bucket) continue;
        const bKey = parseInt(bucket.label, 10) || 0;
        if (!bKey) continue;
        const k = mk(r);
        if (!modelColorSizeMap[k])           modelColorSizeMap[k] = {};
        if (!modelColorSizeMap[k][r.color])  modelColorSizeMap[k][r.color] = {};
        if (!modelColorSizeMap[k][r.color][bKey])  // first image per bucket wins
          modelColorSizeMap[k][r.color][bKey] = r.image_url;
        if (!modelSizeImageMap[k])            modelSizeImageMap[k] = {};
        if (!modelSizeImageMap[k][bKey])      modelSizeImageMap[k][bKey] = r.image_url;
      }
      // Attach per-bucket image dict to every swatch → emitted as data-size-images
      for (const mdl of Object.keys(modelColorMap)) {
        modelColorMap[mdl] = modelColorMap[mdl].map(sw => ({
          ...sw,
          sizeImages: (modelColorSizeMap[mdl] && modelColorSizeMap[mdl][sw.color]) || {},
        }));
      }
    }

    // Favorites
    const savedProductIds = req.session.customerId
      ? await Customer.getFavoriteIds(req.session.customerId)
      : new Set();

    /* ── FILTER LANDING PAGES ──────────────────────────────────────────
       Decided HERE, not in the SEO block above, for one reason: the SEO
       block runs BEFORE the products are fetched, so result.total does not
       exist yet and the threshold cannot be evaluated there.

       WHAT THIS CHANGES, and only this: when exactly one promotable filter
       is active, that filter has content written for it, and it clears the
       product threshold, the page stops canonicalising to the parent
       collection and starts canonicalising to itself, carrying its own
       title, meta description, H1 and intro.

       Everything else is untouched. Two or more active filter groups still
       set noindex (above). An unpromoted page is byte-identical to what it
       served before.

       WHY ONE FILTER ONLY. ?style=Farmhouse is a category a person
       searches for. ?style=Farmhouse&color_family=white is a combination
       nobody searches for and there are hundreds of them — indexing those
       is how faceted navigation floods an index with near-duplicates. The
       existing noindex rule already handles that case; this just declines
       to promote it. */
    const _landing = (() => {
      /* NO COLLECTION GATE HERE ANY MORE, 2026-10-06. It used to read
         `if (!isVanityCategory) return null;` because the content map was
         keyed by (param, value) alone and would otherwise have served
         vanity copy on bathroom-vanities-with-tops and
         bathroom-vanity-cabinets, which carry the same style/finish/size
         facets. The map is now keyed by COLLECTION first, so an unwritten
         collection returns null by itself and the gate is redundant —
         see the long note in src/config/filterLandingPages.js. */
      // Exactly one filter group, reusing the count computed in the SEO block.
      if (activeFilterGroupCount !== 1) return null;

      /* Build the candidate list from where each filter ACTUALLY lives.
         These three do not share a home, and assuming they did would mean
         a promotion that silently never fires:
           style   -> attrFilters.style      (via the generic attribute loop)
           size_in -> attrFilters.size_in    (parsed separately, see above)
           color  -> colorFamilyParam       (its own param, NOT attrFilters) */
      const candidates = [];
      if ((attrFilters.style   || []).length === 1) candidates.push(['style',   attrFilters.style[0]]);
      if ((attrFilters.size_in || []).length === 1) candidates.push(['size_in', attrFilters.size_in[0]]);
      if (colorFamilyParam.length === 1 && colorExactParam.length === 0) {
        candidates.push(['color_family', colorFamilyParam[0]]);
      }
      /* product_type — faucets and accessories. It belongs in attrFilters,
         NOT in the `productTypes` variable above, and the difference is not
         cosmetic. There are two Type groups in the sidebar and the view
         picks one: where product_type exists as an attribute def (faucets,
         accessories) the generic attribute loop renders it as
         name="product_type" and the legacy name="type" group is suppressed.
         `productTypes` reads req.query.type, so on a /product-type/ clean
         path it is EMPTY and keying off it would promote nothing, silently. */
      if ((attrFilters.product_type || []).length === 1) {
        candidates.push(['product_type', attrFilters.product_type[0]]);
      }
      /* type — the LEGACY product-type param, which is where the sink
         configuration on bathroom-vanities-with-tops actually lives.
         Added 2026-12-28.

         This is a fourth home, distinct from attrFilters.product_type
         above, and the distinction is the whole reason /sink/single and
         /sink/double rendered the parent's title for months: the sidebar
         picks ONE of the two Type groups, and on bathroom-vanities-with-tops
         there is no product_type attribute def, so the legacy name="type"
         group is the one that renders. pathToFilter rewrites
         /sink/single -> ?type=Single Sink Vanity With Top, which lands in
         `productTypes` (req.query.type) and nowhere else. The candidate
         list had no branch reading it, so lookup() was never called for
         these pages however much content was written for them.

         productTypes.length > 0 is already counted in
         activeFilterGroupCount above, so the !== 1 guard at the top of this
         block behaves correctly for these URLs with no change.

         Safe on every other collection: lookup() returns null for any
         (collection, param, value) with no copy written, which is every
         type value except the two sink configurations. */
      if (productTypes.length === 1) {
        candidates.push(['type', productTypes[0]]);
      }
      /* The decision itself now lives in src/utils/filterLanding.js so that
         the model-group branch (which returns at ~line 947, long before
         this) can make the same call. Extracted 2026-12-28 as a provable
         no-op for this path: same candidate rule, same lookup, same
         threshold source, same fallback. See that file's header for why the
         duplication alternative was rejected. */
      return filterLanding.resolve({
        slug,
        candidates,
        total: result.total,
        minProducts: filterLanding.thresholdFrom(res),
      });
    })();

    /* ── Model landing copy ───────────────────────────────────────────────
       The body copy for a model page, read from model_groups.description.

       Set ONLY when the page is narrowed to exactly one (model, brand)
       pair, which is what the clean paths /vanity-models/<brand>/<model>
       resolve to. On every other request this is null and the template
       renders exactly as it does today — a collection page with a model
       filter applied by hand is not a model landing page.

       KEYED ON THE PAIR, NEVER ON THE MODEL NAME ALONE. 'Bristol' exists
       under both James Martin Vanities and ER Vanities. A lookup on the
       name would serve one brand's copy on the other brand's page, and it
       would do it silently — the page would still render, just describing
       the wrong cabinet. This mirrors mk() at the top of this file.

       Read-only, one row, one table. No product query is touched. */
    const _modelCopy = await (async () => {
      if (!model || brands.length !== 1) return null;
      const [rows] = await bvoPool.query(
        `SELECT model_name, brand, description
           FROM model_groups
          WHERE model_name = ? AND brand = ?
            AND description IS NOT NULL AND description <> ''
          LIMIT 1`,
        [model, brands[0]]
      );
      return rows.length ? rows[0] : null;
    })();

    /* ── Retailer review figure for this model ────────────────────────────
       Plain text shown under the model copy: the collection's average
       rating at Home Depot and Ferguson, with the review count and the
       month it was last checked by hand. NOT our reviews.

       KEYED ON (model, brand), the same pair as _modelCopy above and for
       the same reason — 'Bristol' exists under both brands and the ER
       Vanities page must not inherit James Martin's 184 reviews.

       NOT derived from _modelCopy, deliberately. _modelCopy is null when
       model_groups.description is empty, and a missing description is no
       reason to drop a true, verified rating off the page. The two are
       independent facts about the same model.

       Reads jmv_review_pools / jmv_review_collections and applies the two
       publish rules, returning null for anything disqualified — switched
       off, too few reviews, retailers disagreeing, unparseable numbers — so
       there is no threshold logic here or in the template.

       ⚠️ AWAITED, AND IT NEVER THROWS. The service swallows its own errors
       and falls back to the previously-hardcoded figures, because a model
       page must not 500 over one sentence of social proof. A missing await
       here would hand the template a Promise, which is truthy, and the
       block would render with `undefined` where the rating belongs. */
    const _jmvReview = (model && brands.length === 1)
      ? await jmvReviewService.forModel(brands[0], model)
      : null;

    /* ── Model landing SEO ────────────────────────────────────────────────
       THE CANONICAL IS THE POINT OF THIS BLOCK.

       canonicalUrl above is `${siteUrl}/collections/${slug}` — the PARENT
       collection. Emitted on a model page that is an instruction to Google
       to index the parent INSTEAD of this URL. All 45 model pages were
       pointing at the same parent, so they were competing to be ignored:
       unique body copy behind a cross-canonical cannot rank, which would
       have made the descriptions decoration.

       Self-canonical to the CLEAN path, built by pathFilters.modelPath() —
       the same function the links are emitted with, so the canonical and
       the href cannot drift apart. If modelPath returns null the model is
       not in the lookup table, and this falls back to the old behaviour
       rather than inventing a URL that may 404.

       Title and H1 are `<Maker> <Model> Vanity` — SINGULAR, ending in the
       word the keyword uses.

       Until 2026-12-30 this was `<Brand> <Model>`, taking the brand as-is
       to avoid the "ER Vanities Bristol Vanities" stutter. That reads
       fine, but it put only the PLURAL on the page: "James Martin
       Vanities Brittany". Google tokenises "vanities" and "vanity"
       separately — the same rule that stops a negative keyword catching
       plurals — so every paid term we target ("james martin brittany
       vanity") was a partial title/H1 match on all 45 model pages, which
       correlates with a lower Ad Relevance and Landing Page Experience in
       the Quality Score Checker report.

       Stripping the brand's trailing "Vanities" first gives the singular
       without the stutter: "James Martin Brittany Vanity", which is also
       exactly the pinned ad headline (28 chars, inside the 30 limit).

       `label` is the single source for the H1, the <title>, the visible
       breadcrumb and the JSON-LD BreadcrumbList leaf, so they cannot
       drift apart. `phrase` is the same string with a lower-case "vanity"
       for use mid-sentence in the body H2.

       Falls back to the brand unchanged when stripping would leave
       nothing, so a brand named only "Vanities" cannot produce a label
       that opens with the model name. */
    const _modelSeo = _modelCopy ? (() => {
      const maker = String(_modelCopy.brand).replace(/\s*vanities\s*$/i, '').trim()
                 || String(_modelCopy.brand).trim();
      const label = `${maker} ${_modelCopy.model_name} Vanity`.replace(/\s+/g, ' ').trim();

      /* Meta description from the body copy. Collapsed to one line, cut at
         a word boundary, ellipsis appended. ~155 chars is where Google
         truncates; the floor stops a pathological cut producing a stub. */
      const flat = String(_modelCopy.description).replace(/\s+/g, ' ').trim();
      let meta = flat;
      if (meta.length > 155) {
        meta = meta.slice(0, 155);
        const cut = meta.lastIndexOf(' ');
        meta = meta.slice(0, cut > 120 ? cut : 155).replace(/[\s,;:.—-]+$/, '') + '…';
      }

      const p = pathFilters.modelPath(_modelCopy.model_name, _modelCopy.brand);
      return {
        label,
        phrase:    `${maker} ${_modelCopy.model_name} vanity`.replace(/\s+/g, ' ').trim(),
        title:     `${label} | BathroomVanitiesOutlet.com`,
        meta,
        canonical: p ? `${siteUrl}${p}` : null,
      };
    })() : null;

    /* Self-canonical when promoted. Must carry the query string — a
       canonical pointing at the bare collection is exactly the behaviour
       being overridden, and emitting one here would make the whole block a
       no-op that still looked wired.

       A model page wins over a filter landing page when both could apply.
       The two cannot usefully coexist: they would each want a different
       self-canonical, and silently picking one while rendering the other's
       copy is how a page ends up canonicalising somewhere it does not
       describe. Model is the more specific of the two, so it takes it. */
    const effectiveCanonical =
        (_modelSeo && _modelSeo.canonical) ? _modelSeo.canonical
      /* The CLEAN path, not ?param=. Until 2026-10-06 this emitted the
         query form, which filterToPath 301s straight back to the clean
         path the visitor is already on — so the page declared a canonical
         that redirected to itself, while the sitemap listed the clean
         path. pathFor() returns null for a value with no clean-path slug,
         and the ?param= form is still the right answer for those. */
      : _landing ? (() => {
          const cleanPath = pathFilters.pathFor(slug, _landing.param, _landing.value);
          return cleanPath
            ? `${siteUrl}${cleanPath}`   // siteUrl here is the base STRING, not the module
            : `${canonicalUrl}?${_landing.param}=${encodeURIComponent(_landing.value)}`;
        })()
      : canonicalUrl;

    res.render('pages/collection', {
      sd,
      sdCtx: sdCollectionCtx(res, category, effectiveCanonical, _modelSeo, _landing),
      pageTitle:    _modelSeo ? _modelSeo.title
                  : _landing  ? _landing.title
                              : `${category.meta_title || category.name} | BathroomVanitiesOutlet.com`,
      metaDesc:     _modelSeo ? _modelSeo.meta
                  : _landing  ? _landing.meta
                              : (category.meta_desc || category.description || ''),
      canonicalUrl: effectiveCanonical,
      landing:      _landing,
      objectionBlocks: objectionBlock.forRender(res, _landing),
      modelCopy:    _modelCopy,
      jmvReview:    _jmvReview,
      modelSeo:     _modelSeo,
      noindex,
      category,
      isVanityCategory,
      ...result,
      pageWindow: buildPageWindow(page, result.pages || 1),
      /* The EFFECTIVE sort, not the requested one. `sort` is null when the
         visitor did not choose, and the model resolves it after counting
         results. Spreading ...result already carries the resolved value, but
         this line used to be a bare `sort,` that overwrote it — leaving the
         dropdown reading "Featured" above a popularity-ordered page. */
      sort: result.sort || sort || 'featured',
      brands, productTypes,
      model,
      modelColorMap,
      modelSizeMap,
      modelSizeImageMap,
      availableSizes,   // size chip filter — populated buckets only (Rule 10)
      familyHex: FAMILY_HEX,
      attrFilters,
      rangeFilters,
      minPrice, maxPrice,
      priceRange,
      availableBrands,
      availableProductTypes,
      attributeDefs,
      availableAttrValues,
      hasActiveFilters,
      // Primary color filter (Cabinet Color for vanities; Finish for all others)
      colorFamiliesConfig,
      colorFamilyActive:   colorFamilyParam,
      colorExactActive:    colorExactParam,
      availFinishes,
      availColorFamilies,  // distinct color_family keys — primary swatch visibility signal
      // Hardware finish filter (vanities only — secondary color layer)
      hwColorFamiliesConfig,
      hwColorFamilyActive: hwColorFamilyParam,
      hwColorExactActive:  hwColorExactParam,
      availHardwareFinishes,
      // Favorites
      savedProductIds,
      // Stone material swatches — tops category (cat 7) only
      stoneMaterialSwatches,
      stoneMaterialActive,
    });
  } catch (err) { next(err); }
};
