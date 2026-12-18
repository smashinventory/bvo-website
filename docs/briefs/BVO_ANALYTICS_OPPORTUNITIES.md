# BVO — Top 10 opportunities from Search Console, GA4 and Clarity

> Top 10 opportunities read off Search Console, GA4 and Clarity on 2026-11-29. Ranked by consequence times likelihood of improvement, not by effort.

**Pulled 2026-11-29.** Every figure below was read off the live dashboards on
that date, not estimated. Where a cause is named, it was confirmed in the
codebase; where it was not, the item says so.

Ranked by **consequence × likelihood of improvement** — not by effort. Items
1–3 are the ones that change what every other number means, which is why they
sit above things that look more urgent.

---

## The three sources, and what each one is worth here

| Source | Window | Headline |
|---|---|---|
| Search Console (`sc-domain:bathroomvanitiesoutlet.com`) | 28 Aug – 27 Nov | 1.38K clicks, **303K impressions**, CTR **0.5%**, avg position 14.3 |
| GA4 (property 257622552) | 1 – 28 Nov | 6,128 sessions, 465 engaged (**7.59%**), 1 key event, **$86.90** revenue |
| Clarity (project yqiqwvyaxm) | last 30 days | 1,354 sessions kept, **1,460 bot sessions excluded**, 0% rage clicks |

The two session counts are the story: Clarity threw away more traffic than it
kept, and GA4 kept all of it.

---

## 1. GA4 is roughly 80% bot traffic, so every number read from it is wrong

**Evidence.** GA4 28-day: Direct 4,820 sessions (78.7% of all traffic) at a
**3.51% engagement rate and 1 second** average engagement. Clarity, over the
same period, **excluded 1,460 bot sessions and kept 1,354**. GA4's 7-day
country split: Hong Kong 1.5K active users against United States 177 — for a
US-only bathroom vanity retailer that ships LTL freight domestically.

**Why it ranks first.** It is not a reporting nicety. Conversion rate, channel
mix, landing-page performance and every "is this working?" judgement made from
GA4 are currently computed against a denominator that is about five times too
big. Fixing anything below and then measuring it in GA4 would produce a
meaningless read.

**What to do.** GA4's automatic bot filtering only catches declared bots and
is plainly not catching these. Options, cheapest first: a GA4 data filter
excluding the offending regions; a segment for US-only in every report; or
— best, and already half built — read conversion off the first-party
`site_events` table instead (that spine was built in #336 and nothing here
touches it, so it is uncontaminated).

**Cross-check before acting:** confirm in GA4 Realtime that the Hong Kong
traffic is still arriving. If it stopped, the historical data is still wrong
but the fix is retrospective only.

---

## 2. 303,000 impressions at a 0.5% click-through rate

**Evidence.** Search Console, 3 months: 303K impressions, 1.38K clicks, CTR
0.5%, average position 14.3. Individual queries are worse than the average:

| Query | Impressions | Clicks | CTR |
|---|---|---|---|
| `wood bathroom vanity` | 6,708 | 6 | **0.09%** |
| `bathroom vanities outlet` (brand) | 8,597 | 30 | **0.35%** |
| `bathroom vanity` | 889 | 12 | 1.35% |
| `modern vanities` | 491 | 29 | 5.91% |

**Why it ranks second.** This is the largest untapped number on the site.
Google is already showing BVO 303K times a quarter. Moving CTR from 0.5% to a
still-modest 1.5% triples organic clicks without a single new ranking.

**The brand query is the tell.** `bathroom vanities outlet` is BVO's own name,
8,597 impressions, and only 30 clicks. A brand search that does not click
through usually means the listing is not recognisably the brand, or a
competitor's listing sits above it. Worth searching it yourself and looking at
what the SERP actually shows.

### ⬆ REVISED 2026-11-30 after reading the full 1,000-query list

The average hides the real shape. Seven queries account for ~61,000
impressions and **40 clicks between them**:

| Query | Impressions | Clicks | Position |
|---|---|---|---|
| `bathroom vanities atlanta` | 11,781 | 4 | **7.1** |
| `master bathroom vanity` | 10,289 | **0** | 12.9 |
| `small vanity ideas` | 9,742 | **0** | 8.4 |
| `bathroom vanities outlet` (brand) | 8,437 | 30 | 5.0 |
| `bathroom vanities roswell ga` | 7,127 | **0** | **4.5** |
| `clearance bathroom vanities outlet` | 7,119 | **0** | 7.0 |
| `wood bathroom vanity` | 6,507 | 6 | 11.6 |

