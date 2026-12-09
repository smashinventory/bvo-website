'use strict';

/**
 * shippingController.js
 * Admin shipping management — WWEX SpeedShip V4 integration.
 *
 * Routes (all under /admin/shipping):
 *   GET  /                 — shipments list
 *   GET  /create           — new shipment form (optional ?orderId=X to pre-fill)
 *   POST /rates            — AJAX: shopFlow → return rate options
 *   POST /book             — AJAX: quoteOrderFlow → book, save to DB
 *   POST /pickup           — AJAX: schedulePickupFlow (SMALLPACK)
 *   POST /cancel           — AJAX: integratedCancelFlow
 *   GET  /document         — proxy documentDownloadFlow → stream PDF
 *   GET  /track/:bol       — AJAX: searchShipmentsFlow for one BOL
 */

const { bvoPool } = require('../config/database');
const wwex        = require('../services/wwexService');
/* Residential and LIFTGATE are separate facts derived from the buyer's
   own answer on checkout page 1. Before 2026-09-28 liftgate was inferred
   from residential, so a commercial address with no dock booked a truck
   that could not unload it. See the header of that file. */
const deliveryLocation = require('../utils/deliveryLocation');
/* Saved origin addresses for the create form's "Pick up from" dropdown.
   The origin was hard-coded in the template until 2026-09-28. */
const pickupCtrl = require('./pickupAddressController');
// Internal distribution of shipping paperwork to our own stores. BVO-sent,
// unrelated to WWEX — they have no API to email a BOL.
const brevo       = require('../services/brevoService');
const carrierRules = require('../services/carrierRules');
/* The one-line-cannot-ride-two-BOLs rule. Extracted so a gate can run it. */
const shipmentAssignment = require('../utils/shipmentAssignment');
/* For contact_email — the address carrier alerts are copied to. Read from
   settings rather than hardcoded here, so changing it is a Theme Editor
   edit and not a deploy, and so there is one definition of "our support
   address" rather than a second copy that drifts from the first. */
const themeSettings = require('../services/themeSettings');

const LAYOUT = { layout: 'layouts/admin', activePage: 'shipping' };

/* ─────────────────────────────────────────────────────────────────
   FIXED 2026-08-31 — these previously used `.catch(() => [])`, which
   swallowed EVERY database error with no log and no signal.

   That is how a booking succeeded at WWEX (BOL ATE34769194) while the
   local INSERT failed on a missing column: the error vanished, execution
   continued, and the UI reported "Shipment Booked". The shipment existed
   at the carrier with no record in our system — no BOL stored, no way to
   void or track it from the admin.

   They still resolve rather than throw (many callers are read paths that
   should degrade to an empty list), but nothing is silent any more.
   For writes that MUST NOT fail silently, use mustQuery() below.
───────────────────────────────────────────────────────────────────*/
function safeQuery(sql, p = []) {
  return bvoPool.query(sql, p).then(([r]) => r).catch(err => {
    console.error('[shipping] safeQuery FAILED:', err.code, err.sqlMessage || err.message);
    console.error('[shipping]   sql:', String(sql).replace(/\s+/g, ' ').slice(0, 200));
    return [];
  });
}
function safeQueryOne(sql, p = []) {
  return bvoPool.query(sql, p).then(([r]) => r[0] || null).catch(err => {
    console.error('[shipping] safeQueryOne FAILED:', err.code, err.sqlMessage || err.message);
    console.error('[shipping]   sql:', String(sql).replace(/\s+/g, ' ').slice(0, 200));
    return null;
  });
}

/** Like safeQuery but THROWS. Use for writes where losing the row is worse
 *  than showing an error — e.g. recording a shipment we already booked. */
function mustQuery(sql, p = []) {
  return bvoPool.query(sql, p).then(([r]) => r);
}

/* ─────────────────────────────────────────────────────────────────
   LIST — /admin/shipping
───────────────────────────────────────────────────────────────────*/
async function index(req, res) {
  try {
    const shipments = await safeQuery(
      `SELECT s.*
       FROM shipments s
       ORDER BY s.created_at DESC LIMIT 200`
    );
    res.render('pages/admin/shipping/index', {
      ...LAYOUT,
      pageTitle: 'Shipments',
      shipments,
      apiMode: wwex.apiMode,
    });
  } catch (err) {
    console.error('[shipping] index error:', err);
    res.status(500).render('pages/admin/shipping/index', {
      ...LAYOUT, pageTitle: 'Shipments',
      shipments: [], apiMode: wwex.apiMode,
      error: err.message,
    });
  }
}

/* ─────────────────────────────────────────────────────────────────
   CREATE FORM — /admin/shipping/create
   Optional ?orderId=X pre-fills recipient address from orders table
───────────────────────────────────────────────────────────────────*/
async function createForm(req, res) {
  const orderId = req.query.orderId || null;
  let prefill              = {};
  let prefillHandlingUnits = [];
  let prefillOrderLines    = [];
  let orderMeta            = null;   // raw order row for the info banner

  if (orderId) {
    // ── Order header ────────────────────────────────────────────
    const order = await safeQueryOne(
      `SELECT o.id, o.order_number, o.status, o.total,
              o.ship_first_name, o.ship_last_name,
              o.ship_address1, o.ship_address2,
              o.ship_city, o.ship_state, o.ship_zip,
              /* The DELIVERY facts, collected on checkout page 1 and
                 never read here until 2026-09-26. ship_phone is the
                 number the buyer was told the carrier would call to
                 schedule; c.phone is the account holder's and is NULL on
                 every guest order. */
              o.ship_phone, o.ship_phone_ext, o.ship_address_type,
              /* guest_email is the ONLY email on a guest order. c.email
                 below is NULL for them - the same defect the phone had. */
              o.guest_email,
              COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name,
              c.email AS email,
              c.phone AS phone
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ? LIMIT 1`, [orderId]
    );

    if (order) {
      orderMeta = order;
      const fullName = order.ship_first_name
        ? [order.ship_first_name, order.ship_last_name].filter(Boolean).join(' ')
        : order.customer_name || '';
      prefill = {
        orderId:    order.id,
        orderNum:   order.order_number || `#${order.id}`,
        company:    '',
        name:       fullName,
        address1:   order.ship_address1 || '',
        address2:   order.ship_address2 || '',
        city:       order.ship_city     || '',
        state:      order.ship_state    || '',
        zip:        order.ship_zip      || '',
        /* DELIVERY phone first, account phone second.

           This read `order.phone` alone, which is c.phone from the
           customers table - NULL on every guest order, so the field
           arrived empty and WWEX rejects a booking with
           "Destination Phone is required". Worse, when it was filled it
           was the wrong number: the buyer is told on checkout page 1
           that ship_phone is what the carrier calls to schedule. */
        phone:      order.ship_phone || order.phone || '',
        phoneExt:   order.ship_phone_ext || '',
        /* Same trap as the phone, one field over. This read c.email
           alone, which is NULL on every guest order.
           
           It is not cosmetic: SHIPPING_WWEX_BRIEF.md is explicit that
           `emailList` is REQUIRED and does NOT fall back to
           destinationAddress.contactList[].email. No email here means the
           customer gets no delivery notifications from the carrier at
           all - and freight delivery is appointment-based. */
        email:      order.guest_email || order.email || '',
        /* Residential is the buyer's own answer from page 1, not a guess
           from the address. Note there is NO residentialDeliveryFlag in
           the WWEX API; residential delivery IS the locationType. */
        residential: deliveryLocation.isResidential(order.ship_address_type),

        /* ── LIFTGATE IS A SEPARATE FACT, AND THAT IS THE FIX ─────────
           This used to be inferred: create.ejs's onResidentialChange()
           set liftgate whenever residential was ticked, and nothing set
           it otherwise. So COMMERCIAL meant NO LIFTGATE — and until
           2026-09-28 "Commercial" was the only non-residential option on
           the checkout form, described as "a business with a loading
           dock or forklift".

           An office, studio or retail unit is commercial with neither.
           Those orders booked a truck with no liftgate, and a 200-400 lb
           crate cannot come off a trailer without one. Redelivery,
           storage, and a customer who answered as honestly as the form
           allowed.

           Now derived from the address type directly: a liftgate unless
           the buyer told us they have a dock or forklift. Passed through
           so the create form can pre-tick it rather than the operator
           having to remember. */
        liftgate: deliveryLocation.needsLiftgate(order.ship_address_type),

        /* The RAW value, so the form can show the operator what the
           buyer actually picked. An unticked liftgate box with no
           explanation looks like an oversight, and the safe-looking
           reaction — ticking it — is the one that throws the signal
           away. Null when the order predates the question. */
        addressType: order.ship_address_type || null,

        reference1: `Order ${order.order_number || '#'+order.id}`,
      };

      // ── Line items with product IDs ──────────────────────────
      const lineItems = await safeQuery(
        `SELECT
           oi.id    AS order_item_id,
           oi.name  AS product_name,
           oi.qty   AS quantity,
           p.id     AS product_id,
           p.sku,
           p.vendor_sku,
           p.upc,
           p.total_ship_weight_lbs,
           p.freight_class,
           p.ships_ltl
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ?
         ORDER BY oi.id ASC`, [orderId]
      );

      /* The order's lines, for the per-pallet product picker. SEPARATE
         from prefillHandlingUnits on purpose: handling units are the
         CARRIER's view (how many pallets, what they weigh) and lines are
         OURS (what the customer bought, what they will track). One line
         can sit on one pallet, several lines can share a pallet, and one
         line's qty can split across two shipments. Conflating the two is
         why the form previously forced one pallet per product. */
      /* What is ALREADY on a live shipment for this order. An order can
         carry several shipments — 3 of 5 items now, the 2 backordered ones
         when they land — but a single unit must never ride on two BOLs.
         Voided shipments are excluded: voiding gives the units back.

         Read from the DB rather than trusted from the form, because the
         operator may have booked the earlier shipment days ago in another
         session. The form uses this to disable lines that are fully
         spoken for and to cap the ones partly shipped. */
      const already = await safeQuery(
        `SELECT si.order_item_id, SUM(si.qty) AS assigned,
                GROUP_CONCAT(DISTINCT COALESCE(s.bol_number, CONCAT('#', s.id))
                             ORDER BY s.id SEPARATOR ', ') AS bols
           FROM shipment_items si
           JOIN shipments s ON s.id = si.shipment_id
          WHERE s.order_id = ?
            AND s.status <> 'voided'
          GROUP BY si.order_item_id`, [orderId]
      );
      const assignedMap = new Map(
        already.map(r => [Number(r.order_item_id), { qty: Number(r.assigned) || 0, bols: r.bols || '' }])
      );

      prefillOrderLines = lineItems.map(li => {
        const prior = assignedMap.get(Number(li.order_item_id)) || { qty: 0, bols: '' };
        const qty   = li.quantity || 1;
        return {
          id:   li.order_item_id,
          name: li.product_name || li.vendor_sku || li.sku || `Line ${li.order_item_id}`,
          sku:  li.vendor_sku || li.sku || '',
          qty,
          /* Units of this line already on a non-voided shipment, and where.
             remaining === 0 means the line is done — the picker greys it out
             and names the BOL, so "why can't I add it" has an answer on the
             screen instead of in a support call. */
          assigned:  prior.qty,
          remaining: Math.max(0, qty - prior.qty),
          priorBols: prior.bols,
        };
      });

      /* Pallets are only pre-built for what is still unshipped. Seeding a
         pallet for an item already on another BOL is how an operator
         double-ships it without noticing. */
      const unshipped = new Set(
        prefillOrderLines.filter(l => l.remaining > 0).map(l => Number(l.id))
      );

      // ── Build one Handling Unit per shipping box ──────────────
      // Each row in product_shipping_boxes = one physical carton shipped
      for (const item of lineItems) {
        /* Fully shipped already — no pallet for it. The line still appears
           in the picker (greyed, with its BOL) so the operator can see it
           was handled rather than wonder where it went. */
        if (!unshipped.has(Number(item.order_item_id))) continue;

        const sku  = item.vendor_sku || item.sku || item.upc || '';
        const name = item.product_name || sku || '';
        const qty  = item.quantity || 1;

        if (item.product_id) {
          const boxes = await safeQuery(
            `SELECT component_type, box_number,
                    ship_height_in, ship_width_in, ship_depth_in, gross_weight_lbs
             FROM product_shipping_boxes
             WHERE product_id = ?
             ORDER BY component_type, box_number`, [item.product_id]
          );

          if (boxes.length) {
            for (const box of boxes) {
              prefillHandlingUnits.push({
                huType:        'PLT',
                count:         qty,
                stackable:     false,
                length:        box.ship_depth_in  ? Math.ceil(box.ship_depth_in)  : null,
                width:         box.ship_width_in  ? Math.ceil(box.ship_width_in)  : null,
                height:        box.ship_height_in ? Math.ceil(box.ship_height_in) : null,
                grossWeight:   box.gross_weight_lbs ? Math.round(box.gross_weight_lbs) : null,
                productName:   name,
                sku:           sku,
                /* Which order line this pallet was built FROM. Seeds the
                   product multi-select so the operator starts from the
                   obvious answer (one line per pallet) and only has to
                   touch it when consolidating. Carried as an array
                   because after consolidation one pallet holds many. */
                orderItemIds:  item.order_item_id ? [item.order_item_id] : [],
                componentType: box.component_type || '',
                boxNumber:     box.box_number     || 1,
                commodities: [{
                  description:  name,
                  nmfcCode:     '',
                  freightClass: item.freight_class || '',
                  pieces:       qty,
                  pieceType:    'CARTON',   // WWEX commodityType — 'CTN' is not a valid value
                  weight:       box.gross_weight_lbs ? Math.round(box.gross_weight_lbs) : null,
                }],
              });
            }
            continue;
          }
        }

        // Fallback: no product linked or no shipping boxes — use product totals
        prefillHandlingUnits.push({
          huType:      'PLT',
          count:       qty,
          stackable:   false,
          length:      null,
          width:       null,
          height:      null,
          grossWeight: item.total_ship_weight_lbs ? Math.round(item.total_ship_weight_lbs * qty) : null,
          productName: name,
          sku:         sku,
          orderItemIds: item.order_item_id ? [item.order_item_id] : [],
          commodities: [{
            description:  name,
            nmfcCode:     '',
            freightClass: item.freight_class || '',
            pieces:       qty,
            pieceType:    'CARTON',   // WWEX commodityType — 'CTN' is not a valid value
            weight:       item.total_ship_weight_lbs ? Math.round(item.total_ship_weight_lbs * qty) : null,
          }],
        });
      }
    }
  }

  /* Saved pickup addresses for the origin dropdown. Awaited rather than
     fire-and-forget: the template branches on whether the list is empty,
     and an empty list is a legitimate state (before the migration runs)
     that simply hides the selector and leaves the fields as typed.

     listActive() swallows its own errors and returns [] — a database
     hiccup must not take the shipping screen down, because the operator
     can still type an address by hand. */
  const pickupAddresses = await pickupCtrl.listActive();

  res.render('pages/admin/shipping/create', {
    ...LAYOUT,
    pageTitle:           'Create Shipment',
    prefill,
    prefillHandlingUnits,
    prefillOrderLines,
    orderMeta,
    apiMode:             wwex.apiMode,
    orderId,
    defaultType:         'LTL',
    pickupAddresses,
    /* Computed here, not in the template. The view used to call
       new Date().toISOString() — UTC — so an evening shipment set-up
       pre-filled TOMORROW's date. See carrierRules.todayInTz(). */
    defaultShipDate:     carrierRules.todayInTz(),
    /* The address carrier alerts are copied to, so we see Booked / Picked
       Up / Out for Delivery on every shipment without waiting for the
       customer to forward one. Resolved here, not in the template:
       settings may be missing a value on a fresh install, and the fallback
       belongs with the other server-side defaults. */
    notifyCc: (themeSettings.get() || {}).contact_email || 'support@bathroomvanitiesoutlet.com',
  });
}

