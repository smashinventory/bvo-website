'use strict';

const express       = require('express');
const rateLimit     = require('express-rate-limit');
const router        = express.Router();
const ctrl          = require('../controllers/adminController');
const authorsCtrl   = require('../controllers/authorsController');
const pagesCtrl     = require('../controllers/pagesController');
const menusCtrl     = require('../controllers/menusController');
const ordersCtrl    = require('../controllers/ordersController');
const returnsCtrl   = require('../controllers/returnsController');
const couponsCtrl   = require('../controllers/couponsController');
const emailTplCtrl  = require('../controllers/emailTemplatesController');
const jmvCtrl       = require('../controllers/jmvReportsController');
const wcCtrl        = require('../controllers/wcReportsController');
const custCtrl      = require('../controllers/customerAnalyticsController');
const siteCtrl = require('../controllers/siteAnalyticsController');
const outreachCtrl  = require('../controllers/customerOutreachController');
const shippingCtrl  = require('../controllers/shippingController');
const { requireAdmin } = require('../middleware/adminAuth');
const { requireCsrf }  = require('../middleware/csrf');

/* ── Strict rate limit on admin login — 10 attempts / 15 min ── */
const adminLoginLimiter = rateLimit({
  windowMs:        15 * 60 * 1000,
  max:             10,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         'Too many login attempts — please try again in 15 minutes.',
});

/* ── Auth (no middleware guard) ─────────────────────────────── */
router.get ('/login',  ctrl.loginPage);
router.post('/login',  adminLoginLimiter, ctrl.login);
router.post('/logout', ctrl.logout);

/* ── Apply requireAdmin to everything below ─────────────────── */
router.use(requireAdmin);

/* ── Trade applications ───────────────────────────────────────
   Below requireAdmin, which is what makes the document route safe: the
   uploaded files live outside public/ and are readable ONLY by streaming
   them through adminDoc. See tradeController for why. */
const tradeCtrl = require('../controllers/tradeController');
router.get ('/trade',                  tradeCtrl.adminQueue);
router.get ('/trade/:id/doc/:which',   tradeCtrl.adminDoc);
router.post('/trade/:id/decide',       tradeCtrl.adminDecide);
/* ⚠️ requireCsrf AFTER the multer middleware — the token is in a multipart
   body and is unreadable before it is parsed. See src/utils/csrfToken.js;
   this is the same defect that 403'd /trade/apply for months. */
router.post('/trade/:id/doc/:which/replace',
  tradeCtrl.replaceDocMiddleware, requireCsrf, tradeCtrl.adminReplaceDoc);
router.post('/trade/:id/revoke',       tradeCtrl.adminRevoke);

/* ── Dashboard ──────────────────────────────────────────────── */
/* ── Design sessions (plan §3.1) ─────────────────────────────────
   Below requireAdmin, which is what makes the photo route safe: those files
   live OUTSIDE public/ and the only way to read one is an authenticated
   request whose filename survives sessionUploads.resolveStored(). See
   adminSessionsController.photo — same reasoning as /trade/:id/doc/:which
   above.

   Deeper paths first by habit. /sessions/:ref cannot swallow
   /sessions/:ref/photo/:name (different segment count) but keeping the
   specific ones above the generic one is how the trade routes read, and the
   day someone adds /sessions/:ref/* the habit is already in place. */
const adminSessions = require('../controllers/adminSessionsController');
router.get ('/sessions/:ref/invite.ics',  adminSessions.invite);
router.get ('/sessions/:ref/photo/:name', adminSessions.photo);
router.post('/sessions/:ref/status',      adminSessions.setStatus);
router.get ('/sessions/:ref',             adminSessions.detail);
router.get ('/sessions',                  adminSessions.list);

router.get('/', ctrl.dashboard);

/* ── Products ───────────────────────────────────────────────── */
router.get ('/products',                                          ctrl.productList);
router.get ('/products/export.csv',                               ctrl.productExport);
/* ⚠️ requireCsrf AFTER the multer middleware, never before. Both of these
   are plain <form enctype="multipart/form-data"> posts from products.ejs,
   not fetch() calls, so the token arrives in the BODY — unreadable until
   multer has parsed it. Before 2026-10-22 the global guard read req.body
   too early and both imports 403'd on every attempt. See
   src/utils/csrfToken.js. Swapping the order here restores the bug. */
