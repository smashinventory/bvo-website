'use strict';

const { bvoPool } = require('../config/database');
const saleDiscount = require('../config/saleDiscount');
const { FAMILIES } = require('../config/colorFamilies');
/* Corner badge — same rule the homepage uses, so a product cannot claim
   one thing there and another on a collection page. */
const { pickBadge } = require('../utils/cardBadge');
/* Width → size-chip bucket key. Shared so a variant link is keyed the same
   way the chip that triggers it is. */
const { toBucket }  = require('../utils/modelHero');

const PER_PAGE = 24;

/* ═══════════════════════════════════════════════════════════════════════
   attachVariantLinks — make a product card's size and colour chips real

   A PRODUCT card is one SKU. Its chips used to swap the photo and nothing
   else: the price stayed on the original product and "View Details" still
   pointed at it, so clicking 72" showed a 72" picture above a 24" price
   and led to the 24" page.

   A MODEL card can legitimately switch variants in place, because it links
   to a filtered collection rather than a single product. A product card
   cannot — so its chips navigate instead.

   Each chip gets the slug of the sibling that differs in ONE dimension:
     size chip   → same colour, different width
     colour chip → same width, different colour
   Falling back to any variant of that size/colour when the exact pair
   does not exist, and to nothing at all when the model has no sibling —
   a chip with no destination is left inert rather than pointed somewhere
   arbitrary.
   ═══════════════════════════════════════════════════════════════════════ */
async function attachVariantLinks(rows) {
  const pairs = [...new Map(
    rows.filter(r => r.model && r.brand).map(r => [`${r.model}||${r.brand}`, [r.model, r.brand]])
  ).values()];
  if (!pairs.length) return;

  let siblings = [];
  try {
    const ph = pairs.map(() => '(?,?)').join(',');
    const [rowsOut] = await bvoPool.query(`
      /* id and compare_price added 2026-09-28 for the in-place colour
         swap on product cards. The card no longer navigates when a
         swatch is clicked, so it has to repaint the PRICE and retarget
         the links itself — otherwise it shows one colour's photo over
         another colour's price, which is the exact defect the old
         navigate-instead behaviour existed to avoid. */
      SELECT p.id, p.model, p.brand, p.slug, p.width_in, p.color,
             p.price, p.compare_price,
             /* The NAME carries the colour on this catalogue -- "Supply
                Elbow & Holder - PVD Satin Brass". Caught live: the photo
                and price swapped to Matte Black while the heading still
                said PVD Satin Brass. The title is part of the SKU. */
             p.name,
             /* Same COALESCE the listing itself uses. Reading
                primary_image_url alone made every sibling whose photo
                lives only in product_images look image-less, and an
                image-less colour falls back to navigating — the card
                would have kept the old behaviour for no real reason. */
             COALESCE(p.primary_image_url, pi.url) AS primary_image_url,
             i.qty_on_hand
      FROM products p
      LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
      LEFT JOIN inventory i       ON i.product_id  = p.id
      WHERE p.is_active = 1
        AND (p.model, p.brand) IN (${ph})
        AND p.slug IS NOT NULL
      ORDER BY p.width_in, p.price
    `, pairs.flat());
    siblings = rowsOut;
  } catch (err) {
    /* Non-fatal: chips keep their current behaviour rather than the
       listing failing over a navigation nicety. */
    console.warn('[Product.attachVariantLinks] failed:', err.message);
    return;
  }

  const byModel = {};
  for (const s of siblings) {
    const k = `${s.model}||${s.brand}`;
    (byModel[k] = byModel[k] || []).push(s);
  }

  for (const r of rows) {
    const list = byModel[`${r.model}||${r.brand}`] || [];
    if (!list.length) continue;

    const myBucket = r.width_in != null ? toBucket(Math.round(Number(r.width_in))) : null;
    const myKey    = myBucket ? myBucket.key : null;

    const sizeLinks = {};
    for (const s of list) {
      const b = s.width_in != null ? toBucket(Math.round(Number(s.width_in))) : null;
      if (!b) continue;
      // Prefer the same colour; only fill from another colour if nothing better.
      if (!sizeLinks[b.key] || (s.color === r.color && sizeLinks[b.key]._c !== r.color)) {
        sizeLinks[b.key] = { slug: s.slug, _c: s.color };
      }
    }

    const colorLinks = {};
    for (const s of list) {
      if (!s.color) continue;
      const b = s.width_in != null ? toBucket(Math.round(Number(s.width_in))) : null;
      const sameSize = myKey != null && b && b.key === myKey;
      // Prefer the same width; fall back to any width of that colour.
      if (!colorLinks[s.color] || (sameSize && !colorLinks[s.color]._same)) {
        colorLinks[s.color] = {
          slug: s.slug, _same: sameSize,
          /* Carried for the in-place colour swap (2026-09-28). The card
             repaints the price from these rather than navigating, so a
             colour with no price would silently show the PREVIOUS
             colour's figure — worse than navigating. The client treats
             a missing price as "cannot swap safely" and falls back to
             navigation for that one swatch. */
          id: s.id, price: s.price, compare_price: s.compare_price,
          image: s.primary_image_url || null,
          /* Cleaned the same way the listing cleans its own name, so a
             swap cannot introduce raw markup or entity noise the
             original row never showed. */
          name: s.name ? String(s.name).replace(/<[^>]*>/g, '')
                           .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
                       : null,
          /* The QTY line is part of the card. Leaving it on the previous
             colour's stock is the same class of lie as leaving the
             price there. */
          qty: s.qty_on_hand == null ? null : Number(s.qty_on_hand),
        };
      }
    }

    r.sizeLinks  = Object.fromEntries(Object.entries(sizeLinks ).map(([k, v]) => [k, v.slug]));
    r.colorLinks = Object.fromEntries(Object.entries(colorLinks).map(([k, v]) => [k, v.slug]));
    /* Full variant record per colour, alongside the slug-only map above.
       colorLinks is left untouched on purpose: several templates read it
       and widening its shape in place would change all of them at once
       for the benefit of one card. */
    r.colorVariants = Object.fromEntries(Object.entries(colorLinks).map(([k, v]) => [k, {
      slug: v.slug, id: v.id, price: v.price,
      compare_price: v.compare_price, image: v.image, qty: v.qty,
      name: v.name,
    }]));

    /* This product's OWN size-chip key, so the card can highlight the
       chip it actually is. The chips carry bucket keys and the size list
       has no min/max, so the template cannot work this out itself — it
       was falling back to "highlight the first chip", which rendered a
       36" product with 20" lit. */
    r.sizeKey = myKey;
  }
}

