'use strict';

const saleDiscount = require('../config/saleDiscount');
const Product   = require('../models/Product');
const Category  = require('../models/Category');
const Customer  = require('../models/Customer');
const { bvoPool } = require('../config/database');
const { FAMILIES } = require('../config/colorFamilies');
const sd          = require('../utils/structuredData');
const siteEvents  = require('../services/siteEvents');
const gaEvents    = require('../services/gaEvents');
/* The James Martin review figures, same source the collection pages use.
   forModel() does its own try/catch and returns null when the rules refuse
   the figure, so a bad read degrades to "no rating shown" rather than an
   error on the page that carries the revenue. */
const jmvReviewService = require('../services/jmvReviewService');
/* The shortened <h1>. A pure function, so the database keeps the real
   product name and nothing is migrated. See src/utils/displayTitle.js. */
const { displayTitle } = require('../utils/displayTitle');
const warrantyUtil     = require('../utils/warranty');

/* Four inline `.catch(() => [])` swallows lived in this file — product
   documents, product videos, and both "Complete the Look" mirror queries.
   All are supporting sections: on failure the page still renders and the
   section is simply absent, which is the right behaviour. What was wrong is
   that it happened in total silence, so a broken query and a product that
   genuinely has no videos were indistinguishable forever.
   See src/db/query.js. */
const { safeQuery } = require('../db/query')('products');

/* ── Taxonomy constants ─────────────────────────────────────────── */
const VANITY_CAT_ID  = 1;
const CABINET_TYPES  = ['Single Sink Cabinet Only', 'Double Sink Cabinet Only'];
const WITH_TOP_TYPES = ['Single Sink Vanity With Top', 'Double Sink Vanity With Top'];

/* ── Round width to nearest inch for bucketing ───────────────────
   Cabinet Only and With Top variants for the same nominal size can
   have slightly different width_in values (e.g. 47.9 vs 48.0).
   Rounding prevents duplicate size chips.                          */
const _rw = v => Math.round(parseFloat(v.width_in || 0));

/* ── Color family lookup map (built once at module load) ────────── */
const COLOR_FAMILY_MAP = {};
FAMILIES.forEach(f => { COLOR_FAMILY_MAP[f.key] = f; });