router.post('/products/import',    ctrl.productImportMiddleware,   requireCsrf, ctrl.productImport);
router.post('/products/import-jm', ctrl.productImportJMMiddleware, requireCsrf, ctrl.productImportJM);
router.post('/products/bulk',                                     ctrl.productBulkAction);
router.get ('/products/bulk-edit',                                ctrl.productBulkEdit);
router.post('/products/bulk-edit',                                ctrl.productBulkEditSave);
router.get ('/products/color-report',              ctrl.colorFamilyReport);
router.post('/products/color-report',              ctrl.colorFamilyApply);
router.post('/products/color-mapping/update',      ctrl.colorMappingUpdate);
router.post('/products/color-mapping/delete',      ctrl.colorMappingDelete);
router.get ('/products/new',                                      ctrl.productNew);
router.post('/products',                                          ctrl.productCreate);
router.get ('/products/:id/edit',                                 ctrl.productEdit);
router.post('/products/:id',                                      ctrl.productUpdate);
router.post('/products/:id/delete',                               ctrl.productDelete);
/* Image management */
router.post('/products/:id/images',                ctrl.productAddImageMiddleware, ctrl.productAddImage);
router.post('/products/:id/images/reorder',        ctrl.productReorderImages);
router.post('/products/:id/images/:imgId/delete',  ctrl.productDeleteImage);
router.post('/products/:id/images/:imgId/primary', ctrl.productSetPrimaryImage);
/* Document management */
/* requireCsrf after the parse — these post via fetch today, so the token
   arrives as a header and the global guard already cleared them. Mounted
   anyway: it makes the route correct ON ITS OWN rather than correct only
   because of how the current caller happens to send the token. Swap that
   caller to a plain form and, without this line, the request is deferred
   and never checked at all. */
router.post('/products/:id/docs',   ctrl.productAddDocumentMiddleware, requireCsrf, ctrl.productAddDocument);
router.post('/products/:id/docs/:docId/delete',                   ctrl.productDeleteDocument);
/* Video management */
router.post('/products/:id/videos',              ctrl.productAddVideo);
router.post('/products/:id/videos/:vidId/delete', ctrl.productDeleteVideo);

/* ── Categories ─────────────────────────────────────────────── */
router.get ('/categories',                                          ctrl.categoryList);
router.get ('/categories/new',                                      ctrl.categoryNew);
router.post('/categories',                                          ctrl.categoryCreate);
router.get ('/categories/:id/edit',                                 ctrl.categoryEditPage);
router.post('/categories/:id',                                      ctrl.categoryUpdate);
router.post('/categories/:id/delete',                               ctrl.categoryDelete);
router.post('/categories/:id/image/ajax',   ctrl.categoryImageAjaxMiddleware, ctrl.categorySetImageAjax);
router.post('/categories/:id/image/remove', ctrl.categoryRemoveImage);
router.post('/categories/:id/image',      ctrl.categoryImageMiddleware,      ctrl.categorySetImage);

/* ── Model Groups ───────────────────────────────────────────── */
router.get ('/models',                                         ctrl.modelList);
router.get ('/models/new',                                     ctrl.modelNew);
router.post('/models',                                         ctrl.modelCreate);
router.get ('/models/:id/edit',                                ctrl.modelEditPage);
router.post('/models/:id',                                     ctrl.modelUpdate);
router.post('/models/:id/delete',                              ctrl.modelDelete);
router.post('/models/:id/featured',                            ctrl.modelToggleFeatured);
router.post('/models/:id/image/ajax', ctrl.modelImageAjaxMiddleware, ctrl.modelSetImageAjax);
router.post('/models/:id/image/remove',                        ctrl.modelRemoveImage);

/* ── Orders ─────────────────────────────────────────────────── */
router.get ('/orders',                              ordersCtrl.list);
router.get ('/orders/shipments',                    ordersCtrl.shipmentsView);
router.get ('/orders/reports',                      ordersCtrl.reportsView);
/* Bulk delete is declared ABOVE /orders/:id on purpose. Express matches in
   order, and '/orders/bulk-delete' would otherwise be swallowed by the :id
   route, which would parseInt('bulk-delete') to NaN and 400. */