/* ─────────────────────────────────────────────────────────────────
   RATE SHOP — POST /admin/shipping/rates  (AJAX)
   Body: { productType, origin, destination, items[] }
───────────────────────────────────────────────────────────────────*/
function _wwexDate(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ─────────────────────────────────────────────────────────────────
   WWEX locationType — the ONLY accepted values.
   Verified against SpeedshipAPI V4 Staging.postman_collection.json
   (/LTL/DOMESTIC/shopFlow, originAddress.locationType comment).
   'PIER_PORT_WARF' is spelled that way in the WWEX docs (sic).
   Anything not in this list is rejected/ignored by WWEX, so we
   whitelist rather than pass user input straight through.
───────────────────────────────────────────────────────────────────*/
const WWEX_LOCATION_TYPES = [
  'COMMERCIAL', 'AIRPORT', 'CONTAINER_FREIGHT_STATION', 'CONSTRUCTION',
  'DISTRIBUTION_CENTER', 'PIER_PORT_WARF', 'LIMITED_ACCESS',
  'GOVERNMENT_FACILITY', 'SECURED_LOCATION', 'RESIDENTIAL', 'TRADESHOW',
];

/** Return a valid WWEX locationType or null. Never passes junk to the API. */
function _locationType(v) {
  if (!v) return null;
  const up = String(v).toUpperCase().trim();
  return WWEX_LOCATION_TYPES.includes(up) ? up : null;
}

/** WWEX supports up to 3 address lines. Build the list from whatever we have. */
function _addressLines(a) {
  return [a.address1, a.address2, a.address3].filter(Boolean).slice(0, 3);
}

/* ─────────────────────────────────────────────────────────────────
   Phone normalisation — DIGITS ONLY.

   WWEX rejects formatted numbers with
     "Invalid Origin/Destination phone; exception: AppException"
   A number stored as "(404) 555-0349" or "404-555-0349" is 12–14
   characters, so it passed the old length check and the digits-only
   validation, but was TRANSMITTED with its punctuation intact.

   Rules:
     • strip everything that is not a digit
     • drop a leading US country code so 1XXXXXXXXXX becomes XXXXXXXXXX
     • return '' for anything that cannot be a real number, so the
       required-phone guards fire with a clear message instead of WWEX
       rejecting the booking
     • cap at 15 digits per the documented field limit
───────────────────────────────────────────────────────────────────*/
function _phone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);   // US country code
  if (d.length < 10) return '';                               // too short to be valid
  return d.slice(0, 15);
}

/* ─────────────────────────────────────────────────────────────────
   WWEX packagingType / commodityType — one shared enum (19 values).
   Verified against the Postman collection. NOTE: there is no 'OTH'.
   The legacy map translates BVO's old 3-letter codes, which were
   invented before the enum was known, so existing saved data and
   any cached form state keep working.
───────────────────────────────────────────────────────────────────*/
const WWEX_PACKAGING_TYPES = [
  'BAG', 'BALE', 'BOX', 'BUNDLE', 'CARTON', 'CASE', 'CRATE', 'CYLINDER',
  'DRUM', 'PAIL', 'PLT', 'PIECES', 'REEL', 'ROLL', 'SKID', 'TANK',
  'TOTE', 'TRAILER', 'TUBE',
];

const _LEGACY_PACKAGING = {
  DRM: 'DRUM',   // BVO legacy → WWEX
  RLL: 'ROLL',
  SKD: 'SKID',
  OTH: 'PIECES', // 'Other' is not a WWEX value; PIECES is the closest generic
  PALLET: 'PLT',
  PIECE: 'PIECES',
};

/** Return a valid WWEX packaging/commodity type, defaulting when unrecognised. */
function _packagingType(v, fallback = 'PLT') {
  const up = String(v || '').toUpperCase().trim();
  if (!up) return fallback;
  if (WWEX_PACKAGING_TYPES.includes(up)) return up;
  return _LEGACY_PACKAGING[up] || fallback;
}

