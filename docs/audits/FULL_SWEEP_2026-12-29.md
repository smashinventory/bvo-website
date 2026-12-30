# Full site sweep — 2026-12-29

Scope: 196 non-product URLs crawled in full (every page, inspiration guide and
collection in the sitemap), 12 product pages sampled, 7 page types checked for
tags, 143 gates executed, npm audit, live security headers, Search Console.

**Not covered:** 6,039 of 6,051 product pages (sampled 12), and anything needing
a login I don't have — GTM, Meta Events Manager. Listed at the end.

---

## CORRECTIONS TO THINGS I SAID EARLIER TODAY

Both were wrong and I want them on the record before the findings.

1. **"None of the guides are in the sitemap."** False. All 23 guides and ideas
   pages are in it, under `/inspiration/`, not `/pages/`. The sitemap splits by
   `page_type`. Nothing is missing.
2. **"47 sitemap URLs are not returning 200."** False. All 47 were **429s caused
   by my own crawl** tripping the storefront rate limiter at concurrency 6.
   Re-crawled slowly: **196 of 196 return 200.** No broken pages.

---

## 1. IS IT LIVE

Everything checked is live and serving 200.

| Item | Status |
|---|---|
| Hero rewrite | Live — "Without the mistakes & guesswork" |
| About, four pillars | Live — Expertise / Taste / Trust / Character, Sam Nazer named |
| 10 measuring mistakes | Live, 10,249 chars |
| 11 expertise + ideas guides | Live under `/inspiration/`, all 200 |
| Luxury + solid-wood LPs | Live |
| Collections (163) | All 200 |
| Policy pages (4) | Live, privacy policy carrying the Google Ads disclosure |
| text-us, design-session, samples | Live |
| Partner logos on About | 4/4 loading from Bunny |

No page in the sitemap is broken, noindexed by accident, missing an H1, or
missing a meta description. One page has two H1s: `/pages/contact-us`.

---

## 2. INTERLINKING

No dead internal links found across the 196 pages. No redirect chains.

**71 collection URLs canonicalise to a different URL.** All 71 are collections —
this is the filter-landing-page threshold working as designed (self-canonical
only above N products, #304). I checked the pattern, not all 71 individually;
worth one spot-check against `filterLandingPages` before the campaigns.

---

## 3. TAGS AND CONVERSIONS

Checked on 7 page types: homepage, collection, CMS page, guide, cart,
design-session, text-us.

| Tag | Result |
|---|---|
| GA4 `G-PLBNP2YD9K` | Present on all 7 |
| Google Ads `AW-447517768` | Present on all 7 |
| gtag loader | Present on all 7 |
| Meta pixel + noscript | Present on all 7 |
| **Google Tag Manager** | **Not present anywhere** |

**GTM is not installed on this site at all.** Tags are hardcoded gtag, not
managed through a container. That is a legitimate architecture, but it means:

- There is no GTM container to audit, so that part of your request has no
  subject on BVO.
- ⚠️ **The privacy policy we published today names "Google (Analytics, Tag
  Manager and Google Ads)".** Tag Manager is not actually deployed here. That
  wording came from the pre-existing policy and I carried it forward without
  checking. It overstates the vendor relationship. Low risk, but it is a factual
  inaccuracy on a legal page and should be corrected to "Analytics and Google
  Ads" unless you intend to add GTM.

Conversion plumbing was verified end to end earlier today: purchase label
`QyEyCKu-4dcdEMiostUB` at a third of order value, booking label
`CaLMCK6-4dcdEMiostUB` proven on a real booking, and the opt-out suppressing
both AW and Meta while leaving GA4 running.

**JSON-LD missing** on `/pages/about-us`, `/cart`, `/design-session`,
`/text-us`. About-us in particular should carry Organization schema — it is the
page Google uses for entity understanding, and it is the page that now carries
the founder and the expertise claims.

---

## 4. FUNCTIONAL

Links, nav and filter paths all resolve. The 163 collection URLs include every
clean filter path and all return 200 with correct canonicals.

Not tested, because they need interaction rather than fetching: bundle builder
step flow, cart drawer add/remove, search box, mobile megamenu accordion. These
need a browser session walking them; say the word and I will.

---

## 5. IMAGES