router.post('/orders/bulk-delete',                  ordersCtrl.bulkDelete);
router.get ('/orders/:id',                          ordersCtrl.detail);
router.post('/orders/:id/delete',                   ordersCtrl.deleteOrder);
router.post('/orders/:id/status',                   ordersCtrl.updateStatus);
router.post('/orders/:id/vendor-order',             ordersCtrl.sendVendorOrder);
router.post('/orders/:id/vendor-confirm',           ordersCtrl.confirmVendorOrder);
router.post('/orders/:id/shipping/quote',           ordersCtrl.getShippingQuotes);
router.post('/orders/:id/shipping/book',            ordersCtrl.bookShipment);
/* Manual tracking entry — vendor-shipped orders, where we never touch
   WWEX and are simply handed a number. Two endpoints on purpose: saving
   never emails anybody, and the email has its own button, so a typo'd
   number or the wrong shipping mode is catchable before it reaches an
   inbox. See ordersController.saveTracking. */
router.post('/orders/:id/tracking',                 ordersCtrl.saveTracking);
router.post('/orders/:id/tracking/notify',          ordersCtrl.notifyTracking);
router.post('/orders/:id/notes',                    ordersCtrl.addNote);
router.post('/orders/:id/documents',  ordersCtrl.documentUploadMiddleware, requireCsrf, ordersCtrl.uploadDocument);
router.post('/orders/:id/capture',                  ordersCtrl.capturePayment);
// Refund captured money. The counterpart to cancel-authorization below:
// before capture there is nothing to refund and the hold is released;
// after capture only this gets the money back. Full or partial.
router.post('/orders/:id/refund',                   ordersCtrl.refundPayment);
// Release a hold on an order rejected during validation. NOT a refund —
// before capture there is no charge to refund. See the controller.
router.post('/orders/:id/cancel-authorization',     ordersCtrl.cancelAuthorization);
/* Resend the confirmation, and fix a mistyped address. Any admin, logged,
   no limit — the owner's call: the real risk in this business is a buyer
   who never got their receipt, not an operator sending one twice. Both are
   recorded in customer_messages either way. */
router.post('/orders/:id/resend-receipt',           outreachCtrl.resendReceipt);
router.post('/orders/:id/correct-email',            outreachCtrl.correctEmail);
/* Record a phone call or an internal note. SENDS NOTHING — see logContact.
   This is the row that stops a second person ringing the same customer
   about the same abandoned cart, so it is deliberately open to any admin
   with no confirmation step: friction here means it does not get used, and
   an unused contact log is the state we are trying to leave. */
router.post('/orders/:id/log-contact',              outreachCtrl.logContact);
router.post('/orders/:orderId/returns',             returnsCtrl.openReturn);

/* ── Returns ─────────────────────────────────────────────────── */
// ── Coupons ──────────────────────────────────────────────────────────
// Create, edit, pause. No delete route exists, deliberately: a redemption
// row points at a coupon and the FK is ON DELETE RESTRICT, so retiring a
// code is a status change, never a deletion.
router.get ('/coupons',             couponsCtrl.list);
router.get ('/coupons/new',         couponsCtrl.form);
router.post('/coupons',             couponsCtrl.save);
router.get ('/coupons/:id',         couponsCtrl.form);
router.post('/coupons/:id',         couponsCtrl.save);
router.post('/coupons/:id/status',  couponsCtrl.setStatus);

router.get ('/returns',              returnsCtrl.list);
router.post('/returns/:id/approve',  returnsCtrl.approve);
router.post('/returns/:id/deny',     returnsCtrl.deny);
router.post('/returns/:id/receive',  returnsCtrl.receive);
router.post('/returns/:id/resolve',  returnsCtrl.resolve);

/* ── Email Templates ─────────────────────────────────────────── */
router.get ('/settings/email-templates',           emailTplCtrl.list);
router.get ('/settings/email-templates/:id/edit',  emailTplCtrl.editForm);
router.post('/settings/email-templates/:id/toggle',emailTplCtrl.toggle);
router.post('/settings/email-templates/:id',       emailTplCtrl.save);

/* ── Pages (CMS) ─────────────────────────────────────────────── */
router.get ('/pages',                      pagesCtrl.adminList);
router.get ('/pages/new',                  pagesCtrl.adminNew);
router.post('/pages',                      pagesCtrl.adminCreate);
router.get ('/pages/:id/edit',             pagesCtrl.adminEdit);
router.post('/pages/:id/delete',           pagesCtrl.adminDelete);
router.post('/pages/:id/toggle',           pagesCtrl.adminToggle);
router.post('/pages/:id',                  pagesCtrl.adminUpdate);

