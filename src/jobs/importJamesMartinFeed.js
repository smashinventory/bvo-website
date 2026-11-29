'use strict';

const { applyProductSeoDefaults, applyGmcDefaults } = require('../utils/seoDefaults');

/**
 * James Martin Etail Feed — core importer
 * ────────────────────────────────────────
 * Exports importFromWorkbook() for use by the admin route
 * (POST /admin/products/import-jm) and by the CLI shim at
 * the project root.
 *
 * CONNECTION NOTE: Always runs server-side using the Express
 * app's bvoPool — do NOT run this as a standalone local script.
 * Local .env has DB_HOST=127.0.0.1 which has no MySQL.
 * The admin UI route at /admin/products/import-jm is the correct
 * way to trigger imports; it uses the server's existing bvoPool.
 *
 * CLI usage (on the server only):
 *   node src/jobs/importJamesMartinFeed.js <path-to-xlsx> [--dry] [--sku=ITEM#]
 */

const XLSX                               = require('xlsx');
const { bvoPool }                        = require('../config/database');
/* resolveBuckets() replaced the inline normalize() chain on 2026-09-16. The
   priority order (admin mappings -> DUAL_BUCKET -> normalize) now lives in
   one place so two importers cannot drift apart on it — Rule 8. */
const { resolveBuckets }                 = require('../config/colorFamilies');
const { loadCdnMap, toBunnyUrl, newStats, logStats, loadDocMap, toBunnyDocUrl }
                                         = require('../utils/cdnUrl');
/* Was a private function in this file until 2026-10-08. Moved so the ER
   Vanities inventory sync writes quantity through the same upsert — Rule 8. */
const { upsertInventory }                = require('../utils/inventory');

// ── BVO Style Map — maps JM raw Theme strings to BVO canonical buckets ─
// JM stores comma-separated themes in one field (e.g. "Transitional, Traditional").
// BVO canonical style buckets (Section 18D / Section 18E):
//   Traditional | Transitional | Modern | Farmhouse | Mid-Century Modern
//   Industrial | Coastal | Scandinavian | European / Old World
// Values are pipe-separated; split on '|' to insert multiple EAV rows.
const JM_STYLE_MAP = {
  // ── Exact BVO buckets (pass-through, stored as-is) ───────────
  'Transitional':                      'Transitional',
  'Traditional':                       'Traditional',
  'Modern':                            'Modern',
  'Farmhouse':                         'Farmhouse',
  'Mid-Century Modern':                'Mid-Century Modern',
  'Industrial':                        'Industrial',
  'Coastal':                           'Coastal',
  'Scandinavian':                      'Scandinavian',
  'European / Old World':              'European / Old World',

  // ── JM multi-value / non-standard → BVO canonical ────────────
  'Transitional, Traditional':         'Traditional|Transitional',
  'Traditional, Transitional':         'Traditional|Transitional',
  'Contemporary/Modern, Transitional': 'Transitional|Modern',
  'Modern, Transitional':              'Transitional|Modern',
  'Transitional, Modern':              'Transitional|Modern',
  'Transitional, Farmhouse':           'Transitional|Farmhouse',
  'Farmhouse, Traditional':            'Traditional|Farmhouse',
  'Old World':                         'Traditional|European / Old World',
  'Traditional, Old World':            'Traditional|European / Old World',

  // ── Single-value normalizations ──────────────────────────────
  'Contemporary':                      'Modern',
  'Contemporary/Modern':               'Modern',
  'Contemporary, Modern':              'Modern',
  'Modern Farmhouse':                  'Farmhouse',
  'Modern Luxe':                       'Modern',
  'Commercial':                        'Modern',

  // ── JM 2-style combos ────────────────────────────────────────
  'Boho, Contemporary/Modern':                              'Modern|Farmhouse',
  'Farmhouse, Rustic-Modern, Contemporary/Modern':          'Modern|Farmhouse',
  'Modern Farmhouse, Transitional':                         'Transitional|Farmhouse',

  // ── JM 3-style combos (comma + period delimiter variants) ────
  'Contemporary/Modern, Modern Farmhouse, Transitional':    'Transitional|Modern|Farmhouse',
  'Contemporary/Modern, Modern Farmhouse. Transitional':    'Transitional|Modern|Farmhouse',
  'Contemporary/Modern, Modern Farmhouse.Transitional':     'Transitional|Modern|Farmhouse',
};

// ── Helpers ───────────────────────────────────────────────────────────
const slugify = s => String(s || '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const yesNo = v => {
  const s = String(v || '').trim().toLowerCase();
  return s === 'y' || s === 'yes' || s === '1' || s === 'true' ? 1 : 0;
};

const ltlMap = v => {
  const s = String(v || '').trim().toLowerCase();
  return s === 'ltl' || s.includes('ltl') ? 1 : 0;
};

const statusMap = v => {
  const s = String(v || '').trim().toLowerCase();
  if (s.includes('discontinu'))   return 'discontinued';
  if (s.includes('coming'))       return 'coming_soon';
  if (s.includes('special'))      return 'special_order';
  return 'active';
};

const cleanNum = v => {
  const n = parseFloat(String(v || '').replace(/[^0-9.-]/g, ''));
  return isNaN(n) ? null : n;
};

const cleanDate = v => {
  if (!v) return null;
  try {
    if (typeof v === 'number') {
      const d = XLSX.SSF.parse_date_code(v);
      return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
    }
    const d = new Date(v);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  } catch { return null; }
};

const clean = v => (v === undefined || v === null) ? null : String(v).trim() || null;

/**
 * Load all color_mappings rows into a vendor_color → family_key Map.
 * Called ONCE at import start. Admin-saved mappings take priority over
 * colorFamilies.js static members — if an admin remapped a color via
 * the Color Report editor, this ensures the import honours that choice.
 *
 * Replaces the old per-product lookupColorMapping() query (N+1 → O(1)).
 *
 * @param  {object} conn  Active DB connection
 * @returns {Promise<Map<string,string>>}  lowercased vendor_color → family_key
 */
async function loadColorMappings(conn) {
  const map = new Map();
  try {
    const [rows] = await conn.query('SELECT vendor_color, family_key FROM color_mappings');
    for (const row of rows) {
      map.set(row.vendor_color.toLowerCase(), row.family_key);
    }
    console.log(`[JM Import] Loaded ${map.size} color mapping(s) from DB (admin-set, highest priority)`);
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') {
      console.warn('[JM Import] color_mappings table not found — skipping DB color overrides');
    } else {
      throw err;
    }
  }
  return map;
}

// ── Shipping box column parser ────────────────────────────────────────
const COMPONENT_TYPES = [
  'Vanity Cabinet', 'Vanity Top', 'Sink', 'Mirror', 'Vanity Base',
  'Backsplash', 'Bench', 'Storage Cabinet', 'Shelf', 'Drawer Unit',
  'Pulls', 'Linen Cabinet', 'Hutch', 'Knobs and Legs',
];

function parseBoxColumn(colName) {
  for (const ct of COMPONENT_TYPES) {
    const re = new RegExp(`^${ct} Box (\\d)\\s+(.+)$`, 'i');
    const m  = colName.match(re);
    if (m) {
      const boxNum = parseInt(m[1], 10);
      const dim    = m[2].trim().toLowerCase();
      let field;
      if (dim.includes('height'))       field = 'ship_height_in';
      else if (dim.includes('width'))   field = 'ship_width_in';
      else if (dim.includes('depth'))   field = 'ship_depth_in';
      else if (dim.includes('weight'))  field = 'gross_weight_lbs';
      else if (dim.includes('cube'))    field = 'cubes';
      else return null;
      return { component_type: ct, box_number: boxNum, field };
    }
  }
  return null;
}

// ── DB helpers ────────────────────────────────────────────────────────
async function upsertCollection(conn, name, brand, description) {
  if (!name) return null;
  const slug = slugify(name);
  await conn.query(`
    INSERT INTO collections (slug, name, brand, description)
    VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE name=VALUES(name), brand=VALUES(brand),
      description=COALESCE(VALUES(description), description)
  `, [slug, name, brand || 'James Martin Vanities', description || null]);
  const [[row]] = await conn.query('SELECT id FROM collections WHERE slug = ?', [slug]);
  return row ? row.id : null;
}

/* Landed cost as a fraction of MSRP. See migration 018 for the
   evidence: six invoice lines, three SKUs, two quotes, 32.400%
   exact on every one. The 0.66 MAP factor below is JM's, this is
   ours — they are unrelated numbers that happen to live together. */
const JM_COST_FACTOR = 0.324;