### Non-product pages — 4,976 image tags across 196 pages

| Issue | Count | Note |
|---|---|---|
| No alt text | 1,819 | **196 of these are the Meta pixel 1×1**, correctly `alt=""`. Real figure ≈ **1,623** |
| No width/height | 3,958 | 80% — CLS risk |
| No srcset | 2,917 | 59% — no responsive ladder |
| Foreign-hosted | 272 | see breakdown |
| data: URI | 3 | all on the homepage |

Alt-text gaps concentrate at **25 per collection page** — that is the product
card grid. One template fix closes well over a thousand of them.

### Foreign hosts — of the 272, only 70 are genuine hotlinks

| Host | Count | Verdict |
|---|---|---|
| www.facebook.com | 196 | Meta pixel 1×1. **Not a hotlink.** Expected |
| i.ytimg.com | 2 | YouTube facade. Expected, on the owned list |
| res.cloudinary.com | 4 | **Our own** Cloudinary account. Expected |
| **images.salsify.com** | **32** | ⚠️ Vendor CDN — see below |
| **jamesmartinvanities.com** | **32** | ⚠️ Hotlink |
| **cdn.shopify.com** | 2 | ⚠️ Hotlink |
| **keetchen.com** | 2 | ⚠️ Hotlink |
| **i5.walmartimages.com** | 2 | ⚠️ Hotlink |

⚠️ **The Salsify ones are a regression, not a leftover.** `cdnUrl.js` exists
precisely to stop product images reverting to `images.salsify.com` on every
import — the header records 56,623 rows reverting once already. They are back on
`/collections/accessories`, `/collections/accessories/accessory-type/knobs-legs`,
`/collections/bathroom-vanities/finish/light-wood`, and two JMV model pages.
That suggests the rewrite is not covering accessories/knobs. **This is the most
important image finding** — it will regrow by itself every night otherwise.

⚠️ **`/authors/sam-nazer` carries four different foreign hosts at once** —
jamesmartinvanities, shopify, keetchen, walmartimages. It aggregates guide
thumbnails, so it inherits every hotlink in the guides.

⚠️ **`gate_no_hotlinked_images` only scans migration files**, not the `pages`
table or `product_images`. That is why none of these were caught. The gate has a
hole, and widening it is the durable fix.

### Product pages — 12 sampled, 290 images

- **0 foreign hosts.** All on Bunny. The catalogue itself is clean.
- 12 missing alt — 1 per page.
- **290 of 290 missing width/height AND srcset.** Every image on every product
  page. This is the highest-traffic template on the site and it has no
  dimensions and no responsive ladder at all.

---

## 6. SECURITY

### Gates: 136 of 143 pass

Of the 7 failures, **4 are sandbox artifacts** (no network to the live site, no
DB connection, no platform-matching `sharp` binary) and **3 are real**:

| Gate | Finding |
|---|---|
| `gate_bundle_cache_bust` | site-bundle.css no longer matches the hash recorded against `?v=54`. Either the CSS changed without bumping the version, or the record is stale. Returning visitors may be served cached old CSS |
| `gate_cutover_config` | a file outside `siteUrl.js` writes the host as a literal URL — known pre-existing red |
| `gate_design_sessions` | Google OAuth env vars not all set, so Meet provisioning falls back to phone — known, task #466 |

### Headers

| Header | Status |
|---|---|
| Content-Security-Policy | ✅ present, 1,009 chars, nonce + `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'` |
| X-Content-Type-Options | ✅ nosniff |
| X-Frame-Options | ✅ SAMEORIGIN |
| Referrer-Policy | ✅ strict-origin-when-cross-origin |
| Cross-Origin-Opener-Policy | ✅ present |
| X-Powered-By | ✅ suppressed |
| **Strict-Transport-Security** | ❌ **absent** |
| Permissions-Policy | ❌ absent (minor) |

⚠️ **HSTS is missing.** For a site taking card payments this is the one real
header gap. `upgrade-insecure-requests` is in the CSP, which is not the same
thing — it does not protect the first request of a session.

Note: `'unsafe-inline'` does appear in `script-src`, but alongside a nonce and
`'strict-dynamic'`, which modern browsers honour over it. That is the correct
compatibility pattern, not a weakness.

