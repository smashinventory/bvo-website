'use strict';

const express    = require('express');
const router     = express.Router();
const controller = require('../controllers/cartController');

router.get('/',        controller.index);
router.post('/add',    controller.add);
router.post('/update', controller.update);
router.post('/remove', controller.remove);

// Coupons. POST for both, including remove: applying or clearing a discount
// changes what the customer will be charged, which is not a GET.
router.post('/coupon',        controller.applyCoupon);
router.post('/coupon/remove', controller.removeCoupon);

module.exports = router;