/* updated_at is deliberately NOT in the ON DUPLICATE KEY UPDATE list below.
   Removed 2026-09-13. Do not add it back.

   products.updated_at is declared
     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
   (001_initial_schema.sql:22). MySQL fires ON UPDATE only when a row actually
   CHANGES — an upsert whose values all match the existing row is a no-op and
   leaves the timestamp alone. That is the behaviour we want: the column means
   "when this product last changed".

   Setting it explicitly defeated exactly that. It made every row differ from
   itself on every run, so every JM product's updated_at bumped to the run date
   whether or not one byte had changed.

   Measured on the live sitemap 2026-09-13: 5,139 of 5,311 URLs carried that
   day's date. The ER products were the control group — this importer never
   touches them, and their dates sat still at 5 and 10 September.

   Downstream, sitemap <lastmod> became noise. Google ignores the field on
   sites where it is not consistently accurate, which costs the ability to say
   "these 40 pages changed, recrawl them" across 5,311 URLs.

   A date that does not move is the CORRECT output when nothing changed. If a
   real column edit is not moving the timestamp, the bug is in that column's
   value, not here.

   Also unblocks searchSync.fetchProducts(deltaHours), whose
   updated_at >= DATE_SUB(NOW(), INTERVAL ? HOUR) window can now select
   genuinely-changed rows instead of the whole catalogue. Nothing calls it with
   a window today, so this changes no current behaviour. */
async function upsertProduct(conn, data) {
  /* namedPlaceholders IS REQUESTED HERE, PER QUERY — not on the pool.
   *
   * This is the only query in the application that uses :name placeholders,
   * and the reason is the 44 columns below: positional marks would have to
   * be counted by hand and kept in order across the INSERT list, the VALUES
   * list and the params array, and getting one wrong silently writes the
   * wrong value into the wrong column.
   *
   * It used to be enabled pool-wide (commit 2208815). That made EVERY query
   * in the app pass through named-placeholders, which does not understand
   * SQL comments — one question mark inside a block comment took the site
   * down twice on 2026-10-16. The capability is unchanged; only its scope.
   *
   * DO NOT remove this option without also removing the :name placeholders
   * below. Without it mysql2 refuses the object outright with "Bind
   * parameters must be array if namedPlaceholders parameter is not enabled"
   * and the nightly JM feed import stops. gate_named_placeholders ties the
   * two together so they cannot drift. */
  await conn.query({ namedPlaceholders: true, sql: `
    INSERT INTO products (
      sku, slug, vendor_sku, name, brand, price, compare_price, cost,
      long_desc, product_type, component_role, vendor_group_id,
      category_id, collection_id,
      upc, country_origin, warranty, lead_time_days,
      ships_ltl, freight_class, harmonized_code, total_ship_weight_lbs,
      prop65, release_date, status,
      model, color, color_family, width_in,
      is_active, is_new, is_featured,
      meta_title, meta_desc,
      google_product_category, google_condition, identifier_exists, mpn,
      shipping_label,
      custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4
    ) VALUES (
      :sku, :slug, :vendor_sku, :name, :brand, :price, :compare_price, :cost,
      :long_desc, :product_type, :component_role, :vendor_group_id,
      :category_id, :collection_id,
      :upc, :country_origin, :warranty, :lead_time_days,
      :ships_ltl, :freight_class, :harmonized_code, :total_ship_weight_lbs,
      :prop65, :release_date, :status,
      :model, :color, :color_family, :width_in,
      :is_active, :is_new, :is_featured,
      :meta_title, :meta_desc,
      :google_product_category, :google_condition, :identifier_exists, :mpn,
      :shipping_label,
      :custom_label_0, :custom_label_1, :custom_label_2, :custom_label_3, :custom_label_4
    )
    ON DUPLICATE KEY UPDATE
      vendor_sku            = VALUES(vendor_sku),
      name                  = VALUES(name),
      brand                 = VALUES(brand),
      price                 = VALUES(price),
      compare_price         = VALUES(compare_price),
      cost                  = VALUES(cost),
      long_desc             = VALUES(long_desc),
      product_type          = VALUES(product_type),
      component_role        = VALUES(component_role),
      vendor_group_id       = VALUES(vendor_group_id),
      category_id           = VALUES(category_id),
      collection_id         = VALUES(collection_id),
      upc                   = VALUES(upc),
      country_origin        = VALUES(country_origin),
      warranty              = VALUES(warranty),
      lead_time_days        = VALUES(lead_time_days),
      ships_ltl             = VALUES(ships_ltl),
      freight_class         = VALUES(freight_class),
      harmonized_code       = VALUES(harmonized_code),
      total_ship_weight_lbs = VALUES(total_ship_weight_lbs),
      prop65                = VALUES(prop65),
      release_date          = VALUES(release_date),
      status                = VALUES(status),
      model                 = VALUES(model),
      color                 = VALUES(color),
      color_family          = VALUES(color_family),
      width_in              = VALUES(width_in),
      /* ⚠️ A HAND-SET RETIREMENT MUST SURVIVE THE NIGHTLY RUN.
         This was a bare VALUES(is_active) until 2026-11-29. JM's feed still
         lists SKUs we have decided not to sell — 9 of them that day, all
         priced, all "active" upstream, none with a photograph JM ever
         published. Setting is_active = 0 by hand lasted until the next
         import and then silently came back, with nothing logged.

         excluded_destinations = 'all' is the per-SKU kill switch
         (feedController reads it; the importer never writes it, which is
         exactly why it survives). Treating it as authoritative here makes
         one flag mean one thing: retired by us, in the feed and on the
         storefront, permanently, until a human clears the column.

         The feed still wins for every other SKU — a product JM discontinues
         or unprices is still deactivated on the next run. */
      is_active             = IF(excluded_destinations = 'all', 0, VALUES(is_active)),
      -- SEO: COALESCE preserves any admin-set value; fills NULL rows with auto-generated default
      meta_title            = COALESCE(meta_title, VALUES(meta_title)),
      meta_desc             = COALESCE(meta_desc,  VALUES(meta_desc)),
      -- GMC: COALESCE preserves admin overrides; identifier_exists always recalculated
      google_product_category = COALESCE(google_product_category, VALUES(google_product_category)),
      google_condition        = COALESCE(google_condition, VALUES(google_condition)),
      identifier_exists       = VALUES(identifier_exists),
      mpn                     = COALESCE(mpn, VALUES(mpn)),
      shipping_label          = COALESCE(shipping_label, VALUES(shipping_label)),
      custom_label_0          = COALESCE(custom_label_0, VALUES(custom_label_0)),
      custom_label_1          = COALESCE(custom_label_1, VALUES(custom_label_1)),
      custom_label_2          = COALESCE(custom_label_2, VALUES(custom_label_2)),
      custom_label_3          = COALESCE(custom_label_3, VALUES(custom_label_3)),
      custom_label_4          = COALESCE(custom_label_4, VALUES(custom_label_4))
  ` }, data);
  const [[row]] = await conn.query('SELECT id FROM products WHERE sku = ?', [data.sku]);
  return row ? row.id : null;
}

// Migration 011 changed product_attribute_values PK from compound (product_id, attr_key)
// to a surrogate AUTO_INCREMENT id. ON DUPLICATE KEY UPDATE no longer applies.
// replaceAttr now uses DELETE + INSERT to guarantee single-value attrs stay single-row.
async function replaceAttr(conn, productId, attrKey, valueText, valueNum) {
  if (valueText === null && valueNum === null) return;
  await conn.query(
    'DELETE FROM product_attribute_values WHERE product_id = ? AND attr_key = ?',
    [productId, attrKey]
  );
  await conn.query(
    'INSERT INTO product_attribute_values (product_id, attr_key, value_text, value_num) VALUES (?, ?, ?, ?)',
    [productId, attrKey, valueText, valueNum]
  );
}

// Multi-value style insert — deletes all existing style rows for this product,
// then inserts one row per BVO style bucket. Uses JM_STYLE_MAP for lookup.
async function insertStyleAttrs(conn, productId, rawTheme) {
  await conn.query(
    'DELETE FROM product_attribute_values WHERE product_id = ? AND attr_key = ?',
    [productId, 'style']
  );
  if (!rawTheme) return;
  const mapped = JM_STYLE_MAP[rawTheme.trim()];
  if (!mapped) return;  // unknown JM theme — skip rather than store garbage
  for (const styleVal of mapped.split('|')) {
    await conn.query(
      'INSERT INTO product_attribute_values (product_id, attr_key, value_text, value_num) VALUES (?, ?, ?, NULL)',
      [productId, 'style', styleVal.trim()]
    );
  }
}