### Dependencies — 4 vulnerabilities, 0 critical

| Severity | Package | Issue | Fix |
|---|---|---|---|
| HIGH | sharp 0.33.5 | libvips/libheif CVEs | needs Node ≥20.9 for 0.35.6 — task #467 |
| HIGH | xlsx 0.18.5 | Prototype pollution | **No npm fix.** SheetJS publishes fixed builds on its own CDN only |
| MODERATE | axios 1.21.1 | allowAbsoluteUrls redirect bypass | fixable by bump |
| MODERATE | semver 6.3.1 | ReDoS | fixable by bump |

`xlsx` parses **vendor-supplied feeds** (James Martin, Huntington Brass) and
admin uploads. A crafted workbook is the attack path. Low likelihood, real path.

`axios` is in `wwexService` (shipping) and `brevoService` (email) — both talk to
third parties, so the redirect bypass matters more than the version number
suggests.

### Rate limiting — checked, and correct as-is

150 requests / 5 minutes / IP, with `/robots.txt`, `/sitemap.xml`, the Merchant
feed and static prefixes exempt. The code deliberately does **not** bypass
Googlebot, with a note saying to build that only if Search Console shows crawl
errors.

**Search Console shows none.** 476K crawl requests, 92% OK, 7% 301, 1% 404, and
no 429s at all. The decision not to build the bypass is still right. No action.

---

## SECOND PASS — four of my own flags did not survive checking

The owner pushed back and asked me to verify my assumptions before flagging.
Four did not hold up. Recorded here rather than quietly dropped.

### ❌ "HSTS missing — payments site" — WRONG FRAMING

Checkout uses the **Stripe Payment Element**. `checkout-payment.ejs` states it
outright: *"Card data never enters a DOM node this site."* Fields are mounted in
Stripe-hosted iframes. PCI scope is SAQ-A — card data never touches our origin,
so HSTS has nothing to do with card safety here.

Session cookies are already `secure: true` in production, `httpOnly`,
`sameSite: lax`, so the cookie-theft-by-downgrade path is closed too.

**Revised:** HSTS is worth adding as defence-in-depth — it protects the first
navigation of a session against SSL-strip, and stops a user clicking through a
cert warning. **Low priority, not a payments gap.**

### ❌ "~1,623 images missing alt text" — MOSTLY CORRECT BY DESIGN

Classified the no-alt images by role instead of counting them:

| Role | Verdict |
|---|---|
| `meta-pixel-1x1` (1 per page) | `alt=""` is **correct** — tracking pixel |
| `product-img-hov` (24 per collection page) | **Correct.** The second, hover image of a card. The primary image already carries the product name; giving the duplicate alt text would make a screen reader announce every product twice |

The bulk of the 1,819 is those two. **Real gaps are small and specific:**
`inspo-hero-img`, `inspo-byline-photo`, and `author-guide-img` (15 on
`/authors/sam-nazer`).

### ❌ "290/290 product images missing width/height — CLS risk" — WRONG

`.gallery-main` carries `aspect-ratio: 4/3` in CSS. The box is reserved before
the image loads, so the main product image **cannot shift layout**. Reserving
space in CSS instead of HTML attributes is a legitimate modern pattern, and it
is what this codebase does deliberately.

**Revised, and narrower:** thumbnails already use the Bunny optimizer
(`?width=160`). The **main gallery image is served unresized** — no `?width=`,
no `srcset`. A phone downloads a full-resolution master. That is an **LCP and
bandwidth** finding on one image per product page, not a CLS finding on 290.

### ❌ "Salsify hotlinks are a regression" — QUANTIFIED, AND NOT WORTH CHASING

Measured instead of asserted:

| | Count |
|---|---|
| Images on our Bunny CDN | **4,679** |
| Images on images.salsify.com | **32** |
| **Share still on Salsify** | **0.68%** |

So **99.32% is done right.** The 32 are on 6 pages, and **24 of those 32 are on
two accessories pages** (`/collections/accessories` ×12,
`.../accessory-type/knobs-legs` ×12) — accessories, not vanities. The remaining
8 are scattered one-to-three per page.

**All 8 I load-tested render fine.** No broken images, no visual defect, no
customer-visible problem today.