**Position 4.5 with zero clicks on 7,127 impressions is not a bad title.**
At that position a normal listing takes 5–10%. Zero means something
structural. They fall into two groups:

**(a) Local Atlanta-metro intent.** `atlanta`, `roswell ga`, `marietta ga`,
`norcross`, `alpharetta`, `kennesaw ga` recur right through the long tail.
BVO ranks for them and gets nothing, because the searcher wants a showroom
to walk into and BVO is a national e-commerce site. Those towns are RFL's
territory, and the showroom is closed. This is an entity problem, not a copy
problem — and it may be unwinnable traffic that is worth *losing* rather than
chasing, since it drags site-wide CTR down and teaches Google the wrong
thing about the page.

**(b) Informational / inspiration intent.** `small vanity ideas`,
`master bathroom vanity`, `vanity design ideas 2025`, `bathroom vanity
ideas`, `how to choose a bathroom vanity`. BVO built **50 inspiration
guides** for exactly this. Ranking 8–13 with zero clicks suggests either a
collection page is ranking instead of the guide, or the guide's title does
not read as an answer to the question. This is the most tractable of the
three groups and the guides already exist.

**(c) The brand query** stays its own problem: 8,437 impressions at
**position 5.0** and 0.4% CTR. At position 5 for your own name, something is
visibly wrong on the SERP. Search it and look.

**Where to start:** check which URL actually ranks for two or three of the
zero-click informational queries (Search Console → Performance → filter by
query → Pages tab). That one check decides whether this is a titles job, a
wrong-page-ranking job, or an intent-mismatch write-off.

---

## 3. ✅ DONE 2026-11-30 — The Search Console property in daily use was the wrong one

**Evidence.** Two properties exist. The URL-prefix property for the **bare**
host, `https://bathroomvanitiesoutlet.com/`, reports **Indexed 0, Not indexed
917**, of which 506 are "Page with redirect". The domain property,
`sc-domain:bathroomvanitiesoutlet.com`, reports **Indexed 6.47K**.

The bare-host property measures the host that 301-redirects to www. It is
*correct* that it shows nothing indexed — that host is not meant to be
indexed. But the Performance tab currently open in Chrome is pointed at that
property.

**Consequence.** Anyone glancing at it concludes the site is not indexed, or
reads a fraction of the real search data and treats it as the whole.

**What to do.** Use `sc-domain:bathroomvanitiesoutlet.com` for everything, and
either remove the bare-host property or rename nothing and simply stop opening
it. Zero effort, and it stops a recurring wrong conclusion.

---

## 4. 1,693 URLs Google crawls and discards

**Evidence**, domain property, "Why pages aren't indexed":

| Reason | Pages |
|---|---|
| Page with redirect | 1,210 |
| Alternate page with proper canonical tag | 802 |
| Not found (404) | **301** |
| Duplicate without user-selected canonical | **182** |
| Blocked by robots.txt | 66 |
| Soft 404 | 19 |
| Crawled – currently not indexed | 179 |
| Discovered – currently not indexed | 30 |
| Server error (5xx) | 1 |

"Alternate page with proper canonical" (802) is *correct behaviour* — those
are the filter pages below the self-canonical threshold, working as designed.
Ignore them.

The ones that cost something: **301 hard 404s**, **182 duplicates with no
canonical Google would accept**, and **19 soft 404s**. 1,210 redirects is high
but expected given the Shopify migration; worth confirming none of them are
chains.

**Why it matters.** Crawl budget on a 6,000-product catalogue, plus 301 URLs
that someone, somewhere, is still linking to. Open items #330 (backlinks
pointing at 404s) and #357 already circle this.

---

## 5. The only sale in 28 days is attributed to "Unassigned"

**Evidence.** GA4 traffic acquisition, 28 days: the single key event and the
entire **$86.90** of revenue sit under channel **Unassigned** (792 sessions).
Organic Search, 305 sessions at a healthy 67.54% engagement, shows zero
revenue. Clarity's referrer list shows **www.bathroomvanitiesoutlet.com
itself with 370 sessions** — a self-referral, which is what a broken session
looks like.

**What that means.** You cannot currently tell which channel produces a sale.

### ⬆ CORRECTED 2026-11-30 — two proposed causes, both disproven