/**
 * Write the ADDITIONAL colour buckets for a product as EAV rows.
 *
 * products.color_family holds the ONE primary family — the card swatch, and
 * the canonical answer to "what colour is this product" (Rule 10). These rows
 * answer a different question: "which other colour swatches should also show
 * it". Keeping them apart is what stops this becoming two homes for one fact.
 *
 * Approved by Sam 2026-09-16 — a mirror in Champagne Brass surfaces under both
 * Gold and Cream, because a shopper filtering Cream may well want it.
 *
 * Same shape as insertStyleAttrs() above: delete every row for the key, then
 * insert one per value. The DELETE runs even when there are no alts — a colour
 * that stops bleeding must lose its old rows, or the product stays in a swatch
 * nobody can see a reason for.
 *
 * Read back by Product.findByCategory(), which ORs these against
 * p.color_family so either match qualifies the product.
 *
 * @param {object}   conn
 * @param {number}   productId
 * @param {string[]} altKeys  family keys, may be empty
 */
async function insertColorFamilyAlts(conn, productId, altKeys) {
  await conn.query(
    'DELETE FROM product_attribute_values WHERE product_id = ? AND attr_key = ?',
    [productId, 'color_family_alt']
  );
  if (!altKeys || !altKeys.length) return;
  for (const key of altKeys) {
    await conn.query(
      'INSERT INTO product_attribute_values (product_id, attr_key, value_text, value_num) VALUES (?, ?, ?, NULL)',
      [productId, 'color_family_alt', key]
    );
  }
}

async function replaceBullets(conn, productId, bullets) {
  await conn.query('DELETE FROM product_bullets WHERE product_id = ?', [productId]);
  for (const b of bullets) {
    if (b.text) {
      await conn.query(
        'INSERT INTO product_bullets (product_id, sort_order, bullet_text) VALUES (?, ?, ?)',
        [productId, b.order, b.text]
      );
    }
  }
}

/* Images come from the feed as images.salsify.com URLs. Rewriting the HOST
   here — and nowhere else — is what stops every import from undoing the CDN
   migration. See src/utils/cdnUrl.js for the full history; short version is
   that on 2026-09-17 an audit found 56,623 of 58,057 rows had reverted.

   WHICH images a product has still comes from the feed. Only the host moves.
   An image with no Bunny mapping keeps its Salsify URL rather than vanishing.

   The diff before writing matters too: the old code DELETEd then re-INSERTed
   unconditionally, so a crash mid-loop left a product with partial or zero
   images, and an unchanged feed still churned every row every night. */
/* ── Lead-image overrides ─────────────────────────────────────────────
   JM's feed decides image order, and image 1 becomes the lead shot in the
   bundle builder, collection grids, search results and the PDP gallery.
   For a couple of SKUs that first image is unusable — a flat overhead into
   an open carcass (503-V30-SC), a shipping crate (655-V36-PCN).

   Editing product_images by hand does not survive: replaceImages() below
   DELETEs and re-INSERTs every row on each run, so a manual reorder
   reverts at the next sync with nothing logged. product_image_overrides
   is the supported expression of "prefer a different lead shot".

   Loaded ONCE per import run. resetImageOverrides() exists so a long-lived
   process picks up an edit without a restart, and so tests can inject. */
let _imgOverrides = null;

async function loadImageOverrides(conn) {
  if (_imgOverrides) return _imgOverrides;
  _imgOverrides = new Map();
  try {
    const [rows] = await conn.query(
      'SELECT sku, match_suffix, note FROM product_image_overrides WHERE is_active = 1');
    for (const r of rows) _imgOverrides.set(String(r.sku).toUpperCase(), r);
    if (rows.length) console.log(`[JM Import] ${rows.length} lead-image override(s) loaded`);
  } catch (err) {
    /* Missing table must not stop an import. The override is a refinement;
       the catalogue matters more. Logged so it is not silent. */
    console.warn('[JM Import] product_image_overrides unavailable:', err.message);
  }
  return _imgOverrides;
}
function resetImageOverrides() { _imgOverrides = null; }

/**
 * Promote the overridden image to the front, renumbering sort_order.
 *
 * Matches on the END of the URL so it works whether the file is still on
 * images.salsify.com or already rewritten to the Bunny CDN — the host
 * changes, the filename does not.
 *
 * Applied to `resolved` BEFORE the unchanged-diff below. That ordering is
 * deliberate: diffing the un-overridden list against an overridden table
 * would report a difference every single night and rewrite every affected
 * product forever.
 *
 * @returns {string|null} the note, if an override fired
 */
function applyLeadOverride(resolved, sku, overrides) {
  if (!sku || !overrides || !overrides.size) return null;
  const ov = overrides.get(String(sku).toUpperCase());
  if (!ov) return null;

  const idx = resolved.findIndex(r => String(r.url).endsWith(ov.match_suffix));
  if (idx < 0) {
    /* The feed no longer contains that file. Leave the order alone — a
       stale override is a no-op, never a crash and never a wrong image. */
    console.warn(`[JM Import] override for ${sku} matched nothing ` +
                 `(looking for "${ov.match_suffix}") — order left as the feed sent it`);
    return null;
  }
  if (idx === 0) return null;   // already first, nothing to do

  const [lead] = resolved.splice(idx, 1);
  resolved.unshift(lead);
  resolved.forEach((r, i) => { r.sort_order = i; });
  return ov.note || 'override applied';
}

async function replaceImages(conn, productId, images, productName, sku, cdnMap, stats) {
  const validImages = images.filter(i => i.url && i.url.startsWith('http'));
  if (!validImages.length) return;

  const altText = (productName || '').replace(/<[^>]*>/g, '').trim() || null;

  const resolved = validImages.map(img => {
    const bunny = toBunnyUrl(cdnMap, img.url, sku);
    if (stats) {
      if (bunny && bunny !== img.url) stats.mapped++;
      else if (!bunny) { stats.unmapped++; if (sku) stats.unmappedSkus.add(sku); }
    }
    return { url: bunny || img.url, sort_order: img.sort_order };
  });

  /* BEFORE the diff — see applyLeadOverride's comment for why. */
  const overrides = await loadImageOverrides(conn);
  const fired = applyLeadOverride(resolved, sku, overrides);
  if (fired) {
    if (stats) stats.overridden = (stats.overridden || 0) + 1;
    console.log(`[JM Import] lead image overridden for ${sku}: ${fired}`);
  }

  const [existing] = await conn.query(
    'SELECT url, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order, id',
    [productId]
  );
  const unchanged =
    existing.length === resolved.length &&
    resolved.every((r, i) =>
      existing[i] &&
      existing[i].url === r.url &&
      Number(existing[i].sort_order) === Number(r.sort_order));

  if (unchanged) { if (stats) stats.unchanged++; return; }

  await conn.query('DELETE FROM product_images WHERE product_id = ?', [productId]);
  for (const img of resolved) {
    await conn.query(
      'INSERT INTO product_images (product_id, url, sort_order, is_primary, alt_text) VALUES (?, ?, ?, ?, ?)',
      [productId, img.url, img.sort_order, img.sort_order === 0 ? 1 : 0, altText]
    );
  }
  if (stats) stats.rewritten++;
}