Real risk, stated honestly: only if Salsify blocks hotlinking or rotates asset
IDs, at which point ~24 accessory thumbnails break. Accessories are the
lowest-value SKUs on the site.

**Verdict: log it, do not chase it.** Dropped from the ranked list. Worth one
line in OPEN_ITEMS so that if accessory images ever break, the cause is already
written down.

### ⚠️ Original Salsify reasoning, kept for the record

`cdnUrl.js` says unmapped URLs are *returned unchanged on purpose*, "so a
product whose masters were never pulled still shows pictures." Salsify URLs
appearing is the **documented fallback**, not necessarily a regression.

**Revised:** the real question is how many SKUs have no Bunny master. That is a
count, not an alarm, and it needs the `image_cdn_map` query parked below.

---

## WHAT IS ACTUALLY WORTH DOING

Three things. Everything else is noise before a campaign.

1. **Main product image is served unresized** — no `?width=`, no `srcset`, while
   the thumbnails beside it already use the Bunny optimizer. A phone pulls a
   full-resolution master as the LCP element on the template you are about to
   buy traffic to. This is the only finding with money attached.
2. **Privacy policy names "Tag Manager", which is not installed.** Two-minute
   wording fix on a legal page, and it is my error from this morning.
3. **`gate_bundle_cache_bust` is red** — returning visitors may be holding stale
   CSS. Needs ten minutes to confirm whether it is a real drift or a stale hash
   record.

## LOGGED, NOT CHASED

Each of these is real, none earns its keep right now:

| Item | Why it can wait |
|---|---|
| 32 Salsify images (0.68%) | All load. Worst case is 24 accessory thumbnails |
| 68 other foreign-hosted images | Guides and the author page; all load |
| Alt text on 15 author-guide images, inspo hero, byline photo | Small, genuine, low traffic |
| JSON-LD on About | Modest SEO gain |
| HSTS | Defence-in-depth; cards are Stripe-hosted, cookies already `secure` |
| Two H1s on contact-us | Cosmetic |
| axios + semver bumps | Routine; fold into the next deploy |
| `xlsx` prototype pollution | **DECIDED — see below** |

## DECISION: xlsx 0.18.5 prototype pollution — accept and document

Taken 2026-12-29.

**The exposure.** `xlsx` 0.18.5 carries a high-severity prototype pollution
advisory with **no fix available on npm** — SheetJS left the npm registry and
publishes fixed builds only from its own CDN. `npm audit fix` cannot resolve it
and never will.

**Where it runs.** Five importers (`importJamesMartinFeed`,
`importHuntingtonBrass`, `jmvMovementRollup`, `wcMovementRollup`, `syncJMFeed`)
and `adminController`'s upload path.

**Why accepting is reasonable here:**

- Every input is either a vendor feed from James Martin / Huntington Brass, or
  a file an authenticated admin uploaded. There is **no public upload path into
  xlsx** — the trade upload goes through `sharp`, not this.
- Exploiting it requires a crafted workbook. For the feeds that means
  compromising the vendor's file first; at that point the feed itself is the
  bigger problem.
- The jobs run in the Node process, not in a browser, so there is no XSS leg.

**Why the alternative is not obviously better.** Moving to the SheetJS CDN
build swaps a known, bounded, documented exposure for a **supply-chain change**
— fetching a dependency from outside the registry, outside `npm audit`, outside
lockfile verification, into the process that writes the product catalogue. That
is a real risk traded for a theoretical one.

**So: accept, and make the acceptance visible rather than silent.**

**Revisit if any of these becomes true:**

1. SheetJS returns to npm, or a maintained fork is published there
2. An xlsx upload path is exposed to anyone who is not an admin
3. The advisory is upgraded to critical, or a working exploit is published
4. A vendor feed is ever fetched from a URL that is not the vendor's own host

Nothing to do today. This is a decision with a trigger list, not a backlog item.

---

## NEEDS YOU

- **GTM** — nothing to audit; confirm whether BVO should use it at all
- **Meta Events Manager** — #437, confirming the pixel CSP fix, still unverified
- **phpMyAdmin** — the DB-side image audit (alt text and hosts across
  `product_images` and `pages`) needs SQL; I'll write it when you're back
- Any fix above that touches live data or the repo