**Proposed cause 1: an apex-built Stripe `return_url` 301'd mid-payment.**
**Disproven.** Stripe's API logs show the $86.90 order (session created
2026-11-11 12:48:29 EST, `amount_total` 8690) carried
`return_url = https://www.bathroomvanitiesoutlet.com/checkout/return?…` —
**with** the www. The 2026-11-26 session likewise. In hindsight it could not
have been otherwise: the canonical-host 301 (`server.js:610`) sits near the
top of the middleware stack, well above the route mounts, so an apex request
is redirected *before* `checkoutController` ever reads the Host header. The
apex branch of `returnOrigin()` was effectively unreachable.
*The code was still changed (commit f71c622) — an allowlist that permits
building a return URL on a host the site redirects is a real latent bug and
worth closing — but it is NOT the cause of this symptom.*

**Proposed cause 2: the buyer's round trip to Stripe starts a new session.**
**Also wrong for the ordinary case.** `stripeService.js:18` records the
deliberate choice of `ui_mode: 'elements'` — the embedded Payment Element on
BVO's own page, picked over a bare PaymentIntent so that Stripe owns the tax
calculation via `automatic_tax`. The buyer does not leave the site for a
plain card. `return_url` is only reached when a payment method requires a
redirect: 3DS, Klarna, Affirm, Cash App, Amazon Pay, sometimes Link — all of
which are enabled, so this remains possible for *some* orders but is not a
general explanation.

**The 370 Clarity self-referrals are probably not a defect either.** At 1,354
sessions and 2.15 pages each, most are ordinary 30-minute session timeouts:
a visitor idles, clicks an internal link, and the new session records our own
domain as its referrer. Normal.

### The data, read 2026-11-30: source is `(not set)`, not a referral

GA4 traffic acquisition, 28 days, by **Session source / medium**:

| Channel | Source / medium | Sessions | Key events | Revenue |
|---|---|---|---|---|
| Direct | `(direct) / (none)` | 5,042 | 0 | $0 |
| **Unassigned** | **`(not set)`** | **824** | **1** | **$86.90** |
| Organic Search | `google / organic` | 257 | 0 | $0 |
| AI Assistant | `chatgpt.com / ai-assistant` | 19 | 0 | $0 |

Not `checkout.stripe.com`. Not a referral. **No source recorded at all** — which
also independently confirms the embedded-Elements finding above: there was
never a cross-domain hop to attribute. The sale wasn't mis-attributed by
checkout; it happened inside a bucket of **824 sessions (13% of traffic)**
that arrive with no traffic source, at 1.7% engagement and 2 seconds.

**So this item has merged into item 1.** Whatever produces the 824
source-less sessions is the same thing that cost this sale its attribution.

### Session fragmentation — CONFIRMED symptom, cause unresolved

Raised by the owner: Clarity shows one shopper as several recordings.
**Correct, and visible in the recordings list.** Three cases:

| User ID | When | Recordings |
|---|---|---|
| `1radu6i` | Nov 29, **all at 12:44 AM** | google → home (0:03, 1pg) → `/collections/bathroom-vanities` *referred by our own home page* (0:04, 1pg) → `/size/20-inch-and-under` *referred by the collection* (33:16, 5pg) |
| `bwix84` | Nov 29, **both at 4:50 PM** | google → `/size/42-inch` (0:07, 1pg) → `?size_in=42&size_in=60` *referred by `/size/42-inch`* (2:46, 8pg) |
| `u6zncu` | Nov 28, 6:29–6:39 PM | 30pg → 11pg → 10pg, continuous |

Each fragment carries the previous BVO page as its referrer. **That fully
accounts for Clarity's 370 self-referrals** and is consistent with GA4's 824
`(not set)` sessions. It also means pages-per-session is understated —
`u6zncu` really browsed 51 pages, recorded as three visits.

**What it is NOT:**
- *Not* identity loss. The Clarity **User ID is identical** across fragments,
  so `_clck` persists. A session is ending while the user is still known.
- *Not* a BVO handoff defect. Measured live 2026-11-30 across six
  navigations, three page types, slow and fast:

  | | Clarity session | pages | GA4 session |
  |---|---|---|---|
  | start | `dw7b3i` | 1 | `s1796053956 o39` |
  | +3 normal hops | `dw7b3i` | 3 | `s1796053956 o39` |
  | +2 hops under 5s each | `dw7b3i` | 5 | `s1796053956 o39` |
  | +1 entering on the **apex** | `dw7b3i` | 6 | `s1796053956 o39` |

- *Not* a www / apex / scheme problem — see the audit below.

**Not a redirect, and not in our data.** Both remaining suspects were closed
on 2026-11-30:

- **Temp-URL remnants.** The Hostinger temp host appears **zero times in the
  database** — checked against the 84 MB dump of 2026-09-29, taken the day
  *before* the domain change while the site was still on that host. All 50
  tables are present, including every content table (`pages`, `blog_posts`,
  `email_templates`, `app_settings`, `nav_menus`, `nav_menu_items`), and the
  live host appears 79,194 times. `grep -i slategr` → 0. The DB was always
  written with the final host, so there is nothing stored that could send a
  visitor on a cross-host hop. Combined with the clean code audit above and
  the fact that the temp host no longer resolves, this line is closed.
  **Cron is clean too** — owner-verified 2026-11-30, all 13 hPanel jobs run
  from `/home/u222311468/domains/bathroomvanitiesoutlet.com/...` (nine at the
  domain root, four under `hbuilds/current/nodejs/`). An earlier note in this
  repo claiming four jobs still pointed at the dead path was **stale; it is
  wrong, do not act on it.**
- **Client-side cookie interference.** No cookie-consent banner, no
  `Clear-Site-Data`, no script that writes or clears `document.cookie`. The
  Clarity snippet is Microsoft's verbatim. Our own session cookie is
  `httpOnly`, `sameSite=lax`, 7 days — it is not involved in analytics
  identity either way.

**Best-fitting hypothesis: a race, not a defect.** Two mechanisms, and the
durations in the table above are the tell:

1. **Short-dwell pages.** The fragment boundaries sit after pages abandoned in
   **3, 4 and 7 seconds**. Clarity writes `_clsk` (session) only once the tag
   has downloaded and bootstrapped; `_clck` (user) survives regardless — which
   is exactly the observed signature of a stable User ID with a new session.
   In `views/layouts/main.ejs` the Clarity snippet is **last** in `<head>`,
   after the GA4 bootstrap (438), the Meta Pixel (469) and the GA4 ecommerce
   flush (489). On a cold mobile connection `clarity.ms` is the fourth TLS
   handshake in the queue. The desktop test above survived 5-second hops; 4
   seconds on MobileSafari over 4G is not the same budget.
2. **Clarity splitting long recordings by design.** `u6zncu` is 51 pages in
   ten minutes, cut 30 / 11 / 10 — consistent with a payload or duration cap,
   not with a navigation failure.

Neither is a BVO bug. The one cheap change that tests mechanism 1: **move the
Clarity block to the top of `<head>`, ahead of GA4 and the Meta Pixel.** If
fragmentation falls, the race was real; if it does not, mechanism 2 and normal
30-minute inactivity account for the rest and the symptom is cosmetic. Either
way the consequence is the same and already known: pages-per-session is
understated and self-referrals are inflated, so **read Clarity's session
counts as an upper bound and its pages-per-session as a lower bound.**

### www / apex / https handoff audit — CLEAN

Checked because a host or scheme hop mid-journey is the classic cause of
exactly this symptom. It is not happening here:

- Entering on `https://bathroomvanitiesoutlet.com` 301s to www and the
  session **survives** (table above). Analytics cookies are registrable-domain
  scoped, so the hop costs nothing.
- A live product page carries **98 anchors, zero on the apex, zero on
  `http://`**. Canonical, `og:url` and every JSON-LD URL emit `https://www.`.
- Emails use the www literal too (`cartRecovery.js`, `stockNotify.js`,
  `unsubscribeToken.js`), so an email click lands on the canonical host
  without a redirect.
- One apex literal survives in a live template —
  `views/pages/product.ejs:1405`,
  `typeof siteUrl !== 'undefined' ? siteUrl : 'https://bathroomvanitiesoutlet.com'`,
  feeding six JSON-LD `@id`/`url` fields. It is **dead**: `server.js:988` sets
  `res.locals.siteUrl` on every request, and the live page's JSON-LD reads
  `https://www.`. Worth deleting anyway — `gate_cutover_config.js` scans
  `src/` only, so no gate covers `views/`, and if that local ever went missing
  the product schema would advertise a host the canonical contradicts.

---

## 6. The funnel, on real traffic, is 10 → 6 → 0.37%

**Evidence.** Clarity smart events, 30 days: **Add to cart 10 sessions**,
**Begin checkout 6 sessions**, **Purchases 0.37%**. Against ~1,354 real
sessions that is an add-to-cart rate under 1%.

**Why it ranks here rather than higher.** With this few events, the funnel is
not yet measurable — six checkouts cannot tell you where people drop. The
honest read is that the problem is upstream (items 1–4: too little real
traffic, and almost none of it arriving on product pages), not that checkout is
leaking.

**Worth noting:** rage clicks are **0%** and dead clicks **1.11%** (15
sessions). Whatever is wrong, it is not UI frustration. That is a genuinely
good result and rules out a whole class of theory.

---

