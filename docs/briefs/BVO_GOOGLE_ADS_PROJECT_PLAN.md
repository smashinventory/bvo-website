# Google Ads — project plan

Written 2026-12-29. Search-side plan. The Shopping / Merchant Center side is
`BVO_GMC_ADS_STRATEGY.md` and is **not** restated here; where the two touch it
is called out.

> This plan is built to be argued with. Every number is labelled as measured,
> owner-stated, or assumed. Nothing is presented as fact that is not one.

---

## 0. The honest starting position

| Fact | Value | Source |
|---|---|---|
| Captured orders, 30 Sep – 28 Dec | **10** | `revenue.js` IS_COUNTED, measured |
| Captured revenue, same window | **$7,676.45** | measured |
| AOV in use | **$852** | owner, 2026-12-29 |
| Purchase conversion value sent | **⅓ of order** | owner decision |
| Design session value | **$107** (⅛ AOV) | owner decision |
| Gross margin | **UNKNOWN** | ⚠️ blocker, see §2 |
| Campaigns running | **none** | Ads account 463-040-4539 |
| Products | 6,051 | sitemap |
| Crawl health | 92% OK, no 429s, 196/196 key pages live | measured today |

**Roughly three orders a month.** That single number drives most of what
follows, and it is the thing most agency playbooks would quietly ignore.

---

## 1. What the White Glove work actually bought us

This is the part that makes BVO's account different from a generic vanity
retailer's, and it should be spent deliberately rather than admired.

| Asset | Ad use |
|---|---|
| **11 expertise guides** live under `/inspiration/` | Non-brand informational capture; remarketing audience seeding; the "they taught me something" entry to a considered purchase |
| **10 measuring-mistakes page** | The single best problem-aware landing page on the site. Matches "vanity doesn't fit", "wrong size vanity", "rough-in" intent |
| **Luxury LP + solid-wood LP** (deliberately orphaned) | Purpose-built, no nav leakage, 9-model showcase. These exist *for ads* |
| **27 filter landing pages** | Long-tail exact-match destinations — size, finish, sink count — without sending traffic to a raw filtered grid |
| **About, four pillars, founder named** | The trust page a $2k+ considered buyer checks before converting. Feeds Quality Score via site quality signals and feeds remarketing |
| **Design session booking** | ⚠️ **The strategically important one. See §4.** |
| **Deals page** | The mid-income funnel's only landing surface (R5) |
| **Free samples** | Micro-conversion and list-builder for a long consideration cycle |
| **Claims register + superlative ban** | Ad copy can be *gated* — see §7. Almost nobody does this |

**The asymmetry to exploit:** competitors sell vanities. We can credibly run
ads that say *we stop you buying the wrong one*. The measuring-mistakes page
is proof, not a promise, and it is already published.

---

## 2. Three things must be true before one dollar is spent

### 2.1 ⚠️ The GA4 property link is wrong

Found 2026-12-29: the GA4 property **linked to the Ads account is 288422493**.
The property actually receiving data is **257622552**. Imported conversions
would silently be zero. **Verify and relink before launch.** This is the
cheapest catastrophic error in the whole plan.

### 2.2 ⚠️ Gross margin is unknown, so break-even ROAS is unknown

```
break-even ROAS = 1 ÷ gross margin
```

At 30% margin that is 3.33×. At 40%, 2.5×. **We do not know which.**

Compounding it: we report **⅓ of order value** to Google, so
**Google's ROAS column is one third of true revenue ROAS.** A displayed 300% is
900% real. Any target set must be divided by three, and anyone reading the
column without knowing this will conclude the opposite of the truth.

**Owner input needed:** blended gross margin on vanities, after the freight
subsidy implied by "free shipping on most orders". Until then, no ROAS target
and no scale decision.

### 2.3 The measurement must survive a real purchase

Booking conversion proven end to end today. **Purchase has not yet been proven
on a real order** — only in executed tests. First live order after launch:
confirm it lands in Ads at ≈ ⅓ of value, once, with the order number as the
dedup key.

---

## 3. Account architecture

Four campaigns. Deliberately few — at three orders a month, splitting budget
across many campaigns guarantees none of them learns anything.