/* ── /products/:slug ────────────────────────────────────────────── */
exports.show = async (req, res, next) => {
  try {
    const product = await Product.findBySlug(req.params.slug);
    /* The PDP selects p.*, so the sale columns are already on the row;
       this turns them into the block the template renders. Done here
       rather than in the view — see the note on saleDiscount.attach. */
    if (product) saleDiscount.attach([product]);
    if (!product) return res.status(404).render('pages/404', { pageTitle: '404 | BathroomVanitiesOutlet.com' });

    // Resolve category (graceful — DB may be down)
    let category = null;
    if (product.category_id) {
      try {
        const [rows] = await bvoPool.query(
          'SELECT id, slug, name FROM categories WHERE id = ? LIMIT 1',
          [product.category_id]
        );
        if (rows[0]) category = rows[0];
      } catch {
        category = null;
      }
    }

    // Determine which parallel queries to run
    const isSuggestMirrors    = !!(product.model && product.category_id === VANITY_CAT_ID);
    const isVanityWithVariants = isSuggestMirrors && !!product.width_in && !!product.color_family;

    // All queries run in parallel
    const [related, docRows, videoRows, suggestedMirrors, allVariants] = await Promise.all([
      product.category_id
        ? Product.findRelated(product.category_id, product.id, 4)
        : Promise.resolve([]),
      safeQuery(
        'SELECT doc_type, url, label FROM product_documents WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
        [product.id]
      ),
      safeQuery(
        'SELECT url, title FROM product_videos WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
        [product.id]
      ),
      // Same-model mirrors for the "Complete the Look" strip
      isSuggestMirrors
        ? safeQuery(`
            SELECT p.id, p.slug, p.name, p.price, p.compare_price,
              COALESCE(
                p.primary_image_url,
                (SELECT pi.url FROM product_images pi
                 WHERE pi.product_id = p.id
                 ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
              ) AS primary_image
            FROM products p
            INNER JOIN categories c ON c.id = p.category_id
            WHERE p.brand     = 'James Martin Vanities'
              AND p.model     = ?
              AND c.slug      = 'bathroom-mirrors'
              AND p.is_active = 1
            ORDER BY p.price ASC
            LIMIT 4
          `, [product.model])
        : Promise.resolve([]),
      // All active variants of this model in the vanities category
      isVanityWithVariants
        ? safeQuery(`
            SELECT id, slug, name, product_type, width_in, color_family
            FROM products
            WHERE model = ? AND category_id = ? AND is_active = 1
            ORDER BY width_in ASC, color_family ASC, id ASC
          `, [product.model, VANITY_CAT_ID])
        : Promise.resolve([]),
    ]);

    // ── Build variant selector config ──────────────────────────────
    let variantConfig = null;
    if (isVanityWithVariants && allVariants.length > 0) {
      const { color_family: cf, product_type: pt, slug: currentSlug } = product;
      const isCabinetOnly = CABINET_TYPES.includes(pt);
      const productRW     = _rw(product);

      // Pre-compute rounded width on every variant (avoids re-parsing repeatedly)
      const enriched = allVariants.map(v => ({ ...v, _rw: _rw(v) }));

      // ── Size chips: unique rounded widths at same color ──────────
      const sameColor    = enriched.filter(v => v.color_family === cf);
      const uniqueWidths = [...new Set(sameColor.map(v => v._rw))].sort((a, b) => a - b);

      const sizeChips = uniqueWidths.map(ww => {
        const at = sameColor.filter(v => v._rw === ww);
        // Prefer Cabinet Only at each size so the chip lands on the base product
        let best = at.find(v => CABINET_TYPES.includes(v.product_type));
        if (!best) best = at[0];
        return best ? { width_in: ww, slug: best.slug, isSelected: ww === productRW } : null;
      }).filter(Boolean);

      // ── Color swatches: unique colors at same rounded width ──────
      const sameWidth    = enriched.filter(v => v._rw === productRW && v.color_family);
      const uniqueColors = [...new Set(sameWidth.map(v => v.color_family))].sort();

      const colorSwatches = uniqueColors.map(c => {
        const at = sameWidth.filter(v => v.color_family === c);
        // Prefer Cabinet Only so the swatch lands on the base product
        let best = at.find(v => CABINET_TYPES.includes(v.product_type));
        if (!best) best = at[0];
        return best ? { color_family: c, slug: best.slug, isSelected: c === cf } : null;
      }).filter(Boolean);

      // ── Stone top tiles: all With Top variants at current size+color
      //   Each tile shows the full product name so shoppers can
      //   distinguish combos that share the same stone material
      //   (e.g. "w/ charging station" vs without).
      const stoneTops = enriched
        .filter(v =>
          v._rw === productRW &&
          v.color_family === cf &&
          WITH_TOP_TYPES.includes(v.product_type)
        )
        .map(v => ({ ...v, isSelected: v.slug === currentSlug }));

      // ── Cabinet Only for "No Top" tile ───────────────────────────
      const cabinetOnly = enriched.find(v =>
        v._rw === productRW &&
        v.color_family === cf &&
        CABINET_TYPES.includes(v.product_type)
      );

      variantConfig = {
        sizeChips,
        colorSwatches,
        stoneTops,
        cabinetOnlySlug: cabinetOnly ? cabinetOnly.slug : null,
        isCabinetOnly,
        hasStoneOptions: stoneTops.length > 0,
        colorFamilyMap:  COLOR_FAMILY_MAP,
      };
    }

    // Savings badge
    if (!product.savings && product.compare_price && product.compare_price > product.price) {
      product.savings    = (product.compare_price - product.price).toFixed(2);
      product.savingsPct = Math.round((1 - product.price / product.compare_price) * 100);
    }

    /* ⚠️ VISUAL ONLY — THIS FIGURE MUST NEVER REACH STRUCTURED DATA.
       These are other retailers' reviews, not ours. Google requires review
       markup to describe reviews the site itself collected, and
       gates/gate_structured_data.js asserts no aggregateRating is emitted.
       It is passed to the view for display and nothing else. */
    const jmvReview = await jmvReviewService.forModel(product.brand, product.model);

    const siteUrl     = require('../utils/siteUrl').base();
    const canonicalUrl = `${siteUrl}/products/${product.slug}`;

    const isFavorited = req.session.customerId
      ? (await Customer.getFavoriteIds(req.session.customerId)).has(product.id)
      : false;

    /* view_item — the top of the funnel. Recorded before the render rather
       than from the browser so it survives ad-blockers, and so it counts the
       same way add_to_cart does; a funnel whose two steps are measured by
       different mechanisms compares nothing. Bots are flagged, not dropped,
       so "views with no adds" stays visible rather than silently shrinking
       the denominator. Not awaited - the page does not wait on analytics. */
    siteEvents.record(req, 'view_item', {
      product_id: product.id,
      qty:        1,
      value:      product.price,
    });
    /* The GA4 copy. Queued, not fired here - the layout flushes it during
       this same render, so it goes out on this page. */
    gaEvents.viewItem(req, product);

    res.render('pages/product', {
      pageTitle:    `${product.meta_title || product.name} | BathroomVanitiesOutlet.com`,
      metaDesc:     product.meta_desc || product.short_desc || '',
      canonicalUrl,
      noindex:      false,
      siteUrl,
      /* Read by the back-in-stock block to show its confirmation on the
         no-JS path, where /notify-me redirects back here with ?notified=1.
         Passed explicitly rather than added to res.locals: a global would
         expose req.query to every template on the site to serve one line
         on one of them. */
      query:        req.query || {},
      jmvReview,
      displayTitle,
      /* What we may say about this product's warranty, or null for say
         nothing. Resolved here rather than in the view so one function
         decides it for every surface — see src/utils/warranty.js for why the
         answer depends on product_type and not only on brand. */
      warranty:     warrantyUtil.forProduct(product),
      product,
      category,
      related,
      suggestedMirrors,
      productDocs:   docRows,
      productVideos: videoRows,
      isFavorited,
      variantConfig,
      /* ── Structured data ──────────────────────────────────────────
         ⚠️ THE MODULE IS PASSED IN, NOT A FINISHED STRING, and that is
         deliberate. Everything the Product and VideoObject nodes are
         built from - the image array, the in-stock flag, the YouTube id
         parsing - already lives in product.ejs. Rebuilding it here would
         mean maintaining the same derivations twice on the page that
         carries the revenue, which is exactly the duplication this whole
         module exists to remove.

         So the view assembles the graph and emits it. The pieces it is
         given are the shared ones: the organisation node depends on
         theme settings, which the view has no business reading.

         The breadcrumb mirrors the trail already rendered at the top of
         product.ejs - Home > <category> > <product> - and the category
         crumb is dropped when there is no category, exactly as the
         visible trail does. */
      sd,
      sdCtx: {
        url:         `/products/${product.slug}`,
        name:        product.name,
        description: product.meta_desc || product.short_desc || '',
        settings:    res.locals.settings,
        trail: [
          { name: 'Home', url: '/' },
          ...(category ? [{ name: category.name, url: `/collections/${category.slug}` }] : []),
          { name: product.name },
        ],
      },
    });
  } catch (err) { next(err); }
};