async function getRates(req, res) {
  try {
    const { productType = 'LTL', origin, destination, handlingUnits = [], items = [], service } = req.body;
    // Support both new handlingUnits[] (two-layer) and legacy items[] (flat)
    const hus = handlingUnits.length ? handlingUnits : items;
    // Use client-supplied date (yyyy-MM-dd) or fall back to now
    const rawDate = req.body.shipmentDate;
    const shipmentDate = rawDate ? `${rawDate} 08:00:00` : _wwexDate(new Date());

    let shopPayload;

    if (productType === 'SMALLPACK') {
      shopPayload = {
        productType: 'SMALLPACK',
        returnSelectedServiceOnly: false,
        service: service || null,
        shipment: {
          shipmentDate,
          adultSignatureRequiredFlag: false,
          destinationAddress: {
            address: {
              addressLineList: [destination.address1].filter(Boolean),
              locality:    destination.city,
              region:      destination.state,
              postalCode:  destination.zip,
              countryCode: destination.country || 'US',
              companyName: destination.company || '',
              phone:       _phone(destination.phone),
              contactList: [{ firstName: '', lastName: destination.name || '', phone: _phone(destination.phone), email: destination.email || '', extension: null }],
            },
          },
          handlingUnitList: hus.map(pkg => ({
            billedDimension: {
              length: { value: pkg.length || null, unit: 'IN', dimensionType: 'NET' },
              width:  { value: pkg.width  || null, unit: 'IN' },
              height: { value: pkg.height || null, unit: 'IN' },
            },
            packagingType:     '02',
            packagingTypeName: 'Custom',
            quantity:          pkg.count || pkg.quantity || 1,
            shippedItemList: [{
              additionalHandlingFeeFlag: false,
              weight: { value: pkg.grossWeight || pkg.weight || 0, unit: 'LBS' },
            }],
          })),
          originAddress: {
            address: {
              addressLineList: [origin.address1].filter(Boolean),
              locality:    origin.city,
              region:      origin.state,
              postalCode:  origin.zip,
              countryCode: origin.country || 'US',
              companyName: origin.company || '',
              phone:       _phone(origin.phone),
              contactList: [{ firstName: '', lastName: origin.name || '', phone: _phone(origin.phone) }],
            },
          },
        },
      };
    } else {
      // LTL — field names from official Postman collection
      const b = req.body;
      const totalHUWeight = hus.reduce((sum, hu) => sum + (Number(hu.grossWeight || hu.weight) || 0), 0);
      const totalHUCount  = hus.reduce((sum, hu) => sum + (Number(hu.count || hu.quantity)     || 1), 0);
      // Insurance — WWEX requires 4 co-dependent fields when insuring.
      // Field names verified against SpeedshipAPI V4 Staging.postman_collection.json
      // (/LTL/DOMESTIC/shopFlow). See SHIPPING_WWEX_BRIEF.md.
      const insureOn  = !!b.insure && Number(b.declaredValue) > 0;
      const insurance = insureOn ? {
        insuranceRequestFlag:     true,
        // 406 = Furniture & Large Items — correct category for vanities/cabinets.
        // Other valid: 400 General Merchandise, 407 Stonework, 408 Fragile Items.
        insuredCommodityCategory: b.insuredCategory || '406',
        insuredItemConditions:    'NEW',
        totalDeclaredValue:       { unit: 'USD', value: String(b.declaredValue) },
        insuredMarksNumbers:      '',
      } : { insuranceRequestFlag: false };

      // Handling charge — { value, unit } where unit is AMOUNT or PERCENT.
      const handlingCharge = (b.handlingCharge && Number(b.handlingChargeValue) > 0)
        ? { handlingCharge: {
              value: String(b.handlingChargeValue),
              unit:  b.handlingChargeUnit === 'PERCENT' ? 'PERCENT' : 'AMOUNT',
            } }
        : {};

      shopPayload = {
        productType: 'LTL',
        shipment: {
          shipmentDate,
          appointmentDeliveryFlag:      !!b.appointment,
          // FIXED 2026-08-31: these two were crossed. "Hold Shipment at Terminal"
          // (a delivery service) is holdAtTerminalFlag; "Drop Shipment at Terminal"
          // (a pickup service) is carrierTerminalPickupFlag. Previously
          // holdAtTerminalFlag was fed by dropAtTerminal and acc_holdAtTerminal
          // was ignored entirely.
          holdAtTerminalFlag:           !!b.holdAtTerminal,
          carrierTerminalPickupFlag:    !!b.dropAtTerminal,
          insideDeliveryFlag:           !!b.insideDelivery,
          insidePickupFlag:             !!b.insidePickup,
          liftgateDeliveryFlag:         !!b.liftgateDelivery,
          liftgatePickupFlag:           !!b.liftgatePickup,
          residentialPickupFlag:        !!b.residentialPickup,
          // NOTE: there is NO residentialDeliveryFlag in the WWEX API.
          // Residential DELIVERY is expressed as
          // destinationAddress.locationType = 'RESIDENTIAL' (set below).
          constructionSiteDeliveryFlag: !!b.constructionDelivery,
          constructionSitePickupFlag:   !!b.constructionPickup,
          notifyBeforeDeliveryFlag:     !!b.notifyBeforeDelivery,
          // CONFIRMED BY WWEX SUPPORT 2026-08-31 — these ARE real API fields.
          // They are absent from the Postman collection, which is why an
          // earlier pass concluded they were unsupported and left the UI
          // checkboxes disconnected.
          groceryConsolidationPickupFlag:   !!b.groceryPickup,
          groceryConsolidationDeliveryFlag: !!b.groceryDelivery,
          // FIXED 2026-08-31: read b.protectFromFreeze (what create.ejs actually
          // sends). Was reading b.protectionFromCold, which is never sent.
          protectionFromColdFlag:       !!b.protectFromFreeze,
          // FIXED 2026-08-31: was hardcoded false, ignoring the checkbox.
          sortAndSegregateFlag:         !!b.sortAndSegregate,
          tradeshowDeliveryFlag:        !!b.tradeshowDelivery,
          tradeshowDeliveryName:        b.tradeshowDeliveryName || '',
          tradeshowPickupFlag:          !!b.tradeshowPickup,
          tradeshowPickupName:          b.tradeshowPickupName   || '',
          marksNumbers:                 b.marksNumbers || '',
          ...insurance,
          ...handlingCharge,
          totalHandlingUnitCount: totalHUCount,
          totalWeight: { value: totalHUWeight, unit: 'LB' },
          originAddress: {
            address: {
              addressLineList: _addressLines(origin),
              locality:    origin.city,
              region:      origin.state,
              postalCode:  String(origin.zip || '').trim().slice(0, 5),
              countryCode: origin.country || 'US',
              ...(origin.company ? { companyName: origin.company } : {}),
              contactList: [{
                firstName:   '',
                lastName:    (origin.name  || '').slice(0, 35),
                phone:       _phone(origin.phone),
                contactType: 'SENDER',
              }],
            },
            // Pickup/Limited Access Location Type — SpeedShip exposes this
            // separately from the delivery one. Whitelisted to the WWEX enum.
            locationType: _locationType(origin.locationType),
          },
          destinationAddress: {
            address: {
              addressLineList: _addressLines(destination),
              locality:    destination.city,
              region:      destination.state,
              postalCode:  String(destination.zip || '').trim().slice(0, 5),
              countryCode: destination.country || 'US',
              ...(destination.company ? { companyName: destination.company } : {}),
              contactList: [{
                firstName:   '',
                lastName:    (destination.name  || '').slice(0, 35),
                phone:       _phone(destination.phone),
                contactType: 'RECEIVER',
              }],
            },
            // Delivery/Limited Access Location Type. This is ALSO how residential
            // delivery is signalled — there is no residentialDeliveryFlag in the API.
            // If the user ticked "Residential", force RESIDENTIAL regardless of
            // whatever else the dropdown holds.
            locationType: (b.residential || b.residentialDelivery)
              ? 'RESIDENTIAL'
              : _locationType(destination.locationType),
          },
          handlingUnitList: hus.map(hu => {
            const comm0    = (hu.commodities && hu.commodities[0]) || {};
            const huWeight = Number(hu.grossWeight || hu.weight) || 0;
            const items    = (hu.commodities && hu.commodities.length) ? hu.commodities : [comm0];

            // Per-commodity weight. WWEX requires a weight on every shippedItem.
            // FIXED 2026-08-31: previously every commodity inherited the FULL handling
            // unit weight, so a 2-commodity pallet reported 2× its true weight.
            // Now: use the commodity's own weight when entered; otherwise split the
            // handling-unit weight evenly so the items sum back to the HU weight.
            const entered   = items.reduce((s, c) => s + (Number(c.weight) || 0), 0);
            const missing   = items.filter(c => !(Number(c.weight) > 0)).length;
            const perItemLB = missing > 0
              ? Math.max(0, (huWeight - entered)) / missing
              : 0;

            // isMixedClass must be true when the HU carries more than one freight class.
            const classes = [...new Set(
              items.map(c => String(c.freightClass || comm0.freightClass || '')).filter(Boolean)
            )];

            return {
              packagingType: _packagingType(hu.huType || hu.packagingType),
              quantity:      Number(hu.count || hu.quantity) || 1,
              isStackable:   !!(hu.stackable || hu.isStackable),
              isMixedClass:  classes.length > 1,
              weight: { value: huWeight, unit: 'LB' },
              ...(hu.length && hu.width && hu.height ? {
                billedDimension: {
                  length: { value: String(hu.length), unit: 'in' },
                  width:  { value: String(hu.width),  unit: 'in' },
                  height: { value: String(hu.height), unit: 'in' },
                  dimensionType: 'NET',
                },
              } : {}),
              shippedItemList: items.map(c => ({
                commodityClass:       c.freightClass || comm0.freightClass || '',
                commodityDescription: c.description  || comm0.description  || '',
                // Piece Type. WWEX calls this commodityType; same enum as packagingType.
                commodityType:        _packagingType(c.pieceType, 'BOX'),
                // NMFCNbr: base number only (strip the -NN suffix), max 10 chars.
                NMFCNbr:              ((c.nmfcCode || hu.nmfcCode || '').split('-')[0] || '').slice(0, 10) || null,
                quantity:             String(c.pieces || 1),
                isHazMat:             !!c.isHazMat,
                hazMatItemInfo:       null,
                weight: {
                  value: Number(c.weight) > 0 ? Number(c.weight) : Number(perItemLB.toFixed(2)),
                  unit:  'LB',
                },
              })),
            };
          }),
        },
      };
    }

    console.log('[shipping] shopFlow payload:', JSON.stringify(shopPayload, null, 2));

    /* ── ?diag=1 — inspect the RAW WWEX response ───────────────────
       SpeedShip's own UI shows carrier rules that never reach us: RL
       Carriers puts a BLOCKING modal on rate selection about labeling every
       handling unit, and TForce shows an inline 3pm pickup cutoff. Verified
       2026-09-03 across all 12 carriers on one lane — only those two.

       We map each offer down to nine fields and discard the rest, so if
       WWEX does return that text we would never have noticed. This answers
       it from the browser's network tab, which the server log cannot be
       read from without hPanel access.

       OFF unless asked for. Admin-only regardless (router.use(requireAdmin),
       routes/admin.js:32). Never enabled by default, and the push script
       fails if that changes. Delete once the question is settled. */
    const diag = req.query.diag === '1' || req.body?.diag === '1';
    if (diag) console.log('[shipping] getRates: DIAG requested');
    const result = await wwex.shopFlow(shopPayload, productType, { diag });

    /* ── Carrier rules WWEX does not return ────────────────────────────
       Booking-time warnings only. This DOES NOT and MUST NOT touch
       ship_date — the decision was warn, do not change. An unconfirmed
       cutoff must never silently move a date somebody entered on purpose.

       Wrapped in its own try/catch on top of carrierRules' own safe reads:
       a rate shop that already succeeded must not be turned into a failure
       by an advisory feature. Worst allowed outcome is a missing warning. */
    let carrierWarnings = [];
    try {
      if (result.ok && Array.isArray(result.rates) && result.rates.length) {
        const scacs = [...new Set(result.rates.map(r => r.scac || r.carrier).filter(Boolean))];
        const warn = await carrierRules.getBookingWarnings(scacs, {
          originState: b.origin && b.origin.state,
          shipDate:    b.shipmentDate,
        });
        if (warn.size) {
          carrierWarnings = [...warn.values()];
          // Attach to the matching rate rows so the UI can render in place.
          result.rates.forEach(r => {
            const hit = warn.get(String(r.scac || r.carrier || '').toUpperCase());
            if (hit) r.cutoffWarning = hit;
          });
        }
      }
    } catch (ruleErr) {
      console.error('[shipping] carrier rules lookup failed (rates unaffected):', ruleErr.message);
    }

    // Return the original shipment object so the client can echo it back in quoteOrderFlow.
    // WWEX requires the full shipment (handlingUnitList, freight flags, etc.) in the booking.
    res.json({ ...result, shopShipment: shopPayload.shipment || null, carrierWarnings });
  } catch (err) {
    console.error('[shipping] getRates error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   REMOVED 2026-08-31 — buildAccessorials()

   This function built an array of { code, description } accessorial
   objects (INP/LGP/RES/HAT/…). It was defined here but NEVER CALLED
   from anywhere in the codebase, so every accessorial it mapped was
   silently discarded.

   It was also the wrong shape: WWEX SpeedShip V4 does not take an
   accessorial code list. Each accessorial is an individual boolean
   flag on `shipment` (liftgateDeliveryFlag, holdAtTerminalFlag, …),
   and residential delivery is not a flag at all — it is
   destinationAddress.locationType = 'RESIDENTIAL'.

   All accessorials are now wired directly into the shopFlow payload
   in getRates(). Do not reintroduce a code-list builder.

   UPDATE 2026-08-31 — WWEX support answered both open items:

   • Grocery Consolidation IS supported. The fields are
     groceryConsolidationPickupFlag / groceryConsolidationDeliveryFlag
     (booleans). They are simply missing from the Postman collection.
     Now wired in getRates().

   • Billing terms are NOT a request field and never will be. Freight
     Terms are ALWAYS "Bill Third Party" with a fixed remit-to address:
         Carrier Payment Processing
         P O Box 192629, Dallas, TX 75219
         Customer Number: W0002746112
     The BVO billing dropdown was therefore misleading — it implied a
     choice that does not exist. Replaced with a fixed display.
───────────────────────────────────────────────────────────────────*/

/* ─────────────────────────────────────────────────────────────────
   BOOK — POST /admin/shipping/book  (AJAX)
   Body: { productType, productTransactionId, offerId, shipment{...}, orderId? }
───────────────────────────────────────────────────────────────────*/
async function bookShipment(req, res) {
  try {
    const {
      productType = 'LTL',
      productTransactionId,
      offerId,
      // Accepted from the client but INTENTIONALLY NOT SENT to WWEX — the field
      // shipmentOfferedProductId does not exist in the V4 Postman collection.
      // Kept in the signature so the client contract is unchanged; still stored
      // on the shipments row for our own service-level record.
      offeredProductId  = null,
      shipment,
      orderId         = null,
      /* [{ orderItemId, qty }] — which of the order's lines are on this
         BOL. OURS, not the carrier's: never added to the WWEX payload.
         Defaults to [] so an older client, or a shipment booked with no
         order attached, books exactly as before. */
      lineItems       = [],
      carrier           = '',
      carrierScac       = '',   // WWEX primaryVendor.scac — the carrier_rules join key
      serviceLevel      = '',
      totalCharge       = 0,
      /* The split behind totalCharge. The client has sent these since
         2026-11-30; until the 2026-12-01 migration there was nowhere to
         put them and they were silently dropped.

         totalCharge stays the billed figure and is what every existing
         report reads. These decompose it, because the split cannot be
         recovered later: one observation ($3,304.55 declared -> $35.00)
         fits both a flat fee and a ~1.06% rate, and subtracting a
         remembered $35 would be wrong on every other declared value.

         Defaulting to null, not 0. A booking from an older client that
         does not send them must record "not known" rather than claim the
         shipment carried no insurance. */
      freightCharge     = null,
      insuranceCharge   = null,
      insured           = null,
      estimatedDelivery = null,   // from the selected rate — stored as est_delivery
      schedulePickup  = false,
      pickupDate      = null,
      pickupReadyTime = '08:00:00',
      pickupCloseTime = '17:00:00',
    } = req.body;

    if (!productTransactionId || !offerId) {
      return res.status(400).json({ ok: false, error: 'productTransactionId and offerId are required.' });
    }

    // ── Book ────────────────────────────────────────────────────
    // Default pickup date = today if not provided
    const pDate = pickupDate || new Date().toISOString().split('T')[0];

    /* REWRITTEN 2026-08-31 — quoteOrderFlow.shipment is NOT a full echo of the
       shopFlow shipment. Per the V4 Postman collection (/LTL/DOMESTIC/
       quoteOrderFlow) it contains ONLY:
         originAddress, destinationAddress, shipmentReferenceList,
         pickupSpecialInstructions, deliverySpecialInstructions,
         handlingSpecialInstructions
       No handlingUnitList, no freight flags, no weights, no shipmentDate —
       WWEX already has all of that against the productTransactionId from the
       rate shop. Previously BVO echoed the entire shopFlow shipment here,
       sending far more than the endpoint accepts.

       Also removed: shipmentOfferedProductId. It does not appear anywhere in
       the Postman collection. Only shipmentProductTransactionId + shipmentOfferId
       are documented. See SHIPPING_WWEX_BRIEF.md corrections section. */

    /** Reshape an address for quoteOrderFlow: address-level phone is REQUIRED
     *  here (unlike shopFlow), and contacts carry email + extension. */
    const _bookAddr = (a, contactType) => {
      const addr    = (a && a.address) || {};
      const contact = (addr.contactList && addr.contactList[0]) || {};
      // Digits only — WWEX rejects formatted numbers with
      // "Invalid Origin/Destination phone". See _phone().
      const phone   = _phone(contact.phone || addr.phone);
      return {
        address: {
          addressLineList: (addr.addressLineList || []).filter(Boolean).slice(0, 3),
          locality:    addr.locality    || '',
          region:      addr.region      || '',
          postalCode:  String(addr.postalCode || '').trim().slice(0, 5),
          countryCode: addr.countryCode || 'US',
          companyName: addr.companyName || '',
          phone,                                   // Required at address level
          contactList: [{
            firstName:   (contact.firstName || '').slice(0, 35),
            lastName:    (contact.lastName  || '').slice(0, 35),
            phone,
            contactType,
            email:       contact.email     || '',
            extension:   contact.extension || null,
          }],
        },
      };
    };

    const bookShipmentObj = {
      originAddress:      _bookAddr(shipment && shipment.originAddress,      'SENDER'),
      destinationAddress: _bookAddr(shipment && shipment.destinationAddress, 'RECEIVER'),
      // Up to 5 references supported; type and value each max 35 chars.
      shipmentReferenceList: (shipment && shipment.shipmentReferenceList || [])
        .filter(r => r && r.value)
        .slice(0, 5)
        .map(r => ({
          type:  String(r.type  || '').slice(0, 35),
          value: String(r.value || '').slice(0, 35),
        })),
      pickupSpecialInstructions:   String(req.body.pickupInstructions   || '').slice(0, 60),
      deliverySpecialInstructions: String(req.body.deliveryInstructions || '').slice(0, 60),
      handlingSpecialInstructions: String(req.body.handlingInstructions || '').slice(0, 82),
    };

    /* Guard: WWEX rejects the booking with "Destination Phone is required;
       exception: AppException" when address.phone is blank. Fail here with a
       clear message rather than spending a round trip to find out. Both
       origin and destination phone are Required in quoteOrderFlow. */
    /* _phone() returns '' for anything under 10 digits, so this catches both
       a missing number and one too malformed to be valid — WWEX would
       otherwise reject it with "Invalid Origin/Destination phone". */
    if (!bookShipmentObj.destinationAddress.address.phone) {
      return res.status(400).json({
        ok: false,
        error: 'Destination phone is missing or invalid. It must be a full 10-digit number — go back to Step 1 and correct it.',
      });
    }
    if (!bookShipmentObj.originAddress.address.phone) {
      return res.status(400).json({
        ok: false,
        error: 'Origin phone is missing or invalid. It must be a full 10-digit number.',
      });
    }

    /* Carrier-sent tracking alerts. WWEX emails these itself — nothing is sent
       from BVO. Per the /LTL/DOMESTIC/quoteOrderFlow sample, notificationGroups
       carries an emailList and an alertTypeList, and notificationGroupId is the
       shipment's productTransactionId. The docs also note that mode:'SAVE'
       exists specifically to enable these notifications.

       NOTE: SpeedShip's own web UI does NOT use this — it posts to an
       undocumented /svc/setAlertFlow endpoint instead. notificationGroups is
       the documented path, so it is what we use. If WWEX support confirms
       setAlertFlow is required, only this block and the service call change;
       the UI stays as-is. See WWEX_SUPPORT_REQUEST.md. */
    const notify = req.body.notify;

    /* ⚠️ TWO SHAPES ACCEPTED, DELIBERATELY. The panel now sends
       `emails: [...]` so carrier alerts reach the customer AND our support
       inbox. It used to send `email: '...'` — a single string — and an
       admin tab opened before this deploy will still be sending that when
       the operator finishes a booking they started ten minutes ago.
       Reading both means that booking keeps its alerts instead of silently
       losing them. The old key can go once no stale tabs are plausible.

       emailList was already an array: WWEX's field has always been plural,
       we were just only ever putting one address in it. */
    const notifyEmails = [
      ...(Array.isArray(notify?.emails) ? notify.emails : []),
      ...(notify?.email ? [notify.email] : []),
    ]
      .map(e => String(e || '').trim())
      .filter(Boolean)
      /* Dedupe case-insensitively. The customer's address being our own is
         not far-fetched on a test booking, and WWEX would otherwise be
         asked to mail the same box twice per event. */
      .filter((e, i, a) => a.findIndex(x => x.toLowerCase() === e.toLowerCase()) === i);

    const notificationGroups = (notifyEmails.length && Array.isArray(notify.alerts) && notify.alerts.length)
      ? [{
          notificationSource: 'CUSTOM_SHIPMENT_PREFERENCE',
          notificationGroupId: productTransactionId,
          shipmentNotificationPreference: {
            emailList:     notifyEmails,
            alertTypeList: notify.alerts,
          },
        }]
      : null;
    if (notificationGroups) {
      console.log('[shipping] notificationGroups →', notifyEmails.join(', '), '|', notify.alerts.join(', '));
    }

    const bookPayload = {
      mode:                         'SAVE',
      shipmentProductTransactionId: productTransactionId,
      shipmentOfferId:              offerId,
      ...(notificationGroups ? { notificationGroups } : {}),
      isSelfScheduled:              false,
      pickupDate:                   `${pDate} 00:00:00`,
      readyTime:                    pickupReadyTime,
      closeTime:                    pickupCloseTime,
      ...(req.body.customerBolNum ? { customerBolNum: String(req.body.customerBolNum).slice(0, 35) } : {}),
      shipment: bookShipmentObj,
    };

    console.log('[shipping] quoteOrderFlow payload:', JSON.stringify(bookPayload, null, 2));
    const booked = await wwex.quoteOrderFlow(bookPayload, productType);
    console.log('[shipping] quoteOrderFlow result:', JSON.stringify(booked, null, 2));
    if (!booked.ok) return res.status(502).json(booked);

    // ── Schedule pickup (SMALLPACK only, if requested) ───────────
    let pickupConfirmation = null;
    if (productType === 'SMALLPACK' && schedulePickup && pickupDate) {
      const pkup = await wwex.schedulePickupFlow({
        productTransactionIdList: [booked.productTransactionId || productTransactionId],
        pickupDate:  `${pickupDate} 00:00:00`,
        productType: 'SMALLPACK',
        vendorId:    'UPS',
        isAlternateAddress:  false,
        isResidential:       false,
        isSaturdayAvailable: false,
        isSelfScheduled:     false,
        pickupStop: {
          readyTime: pickupReadyTime,
          closeTime: pickupCloseTime,
          address:   shipment.originAddress?.address || {},
        },
      });
      if (pkup.ok) pickupConfirmation = pkup.confirmationNumber;
    }

    // ── Save to DB ───────────────────────────────────────────────
    const dest = shipment?.destinationAddress?.address || {};
    const orig = shipment?.originAddress?.address      || {};

    /* mustQuery, NOT safeQuery. At this point WWEX has already booked the
       shipment — the carrier has it. If we cannot record that locally we must
       NOT report success, because the operator would have no BOL, no way to
       void it, and no idea anything went wrong. The catch below surfaces the
       BOL so the booking is recoverable by hand. */
    let shipmentRowId = null;
    try {
    const ins = await mustQuery(
      /* FIXED 2026-08-31 — three problems with this INSERT:
         1. ship_date and est_delivery exist in the schema but were never
            written, so both stayed NULL. The Shipments list rendered
            created_at under its "Ship Date" header, which meant the column
            always showed the BOOKING date and silently ignored the pickup
            date the user actually chose.
         2. origin_company was being fed addressLineList[0] — the street
            address — instead of the company name. There is no
            origin_address1 column, so the street simply is not stored
            (origin is always our own warehouse). */
      `INSERT INTO shipments
         (order_id, pickup_address_id, pickup_nickname,
          product_transaction_id, offer_id, product_type, bol_number, pro_number,
          bol_url, carrier, carrier_scac, service_level, total_charge,
          freight_charge, insurance_charge, insured, status,
          ship_date, est_delivery, pickup_txn_id,
          origin_company, origin_city, origin_state, origin_zip,
          dest_company, dest_name, dest_address1, dest_city, dest_state, dest_zip,
          dest_phone, dest_email, pickup_confirmation, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, NOW(), NOW())`,
      [
        orderId || null,
        /* WHICH saved pickup address this was collected from.
           origin_company/city/state/zip below already snapshot most of
           the address, so this is not about recovering it — it is about
           LEGIBILITY and grouping: "RFL Marietta" answers "ours or the
           vendor's" at a glance, where a city name does not when two
           vendors share one. Null when the operator chose "Other". */
        (parseInt(req.body.pickupAddressId, 10) || null),
        /* Snapshot, not a join. Addresses get renamed and deactivated;
           a shipment from last year must still say where it left from. */
        (String(req.body.pickupNickname || '').trim().slice(0, 80) || null),
        booked.productTransactionId || productTransactionId,
        offerId,
        productType,
        booked.bolNumber || null,
        booked.proNumber || null,
        booked.bolUrl    || null,
        carrier,
        (carrierScac || '').toUpperCase() || null,
        serviceLevel,
        totalCharge,
        /* Number() or null — never 0 by accident. An absent field must
           store NULL ("not recorded"), which is distinguishable from a
           carrier that charged nothing. */
        (freightCharge   === null || freightCharge   === undefined) ? null : Number(freightCharge),
        (insuranceCharge === null || insuranceCharge === undefined) ? null : Number(insuranceCharge),
        (insured         === null || insured         === undefined) ? null : (insured ? 1 : 0),
        'booked',
        pDate,                                    // ship_date — the real pickup date
        estimatedDelivery || null,                // est_delivery — from the selected rate
        booked.pickupTxnId || null,               // pickup_txn_id — REQUIRED to void an LTL shipment
        orig.companyName || '',                   // was: street address (wrong column)
        orig.locality  || '',
        orig.region    || '',
        orig.postalCode|| '',
        dest.companyName|| '',
        (dest.contactList?.[0]?.lastName) || '',
        (Array.isArray(dest.addressLineList) ? dest.addressLineList[0] : dest.addressLine1) || '',
        dest.locality  || '',
        dest.region    || '',
        dest.postalCode|| '',
        dest.phone     || dest.contactList?.[0]?.phone || '',
        dest.contactList?.[0]?.email || '',
        pickupConfirmation || null,
      ]
    );
    shipmentRowId = ins && ins.insertId ? Number(ins.insertId) : null;
    } catch (dbErr) {
      /* The shipment IS booked at WWEX but we failed to record it. Report the
         failure loudly and hand back every identifier needed to recover it by
         hand, rather than returning ok:true over a lost row. */
      console.error('[shipping] *** BOOKED AT WWEX BUT INSERT FAILED ***');
      console.error('[shipping]   BOL:', booked.bolNumber, '| PRO:', booked.proNumber);
      console.error('[shipping]   productTransactionId:', booked.productTransactionId || productTransactionId);
      console.error('[shipping]   pickupTxnId:', booked.pickupTxnId);
      console.error('[shipping]   db error:', dbErr.code, dbErr.sqlMessage || dbErr.message);
      return res.status(500).json({
        ok: false,
        bookedAtCarrier: true,
        bolNumber:   booked.bolNumber,
        proNumber:   booked.proNumber,
        error:
          `The shipment WAS booked with the carrier (BOL ${booked.bolNumber || 'unknown'}), ` +
          `but saving it to the database failed: ${dbErr.sqlMessage || dbErr.message}. ` +
          `Record this BOL manually and void it in SpeedShip if it was not intended. ` +
          `Do not re-book — that would create a second shipment.`,
      });
    }

    /* ── Record WHICH PRODUCTS are on this BOL ─────────────────────────
       The point of the whole multi-shipment feature. An order can carry
       several shipments — 3 of 5 items now, the backordered 2 on their
       own BOL in three weeks — and the customer has to be able to see
       which of their items is on which tracking number. shipment_items
       is where that lives.

       safeQuery, NOT mustQuery, and deliberately so. The freight is
       already booked and the shipments row is already written; failing
       the request here would invite a re-book, which is the expensive
       mistake. A missing item link is recoverable by hand from the
       order; a duplicate BOL is not. The warning names the shipment so
       it does not go unnoticed.

       The over-assignment check runs against the DB rather than
       trusting the form: the operator may have booked the earlier
       shipment in another session, or left this tab open for an hour.
       A line that would exceed its ordered qty is SKIPPED, not clamped
       — a silently reduced quantity is a wrong record that looks
       right. */
    let itemWarning = null;
    if (orderId && shipmentRowId && Array.isArray(lineItems) && lineItems.length) {
      try {
        const caps = await safeQuery(
          `SELECT oi.id,
                  oi.qty AS ordered,
                  COALESCE(SUM(CASE WHEN s.status <> 'voided' THEN si.qty END), 0) AS taken
             FROM order_items oi
             LEFT JOIN shipment_items si ON si.order_item_id = oi.id
             LEFT JOIN shipments      s  ON s.id = si.shipment_id AND s.id <> ?
            WHERE oi.order_id = ?
            GROUP BY oi.id, oi.qty`, [shipmentRowId, orderId]
        );
        const capMap = new Map(caps.map(r => [Number(r.id), Number(r.ordered) - Number(r.taken)]));

        /* The rule itself lives in src/utils/shipmentAssignment.js so
           gate_shipment_assignment.js can EXECUTE it rather than grep
           this file for it. Do not reinline it here. */
        const { accepted, rejected } = shipmentAssignment.planAssignments(lineItems, capMap);
        const rows = accepted.map(a => [shipmentRowId, a.orderItemId, a.qty]);

        if (rows.length) {
          /* One statement, not a loop. A partial write here would leave a
             shipment owning some of its items, which reads as a complete
             record and is worse than owning none. */
          await mustQuery(
            `INSERT INTO shipment_items (shipment_id, order_item_id, qty) VALUES ` +
            rows.map(() => '(?,?,?)').join(','),
            rows.flat()
          );
        }
        if (rejected.length) {
          itemWarning = `Shipment ${booked.bolNumber || shipmentRowId} was booked, but these item links were not recorded: `
                      + rejected.join('; ') + '. Check the order before shipping them again.';
          console.error('[shipping] shipment_items rejected:', rejected.join('; '));
        }
      } catch (itemErr) {
        itemWarning = `Shipment ${booked.bolNumber || shipmentRowId} was booked, but recording which products are on it failed `
                    + `(${itemErr.sqlMessage || itemErr.message}). The customer will not see per-item tracking for this BOL until it is fixed.`;
        console.error('[shipping] shipment_items insert failed:', itemErr.code, itemErr.sqlMessage || itemErr.message);
      }
    }

    /* ── Mark the order shipped ────────────────────────────────────────
       REWRITTEN 2026-09-02. This was:

         await safeQuery(`UPDATE orders SET status='shipped' ...`);

       safeQuery catches, logs, and returns [] — so a failed or zero-row
       UPDATE was indistinguishable from success. The booking still returned
       ok:true and the order silently stayed where it was, with freight
       already committed at the carrier. Same failure class as the swallow
       that orphaned BOL ATE34769194.

       It is also not hypothetical: BVO-20260004 was found carrying a Booked
       shipment while still reading "Confirmed", with no event row to explain
       when or why.

       We do NOT fail the request here — the freight IS booked, and returning
       an error would invite a re-book. Instead the response carries a warning
       naming the order and the BOL so it can be reconciled by hand. */
    let orderWarning = null;
    if (orderId) {
      const trackingRef = booked.bolNumber || booked.proNumber || '';
      // Read the prior status first so the audit row records what it moved FROM.
      const _prev = await safeQueryOne('SELECT status FROM orders WHERE id = ?', [orderId]);
      const orderStatusBefore = _prev ? _prev.status : null;
      try {
        const upd = await bvoPool.query(
          `UPDATE orders SET status='shipped', tracking_number=?, updated_at=NOW() WHERE id=?`,
          [trackingRef, orderId]
        ).then(([r]) => r);

        if (!upd || upd.affectedRows === 0) {
          // Query ran without error but matched nothing — a deleted or
          // mistyped order id. Silent under the old code.
          orderWarning =
            `Shipment booked (BOL ${booked.bolNumber || 'unknown'}), but order #${orderId} ` +
            `was not updated — no such order row. The order will not show as shipped.`;
          console.error('[shipping] order update matched 0 rows — orderId:', orderId);
        } else {
          /* Audit trail. The void path has written an order_events row since
             2026-08-31; booking never did, so a disagreement between order and
             shipment left nothing to reconstruct from. Best-effort — a logging
             failure must not affect a booking that already succeeded. */
          await safeQuery(
            `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
             VALUES (?, 'shipment_booked', ?, 'shipped', ?, ?)`,
            [orderId, orderStatusBefore || null, req.session?.adminUser || 'admin',
             `Shipment booked with ${booked.carrier || 'carrier'} — ` +
             `BOL ${booked.bolNumber || 'n/a'}, PRO ${booked.proNumber || 'n/a'}.`]
          );
          console.log(`[shipping] order ${orderId} → shipped (BOL ${booked.bolNumber || 'n/a'})`);
        }
      } catch (updErr) {
        orderWarning =
          `Shipment booked (BOL ${booked.bolNumber || 'unknown'}), but updating order #${orderId} ` +
          `failed: ${updErr.sqlMessage || updErr.message}. Set it to Shipped by hand — ` +
          `do NOT re-book, the freight is already committed.`;
        console.error('[shipping] *** ORDER UPDATE FAILED AFTER SUCCESSFUL BOOKING ***');
        console.error('[shipping]   orderId:', orderId, '| BOL:', booked.bolNumber);
        console.error('[shipping]   db error:', updErr.code, updErr.sqlMessage || updErr.message);
      }
    }

    res.json({ ok: true, ...booked, pickupConfirmation, orderWarning, itemWarning });
  } catch (err) {
    console.error('[shipping] bookShipment error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   CANCEL — POST /admin/shipping/cancel  (AJAX)
   Body: { shipmentId, productType }
───────────────────────────────────────────────────────────────────*/
async function cancelShipment(req, res) {
  try {
    const { shipmentId, productType = 'LTL' } = req.body;
    if (!shipmentId) return res.status(400).json({ ok: false, error: 'shipmentId required' });

    /* LTL requires cancelling BOTH the shipment AND its associated pickup.
       Sending only the shipment id returns:
         "LTL does not support shipment only cancel; exception: AppException"
       Per /LTL/integratedCancelFlow in the V4 Postman collection, cancelRQList
       takes two entries: the shipment productTransactionId, and the pickup
       transaction id captured from the quoteOrderFlow response at booking time. */
    const row = await safeQueryOne(
      `SELECT product_transaction_id, pickup_txn_id, product_type, order_id
         FROM shipments WHERE id = ?`, [shipmentId]
    );
    const txnId = row?.product_transaction_id;
    if (!txnId) return res.status(404).json({ ok: false, error: 'Shipment not found' });

    const pType  = row.product_type || productType;
    const txnIds = [txnId];
    if (row.pickup_txn_id) txnIds.push(row.pickup_txn_id);

    if (pType === 'LTL' && !row.pickup_txn_id) {
      return res.status(409).json({
        ok: false,
        error: 'This shipment was booked before the pickup transaction ID was recorded, '
             + 'so it cannot be voided from here — WWEX rejects an LTL cancel that does not '
             + 'also cancel the pickup. Void it directly in the SpeedShip portal instead.',
      });
    }

    console.log('[shipping] integratedCancelFlow ids:', txnIds, 'productType:', pType);
    const result = await wwex.integratedCancelFlow(txnIds, pType);
    if (!result.ok) return res.status(502).json(result);

    await safeQuery(
      `UPDATE shipments SET status='voided', updated_at=NOW() WHERE id=?`, [shipmentId]
    );

    /* ADDED 2026-08-31 — revert the linked order.
       Booking sets orders.status='shipped'. Voiding left it there, so the
       order still read "Shipped" with no shipment attached, and the Ship
       button stayed hidden until someone manually changed the status back.

       We revert to 'processing' rather than the original status because that
       is what the order now IS: validated, not yet shipped, ready to re-ship.
       The Ship button shows for anything not in
       (shipped, delivered, cancelled, refunded), so this restores it.

       Tracking number and shipped_at are cleared too — leaving a tracking
       number on a voided shipment would be worse than the original bug. */
    let orderReverted = null;
    if (row.order_id) {
      const ord = await safeQueryOne('SELECT status FROM orders WHERE id = ?', [row.order_id]);
      if (ord && ord.status === 'shipped') {
        await safeQuery(
          `UPDATE orders
              SET status = 'processing', tracking_number = NULL,
                  carrier = NULL, shipped_at = NULL, updated_at = NOW()
            WHERE id = ?`,
          [row.order_id]
        );
        // Best-effort audit trail; never let a logging failure break the void.
        await safeQuery(
          `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
           VALUES (?, 'shipment_voided', 'shipped', 'processing', ?, ?)`,
          [row.order_id, req.session?.adminUser || 'admin',
           `Shipment #${shipmentId} voided with carrier — order returned to processing.`]
        );
        orderReverted = row.order_id;
        console.log(`[shipping] void: order ${row.order_id} reverted shipped → processing`);
      }
    }

    res.json({
      ok: true,
      orderReverted,
      message: orderReverted
        ? `Shipment voided. Order #${orderReverted} returned to Processing and can be re-shipped.`
        : 'Shipment voided.',
    });
  } catch (err) {
    console.error('[shipping] cancelShipment error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   DOCUMENT — GET /admin/shipping/document?shipmentId=X&docType=BILL_OF_LADING
───────────────────────────────────────────────────────────────────*/
async function getDocument(req, res) {
  try {
    const { shipmentId, docType = 'BILL_OF_LADING' } = req.query;
    const row = await safeQueryOne(
      `SELECT product_transaction_id, product_type, bol_url FROM shipments WHERE id=?`, [shipmentId]
    );
    if (!row) return res.status(404).send('Shipment not found');

    // If we have a direct BOL URL and it's a BOL request, redirect
    if (docType === 'BILL_OF_LADING' && row.bol_url) {
      return res.redirect(row.bol_url);
    }

    const doc = await wwex.documentDownloadFlow(row.product_transaction_id, docType, row.product_type);
    if (!doc.ok) return res.status(502).send(doc.error || 'Document unavailable');

    /* FIXED 2026-08-31 — documentDownloadFlow can return ok:true with no
       document body (the response key mapping is still unconfirmed). That
       crashed here with "Buffer.from(undefined)" and produced a 500 with a
       raw Node stack trace. Fail with a readable message instead. */
    // WWEX may hand back a link rather than bytes — follow it if so.
    if (!doc.base64 && doc.url) return res.redirect(doc.url);

    if (!doc.base64) {
      console.error('[shipping] documentDownloadFlow returned no document. keys:', Object.keys(doc));
      return res.status(502).send(
        `WWEX returned no ${docType} document for this shipment. ` +
        `Download it from the SpeedShip portal instead. ` +
        `(Server log has the raw response for diagnosis.)`
      );
    }

    const buf = Buffer.from(doc.base64, 'base64');
    res.set('Content-Type', doc.contentType || 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${docType}-${shipmentId}.pdf"`);
    res.send(buf);
  } catch (err) {
    console.error('[shipping] getDocument error:', err);
    res.status(500).send(err.message);
  }
}

/* ═════════════════════════════════════════════════════════════════
   CARRIER STATUS → OUR STATUS
   Shared by the manual Refresh button and the scheduled poller so the
   two can never disagree about what a carrier string means.
═══════════════════════════════════════════════════════════════════ */

/* shipments.status is an ENUM in the database, NOT the VARCHAR(30) the
   migration file claims. Writing a value outside it does NOT error — MySQL in
   non-strict mode stores an EMPTY STRING instead. That row then falls outside
   every status filter and becomes invisible to the poll and the UI.

   This bit us: an 'out_for_delivery' value was introduced, the column would
   not accept it, and shipment #1 silently ended up with status ''.

   Keep this list matching the ENUM exactly. Anything not in it must never
   reach a write. */
const SHIPMENT_STATUSES = ['booked', 'in_transit', 'delivered', 'exception', 'voided'];

/** Map a free-text carrier status onto our shipments.status vocabulary.
 *
 *  ORDER MATTERS. Several carrier strings contain "deliver" without meaning
 *  delivered:
 *    "Out For Delivery"   → still on the truck → in_transit
 *    "Delivery Exception" → a problem          → exception
 *  Checking includes('deliver') first would mark both delivered and flip the
 *  order to Delivered while the freight is still moving.
 *
 *  "Out For Delivery" maps to in_transit rather than its own status: the ENUM
 *  has no out_for_delivery, and the extra precision is not worth widening the
 *  column for — the freight is still, accurately, in transit.
 */
function _mapCarrierStatus(raw) {
  const s = String(raw || '').toLowerCase();
  let v;
  if (s.includes('out for'))                            v = 'in_transit';
  else if (s.includes('exception') || s.includes('fail')) v = 'exception';
  else if (s.includes('deliver'))                       v = 'delivered';
  else if (s.includes('void') || s.includes('cancel'))  v = 'voided';
  else if (s.includes('transit') || s.includes('pickup')
        || s.includes('picked'))                        v = 'in_transit';
  else                                                  v = 'booked';

  // Belt and braces — never hand the ENUM a value it cannot store.
  if (!SHIPMENT_STATUSES.includes(v)) {
    console.warn(`[shipping] refusing to write unknown shipment status "${v}" (from "${raw}") — using 'booked'`);
    return 'booked';
  }
  return v;
}

/* Which carrier states move the ORDER, and what they move it to.
   Orders stay coarser than shipments on purpose: 'out_for_delivery' and
   'exception' are real shipment states but would add churn to the order
   without telling anyone anything the Shipments list doesn't already show. */
const SHIPMENT_TO_ORDER_STATUS = {
  in_transit: 'in_transit',
  delivered:  'delivered',
};

/* Orders may only move FORWARD along this path. Prevents a late or
   out-of-order carrier update from dragging a delivered order back to
   in_transit, and stops anything touching a cancelled or refunded order. */
const ORDER_PROGRESSION = ['shipped', 'in_transit', 'delivered'];

/**
 * Push a shipment's carrier status onto its linked order.
 *
 * Guarded three ways: only mapped states apply, the order must already be
 * somewhere on the shipping path, and the move must be forward. A cancelled
 * or refunded order is never touched.
 *
 * @returns {{orderId:number, from:string, to:string}|null}
 */
async function _syncOrderFromShipment(bolOrPro, dbStatus, actor = 'system') {
  const target = SHIPMENT_TO_ORDER_STATUS[dbStatus];
  if (!target) return null;

  const ship = await safeQueryOne(
    `SELECT id, order_id FROM shipments
      WHERE (bol_number = ? OR pro_number = ?) AND order_id IS NOT NULL
      LIMIT 1`,
    [bolOrPro, bolOrPro]
  );
  if (!ship?.order_id) return null;

  const ord = await safeQueryOne('SELECT status FROM orders WHERE id = ?', [ship.order_id]);
  if (!ord) return null;

  const from = ORDER_PROGRESSION.indexOf(ord.status);
  const to   = ORDER_PROGRESSION.indexOf(target);
  if (from === -1 || to <= from) return null;   // not on the path, or not forward

  await safeQuery(
    `UPDATE orders
        SET status = ?,
            delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, NOW()) ELSE delivered_at END,
            updated_at = NOW()
      WHERE id = ?`,
    [target, target, ship.order_id]
  );
  await safeQuery(
    `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [ship.order_id, target === 'delivered' ? 'delivered' : 'in_transit',
     ord.status, target, actor,
     `Carrier reported "${dbStatus}" for shipment #${ship.id}.`]
  );
  console.log(`[shipping] order ${ship.order_id} ${ord.status} → ${target} (shipment #${ship.id})`);
  return { orderId: ship.order_id, from: ord.status, to: target };
}

/* ═════════════════════════════════════════════════════════════════
   EMAIL SHIPPING DOCUMENTS — POST /admin/shipping/email-documents
   Body: { shipmentId, docTypes: ['BILL_OF_LADING', ...], to?: 'a@b.com,c@d.com' }

   INTERNAL distribution of shipping paperwork to our own stores, sent by
   BVO through Brevo. This has nothing to do with WWEX's own processes:
   WWEX has no API to email a BOL (confirmed by their support), and their
   carrier tracking alerts are a separate mechanism entirely. This is not
   a customer-facing notification and must not become one.

   Recipients default to the `shipping_document_recipients` key in
   app_settings — a comma or newline separated list — and can be overridden
   per send.
═══════════════════════════════════════════════════════════════════ */

/** Documents we allow emailing. Values are WWEX docTypes. */
const EMAILABLE_DOC_TYPES = {
  BILL_OF_LADING: 'Bill of Lading',
  PALLET_LABEL:   'Pallet Label',
  PACKING_LIST:   'Packing List',
};

/** Read the configured internal recipient list from app_settings. */
async function _documentRecipients() {
  const row = await safeQueryOne(
    'SELECT value FROM app_settings WHERE `key` = ? LIMIT 1',
    ['shipping_document_recipients']
  );
  return String(row?.value || '')
    .split(/[,\n;]+/)
    .map(s => s.trim())
    .filter(s => s.includes('@'));
}

async function emailDocuments(req, res) {
  try {
    const { shipmentId, docTypes = [], to = '' } = req.body;
    if (!shipmentId) return res.status(400).json({ ok: false, error: 'shipmentId is required.' });

    // Whitelist — never pass an arbitrary docType through to WWEX.
    const wanted = (Array.isArray(docTypes) ? docTypes : [docTypes])
      .filter(d => Object.prototype.hasOwnProperty.call(EMAILABLE_DOC_TYPES, d));
    if (!wanted.length) {
      return res.status(400).json({ ok: false, error: 'Select at least one document to send.' });
    }

    const row = await safeQueryOne(
      `SELECT id, product_transaction_id, product_type, bol_number, pro_number,
              carrier, carrier_scac, dest_company, dest_city, dest_state, ship_date, order_id
         FROM shipments WHERE id = ?`, [shipmentId]
    );
    if (!row) return res.status(404).json({ ok: false, error: 'Shipment not found.' });
    if (!row.product_transaction_id || String(row.product_transaction_id).startsWith('STUB')) {
      return res.status(409).json({ ok: false, error: 'This shipment has no WWEX transaction — documents are unavailable.' });
    }

    // Recipients: explicit override, else the configured internal list.
    const recipients = to.trim()
      ? to.split(/[,\n;]+/).map(s => s.trim()).filter(s => s.includes('@'))
      : await _documentRecipients();
    if (!recipients.length) {
      return res.status(400).json({
        ok: false,
        error: 'No recipients. Add addresses to the "shipping_document_recipients" setting, or enter them on this send.',
      });
    }

    /* Fetch each document from WWEX. Partial success is deliberate: if the
       BOL is available but the pallet label is not, send what we have and
       report the rest rather than failing the whole send. */
    const attachments = [];
    const failed      = [];
    for (const docType of wanted) {
      const doc = await wwex.documentDownloadFlow(row.product_transaction_id, docType, row.product_type);
      if (doc.ok && doc.base64) {
        attachments.push({
          content: doc.base64,
          name:    `${row.bol_number || row.id}-${docType}.pdf`,
        });
      } else {
        failed.push(EMAILABLE_DOC_TYPES[docType]);
        console.warn(`[shipping] emailDocuments: ${docType} unavailable —`, doc.error || 'no fileContent');
      }
    }

    if (!attachments.length) {
      return res.status(502).json({
        ok: false,
        error: `WWEX returned no documents for this shipment (${failed.join(', ')}). It may be too soon after booking — try again shortly.`,
      });
    }

    const dest    = [row.dest_company, row.dest_city, row.dest_state].filter(Boolean).join(' — ');
    const shipOn  = row.ship_date ? new Date(row.ship_date).toLocaleDateString('en-US') : 'TBD';
    const subject = `Shipping docs — BOL ${row.bol_number || row.id}${dest ? ' — ' + dest : ''}`;

    /* ── Carrier pack-time requirements ────────────────────────────────
       THIS is the delivery point for a 'pack' rule, and the reason the
       rules table splits on applies_at at all.

       R&L requires shipper and consignee information on EVERY handling
       unit. The people who must act on that are the VENDOR's warehouse —
       James Martin palletises the freight and hands it to the carrier. An
       admin screen in BVO never reaches them. This email carries the BOL
       to whoever prepares the shipment, so the instruction travels with
       the paperwork it belongs to.

       SpeedShip shows the same requirement as a modal at rate selection,
       which interrupts whoever is booking to convey a warehouse
       instruction — the wrong person, days early. Reproducing that in our
       own UI would have felt like handling it.

       Fails soft: a missing table, an absent SCAC, or a thrown lookup all
       produce an email identical to today's. Documents must never fail to
       send because an advisory paragraph could not be built. */
    let packHtml = '';
    try {
      const packRules = await carrierRules.getPackInstructions(row.carrier_scac);
      if (packRules.length) {
        packHtml =
          `<div style="margin:16px 0 0;padding:12px 14px;border-left:3px solid #d97706;background:#fffbeb;border-radius:3px">
             <p style="margin:0 0 6px;font-weight:700;color:#92400e;font-size:13px">
               Before pickup — ${packRules[0].carrier} requirement${packRules.length > 1 ? 's' : ''}
             </p>
             ${packRules.map(r =>
               `<p style="margin:0 0 6px;color:#92400e;font-size:13px;line-height:1.55">${r.text || ''}</p>`
             ).join('')}
             <p style="margin:6px 0 0;color:#b45309;font-size:11px">
               Carrier policy, not a BVO instruction. Missing it can mean refusal at pickup or a reconsignment charge.
             </p>
           </div>`;
      } else if (!row.carrier_scac) {
        /* Not an error — every shipment booked before 2026-09-03 predates the
           carrier_scac column. Logged so 'no requirements shown' is never
           silently ambiguous between 'none apply' and 'we could not check'. */
        console.log(`[shipping] emailDocuments: shipment ${row.id} has no carrier_scac — pack rules not checked`);
      }
    } catch (ruleErr) {
      console.error('[shipping] pack-rule lookup failed (documents still sent):', ruleErr.message);
    }
    const html    =
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a2e4a;line-height:1.7">
         <p style="margin:0 0 12px"><strong>Shipping documents attached.</strong></p>
         <table style="border-collapse:collapse;font-size:13px">
           <tr><td style="padding:2px 12px 2px 0;color:#718096">BOL</td><td><strong>${row.bol_number || '—'}</strong></td></tr>
           <tr><td style="padding:2px 12px 2px 0;color:#718096">PRO</td><td>${row.pro_number || '—'}</td></tr>
           <tr><td style="padding:2px 12px 2px 0;color:#718096">Carrier</td><td>${row.carrier || '—'}</td></tr>
           <tr><td style="padding:2px 12px 2px 0;color:#718096">Destination</td><td>${dest || '—'}</td></tr>
           <tr><td style="padding:2px 12px 2px 0;color:#718096">Ship date</td><td>${shipOn}</td></tr>
           ${row.order_id ? `<tr><td style="padding:2px 12px 2px 0;color:#718096">Order</td><td>#${row.order_id}</td></tr>` : ''}
         </table>
         ${packHtml}
         <p style="margin:14px 0 0;color:#718096;font-size:12px">
           Attached: ${attachments.map(a => a.name).join(', ')}
           ${failed.length ? `<br>Unavailable: ${failed.join(', ')}` : ''}
         </p>
       </div>`;

    const sent = await brevo.sendWithAttachments(recipients, subject, html, attachments);
    if (!sent.ok) return res.status(502).json({ ok: false, error: sent.error });

    console.log(`[shipping] emailed ${attachments.length} doc(s) for shipment ${shipmentId} to ${recipients.join(', ')}`);
    res.json({
      ok:         true,
      sentTo:     recipients,
      attached:   attachments.map(a => a.name),
      unavailable: failed,
      message:    `Sent ${attachments.length} document(s) to ${recipients.length} recipient(s).`
              + (failed.length ? ` ${failed.join(' and ')} unavailable.` : ''),
    });
  } catch (err) {
    console.error('[shipping] emailDocuments error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ═════════════════════════════════════════════════════════════════
   RUN STATUS POLL — POST /admin/shipping/run-poll   (AJAX)
   Body: { dry: true|false }

   Runs the same job the twice-daily cron runs, on demand. Exists so the
   poll can be tested and triggered WITHOUT shell access — deployment here
   is by git push and manual file drops, so there is no terminal on the
   server. Mirrors the "Run Rollup" button on the JMV reports page.
═══════════════════════════════════════════════════════════════════ */
async function runStatusPoll(req, res) {
  try {
    // Required lazily so the job module is only loaded when actually used.
    const { runPoll } = require('../jobs/shipmentStatusPoll');
    const dry = req.body.dry === true || req.body.dry === 'true' || req.body.dry === '1';

    console.log(`[shipping] status poll triggered from admin${dry ? ' (dry run)' : ''}`);
    const result = await runPoll({ dry });

    if (result.stub) {
      return res.status(503).json({
        ok: false,
        error: result.error,
        lines: result.lines,
      });
    }
    res.json(result);
  } catch (err) {
    console.error('[shipping] runStatusPoll error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   TRACK — GET /admin/shipping/track/:bol  (AJAX)
───────────────────────────────────────────────────────────────────*/
async function trackShipment(req, res) {
  try {
    const { bol } = req.params;
    const row = await safeQueryOne(
      `SELECT product_type FROM shipments WHERE bol_number=? OR pro_number=? LIMIT 1`,
      [bol, bol]
    );
    const productType = row?.product_type || 'LTL';
    const type = req.query.type || 'BOL';

    const result = await wwex.searchShipmentsFlow([bol], type, productType);
    if (!result.ok) return res.status(502).json(result);

    const ship = result.shipments?.[0];
    let orderUpdated = null;

    if (ship?.status) {
      const dbStatus = _mapCarrierStatus(ship.status);
      await safeQuery(
        `UPDATE shipments SET status=?, pro_number=COALESCE(pro_number,?),
                delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, NOW()) ELSE delivered_at END,
                updated_at=NOW()
         WHERE bol_number=? OR pro_number=?`,
        [dbStatus, ship.pro || bol, dbStatus, bol, bol]
      );

      /* ADDED 2026-08-31 — propagate to the ORDER.
         Previously this updated shipments.status only, so a shipment could
         read "delivered" while its order sat on "Shipped" indefinitely. Same
         class of gap as the void bug: the shipping side moved, the order side
         never followed. */
      orderUpdated = await _syncOrderFromShipment(bol, dbStatus, req.session?.adminUser || 'admin');
    }

    res.json({ ok: true, shipment: ship, orderUpdated });
  } catch (err) {
    console.error('[shipping] track error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   ADDRESS VALIDATE — POST /admin/shipping/validate-address  (AJAX)
───────────────────────────────────────────────────────────────────*/
async function validateAddress(req, res) {
  try {
    const { address, productType = 'LTL' } = req.body;
    const result = await wwex.addressValidationFlow(address, productType);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* ─────────────────────────────────────────────────────────────────
   TRACK PAGE — GET /admin/shipping/track-search
   Dedicated tracking UI (not the AJAX endpoint).
───────────────────────────────────────────────────────────────────*/
async function trackPage(req, res) {
  const { q, type = 'BOL' } = req.query;
  res.render('pages/admin/shipping/track', {
    ...LAYOUT,
    activePage: 'shipping-track',
    pageTitle:  'Track Shipment',
    query:      q || '',
    trackType:  type,
    shipment:   null,
    apiMode:    wwex.apiMode,
  });
}

/* ─────────────────────────────────────────────────────────────────
   DASHBOARD — GET /admin/shipping/dashboard
───────────────────────────────────────────────────────────────────*/
async function dashboard(req, res) {
  try {
    const [[stats]] = await bvoPool.query(`
      SELECT
        COUNT(*)                                                         AS total,
        SUM(status='booked')                                            AS booked,
        SUM(status='in_transit')                                        AS in_transit,
        SUM(status='delivered')                                         AS delivered,
        SUM(status='voided')                                            AS voided,
        SUM(total_charge)                                               AS total_spend,
        SUM(product_type='LTL')                                        AS ltl_count,
        SUM(IF(product_type='LTL', total_charge, 0))                   AS ltl_spend,
        SUM(product_type='SMALLPACK')                                   AS sp_count,
        SUM(IF(product_type='SMALLPACK', total_charge, 0))             AS sp_spend
      FROM shipments WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
    `);

    const [byCarrier] = await bvoPool.query(`
      SELECT carrier, COUNT(*) AS count, SUM(total_charge) AS spend
      FROM shipments
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND carrier IS NOT NULL
      GROUP BY carrier ORDER BY spend DESC LIMIT 10
    `);

    const [recent] = await bvoPool.query(`
      SELECT s.* FROM shipments s
      ORDER BY s.created_at DESC LIMIT 10
    `);

    res.render('pages/admin/shipping/dashboard', {
      ...LAYOUT,
      activePage: 'shipping-dashboard',
      pageTitle: 'Shipping Dashboard',
      stats:     stats || {},
      byCarrier,
      recent,
      apiMode:   wwex.apiMode,
    });
  } catch (err) {
    console.error('[shipping] dashboard error:', err);
    res.render('pages/admin/shipping/dashboard', {
      ...LAYOUT, activePage: 'shipping-dashboard', pageTitle: 'Shipping Dashboard',
      stats: {}, byCarrier: [], recent: [], apiMode: wwex.apiMode,
    });
  }
}

/* ─────────────────────────────────────────────────────────────────
   INVOICES — GET /admin/shipping/invoices
───────────────────────────────────────────────────────────────────*/
async function invoices(req, res) {
  try {
    const [shipments] = await bvoPool.query(`
      SELECT s.* FROM shipments s
      WHERE s.status != 'voided'
      ORDER BY s.created_at DESC LIMIT 500
    `);

    const [[totals]] = await bvoPool.query(`
      SELECT
        SUM(total_charge)                                   AS total,
        SUM(IF(product_type='LTL', total_charge, 0))       AS ltl,
        SUM(IF(product_type='SMALLPACK', total_charge, 0)) AS smallpack
      FROM shipments WHERE status != 'voided'
    `);

    res.render('pages/admin/shipping/invoices', {
      ...LAYOUT,
      activePage: 'shipping-invoices',
      pageTitle: 'Shipping Invoices',
      shipments,
      totals: totals || {},
      apiMode: wwex.apiMode,
    });
  } catch (err) {
    console.error('[shipping] invoices error:', err);
    res.render('pages/admin/shipping/invoices', {
      ...LAYOUT, activePage: 'shipping-invoices', pageTitle: 'Shipping Invoices',
      shipments: [], totals: {}, apiMode: wwex.apiMode,
    });
  }
}

/* ─────────────────────────────────────────────────────────────────
   OPEN ORDERS — GET /admin/shipping/open-orders  (AJAX)
   Returns orders that are shippable (not cancelled/shipped/delivered)
   and don't already have an active (non-voided) shipment.
───────────────────────────────────────────────────────────────────*/
async function openOrders(req, res) {
  try {
    const rows = await safeQuery(`
      SELECT o.id, o.order_number, o.total, o.status, o.created_at,
             COALESCE(
                NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))),''),
                NULLIF(TRIM(CONCAT(COALESCE(o.ship_first_name,''),' ',COALESCE(o.ship_last_name,''))),''),
                o.guest_email
              ) AS customer_name
      FROM orders o
      LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.status NOT IN ('cancelled','shipped','delivered','refunded')
        AND NOT EXISTS (
          SELECT 1 FROM shipments s
          WHERE s.order_id = o.id AND s.status != 'voided'
        )
      ORDER BY o.created_at DESC
      LIMIT 200
    `);
    res.json({ ok: true, orders: rows });
  } catch (err) {
    console.error('[shipping] openOrders error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

module.exports = {
  index, createForm, getRates, bookShipment, cancelShipment,
  getDocument, emailDocuments, trackShipment, trackPage, dashboard, invoices,
  validateAddress, openOrders, runStatusPoll,
};