/* ── Authors ─────────────────────────────────────────────────── */
/* No delete route, deliberately: pages.author_id has no foreign key, so
   removing an author would silently orphan every article pointing at it.
   is_visible does the same job reversibly. */
router.get ('/authors',            authorsCtrl.adminList);
router.get ('/authors/new',        authorsCtrl.adminNew);
router.post('/authors',            authorsCtrl.adminSave);
router.get ('/authors/:id/edit',   authorsCtrl.adminEdit);
router.post('/authors/:id',        authorsCtrl.adminSave);

/* ── Menus ───────────────────────────────────────────────────── */
router.get ('/menus',                                        menusCtrl.adminList);
router.post('/menus/:handle/items',                          menusCtrl.adminAddItem);
router.post('/menus/:handle/items/:itemId/delete',           menusCtrl.adminDeleteItem);
router.post('/menus/:handle/items/:itemId',                  menusCtrl.adminUpdateItem);
router.post('/menus/:handle/reorder',                        menusCtrl.adminReorder);

/* ── Marketing / JMV Demand Reports ─────────────────────────── */
router.get ('/marketing/jmv',                jmvCtrl.dashboard);
router.post('/marketing/jmv/run-rollup',     jmvCtrl.triggerRollup);
router.get ('/marketing/jmv/stockout',       jmvCtrl.stockoutDrilldown);
router.get ('/marketing/jmv/new-arrivals',   jmvCtrl.newArrivalsDrilldown);
router.get ('/marketing/jmv/financials',     jmvCtrl.getFinancials);

/* ── Marketing / WC Inventory Analysis ──────────────────────────
   Water Creation national wholesale shipments. Units only — there is
   deliberately no financials route here, unlike JMV above. */
router.get ('/marketing/wc',                 wcCtrl.dashboard);
router.post('/marketing/wc/run-rollup',      wcCtrl.triggerRollup);

/* ── Marketing / Customers & Acquisition ────────────────────────
   Every figure on these pages excludes rows flagged is_test. See
   customerAnalyticsController for why that is not optional. */
router.get ('/marketing/customers',          custCtrl.dashboard);
router.get ('/marketing/site',               siteCtrl.dashboard);
router.get ('/marketing/customers/:id',      custCtrl.detail);
router.post('/marketing/customers/:id/test', custCtrl.toggleTest);

/* ── Customer outreach ──────────────────────────────────────────
   Contact Customer, resend receipt, correct a mistyped address.

   ⚠️ ORDER MATTERS. '/marketing/outreach/template' is registered BEFORE
   '/marketing/customers/:id' would ever see it — different prefix, so no
   conflict today, but the literal path is kept out of the ':id' family
   deliberately so a future wildcard cannot swallow it. The same mistake
   was avoided explicitly in the shipping block below.

   Every POST here is covered by the global CSRF middleware in server.js
   (line 793), which rejects any non-GET without the session token. There
   is nothing per-route to add, and nothing per-route to forget. */
router.get ('/marketing/outreach/template',          outreachCtrl.loadTemplate);
router.get ('/marketing/customers/:id/merge-preview', outreachCtrl.mergePreview);
router.post('/marketing/customers/:id/message',      outreachCtrl.sendMessage);

/* ── Shipping (WWEX SpeedShip) ────────────────────────────────── */
router.get ('/shipping',                  shippingCtrl.index);
router.get ('/shipping/dashboard',        shippingCtrl.dashboard);
router.get ('/shipping/track-search',     shippingCtrl.trackPage);
router.get ('/shipping/invoices',         shippingCtrl.invoices);
router.get ('/shipping/create',           shippingCtrl.createForm);
router.post('/shipping/rates',            shippingCtrl.getRates);
router.post('/shipping/book',             shippingCtrl.bookShipment);
router.post('/shipping/cancel',           shippingCtrl.cancelShipment);
router.get ('/shipping/document',         shippingCtrl.getDocument);

/* Saved pickup (origin) addresses — the dropdown on the create form.
   Registered BEFORE any '/shipping/:something' wildcard would be, so a
   future param route cannot swallow these paths.

   There is deliberately NO delete route: shipments.pickup_address_id
   points at these rows, so removal is deactivation. See the controller
   header. */
