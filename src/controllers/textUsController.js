'use strict';

/**
 * textUsController.js — GET /text-us
 *
 * The destination of the QR code printed on BVO material and of any
 * hand-placed "text us" link. The spec is BVO_TEXT_US_WRITEUP.md in the
 * project root; the behaviour lives in public/js/text-us.js.
 *
 * ⚠️ THE ROUTE PATH IS FIXED BY SOMETHING OUTSIDE THIS CODEBASE. The QR SVG
 * encodes https://www.bathroomvanitiesoutlet.com/text-us?src=qr — decoded
 * from public/images/bvo_qr.svg on 2026-11-29 rather than taken on trust.
 * Renaming this route silently breaks every QR already in print, which is
 * exactly the kind of break nothing here can detect. Regenerate the QR in the
 * same edit if it ever moves, and gates/gate_text_us.js asserts the two agree.
 *
 * noindex, because it is a utility page: one button, no content, and it would
 * compete for nothing it is useful to rank for. It carries no sitemap entry
 * either — sitemapController enumerates real pages and DB rows, so a
 * hardcoded route like this one never enters the map.
 *
 * ?src=qr is NOT read here. The tag it selects (BVO-QR vs BVO-P) only ever
 * affects the sms: href, which the client script builds; reading it
 * server-side would mean two places deciding the same thing. The canonical is
 * deliberately the bare path for the same reason the /search canonical is —
 * one page, not two.
 */

exports.index = (req, res) => {
  const siteUrl = require('../utils/siteUrl').base();

  return res.render('pages/text-us', {
    pageTitle:    'Text Us | BathroomVanitiesOutlet.com',
    metaDesc:     'Text our team at (877) 777-1948 with a question about a vanity.',
    noindex:      true,
    canonicalUrl: `${siteUrl}/text-us`,
  });
};