const Product = {

  /**
   * Products in a category with optional filters + pagination.
   * Returns { products, total, page, pages, perPage }
   *
   * @param {number}   categoryId
   * @param {object}   opts
   * @param {number}   opts.page
   * @param {string}   opts.sort
   * @param {string[]} opts.brands
   * @param {string[]} opts.productTypes   — product_type filter values
   * @param {object}   opts.attrFilters    — { [attr_key]: string[]|[min,max] } for EAV filters
   *                                         size_in values may include '84+' sentinel (>= 84")
   * @param {object}   opts.colorFilters   — { families: string[], exact: string[] }
   *                                         families: whole-family color_family IN (...)
   *                                         exact:    exact manufacturer names value_text IN (...)
   * @param {number}   [opts.minPrice]
   * @param {number}   [opts.maxPrice]
   */
  async findByCategory(categoryId, {
    page = 1, sort = 'featured',
    brands = [], productTypes = [], attrFilters = {},
    colorFilters = {}, hwColorFilters = {},
    minPrice, maxPrice,
    model = null,   // collection slug e.g. 'brookfield'; matched against product name
    /* Opt-in, default OFF. Only the vanity category passes it. Other
       categories may hold legitimately untyped products, and switching
       this on globally would hide them with nothing to show it had
       happened. */
    requireProductType = false,
  } = {}) {
    const offset = (page - 1) * PER_PAGE;

    try {
      const params = [categoryId];
      let where = 'p.category_id = ? AND p.is_active = 1';

      /* Accessories sit in the bathroom-vanities category with no
         product_type — drawer units, wall brackets, storage cabinets,
         door pulls — so they appeared in the shopping grid. At 25" wide,
         ten of the first twelve cards were Bellshire Drawer Units.

         This also hides the console vanities, which are untyped BY DESIGN
         (see the product_type block in importJamesMartinFeed.js). That is
         a real cost, ~28 products, accepted deliberately as the immediate
         fix. Typing the accessories is what removes the cost. */
      if (requireProductType) where += ' AND p.product_type IS NOT NULL';

      if (brands.length) {
        where += ` AND p.brand IN (${brands.map(() => '?').join(',')})`;
        params.push(...brands);
      }
      if (productTypes.length) {
        where += ` AND p.product_type IN (${productTypes.map(() => '?').join(',')})`;
        params.push(...productTypes);
      }
      if (minPrice != null) { where += ' AND p.price >= ?'; params.push(minPrice); }
      if (maxPrice != null) { where += ' AND p.price <= ?'; params.push(maxPrice); }
      if (model) {
        // Filter by products.model column (exact match, case-insensitive).
        // Previously used LIKE on p.name — replaced now that products.model is populated.
        where += ' AND LOWER(p.model) = LOWER(?)';
        params.push(model.replace(/-/g, ' '));
      }

      // ── EAV attribute filters — one EXISTS subquery per active attribute ──
      const attrKeys = Object.keys(attrFilters).filter(k => {
        const v = attrFilters[k];
        return Array.isArray(v) && v.length > 0 && v.some(x => x != null);
      });

      for (const key of attrKeys) {
        const vals = attrFilters[key];

        // product_type lives in products table, not EAV
        if (key === 'product_type') {
          where += ` AND p.product_type IN (${vals.map(() => '?').join(',')})`;
          params.push(...vals);
          continue;
        }

        // Range attrs are stored as [min, max]
        if (vals.length === 2 && !vals.includes('84+') &&
            (vals[0] == null || typeof vals[0] === 'number') &&
            (vals[1] == null || typeof vals[1] === 'number')) {
          const [lo, hi] = vals;
          let numCond = '';
          const numParams = [];
          if (lo != null) { numCond += 'pav.value_num >= ?'; numParams.push(lo); }
          if (hi != null) { numCond += (numCond ? ' AND ' : '') + 'pav.value_num <= ?'; numParams.push(hi); }
          if (!numCond) continue;
          where += `
          AND EXISTS (
            SELECT 1 FROM product_attribute_values pav
            WHERE pav.product_id = p.id AND pav.attr_key = ? AND ${numCond}
          )`;
          params.push(key, ...numParams);
          continue;
        }

        // size_in: filter on products.width_in — canonical source (Rule 8/10).
        // No EAV JOIN needed. Bucket boundaries mirror SIZE_BUCKETS in collectionsController.
        // '20-'  → width_in ≤ 22  (catches 16, 18, 20 with ±2" tolerance from above)
        // '84+'  → width_in ≥ 82  (catches 84, 96, 120+ with ±2" tolerance from below)
        // others → ±2" fuzzy window (e.g. '36' → 34–38", catches non-standard JM sizes)
        if (key === 'size_in') {
          const has20Minus = vals.includes('20-');
          const has84Plus  = vals.includes('84+');
          const midSizes   = vals.filter(v => v !== '20-' && v !== '84+').map(Number).filter(n => !isNaN(n));
          const orParts    = [];

          if (has20Minus) orParts.push('p.width_in <= 22');
          midSizes.forEach(sz => {
            orParts.push('p.width_in BETWEEN ? AND ?');
            params.push(sz - 2, sz + 2);
          });
          if (has84Plus) orParts.push('p.width_in >= 82');

          if (!orParts.length) continue;
          where += ` AND (${orParts.join(' OR ')})`;
          continue;
        }

        // countertop_material: material lives in the product NAME, not in EAV.
        // e.g. "36\" 3 CM Carrara White Marble w/ Sink" — filter with LIKE.
        // OR across all selected materials so multi-select works correctly.
        if (key === 'countertop_material') {
          const orParts = vals.map(() => 'p.name LIKE ?');
          where += ` AND (${orParts.join(' OR ')})`;
          params.push(...vals.map(v => `%${v}%`));
          continue;
        }

        // Default: text equality (checkbox, boolean, color_swatch)
        where += `
          AND EXISTS (
            SELECT 1 FROM product_attribute_values pav
            WHERE pav.product_id = p.id
              AND pav.attr_key = ?
              AND pav.value_text IN (${vals.map(() => '?').join(',')})
          )`;
        params.push(key, ...vals);
      }

      // ── Color family filter ──────────────────────────────────────────
      // Family-level: match products.color_family directly (no EAV JOIN needed).
      // Exact-level:  match products.color (brand name) for sub-chip dropdown.
      const cfFamilies = (colorFilters.families || []).filter(Boolean);
      const cfExact    = (colorFilters.exact    || []).filter(Boolean);

      if (cfFamilies.length || cfExact.length) {
        const orParts  = [];
        const cfParams = [];

        if (cfFamilies.length) {
          orParts.push(`p.color_family IN (${cfFamilies.map(() => '?').join(',')})`);
          cfParams.push(...cfFamilies);

          /* Dual-bucket colours — a product may surface under more than one
             swatch. products.color_family is its ONE primary (and its card
             swatch); EAV 'color_family_alt' rows carry any additional swatch
             it should also appear under. Written by the importer via
             colorFamilies.resolveBuckets() — see DUAL_BUCKET there for the
             list and the reasoning.

             Approved by Sam 2026-09-16: a Champagne Brass mirror is primarily
             Gold but also shows under Cream, because a shopper filtering Cream
             may well want it.

             OR, not a second AND — this widens the result set. Without it the
             alt rows exist and nothing reads them, which is the "written but
             never read" failure the settings-field rule warns about. */
          orParts.push(`EXISTS (
            SELECT 1 FROM product_attribute_values pav_cfa
            WHERE pav_cfa.product_id = p.id
              AND pav_cfa.attr_key = 'color_family_alt'
              AND pav_cfa.value_text IN (${cfFamilies.map(() => '?').join(',')})
          )`);
          cfParams.push(...cfFamilies);
        }
        if (cfExact.length) {
          orParts.push(`p.color IN (${cfExact.map(() => '?').join(',')})`);
          cfParams.push(...cfExact);
        }

        where += ` AND (${orParts.join(' OR ')})`;
        params.push(...cfParams);
      }

      // ── Hardware finish filter (vanities secondary colour layer) ─────────
      // EAV attr_key='hardware_finish', value_text.
      // Family-level: expand family keys → member strings for IN (...).
      // Exact-level:  direct vendor name match (sub-chip selection).
      const hwfFamilies = (hwColorFilters.families || []).filter(Boolean);
      const hwfExact    = (hwColorFilters.exact    || []).filter(Boolean);

      if (hwfFamilies.length || hwfExact.length) {
        const hwOrParts = [];
        const hwfParams = [];

        if (hwfFamilies.length) {
          const memberStrings = FAMILIES
            .filter(f => f.type === 'metal' && hwfFamilies.includes(f.key))
            .flatMap(f => f.members);
          if (memberStrings.length) {
            hwOrParts.push(`pav_hw.value_text IN (${memberStrings.map(() => '?').join(',')})`);
            hwfParams.push(...memberStrings);
          }
        }
        if (hwfExact.length) {
          hwOrParts.push(`pav_hw.value_text IN (${hwfExact.map(() => '?').join(',')})`);
          hwfParams.push(...hwfExact);
        }

        if (hwOrParts.length) {
          where += `
          AND EXISTS (
            SELECT 1 FROM product_attribute_values pav_hw
            WHERE pav_hw.product_id = p.id
              AND pav_hw.attr_key = 'hardware_finish'
              AND (${hwOrParts.join(' OR ')})
          )`;
          params.push(...hwfParams);
        }
      }

      /* PIN = sort_order as an explicit merchandising override.
         0 means "not pinned", and it is also the column default, so a
         plain ascending sort put all ~5,000 unset products ABOVE anything
         you deliberately set to 1 — the exact opposite of the intent.
         NULLIF turns 0 into NULL and COALESCE parks it at the back, so
         1, 2, 3 really are first, second, third and everything unset
         ranks automatically underneath.

         Applied to the merchandised sorts ONLY. If a shopper explicitly
         picks Price or Name, a pin must not silently override the sort
         they asked for. */
      const PIN = 'COALESCE(NULLIF(p.sort_order, 0), 999999) ASC';

      const orderMap = {
        featured:   `${PIN}, p.is_featured DESC, p.created_at DESC`,
        price_asc:  'p.price ASC',
        price_desc: 'p.price DESC',
        newest:     'p.created_at DESC',
        name_asc:   'p.name ASC',
        /* Popularity — JM warehouse depletion, written nightly by
           jmvMovementRollup.updateDemandScores(). Macro market demand, not
           BVO sales.

           The featured ordering is appended as the tiebreak, and that is
           load-bearing rather than tidy: most SKUs score 0 in a short
           window, and anything not James Martin has no signal at all. With
           the scores tied, the page must fall back to today's ordering
           rather than to whatever the storage engine happens to return. */
        popularity: `${PIN}, p.demand_score DESC, p.is_featured DESC, p.created_at DESC`,
      };

      const countParams = [...params];
      const [[{ total }]] = await bvoPool.query(
        `SELECT COUNT(*) AS total FROM products p WHERE ${where}`,
        countParams,
      );

      /* Resolve the effective sort AFTER the count, because the default
         depends on how many results there are.

         sort === null means the visitor did not choose one. On a long list,
         lead with what the market actually buys; on a short list, leave the
         curated featured order alone — reordering ten items by a signal most
         of them lack is noise, not insight.

         An explicit ?sort= always wins. The resolved value is returned so the
         dropdown can show what is actually in effect rather than a guess. */
      const POPULARITY_MIN_RESULTS = 10;
      const effectiveSort = sort
        || (total > POPULARITY_MIN_RESULTS ? 'popularity' : 'featured');
      const order = orderMap[effectiveSort] || orderMap.featured;

      const listParams = [...params, PER_PAGE, offset];
      const [products] = await bvoPool.query(`
        SELECT
          p.id, p.slug, p.name, p.brand, p.price, p.compare_price,
          p.is_new, p.is_featured, p.short_desc, p.product_type,
          p.model, p.color, p.color_family,
          /* Needed by attachVariantLinks: without it the card does not
             know its own size, so a colour chip could not prefer the
             sibling of the SAME width and would quietly send the shopper
             to a different size as well as a different colour. */
          p.width_in,
          p.video_url,
          /* ⚠️ FROM saleDiscount.COLUMNS, NEVER HAND-LISTED. Selecting four
             of the five leaves the window half-known — an absent
             sale_ends_at reads as "no bound" and an expired markdown would
             render forever on the card while the cart charged full price.
             The list is taken from the module so a future column cannot be
             forgotten here. */
          ${saleDiscount.COLUMNS.map(c => `p.${c}`).join(', ')},
          COALESCE(p.primary_image_url, pi.url) AS primary_image,
          (SELECT pi2.url FROM product_images pi2
           WHERE pi2.product_id = p.id
           ORDER BY pi2.sort_order ASC, pi2.id ASC
           LIMIT 1 OFFSET 1) AS hover_image,
          i.qty_on_hand,
          p.demand_score,
          /* Corner-badge inputs — see src/utils/cardBadge.js.

             Scalar subquery rather than a JOIN + MAX() on purpose: an
             aggregate here would force a GROUP BY onto this query, and
             getting that wrong collapses a whole listing to one row. A
             scalar subquery cannot fan out and needs no grouping. */
          (SELECT pav.value_text FROM product_attribute_values pav
            WHERE pav.product_id = p.id AND pav.attr_key = 'primary_material'
            LIMIT 1) AS primary_material,
          CASE
            WHEN p.compare_price IS NOT NULL AND p.compare_price > p.price THEN 'sale'
            WHEN p.is_new = 1                                               THEN 'new'
            WHEN p.is_featured = 1                                          THEN 'best'
            ELSE NULL
          END AS badge
        FROM products p
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        LEFT JOIN inventory i       ON i.product_id  = p.id
        WHERE ${where}
        ORDER BY ${order}
        LIMIT ? OFFSET ?
      `, listParams);

      // Strip HTML from plain-text fields; cast DECIMAL to number
      const clean = products.map(p => ({
        ...p,
        name:          p.name  ? p.name.replace(/<[^>]*>/g, '').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim() : p.name,
        brand:         p.brand ? p.brand.replace(/<[^>]*>/g, '').trim() : p.brand,
        price:         parseFloat(p.price) || 0,
        compare_price: p.compare_price != null ? parseFloat(p.compare_price) : null,

        /* Rotating corner badge. Every product in this catalogue is
           discounted, so the SQL CASE above resolved to 'sale' on
           essentially every card and the whole grid read SALE, SALE,
           SALE — while each card ALSO printed "Save $2,535" beside its
           price. Same rule as the homepage; see src/utils/cardBadge.js.

           colorCount is 0 here on purpose: finish swatches are assembled
           by the controller, not this query, so "Multiple Colors" is not
           claimable at this layer. It is a model-level idea anyway. */
        cardBadge: pickBadge({
          key:         String(p.sku || p.slug || p.id),
          isNew:       !!p.is_new,
          qty:         p.qty_on_hand,
          colorCount:  0,
          material:    p.primary_material,
          demandScore: Number(p.demand_score) || 0,
        }),
      }));

      /* ⚠️ AFTER the parseFloat pass, not before. MariaDB hands DECIMAL
         back as a STRING, and priceBlock's arithmetic on '1060.00' would
         work by coercion while its comparisons would not — msrp > regular
         is a string compare until these are real numbers. Attaching here
         means the sale block is computed from the same numbers the card
         prints. */
      saleDiscount.attach(clean);

      await attachVariantLinks(clean);

      // sort: what is ACTUALLY in effect, so the dropdown can show it rather
      // than displaying "Featured" over a popularity-ordered page.
      return {
        products: clean, total, page, perPage: PER_PAGE,
        pages: Math.ceil(total / PER_PAGE),
        sort: effectiveSort,
      };

    } catch (err) {
      /* Was a bare `catch {}` returning an empty result — a broken query and
         an empty category were indistinguishable, and the page rendered "no
         products" either way. Same class as the swallows removed from the
         controllers on 2026-09-02. */
      console.error('[Product.findByCategory] FAILED:',
                    err.code || '', err.sqlMessage || err.message);
      return { products: [], total: 0, page, perPage: PER_PAGE, pages: 0, sort: 'featured' };
    }
  },

  /**
   * Distinct attribute values for a given attr_key in a category.
   * Used to build dynamic filter option lists.
   * Returns { values: Array, type: 'text'|'num' }
   */
  async getAttributeValues(categoryId, attrKey) {
    try {
      const [rows] = await bvoPool.query(`
        SELECT DISTINCT pav.value_text, pav.value_num
        FROM product_attribute_values pav
        JOIN products p ON p.id = pav.product_id
        WHERE p.category_id = ? AND p.is_active = 1
          AND pav.attr_key = ?
        ORDER BY pav.value_text, pav.value_num
      `, [categoryId, attrKey]);

      const hasNum = rows.some(r => r.value_num != null);
      return {
        type: hasNum ? 'num' : 'text',
        values: rows.map(r => hasNum ? r.value_num : r.value_text).filter(v => v != null),
      };
    } catch {
      return { type: 'text', values: [] };
    }
  },

  /**
   * All distinct attribute values for a category, grouped by attr_key.
   * Returns { [attr_key]: string[] }
   * Used by the collection template to show only filter options that have
   * at least one matching product — prevents "dead" filter checkboxes.
   */
  async getAllAttributeValues(categoryId) {
    /* TWO QUERIES, MERGED IN JS — NOT A UNION. Fixed 2026-09-14.
     *
     * This was one query UNION-ing products.product_type with
     * product_attribute_values.value_text. Those two columns do not share a
     * collation, so MySQL answered every call with
     *
     *     #1271 Illegal mix of collations for operation 'UNION'
     *
     * and the catch below turned that into {}. The effect was that EVERY
     * checkbox attribute facet on EVERY category silently vanished —
     * Faucet Type, Configuration, Handle Type, Spout Style — while Brand,
     * Finish and the range filters carried on working because none of them
     * read this function. A sidebar missing four groups looks like a
     * merchandising decision, not a SQL error, which is why it survived.
     *
     * Deliberately NOT fixed by writing COLLATE into the query: that means
     * naming a collation, and naming the wrong one swaps this error for a
     * different one on a server nobody tests against. Two queries cannot
     * have a collation mismatch with each other at all.               */
    const result = {};

    /* product_type lives on products, not in the EAV table. */
    try {
      const [rows] = await bvoPool.query(
        `SELECT DISTINCT product_type AS val
           FROM products
          WHERE category_id = ? AND is_active = 1
            AND product_type IS NOT NULL AND product_type <> ''
          ORDER BY product_type`,
        [categoryId]);
      const vals = rows.map(r => r.val).filter(v => v != null).map(String);
      if (vals.length) result.product_type = vals;
    } catch (err) {
      console.error('[getAllAttributeValues] product_type query failed:', err.message);
    }

    /* Everything else is EAV. */
    try {
      const [rows] = await bvoPool.query(
        `SELECT pav.attr_key,
                COALESCE(pav.value_text, CAST(pav.value_num AS CHAR)) AS val
           FROM product_attribute_values pav
           JOIN products p ON p.id = pav.product_id
          WHERE p.category_id = ? AND p.is_active = 1
            AND (pav.value_text IS NOT NULL OR pav.value_num IS NOT NULL)
          GROUP BY pav.attr_key, val
          ORDER BY pav.attr_key, val`,
        [categoryId]);
      for (const row of rows) {
        if (row.val == null) continue;
        (result[row.attr_key] ||= []).push(String(row.val));
      }
    } catch (err) {
      console.error('[getAllAttributeValues] EAV query failed:', err.message);
    }

    /* Returning {} on failure is still the right behaviour — a collection
       page that renders without filters beats one that 500s. But it is now
       logged. The silent version hid a real error for months. */
    return result;
  },

  /**
   * Distinct product_types in a category (for "Product Type" filter group).
   * Returns string[]
   */
  async getProductTypesForCategory(categoryId) {
    try {
      const [rows] = await bvoPool.query(`
        SELECT DISTINCT product_type
        FROM products
        WHERE category_id = ? AND is_active = 1 AND product_type IS NOT NULL
        ORDER BY product_type
      `, [categoryId]);
      if (rows.length) return rows.map(r => r.product_type);
    } catch { /* fall through */ }

    return [];
  },

  /**
   * Full product detail by slug — includes images + attributes.
   */
  async findBySlug(slug) {
    try {
      const [rows] = await bvoPool.query(`
        SELECT
          p.*,
          i.qty_on_hand, i.allow_backorder,
          CASE
            WHEN p.compare_price IS NOT NULL AND p.compare_price > p.price THEN 'sale'
            WHEN p.is_new = 1 THEN 'new'
            WHEN p.is_featured = 1 THEN 'best'
            ELSE NULL
          END AS badge
        FROM products p
        LEFT JOIN inventory i ON i.product_id = p.id
        WHERE p.slug = ? AND p.is_active = 1
        LIMIT 1
      `, [slug]);

      if (!rows[0]) {
        return null;
      }
      const product = rows[0];

      const [images] = await bvoPool.query(`
        SELECT url, alt_text, sort_order, is_primary FROM product_images
        WHERE product_id = ? ORDER BY sort_order, is_primary DESC
      `, [product.id]);

      const [attrs] = await bvoPool.query(`
        SELECT pav.attr_key, COALESCE(ad.display_name, pav.attr_key) AS display_name,
               pav.value_text, pav.value_num
        FROM product_attribute_values pav
        LEFT JOIN attribute_definitions ad ON ad.attr_key = pav.attr_key
        WHERE pav.product_id = ?
        ORDER BY COALESCE(ad.sort_order, 99), pav.attr_key
      `, [product.id]);

      // Use product_images table; fall back to flat URL columns if table is empty
      if (images.length > 0) {
        product.images = images;
      } else {
        const flatUrls = [];
        if (product.primary_image_url) flatUrls.push(product.primary_image_url);
        for (let n = 2; n <= 30; n++) {
          const u = product[`image_${n}_url`];
          if (u) flatUrls.push(u);
        }
        product.images = flatUrls.map((url, idx) => ({
          url,
          alt_text:   (product.name || '').replace(/<[^>]*>/g, '').trim(),
          sort_order: idx,
          is_primary: idx === 0 ? 1 : 0,
        }));
      }
      product.attributes = attrs;
      // Strip any HTML tags RFLPOS may have injected into plain-text fields
      product.name  = product.name  ? product.name.replace(/<[^>]*>/g, '').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim() : product.name;
      product.brand = product.brand ? product.brand.replace(/<[^>]*>/g, '').trim() : product.brand;
      // MySQL returns DECIMAL columns as strings — cast to avoid toFixed() crashes
      product.price         = parseFloat(product.price) || 0;
      product.compare_price = product.compare_price != null ? parseFloat(product.compare_price) : null;
      product.inStock       = (product.qty_on_hand > 0) || !!product.allow_backorder;
      return product;
    } catch {
      return null;
    }
  },

  /** Related products — same category, different product */
  async findRelated(categoryId, excludeId, limit = 4) {
    try {
      const [rows] = await bvoPool.query(`
        SELECT
          p.id, p.slug, p.name, p.brand, p.price, p.compare_price,
          COALESCE(p.primary_image_url, pi.url) AS primary_image,
          /* LATENT, NOT ACTIVE, and joined anyway. The related strip on the
             product page renders no QTY badge today, so the missing column
             showed nothing — but the card partial reads qty_on_hand with
             a || 0 fallback, so the day a badge is added there it would have read
             "QTY: 0" for every related product with nothing to explain it.
             Same root cause as the Deals page, found in the same sweep
             2026-10-24. One line now beats the same investigation later. */
          COALESCE(inv.qty_on_hand, 0) AS qty_on_hand,
          CASE
            WHEN p.compare_price IS NOT NULL AND p.compare_price > p.price THEN 'sale'
            WHEN p.is_new = 1 THEN 'new'
            ELSE NULL
          END AS badge
        FROM products p
        LEFT JOIN inventory inv ON inv.product_id = p.id
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1
        ORDER BY p.is_featured DESC, RAND()
        LIMIT ?
      `, [categoryId, excludeId, limit]);
      // Cast DECIMAL strings to numbers; strip HTML from plain-text fields
      return rows.map(r => ({
        ...r,
        name:          r.name  ? r.name.replace(/<[^>]*>/g, '').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim() : r.name,
        brand:         r.brand ? r.brand.replace(/<[^>]*>/g, '').trim() : r.brand,
        price:         parseFloat(r.price) || 0,
        compare_price: r.compare_price != null ? parseFloat(r.compare_price) : null,
      }));
    } catch {
      return [];
    }
  },

  /** Featured products for homepage */
  async findFeatured(limit = 8) {
    try {
      const [rows] = await bvoPool.query(`
        SELECT
          p.id, p.slug, p.name, p.brand, p.price, p.compare_price, p.is_new,
          p.video_url,
          COALESCE(p.primary_image_url, pi.url) AS primary_image,
          /* ⚠️ findFeatured HAS NO CALLERS — checked across src/ and views/
             on 2026-10-24. The homepage's featured strip is fed by
             homeController's own query, which has always joined inventory
             (the live homepage reads 4,4,4,4, not zeros).

             Joined anyway rather than exempted from gate_card_stock.js.
             An exemption list is a hole that rots: it would have to be
             maintained, and the first person to revive this function would
             inherit the Deals-page bug plus a gate that had been taught to
             ignore it. One correct line costs nothing and the gate stays
             absolute. Whether this function should exist at all is a
             separate question — do not delete it on this evidence alone. */
          COALESCE(inv.qty_on_hand, 0) AS qty_on_hand,
          CASE
            WHEN p.compare_price IS NOT NULL AND p.compare_price > p.price THEN 'sale'
            WHEN p.is_new = 1 THEN 'new'
            WHEN p.is_featured = 1 THEN 'best'
            ELSE NULL
          END AS badge
        FROM products p
        LEFT JOIN inventory inv ON inv.product_id = p.id
        LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = 1
        WHERE p.is_active = 1 AND p.is_featured = 1
        -- Pinned first (see the PIN note in findByCategory): 0 is the column
        -- default meaning "not pinned", so a plain ASC sorted every unset
        -- product above anything deliberately set to 1.
        ORDER BY COALESCE(NULLIF(p.sort_order, 0), 999999) ASC, p.created_at DESC
        LIMIT ?
      `, [limit]);
      return rows;
    } catch {
      return [];
    }
  },

  /**
   * Distinct width_in values for a category with all filters applied EXCEPT size.
   * Called by collectionsController to determine which SIZE_BUCKETS have products
   * in the current collection view — so the sidebar only shows populated size chips.
   * Mirrors findByCategory WHERE logic for brand/type/color/hw/price/model but
   * intentionally omits the size_in condition.
   */
  async getAvailableWidths(categoryId, {
    brands = [], productTypes = [],
    colorFilters = {}, hwColorFilters = {},
    minPrice, maxPrice, model = null,
    requireProductType = false,
  } = {}) {
    try {
      const params = [categoryId];
      let where = 'p.category_id = ? AND p.is_active = 1 AND p.width_in IS NOT NULL AND p.width_in > 0';

      /* Must mirror findByCategory. This builds the sidebar's Width
         checkboxes; if the listing hides untyped products but this does
         not, the sidebar offers widths that only accessories have and
         clicking one returns an empty page — a filter that looks
         available and leads nowhere. */
      if (requireProductType) where += ' AND p.product_type IS NOT NULL';

      if (brands.length) {
        where += ` AND p.brand IN (${brands.map(() => '?').join(',')})`;
        params.push(...brands);
      }
      if (productTypes.length) {
        where += ` AND p.product_type IN (${productTypes.map(() => '?').join(',')})`;
        params.push(...productTypes);
      }
      if (minPrice != null) { where += ' AND p.price >= ?'; params.push(minPrice); }
      if (maxPrice != null) { where += ' AND p.price <= ?'; params.push(maxPrice); }
      if (model) { where += ' AND LOWER(p.model) = LOWER(?)'; params.push(model.replace(/-/g, ' ')); }

      // Primary color (direct columns — no EAV JOIN)
      const cfFamilies = (colorFilters.families || []).filter(Boolean);
      const cfExact    = (colorFilters.exact    || []).filter(Boolean);
      if (cfFamilies.length || cfExact.length) {
        const orParts = [];
        if (cfFamilies.length) { orParts.push(`p.color_family IN (${cfFamilies.map(() => '?').join(',')})`); params.push(...cfFamilies); }
        if (cfExact.length)    { orParts.push(`p.color IN (${cfExact.map(() => '?').join(',')})`); params.push(...cfExact); }
        where += ` AND (${orParts.join(' OR ')})`;
      }

      // Hardware finish (EAV — vanities secondary colour layer)
      const hwfFamilies = (hwColorFilters.families || []).filter(Boolean);
      const hwfExact    = (hwColorFilters.exact    || []).filter(Boolean);
      if (hwfFamilies.length || hwfExact.length) {
        const hwOrParts = [];
        const hwfParams = [];
        if (hwfFamilies.length) {
          const memberStrings = FAMILIES
            .filter(f => f.type === 'metal' && hwfFamilies.includes(f.key))
            .flatMap(f => f.members);
          if (memberStrings.length) {
            hwOrParts.push(`pav_hw.value_text IN (${memberStrings.map(() => '?').join(',')})`);
            hwfParams.push(...memberStrings);
          }
        }
        if (hwfExact.length) {
          hwOrParts.push(`pav_hw.value_text IN (${hwfExact.map(() => '?').join(',')})`);
          hwfParams.push(...hwfExact);
        }
        if (hwOrParts.length) {
          where += `
          AND EXISTS (
            SELECT 1 FROM product_attribute_values pav_hw
            WHERE pav_hw.product_id = p.id AND pav_hw.attr_key = 'hardware_finish'
              AND (${hwOrParts.join(' OR ')})
          )`;
          params.push(...hwfParams);
        }
      }

      const [rows] = await bvoPool.query(
        `SELECT DISTINCT p.width_in FROM products p WHERE ${where} ORDER BY p.width_in`,
        params
      );
      return rows.map(r => parseFloat(r.width_in)).filter(Boolean);
    } catch {
      return [];
    }
  },

  /** Price range for a category (for filter slider) */
  async getPriceRange(categoryId) {
    try {
      const [[row]] = await bvoPool.query(`
        SELECT MIN(price) AS min_price, MAX(price) AS max_price
        FROM products WHERE category_id = ? AND is_active = 1
      `, [categoryId]);
      return { min: row.min_price || 0, max: row.max_price || 9999 };
    } catch {
      return { min: 0, max: 9999 };
    }
  },

};

module.exports = Product;