async function replaceShippingBoxes(conn, productId, boxes) {
  await conn.query('DELETE FROM product_shipping_boxes WHERE product_id = ?', [productId]);
  for (const box of boxes) {
    if (Object.values(box).some(v => v !== null && v !== undefined && v !== box.component_type && v !== box.box_number)) {
      await conn.query(`
        INSERT INTO product_shipping_boxes
          (product_id, component_type, box_number, ship_height_in, ship_width_in, ship_depth_in, gross_weight_lbs, cubes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [productId, box.component_type, box.box_number,
          box.ship_height_in || null, box.ship_width_in || null, box.ship_depth_in || null,
          box.gross_weight_lbs || null, box.cubes || null]);
    }
  }
}

async function replaceCerts(conn, productId, certs) {
  await conn.query('DELETE FROM product_certifications WHERE product_id = ?', [productId]);
  for (const cert of certs) {
    if (cert.cert_number || cert.expires_at) {
      await conn.query(`
        INSERT INTO product_certifications (product_id, cert_type, cert_number, factory_ref, expires_at)
        VALUES (?, ?, ?, ?, ?)
      `, [productId, cert.cert_type, cert.cert_number || null, cert.factory_ref || null, cert.expires_at || null]);
    }
  }
}

/* Same host rewrite as replaceImages, for spec sheets and instructions.
   Only files listed in doc_cdn_map move to Bunny; anything else keeps its
   Salsify link. See toBunnyDocUrl() in src/utils/cdnUrl.js. */
async function replaceDocs(conn, productId, docs, docMap) {
  await conn.query('DELETE FROM product_documents WHERE product_id = ?', [productId]);
  for (const doc of docs) {
    if (doc.url && doc.url.startsWith('http')) {
      const url = toBunnyDocUrl(docMap, doc.url) || doc.url;
      await conn.query(
        'INSERT INTO product_documents (product_id, doc_type, url) VALUES (?, ?, ?)',
        [productId, doc.doc_type, url]
      );
    }
  }
}

async function replaceComponents(conn, sku, components) {
  await conn.query('DELETE FROM product_components WHERE parent_sku = ?', [sku]);
  for (const c of components) {
    if (c.component_sku) {
      await conn.query(`
        INSERT IGNORE INTO product_components (parent_sku, component_sku, component_role, seq)
        VALUES (?, ?, ?, ?)
      `, [sku, c.component_sku, c.component_role, c.seq || 1]);
    }
  }
}

/* upsertInventory() MOVED to src/utils/inventory.js on 2026-10-08, so the ER
   Vanities inventory sync calls the same function rather than a second copy.
   Same SQL, same null guard, same argument order. Required at the top of this
   file, not here — see MED-5 in commit 275453f. */

async function replaceAccessories(conn, sku, accessories) {
  await conn.query('DELETE FROM product_accessories WHERE product_sku = ?', [sku]);
  for (const a of accessories) {
    if (a) {
      await conn.query(
        'INSERT IGNORE INTO product_accessories (product_sku, accessory_sku) VALUES (?, ?)',
        [sku, a]
      );
    }
  }
}

// ── Category routing ──────────────────────────────────────────────────
// BVO category IDs:
//   migration 001 → 1=bathroom-vanities, 2=bathroom-mirrors, 3=faucets,
//                   4=accessories, 5=lighting, 6=storage
//   migration 010 → 7=vanity-tops
//   migration 014 → 10=samples (auto_increment skipped 8; 8 was a deleted category)
//
// PRIMARY: PRODUCT_CATEGORY_MAP — keyed on JM "Product Category" column
//   (Etail tab). Checked first; covers every known JM category value.
//
// FALLBACK: PRODUCT_TYPE_MAP — keyed on JM "Product Type" column.
//   Only reached when Product Category is absent or unmapped (e.g. future
//   JM categories not yet added here). Default: 1 (bathroom-vanities).

// Primary routing — JM "Product Category" column exact values (lowercased)
//
// ⚠️ TAXONOMY FIX (July 2026): JM feed sends 'Vanities' (plural), not 'Vanity'.
// 'General Products' is the JM broad category for mirrors, accessories, storage,
// tops, and samples — intentionally absent here so it falls through to PRODUCT_TYPE_MAP.
// 'Tops' is a standalone JM category for countertop/top products.
const PRODUCT_CATEGORY_MAP = {
  // ── Bathroom Vanities (1) ──────────────────────────────────────────
  'vanities':          1,  // JM broad category for all vanity types (Vanity + Cabinet sub-types)
  'cabinet':           1,  // JM parallel path: Cabinet category → cabinet only, NOT storage
  'console':           1,  // pedestal vanity component (older feed format fallback)
  'console base':      1,  // pedestal vanity component (older feed format fallback)
  'floating console':  1,  // pedestal sink component (older feed format fallback)
  // Legacy single-value category entries (kept for backward compatibility
  // with older JM feed formats that used specific category names):
  'vanity':            1,  // older: cabinet + top combo
  'mirror':            2,  // older: mirror category
  'bench':             4,  // older: accessory
  'knobs & legs':      4,  // older: hardware / leg kit
  'metal base':        4,  // older: optional wall-hung base component
  'pull':              4,  // older: handle/pull accessory
  'shelf':             4,  // older: optional bottom shelf
  // ⚠️ WORD ORDER — the feed sends 'Sample - Wood', not 'Wood Sample'.
  // Only the latter was mapped, so all 66 samples defaulted to
  // category 1 and landed in bathroom-vanities. Both forms now map.
  'sample - metal':    10, // current feed format
  'sample - stone':    10, // current feed format
  'sample - wood':     10, // current feed format
  'metal sample':      10, // older: metallic finish swatch
  'stone sample':      10, // older: stone/countertop material swatch
  'wood sample':       10, // older: paint or stain finish swatch
  'drawer unit':       6,  // older: modular bridge
  'hutch':             6,  // older: storage component
  'linen cabinet':     6,  // older: storage component
  'side cabinet':      6,  // older: storage component
  'storage cabinet':   6,  // older: storage component
  'backsplash':        7,  // older: stone backsplash — optional upgrade for stone tops
  // ⚠️ COUNTERTOP UNIT NOTE (July 2026):
  // A JM "Countertop Unit" is a small floor/wall-hung storage unit with an
  // integrated countertop — it is NOT a standalone vanity top. Routes to
  // Storage (6), not Tops (7). Do not move back to 7.
  'countertop unit':   6,  // JM cabinet+top storage unit → Storage (NOT a standalone top)
  // ── Tops (7) — standalone JM Product Category for countertops ─────
  'tops':              7,  // JM 'Tops' category → bathroom-vanity-tops
};

// Fallback routing — JM "Product Type" column (used when Product Category is
// 'General Products', absent, or unmapped). Keyed on lowercased Product Type value.
const PRODUCT_TYPE_MAP = {
  // ── Bathroom Vanities (1) ──────────────────────────────────────────
  'vanity':            1,  // complete set (Vanities/Vanity in feed)
  'cabinet':           1,  // cabinet only → bathroom-vanities (NOT Storage)
  'floating console':  1,
  'console':           1,
  'console base':      1,
  // ── Mirrors (2) ───────────────────────────────────────────────────
  'mirror':            2,
  // ── Accessories (4) ───────────────────────────────────────────────
  'bench':             4,
  'knobs & legs':      4,  // ampersand variant (JM sends 'Knobs & Legs')
  'knobs and legs':    4,  // 'and' variant (older feed formats)
  'metal base':        4,
  'pull':              4,
  'shelf':             4,
  // ── Sellable one-offs typed 2026-11-28 ────────────────────────────
  // Each fell through to the default of 1 and then to a null product_type,
  // so each was invisible in the grid, the filters and the Google feed.
  // ⚠️ 'pedastal' IS JM'S SPELLING. Both forms are mapped on purpose: map
  // only the correct one and these go dark again the day JM fixes it.
  'pedastal':          1,
  'pedestal':          1,
  'storage etagere':   6,  // storage, not a vanity
  'medicine cabinet':  2,  // a mirrored cabinet → Mirrors
  // ── Vanity Tops (7) ───────────────────────────────────────────────
  'top':               7,
  'backsplash':        7,
  // ⚠️ COUNTERTOP UNIT → Storage (6), NOT Tops (7). See note in PRODUCT_CATEGORY_MAP above.
  'countertop unit':   6,
  // ── Storage (6) ───────────────────────────────────────────────────
  'side cabinet':      6,
  'storage cabinet':   6,
  'linen cabinet':     6,
  'hutch':             6,
  'drawer unit':       6,
  // ── Samples (10) ──────────────────────────────────────────────────
  //
  // ⚠️ WORD ORDER. The feed sends 'Sample - Wood', NOT 'Wood Sample'.
  // Only the second form was mapped, so every sample fell through to the
  // default of 1 and landed in bathroom-vanities: 47 wood, 15 stone and
  // 4 metal samples, 66 in all. Two consequences — /collections/samples
  // could only ever show the 3 that were filed by hand, and 66 nine-
  // dollar chips were listed among the vanities.
  //
  // Both forms are mapped now. Do not remove either: 'Wood Sample' is
  // the older feed format and may still appear in historical workbooks.
  // Migration 024 repairs the rows that are already wrong.
  'sample - metal':    10,
  'sample - stone':    10,
  'sample - wood':     10,
  'metal sample':      10,
  'stone sample':      10,
  'wood sample':       10,
};

/**
 * Resolve BVO category ID from JM feed columns.
 * @param {string|null} productCategoryStr  JM "Product Category" column value
 * @param {string|null} productTypeStr      JM "Product Type" column value (fallback)
 */
/* Values already reported as unmatched, so a 5,000-row import logs each
   unknown type ONCE instead of thousands of times. */
const _unmatchedTypes = new Set();

function resolveCategoryId(productCategoryStr, productTypeStr) {
  // Primary: Product Category column
  const cat = String(productCategoryStr || '').toLowerCase().trim();
  if (cat && PRODUCT_CATEGORY_MAP[cat] !== undefined) return PRODUCT_CATEGORY_MAP[cat];
  // Fallback: Product Type column (exact match, then substring)
  const s = String(productTypeStr || '').toLowerCase().trim();
  if (PRODUCT_TYPE_MAP[s] !== undefined) return PRODUCT_TYPE_MAP[s];
  for (const [key, id] of Object.entries(PRODUCT_TYPE_MAP)) {
    if (s.includes(key)) return id;
  }

  /* ⚠️ THE SILENT DEFAULT. Read this before changing it.
     Anything the feed sends that neither map recognises used to become a
     bathroom vanity with no error, no warning and no log line.

     That is how 66 sample products — 47 wood, 15 stone, 4 metal — ended
     up filed as vanities: the feed says 'Sample - Wood', the map expected
     'Wood Sample', nothing matched, and they silently moved. Nobody asked
     for it, nothing reported it, and it was only found weeks later while
     investigating an unrelated problem with the samples page.

     The default stays (an import should not abort over one odd row), but
     it is no longer silent. When JM renames a product type, the import
     now says so while you are watching it, instead of quietly moving
     products into the wrong collection. */
  const key = cat || s || '(blank)';
  if (!_unmatchedTypes.has(key)) {
    _unmatchedTypes.add(key);
    console.warn(
      `[JM Import] ⚠️  UNMATCHED product type "${key}" — defaulting to ` +
      `category 1 (bathroom-vanities). If this is not a vanity, add it to ` +
      `PRODUCT_CATEGORY_MAP or PRODUCT_TYPE_MAP in importJamesMartinFeed.js ` +
      `and re-import, then check /collections for misfiled products.`
    );
  }
  return 1; // default: bathroom-vanities
}

/** Unmatched product types seen this run. Empty is the healthy state. */
function getUnmatchedTypes() {
  return Array.from(_unmatchedTypes);
}

/* ── Radius Cut depth correction ───────────────────────────────────────
   JM's feed reports depth 23.5" on five Radius Cut tops and on the combos
   built from them. The correct value is 21.5".

   INVARIANT: if a SKU is RC (060 prefix), its depth is 21.5". Established
   three ways (JMV_CATALOGUE_STRUCTURE.md §2.3):
     1. The 36" 060-series widespread spec sheet reads 21 1/2" [546mm].
     2. JM publishes one drawing per size + configuration, shared across
        finishes; each wrong SKU shares its drawing with a sibling already
        recorded at 21.5". One drawing cannot document two depths.
     3. RC tops are only ever paired with Gracyn, Allamari and Lucian —
        cabinets at 21.38-21.5". A 23.5" RC top has nothing to sit on.

   Applies to the top itself AND to any combo whose top reference is an RC
   SKU. That second half matters: 16 Gracyn combos carry the wrong depth
   while their tops are already correct, so a tops-only rule would miss them.

   Reported to JM 2026-09-11. REMOVE THIS ONCE THE FEED IS FIXED — and
   verify against the feed before removing, because silently reverting to
   JM's value is exactly the failure this guards against.
   Migration 019 corrected the rows already in the database. */
const RC_PREFIX = '060-';
const RC_DEPTH  = 21.5;

function isRadiusCut(sku, topRefSku) {
  return String(sku || '').startsWith(RC_PREFIX)
      || String(topRefSku || '').startsWith(RC_PREFIX);
}

// ── EAV attribute map ─────────────────────────────────────────────────
const ATTR_MAP = {
  'Vanity Base Color/Finish':    ['cabinet_finish',               'text'],
  'Finish/Color of Product':     ['finish',                       'text'],
  'Distressed Finish? (Y/N)':   ['distressed_finish',            'bool'],
  'Hardware Finish':             ['hardware_finish',              'text'],
  'Vanity Countertop Material ': ['countertop_material',          'text'],
  'Countertop Finish':           ['countertop_finish',            'text'],
  'Countertop Thickness':        ['countertop_thickness',         'num'],
  'Primary Construction Material': ['primary_material',           'text'],
  'Construction Material':       ['construction_material',        'text'],
  'Product Height':              ['height_in',                    'num'],
  // 'Product Width' removed from ATTR_MAP — Rule 10 fix (Audit Fix #1, July 2026).
  // Width is now written directly to products.width_in (see productData below).
  // EAV 'size_in' is no longer used as a width data path.
  'Product Depth':               ['depth_in',                     'num'],
  'Product Weight':              ['weight_lbs',                   'num'],
  'Assembly Required? (Y/N)':   ['assembly_required',            'bool'],
  'Number of Shelves':           ['num_shelves',                  'num'],
  'Adjustable Shelves (Y/N)':   ['adjustable_shelves',           'bool'],
  'Number of Doors':             ['num_doors',                    'num'],
  'Soft Close Hinges? (Y/N)':   ['soft_close_hinges',            'bool'],
  'Number of Drawers':           ['drawer_count',                 'num'],
  'Number of Tip Out Style Drawers': ['tip_out_drawers',          'num'],
  'Soft Close Slides? (Y/N)':   ['soft_close_slides',            'bool'],
  'Backsplash Included? (Y/N)': ['backsplash_included',          'bool'],
  'Backsplash Material':         ['backsplash_material',          'text'],
  'Drawer Organizer':            ['drawer_organizer',             'text'],
  'Number of Sinks Included (0, 1, or 2)': ['sink_count',        'num'],
  'Bowl Shape':                  ['bowl_shape',                   'text'],
  'Sink has Overflow Drain?':   ['sink_overflow',                'bool'],
  'Drain Included?':             ['drain_included',               'bool'],
  'Sink Installation Type ':     ['sink_installation',            'text'],
  'Sink Material ':              ['sink_material',                'text'],
  'Sink Back to Front':          ['sink_depth_in',                'num'],
  'Sink Width':                  ['sink_width_in',                'num'],
  'Sink Depth':                  ['sink_basin_depth_in',          'num'],
  'Center to Center Hole Spacing (Spacing from furthest left Faucet Handle to Furthest Right Faucet Handle)':
                                 ['faucet_spread_in',             'num'],
  'ADA Compliant?':              ['ada_compliant',                'bool'],
  ' Electrical component (Y/N)': ['has_electrical',               'bool'],
  'FreePower Compatible?':        ['freepower_compatible',        'bool'],
  'Wireless Charging Unit (Y/N)':['wireless_charging',           'bool'],
  'Wireless Charging Unit FC Certified?': ['wireless_charging_fc_certified', 'bool'],
  'Wireless Charging Unit UL Certification': ['wireless_charging_ul',        'text'],
  // 'style' removed from ATTR_MAP — handled by insertStyleAttrs() below.
  // JM_STYLE_MAP maps raw theme strings to BVO canonical buckets and
  // inserts one EAV row per style value. (See Section 18E in PROJECT_BRIEF.md)
  //
  // 'Vanity Type' removed from ATTR_MAP — its content (e.g. "Freestanding")
  // is already stored in products.product_type. The EAV key 'vanity_type'
  // had no attribute_definition and was an orphan that never appeared in filters.
  'Substitute SKU (If Applicable)': ['substitute_sku',            'text'],
  'Includes Makeup Counter and Top (Y/N)': ['has_makeup_counter', 'bool'],
};

// ── Core import function (used by admin route AND CLI) ────────────────
/**
 * Process a parsed XLSX workbook and import to DB via bvoPool.
 *
 * @param {object} wb          - SheetJS workbook object
 * @param {object} [opts]
 * @param {boolean} [opts.dry] - dry run: log rows, skip DB writes
 * @param {string}  [opts.skuFilter] - import only this SKU
 * @param {Function} [opts.onProgress] - callback(imported, total) for progress
 * @returns {{ imported, skipped, errors, errorList }}
 */
async function importFromWorkbook(wb, opts = {}) {
  const { dry = false, skuFilter = null, onProgress = null } = opts;

  const ws = wb.Sheets['Etail Products'];
  if (!ws) throw new Error('Sheet "Etail Products" not found in workbook');

  const rows = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
  const total = rows.length;

  const conn      = dry ? null : await bvoPool.getConnection();
  let imported    = 0;
  let skipped     = 0;
  let errors      = 0;
  const errorList = [];

  // Load admin-set color mappings once — checked FIRST during per-product resolution
  // so Color Report edits always override colorFamilies.js static members.
  const colorMappings = dry ? new Map() : await loadColorMappings(conn);

  /* One query, ~57k rows, reused for every image in the run. Doing this
     per-image would be ~56,000 round trips. */
  const cdnMap   = dry ? new Map() : await loadCdnMap(conn);
  const imgStats = newStats();
  /* 475 file names — spec sheets and instructions already copied to Bunny. */
  const docMap   = dry ? new Set() : await loadDocMap(conn);

  try {
    for (const rawRow of rows) {
      const row = Object.fromEntries(
        Object.entries(rawRow).map(([k, v]) => [k.trim(), v])
      );

      const itemNumber = clean(row['Item Number']);
      if (!itemNumber) { skipped++; continue; }
      if (skuFilter && itemNumber !== skuFilter) continue;

      const rowStatus = statusMap(row['Item Status']);

      try {
        // ── Collection ──────────────────────────────────────────────
        let collectionId = null;
        if (!dry) {
          collectionId = await upsertCollection(
            conn,
            clean(row['Collection Name']),
            clean(row['Mfg Name']) || 'James Martin Vanities',
            clean(row['One Paragraph Collection Description'])
          );
        }

        // ── Product type + category routing ─────────────────────────
        // Raw JM columns — used for routing and mount_type derivation only.
        // NEVER stored verbatim in the DB (Rule 8 — one internal taxonomy).
        const vanityType    = clean(row['Vanity Type']);
        const productTypRaw = clean(row['Product Type']);
        const productCatRaw = clean(row['Product Category']); // PRIMARY routing signal (etail tab)
        const catLower      = String(productCatRaw || '').toLowerCase().trim();

        // Category ID — Product Category is primary, Product Type is fallback.
        const categoryId = resolveCategoryId(productCatRaw, productTypRaw);
        const isSample   = /sample/i.test(productTypRaw || '');

        // BVO canonical product_type (Rule 8) — derived from JM columns, never copied verbatim.
        //
        // TAXONOMY FIX (July 2026) — 4-value system replacing ambiguous 2-value system:
        //   'Single Sink Vanity With Top' — Vanities/Vanity + sink_count=1
        //   'Double Sink Vanity With Top' — Vanities/Vanity + sink_count=2
        //   'Single Sink Cabinet Only'    — Vanities/Cabinet or Cabinet/Cabinet + "Single" in name
        //   'Double Sink Cabinet Only'    — Vanities/Cabinet or Cabinet/Cabinet + "Double" in name
        //
        // Non-vanity categories: CATEGORY_TYPE_MAP maps vendor sub-type → BVO canonical term.
        // Dual lookup (catLower then productTypLower) handles both:
        //   a) Older JM feeds where Product Category IS the specific type (e.g. 'mirror')
        //   b) Current JM feed where Product Category = 'General Products' and
        //      Product Type = 'Mirror' — catLower won't match, ptLower will.
        const CATEGORY_TYPE_MAP = {
          'mirror':          'Mirror',
          'bench':           'Bench',
          'pull':            'Pull',
          'shelf':           'Shelf',
          'knobs & legs':    'Knobs & Legs',
          'knobs and legs':  'Knobs & Legs',  // older feed variant
          'metal base':      'Metal Base',
          'metal sample':    'Sample',
          'stone sample':    'Sample',
          'wood sample':     'Sample',
          'hutch':           'Hutch',
          'linen cabinet':   'Linen Cabinet',
          'side cabinet':    'Side Cabinet',
          'storage cabinet': 'Storage Cabinet',
          'drawer unit':     'Drawer Unit',
          'backsplash':      'Backsplash',
          // Countertop Unit → Storage category; product_type reflects what it IS
          'countertop unit': 'Countertop Unit',
          'top':             'Vanity Top',
          // Sellable one-offs, 2026-11-28. See PRODUCT_TYPE_MAP above for
          // why 'pedastal' (JM's spelling) is mapped alongside 'pedestal'.
          'pedastal':        'Pedestal Sink',
          'pedestal':        'Pedestal Sink',
          'storage etagere': 'Storage Cabinet',
          'medicine cabinet':'Medicine Cabinet',
        };

        // JM Product Type column — lowercased for CATEGORY_TYPE_MAP and product_type logic
        const productTypLower = String(productTypRaw || '').toLowerCase().trim();
        // Product name — lowercased for single/double cabinet detection
        const nameLower       = String(clean(row['Product Name']) || '').toLowerCase();

        let productType = null;
        if (categoryId === 1) {
          const sinkCount = cleanNum(row['Number of Sinks Included (0, 1, or 2)']);

          if (catLower === 'vanities' && productTypLower === 'vanity') {
            // Complete set: cabinet + top + integrated sinks (Vanities/Vanity in JM feed)
            if (sinkCount === 2)      productType = 'Double Sink Vanity With Top';
            else if (sinkCount === 1) productType = 'Single Sink Vanity With Top';
            // sink_count=0 under Vanities/Vanity should not occur per JM taxonomy rules

          } else if (
            (catLower === 'vanities' && productTypLower === 'cabinet') ||
            catLower === 'cabinet'
          ) {
            // Cabinet only — no top, no integrated sink.
            // JM: Vanities/Cabinet (289 rows) OR Cabinet/Cabinet (42 rows — parallel path).
            // Single vs. Double from product name since sink_count=0 for all cabinet-only SKUs.
            if (/double/i.test(nameLower))  productType = 'Double Sink Cabinet Only';
            else                             productType = 'Single Sink Cabinet Only';

          } else if (catLower === 'vanity') {
            // Legacy older-feed format: Product Category='Vanity' (singular)
            if (sinkCount === 2)      productType = 'Double Sink Vanity With Top';
            else if (sinkCount === 1) productType = 'Single Sink Vanity With Top';
          } else if (catLower === 'console' || productTypLower === 'console') {
            /* CONSOLE VANITIES — TYPED 2026-11-28. Previously left null.
               A console vanity is a complete vanity: cabinet, top and sink
               on legs. It was untyped "grouped by model card later", and
               the cost of that was recorded in models/Product.js as "~28
               products" hidden from the grid.

               ⚠️ THE REAL NUMBER WAS 172, AND IT COST FOUR THINGS, NOT ONE.
               `product_type IS NOT NULL` gates findByCategory (the grid),
               getProductTypesForCategory (the Product Type filter),
               getAvailableWidths (the width facets) AND
               feedController.buildItems (Google Shopping). So 172 priced
               James Martin products — up to $1,922 — were absent from the
               Merchant Center feed entirely. Google found 171 of them by
               crawling the site instead, where they arrive with no
               shipping weight and flag as broken. That is what the
               "171 missing shipping_weight" issue actually was: not a
               missing weight, a missing product_type.

               Single/Double from the product NAME, exactly as the
               cabinet-only branch above does, because JM sets
               sink_count = 0 on console rows too. */
            if (/double/i.test(nameLower)) productType = 'Double Sink Console';
            else                            productType = 'Single Sink Console';
          }
          /* console base / floating console → productType STILL NULL, and
             deliberately so. They are components, not vanities:
               'Console Base'     — e.g. Boston 20" Stainless Steel base
               'Floating Console' — e.g. Boston 15 1/4" WALL BRACKET
             ⚠️ JM'S LABEL LIES ON THE SECOND ONE. "Floating Console" rows
             are brackets. Typing them as any kind of console puts 42
             brackets into the vanity grid, which is precisely the
             Bellshire-drawer-unit problem that requireProductType was
             added to stop. Owner's call, 2026-11-28: sellable SKUs only. */

        } else if (categoryId === 7) {
          // ── Vanity Tops — Stone vs Composite distinction ──────────────────
          //
          // STONE TOP RULE (James Martin Vanities only — July 2026):
          //   JM produces two top families:
          //     • Stone tops  — Quartz and Marble (23–23.5" depth, sold in bathroom-vanity-tops)
          //     • Composite tops — Polymer composite (shallower profiles)
          //
          //   Stone tops are EXCLUSIVELY designed for JM cabinets with cabinet depth ≥ 22.5".
          //   Cabinets below that depth require Composite tops.
          //   This rule is JM-specific — other brands have different depth specs and must be
          //   evaluated separately before being added to this importer.
          //
          //   Detection: stone = name or countertop_material contains 'Quartz' or 'Marble'.
          //   Backsplash SKUs (catLower/productTypLower === 'backsplash') route through the
          //   CATEGORY_TYPE_MAP and get product_type='Backsplash', not Stone/Composite.
          const baseType = CATEGORY_TYPE_MAP[catLower] || CATEGORY_TYPE_MAP[productTypLower];
          if (baseType === 'Backsplash') {
            productType = 'Backsplash';
          } else {
            /* Stone detection — checks the product name AND the Vanity
               Countertop Material field.

               Each term is a MATERIAL, and every one of them had to be
               added because JM names the brand rather than the substance:
                 quartz     — the generic
                 marble     — the generic
                 silestone  — Cosentino's engineered quartz
                 eclos      — Cosentino's zero-silica engineered stone
                 carrara    — a marble; JM writes "Carrara White", never
                              the word "marble"

               STONE_TERMS corrected 2026-09-11 (migration 020 backfilled
               the 24 rows already imported). Before this, 'eclos' and
               'carrara' were absent and 24 stone tops were typed
               Composite Top — so they were missing from the stone
               collection pages, the stone filters, and getTops() in the
               bundle builder.

               The tell that something was wrong: hasCharger was rescuing
               seven Eclos tops by accident, so 050-S48-FP-TJR-SNK was
               Stone while 050-S48-TJR-SNK — the same slab without a
               charging pad — was Composite.

               Adding a term here is a catalogue-visible change. Check what
               it reclassifies before shipping it. */
            const STONE_TERMS = /quartz|marble|silestone|eclos|carrara/i;
            const matField    = clean(row['Vanity Countertop Material ']) || '';
            const isStone     = STONE_TERMS.test(nameLower) || STONE_TERMS.test(matField);
            const hasCharger  = /^y/i.test(clean(row['Wireless Charging Unit (Y/N)']) || '');
            productType       = (isStone || hasCharger) ? 'Stone Top' : 'Composite Top';
          }
        } else {
          // Non-vanity: map to BVO canonical product_type.
          // Primary: catLower (direct Product Category match — works for older feed formats)
          // Fallback: productTypLower (Product Type column — correct for 'General Products'
          //   category rows where the sub-type is in the Product Type column).
          productType = CATEGORY_TYPE_MAP[catLower] || CATEGORY_TYPE_MAP[productTypLower] || null;
        }

        const sku       = itemNumber;
        const vendorSku = itemNumber;

        // ── Price resolution ─────────────────────────────────────────
        /* Our landed cost from JM — derived, not quoted per item. Six
           invoice lines across three SKUs and two quotes put it at exactly
           32.400% of MSRP, identical to three decimals regardless of size
           or price point. A second quote set sat at exactly 33.300%: a
           different tier, same formula.

           If the tier changes, change JM_COST_FACTOR and re-run the
           backfill in migration 018. Do not hand-edit rows — cost is
           derived and a manual value would be overwritten on the next
           import anyway. */
        // JM pricing model: price = MAP, compare_price = MSRP.
        //
        // Back-calc rule (derived from 4,761 products that have both values):
        //   MAP / MSRP = 66.0% across every product type (range 65.85–67.85%).
        //   JM computes MAP as MSRP × 0.66. When MAP is missing from the feed,
        //   we back-calculate: MAP = round(MSRP × 0.66, 2).
        //
        // Samples:          price = $9.99 flat (covers postage), active on site
        // Has MAP:          price = MAP,           compare_price = MSRP
        // No MAP, has MSRP: price = MSRP × 0.66,  compare_price = MSRP  (back-calc)
        // No MAP, no MSRP:  price = 0, is_active = 0 (suppressed until priced)
        const mapPrice  = cleanNum(row['MAP Price']);
        const msrpPrice = cleanNum(row['MSRP']);
        let finalPrice, finalCompare;
        if (isSample) {
          finalPrice   = 9.99;
          finalCompare = null;
        } else if (mapPrice !== null) {
          finalPrice   = mapPrice;
          finalCompare = msrpPrice;
        } else if (msrpPrice !== null) {
          finalPrice   = Math.round(msrpPrice * 0.66 * 100) / 100;  // back-calc MAP
          finalCompare = msrpPrice;
        } else {
          finalPrice   = 0;
          finalCompare = null;
        }

        // ── Product core data ────────────────────────────────────────
        /* ── COLOUR SOURCE: two feed columns, not one ──────────────────
           JM puts the finish in a DIFFERENT column depending on product:

             Vanity Base Color/Finish   vanities, cabinets
             Finish/Color of Product    mirrors, faucets, accessories,
                                        components

           This read only the first, so every product that uses the second
           landed with color = NULL. 112 of 120 active mirrors, for example:
           the feed row for 735-M26-BKO carries "Black Onyx" in
           Finish/Color of Product and nothing in Vanity Base Color/Finish.

           Nothing downstream was broken by that. normalize() already maps
           Black Onyx to the black family, and the Color Family Report and
           color_mappings both work. The value simply never reached them —
           the colour filter on /collections/bathroom-mirrors had almost no
           data to work with because this line discarded it at the door.

           Vanity column first: on a vanity BOTH can be populated (cabinet
           paint vs hardware finish) and the cabinet colour is the one
           products.color means. The fallback only fires when the first is
           empty, so no vanity changes. */
        const rawColor = clean(row['Vanity Base Color/Finish'])
                      || clean(row['Finish/Color of Product']);

        /* One call, one place. See colorFamilies.resolveBuckets() for the
           priority order (admin color_mappings, then the curated DUAL_BUCKET
           list, then normalize). Returns { primary, alt[] }. */
        const colorBuckets = resolveBuckets(rawColor, 'cabinet', colorMappings);
        const productData = {
          sku,
          slug:                  slugify(sku),
          vendor_sku:            vendorSku,
          name:                  clean(row['Product Name']),
          brand:                 clean(row['Mfg Name']) || 'James Martin Vanities',
          price:                 finalPrice,
          compare_price:         finalCompare,
          /* NULL, not 0, when there is no MSRP to derive from: a cost of
             zero reads as free rather than as unknown, and 86 products
             (mostly samples and shelves) have no MSRP. Samples are excluded
             outright — their $9.99 covers postage, not goods. */
          cost:                  (!isSample && finalCompare != null)
                                   ? Math.round(finalCompare * JM_COST_FACTOR * 100) / 100
                                   : null,
          long_desc:             clean(row['One Paragraph Product Description']),
          product_type:          productType,
          component_role:        clean(row['Group/Component']),
          vendor_group_id:       clean(row['Group Number']),
          category_id:           categoryId,
          collection_id:         collectionId,
          upc:                   clean(row['UPC Code']),
          country_origin:        clean(row['Country of Origin']),
          warranty:              clean(row['Product Warranty']),
          lead_time_days:        cleanNum(row['In Stock Lead Time']),
          ships_ltl:             ltlMap(row['Ships LTL or Ground?']),
          freight_class:         clean(row['Freight Class']),
          harmonized_code:       clean(row['Harmonized Code']),
          total_ship_weight_lbs: cleanNum(row['Total Shipping Weight']),
          prop65:                yesNo(row['Prop 65 Warning? (Y/N)']),
          release_date:          cleanDate(row['Release Date']),
          status:                rowStatus,
          model:                 clean(row['Collection Name']),
          color:                 rawColor,
          // Audit Fix #1 (July 2026): width written directly to products.width_in
          // (canonical source — Rule 10). Removed from ATTR_MAP / EAV 'size_in'.
          width_in:             cleanNum(row['Product Width']),
          /* Colour family — resolved by colorFamilies.resolveBuckets(), which
             is the ONLY place the priority order lives (Rule 8: one taxonomy,
             one implementation). It returns a primary plus any additional
             buckets the product should also surface under.

             .primary goes here and drives the card swatch — one value, always.
             .alt is written as EAV 'color_family_alt' rows by
             insertColorFamilyAlts() further down, so the column stays the
             canonical answer to "what colour is this" (Rule 10) while the EAV
             answers the different question "which swatches should show it".

             Do not re-implement the order here. If it needs to change, it
             changes in colorFamilies.js and every caller follows. */
          color_family:          colorBuckets.primary,
          is_active:             (rowStatus !== 'active' || finalPrice === 0) ? 0 : 1,
          is_new:                0,
          is_featured:           0,
        };

        // Apply server-side SEO + GMC defaults (mirrors browser auto-fill rule):
        // fills empty fields only; never overwrites existing values.
        // identifier_exists is always recalculated from resolved upc/mpn.
        applyProductSeoDefaults(productData);
        applyGmcDefaults(productData);

        if (dry) {
          imported++;
          if (onProgress) onProgress(imported, total);
          continue;
        }

        const productId = await upsertProduct(conn, productData);
        if (!productId) throw new Error(`Could not get product ID for SKU ${sku}`);

        // ── EAV attributes ───────────────────────────────────────────
        for (const [jmCol, [attrKey, type]] of Object.entries(ATTR_MAP)) {
          const raw = row[jmCol];
          if (raw === null || raw === undefined || raw === '') continue;
          let textVal = null, numVal = null;
          if (type === 'bool') {
            numVal  = yesNo(raw);
            textVal = numVal ? 'Yes' : 'No';
          } else if (type === 'num') {
            numVal  = cleanNum(raw);
            textVal = numVal !== null ? String(numVal) : null;
          } else {
            textVal = clean(raw);
          }
          await replaceAttr(conn, productId, attrKey, textVal, numVal);
        }

        /* Additional colour swatches this product should also appear under.
           colorBuckets.primary already went to products.color_family in the
           upsert above; this writes the rest. Called unconditionally so the
           DELETE inside clears stale rows when a colour stops bleeding. */
        await insertColorFamilyAlts(conn, productId, colorBuckets.alt);

        /* Radius Cut depth — override JM's wrong value. See RC_DEPTH above.
           Written AFTER the ATTR_MAP loop so it wins over 'Product Depth'
           whatever the feed says. */
        if (isRadiusCut(sku, row['Top Reference SKU 1'])) {
          await replaceAttr(conn, productId, 'depth_in', String(RC_DEPTH), RC_DEPTH);
        }

        // ── Style — multi-value via JM_STYLE_MAP ─────────────────────
        // Removed from ATTR_MAP. insertStyleAttrs() applies JM_STYLE_MAP
        // and inserts one EAV row per BVO style bucket. (Fix JM-2)
        const rawTheme = clean(row['Theme (Contemporary/Modern, Transitional, Traditional, or Commercial)']);
        await insertStyleAttrs(conn, productId, rawTheme);

        // ── Derived: mount_type (vanities only) ──────────────────────
        // Fix JM-1: BVO canonical = 'Wall Mounted' | 'Floor Standing' | 'Pedestal'
        // Detect from raw JM fields (vanityType, productTypRaw) not from slugified productType.
        if (categoryId === 1) {
          const vtLower  = (vanityType    || '').toLowerCase();
          const ptLower  = (productTypRaw || '').toLowerCase();
          let mountType;
          if (/wall/i.test(vtLower) || /wall/i.test(ptLower)) {
            mountType = 'Wall Mounted';
          } else if (/pedestal|console/i.test(vtLower) || /pedestal|console/i.test(ptLower)) {
            mountType = 'Pedestal';
          } else {
            mountType = 'Floor Standing';
          }
          await replaceAttr(conn, productId, 'mount_type', mountType, null);
        }

        // ── Derived: sink_included (vanities + tops) ─────────────────
        if (categoryId === 1 || categoryId === 7) {
          const rawSinkCount = cleanNum(row['Number of Sinks Included (0, 1, or 2)']);
          if (rawSinkCount !== null) {
            await replaceAttr(conn, productId, 'sink_included', rawSinkCount > 0 ? 'Yes' : 'No', null);
          }
        }

        // ── Bullets ──────────────────────────────────────────────────
        const bullets = [];
        for (let i = 1; i <= 12; i++) {
          const text = clean(row[`Bullet Feature ${i}`]);
          if (text) bullets.push({ order: i, text });
        }
        await replaceBullets(conn, productId, bullets);

        // ── Images ───────────────────────────────────────────────────
        // SheetJS deduplicates repeated "Images" column headers using
        // underscore suffixes: Images, Images_1, Images_2 … Images_29.
        const images = [];
        if (row['Images']) images.push({ url: clean(row['Images']), sort_order: 0 });
        for (let i = 1; i <= 29; i++) {
          const url = clean(row[`Images_${i}`]);
          if (url) images.push({ url, sort_order: i });
        }
        await replaceImages(conn, productId, images, productData.name, sku, cdnMap, imgStats);

        // ── Shipping boxes ────────────────────────────────────────────
        const boxMap = {};
        for (const colName of Object.keys(row)) {
          const parsed = parseBoxColumn(colName);
          if (!parsed) continue;
          const key = `${parsed.component_type}|${parsed.box_number}`;
          if (!boxMap[key]) boxMap[key] = { component_type: parsed.component_type, box_number: parsed.box_number };
          boxMap[key][parsed.field] = cleanNum(row[colName]);
        }
        await replaceShippingBoxes(conn, productId, Object.values(boxMap));

        // ── Certifications ────────────────────────────────────────────
        const certDefs = [
          {
            cert_type:   'UL',
            cert_number: clean(row['James Martin UL Part Number']) || clean(row['UL Part Number']),
            factory_ref: null,
            expires_at:  cleanDate(row['UL Factory/Expiration Date']),
            has:         yesNo(row['UL Certification?']),
          },
          {
            cert_type:   'UPC',
            cert_number: clean(row['UPC Part Number']),
            factory_ref: null,
            expires_at:  cleanDate(row['UPC Factory/Expiration Date']),
            has:         yesNo(row['UPC Certification?']),
          },
          {
            cert_type:   'CUPC',
            cert_number: clean(row['CUPC Part Number']),
            factory_ref: null,
            expires_at:  cleanDate(row['CUPC Factory/Expiration Date']),
            has:         yesNo(row['CUPC Certification?']),
          },
        ];
        await replaceCerts(conn, productId, certDefs.filter(c => c.has || c.cert_number || c.expires_at));

        // ── Documents ─────────────────────────────────────────────────
        await replaceDocs(conn, productId, [
          { doc_type: 'spec_sheet',              url: clean(row['SPEC Sheet']) },
          { doc_type: 'top_spec_sheet',          url: clean(row['Top SPEC Sheet']) },
          { doc_type: 'component_spec_sheet',    url: clean(row['Component SPEC Sheet']) },
          { doc_type: 'assembly_instructions',   url: clean(row['Assembly Instructions']) },
          { doc_type: 'assembly_instructions_2', url: clean(row['Assembly Instructions_1']) },
        ], docMap);

        // ── Component cross-references ────────────────────────────────
        const components = [
          { component_sku: clean(row['Top Reference SKU 1']),       component_role: 'top',       seq: 1 },
          { component_sku: clean(row['Top Reference SKU 2']),       component_role: 'top',       seq: 2 },
          { component_sku: clean(row['Sink Reference SKU']),        component_role: 'sink',      seq: 1 },
          { component_sku: clean(row['Component 1 Reference SKU']), component_role: 'component', seq: 1 },
          { component_sku: clean(row['Component 2 Reference SKU']), component_role: 'component', seq: 2 },
        ].filter(c => c.component_sku);
        await replaceComponents(conn, sku, components);

        // ── Inventory ─────────────────────────────────────────────────
        const rawInv = row['Total Inventory'];
        const totalInventory = cleanNum(rawInv);
        // TEMP DIAG — remove after confirmed working
        if (imported < 3) {
          console.log(`[INV DIAG] SKU=${sku} raw=${JSON.stringify(rawInv)} type=${typeof rawInv} cleaned=${totalInventory}`);
        }
        await upsertInventory(conn, productId, totalInventory);

        // ── Accessories ───────────────────────────────────────────────
        const accRaw     = clean(row['Optional Accessories (Part numbers that would be good accessories for this product)']);
        const accessories = accRaw ? accRaw.split(',').map(s => s.trim()).filter(Boolean) : [];
        await replaceAccessories(conn, sku, accessories);

        imported++;
        if (onProgress) onProgress(imported, total);

      } catch (err) {
        const msg = `SKU ${itemNumber}: ${err.message}`;
        errorList.push(msg);
        errors++;
      }
    }
  } finally {
    if (conn) conn.release();
  }

  /* Surface unmatched product types in the RESULT, not only as a warning
     that scrolls past mid-run. An import that quietly reclassified
     products should not be able to report a clean finish. */
  const unmatchedTypes = getUnmatchedTypes();
  if (unmatchedTypes.length) {
    console.warn(`[JM Import] ⚠️  ${unmatchedTypes.length} unmatched product ` +
                 `type(s) defaulted to bathroom-vanities: ${unmatchedTypes.join(', ')}`);
  }

  logStats('JM Import', imgStats);

  return { imported, skipped, errors, errorList, total, unmatchedTypes,
           images: { mapped: imgStats.mapped, unmapped: imgStats.unmapped,
                     rewritten: imgStats.rewritten, unchanged: imgStats.unchanged,
                     unmappedSkus: [...imgStats.unmappedSkus] } };
}

module.exports = {
  importFromWorkbook,
  getUnmatchedTypes,
  /* Exported for the gate in git_push_jm_lead_image_override.sh, which
     proves the override survives a simulated re-import rather than
     trusting that it does. */
  applyLeadOverride,
  resetImageOverrides,
};

// ── CLI entrypoint (server-only) ──────────────────────────────────────
if (require.main === module) {
  const path = require('path');
  const fs   = require('fs');

  const args      = process.argv.slice(2);
  const xlsxPath  = args.find(a => !a.startsWith('--'));
  const dry       = args.includes('--dry');
  const skuFilter = (args.find(a => a.startsWith('--sku=')) || '').replace('--sku=', '') || null;

  if (!xlsxPath) {
    console.error('Usage: node src/jobs/importJamesMartinFeed.js <path-to-xlsx> [--dry] [--sku=ITEM#]');
    process.exit(1);
  }
  if (!fs.existsSync(xlsxPath)) {
    console.error(`File not found: ${xlsxPath}`);
    process.exit(1);
  }

  console.log(`\n[JM Importer] Reading: ${path.basename(xlsxPath)}`);
  if (dry) console.log('[JM Importer] *** DRY RUN — no DB writes ***\n');

  const wb = XLSX.readFile(xlsxPath, { cellDates: false });

  importFromWorkbook(wb, {
    dry,
    skuFilter,
    onProgress: (n, total) => { if (n % 50 === 0) console.log(`  ${n} / ${total} processed...`); },
  })
    .then(({ imported, skipped, errors }) => {
      console.log('\n[JM Importer] Done.');
      console.log(`  Imported : ${imported}`);
      console.log(`  Skipped  : ${skipped}`);
      console.log(`  Errors   : ${errors}`);
      process.exit(errors > 0 ? 1 : 0);
    })
    .catch(err => {
      console.error('[FATAL]', err);
      process.exit(1);
    });
}