```
BVO-01  Problem-Aware Search      (White Glove's edge)
BVO-02  Category Search           (size / finish / sink, mid-funnel)
BVO-03  Brand-Term Defence        ⚠️ OFF — owner decision, see below
BVO-04  Deals / Mid-Income        (R5's second audience, separate everything)
```

**No Performance Max.** Owner decision, and correct at this volume: PMax needs
conversion density we do not have, and it would blend the two audiences R5
deliberately separates.

**No brand terms.** Owner decision. Revisit only if a competitor bids on
"Bathroom Vanities Outlet" — check quarterly in the auction insights report.

**BVO-01 and BVO-04 must never share a keyword, an audience, or an ad group.**
R5 is explicit that the two funnels do not cross. The negative-keyword
architecture in §8 is what enforces it.

---

## 4. The strategic call: optimise for bookings, not purchases, at first

This is the most important recommendation in the document and it is contrarian.

**The problem.** Smart Bidding needs roughly 15–30 conversions in 30 days to
work. We produce **~3 purchases a month**. Any purchase-optimised automated
strategy will never leave learning, and will spend the budget finding that out.

**The lever.** The design-session booking is a *free* conversion for the user,
has no price objection, and is a genuine qualifier for an $852 AOV considered
purchase. It can plausibly run at 5–10× the rate of purchases.

**So:**

- **Phase 1 bids on bookings**, with purchase as a secondary signal
- Both stay Primary in the account, because both are real business outcomes
- The booking's $107 keeps the account honest: it is ⅛ of AOV, so a campaign
  that buys bookings at $107 is break-even *only if the sessions convert*
- **Track session → order conversion rate from the first booking.** If it is
  materially below 1-in-8, the $107 is wrong and the bidding is wrong with it

⚠️ **The risk, stated plainly:** optimising for a cheap conversion teaches
Google to find people who book and never buy. The guard is the session→order
rate, reviewed before any scale decision. If we cannot measure it, we do not
scale on it.

---

## 5. Keyword strategy, mapped to the pages that already exist

Three tiers. Every keyword has a named destination — no keyword goes to the
homepage.

### Tier 1 — Problem-aware (BVO-01). Highest margin, lowest competition.

| Theme | Destination |
|---|---|
| vanity won't fit / measuring / rough-in / door swing | `/inspiration/bathroom-vanity-measuring-mistakes` |
| narrow / shallow / small bathroom | `/inspiration/narrow-shallow-bathroom-vanity-guide` |
| one sink or two / double vanity decision | `/inspiration/one-sink-or-two` |
| solid wood / real wood / what's it made of | `/inspiration/solid-wood-bathroom-vanity` |
| what does a vanity cost | `/inspiration/bathroom-vanity-cost-guide` |

These are cheap because competitors bid on *products*, not *problems*. They
are also where the measuring-mistakes page converts an anxious buyer into a
design session.

### Tier 2 — Category + attribute (BVO-02). The volume.

Size × finish × sink-count against the 27 filter landing pages. Exact and
phrase only. Example: *"48 inch bathroom vanity double sink"* →
`/collections/bathroom-vanities-with-tops/sink/double`, not a raw filtered grid.

### Tier 3 — High-intent luxury (BVO-01). Lowest volume, best fit.

"luxury bathroom vanity", "high end bathroom vanity" →
`/inspiration/luxury-bathroom-vanity`, which exists for exactly this and is
orphaned from the nav so it carries no browse leakage.

### Deliberately excluded

- Brand terms (owner)
- Competitor names (brand-safety and claims risk)
- "cheap", "discount", "clearance" → **BVO-04 only**, never BVO-01/02

> **Status:** tasks #470–473 (live SERP mining, Keyword Planner volume, ranked
> top-20 with CPC-vs-margin) are **still open** and are the input to the final
> keyword list. The structure above does not depend on them; the bids do.

---

## 6. Budget and ramp

| Phase | Weeks | Shape |
|---|---|---|
| **0. Pre-flight** | — | §2 blockers cleared. No spend |
| **1. Learn** | 1–4 | BVO-01 only. Manual CPC. Small fixed daily cap. Question: *what does a design session cost?* |
| **2. Widen** | 5–8 | Add BVO-02 on the best Tier-2 terms only. Question: *what does an order cost?* |
| **3. Decide** | 9+ | Scale, cut, or stop — against the margin floor from §2.2 |