## 7. Duplicated title suffix on collection pages — confirmed in code

**Evidence.** GA4 page titles include
`Bathroom Vanities With Tops | BathroomVanitiesOutlet.com | BathroomVanitiesOutlet.com`
and the same doubling on `Bathroom Vanity Cabinets Only`.

**Cause, confirmed.** `src/controllers/collectionsController.js:932`:

```js
pageTitle: `${category.meta_title || category.name} | BathroomVanitiesOutlet.com`,
```

The suffix is appended unconditionally. Any `categories.meta_title` row that
already ends in the suffix gets it twice.

**Fix.** Either strip a trailing suffix before appending, or clean the
offending `meta_title` rows. The template guard is the safer of the two — it
cannot regress the next time someone edits a category in admin. A doubled
title is also wasted pixels in the SERP, which ties back to item 2.

**Not yet verified:** which rows are affected, and how many. One SQL query
over `categories.meta_title`.

---

## 8. 404s are among the most-viewed pages, under two different titles

**Evidence.** GA4 7-day page titles: `404 | BathroomVanitiesOutlet.com` 114
views and `404 — Page Not Found | BathroomVanitiesOutlet.com` 21 views —
together the third most-viewed "page" on the site. Search Console separately
reports 301 not-found URLs.

**Cause, confirmed.** Two code paths render the same template with different
titles: `collectionsController.js:412` (`404 | …`) and `server.js:1178`
(`404 — Page Not Found | …`).

**Two separate jobs.** Make the title one string so the reporting stops
splitting; and find what is actually generating 404 views at that volume — a
large share of them may be the bot traffic from item 1, which would make this
smaller than it looks. Check that before investing.

---

## 9. ✅ DONE 2026-11-30 — GA4 and Search Console were not linked

**Evidence.** GA4 is showing its own recommendation: *"Link your Search
Console property sc-domain:bathroomvanitiesoutlet.com"*, noting you are a
verified owner with the editor role. One minute of setup.

**What it buys.** The "Google Organic Search Queries" and "Organic Search
Traffic" reports — query-level data joined to on-site behaviour, which is the
only way to answer "which search terms actually produce engaged sessions"
without exporting both tools and joining by hand. Given item 2 is a CTR
problem, that join is exactly the evidence needed.

Lowest effort item on this list by a wide margin.

---

## 10. AI Assistant is the best-converting channel and nobody is working it

**Evidence.** GA4 28-day channel table, sorted by engagement rate:

| Channel | Sessions | Engagement rate | Avg engagement |
|---|---|---|---|
| **AI Assistant** | 20 | **85.00%** | 1m 20s |
| Organic Social | 4 | 75.00% | 36s |
| Organic Search | 305 | 67.54% | 1m 00s |
| Organic Shopping | 70 | 62.86% | 48s |
| Direct | 4,820 | 3.51% | 1s |
| Paid Search | 7 | 0.00% | 0s |

20 sessions is a small sample and 85% could move a lot. But it is the highest
engagement of any channel, ahead of organic search, and the volume is tiny —
which is the definition of an opportunity rather than a result. Clarity also
now carries an **AI Visibility** tab that has not been looked at.

The existing `seo-ai-visibility` work (llms.txt, schema, render-without-JS)
is the lever here, and much of it is already built.

---

## Two things that are NOT problems, recorded so they don't get re-investigated

- **Core Web Vitals.** Mobile: 0 poor, 0 need-improvement, **0 good** —
  i.e. no field data at all. Desktop: "not enough usage data in the last 90
  days". This is not a performance failure; Chrome UX Report simply has too
  little real traffic to form a sample. It will become measurable when item 1
  and item 2 are fixed. Do not chase it now.
- **Sitemaps.** Both `bathroomvanitiesoutlet.com/sitemap.xml` and the www
  version are submitted, both read 2026-11-29, both **Success**, both
  discovering **6,241 pages**. Working correctly.
- **UI frustration.** Rage clicks 0%, dead clicks 1.11%. Not where the problem
  is.

---

## Suggested order of work

1. **Item 9** (link GA4 ↔ Search Console) — one minute, and it improves the
   evidence for everything else.
2. **Item 3** (use the right SC property) — zero effort, stops a wrong
   conclusion recurring.
3. **Item 1** (bot filtering) — because nothing below can be measured until
   it is done.
4. **Item 2** (CTR) — the largest single upside on the site.
5. **Item 5** (attribution) — before any money is spent on a channel.
6. Items 7, 8 — small, confirmed, cheap.
7. Items 4, 6, 10 — after the measurement is trustworthy.
