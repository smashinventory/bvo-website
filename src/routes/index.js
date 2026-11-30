'use strict';

const express        = require('express');
const router         = express.Router();
const homeController       = require('../controllers/homeController');
const searchPageController = require('../controllers/searchPageController');
const textUsController     = require('../controllers/textUsController');

router.get('/', homeController.index);

/* /text-us — the QR code's destination. Mounted here, on the root router,
   because the path is encoded in a QR that is already in print: it is a
   top-level page and it cannot move. See src/controllers/textUsController.js. */
router.get('/text-us', textUsController.index);

/* /search — where site.js sends the shopper when they press Enter in the
   header search bar rather than clicking a suggestion. This route did not
   exist, so every one of those shoppers got a 404. Mounted here, on the
   root router, because it is a top-level page like the homepage. */
router.get('/search', searchPageController.index);

module.exports = router;