**Manual CPC throughout Phase 1** (owner decision, and right): with this
conversion volume, automated bidding has nothing to learn from, and manual
keeps the cost per click visible while we find out what a click is worth.

**The learning budget is the product.** Phase 1's output is a number — cost per
booking — not revenue. Budget it as research with a defined end, and do not
judge it on ROAS.

⚠️ **Attribution lag is real.** 90-day click window on a considered purchase
means Phase 1's true performance is not visible until Phase 2. Do not cut a
campaign in week 3 on week-3 data.

---

## 7. Ad copy — gated, the same way the site is

**This is a genuine advantage and costs nothing to keep.**

Everything in `claims.js` and `FORBIDDEN_SUPERLATIVES` applies to ad copy, not
just pages. Ad text is a published claim in exactly the same sense.

**Usable, already registered:**

- "25 years, where most of this category offers one" — `APPROVED_CLAIMS`
- "Among the longest warranties in the industry" — ✅ *"the longest"* would be
  false, one brand beats us
- Free samples, free shipping on most orders, 30-day returns — owner-stated
- The founder named, in construction since 1999 — owner-stated

**Banned in ad copy, same list as the site:**
*longest warranty · best warranty in the industry · unmatched · nobody else
comes close · industry-leading*

**Proposed:** extend `gate_positioning_claims.js` to read an
`ads/ad_copy.json` of live headlines and descriptions, so a banned superlative
cannot reach an ad any more than it can reach a page. Ads are the *easiest*
place for an unverified claim to appear, because they are written fast, in a
small box, under pressure to be punchy — and they are the one surface where a
false claim is also a Google policy violation.

---

## 8. Negative keyword architecture — the funnel guard

R5 says the two audiences never cross. That is enforced by shared negative
lists, not by good intentions.

| List | Applied to | Contains |
|---|---|---|
| `NEG-bargain` | BVO-01, BVO-02 | cheap, discount, clearance, used, second hand, liquidation, wholesale |
| `NEG-premium` | BVO-04 | luxury, high end, bespoke, custom, designer |
| `NEG-junk` | all | jobs, salary, diy build, plans, how to build, repair, paint, refinish |
| `NEG-brand` | all | the owner's brand-term decision, enforced |
| `NEG-trade` | BVO-01, BVO-02, BVO-04 | wholesale, bulk, contractor pricing → trade program, not paid search |

⚠️ **`NEG-junk` matters more than it looks.** "Bathroom vanity" attracts DIY
and refinishing intent in volume. At our budget, a week of that is the whole
Phase 1 learning budget spent on people who will never buy furniture.

---

## 9. What would make me stop and say so

Written now, while nothing is at stake, so it is not rationalised later.

1. Cost per booking exceeds **$107** for two consecutive weeks → the conversion
   value is wrong or the targeting is
2. Bookings arrive but **session → order is materially below 1-in-8** → we are
   buying the wrong people
3. Clicks arrive, **no conversions of either kind after ~200 clicks** → landing
   pages or tracking, not bids. Stop and diagnose
4. **Search terms report shows DIY/repair intent dominating** → negatives
   failed; pause rather than patch
5. Any ad is disapproved for a **claim** → stop the whole account and fix the
   claim, because it will be on the site too

---

## 10. Open, and owner-only

| # | Needs | Blocks |
|---|---|---|
| 1 | **Blended gross margin on vanities** | Break-even ROAS, every scale decision |
| 2 | Verify + fix the **GA4 property link** (288422493 vs 257622552) | Launch |
| 3 | Phase 1 **daily budget** and total learning spend | Launch |
| 4 | Confirm **bookings-first optimisation** (§4) | Campaign setup |
| 5 | Geographic targeting — national, or freight-sensible regions only? | Campaign setup |
| 6 | Tasks #470–473: SERP mining, Keyword Planner volume, ranked top 20 | Bids, not structure |

---

## 11. What I would do first, in order

1. Fix the GA4 link (§2.1) — minutes, prevents a silent zero
2. Get the margin number (§2.2) — one conversation, unblocks every later decision
3. Finish #470–473 against the live SERP — I can do this now
4. Build BVO-01 with Tier 1 keywords and the four negative lists, **paused**
5. Walk the whole thing with you before anything goes live
6. Launch into the week after the hold window (first week of January 2027)

Nothing here spends money before 1 and 2 are answered.
