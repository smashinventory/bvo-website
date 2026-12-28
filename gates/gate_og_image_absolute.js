#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   gate_og_image_absolute.js
   ADDED 2026-12-28.

   og:image shipped as a relative path (`/images/uploads/…png`) from the
   day the tag was added. Open Graph does not resolve a relative URL
   against the page, so most scrapers fetch nothing — the share card falls
   back or renders blank, and nothing on the site reports it. It was found
   by reading the live tags, not by any test.

   Two things have to stay true, and a third must never become true:
     1. main.ejs must not hand a bare stored path to the tag.
     2. server.js must expose the canonical base to views.
     3. No template may hardcode the host to achieve 1 — that is the
        disagreement siteUrl.js exists to prevent.
   ═══════════════════════════════════════════════════════════════════════ */
const fs   = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fails = 0;
const check = (c, m) => c ? console.log('  PASS  ' + m)
                          : (console.log('  FAIL  ' + m), fails++);

console.log('\n=== gate_og_image_absolute ===\n');

const main   = read('views/layouts/main.ejs');
const server = read('src/server.js');

/* 1. The template absolutises. The old line assigned the stored value
      straight through; that exact shape must not come back. */
check(!/^const _ogImg\s*=\s*_seo\.og_image\s*\|\|/m.test(main),
      'main.ejs does not assign og:image straight from the setting');
check(/_ogImgRaw/.test(main) && /\/\^https\?:\\\/\\\/\/i\.test\(_ogImgRaw\)/.test(main),
      'main.ejs tests for an already-absolute value before prefixing');
check(/siteBase/.test(main),
      'main.ejs builds the absolute URL from siteBase');

/* 2. The base reaches views, from the one module allowed to know it. */
check(/res\.locals\.siteBase\s*=\s*require\(['"]\.\/utils\/siteUrl['"]\)\.base\(\)/.test(server),
      'server.js sets res.locals.siteBase from siteUrl.base()');

/* 3. No host literal in the layout. The preconnect to the IMAGE CDN
      subdomain is a different host and predates this; it is allowed by
      name so a new literal cannot hide behind it. */
const literals = (main.match(/https:\/\/[a-z0-9.-]*bathroomvanitiesoutlet\.com/gi) || [])
  .filter(u => !/images\.bathroomvanitiesoutlet\.com/i.test(u));
check(literals.length === 0,
      'main.ejs hardcodes no site host (found: ' + (literals.join(', ') || 'none') + ')');

console.log(fails ? `\nFAILED: ${fails} assertion(s)\n` : '\nAll assertions passed.\n');
process.exit(fails ? 1 : 0);