const pickupCtrl = require('../controllers/pickupAddressController');
router.get ('/shipping/pickup-addresses',              pickupCtrl.index);
router.post('/shipping/pickup-addresses',              pickupCtrl.save);
router.post('/shipping/pickup-addresses/:id/deactivate', pickupCtrl.deactivate);
router.post('/shipping/email-documents',  shippingCtrl.emailDocuments);
router.post('/shipping/run-poll',         shippingCtrl.runStatusPoll);
router.get ('/shipping/track/:bol',       shippingCtrl.trackShipment);
router.post('/shipping/validate-address', shippingCtrl.validateAddress);
router.get ('/shipping/open-orders',      shippingCtrl.openOrders);

/* ── Theme Editor ───────────────────────────────────────────── */
router.get ('/theme',          ctrl.themeEditor);
router.post('/theme',          ctrl.themeSave);
router.post('/theme/preview',  ctrl.themeSavePreview);
router.post('/theme/reorder',    ctrl.themeSaveOrder);
router.post('/theme/duplicate',  ctrl.themeDuplicate);

/* ── Image / Video Upload (theme editor) ────────────────────── */
router.post('/upload',        ctrl.uploadMiddleware,      requireCsrf, ctrl.uploadImage);
router.post('/upload/video',  ctrl.uploadVideoMiddleware, ctrl.uploadVideo);
router.get ('/upload/probe',  ctrl.uploadProbe);  // diagnostic: check upload dir

/* Email diagnostics. brevoService never throws and checkoutController
   ignores its result by design, so a dead email channel is invisible
   everywhere else. This page asks Brevo directly. See the controller
   header — do not remove it as temporary. */
const emailDiag = require('../controllers/emailDiagnosticsController');
router.get ('/diagnostics/email',         emailDiag.page);
router.post('/diagnostics/email/test',    emailDiag.sendTest);
/* Unblocking is the only route back for a customer who clicked the
   Unsubscribe button Brevo puts above every sign-in code. */
router.post('/diagnostics/email/unblock', emailDiag.unblock);

/* ══════════════════════════════════════════════════════════════════════
   RFLPOS SYNC — PARKED, NOT ABANDONED

   WHY IT IS OFF (corrected 2026-09-03)
     rflpos.com came under a malicious attack on 2026-07-28. BVO was NOT
     compromised and there was no incident on this side. Syncing was not
     live at the time — the one-way sync had been stood up and tested but
     was not in production use — so it was disconnected pre-emptively, out
     of caution, rather than in response to anything reaching BVO.

   WHY THE CODE IS STILL HERE
     Deliberate. The handlers in adminController remain because this feature
     is coming back, not because anyone forgot to delete them. Do not treat
     them as dead code.

   WHAT IT IS FOR
     BVO and RFLPOS can list the same physical item. Without a sync, the
     same unit can sell twice — once on each side — and one of those
     customers gets an apology instead of a vanity. Preventing that double
     sale is the whole point.

   WHEN IT COMES BACK — THE CONSTRAINT THAT MATTERS
     BVO PULLS. RFLPOS NEVER PUSHES.

     No inbound endpoint RFLPOS can call, no webhook, no credential held on
     the RFLPOS side that reaches BVO. BVO initiates on a schedule, fetches,
     validates against an expected schema and sane bounds, then writes.

     That keeps the blast radius one-way no matter what happens over there:
     a compromised RFLPOS can serve bad DATA — which validation catches —
     but has no path to execute anything here. It holds even if the sync
     later becomes bidirectional at the business level; "BVO writes to
     RFLPOS" is still BVO initiating an outbound call, not RFLPOS reaching in.

     The original design was already one-way, so re-enabling should mean
     confirming that property rather than rebuilding for it.

   The route registrations below stay commented until that review is done.
   ══════════════════════════════════════════════════════════════════════ */
// router.get ('/sync/probe',        ctrl.syncProbe);
// router.get ('/sync',              ctrl.syncPage);
// router.post('/sync/run',          ctrl.syncRun);
// router.post('/sync/approve/:id',  ctrl.syncApprove);
// router.post('/sync/skip/:id',     ctrl.syncSkip);
// router.post('/sync/approve-all',  ctrl.syncApproveAll);
// router.post('/sync/settings',     ctrl.syncSaveSettings);
router.all('/sync*', (req, res) => res.status(503).render('pages/error', {
  pageTitle: 'Sync Unavailable',
  message:   'RFLPOS sync is temporarily disabled.',
}));

module.exports = router;
