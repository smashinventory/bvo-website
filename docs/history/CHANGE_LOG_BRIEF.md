# BVO Change Log Brief

> The running log of every change, with dates and reasons. Search here first when asking when something broke.
*Last updated: 2026-12-04*

---

## Six gates were dead, all from one line in themeSettings.js
**Date:** 2026-12-05

**What happened.** The JM review figures work added `jmv_reviews:
jmvReviews.DEFAULTS` to the `DEFAULTS` object in `themeSettings.js`. Six gates
slice that object literal out of the file as text and evaluate it in a `vm`
sandbox, which detaches it from module scope — so the `require` at the top of
the file is not in the slice, and every one of them died with
`ReferenceError: jmvReviews is not defined`.

Affected: `gate_button_templates`, `gate_filter_landing_pages`,
`gate_hero_settings`, `gate_nav_single_source`, `gate_section_text`,
`gate_settings_storage`. One line added to each sandbox; all six pass.

**Only two were on the known-red list.** The other four had been failing
silently. Nobody noticed because the per-push neighbour checks only ever run a
hand-picked handful of gates — a sweep of all 120 had not been run in a while,
and that is the actual lesson here rather than the missing require.

**⚠️ A false alarm, recorded so it is not repeated.** The same sweep found
eight more red gates, which were reported as "code has drifted". That was
wrong. The classifier bucketed anything not matching three error regexes as a
real failure, and the bucket label was read as evidence. Two were then checked
properly and both are **stale gates, not broken code**:

- `gate_cart_pricing` hard-matches the string `SELECT price, compare_price,
  category_id FROM products`. The query now reads `SELECT p.price, p.compare_price,
  p.category_id … FROM products p` — same columns, same table, aliased for a
  join. The code is correct.
- `gate_deals_banners` looks for `dealsPct` and `0.375` inside
  `collectionsController.js`. `dealsPct` no longer exists anywhere in `src/`,
  and `0.375` now lives in `src/config/saleRule.js` as `DEFAULT_DEALS_FRAC` —
  the threshold was extracted into shared config. The code is correct, and
  better than what the gate was written against.

Seven of the eight guard files that changed *after* the gate was last touched,
which fits stale gates rather than drifted code. The remaining six are
unverified and should be assumed stale until each is read. Updating one means
re-deriving what it ought to assert against code that was deliberately
improved — worth doing one at a time with the owner, not in a batch.

---

## Warranty coverage: the first version was too narrow
**Date:** 2026-12-04 (follow-up to the entry below, same day)

**What the live check found.** After `c469db6` deployed, a scan of 60 James
Martin product pages showed 46 with the warranty and **14 with nothing** —
mirrors, linen cabinets and console vanities among them. I had assumed that
was the half-finished `product_type` migration. It was not: the util's
covered set was simply too small.

**The document does not say "vanities".** It says *"James Martin Vanities
**products** are warrantied … for twenty-five (25) years"*, with one carve-out
for stone tops. Restricting coverage to cabinets and vanities-with-tops
under-claimed on about a quarter of the brand — including the mirrors and
linen cabinets the "Complete the Look" strip pushes buyers toward.

**⚠️ But not a blanket default-allow**, which was the obvious next move and is
wrong. `CATEGORY_TYPE_MAP` in the JM importer can emit `MAP Price`, `MSRP`,
`Product Name` and `General Products` — spreadsheet header rows that reach
the column as real values. Defaulting unknown types to covered would print a
25-year warranty on those. The covered set stays an **explicit list** built
from the importer's own type map; unknown still fails closed to silence.

**Two traps in the new shape, both now asserted.** `Single Sink Vanity With
Top` contains the word "Top", so the covered-with-caveat branch must run
*before* the exclusion — reversing them silently strips the warranty from the
largest covered group. And backsplashes are excluded deliberately: they are
cut from the same stone as the tops.

**The harness found that one of my safeguards was dead code.** `TOP_PATTERN`
exists to catch surface types added later. Asserting that an unlisted
`Quartz Top` returns null proved nothing — anything absent from the covered
list already falls through to null, so **neutering the pattern entirely left
the gate green**. Its real job is to survive somebody *adding* a surface type
to the covered list, which is the one path fail-closed cannot cover. The test
now pushes the type onto `COVERED_PLAIN` first, then asserts the exclusion
still holds.

65 assertions, 14 mutations, all caught.

---

## The James Martin warranty was published as 1 year. It is 25.
**Date:** 2026-12-04

**The error.** `/pages/returns-policy` stated that James Martin products carry
a **one year** limited warranty. The James Martin warranty document, dated
10/01/2026, is headed *TWENTY FIVE-YEAR LIMITED PRODUCT WARRANTY*. We were
publishing a figure **twenty-five times short** on the largest brand in the
catalogue, while planning to make warranty coverage a headline proof point.
Found while reading the manufacturer documents into the positioning work.

**⚠️ The trap in fixing it.** The obvious correction is a "25-Year Warranty"
badge on every James Martin product. That is **false on thousands of
listings**, because the same document says: *"For vanity tops, this Warranty
does not apply to any stone tops, which have a separate manufacturer
warranty."* A vanity sold **with** a stone top is covered on the vanity and
not on the top. A stone top sold on its own is not covered at all. So the
honest answer depends on `product_type`, not on brand, and a brand-level badge
is exactly the mistake to guard against.

**What changed.** `src/utils/warranty.js` is the single place allowed to
decide what may be said. `forProduct({brand, product_type})` returns the term,
a scope sentence, and the stone caveat where one is owed — or **null**, which
means print nothing. Cabinet-only gets the term with no caveat; vanity-with-
top gets the term plus the caveat; tops on their own and every non-James-
Martin brand get silence. `productsController` resolves it once and passes it
to the view; `product.ejs` renders it under the trust bar and hard-codes no
figure of its own.

**Huntington Brass is deliberately absent**, and this is not an oversight.
Their terms are real and often *better* than James Martin's — limited lifetime
on ceramic cartridge faucets and on chrome and PVD finishes — but they vary by
**cartridge type and finish**, neither of which we model per SKU. Claiming a
term we cannot determine per product is the same error wearing a new coat.
Returns null until the data exists. (Authorized-dealer status with Huntington
Brass, and their direct-to-customer shipping, confirmed by the owner
2026-12-04; their warranty excludes *"web purchases from unauthorized
e-tailers"*, so this mattered.)

**Verification.** `gate_warranty_claim.js` does not grep the view for "25". It
**calls the real util** with real product shapes and **renders the real
template block through EJS**, then reads what came out — 26 assertions. It
also asserts the duplicated `CABINET_TYPES` / `WITH_TOP_TYPES` lists still
match `productsController`'s copies, so drift is caught by machine.

**The harness found a hole in the gate.** The "non-James-Martin gets no claim"
test used `product_type: 'Faucet'`, which returns null down the fall-through
path whether or not the brand check exists — so deleting `if (brand !== JMV)`
left the gate **green**. Fixed by testing another brand with a
James-Martin-*shaped* `product_type`, which is the only way that check is
load-bearing. 10 mutations, all caught after the repair.

**Still to do:** the policy page itself is DB-stored CMS content, so the
corrected text is an admin paste rather than part of this commit. It is
section 2 of `docs/policy/WARRANTY_SECTION_DRAFT.md`, which also carries the
Huntington Brass terms, the open question about their dealer agreement, and a
Prop 65 note.

---

## shipments: the freight / insurance split is recorded, not just the total
**Date:** 2026-12-01

**⚠️ THIS ONE HAS AN ORDER. Run the SQL migration BEFORE the code deploys.**
The INSERT names the three new columns; against a table that does not have
them yet, every booking fails with *Unknown column 'freight_charge'*. The
migration is harmless on its own — nothing reads the columns until the code
lands — so running it early is free and running it late breaks bookings.

**Why.** `total_charge` holds the billed figure and **cannot be decomposed
afterwards**. We have one observation — $3,304.55 declared → $35.00 — which
fits a flat fee *and* a ~1.06% rate equally well. If it is a rate, subtracting
a remembered $35 gives a wrong freight figure on every other declared value.
These columns are how we find out which it is.

The booking endpoint has been *sending* `freightCharge`, `insuranceCharge` and
`insured` since 551c17b; they were accepted and dropped for want of anywhere
to put them.

**What changed.** `migrations/2026-12-01_shipment_charge_split.sql` adds three
nullable columns; `shipments_table.sql` gains them too so the canonical CREATE
does not drift; the controller binds them; the shipments list shows the split
under the total. `SELECT s.*` already carried them, so no query changed.

**NULL is not zero.** Rows booked before today get NULL — "not recorded" —
which is distinct from `0.00`, "the carrier charged nothing". The controller
coerces absent fields to NULL rather than 0, and the list view shows the split
only when `insurance_charge > 0`, so a pre-migration row renders the total
alone instead of "$NaN freight".

**Verification.** `gate_shipment_charge_split.js` **parses the real INSERT**
and compares three numbers that must agree: columns listed (35), placeholders
plus `NOW()` literals (33 + 2), and the length of the values array (33). It
also asserts position, not just presence — mysql2 binds positionally, so a
swap writes freight into the insurance column with every count still correct.
28 assertions.

That count mattered: **while writing this the placeholder count was briefly
wrong**, and only counting found it. My first attempt at counting was also
wrong — it truncated at the `)` inside `NOW()` and reported 33 where the truth
was 35.

**The harness found two more holes, both mine:**

- *Absent `insuranceCharge` collapsing to 0* passed, because only the
  **freight** expression was being exercised. They are separate lines of code
  and are now asserted separately.
- *A `NOT NULL` column in the migration* passed, because the check was
  `/ADD COLUMN[^,;]*NOT NULL/` — and `DECIMAL(10,2)` contains a comma, so the
  character class stopped dead and the pattern could never match anything.
  Replaced with a plain absence check, which is true here and unbreakable.

9 mutations, all caught after those repairs — including dropping one
placeholder, swapping two columns, and leaving `shipments_table.sql` out of
step with the ALTER, which is precisely how the `status` ENUM mismatch
happened.

**Rollback:** `DROP COLUMN` ×3, written into the migration file.

---

## Shipment Date no longer defaults to tomorrow after 7pm
**Date:** 2026-12-01

**The bug.** The shipping form defaulted its Shipment Date with
`new Date().toISOString().split('T')[0]` — **UTC**. On EST (UTC−5) the UTC
calendar date rolls at **7:00pm local**, so anyone setting up a shipment in the
evening got **tomorrow** pre-filled. That field drives both the rate WWEX
quotes and the pickup it is asked to make.

BVO closes at 5:30pm, so the live margin was **90 minutes** — not the four
hours a −4 offset would suggest; December is EST, −5. Safe on an ordinary day,
and silently wrong on a holiday catch-up evening. Fixed rather than lived with,
at the owner's call.

**Two instances, not one.** The server-rendered default (`create.ejs:128`) and
a client-side fallback used for the pickup date when Step 1 is blank
(`create.ejs`, the confirm-step builder). Both had the identical defect.

**Server-local time is not the fix.** It looks correct on a developer machine
in Eastern and is still UTC on the Hostinger box — the same bug wearing a
disguise. The zone is therefore **named**: `carrierRules.todayInTz()`, defaulting
to `America/New_York`. That module already owns `TZ_BY_STATE`, `DEFAULT_TZ` and
`_localNow()`; a second date helper elsewhere would have been the thing to
avoid. Client-side the browser *is* the operator's machine, so `todayLocal()`
reads local parts and no zone needs naming.

**Verification.** `gate_ship_date_default.js` **freezes the clock** at 8:30pm
EST and asserts the answer is still that day — the defect is invisible at every
hour a test suite normally runs, so a gate that did not travel in time could
not see it. 16 assertions, including 12:01am (genuinely tomorrow) and a summer
instant where EDT and a hardcoded −5 diverge.

**The mutation harness found two holes in that gate**, both mine:

- *Server-local instead of a named zone* passed, because this sandbox's local
  zone happened to agree with Eastern at the test instant. Fixed by asserting
  that **three zones give different answers** — a function ignoring its argument
  returns the same string three times, whatever the host clock says.
- *A hardcoded −5 offset* passed, because at 01:30 UTC both −4 and −5 land on
  1 July. Fixed by moving the summer instant to 04:30 UTC, where they diverge.

8 mutations, all caught after those repairs.

**No schema, no migration, no dependency.** Three files.

---

## Rate Shop: the OFFER is the bookable unit — insured bookings were shipping uninsured
**Date:** 2026-12-01

**Found on the first production rate shop.** Yesterday's insurance fix was
right about the symptom and wrong about the structure. The correction is more
serious than the thing it corrects.

**What WWEX actually returns.** Products carry an `offerId`. An **offer** is
one service product plus its own surcharges, and it is the unit you book. With
insurance requested, WWEX returns the insured *and* uninsured variant of every
service as separate offers:

```
Southeastern, insured response:
  f88dddb0 :: Standard   $147.80
  7a16deb0 :: Standard   $147.80 + $35 insurance   ← the real insured Standard
  97c91d33 :: Guaranteed $187.80
  20d8b202 :: Guaranteed $187.80 + $35 insurance
```

Verified across **all 12 carriers / 57 products** in the live response: every
offer holds exactly one service, every carrier returns an insured twin for each
service it quotes, and the base price is identical between twins.

**Two defects, and the second is the one that matters.**

1. **Double-counted surcharge.** Grouping by carrier flattened across offers and
   summed *both* $35 lines into $70, bolted onto a base rate — **$217.80 shown
   where $182.80 is owed.** (AAA Cooper, with no Guaranteed service, had only
   one insurance line and so was correct at $209.70 — matching SpeedShip's $210.
   That single agreement was luck, not correctness.)

2. **The booking took the wrong offer.** The slot held the *first* match, which
   was the **uninsured** twin. An operator ticking insurance saw $217.80 and the
   booking sent offer `f88dddb0` — the offer with no insurance on it. **A $3,304
   load would have shipped on carrier limited liability while the operator
   believed it was covered**, with $217.80 recorded against it. Wrong price,
   wrong record, no cover. Confirmed live before any booking was made.

**The collision warnings were my own guard misfiring.** Yesterday's
"N extra rates could not be placed in a column" fired on every carrier, because
the uninsured twin looked like a duplicate. The guard did its job — it refused
to pick silently — but it was reporting legitimate data, which is how a warning
becomes noise. It now fires only on genuine ambiguity.

**The fix.** Three passes: assemble offers from the flat product list; choose
one offer per carrier per column, preferring the variant that matches the
current mode; publish the chosen offer's service rate so `offerId` and
`offeredProductId` belong to the offer actually being booked. Where insurance
was requested and a carrier returned no insured offer, the row is **shown and
labelled** rather than dropped.

**Verification.** `gate_rate_insurance.js` now uses the **real production
offers, IDs and prices** as fixtures — 62 assertions. The assertion that would
have caught this: *the chosen Standard offer is `7a16deb0`, not `f88dddb0`*.
`mutate_rate_insurance.sh` is 23 mutations, including keying offers by carrier
again, removing the mode preference (books the uninsured twin), inverting the
preference, and two services sharing one `offerId` — the shape that would mean
`offerId` is not the unit this code rests on. All 23 caught, none missed.

When the harness was first re-run against the rewrite it reported **4 BROKEN
anchors rather than 4 false passes**, which is the whole reason it distinguishes
the two.

**📌 The price comparison against SpeedShip remains void.** The two quotes
described different freight — ours 29×41×40 @ 164 lb across 5 handling units,
SpeedShip's 48×40×40 @ 264 lb in one. Six carriers matched to the cent and two
(Southeastern, XPO) did not, most likely minimum-charge effects. Re-run both
with identical inputs before concluding anything.

**📌 UPS:** zero UPS products in the production LTL response across all 12
carriers. The portal sources that $118 line elsewhere, so the grey-out rule is
dormant and **still unproven**.

**No schema, no migration, no dependency.** One view file, its gate and harness.

---

## WWEX production API base was wrong — corrected before the cutover
**Date:** 2026-11-30

**The defect.** `wwexService.js` had the production API base as
`https://speedship.wwex.com/svc`, derived by dropping the `staging-` prefix
from the staging host. **Production is `https://www.speedship.com/svc`** — a
different domain. WWEX confirmed it when they sent the production credentials.

**It had been wrong since the integration was written.** `WWEX_ENV` has never
left `staging`, so that branch was never executed. The first production call
would have failed at an unreachable host — and because the auth step runs
first and shares the same cutover, it would have read as a **credentials
problem**: the wrong thing to debug, on cutover day, with freight waiting.

**The evidence was already in this repo.** `WWEX_SUPPORT_REQUEST.md` records a
working `POST https://www.speedship.com/svc/setAlertFlow` returning 200.
`SHIPPING_GAP_ANALYSIS.md` noted the portal host differed from what was
recorded, then concluded *"the API base is separate from the customer UI host
and is unaffected"* — and stopped. That note has been corrected in place with
the reasoning left visible, because it is the kind of mistake that looks
careful: it spotted the discrepancy, formed a plausible explanation, and never
checked it against the 200 sitting two documents away.

The other two values WWEX supplied were already right: token URL
`https://auth.wwex.com/oauth/token`, audience `wwex-apig`.

**What changed.** The one constant, plus a new frozen `exports.endpoints`
carrying `{ env, authBase, apiBase, audience }` — hosts only, no secret. It is
exported because a constant read solely by the module that defines it cannot
be checked from outside without re-implementing its ternaries, and a gate that
re-implements the thing it checks agrees with the bug. That is precisely how
this sat unnoticed.

**Verification.** `gate_wwex_endpoints.js` loads the service **twice, once per
environment**, and asserts all three endpoints as exact strings — a "contains
speedship" check would have passed on the wrong host. 18 assertions. It also
holds the safe default: an unset, mis-cased (`Production`) or abbreviated
(`prod`) value must resolve to **staging**, never production.
`mutate_wwex_endpoints.sh` reintroduces 9 wrong states — the original host
first, plus the no-www and trailing-slash near-misses, a staging audience on
the production branch, and the dangerous direction: staging pointed at the
production API, where a "test" booking dispatches a real carrier. All 9 caught.

**No schema, no migration, no dependency.** Two docs and one constant.

**📌 The flip itself is still a manual step** — `WWEX_ENV=production` plus the
production client ID and secret in the Hostinger `.env`. Credentials never
pass through this repo or this chat. Once set, the red PRODUCTION banner
replaces the orange STAGING one, and **bookings dispatch real carriers and
bill the account**.

**📌 Known red, pre-existing:** `gate_cutover_config.js` — unrelated to this,
red before it (hardcoded host literals in `tradeController.js`,
`cartRecovery.js`, `stockNotify.js`, `unsubscribeToken.js`).

---

## Rate Shop: WWEX's broken UPS LTL rate is shown but cannot be booked
**Date:** 2026-11-30

**The hazard.** WWEX quote "UPS Ground with Freight Pricing" on LTL lanes at a
**50 lb non-palletized rate** — a known defect on their side. It is wrong for
anything on a pallet, and because it is the cheapest number on the page
($118 on order #31's lane) it sorts straight to the top and reads as the
obvious pick.

**Why it hasn't bitten yet, and why it is about to.** It is absent from our
table today **only because staging does not return it**. We filter nothing —
`wwexService.js:231` is `rawOffers.flatMap(...)`, every offer and every product
passed straight through; the only `.filter()` calls in the path are on distinct
transaction IDs, address lines and the SCAC list. So this arrives the day
`WWEX_ENV` flips to production. The owner's team already knows about it; the
person it will catch is a new hire on their first booking. That is who this is
for.

**Shown, not hidden.** The row stays, the price stays, the price is struck
through and is not a button, and the reason is printed on the row. Hiding the
carrier would be the same mistake as the $35 bug directly above this entry: a
figure quietly disappearing with nothing to say why. It is also the cheapest
line in the list, so its absence would get re-investigated by somebody,
probably more than once.

**Scope is the part worth getting right.** UPS is a perfectly good SMALLPACK
carrier — the stub rates in `wwexService.js` are UPS Ground and UPS 2nd Day
Air. A rule matching on carrier alone would grey out every legitimate
small-package rate we have. `productType: 'LTL'` is part of the rule itself,
and two gate assertions exist solely to hold that line.

**A table, not an `if`.** `_UNBOOKABLE_RULES` is a declarative list with a
reason attached to each entry. Vendor defects get fixed; when WWEX fix this
one, delete the entry rather than going archaeology through a template.

**⚠️ The patterns are unverified against a real response.** Staging never
returns this product, so the regexes are written from the label on
speedship.com, not from a payload we have parsed. The failure mode is chosen
deliberately: a **miss** leaves the rate bookable exactly as it is today — no
worse than current behaviour — and a **match** only ever removes a button and
prints a reason, never changes a price or hides a row. **On the first
production rate shop, confirm it actually fires.** If it does not, widen
`serviceLevel` in the rule table and nowhere else.

**Two layers.** `renderRates()` emits a blocked rate as text with no `id` and
no `data-act`, so there is nothing to click; `selectRate()` checks again and
refuses. A rule that lives only in the markup is one refactor from being gone.

**Verification.** 16 assertions added to `gate_rate_insurance.js` (53 total),
including the two product-type ones. `mutate_rate_insurance.sh` gained 6
mutations — rule removed, LTL scope dropped, rate hidden instead of struck
through, still rendered as a button, reason removed, `selectRate` guard
removed. 19 of 19 caught across the file.

**No schema, no migration, no dependency.** `views/pages/admin/shipping/create.ejs` only.

---

## Rate Shop: insurance no longer overwrites the Standard price, plus an insurance toggle
**Date:** 2026-11-30

**The bug, found on order #31 — the first live order to exercise this.** With
insurance on, **every carrier showed $35.00 in the Standard column.** The
Guaranteed column stayed correct, which is why it read as a display quirk
rather than a wrong price.

`create.ejs` had two slots per carrier and a two-way test: service level
contains "guarantee" → `gtd`, **everything else → `std`**. WWEX returns a
THIRD product per offer when insuring — the insurance line — whose service
level is not "guaranteed", so it fell through the `else` and overwrote the
real rate. Last write wins. Nothing threw and nothing logged.

**Why insurance is additive, established from the screenshots rather than
assumed.** Across SpeedShip's own insured and uninsured quotes for this
shipment, every carrier moved by **exactly +$35.00** — Southeastern 164→199,
AAA 175→210, TForce 189→224, Averitt 192→227, Estes 199→234, XPO 221→256,
RL 222→257, FedEx 233→268. Base rates unchanged; a flat line item folded
into the displayed price. On our side the Guaranteed column was byte-identical
between the two runs, which is the same fact seen from the other end.

**The discriminator is time-in-transit, not the service-level string.** The
insurance product carries no `transitDays` and no `estimatedDelivery` — which
is also why the "1 day · Dec 1" meta vanished from every row in the insured
screenshot, since that meta is read off whichever product landed in `std`. A
price with no delivery date attached is not a shipping service under any
naming WWEX might use, and we have never seen the string itself — only its
effect. Classifying on the string would have been a guess.

**Nothing is overwritten any more.** Services and surcharges are separated;
within services the first product to claim a slot keeps it, and a collision is
**reported on the row** rather than resolved silently. That silence is the
whole defect.

**The money now agrees in three places.** The surcharge is carried onto each
rate, so the table, the confirm screen and the booking all read through one
`selectedTotal()`. Previously only the table would have been adjusted, and the
booking would have stored a shipment cost $35 below the invoice — skewing
every margin report built on it.

**New: insurance toggle on the Rate Shop screen** (owner's request, modelled
on SpeedShip's). Insurance is part of the shopFlow REQUEST, so the two states
are two quotes: both are fetched on one click of Get Rates and cached, and the
toggle flips instantly between them. Fetched together deliberately — the two
figures then come from the same moment, where re-quoting per flip would
compare a rate from now against one from a minute ago and present the
difference as "the cost of insurance". The insured payload is
`Object.assign({}, body, …)` so the two can differ in nothing but the
insurance fields. Flipping clears the selection: each mode is its own shopFlow
with its own `productTransactionId` and offer IDs, and carrying a selection
across would book an ID belonging to the other quote. With no declared value,
or if the insured quote fails, the toggle is disabled **with the reason on the
label** rather than silently doing nothing.

**Verification.** `gate_rate_insurance.js` extracts the real script block out
of `create.ejs`, runs it against a stub DOM, and feeds `renderRates()`
synthetic WWEX responses — because the defect was a property of assignment
ORDER (`grouped[key].std = id` running twice), which no regex over the source
can see; the old and new code look nearly identical in text. 37 assertions,
all green. `mutate_rate_insurance.sh` reintroduces 13 wrong states, the first
being **the original defect restored verbatim**. All 13 caught, none missed.

**No schema, no migration, no new dependency.** `views/pages/admin/shipping/create.ejs`
only. Rollback is `git revert` of one commit.

**📌 Follow-up, deliberately NOT in this commit:** the booking now sends
`freightCharge`, `insuranceCharge` and `insured` alongside the billed total.
`shipments` has `total_charge` but no columns for the split, so those three
are currently accepted and dropped. The billed total — the correctness fix — IS
persisted. Two columns would make the split recoverable from the record.

**📌 Still open:** WWEX production credentials were requested 2026-11-30. Until
they arrive `WWEX_ENV` stays on staging, so the rate *values* here cannot be
compared against the SpeedShip dashboard. See the analytics-adjacent note in
that brief — staging and production are different rate tables, and UPS Ground
with Freight Pricing ($118, the cheapest option) does not appear in our
staging list at all.

---

## Microsoft Clarity moved to the top of `<head>` — testing the session-fragmentation race
**Date:** 2026-11-30

**What changed.** The Clarity block in `views/layouts/main.ejs` moved from last
in `<head>` to first, directly below the viewport meta. A `preconnect` to
`www.clarity.ms` was added beside it. The snippet itself is untouched —
byte-for-byte Microsoft's, same as before. A marker comment stays at the old
location with a pointer back.

**Why.** Clarity was reporting one shopper as several sessions: identical
Clarity User ID (so `_clck` persists) with a new session each time (so `_clsk`
does not). Clarity writes `_clsk` only after the tag downloads and bootstraps,
and **every fragment boundary in the three observed cases sat after a page
abandoned in 3, 4 or 7 seconds**. Behind the GA4 bootstrap, the Meta Pixel and
the GA4 ecommerce flush, `clarity.ms` was the fourth TLS handshake on a cold
mobile connection — and all three affected users were on Safari/MobileSafari.

**This is a hypothesis under test, not a fix.** A six-navigation desktop test
held one session together through 5-second hops, so the race is tight rather
than proven. If fragmentation falls, the ordering was the cause. If it does
not, the remaining explanations are Clarity splitting long recordings by design
(one observed case ran 51 pages in ten minutes, cut 30/11/10) and ordinary
30-minute inactivity — both measurement artifacts, neither a BVO bug, and the
investigation stops there. Either way the reading guidance is unchanged: treat
Clarity session counts as an upper bound and pages-per-session as a lower one.

**What was ruled out first,** all recorded in
`docs/briefs/BVO_ANALYTICS_OPPORTUNITIES.md` item 5:

- **The database.** The Hostinger temp host appears **zero times** in the
  84 MB dump of 2026-09-29 — taken the day *before* the domain change, while
  the site was still on that host. All 50 tables, every content table
  included; the live host appears 79,194 times. Nothing stored can send a
  visitor on a cross-host hop.
- **Cron.** Owner-verified: all 13 hPanel jobs run from the live domain path.
  An earlier note in this repo claiming four pointed at the dead path was
  **stale and wrong.**
- **The www/apex/https handoff.** Audited clean, and the apex 301 demonstrably
  preserves both the Clarity and GA4 session.
- **Cookie interference.** No consent banner, no `Clear-Site-Data`, no script
  writing or clearing `document.cookie`.

**It cannot go any higher in the document.** The CSP meta tag must be the first
thing after `charset`, because a meta policy only governs what follows it.
Above that line the first third-party script on the page would sit outside the
meta policy — a security regression dressed as a speed win. The gate asserts
this direction explicitly, not just "as early as possible".

**One mistake caught in review:** the preconnect was first written with
`crossorigin`. That warms the anonymous connection pool, which a plain
`<script src>` never reuses — it would have cost an extra handshake while
reading as an optimisation. The attribute is absent, and both the gate and the
mutation harness now hold that line.

**Verification.** `gate_analytics_tags.js` section 6 **renders the layout head
through EJS and measures byte offsets in the resulting HTML**, rather than
reading source order. That distinction is the point: source order only equals
browser order while all three tags stay in one file at top level, so a
source-offset check would keep passing if Clarity were moved into a partial.
8 new assertions (48 total in the file, all green). `mutate_clarity_order.sh`
reintroduces 8 wrong states — the full pre-fix ordering, a half-revert behind
GA4 only, the hoist above the CSP meta, the `crossorigin` preconnect, a deleted
preconnect, a preconnect below the script, a removed marker, and a dropped
`clarityId` guard. All 8 caught, none missed.

**No schema, no migration, no CSS, no dependency.** Rollback is `git revert` of
one commit, or move the block back to the marker.

**📌 Pre-existing red, verified red before this change (`git stash`), NOT in
scope:** `gate_button_templates.js` and `gate_filter_landing_pages.js` both die
on `jmvReviews is not defined`; `gate_saved_bundles.js` fails 2 assertions on
the `saved_bundles` insert. Do not widen this commit to chase them.

---

## Stripe return_url is always the canonical host — a LATENT bug, not the "Unassigned" cause
**Date:** 2026-11-30

> ### ⚠️ CORRECTION, same day, after checking Stripe's API logs
>
> **The entry below overstates its case and the title has been amended.** The
> change is right; the diagnosis attached to it is wrong.
>
> The $86.90 order (Checkout Session created 2026-11-11 12:48:29 EST,
> `amount_total` 8690) carried
> `return_url = https://www.bathroomvanitiesoutlet.com/checkout/return?…` —
> **with** the www. So did the 2026-11-26 session. The apex path was never
> taken.
>
> It could not have been. The canonical-host 301 (`server.js:610`) sits near
> the top of the middleware stack, above the route mounts at line 1008, so an
> apex request is redirected *before* `checkoutController` reads the Host
> header. `returnOrigin()`'s apex branch was unreachable for any normal
> browser request. That ordering was visible in a file I had already read and
> quoted, and I missed it.
>
> A second proposed cause — that the round trip to Stripe starts a new GA4
> session — is also wrong in the ordinary case. `stripeService.js:18` records
> the deliberate choice of `ui_mode: 'elements'`: the embedded Payment
> Element on BVO's own page, chosen over a bare PaymentIntent so Stripe owns
> `automatic_tax`. The buyer never leaves the site for a plain card. It stays
> possible for the redirect-based methods (3DS, Klarna, Affirm, Cash App,
> Amazon Pay, Link) but explains nothing on its own.
>
> **Keep the change.** An allowlist that permits building a return URL on a
> host the site 301s is a real latent bug, and dropping `req.protocol` and
> the Host header from the payment path is genuine hardening. **The
> "Unassigned" revenue attribution remains undiagnosed** — see
> `docs/briefs/BVO_ANALYTICS_OPPORTUNITIES.md` item 5, now corrected.
**Changed:** `src/controllers/checkoutController.js` (`returnOrigin`),
`gates/gate_account_paths.js` (slice anchor)
**New:** `gates/gate_checkout_return_origin.js`, `mutate_return_origin.sh`

- **Symptom**, GA4 28 days to 2026-11-28: the only key event and the entire
  **$86.90** of revenue sat under channel **Unassigned**, while Organic
  Search showed 305 engaged sessions at 67.54% engagement and **$0**.
- **Cause, traced in code.** `returnOrigin()` echoed back whichever Host the
  request carried, and `ALLOWED_RETURN_HOSTS` contains the apex as well as
  www. A buyer who arrived on the apex got
  `return_url = https://bathroomvanitiesoutlet.com/checkout/return?…`;
  Stripe sent them there; `server.js:610` 301'd apex → www; they landed on
  the canonical host with `document.referrer` set to **our own apex** — a
  self-referral, which starts a new GA4 session. The purchase event is
  queued at `/checkout/return` and flushed on the page *after* that
  redirect, so every sale was credited to a session GA4 cannot classify.
- **Why the old code was right once.** It derived the origin from the
  request because the site was on the Hostinger temp domain and a
  SITE_URL-built return URL went nowhere — that cost a real payment on
  2026-09-25. Hostinger did a domain CHANGE on 2026-09-30; the temp host no
  longer resolves and BVO is on its final URL. The condition is gone and the
  workaround became the bug.
- **The fix: normalise, don't prune.** `returnOrigin()` now always returns
  `siteUrl.base()` — the same source `server.js:592` builds `CANONICAL_HOST`
  from, so the URL handed to Stripe **cannot** be the one the canonical
  redirect would 301. The allowlist stays, with both hosts, in a reduced
  role: it no longer builds the URL (so the open-redirect concern it guarded
  cannot arise at all) and only decides whether an unrecognised Host is
  worth a log line. `req.protocol` is no longer read either.
- **Why not just drop the apex from the allowlist.** `gate_account_paths.js`
  asserts *"apex host is allowed as a Stripe return origin"* and
  `gate_cutover_config.js:90` exempts bare hostnames from its literal-URL
  rule **because** the allowlist has to name them. Pruning turns the first
  red and invalidates the second's reasoning — and would log a false
  "unrecognised Host" on every legitimate apex visit, burying a real forged
  Host among them.
- **I broke a gate and it caught me.** Adding `ALLOWED_RETURN_HOSTS` to the
  new comment moved the first occurrence of that name into prose, and
  `gate_account_paths.js` sliced on `indexOf('ALLOWED_RETURN_HOSTS')` — so
  it stopped reaching the Set literal and went red on correct code. Both
  gates now anchor on the **declaration**, and throw if it moves.
- 13 gate assertions, 6 mutations, all caught. The gate **runs**
  `returnOrigin()` against six Host headers rather than reading it — a regex
  would have passed on the old code, which built a perfectly-formed URL on
  the wrong host. One assertion moves `SITE_URL` and checks the origin
  follows, because a hardcoded canonical host would otherwise pass by
  coincidence.
- ⚠️ **Not yet confirmed against the one real order.** The mechanism is
  proven in code; whether *that* sale took the apex path is answerable from
  the `return_url` on its Stripe session. Worth one look.
- 📌 **Pre-existing and NOT fixed here:** `gate_cutover_config.js` is red on
  `tradeController.js`, `cartRecovery.js`, `stockNotify.js` and
  `unsubscribeToken.js`, all of which hardcode the host literal. Red before
  this change, separate scope.

## Meta pixel delivered nothing for a month — CSP frame-src + form-action
**Date:** 2026-11-29
**Changed:** `src/server.js` (CSP_DIRECTIVES frameSrc + formAction, CSP_META_EXTRA),
`gates/gate_analytics_tags.js` (section 5)
**New:** `mutate_meta_pixel_csp.sh`

- **Found while verifying the text-us button live**, not by looking for it.
  Every page's console carried, repeatedly:

      Framing 'https://www.facebook.com/' violates frame-src
      Sending form data to 'https://www.facebook.com/tr/' violates form-action 'self'

- **The pixel was fine; its transport was blocked.** Measured on a live
  product page: `fbevents.js` 2.9.441 loaded, `fbq.loaded` true, the queue
  flushed to zero, pixel 1499344253267498 registered — and **zero requests to
  www.facebook.com** in resource timing, with
  `fbq.getState().pixels[0].configLoaded` still `false`. fbevents posts its
  events as a **form into a hidden iframe** on www.facebook.com. Both halves
  were blocked, so events were generated and dropped.
- **Why 2cba19b missed it.** Its CSP comment reasoned about two transports —
  fetch/sendBeacon (connect-src, which it added) and the noscript `<img>`
  (img-src `'https:'`, already open). Both would have worked. It never
  mentioned the third, which is the one fbevents chose.
- **`form-action` was never written in this codebase.** helmet@7 runs
  `useDefaults: true` and supplies `form-action 'self'` itself, so you could
  read the whole of `CSP_DIRECTIVES` and never see the directive doing the
  blocking. It is declared explicitly now, so it is visible.
- **It is the response header, not the meta tag.** The meta policy sits
  behind a rollout switch that is off for visitors; the header is not. This
  affected everyone.
- **The precedence trap, now gated.** `buildCspMeta()` does
  `Object.assign({}, CSP_DIRECTIVES, CSP_META_EXTRA)`, so `formAction` had to
  **move** out of `CSP_META_EXTRA` rather than be edited in both — a copy
  there wins and would re-narrow the meta policy to `'self'` while the header
  stayed correct.
- **Security note, stated rather than glossed:** allowing www.facebook.com in
  `form-action` is a real loosening — that directive is an exfiltration
  control. Accepted because an attacker who can inject a form has already
  won, and the alternative is a pixel that reports nothing. **If the
  Conversions API ever replaces the browser pixel, delete both entries.**
- 7 new gate assertions, 6 mutations, all caught. The gate now **evaluates**
  both policy objects and builds the merged one, because the precedence bug
  is a property of `Object.assign` that no regex over either object can see.
- ⏳ **Not yet confirmed in Events Manager.** The evidence is browser-side.
  Check event volume since 30 Oct for the before/after.

## "Text us" — floating button, desktop QR panel, /text-us page
**Date:** 2026-11-29
**New:** `public/js/text-us.js`, `public/images/bvo_qr.svg`,
`src/controllers/textUsController.js`, `views/pages/text-us.ejs`,
`gates/gate_text_us.js`, `mutate_text_us.sh`
**Changed:** `src/routes/index.js` (GET /text-us), `views/layouts/main.ejs` (script tag)
**Spec:** `BVO_TEXT_US_WRITEUP.md` in the project root. GVS already runs this;
BVP is to follow.

- Texts go to the BVO Grasshopper line **(877) 777-1948** and land in the
  shared team inbox. Each pre-filled message carries a ref tag — **BVO-M**
  phone tap, **BVO-QR** scanned QR, **BVO-P** plain visit to the page — and
  that tag, read in Grasshopper, is the only measurement of *real* texts.
  The GA4 / Meta events (`rfl_text_tap`, `rfl_text_panel_open`,
  `rfl_text_copy`, `rfl_text_qr_scan`, `rfl_text_start`) count attempts.
  **Staff must leave the "(ref: …)" in the thread.**
- **Two things in the write-up were wrong for this codebase and were changed:**
  1. It says an external script needs only `script-src 'self'`. It does not —
     `CSP_DIRECTIVES` carries `'strict-dynamic'`, which in a CSP3 browser
     voids every host source and `'unsafe-inline'` in that directive. A
     nonce-less tag would have been blocked **on the live site only**, with
     the button simply never appearing. The tag carries `cspNonce`.
  2. Its `bottom:16px` collides with `#scrollTopBtn`, which site-bundle.css
     fixes at right/bottom 16px below 640px and 24px above. The button sits
     at `bottom:80px` instead of moving to the left edge. Tidio is not
     configured (`TIDIO_PUBLIC_KEY` unset), so nothing else is in that corner —
     checked on the live homepage, not assumed.
- The QR was **decoded, not trusted**: 279 SVG rects rasterised to a 37×37
  module grid and read with OpenCV → `https://www.bathroomvanitiesoutlet.com/text-us?src=qr`.
  It matches the route and the canonical host, so no regeneration was needed.
  `gate_text_us.js` pins the file's sha256 to that decode, so a swapped QR
  fails until somebody decodes the new one.
- `/text-us` is noindex, self-canonical at the bare path, and absent from
  sitemap.xml (a hardcoded route never enters the generator). The template's
  `sms:` href is an untagged no-JS fallback; the script replaces it.
- 29 gate assertions, 17 mutations, all caught. The gate **executes**
  text-us.js in a stub DOM and compares the hrefs it really builds against
  the three tags, rather than grepping for them.

> **⚠️ This file had a one-month hole.** It stopped at 2026-08-10 while roughly
> seventy tasks shipped — the whole order-management and fulfilment stack, the
> JMV reporting dashboard, the WWEX integration, the brand/model rework, the
> search rewrite and the policy pages. None of it was written down. On
> 2026-09-08 that gap caused a live mistake: `email_templates` was assumed not
> to exist because nothing in the repo mentioned it, and a migration was
> written to create a table that already held 9 live templates.
>
> The entries below close that hole. Where a dedicated brief already exists,
> the entry points at it rather than duplicating it.
>
> **Companion reference:** `BVO_AUDIT_BRIEF.md` → *LIVE DATABASE INVENTORY* —
> all 41 live tables, and which 16 of them have no migration file.

---

## Meta pixel, Your Privacy Choices, Privacy Policy ad-sharing disclosure
**Date:** 2026-10-30
**New:** `src/services/adPrivacy.js`, `src/controllers/privacyChoicesController.js`,
`views/pages/privacy-choices.ejs`, `database/migrations/029_privacy_policy_ad_sharing.sql`
**Changed:** `src/server.js` (locals, CSP connect-src, routes), `views/layouts/main.ejs`,
`src/services/gaEvents.js`, `views/partials/footer.ejs`, `gates/gate_analytics_tags.js`
(section 5), `docs/reference/PRE_LAUNCH_CHECKLIST.md`

- **BVO's own Meta pixel** (1499344253267498, Smash Inventory Solutions) on every
  public page, env-guarded on `META_PIXEL_ID` like GA4 and Clarity.
- **Standard events** ViewContent / AddToCart / InitiateCheckout / Purchase are
  emitted from the existing GA4 server-side queue (`gaEvents.flush`), from the
  same payload GA4 gets. Purchase value is the amount charged; Purchase carries
  `eventID = purchase-<order number>` so a future Conversions API send dedupes.
- **Opt-out, owner's "middle path":** no cookie banner; footer link
  "Your Privacy Choices" → `/privacy-choices` (httpOnly cookie `bvo_ad_optout`,
  1 year); Global Privacy Control (`Sec-GPC: 1`) honored per request. An
  opted-out visitor never receives the snippet — decided at render time.
  Correct only while HTML stays `Cache-Control: no-store`.
- **CSP:** connect-src + `www.facebook.com`, `connect.facebook.net`. No
  script-src change (`'strict-dynamic'`).
- **Privacy Policy:** 029 discloses Meta sharing and the opt-out, and fixes two
  pre-existing inaccuracies (Authorize.Net → Stripe; no cookie banner exists).
  Targeted REPLACE()s, not an overwrite; verification SELECT must show all 1s.
- **Backups:** `*.bak-metapixel-202610301720` beside each changed file.
- **Pre-existing reds, not caused by this change** (red at `be48863` too):
  gate_cart_pricing, gate_customer_outreach, gate_cutover_config,
  gate_deals_banners, gate_saved_bundles, gate_tiers_and_trade.

---

## Deals page, bundle save, consent unblock, audit actor, shipping claim
**Date:** 2026-10-24
**Commits:** `2f1d9dd`, `9ec6a209`, `566cc4c`, `08d0227`, `cc30a56`, `682a6fa`,
`d05cfe1`, `46ce854` (+ doc commits `37b711c`, `1855d6e`, `5cf7347`)
**New:** `src/services/pendingBundle.js`, `src/services/consentUnblock.js`,
`src/config/saleRule.js`, `gates/gate_admin_actor.js`,
`gates/gate_card_stock.js`, `gates/gate_sale_order.js`,
`gates/gate_pending_bundle.js`, `gates/gate_consent_unblock.js`,
`gates/gate_sale_sitemap.js`, `gates/audit_admin_layout.js`, their five
mutation harnesses, `docs/QA_SITE_CHECKLIST.md`,
`migrations/shipping_claim_371_2026-10-24.sql`

### What was wrong, and why each was invisible

- **Every card on /collections/sale read "QTY: 0"** while the same SKUs read
  3–6 elsewhere. `qty_on_hand` lives in `inventory`, not `products`; the sale
  query never joined it, and `collection.ejs` does
  `parseInt(product.qty_on_hand || 0)` — so **undefined became a confident
  zero** and the page told shoppers every discounted product was out of stock.
  Every other listing goes through `Product.js`, which has joined inventory all
  along; this branch hand-writes its own SQL. Found from an owner screenshot.
  Two more latent copies fixed in `Product.js` (`findRelated`, `findFeatured` —
  the latter has no callers).

- **`req.session.adminUser` was READ in 17 places and WRITTEN in none.** Every
  audit row — status changes, captures, cancels, deletes, vendor POs, shipment
  events, trade approvals, outreach — recorded the literal string `'admin'`.
  Hidden by `req.session?.adminUser || 'admin'` failing open to a
  plausible-looking value, and by there being exactly one admin account, which
  made `'admin'` accidentally correct. Latent until multi-admin ships.
  ⚠️ It is a STRING: 15 of the reads interpolate it straight into a DB column.

- **Three admin pages rendered inside the STOREFRONT layout** —
  `/admin/diagnostics/email`, `/admin/shipping/pickup-addresses`,
  `/admin/marketing/site`. `server.js` sets `layouts/main` as the global
  default, so omitting `layout: 'layouts/admin'` does not error; it serves a
  healthy 200 with no sidebar and the cart drawer in the markup. Task #205 was
  the same defect, fixed as an instance. `audit_admin_layout.js` now checks all
  53 admin renders. Email Health also had **no sidebar link at all**, while
  `CODE_ERRORS.blocked` tells customers "call us and we will restore it".

- **A bundle built signed-out was destroyed by sign-in.** Two faults: the
  selection was never stored (a bare 401, and the builder's in-page state died
  with the redirect), and `?next=` was ignored because the login page reads
  `req.session.returnTo`, which only `requireAuth` writes — so everyone landed
  on the dashboard. Now stashed in the session, carried through
  `regenerate()`, redeemed on BOTH sign-in paths (code and recognised device).

- **Cart images blank for items added from a saved bundle.** `image` came from
  the request body, so every caller had to remember it: the builder sends
  `item.primary_image`, the saved-bundles page sent `it.image` — a field that
  does not exist on that object. Now read from the product row like the price.

- **Deals page ordered by `created_at`**, so 18 faucets sat above every vanity
  and the largest discount on the site was below the fold. Now **best absolute
  dollar saving first**, which puts vanities on top without hardcoding a
  category. (A category rank would have needed the vanity slug list inline —
  and `bathroom-vanity-tops` is NOT a vanity, so the obvious prefix match would
  have promoted countertops.)

- **/collections/sale was absent from the sitemap** — it is a virtual
  collection and `sitemapController` loops over `categories`. 6,240 URLs and
  the one page built to convert bargain hunters was not among them. Now 6,241,
  confirmed in Search Console. The on-sale predicate moved to
  `src/config/saleRule.js` so the page and the sitemap cannot drift.

- **#376 CLOSED as accepted risk + a targeted fix.** Brevo's Unsubscribe button
  appears on transactional mail. The owner's judgement — that nobody
  unsubscribes from a sign-in code they just requested — was right. The real
  path is a NEWSLETTER unsubscribe months later, and that is now self-healing:
  `consentUnblock.restoreOnConsent()` runs when consent is given again. The
  owner's insight produced it: the checkout box writes OUR `accepts_marketing`
  flag while the block lives on BREVO'S side, and ours never overrides theirs.
  ⚠️ Lifts UNSUBSCRIBE blocks only — never hardBounce (dead mailbox; re-sending
  wrecks sender reputation for everyone) and never a spam complaint.

- **#371 "free shipping on EVERY order"** — a promise the shipping policy
  itself contradicts. Six DB strings (shipping-policy meta + body, about-us,
  and three inspiration guides) fixed by SQL; the `header.ejs` promo-strip
  FALLBACK fixed in code. That fallback never rendered, because the saved
  message says "Most Orders" — clearing the Theme Editor box would have
  silently restored it site-wide.

### ⚠️ A gate was destroyed and restored in the same session

`gates/gate_shipping_claim.js` already existed with 85 checks and was
**overwritten with a weaker 4-check version** (`d05cfe1`), then restored from
`HEAD~1` (`46ce854`, now 93 checks). The tell was ignored twice: `git status`
showed ` M` not `??`, and `git commit` printed `rewrite … (98%)`. Full account
and the rule in `SESSION_HANDOFF.md` §6.

---

## Phase 2 — Platinum Member, Platinum Trade, Elite Trade
**Date:** 2026-10-21
**Scope:** SCOPE_45 item 40, Phase 2. `TRADE_PROGRAM_SPEC.md` is the artifact of record.
**New:** `src/utils/tiers.js`, `src/services/tierService.js`, `src/services/offerClaim.js`,
`src/controllers/tradeController.js`, `src/routes/trade.js`,
`views/pages/trade-apply.ejs`, `views/pages/admin/trade-applications.ejs`,
`gates/gate_tiers_and_trade.js` (70 checks), `mutate_tiers_gate.sh` (31 mutations),
`migrations/2026-10-21_tiers_and_trade_RUNME.sql`, `storage/.gitignore`
**Changed:** `cartPricing.js`, `cartController.js`, `checkoutController.js`,
`accountController.js`, `collectionsController.js`, `themeSettings.js`,
`views/pages/cart.ejs`, `routes/admin.js`, `server.js`, `gate_deals_banners.js`
**Status at time of writing:** ⚠️ **NOT PUSHED. The migration has not run.**

The ladder: **Platinum Member** 10% first order · **Platinum Trade** 15% ·
**Elite Trade** 20% at $20,000 rolling 12-month captured spend.

### Four invariants, and why each is structural rather than a guard

**1. MAP — trade pricing never renders logged out.** `resolveTier`'s FIRST
test is `if (!facts.isLoggedIn) return RESOLVED.NONE`, before the stored
tier is even read. A 15% discount on a public page is advertising below
James Martin's MAP; behind a login it is not advertised at all. The login
gate is the compliance mechanism, not a perk. Enforcement is a written
warning, 24 hours, and JM may withhold shipment of new orders.

**2. Elite Trade is computed, never stored.** `STORED` has three states and
`elite_trade` is not one of them — it exists only in `RESOLVED`. Writing it
would freeze a customer at 20% after their spend aged out, and the rolling
window exists precisely so it can. A customer **can** fall back to 15%; the
trade terms say so in clause 3, because the first person who drops a tier
without warning will reasonably feel cheated.

**3. The 10% is an explicit grant.** Checkout requires an account (item 22,
"NO GUEST"), so every first-time buyer creates one. A rule of "has an
account and has not ordered" would have discounted **100% of new
customers, silently** — on JM products already at MAP, straight off the
bone. Eligibility needs `offer_enrolled_at` (set only by the deals-page
claim), marketing consent, and no prior captured order. Not
`signup_source`: that is attribution metadata, and a money grant inferred
from a descriptive label changes the day someone re-labels a path.

**4. Documents never reach `public/`.** Business licences carry personal
data and sole proprietors use an SSN as the tax ID. Uploads go to
`storage/trade-docs`, outside any `express.static` mount, readable only by
streaming through an admin route behind `requireAdmin`. The **fallback**
path is private too — one missing env var must not publish them.

### Three defects caught before they shipped

**A string could have become a discount.** `tierPct` requires
`typeof === 'number'`. Coercion would accept `'20'` — and strings are what
arrive from `req.query`. The day anyone wires this to a request carelessly,
`?tierPct=20` would be a discount anybody could type.

**Re-resolving the tier at payment refuses legitimate charges.** The
payment handler re-prices and compares to `orders.subtotal`. The tier is a
live calculation: a second order capturing, or a trade account crossing
$20,000 mid-session, changes it between placing and paying — `expected !==
subtotal`, charge refused. The rate is now frozen in `orders.tier_pct` and
the re-check reads it.

**And `tier_pct` was missing from the payment `SELECT`.** An unselected
column is `undefined`, not null, so `Number(undefined) || 0` would have
priced at full rate and refused **every** discounted order. The comment
above that query documents the identical failure costing orders 14-17.
MariaDB also returns `DECIMAL` as a string, which the pure module refuses
by design — hence `Number(order.tier_pct)`.

### The session-regenerate trap

`establishSession` regenerates the session on sign-in to prevent fixation,
and that runs *between* the visitor ticking the consent box and the code
sign-in that would grant the tier. Anything not named in its carry list is
wiped. Without `[offerClaim.PENDING_KEY]` on that list every claim is lost
at the moment of grant — account created, no discount, nothing logged.
`gate_tiers_and_trade` asserts that line exists; `mutate_tiers_gate` M9
deletes it and the gate goes red.

### Applying is not approval

Submitting writes `trade_applied_at` only. Approval is manual and is the
sole path that sets `platinum_trade`. The admin **cannot** grant Elite —
there is no code path, and M28 proves it. The terms acknowledgement is
scroll-gated in the browser and re-checked server-side, because devtools
defeats the client gate in seconds. Marketing consent on the trade path is
optional and approval never depends on it: for Platinum Member the tick IS
the claim, for trade the consideration is a legitimate business.

### Verification

70 gate checks, 31 mutations with 0 missed, 76 non-live gates green, every
template compiling. `gate_deals_banners` went red when `/trade/apply`
became real — it asserted no `/trade/*` URL could survive, which Phase 2
reversed. Updated rather than suppressed, per **Rule 19**: a gate encoding
a reversed decision is not stale, it is wrong.

### Not in this change

Projects, the quote builder, reorder/saved specs and multi-user accounts
(spec dashboard items 2-6). Brevo segmentation on tier. Retention policy
for uploaded documents, which the spec calls for and nothing yet enforces.

---

## Deals page — the two offer banners, a discount threshold, and `is_deal`
**Date:** 2026-10-21
**Scope:** SCOPE_45 item 40 (Rewards / trade programme), Phase 1.
**Changed:** `src/controllers/collectionsController.js`, `src/services/themeSettings.js`,
`views/pages/collection.ejs`, `views/pages/admin/theme.ejs`,
`views/pages/admin/product-edit.ejs`, `src/controllers/adminController.js`,
`tests/fixtures/collectionLocals.js`
**New:** `gates/gate_deals_banners.js` (77 checks), `mutate_deals_gate.sh` (26 mutations),
`migrations/2026-10-21_products_is_deal_RUNME.sql`,
`migrations/2026-10-21_deals_threshold_READONLY.sql`
**Status at time of writing:** ⚠️ **NOT PUSHED. NOT LIVE.** The `ALTER` has not been run.

Two banners on `/collections/sale` — a 10%-off-first-order offer carrying the
marketing-consent checkbox, and a trade-account offer leading on free freight —
plus the mechanism that decides which products appear below them.

### The threshold, and why it admits nothing by default

The page used to admit the entire catalogue. Its WHERE clause was
`p.compare_price > p.price` — any discount at all — which measured live on
2026-10-21 is **5,222 of 5,297** active products.

The reason is that the discount is not BVO's. `importJamesMartinFeed.js:1063`
sets `price` to James Martin's MAP and `compare_price` to their MSRP, with
MAP = MSRP × 0.66, so **every JM product is 34% off by construction.** The
measured ceiling across the whole catalogue is 34.6%; nothing reaches 35%.

So the threshold is set deliberately **above** ordinary pricing — default
37.5%, editable in the Theme Editor. Nothing qualifies automatically. **An
empty Deals section is the correct resting state, not a fault.**

The owner's operating model, recorded so this is not mistaken for a bug later:
ER Vanities and Huntington Brass are not on a nightly feed, so their markdowns
persist and form the backbone of the section. James Martin markdowns are
deliberately temporary — `jmsync.sh` runs 04:30 and 16:30, so a hand-set JM
price reverts within ~12 hours, and the owner uses that as the expiry
mechanism.

### `products.is_deal` — the hand-pick

With the threshold above the catalogue ceiling, the flag is **the only way to
seed the section at all**; it is not a convenience. Ticked on the product edit
page, it admits a product at any discount, including none. No importer,
`REPLACE INTO` or `ON DUPLICATE` writes the column, so a hand-pick survives
both nightly syncs — verified by grep across `src/`.

This also satisfies a precondition recorded in `views/partials/footer.ejs:166`.
The footer's Sale link was removed and `/collections/sale` deliberately
orphaned, because *"the page is a rule, not a curated list … It needs
admin-controlled sale flags before it is worth linking."* That is now true.
**Whether to re-link it, and where the header's "Sale" should point, is still
the owner's call** — the header reportedly goes to `?on_sale=1` (24 products,
vanities only), a different list, and live nav items live in the DB where the
repo cannot see them.

### Four defects found while building this, three of them live-breaking

1. **`Number('')` is `0`.** The threshold guard read `Number(raw)` and a
   comment claimed a cleared Theme Editor box arrives as `NaN`. It does not —
   `Number('')` is `0`, which is finite, in range, and therefore **accepted as
   a threshold of zero**, dumping all 5,222 discounted products onto the page.
   The exact failure the threshold exists to prevent, triggered by the most
   ordinary admin action there is. Emptiness is now tested *before* `Number()`.
   A deliberate, typed `0` is still honoured. Same family as the
   `Number(null) === 0` defect in `src/config/inventoryRisk.js`.

2. **The INSERT was one `?` short.** Adding `is_deal` to `productCreate`'s
   column list without a matching placeholder shifts **every** bind by one,
   writing values into the wrong columns on every manually created product.
   Found by counting columns against placeholders programmatically; it is not
   visible to the eye in a 60-column statement. `gate_deals_banners` now
   counts both and asserts they agree.

3. **`category && category.slug` throws in EJS.** A bare undefined local throws
   on *evaluation* — `&&` never gets to short-circuit — so this would have
   500'd any render path that does not pass `category`. Now
   `typeof category !== 'undefined'`.

4. **`loading="lazy"` on the likely LCP element.** The banner sits directly
   under the H1, inside the initial viewport on most desktop widths, and is the
   largest thing on screen. Written lazy on the assumption it sits below the
   fold — true of a banner on a long grid, false here where the banner *is* the
   top of the page. Now `eager` + `fetchpriority="high"`, with `width`/`height`
   retained to stop the grid below shifting.

### The CSS is inline, and that is a deviation from Rule 6

Rule 6 says new public CSS goes in `site2.css` and the bundle is rebuilt with
`cat brand.css site.css site2.css`. **That rebuild no longer reproduces the
live file.** Measured 2026-10-21: the `cat` produces 133,420 bytes, live
`site-bundle.css` is 139,694, and they differ *inside*, not merely at the end.
The surplus is `.hero--split` rules with `!important` — and it is also not "the
first 8,039 bytes of `site4.css`" that `main.ejs` claims. Running either
documented rebuild would silently delete live hero CSS.

This is the contradiction `CLAUDE.md:79-83` already names as unresolved and
explicitly the owner's to settle. So the ~2KB of banner CSS is injected as an
inline `<style nonce>` on the one page that needs it — precedent
`main.ejs:297` — and the bundle is left untouched. `site3.css` was the other
candidate and is worse: `main.ejs:299-301` keeps it off collections on purpose
to save 37KB of blocking CSS. **Logged as its own item; not fixed here.**

### Testing

`gate_deals_banners.js` renders the page rather than reading the source, per
`VANITY_SIDEBAR_FILTERS.md` §6. A SALE fixture was added to the shared
`collectionLocals.js` — it was the fourth render path and no gate covered it,
the same hole that once let Brand vanish from the live vanity grid with every
gate green. Per **Rule 18** the fixture carries only what the controller
actually passes, and deliberately omits `displayMode` and `tradeMeter`.

Two of the gate's first assertions were wrong and the harness found both: one
tested the whole page against an absent `category`, which failed on
pre-existing code at line 43 that every real request satisfies; the other
tested the banner image on a fixture that supplied no image, so it passed
vacuously. **And two harness anchors matched inside comments** — the block
documents its own past bugs by name, so `category.slug === 'sale'` appears
three times, twice in prose. Rule 18's corollary, encountered live.

### The Sale sidebar — Brand, Type, Size, Price

Added on the owner's instruction the same day. The page had carried **Price
Range alone** since the project began: `HEAD` passed `availableBrands: []`,
`availableProductTypes: []`, `attributeDefs: []` and `colorFamiliesConfig: []`
on this branch, with a comment reading *"sale page has no Type facet"*. The
owner's correction is recorded verbatim because it changes how that state
should be read: *"That is because it was just a placeholder that we have not
touched since the beginning of the project. Not that that is how I want it."*

Defensible while the page was a rule returning 48 near-identical James Martin
vanities. Not defensible once it is a curated mix of ER Vanities, Huntington
Brass and occasional JM, where a shopper has no way to narrow by brand.

**The logic is in `src/utils/saleFacets.js`, not inline.** Same extraction
pattern as `cartPricing.js`, `inventory.js` and `orderEmails.js`, and for the
reason Rule 18 gives: gates here execute pure functions, so logic inside a
controller that opens a DB connection can only be tested by re-implementing
it inside the gate — and a test that re-implements its subject agrees with the
bug. `gate_deals_banners.js` runs the real `buildSaleView`.

`Product.findByCategory` and `getAvailableWidths` could not be reused: both
are keyed on `category.id`, and this collection is virtual with `id: null`.
Passing null would have matched nothing, silently.

**Rule 10 — each facet is computed without its own filter.** Brand options
come from the pool filtered by Type+Size+Price but *not* Brand. A facet built
from the already-filtered rows collapses to the single value just picked, so
the shopper cannot widen or change their mind without hitting Clear all. This
is what `getAvailableWidths` already does on the grid path.

**`Number(null)` is `0` — fourth sighting of this family, and this one was
live in my own new code.** The `20-` size bucket is `{min:0,max:22}`, and
`Number(null)` is 0, which is finite and inside that band. So every row with
no `width_in` — every faucet, every accessory, the whole non-vanity half of
the page — matched a 20-inch size filter and appeared in that bucket's facet
list. Caught by the executed test, not by reading the code. Guarded now, and
`mutate_deals_gate.sh` M25 re-breaks it.

**Canonical and `noindex` were added WITH the facets, and had to be.** This
branch previously passed neither, which was survivable with one URL and
nothing to duplicate. Every filter combination is now a distinct crawlable
URL, so without a canonical they would each be independently indexable thin
pages — the duplication §11 and task #304 exist to prevent, on a domain
ranking top-5. Both rules are copied from the grid path: canonical is the
clean `/collections/sale`, and `noindex` trips at two or more active filter
groups.

**The pool cap moved 48 → 300.** `footer.ejs` already recorded the 48-row cap
as a defect — *"the 49th discounted product is unreachable"* — and a filter
over a truncated set turns a missing product into a wrong answer: the Brand
list would omit brands that genuinely qualify. The pool is faceted and
filtered, then paged at 48. 300 is a ceiling so one runaway markdown cannot
pull the catalogue into memory.

Verified: 108 gate checks green, 39 mutations with 0 missed, all four render
paths rendering, and the vanity filter order byte-identical on both paths.

### 🔴 FOLLOW-UP, SAME DAY — four defects shipped in `4984ce4`

Reported from the live page within minutes of deploy: *"This layout is so
off. Also, the click mark is not working and the button takes you to a 404
screen."*

1. **Three dead CTA links.** `/account/join`, `/trade/apply` and
   `/account/signin` have no routes. The real pages are `/account/login` and
   `/account/register` — `src/routes/account.js`, mounted at `/account` by
   `server.js:867`. Both the `themeSettings` defaults **and** the template
   fallbacks carried dead URLs, and the fallback is what renders on a fresh
   install, so fixing only the defaults would have left it broken.
2. **The consent checkbox was a `<span>`.** `class="deals-consent-box"
   aria-hidden="true"` — a bordered 15px square that looked exactly like a
   checkbox and could not be ticked.
3. **The block was full-bleed.** `.deals-offers` sits between `.breadcrumb`
   and `.listing-layout` as a bare top-level div; this template has no
   container. Both neighbours carry `64px` horizontal padding, the block
   carried none.
4. **The image set the banner height.** The master is 3500×3500 and the
   media column had no cap.

**Why 108 green checks did not notice — this is the part worth keeping.**
Every assertion tested what the markup *says*. Not one followed a link to
see whether it resolved, ticked a control to see whether it was a control,
or measured a width. The gate verified the `href` attribute was present and
non-empty; it never asked whether the URL existed. CLAUDE.md already says
it: *"render the page and LOOK at it, the way Sam would… a bare 'verified'
that means 'I believe it works' is worth less than nothing, because it
stops him looking."*

**The standing fix** is gate sections 13–15. Section 13 parses
`src/routes/account.js` for the real route table and resolves every URL the
banners can emit — defaults and rendered output — against it. Section 14
requires the consent control to be a real named `input` inside a `label`,
and the CTA to submit that form rather than bypass it. Section 15 asserts
the block's padding matches `.listing-layout` at both breakpoints.
`mutate_deals_gate.sh` M37–M44 re-break each defect; all eight caught.

**Two assertion bugs of my own, found on the first run of the new sections,
both the same shape:** one scanned `themeSettings` source for the dead URLs
and found them *in the comments explaining their removal*; the other sliced
the rendered page on the bare class name `deals-offer--member`, which
matches inside the inline `<style>` block before the markup, so it was
asserting over a few lines of CSS. Comments stripped, slices anchored on
`<section` tags.

**One design change worth noting.** The CTA is now a GET form rather than a
link, so the opt-in tick actually travels with the click as `?optin=1`. The
configured `cta_url` is split into the form action plus hidden inputs,
because a GET form **discards the query string in its action** — leaving
`?offer=platinum` on the action would have dropped it silently on submit.

### Not in this change

The trade spend meter renders only when a controller supplies `tradeMeter`,
which nothing does yet — it is guarded with `typeof` and dormant by design.
The discount engine in `cartPricing.js`, the trade application form, document
upload to a non-public path and the admin review queue are all Phase 2.

---

## 🔴 The free-sample checkout was unfinishable — Place Order did nothing
**Date:** 2026-10-20
**Changed:** `views/pages/checkout-payment.ejs`, `views/pages/checkout-success.ejs`, `src/controllers/checkoutController.js`
**New:** `gates/gate_free_order_checkout.js` (31 checks)
**Severity:** total blocker on the free-sample funnel, live since the offer shipped.

Found by the owner trying to order two samples. **Two separate defects on one
page**, and the second hid the first.

### 1. The button was disabled forever

The markup ships it dead on purpose:

```ejs
<button type="button" id="payBtn" ... disabled>
```

because on the **Stripe** path it must stay dead until the card and billing
details are complete — cleared by `payBtn.disabled = !session.canConfirm;`
inside the Stripe change handler.

The free branch loads **no Stripe at all** (deliberately — a $0.00 total
cannot create a Stripe session), so that line never ran and nothing else
cleared the attribute. A disabled button emits no click events, so the
handler never fired. The branch's own `fail()` helper does contain
`payBtn.disabled = false`, but it cannot run until a click that could never
happen.

**Nobody has ever been able to complete a $0.00 order.**

### 2. The summary showed the pre-freebie total

`paymentPage` passes two different numbers and the template used the wrong
one for both rows:

| variable | what it is |
|---|---|
| `cart.subtotal` | the raw session cart (`getCart`, line 96) — knows nothing about sample eligibility |
| `subtotal` | `buyerTotal()` — prices the free samples |

So the page read **"Total $19.98"** directly beneath a panel reading *"Your
order comes to $0.00, so there is nothing to pay and no card required"* — the
two halves of the page contradicting each other at the exact moment the buyer
decides whether to commit. Fixed scoped to the free case only: the Stripe path
rewrites both figures from Stripe's own session totals, and whether **those**
are already net of a freebie is a separate open question (see below).

### ⚠️ The gate's first version certified the bug

`gate_free_order_checkout` originally asserted
`/payBtn\.disabled = false;/.test(html)` — which **passes on the broken code**,
because `fail()` contains that exact string. The mutation harness removed the
real fix and the gate stayed green. Rewritten as a *positional* assertion: the
enable must appear before `function fail(` is even defined. All four mutations
are now caught. Rules 17 and 17a.

### Round 2 — the confirmation page, found on the first free order that completed

With the button fixed the order went through, and the success page then showed
the same class of fault:

> **Your card is authorised, not yet charged.** We place a hold while we confirm
> availability, and only take payment once **your vanity** is confirmed and ready
> to ship... we'll call to arrange your **curbside delivery appointment**.

Three promises, none of which apply to two wood swatches: no card was collected
(this branch never touches Stripe), they did not order a vanity, and samples go
by post. Now conditional.

**And a second, quieter bug underneath it.** `completeFreeOrder` **never set
`req.session.lastOrder`** — the paid path writes it from the Stripe session,
this one only redirected. So `success()` read `{}` and rendered with no order
number and total 0 — or, worse, inherited the **stale values of a previous paid
order**, which is how a sample order could have shown someone else's figures
back to them. Now populated, carrying `free: true` **explicitly** rather than
inferring from `total === 0`, because an empty `lastOrder` also yields 0 and the
two mean completely different things ("nothing to pay" vs "we lost the order
details").

### Still open, deliberately not assumed fixed

A **mixed cart** — a vanity plus two free samples — may show the same class of
defect on the paid path, because `#sum-subtotal` / `#sum-total` are rewritten
from Stripe's session totals and it is not yet established whether those are
net of the freebie. Asserted as *unchanged* in the gate so the question stays
visible rather than being silently assumed away.

---

## Two red gates cleared: gate_sample_offer, and the redundant customers.idx_email
**Date:** 2026-10-20
**Changed:** `gates/gate_sample_offer.js`, `database/migrations/001_initial_schema.sql`, `docs/00-start/BVO_AUDIT_BRIEF.md` (Rules 22, 23)
**New:** `mutate_sample_offer_gate.sh` (5/5), `migrations/2026-10-20_drop_redundant_idx_email_RUNME.sql`
**No application code was touched.** One gate, one schema comment, one migration to run by hand.

### 1. `gate_sample_offer` — the gate was wrong, not the product

It asserted `.section-sub carries NO inline style`. Wave 2 (#335) added the
title/body size and colour controls, which emit
`style="<%- _textStyle(...) %>"` on `.section-title` and `.section-sub`, and the
gate went red — on markup that **cannot have the defect it describes**. In Auto
(the default, and every live section today) `_textStyle` returns `''`, so the
attribute renders `style=""`, which overrides nothing. Even when non-empty it
emits `font-size` and `color`, neither of which touches the flex or text axis
and so neither of which can stop the banner centring on mobile.

Rewritten to assert no inline **alignment** declaration — `text-align`,
`align-items`, `justify-content`, `margin-left/right/margin` — which is what the
gate's own rationale is about. This is also **stricter**: the old pattern ended
`[^"]*" style=`, requiring `style` to be the very next attribute after `class`,
so `class="section-sub" id="x" style="text-align:left"` was invisible to it.

`_textStyle`'s own contract is deliberately **not** restated here — it is owned
by `gate_section_text.js` (checks at 102–124). Two copies of one rule is the
drift this project keeps paying for.

⚠️ **Two harness anchors had to be fixed, and both failures looked like gate
holes.** `<div class="iwt-text-col">` appears twice in `index.ejs` (2149 in
image_with_text, 2570 in the banner), and the `.section-sub` line appears twice
too (2573/2587 — the banner's two render paths, differing only in indentation).
A `replace(a,b,1)` took the wrong one and reported MISSED against a gate that
was working. The harness now **refuses a non-unique anchor** (ANCHOR-AMBIGUOUS)
rather than guessing. See Rule 17a.

**Recorded, not fixed:** `site-bundle.css` has exactly one responsive type rule,
`@media (max-width:480px){.section-title{font-size:clamp(1.45rem,5.5vw,2rem)}}`.
`.section-sub` has none, so an inline `body_size` defeats nothing; `.section-title`
does, so a manual `heading_size` keeps its desktop size at ≤480px across all six
Wave 2 sections. That is manual mode doing what it means, and it is latent while
`text_manual` defaults to Auto. Rule 22.

### 2. `customers.idx_email` — redundant since day one

`001_initial_schema.sql` declared `email VARCHAR(255) NOT NULL UNIQUE` **and**
`KEY idx_email (email)`. UNIQUE creates an index, so the table has carried two
indexes on the same single column from the beginning, both maintained on every
write, the second able to serve no lookup the first could not.

⚠️ **The name is not unique in the database.** `customer_merges.idx_email` exists
too, on `merged_email`, from the 2026-10-19 outreach migration — and it is *not*
redundant. The drop is table-qualified and the verification proves that one
survived.

The migration **proves its own premise at run time**: it reads
`information_schema` for a UNIQUE index leading on `customers.email` and aborts
without changing anything if it is absent (a DB restored from an older dump
might not have it, in which case `idx_email` is the only index on the column and
dropping it would cost a table scan). Expected verdict: `0 | 1 | 1`.

`001` was edited too — there is **no migration runner** on this project, so a
cleanup that only touches the live DB comes back on the next fresh install.

**Honest benefit:** `customers` cardinality is 11. This is hygiene, not
performance. Nothing gets faster. Rule 23.

---

## Orders dashboard: stock watch
**Date:** 2026-10-20
**New:** `src/config/inventoryRisk.js`, `gates/gate_inventory_risk.js` (44 checks), `mutate_inventory_risk.sh` (20/20)
**Changed:** `src/config/revenue.js` (+`IS_REAL`), `ordersController.list`, `views/pages/admin/orders/index.ejs`, `site4.css`
**No migration. No schema change. Read-only.**

### What it does

Finds the SKUs on open orders that need the vendor call from SOP §2 — *"if
vendor stock is 2 or below, call the vendor for verbal confirmation"* — so the
call staff already make on every order is aimed rather than uniform.

A **Stock watch** strip above the orders table, worst first, and a small `▲`
beside the RAG dot on affected rows. Severity ladder:

| | Condition | Why it matters |
|---|---|---|
| **Oversold** | demand > stock, not backorderable | Two customers, one unit. Already a problem, and invisible before this. |
| **Low stock** | stock ≤ 2 | The SOP §2 threshold |
| **Backorder** | ≤ 2 but vendor supplies | Informational — not an emergency |
| **No data** | no inventory row | Not the same as zero |

See **Rule 20** in `BVO_AUDIT_BRIEF.md` for the snapshot/NULL/`qty_reserved`
reasoning, which is the substance of this change.

### It does not block

Consistent with where #8 landed: SOP §2 makes the staff call the control, and
`qty_on_hand` is a nightly vendor snapshot allocated first-come-first-served
across resellers we cannot see. The gate asserts the cart never consults stock.

### `revenue.js` gained `IS_REAL`

Demand is "committed to a customer right now" — which neither existing
predicate answers. `IS_COUNTED` drops authorised-not-yet-captured orders
(correctly, they are not revenue); `IS_AUTHORIZED` drops captured-not-yet-
shipped ones. `IS_REAL` is the shared base, exported so this consumer does not
hand-roll a fourth variant of "not a test, not cancelled, not an abandoned
checkout". Verified to be the exact prefix of both; money still uses
`IS_COUNTED`.

### Verified against live data

One open order, SKU `050-bs60-tjr`, 42 on hand against demand of 3 → `ok`, and
the strip correctly renders nothing. Name resolved through the join,
`order_ids` clean, sync 11h old so not stale. The threshold branch was then
proven on that same real row by swapping 2→100 in a read-only copy, which
returned `CRITICAL`. Oversold/unknown/backorder remain covered by unit and
render tests only — there is no live data in those states yet.

**0 orphaned order lines** today, so the `COALESCE(product_id, sku)` join is
belt-and-braces rather than load-bearing.

### Three bugs found while building it, all by running things

1. **`Number(null)` is `0`** — a NULL stock classified as **oversold** instead
   of unknown, in the function whose own comment warns about exactly that.
2. **Backticks inside a SQL comment** (`` `NULL <= 2` ``) terminated the
   template literal. Same shape as the question mark that killed the boot.
3. **Two over-broad gate checks** — one counted `FROM order_items` file-wide (4
   matches, not 1), one windowed 1500 characters past the risk block into an
   unrelated `res.status(404)`.

And one mutation was **removed as behaviourally inert**: moving the null guard
below `Number()` still returns `unknown`, so the gate was right not to fail.
Leaving it would have been a permanent false accusation against a sound check.

### MariaDB

A diagnostic query failed live with `#1247 — Reference 'severity' not supported
(reference to group function)`. The shipping query is unaffected (no `ORDER BY`,
no `HAVING` on an alias — filtering and sorting are both in JS), but it is now
**Rule 21**.

---

## Two red gates cleared, and they were red for different reasons
**Date:** 2026-10-20
**Changed:** `gates/gate_email_verification.js`, `gates/gate_consent_checkboxes.js`, `views/pages/checkout-info.ejs`

**`gate_email_verification`** — stale address. The confirmation email moved to
`orderEmails.js` in `1091b22`; all four assertions hold there verbatim and none
in `checkoutController`. Repointed, plus a new check pinning the location so a
future move fails loudly.

**`gate_consent_checkboxes`** — three separate problems:

1. Fixture omitted `deliveryLocation`, so `DL.normalise()` threw and killed the
   render before a single consent assertion ran. Now passes the **real module**,
   which is what `checkoutController:669` passes (Rule 18).
2. `checkout-info.ejs:225` read `old.email` unguarded while guarding `draft` and
   `customer` on the same line. One-line fix; not reachable today because
   `takeCheckoutFlash` always returns `{}`, but the inconsistency was the defect.
3. Three assertions encoded the **reversed** identity-gate design — see
   **Rule 19**. Inverted to the current contract.

---

## isStateful was false for every request — express-session has no isNew
**Date:** 2026-10-20
**Files:** `src/services/siteEvents.js`, `gates/gate_session_identity.js`, `mutate_session_identity.sh`
**Gate:** `gate_session_identity` (60 checks, up from 52) · **Harness:** 31 mutations, 0 missed
**No migration.** Changes what is WRITTEN to `site_events.session_id` from now on.

### The bug

```js
return sess.isNew === false;   // undefined === false  →  always false
```

**express-session defines no `isNew`.** So from 10-16, when the synthetic id
shipped, every client on the site was recorded cookieless — real people
included. See **Rule 18** in `BVO_AUDIT_BRIEF.md` for the full account and why
the gate agreed with it.

### How it surfaced

Deploying `1cadd58` dropped "Viewed a product" 22,016 → 5,182. I predicted ~99%
and single digits. The 5,182 was not residual crawler inflation — it is almost
entirely **10-16's rows**, from the original per-request bug, inside the 7-day
window. It ages out by 10-23 and the funnel would have gone to zero.

Cart adds 5 → 1 and checkouts 4 → 0 on the same deploy were the real tell.

### The fix

express-session index.js:228 is `req.sessionID = getcookie(req, name, secrets)` —
a valid signed cookie *becomes* `req.sessionID`; an invalid one is discarded and
a fresh id generated. So the test is whether the id embedded in the raw cookie
equals `req.sessionID`. No dependency on `cookie-parser` (absent) or
`cookie-signature` (transitive only), and no secret handling.

**Equality, not presence** — deliberately. A crawler replaying one junk cookie
passes a presence test on every request while express-session mints it a fresh
id each time: one row per request, the original 15,000-per-day bug.

### Three corrections to the 1cadd58 entry

1. **"viewedNotCarted was poisoned by crawler views" — WRONG.** The live page
   reads "Not enough views yet". The crawler spreads too thin for any product to
   reach 20 sessions; that table was never affected.
2. **"The zero real sessions on 10-18/19/20 are not a second bug" — WRONG.** It
   was exactly this bug. The data said so and I explained it away.
3. **Volume has tripled** since the diagnosis: 7,951 → 22,016 unflagged. The
   figures in that entry are of their date, not current.

⚠️ The `1cadd58` **commit message** also carries corrections 1 and 2 and the
"diagnostic said 10-15" error, uncorrected — it is pushed and not amendable.
This file is the record; the message is not.

### Collateral this change exposed

`mutate_session_identity.sh` was never run for `1cadd58`. It had **two anchors
displaced by that commit** — including the `funnel()` bot mutation landing on
`cookielessShare()`, the identical displacement found in
`mutate_site_analytics_gate.sh`. Both repaired. **Lesson: run every harness that
touches a changed file, not just the one named after the feature.**

---

## Site Analytics: a cookieless client is not a session
**Date:** 2026-10-19
**Files:** `src/services/siteEvents.js` (owns the rule), `src/controllers/siteAnalyticsController.js`, `views/pages/admin/marketing/site-analytics.ejs`
**Gate:** `gate_site_analytics` (71 checks, up from 47 — and **green for the first time**)
**Harness:** `mutate_site_analytics_gate.sh` (41 mutations, up from 25; 0 missed, 0 stale)
**No migration.** This changes how existing rows are read, not how they are stored.

### Third attempt at the same tile

| Reading | Date | What was done |
|---|---|---|
| 16,383 vs GA4's 389 | pre 10-15 | — |
| 683 | 10-15 | backfill flagged singleton sessions as bots |
| 7,951 | 10-17 am | — |
| 5,853 | 10-17 | the synthetic session id, finally landed 10-16 20:20 |

**⚠️ CORRECTION TO AN EARLIER DRAFT OF THIS ENTRY.** I first wrote that the
diagnostic file's `2026-10-15` comment was simply wrong. It was not. The
synthetic session id shipped and was reverted **three times**:

| Commit | When | What |
|---|---|---|
| `ce5088c` | 10-15 15:41 | "a session must mean a visitor, not a request" |
| `ae1d811` | 10-15 18:44 | reverted |
| `23320f1` | 10-16 12:11 | re-applied |
| `f7fb011` | 10-16 12:21 | reverted again — ten minutes later |
| `9390364` | 10-16 20:20 | **"no schema change this time"** — the one that stuck |

So the diagnostic's comment referred to `ce5088c`, which really did deploy on
10-15. The data flipping at 10-16 is explained by the two reverts, not by a
wrong comment. The commit titled "no schema change this time" and
`rollback_session_fix.sh` together say why it took three attempts: the earlier
versions carried a schema change and a comment containing a question mark,
which `namedPlaceholders` read as a positional parameter and which killed the
process on boot.

That history is the strongest argument for the executable drift check added
here. Three attempts, and the tile was still wrong on the fourth morning.

### What query 1 and query 3 actually settled

- 8,471 synthetic sessions / 8,487 events over two days = **1.002 events each**.
  The synthetic id is collapsing nothing.
- **99.8% carry no referrer** (8,471 of 8,487).
- **Nothing is concentrated.** Busiest path in the window: `/checkout`, 13
  events. Every product path 3–12. Flat across the whole catalogue.

→ thousands of distinct `(IP, user-agent, accept-language)` tuples, one page
each. A distributed crawler on rotating addresses. `is_bot = 0` throughout,
because it sends a browser UA *and* real content-negotiation headers.

**The 10-16 fix was correct for its target and structurally powerless here.**
The IP is part of the hash key, so rotating it defeats the collapsing by
construction. Not a regression — the inverse threat.

### The fix

No better bot detection: `site_events` stores no UA and no IP (the IP is hashed
and discarded, by design), so there is nothing to fingerprint with. The rule is
definitional instead — see **Rule 17** in `BVO_AUDIT_BRIEF.md` for the full
argument and the stated cost.

Applied to all four session-counting queries: `funnel`, `daily`, `topAdded`, and
**both** subqueries of `viewedNotCarted`.

### Two things found on the way

- **`viewedNotCarted` was poisoned.** Its 20-view floor was being cleared by
  crawler views, so the page's most actionable table — "viewed a lot, carted
  never" — was ranking crawler traffic at 0% cart rates.
- **The three days of zero real sessions are not a second bug.** The cart-touch
  middleware at `server.js:765` sends the cookie on the first page render, so a
  visitor who views two products *is* counted. At ~45 sessions/day site-wide,
  0–5 stateful product-viewers a day is consistent; 10-17's five real sessions
  are the human signal.

### gate_site_analytics was red before this, for an unrelated reason

Its data fixture omitted `cspNonce`, a local set for **every** template by
`server.js:176`. The empty-state fixture passed without it only because the
empty state returns before the chart `<script>` tags that read it — which is why
exactly one of the two render checks was failing and the page itself was fine.
A mutation now proves that fixture repair is load-bearing.

### Three holes found by harnesses, two of them caused by this change

**1. A gate over-match.** The Promise.all check grepped the whole controller for
`cookielessShare(days)` and matched the **function declaration**, so deleting
the call site passed. Same shape as the three in `gate_revenue_definition` and
the four in `gate_newsletter_signups` the same evening: a grep matching
something *adjacent* to the thing asserted. Now scoped to the `Promise.all`
block, plus a check that the destructuring list and the call array are the same
length — `Promise.all` is positional, and dropping one name silently shifts
every local after it onto the wrong value.

**2. ⚠️ THIS CHANGE SILENTLY BROKE TWO EXISTING MUTATIONS.**
`mutate_site_analytics_gate.sh` already existed (2026-10-07, 25 mutations) and
had **no anchor-not-found detection** — a mutation whose anchor had drifted was
a silent no-op, so the gate ran against *unmodified* source, passed, and the
harness reported `MISSED`, indicting the gate for a fault in the test.

- `traffic is awaited separately` — its anchor named the destructuring list,
  which gained `anon`.
- `bots are no longer filtered out of the funnel` — its anchor was
  `'WHERE is_bot = 0\n       AND occurred_at'`, targeting `funnel()`. Inserting
  `AND ${STATEFUL}` between those two lines displaced it onto
  `cookielessShare()` further down — **a function this change had just added,
  with no `is_bot` assertion on it.** So it reported MISSED for a third reason
  again: right mutation, wrong target.

Anchor detection is now in the harness (`ANCHOR-STALE`, distinct from `MISSED`,
non-zero exit), both anchors are repaired and pinned, and **a real gate gap that
second one exposed is closed**: `cookielessShare` must filter `is_bot = 0`,
because the page labels its figure "of N unflagged events" and a corrupted
denominator understates the share and stops the ≥50% banner firing.

**3. A duplicate harness.** The 17 new mutations were briefly written as a
separate `mutate_site_analytics.sh` before the existing file was noticed. Two
harnesses for one gate is how a gate ends up with a green run and a red run at
the same time. Merged into the one file — the pattern
`gate_order_delete` / `mutate_order_delete` already established — and the
duplicate deleted. **41 mutations, 0 missed, 0 stale.**

### What to expect after deploy

The tile will fall by roughly 99%, from thousands to single or double digits.
**That is the fix working.** The new *Cookieless* KPI shows what was excluded,
with a banner explaining it above 50%. The rows are kept, not deleted.

---

## Revenue: nothing counts until the authorization is captured
**Date:** 2026-10-19
**New module:** `src/config/revenue.js` — the single definition
**Gate:** `gate_revenue_definition` (46 checks, 16/16 mutations)

### The rule

The owner's words: *"both the units and the revenue do not count until the
authorization is captured."*

ONE test, not two. A unit sold and a dollar earned become real at the same
moment, and no screen may disagree about when that is.

### What it replaced

Every dashboard carried its own WHERE clause and they did not agree. The
shared one in `customerAnalyticsController` read:

```sql
o.is_test = 0 AND o.status <> 'cancelled'
```

— test rows and cancellations excluded, and **nothing else**. An abandoned
checkout leaves `status='pending'`, `payment_status='pending'`
(`checkoutController:1522`), so every abandoned attempt counted as an order
*and* as a sale.

**Customer 11 read "3 orders, $1,971" having paid nothing.** Three attempts
at one $657 purchase on 2026-10-05, all failing because checkout itself was
broken (`cbafe9f`). The customer dashboard, LTV bands, cohort tables, the KPI
report, the revenue-by-day chart and the admin home tile all inherited it.

Two of the eight sites were worse than the shared one:

* The **KPI report** had *no filter at all* — not even `is_test`.
* The **admin home tile** filtered on `status NOT IN ('draft','pending')`,
  which reads the ORDER status, not the PAYMENT status. Abandoned checkouts
  were excluded by luck; authorized-uncaptured orders counted as money.

### What it means day to day

An order that is confirmed and awaiting freight appears **nowhere** in
analytics until it is captured. That is intended — an authorization is a
promise, not a sale, and a reversed one would otherwise have to be unwound
from figures already reported.

`IS_AUTHORIZED` reports that money separately: *"+$X awaiting capture"* under
the revenue KPI, and an "In flight" row on the customer record. **It is never
added to revenue.**

### Why a module and not eight edits

Eight call sites across five controllers is exactly how definitions drift
apart — this bug is the proof. `revenue.js` follows `orderDeleteReasons.js`
and `deliveryLocation.js`: one source, and a gate that fails if a controller
hand-rolls it again.

⚠️ **There are two implementations of the rule** — a SQL fragment and a JS
function (`customerAnalyticsController.detail` sums in JavaScript). The gate
runs **both over the same eight fixture rows**, including `is_test` as the
string `'1'`, captured-then-cancelled, and captured-then-refunded. Two
implementations of one rule is how drift starts; this is the only thing
stopping it.

### The gate had three holes, and the harness found all three

Each would have let a real regression through:

* The "no controller re-declares the old filter" check used a negative
  lookahead over a whitespace-collapsed file — so the whole file became one
  line and `.*payment_captured_at` always matched further down, cancelling
  every hit. Restoring the exact old predicate was **missed**.
* The "every sum is gated" check accepted a `CASE WHEN ${COUNTED}` anywhere
  within 200 characters — so an ungated `SUM(total)` passed because a
  *sibling column* in the same SELECT was gated. Reverting the KPI strip was
  **missed**.
* The detail-page check tested for `isCounted` **or** `isAuthorized` anywhere
  in the file, so reverting `spent` to the old filter still passed, because
  the in-flight line below still used `isAuthorized`.

All three were loose greps that matched something adjacent rather than the
thing being asserted — the same shape as the four found in
`gate_newsletter_signups` the same evening.

---

## newsletter_signups — three months of signups discarded
**Date:** 2026-10-19
**Migration:** `2026-10-19_newsletter_signups_RUNME.sql`
**Recovery:** `scripts/recoverNewsletterSignups.js`
**Env var required:** `BREVO_NEWSLETTER_LIST_ID` (Hostinger → Environment variables)

### What happened

`newsletter_signups` **never existed.** Not dropped — never created. It is
absent from the 2026-09-29 schema dump and there was no migration for it
anywhere in the repo.

`accountController.newsletter` has run
`INSERT IGNORE INTO newsletter_signups …` since `7bf20e2` (2026-07-23).
Every call failed `ER_NO_SUCH_TABLE`. The handler catches it, and the
homepage form hides its input and shows the success message regardless — so
for three months the form looked like it worked, every single time.

The handler's other write, `UPDATE customers SET accepts_marketing = 1`,
only matches an **existing** customer. So a signup from a past buyer was
partly captured; a signup from a new visitor was lost completely. The second
case is the entire point of the form.

Confirmed lost: `h.melotto@melottogroup.com`, 2026-10-19 18:47:37 — restored
by the migration.

### How it surfaced, and why that took seven weeks

`b4076ef` (2026-09-02, *"remove the silent-failure pattern site-wide"*)
replaced the `.catch(() => {})` with a logged catch and left a comment
reading *"newsletter_signups may not exist yet"*. That was correct about the
symptom and stopped short of the cure. The log line it added then sat in
production until the owner happened to read the runtime log on 2026-10-19.

Two lessons, both now enforced by `gate_newsletter_signups`:

* A catch that logs is better than one that swallows, **and neither is a
  table**. If code writes to something that might not exist, the migration is
  the fix; the log is the smoke alarm.
* An error that only appears in a log nobody reads is one step from silent.

### What shipped

* The table, with `email` **UNIQUE** — load-bearing, because the handler's
  `INSERT IGNORE` has nothing to collide with otherwise and a twice-
  subscriber would be stored twice, mailed twice, and unsubscribe.
* **`brevoService.upsertContact()`** — the first function in that service
  that puts a contact *into* Brevo. Everything before it only sent mail, so
  even a working table would have produced a subscriber list that never
  reached the platform BVO sends from.
* Signup order: **row first, Brevo second.** Our table is the durable record,
  Brevo is the copy. Reversed, a DB failure loses an address the platform
  already holds and we cannot say whose it was. `brevo_synced_at` /
  `brevo_error` record the outcome so a later run can find stragglers with
  `WHERE brevo_synced_at IS NULL`.
* **The list id is never guessed.** A Brevo contact created with no list
  exists and receives nothing, silently — so an unset
  `BREVO_NEWSLETTER_LIST_ID` is reported as a refusal and the row stays
  unsynced, rather than looking like success.
* `scripts/recoverNewsletterSignups.js` — parses the discarded addresses back
  out of the server log. Dry run by default, `source='recovered'`, original
  timestamps preserved, and **deliberately not synced to Brevo**: some of
  these subscribed three months ago and mailing them in one burst is how a
  sending domain gets a reputation problem.

⚠️ **Signups between 2026-07-23 and 2026-09-02 are unrecoverable.** During
that window the catch was empty — no line, no row, no trace. Nothing can get
them back, and the recovery script says so rather than implying completeness.

### One more found on the way

`authCode.purgeExpired().catch(() => {})` in the same controller — missed by
`b4076ef`'s sweep. Harmless per request, which is why it survived; but if the
purge ever starts failing, expired auth codes accumulate forever and nothing
says so. Same shape, smaller stakes. It logs now.

**Gate: 32 checks. Mutations: 20/20 caught** — and the harness earned it: the
first run missed **four**, all because the gate was grepping raw source that
included its own comments. Deleting the `brevo_synced_at` column still left
the name in an index; hardcoding the list id still left the env var name in
an error message. Every source is comment-stripped now.

---

## Admin order deletion — shipped 10-14, three defects found 10-19
**Date:** 2026-10-14 (feature), 2026-10-19 (repairs)
**Commits:** `d6122ba` (the feature), and the order-delete repair that follows
**Migrations:** `2026-10-12_order_deletions_RUNME.sql`,
`2026-10-19_order_delete_auth_release_RUNME.sql`

### What shipped on 10-14

A hard delete for admin orders, with `order_deletions` as a flight recorder
(full row as JSON), mandatory reason codes from `orderDeleteReasons.js`, a
refusal on captured payments, explicit removal of the four child tables that
do not cascade, and `scripts/cleanupTestOrders.js` calling the same
`deleteOneOrder()` the button calls. Gate: 46 checks, 23 mutations.

**It was never written down here.** This entry exists because the feature was
reviewed on 2026-10-19 and the change log had no record of it at all — the
exact gap this file was reinstated to close.

### The three defects, and how they were found

The review started from a question the owner asked after being told the delete
path was broken: *"How was I able to delete the test transactions?"* That
question was right and the claim was wrong. Working through it turned up three
real faults and corrected one false one.

**1. The snapshot recorded a column that does not exist.** The INSERT read
`order.stripe_payment_intent_id ?? order.stripe_payment_intent`. `orders` has
neither — it is `payment_transaction_id`. Every one of the eleven deletions on
2026-10-14 wrote `NULL` for the payment intent. Ten of those eleven were
`payment_status = 'auth_only'`.

Nothing was lost: the JSON snapshot held every real `pi_…` id, which is
precisely why `d6122ba` stores the whole row rather than chosen columns. The
denormalised column failed and the blob caught it.

**2. The detail-page Delete button had never worked.** It posted
`confirm_captured` and nothing else, so `composeDeleteReason()` returned null
and the server answered 400 *"Pick a deletion reason"* on every attempt.
`orderDeleteReasons.js` names its three consumers — the list page, the
controller, the gate — and the detail page is not among them. All eleven
recorded deletions came through the **bulk** endpoint, which does send a
reason. That is the answer to the owner's question.

**3. No guard on an uncaptured authorization.** Deleting an `auth_only` order
left the hold live on the customer's card with the only local record of it
gone. It cost nothing on 10-14: those were sandbox transactions, and Stripe
auto-cancels an uncaptured PaymentIntent 7 days after creation, which had
already happened around 10-05. The code cannot tell test from live.

**And one claim that was wrong.** The review first reported that both delete
paths were missing CSRF tokens. They are not: `views/layouts/admin.ejs:352`
patches `window.fetch` to add `X-CSRF-Token` to every non-GET from the meta tag
at line 29. Grepping the two view files and not the layout produced a confident,
wrong diagnosis. ⚠️ **Before concluding a client-side mechanism is absent,
check the layout** — admin pages inherit fetch patching, nonces and the action
dispatcher from there.

### A fourth, found while fixing the others

The orders list query selected an explicit column list containing neither
`payment_captured_at` nor `payment_status`, so `index.ejs` rendered
`data-captured=""` on every row and the red captured-payment banner **never
fired**. It failed closed — the flag was always false and the server refused
captured deletions anyway — which is why nobody noticed. The template comment
beside it even allowed for the possibility and nobody checked which it was.

### Why these keep happening

All four are one shape: **an unselected or misspelled column is `undefined` in
mysql2, never an error.** The same shape produced the checkout 409 (`cbafe9f`)
that killed every order for fourteen days. `gate_order_delete` had 61 passing
checks over defect 1 because it validated the audit table's *schema* and the
delete's *semantics* and never the *mapping* between the source row and the
destination columns.

The gate now reads every `order.<x>` inside `deleteOneOrder` and asserts each
is a real column in the schema dump. That check is the generalisable form, and
the mutation harness proves it catches a one-character typo, not just the two
historical names.

### Also repaired

* `deleteOneOrder` releases the hold before deleting and **refuses to delete if
  Stripe declines** — delete-then-release is unrecoverable.
* `payment_status`, `auth_released` and `auth_release_note` added to
  `order_deletions`; the eleven existing rows deliberately **not** backfilled
  (test data, and their snapshots were never wrong).
* The detail page sends `reason_code`, rendered from the shared config.
* `mutate_order_delete.sh` gained an INT/TERM trap. Without it a timeout killed
  the harness mid-run and left `UPDATE orders SET deleted_at = NOW()` in the
  working tree — twice. The gate caught it both times.
* The gate stops reading the 80 MB dump in full; it streams and stops at the
  `orders` block. 2s → 0.9s per run, which is what kept the harness inside its
  timeout.

**Gate: 78 checks. Mutations: 39/39 caught.**

---

## Google Merchant Center feed — and the duplicate map it shipped with
**Date:** 2026-09-30
**Commits:** `4f03b4a` (the feed), and the consolidation that followed
**Open item:** `OPEN_ITEMS.md` item 20 — read it before touching this area

### What shipped

`GET /feeds/google-shopping.xml` — an RSS 2.0 product feed generated live from
the database. 5,873 items from 6,059 active products; the 186 skipped are 172
with no `product_type`, 11 with no https image and 3 `Sample` rows. Verified
live and independently parsed.

A route, not a file, because an hbuilds deploy rebuilds `public_html` — which
is exactly how `public_html/JM_Feed` was lost the same day. Exempt from the
rate limiter alongside `sitemap.xml`, because a 429 to the Merchant Center
fetcher expires every item in the account. `X-Robots-Tag: noindex`; not in the
sitemap; nothing links to it.

**Nothing in Merchant Center was changed.** No data source registered, so
Google is not fetching it yet.

### The defect it shipped with, and why it matters more than the feature

The feed was built with a **second** `product_type` → Google-category map,
while `GMC_CATEGORY_MAP` already existed in `src/utils/seoDefaults.js` and was
the thing writing to the database. Two sources for one fact — **Rule 8 and
Rule 10, both broken.**

Found by Sam, not by the session that caused it.

The correct fix had been taken twice before — `8bb7729` ("add 4 vanity
product_type variants to GMC category map") and `db077a3` ("GMC category map
expansion"). `git log -S'GMC_CATEGORY_MAP'` shows both in ten seconds and was
never run, despite CLAUDE.md naming that search a precondition. `INDEX.md` was
never opened either, nor the numbered Rules, nor the two documents that
specifically govern this column (`BVO_MODEL_BRAND_KEY_BRIEF.md` §5.9 and
Playbook Trap 13).

### The consolidation

`GMC_CATEGORY_MAP` deleted. `seoDefaults.js` now imports
`src/utils/googleProductCategory.js` and derives through `categoryFor()`. One
map, covering all 27 live `product_type` values where the old one covered 14,
with every id read out of Google's published taxonomy rather than recalled.

**The old map's paths were not merely wrong — they did not exist.** Neither
`Home & Garden > Bathroom > Bathroom Fixtures > …` nor
`Home & Garden > Kitchen & Dining > Kitchen Fixtures > …` appears anywhere in
Google's taxonomy. 5,035 product rows therefore carry a category Google cannot
resolve, and 900 more loaded NULL because their type was not a key.

`gate_gmc_feed.js` now fails if a second map appears anywhere under `src/` —
including in a file that does not exist yet. 5 mutations, 5 caught.

### The backfill — RAN 2026-09-30, verified

`migrations/gmc_backfill_2026-09-30/` — five scripts, run by hand in
phpMyAdmin in order: backup, dry run, update, verify, rollback-if-needed.

It was needed because both writers are first-write-wins (`seoDefaults` fills
only when empty; `importJamesMartinFeed.js:288` is `COALESCE(existing, new)`),
so correcting the map corrected nothing already stored. Measured: only **87 of
6,059** active rows would ever have healed on their own.

The logic was simulated against the 2026-09-29 dump first, and the live run
matched the forecast exactly:

| | predicted | actual |
|---|---|---|
| rows backed up | 6,079 | 6,079 |
| rows changing | 5,890 | 5,890 |
| rows unchanged | 189 | 189 |
| invalid paths remaining | 0 | 0 |

All twelve post-change category counts matched to the row. Independent
cross-check: the active-row result differs from the live feed's category
spread by exactly 11 items, which are precisely the 11 the feed drops for
having no https image — two unrelated code paths reconciling to the item.

**`_bk_gmc_category_20260930` holds every pre-change value and must not be
dropped until Merchant Center accepts the feed.** The old values cannot be
recomputed; the map that produced them was deleted in this same change.

Rule 14 note: the SQL *logic* was verified against the dump, the *syntax* was
not executed against a server beforehand. The scripts were ordered so that a
syntax error would surface on a read-only SELECT before anything wrote.

### Deliberately NOT done — still open, see item 20
- **Write semantics unchanged.** Whether the column becomes a derived cache or
  stays hand-editable is Sam's decision and has not been made.
- The column is mixed-format until the backfill: rows touched after this
  change hold a numeric id, untouched rows hold the old invalid path. Verified
  harmless — the column is never parsed, compared, or used in any
  `WHERE`/`ORDER BY`/`GROUP BY`, and the feed derives its own value.

### Stale document found — not corrected, per CLAUDE.md rule 4

`BVO_MODEL_BRAND_KEY_BRIEF.md` §5.9 says ER Vanities' `product_type` values are
*Vanity, Bridge Unit, Linen Tower*. The live DB shows those 78 rows are now
Single Sink Cabinet Only (59), Double Sink Cabinet Only (14), Side Cabinet (4),
Linen Cabinet (1). The warning stands; the facts are overtaken. All 78 are in
the feed.

---

## Email channel resurrection, the identity gate, and consent capture
**Date:** 2026-09-27 → 2026-09-28
**Commits:** `8e46d74` `10fd107` `e613af5` `64b336e`
**Migrations run by hand:** `2026-09-27_identity_and_consent_RUNME.sql`,
`2026-09-27_wipe_test_data_RUNME.sql`
**Spec:** `BVO_CHECKOUT_SPEC.md` §7.1 (superseded), §7.2, §8, §9.2, §9.2a, §9.4

> **The single most important fact in this entry:** before this session,
> **no email had ever left this site.** Not one order confirmation, not one
> login code, across every order ever placed. It went unnoticed for weeks
> because `brevoService` never throws and `checkoutController` deliberately
> ignores its result. A dead email channel looked exactly like a healthy one.

---

### 1. Why no email had ever sent — and the five wrong theories

The symptom: a passwordless login screen was built, and the code never
arrived. Brevo's transactional log was completely empty.

Five plausible explanations were tested and **all five were wrong**:

| # | Theory | Why it was wrong |
|---|---|---|
| 1 | `BREVO_API_KEY` not set | It was set — 90 chars, present in hPanel |
| 2 | Sending as unverified `orders@` | `BREVO_FROM_EMAIL` was always `support@` |
| 3 | The env var was wrong | It was correct |
| 4 | Domain unauthenticated | DKIM and DMARC were both green |
| 5 | Empty Brevo log proves non-delivery | Ambiguous — an empty log is also what a rejected key produces |

Each wrong theory cost a round trip. The fix was to **stop theorising and
ask Brevo directly** — which is what `/admin/diagnostics/email` exists for
(`8e46d74`).

#### THE ACTUAL CAUSE (two of them, stacked)

**Cause 1 — an SMTP relay key in an API-key slot.**
`BREVO_API_KEY` held `xsmtpsib-…`, not `xkeysib-…`. Brevo issues both on
the same settings screen and they look near-identical. A valid SMTP key
presented to the **v3 REST API** returns:

```
401  {"message":"Key not found","code":"unauthorized"}
```

That message reads like a *deleted* credential. It is not. It means
"this key is real but wrong for this interface." **If you see
`Key not found`, check the key's PREFIX before anything else.**

**Cause 2 — Brevo's Authorised IPs feature.**
Immediately behind the first, the new API key was refused because the
Hostinger outbound address was not on Brevo's allowlist
(Settings → Security → Authorized IPs). That error at least names itself:
it prints the offending IP. Brevo auto-authorised `2a02:4780:2b:2204:…`
(Hostinger, IPv6) once added.

**Standing risk, recorded deliberately:** that is an IPv6 address on shared
hosting and is not ours to pin. A migration or a switch to IPv4 could
silently kill email again. `/admin/diagnostics/email` will name the IP in
one glance if it happens. Do not delete that page.

---

### 2. `/admin/diagnostics/email` — the page that must not be deleted

`8e46d74`. Four checks, each eliminating a whole class of cause:

1. Is `BREVO_API_KEY` present? Reports **length, last four, and trailing
   whitespace** — never the key itself. A pasted newline makes a
   valid-looking key 401 on every request; that is the third state and it
   is invisible any other way.
2. `GET /v3/account` — does the key *authenticate*? Sends nothing, costs
   nothing. Distinguishes "Brevo refused it" from "the request never
   reached Brevo" (`noResponse: !err.response` → DNS, TLS, blocked egress).
3. `GET /v3/senders` — which addresses does Brevo actually hold, compared
   against `BREVO_FROM_EMAIL`. A mismatch here is invisible everywhere else.
4. An optional real test send, reporting Brevo's **unedited** error body.

**Why it exists at all:** `brevoService` never throws — it returns
`{skipped:true}` or `{ok:false}` — and `checkoutController` ignores that
*by design*, because a Brevo outage must never fail an order whose card is
already authorised. That is the right call. Its unavoidable cost is that
nothing else in the system can tell you the channel is dead.

---

### 3. Deliverability — `10fd107`

First successful send landed in **Gmail's junk folder**. On a passwordless
site that is not cosmetic: a sign-in code nobody finds is an account nobody
can reach.

- **`textContent` on all three send functions.** Every send was HTML-only,
  a long-standing spam signal. The plain-text part is **derived** from the
  HTML by `htmlToText()`, never authored — a second body column on
  `email_templates` would drift out of sync the first time someone edited
  the HTML, and would have meant editing all nine templates, which are
  deferred to cutover.
- **`replyTo`** (defaults to the verified sender).
- **`tags: [trigger_key]`** on `sendTemplate`, so Brevo's log can answer
  "are login codes going out?" separately from "are order confirmations
  going out?" — the exact question that took a full day.

#### ⚠️ The ordering trap in `htmlToText()`

Entities must be decoded **AFTER** tag-stripping. Decode `&lt;` first and
escaped text becomes a fake tag, deleting everything up to the next `>`.
Likewise `<style>`/`<script>` **bodies** must be stripped before tags, or
CSS survives into the plain-text part — which looks exactly like the
obfuscation spam filters hunt for, making the problem worse.

---

### 4. The `List-Unsubscribe` account lockout — `10fd107`

Gmail displayed **"This message is from a mailing list — Unsubscribe"**
above a six-digit sign-in code.

Researched and confirmed against Brevo's own docs:

- Brevo attaches `List-Unsubscribe` to **every** message on non-Enterprise
  plans. **There is no toggle.** The `List-Help` alternative that renders
  no clickable button is Enterprise-only.
- Unsubscribing from a transactional email **blocklists that contact
  against that sender**.

Everything leaves from `support@`, so **one click on a login code would
also have killed that customer's order confirmations and delivery
notices — and, on a passwordless site, locked them out of their account
permanently.** Brevo keeps accepting the sends and returns a message ID;
it simply delivers nothing.

**Mitigations built:**

- `brevo.isBlocked()` — paged, cached 5 min, and **FAILS OPEN**. If Brevo
  is unreachable or the list is truncated it answers "not blocked". A
  wrong refusal turns a working login into a dead end with a confusing
  explanation; a missed block leaves the buyer exactly where they are
  today. The failure direction is deliberate.
- `accountController.sendCode` checks it **before `issueCode`**, so a
  blocked address does not burn a rate-limit slot on mail that cannot
  arrive, and the customer is told plainly instead of waiting forever on
  "Check your email".
- `/admin/diagnostics/email` **section 5** lists blocked contacts with a
  per-address **Unblock** — the only route back for someone who clicked
  that button.

---

### 5. The identity gate — `e613af5`

Guest checkout is gone (§7.1 superseded). Owner, 2026-09-27: *"on cart page
and they select checkout — if they do not have an account, we take them
through a quick account setup or sign in."*

- **`GET /checkout/identify`** — email, then six-digit code. It posts to the
  **existing** `/account/code` and `/account/verify`. No second auth path:
  those already carry the rate limits, the timing-safe comparison, the
  no-enumeration property and the blocklist check, and duplicating them
  would create somewhere for them to drift apart.
- **`requireIdentity`** is **router-level middleware**, not a check inside
  page 1. Checkout is six routes; a guard on one is walked around by a
  bookmark straight to `/checkout/delivery`. As middleware the guarantee is
  structural — past that line `req.session.customerId` exists, and
  downstream handlers stop defending against its absence.

#### ⛔ `/return`, `/success`, `/cancel` ARE REGISTERED **ABOVE** THE GUARD

They are where Stripe sends the buyer back, and by then **the card is
charged**. A session that expired during a slow 3DS challenge would bounce
a *paying customer* to a sign-in screen with no way to tell whether their
order went through. Express runs router middleware in declaration order —
**if anyone moves `router.use(requireIdentity)` above those three lines,
that breaks.** The gate asserts it two ways: a live request, and route
ordering in the real file.

---

### 6. Consent capture — `e613af5`

Spec §9.2 / §9.2a, owner-approved copy **verbatim**.

| Box | Default | Why |
|---|---|---|
| Email me about my vanity | **UNCHECKED** | Genuinely marketing; a pre-ticked box is weaker consent evidence |
| Text me about my delivery | **PRE-CHECKED** | Transactional — the buyer gave that number so the carrier can reach them about this shipment |

Both **inline in the form**, each next to the field it governs. No screen,
no gate, no skip button. (Wayfair gives consent its own screen because it
is selling a $29 membership; a screen implies a decision worth stopping
for, which invites "no".)

#### ⛔ THE CONDITION ON THE PRE-CHECKED BOX

**That SMS channel carries delivery information ONLY. Forever.** No
promotion, no "while we're here", no cross-sell, not once. The moment a
promotion goes down that path it stops being transactional consent and
becomes exactly what gets retailers sued under the TCPA — and the box would
have to revert to unchecked with consent **re-collected from everyone who
ever ticked it**. If the content is ever widened: unset the default and
re-consent. Do not reason that "they already agreed."

#### Evidence, not a boolean

Eight columns on `customers`: `marketing_consent_at/_source/_ip`,
`delivery_sms_consent` + `_at/_source/_ip`, and `consent_copy_version`
(currently `2026-09-27a` — **bump it whenever the copy changes**).

The TCPA obliges four years of records and puts the burden of proof on the
sender. `accepts_marketing = 1` proves nothing about who ticked what, when,
or against which wording. Email (CAN-SPAM, opt-out) and delivery SMS (TCPA,
express consent) are kept in **separate columns** — conflating them is
where retailers get sued (§9.4).

Both `*_at` are stamped **even on a NO**: the date they declined is as much
a record as the date they agreed, and it is what tells the page not to
re-tick a box they cleared.

---

### 7. Passwords removed — `e613af5`

`password_hash` was dropped from `customers`. The old system had **no reset
route at all**, so a forgotten password locked a customer out permanently —
keeping passwords meant *building* a reset flow. Passwordless deletes that
requirement: the code IS the reset.

- `Customer.js` no longer selects, inserts or compares it;
  `verifyPassword()` is gone.
- **`bcryptjs` STAYS in `package.json`** — `adminController` still uses it
  for the ADMIN login (`ADMIN_PW_B64`), a separate system with a different
  threat model.

---

### 8. Five bugs found by reading, not by customers

1. **`session.regenerate()` destroyed the cart.** The session-fixation guard
   at sign-in wipes everything, and the cart lives on the session. Already
   live; *fatal* once a sign-in sits in front of every checkout — sign in,
   arrive at checkout, cart empty, no order possible. Cart and checkout
   drafts are now carried across; `customerId` deliberately is **not**
   (establishing it fresh is the point of regenerating).
2. **Sign-in was broken the moment the migration ran.** `findByEmail` still
   selected the dropped `password_hash`, and its `catch` returns `null` —
   so it would have failed *silently*, exactly like the email channel.
3. **`customer_id` would have duplicated.** The orders INSERT already names
   it explicitly *and* appends `${cols.join(', ')}`. Putting it in the
   `fields` object too produces `Duplicate column name` on every draft
   order. It is set once, in the INSERT.
4. **`validateInfo` required a body `email`** that page 1 no longer submits —
   would have rejected every checkout submission. The address now comes from
   the **session, never the body**: reading it from the body would let
   anyone past the gate substitute an address they never proved.
5. **Unchecking was not durable.** An unchecked box submits *nothing*, and
   the existing `val()` helper treats missing as "use the fallback" — so a
   cleared delivery-SMS box was **silently re-ticked** on any validation
   bounce and the record would have claimed consent.

---

### 9. `64b336e` — the regression, and why the gate lied

Shipped in `e613af5`: **"Text me about my delivery" rendered UNCHECKED** on
the live site.

**Cause.** `takeCheckoutFlash` returns `old: s.checkoutOld || {}` — always
an object, **never null**. `{}` is truthy, so the helper's `if (old)` took
the was-submitted branch on *every first render*, returned false for every
box, and no default could ever apply. A returning customer's stored
preference was ignored for the same reason.

**Fix.** Emptiness, not existence:
```js
const submitted = old && Object.keys(old).length > 0;
```

**Two testing failures worth remembering:**

- The gate's fixture passed **`old: null`**, a shape the controller never
  produces. *A test of a state that cannot occur proves nothing* — and it
  is worse than no test, because it bought false confidence.
- The **mutation harness was also wrong**: it copied one `.ejs` into `/tmp`,
  where `include('../partials/checkout-steps')` cannot resolve. Every run
  failed at render, so **every mutation looked "caught"** — including an
  unmutated baseline. It now copies the whole `views/` tree and verifies a
  clean baseline before trusting any result.

**Rule going forward: fixtures must mirror what the controller actually
passes, and a mutation harness must prove its unmutated baseline is green
before any "CAUGHT" result means anything.**

Related: `delivery_sms_consent` is `NOT NULL DEFAULT 0`, so a customer
created seconds earlier is indistinguishable from one who declined. The
`*_consent_at` timestamps are the **only** discriminator, which is why
`checked()` takes a separate `answered` argument.

---

### 10. Test data wiped

`2026-09-27_wipe_test_data_RUNME.sql`. Owner confirmed all customers and all
orders were tests. 142 rows across seven tables. Products untouched (6,079).
The "did this take money?" pre-check returned zero rows.

Children before parents — there are **no foreign keys on this schema**, so
nothing enforces the order and nothing warns you either. `DELETE` not
`TRUNCATE` (cannot be rolled back, ignores `WHERE`). Auto-increments reset,
so the first real order is id 1. `order_number` is `insertId + 106`, hence
`BVO-2026-09-28-00107`.

---

### 11. Verified live, end to end

Against a clean database, on the deployed site:

- `/checkout`, `/checkout/delivery`, `/checkout/payment` → redirect to
  `/checkout/identify` while signed out
- `/checkout/success` **serves** while signed out ← the paying-customer case
- Cart survived sign-in (2 items, $4,100)
- Page 1: no email field at all, marketing unticked, delivery-SMS ticked
- Untick + validation bounce → **stayed unticked**
- Order `BVO-2026-09-28-00107`, `customer_id = 1`, `auth_only`, $4,100
- Consent row complete, `consent_copy_version = 2026-09-27a`,
  IP `2600:1702:…` — the **buyer's** residential address, not Hostinger's,
  confirming `clientIp()` reads `X-Forwarded-For` correctly. A consent
  record showing the server's own IP would be worthless as evidence, and
  that is the default failure behind a reverse proxy.

---

### How to reverse

1. `git revert 64b336e e613af5 10fd107` (leave `8e46d74` — diagnostics only).
2. Re-add `password_hash VARCHAR(255) NULL` to `customers` **only if** you
   also restore the bcrypt paths in `Customer.js`. Nothing writes it.
3. The eight consent columns and `orders.customer_id` are additive — leave
   them; nothing breaks with them unread.
4. The wiped data **cannot be reversed.** Restore from the dump taken before
   the wipe, if one exists.

### Gate files added

`gates/gate_email_plaintext.js`, `gate_email_blocklist.js`,
`gate_identify_gate.js`, `gate_consent_checkboxes.js`,
`gate_consent_migration.py`. Mutation-tested 8/8, 12/12, 11/11, 4/4, 11/11.
**Two gate assertions were wrong on correct code** and were caught by
mutation testing rather than by trusting a green run.

*End of brief*

---

## Homepage CLS eliminated, and the webfonts retired
**Date:** 2026-09-23 → 2026-09-24
**Commits:** `45ff9c9` `e112e55` `126b638d` `bfde140` `248e048` `56ab5fb`
`50b9325` `4f7da63` `d7d5f5c` `117afb9`
**Result:** PageSpeed mobile **89-90 → 99**, CLS **0.321 → 0**, and zero
third-party font requests.

### What was actually wrong

Every CLS defect on this page turned out to be the same shape — **a stated
dimension disagreeing with a real file, or a box nothing was holding.** Not
fonts, not timing, not tooling.

```
hero <=480    width/height attributes lost to a 1x1 GIF's intrinsic ratio
hero 481-860  the band stated no shape at all — reserved 1px
image+text    template asserted 4:3 for a 1:1 logo — 98px drop
```

### The hero: reserve the ROW, not the item

Sam's diagnosis, and it is the one that landed. The stacked layout sets

```
#hero-main{grid-template-rows:auto auto!important}
```

`auto` means the row is whatever its contents turn out to be — and until the
image resolves a height, that is **zero**. Everything reserved on
`.hero-image` (width/height, then `aspect-ratio`, then `min-height`) only
helps once the ITEM sizes itself. The ROW is what holds `.hero-content` down,
and an auto row holds nothing. That is why three earlier attempts left the
number unchanged.

Arithmetic, closed to three decimals at two viewports:

```
412x660   .hero-content 412x329 moved y=145 -> y=474
          145 = header + announcement bar
          474 = 145 + 329, the image row appearing
          distance 329/660 = 0.4985 | impact (660-145)/660 = 0.780
          score 0.389                          reported 0.3892

412x823   distance 329/823 = 0.400 | impact 0.799
          score 0.3196                         reported 0.321  (PSI)
```

Fixed by giving the row an explicit height derived from the file's real
shape, per band, since the two bands show different files:

```
<=480     100vw * 927/1160    the ?crop= phone image
481-860   100vw * 927/1604    the uncropped hero
```

The 481-860 ratio was measured at five widths before shipping — 500, 650,
768, 820, 860 — and the emitted rule now reproduces 289/376/444/474/497px
against those same measurements.

### Image with Text

Two separate bugs in one section. The alignment control reached the text
column only: `.iwt-img` is `display:block; margin:0`, and a block box ignores
`text-align` entirely — only auto margins move it. So copy centred and the
picture stayed hard left. And the reserved box was a hardcoded `380x285`
asserted for whatever picture the owner chose, which on 2026-09-23 was the
512x512 logo.

The second fix uses the same container principle as the hero: `width`/`height`
attributes only set a *default* ratio and defer to the file once it lands, but
a CSS `aspect-ratio` **overrides** the intrinsic ratio. With `object-fit:
contain`, a wrong stated shape letterboxes inside a fixed box instead of
resizing it — so *Image shape* stopped being required and became a refinement.

```
attributes only          220x220  ratio 1.000   box GREW  = the shift
+ aspect-ratio 380/285   220x165  ratio 1.333   box HELD
+ aspect-ratio 1/1       220x220  ratio 1.000   held, no letterbox
```

### Typography: Georgia + system-ui, no webfonts

Sam had made this decision before and it had come undone, because **it was
never written down** — a search of the whole docs tree found no typography
decision of any kind. The site was serving Lora + Lato from Google while the
owner believed it was serving system fonts.

The original reasoning was sound when made: popular families would already be
in the visitor's cache from other sites. Browsers ended that in 2020 by
partitioning the HTTP cache per origin, to close a privacy leak. Every
first-time visitor now pays the full DNS + TLS + download.

Measured before the change, mobile 375x812: 6 font faces, 2 third-party
origins, font CSS 146 ms at HIGH priority — competing with the hero LCP image.

**Sam's rule is about the options, not the default:** *"a future admin should
not be able to unknowingly add fonts that negatively impact LCP/FCP."* So the
webfont machinery was removed rather than gated. `src/utils/fontStacks.js` is
now the entire set of choices — nine faces, all already on the device — and
`resolve()` is the enforcement point, not the dropdown, because settings also
arrive from `theme_settings.json` and the DB without passing through the form.
A stale `'Lora'` renders as Georgia and cannot produce a request.

Full rationale, the measured side-by-side comparison, and what to do if a
webfont is ever genuinely needed: **`docs/briefs/BVO_TYPOGRAPHY_DECISION.md`**.

### Two real bugs found on the way

- **Quoting.** The stack emitted the chosen family single-quoted. Once the body
  font became `system-ui`, `'system-ui'` quoted is a family *name*, not the
  CSS generic keyword — it matched nothing, and only resolved because an
  unquoted fallback sat behind it. Correct by luck.
- **Two paths, one value.** A malformed font name was rejected from the CSS
  while still producing a Google request. `resolve()` now answers both.

### Also shipped

- Before/after images given the Bunny resizer ladder (`_baSrcset`) — they were
  bypassing it entirely.
- Favicons rebuilt from the logo glyph at 16/32/180px: **17.5 KB** off every
  page load; the tab icon had been a 512x512, 19 KB master.
- Homepage queries parallelised in `homeController.getSectionData` — 178 ms →
  77 ms think time.
- Admin hotlink warning at the point of entry (`hotlink-warn.ejs`).
- CSP tightened: `fonts.googleapis.com` and `fonts.gstatic.com` removed from
  `style-src`/`font-src`. Checked first — no `@font-face` in our CSS, no
  `data:` font URIs, and `quill.snow.min.css` has 0 `@font-face` and 0 `url()`
  across 22,195 bytes. `cdnjs.cloudflare.com` stays for Quill.
- `main.ejs` no longer depends on the `fontStacks` local to render: it is the
  layout for every public page, so a missing local there is a site-wide 500,
  not a typography bug.

### What this cost, and why

Most of 2026-09-23 went on wrong hypotheses — seven of them, two stated as
conclusions and acted on. The expensive one was **"CLS 0.321 is a Lightrider
artifact, stop chasing it."** Seven tools reported 0 because they ran *warm*;
PSI and SpeedVitals ran *cold*. Agreement in number is not agreement in
conditions, and the bug was real.

The second pattern: **two fixes were verified on a page where the hero image
was already cached.** With the image loaded the box is correct whether or not
the rule does anything — the check proved the box is right when it cannot be
wrong. The only state that matters, image absent, was never tested.

The lesson worth keeping: for a reserved-box bug, warm-cache verification is
worthless, and a gate that cannot fail is not a gate. Both now have explicit
tests — including one that caught *itself*: a guard-removal test passed because
it blanked a template local instead of deleting it, and EJS only throws on a
genuinely absent key.

---

## Mobile Hero — alignment consolidated, and a `stacked` layout added
**Date:** 2026-09-23
**Commits:** `cb8c24c` (alignment), this one (stacked)

### Two alignment settings, neither working

Measured live at 375px before any change:

```
.hero-content   text-align:      left
.hero-ctas      justify-content: center
```

Copy left, buttons centred, on every phone. `hero.text_align_mobile` wrote
`--hero-mobile-align` onto `.hero` — but `.hero-ctas` is flex and
`text-align` cannot move flex items. `hero_mobile.text_align` wrote
`#hero-main .hero-content{text-align:…}` with no `!important` — but
`.hero-content` carries an **inline** `text-align` from the desktop value,
which beats any non-important rule. Its CTA rule landed because
`.hero-ctas` has no inline style. That asymmetry *was* the bug.

Kept `hero_mobile.text_align`, retired the other. Added `!important` so it
beats the inline style, widened the band from 480 to 860, and moved the
rule outside the `_hmEna` gate so it still applies with the mobile hero
switched off. Verified live at 375/500/800 — headline, `.hero-rule` and CTA
row share a centre to the pixel; 1280 unchanged.

`.hero-rule` needed no code. Already `display:inline-block` inside
`.hero-content`, already `var(--hero-eyebrow, var(--color-sage,#5a7a5a))`,
so it follows alignment and colour for free.

### `hero_mobile.layout = 'stacked'`

Third option beside `bg` and `split`: image in grid row 1, copy in row 2,
nothing overlapping. Also emitted at ≤860.

Switched off in this mode because they have no job when nothing sits over
the photo — `.hero-overlay`, `.hero-image::after`'s bottom gradient, and
the fixed section height. **Not** switched off: the content box colour,
`--content-h-offset`, and `hero_mobile.text_shadow`, all of which remain
exactly as the editor sets them. A shadow over a light background looks
muddy; that is one tick in the Theme Editor, not something to hardcode.

**No aspect ratio is set in code.** `height:auto` plus
`object-fit:contain` means the shape comes from whatever crop the image URL
requests. Bunny Optimizer honours `?crop=W,H,X,Y` on the existing object —
verified against the live CDN, distinct SHA-256 per X offset, and
`crop_gravity=center` proved byte-identical to `x=222` while the hero's
axis of symmetry is at `x=342`. That 120px is why centre-gravity crops of
this image look off-balance.

**Band caveat:** between 481 and 860 the phone image layer is hidden and its
`<picture><source>` is capped at 480px, so the element being stacked there
is the *desktop* `.hero-image`. `hero_mobile.image_url` and any `?crop=` on
it apply at ≤480 only.

### Also

`main.ejs` documented a `site-bundle.css` rebuild recipe that does not
reproduce the file on disk — 4,917 bytes unaccounted for. Measured, flagged
in place, logged as OPEN_ITEMS item 11. Not fixed; needs a decision.

---

## Colour Families — Ash reclassified, word boundaries, dual buckets, and a live outage
**Date:** 2026-09-16
**Commits:** `3a302ab`, `19161f0`, hotfix for the collation failure
**Migration:** `migrations/2026-09-16_mirror_colour_backfill.sql` (generated by `scripts/gen_mirror_colour_sql.js`)
**Fixture:** `test/fixtures/jm_feed_colors_2026-07-15.json` — the 96 feed colour strings, frozen for the regression gate

### The original problem
112 of 120 active mirrors had `color_family = NULL`, so the mirrors collection
page offered a colour filter that matched almost nothing.

**Root cause, one line.** `importJamesMartinFeed.js` read colour from a single
feed column:

    const rawColor = clean(row['Vanity Base Color/Finish']);

JM puts the finish in a different column depending on product type —
`Vanity Base Color/Finish` (col 134) for vanities and cabinets,
`Finish/Color of Product` (col 135) for mirrors, faucets and accessories.
Verified against the feed: **all 120 mirrors populate col 135; exactly 8 also
populate col 134** — and those 8 were precisely the 8 that had a colour.
Nothing downstream was broken. The value never arrived.

Col 135 was documented as a JM colour column in `BVO_ISSUE1_BRIEF.md` line 58
long before this. It was not missing; it was walked past.

### Three fixes in the taxonomy

**1. `Ash` moved from `gray` to `wood_l`.** Ash is a pale hardwood, not the
residue of a fire. The tell was already in the file: `wood_l` carried
`Ash Wood`, `White Ash`, `Natural White Ash`, `Whitewashed Ash` and
`Natural Ash` as five separately hand-added members, each one a workaround for
the root classification being wrong. `Ash Gray` still resolves to `gray` —
`Gray` is 4 characters to `Ash`'s 3 and the longest member wins.

**2. `normalize()`'s substring fallback now requires a word boundary.** It used
`String.includes()`, which matches inside words:

    'Sunwashed Oak'    contains 'ash'   -> Sunw(ash)ed  -> gray
    'Oyster Shagreen'  contains 'green' -> Sha(green)   -> green

57 wood products were filed under Gray and Green by those two matches. Neither
member is wrong; a match beginning mid-word is simply not a match. Hyphens and
slashes still count as boundaries, so `off-white` matches `white`.

**Third occurrence of this exact mistake on this project** — a `LIKE '%LED%'`
that counted `contro(lled)` and `insta(lled)` as lighted mirrors, and a brand
comparison on a fragment. Assume word boundaries in any new membership test.

**3. A colour may now fill more than one bucket.** Sam, 2026-09-16: *"a person
looking for cream may be presented with a few brass options and like one. I
just want a decent balance of options that are very close to what the shopper
wants."*

Ten colour strings, 65 products, 1% of the catalogue. Vanities are untouched
apart from Matte Black and the Celeste run.

`DUAL_BUCKET` in `colorFamilies.js` is an explicit list, not a rule. The
obvious rule — *when the cabinet and metal contexts disagree, use both* — was
written, measured against the feed, and **rejected**: it gets `Silver Oak`
wrong, where the contexts disagree but the product is a wood and `chrome`
would be nonsense. `Silver Oak` is carried with `alt: []` so a later reader can
see it was considered and declined rather than missed.

### Storage — two questions, two homes
`products.color_family` holds ONE primary: the card swatch, and the canonical
answer to *what colour is this* (Rule 10). Additional swatches are EAV
`color_family_alt` rows — the same multi-value shape `insertStyleAttrs()`
already uses for `style`. That is two different facts, not one fact in two
places.

`resolveBuckets(raw, context, adminMappings)` is now the single entry point.
Priority: `color_mappings` (admin, via the Color Report) → `DUAL_BUCKET` →
`normalize()`. Importers call this, never `normalize()` directly (Rule 8).

### ⛔ THE OUTAGE — read this before writing any cross-table query

`19161f0` made swatch visibility a `UNION` between `products.color_family` and
`product_attribute_values.value_text`, so a swatch would appear when its only
products reach it as an alt. **Those two columns have different collations.**

    Error: Illegal mix of collations for operation 'UNION'
    at collectionsController.js:881

`exports.show` threw for **every** `/collections/:slug`, not only mirrors. The
site was down until the hotfix deployed.

Fixed by splitting it into two queries merged with a `Set` in JS — no
cross-column comparison, so the collation cannot matter. `COLLATE` would also
work and was rejected: it hard-codes into application code a collation the
application has no way to know.

**Nine gates passed on that commit and not one could have caught it.** They
parse JavaScript, match strings and resolve colours in-process. None executes
SQL against MySQL. A query that is valid JS, plausible SQL and rejected by the
server was invisible to all of them. See Rule 14 in `BVO_AUDIT_BRIEF.md`.

### Applied by SQL, not by re-import
The importer fix only takes effect when the importer runs, and a full run
rewrites 5,218 products — price, MAP, inventory, images, bullets,
certifications — to populate two columns on 111 mirrors. Sam declined that
blast radius, correctly.

`scripts/gen_mirror_colour_sql.js` resolves every mirror colour locally through
`resolveBuckets()` and emits literal SQL: 35 `UPDATE`s, one `DELETE`, 5
`INSERT`s, touching only `products.color`, `products.color_family` and the
`color_family_alt` rows on one category. **No CASE, no join to borrow another
row's family, no tie-break, no regex** — the file applies decisions, it does
not make any. Re-runnable.

Result: 106 mirrors with a family, 5 deliberately NULL (`Modern Iron` ×2,
`Natural` ×2, `Limestone` ×1), 21 alt rows.

### Still open after this work
- `Finish/Color of Product` writes EAV `finish` via `ATTR_MAP` **as well as**
  reaching `products.color`. Two homes for one fact — a Rule 8 question,
  deliberately not bundled into this change.
- The 57 Sunwashed Oak / Shagreen **vanity** products still carry the old
  `gray`/`green` families in the database. The code is fixed; only the mirrors
  were backfilled by SQL. They correct themselves on the next JM import.

---

## Policy Pages, Footer Menus, Checkout Agreement, Order Confirmation Email
**Date:** 2026-09-08 → 2026-09-09
**Migrations:** `014_policy_pages.sql`, `015_footer_column_menus.sql`, `016_email_templates.sql`
**Decisions of record:** `docs/POLICY_ANSWERS.md` — read this before changing any policy wording
**Vendor limits:** `docs/VENDOR_POLICY_CONSTRAINTS.md` · **Human tasks:** `docs/PRE_LAUNCH_CHECKLIST.md`

### Four policy pages — migration 014
Shipping, Returns & Refunds, Privacy, Terms — written as `UPDATE` statements
against the four slugs migration 012 already seeded (`shipping-policy`,
`returns-policy`, `privacy-policy`, `terms-and-conditions`).

⚠️ **An earlier draft invented slugs** (`terms`, `privacy`, `returns-refunds`)
and used `INSERT IGNORE`. Run as written it would have skipped
`shipping-policy` silently and created three duplicate pages — seven policy
pages, four wrong, no error raised. Always check migration 012 for the real
slug before writing anything that targets `pages`.

⚠️ **Titles are stored with a plain `&`, never `&amp;`.** The footer renders
them through EJS `<%= %>`, which escapes on output; storing the entity
double-escapes and prints a literal `&amp;` on the live site.

**Key policy decisions** (full reasoning in `POLICY_ANSWERS.md`):

| | |
|---|---|
| Return window | **30 days from order date**, plus at least 10 days from receipt if delivery runs past the published timeframe |
| RMA | Required. Carrier must collect within **14 days** or it voids — *this is not the return window; do not conflate the two* |
| Restocking | 25% unopened or opened-but-boxed · 40% de-packaged · not returnable once installed |
| Damage | Visible 48h · shortage 48h · concealed 21 days (JMV allows BVO 72h/72h/30d) |
| Refunds | 5–7 business days from BVO's inspection, not from JMV settling |
| Payment | `authOnly` at order, captured manually from the admin — **not** on shipment |
| Warranty | Manufacturer's only, linked not restated |

### Footer menus — migration 015
Two systems both claimed the footer and the wrong one won. The Menu Manager
wrote to `nav_menus`/`nav_menu_items` under handle `footer`; **nothing read
it** — `megaMenuData.js` only queried `main-menu`. Meanwhile `footer.ejs`
rendered `themeSettings.footer.col_*_links`, whose URLs were `/pages/shipping`,
`/pages/returns`, `/pages/contact`, `/pages/about`, `/pages/privacy`. Migration
012 seeded the long slugs, so **all five footer links were 404s** and had been
since the footer was built.

Fixed by splitting into three handles — `footer-shop`, `footer-help`,
`footer-company` — one per column, adding the footer query to
`megaMenuData.js`, and deleting the orphan `footer` menu. Column *headings*
stay in theme settings so "Help" can be renamed without touching menus.

The catch path in `megaMenuData.js` **must** return
`footerMenus: { shop: [], help: [], company: [] }` — the template reads those
three lengths directly and an undefined would throw on every page render.

### Checkout agreement line
`views/pages/checkout.ejs` — one paragraph immediately above Place Order
linking all four policies. Passive, no checkbox (decided 2026-09-08). This is
what makes the arbitration clause, the liability cap and the restocking fee
binding rather than merely published; a footer link is weak evidence of
assent. Reuses `.co-sum-note` from site3.css — no CSS change.

⚠️ The Place Order button lives in the summary `<aside>`, **outside**
`#checkout-form` (form closes ~line 155, button ~line 200). Anything
requiring validation or submission must sit inside the form or carry
`form="checkout-form"`.

### Order confirmation email
`checkoutController` never sent one. Now sends `order_confirmed` after
`conn.commit()`, **not awaited**, with its own `.catch`. The card is already
authorized at that point — an email failure must never surface as a failed
order. `brevoService.getTemplate()` was moved inside `sendTemplate`'s try block
for the same reason; it previously sat above it and could throw out of the send.

Email content carries six points: be present for delivery · **inspect before
signing** · keep packaging · 48h/21d reporting · 30-day returns + RMA ·
authorization-hold explanation. The inspection warning is required here
specifically (`POLICY_ANSWERS.md` R6) — it is the message customers read.

This email is also BVO's **strongest evidence** of what a customer was shown
at purchase, because the copy sits in their mailbox rather than in a database
BVO controls.

### ⚠️ Migration 016 was a partial no-op
`email_templates` already existed with 9 active templates. `INSERT IGNORE`
skipped every seed, so the six-point copy above **is not live** — the
pre-existing 597-character `order_confirmed` is. Nothing was damaged. See the
warning in `BVO_AUDIT_BRIEF.md` → LIVE DATABASE INVENTORY.

Also unreconciled: the existing return templates use **RA** (`ra_number`)
while the Returns policy page says **RMA**.

### Still open
- `page_revisions` table + order-level consent stamp — deliberately deferred
  until after Sam's policy editing pass, so revision 1 is final text rather
  than a trail of drafts
- Shipping Policy payment paragraph still says "charge it when your item
  ships"; agreed wording is "when your order is confirmed"
- `support@`, `legal@`, `orders@` mailboxes do not exist yet
- Brevo sender/domain authentication not done — no email can send until it is

---

## Order Management & Fulfilment Stack
**Date:** 2026-08-11 → 2026-08-31 *(never previously documented)*

The largest undocumented block. Built the entire post-purchase side.

**Controllers:** `ordersController.js` (list, detail, status transitions, RAG
status logic, capture payment, vendor PO send), `returnsController.js`
(request → approve/deny → receive → resolve), `shippingController.js` (WWEX
rate-shop, book, void, documents), `emailTemplatesController.js` (admin CRUD
over `email_templates`).

**Services:** `brevoService.js` (transactional email, DB-backed templates,
`{{var}}` substitution, attachment support), `wwexService.js` (SpeedShip V4),
`carrierRules.js` (per-carrier confirm rules).

**Routes:** all under `src/routes/admin.js` — `/orders`, `/returns`,
`/shipping`, `/settings/email-templates`, `/marketing`. **There are no
separate `orders.js` / `returns.js` / `email-templates.js` route files**,
despite what the task list said.

**Views:** `views/pages/admin/orders/`, `admin/shipping/`, `admin/settings/`,
`admin/marketing/`. CSS in `site4.css` (admin only — never bundled).

**Tables created outside migrations:** `order_events`, `order_returns`,
`order_documents`, `shipments`, `carrier_rules`, `email_templates`,
`vendor_purchase_orders`. This is why the inventory section exists.

**Email trigger keys in code:** `order_confirmed`, `order_shipped`,
`vanity_in_preparation`, `return_approved`, `return_resolved`. The live table
also holds `out_for_delivery`, `order_delivered`, `review_request` and
`cross_sell` — **four templates with no code path calling them.**

**Known gaps carried forward:** refused deliveries are mis-mapped as
`delivered`; special-order status is populated but never displayed to the
customer. Both are on the pre-launch checklist.

### Admin Email Templates page was broken from the day it shipped
`/admin/settings/email-templates` returned the generic error page.
`emailTemplatesController` was the **only** admin controller with no layout on
its `res.render` calls, and its two views were the **only** views in the
codebase still calling `<%- layout('layouts/admin') %>` — both halves of the
"⛔ EJS LAYOUT RULE — NEVER VIOLATE" section of `CLAUDE.md`, broken in the same
place. Fixed 2026-09-09.

---

## FraudLabs Pro Screening
**Date:** ~2026-08-20 *(never previously documented)*

`src/services/fraudLabsService.js` called from `checkoutController` before the
Authorize.Net auth. Writes `fraudlabs_score`, `fraudlabs_status`,
`fraudlabs_ip_vpn`, `fraudlabs_ip_tor`, `fraudlabs_ip_proxy`,
`fraudlabs_email_risk` onto the order row. Risk panel rendered in
`views/pages/admin/orders/detail.ejs`. Env: `FRAUDLABS_API_KEY`.

---

## JMV Movement Reporting + Nightly Rollup
**Date:** ~2026-08-25 *(never previously documented)*

Four tables — `jmv_snapshots` (83k rows), `jmv_daily_movement` (31k),
`jmv_dimensions` (5.2k), `jmv_snapshot_validity` — built from the nightly
James Martin feed to infer inventory movement, since JM supplies stock levels
but not sales.

`src/jobs/jmvMovementRollup.js` ingests the latest XLSX/csv.gz and computes
day-over-day deltas. `jmvReportsController.js` + `admin/marketing/jmv-reports.ejs`
render the dashboard. Cron wrapper `jmv_rollup.sh` runs **05:30 UTC**, a
31-minute buffer after `gvssync.sh` — Hostinger kills any process at 30 minutes.

⚠️ `jmvMovementRollup.js`'s header comment claims node-cron in `server.js`
also fires this job. **It does not** — there is no `cron.schedule` anywhere in
`src/`. The hPanel cron is the only trigger.

---

## WWEX SpeedShip V4 Integration
**Date:** 2026-08-15 → 2026-09-02
**→ Full detail: `SHIPPING_WWEX_BRIEF.md` (747 lines). MANDATORY read before
touching `wwexService.js`, `shippingController.js` or `admin/shipping/`.**

Summary only: replaced the stub with the real SpeedShip V4 API — rate shop,
book, void, document download, carrier notification options. Two-layer
Handling Unit + Commodity UI. `shipment_status_poll.sh` polls carrier status
twice daily (13:00 and 23:00 UTC) because WWEX sends delivery alerts to the
*receiver*, not to BVO, and offers no webhook.

---

## Brand / Model Keying + ER Vanities Catalogue Load
**Date:** 2026-09-04 → 2026-09-05
**→ `BVO_MODEL_BRAND_KEY_BRIEF.md` and `BVO_BRAND_ONBOARDING_PLAYBOOK.md`
(MANDATORY before loading any new brand — 9 phases, 16 numbered traps).**

Summary only: `model_groups` and every model-card path re-keyed from `model`
to `(model, brand)`, since two brands can share a model name. Homepage
featured sections gained brand/category/type filters and unlimited duplication.
ER Vanities loaded as brand `ER Vanities` — `Ethan Roth` is retired. Settled
facts that look like data errors but are not are listed in `CLAUDE.md`.

---

## Storefront + Admin Search Rewrite
**Date:** 2026-09-06 → 2026-09-07
**→ `docs/SEARCH_AND_ORDERING_2026-09-06.md`**

Summary only: FULLTEXT abandoned — `innodb_ft_min_token_size` defaults to 3, so
every two-character vanity width (24, 30, 36, 42, 48, 54, 60, 66, 72) was
**never in the index**. Replaced with a shared LIKE + weighted-relevance
builder, `src/utils/searchQuery.js`, used by all three search bars so they
cannot disagree. Added `/search` results page (`searchService.js`,
`searchPageController.js`, `views/pages/search.ejs`) — pressing Enter used to
404. Pin-to-position fixed via
`COALESCE(NULLIF(p.sort_order, 0), 999999)` — 0 previously meant both "unset"
and "strongest".

---

## Bundle Builder — Stone Top Sink-Count Auto-Filter
**Date:** 2026-08-10

### Problem
When a user selected a 60S (single-sink) or 60D (double-sink) cabinet in Step 1, Step 2 showed all 60" stone tops — both single and double sink variants. The user had no way to distinguish which top matched their cabinet, and the wrong top could be added to the bundle.

### Solution — automatic, no user input required
Once a cabinet is selected, `activeTops()` now reads the cabinet's `product_type` to determine its sink config (S or D), then filters the top list to only show tops with the matching `sink_count` attribute. No new UI chips needed — the filter is fully automatic.

### Files changed

**`src/controllers/bundleController.js`** — `getTops()`
- Added `LEFT JOIN product_attribute_values pav_sink ON pav_sink.product_id = p.id AND pav_sink.attr_key = 'sink_count'` to the query.
- Added `CAST(pav_sink.value_num AS UNSIGNED) AS sink_count` to SELECT so each top row carries its sink count (1 or 2).
- No new bind parameters; CHIP_SQL's `JM_BRAND` parameter order is preserved.

**`views/pages/bundle-builder.ejs`** — `activeTops()`
- After the width-bucket filter, added a second pass: reads `sinkKeyFromProductType(state.cabinet.product_type)` → target `sink_count` (1 for S, 2 for D).
- Tops with `sink_count == null` (no DB attribute) are included as a safe fallback.
- Updated the function's comment block to describe both filters.

### Data source
`product_attribute_values` table, `attr_key = 'sink_count'`, `value_num = 1` (single) or `value_num = 2` (double) — already populated for all JM stone tops.

### Rollback
- `bundleController.js` — remove LEFT JOIN + `sink_count` from SELECT in `getTops()`
- `bundle-builder.ejs` — remove the `cabSink`/`targetSinkCount` block from `activeTops()`

---

## S/D Size Chips — Single/Double Sink Disambiguation
**Date:** 2026-08-10

### Problem
Sizes like 60" that have both a Single Sink and a Double Sink configuration collapsed to a single "60" chip. Shoppers had no way to filter by sink count from the size selector alone.

### Solution — dynamic S/D detection (no hardcoding)
At both the collection sidebar and the bundle builder, code now detects at render time whether a size bucket has BOTH Single and Double Sink products. When both exist: "60S"/"60D" chips appear. When only one config exists: plain "60" chip (no change). This automatically extends to 72" or any other size that gains a second config.

### Files changed

**`src/controllers/bundleController.js`**
- Added `p.product_type` to `getCabinets()` SELECT so the client receives the sink config per cabinet SKU.

**`views/pages/bundle-builder.ejs`**
- Added `sinkKeyFromProductType(pt)` helper — returns `'S'`, `'D'`, or `null`.
- Rewrote `modelBuckets()` — two-pass algorithm: pass 1 detects which buckets have both S+D; pass 2 emits `{ label: '60S', min, max, sink: 'S' }` style chip objects (or plain `{ label: '60', sink: null }` when only one config exists).
- Updated `getSizeFilteredSkus()` — when chip has `sink`, also filters SKUs by `product_type` (Single/Double).
- Updated `pickSize(step, chipLabel)` — now looks up chip from `modelBuckets(currentModel)` instead of global `SIZE_BUCKETS`, so it finds the S/D-aware chip object.
- Updated size chip rendering — `aria-label` describes "60 inch Single sink" / "60 inch Double sink"; escaped all dynamic attributes.

**`src/controllers/collectionsController.js`**
- Added `p.model` to `mgOptRows` query.
- Built `mgBktSinkPresent` (category-level bucket→sink presence) and `mgModelSinkMap` (per-model bucket→sink presence).
- `mgAvailSizes` now emits `'60S'` + `'60D'` when both configs exist for a bucket, plain `'60'` otherwise.
- Post-query size filter now parses S/D suffix from active chip labels and uses `mgModelSinkMap` to match models that have the right sink config at that size.

**`views/pages/collection.ejs`**
- `chipLabel` for sidebar size chips now renders `"60S (Single)"` and `"60D (Double)"` for S/D chips; all other labels unchanged.

### Rollback
- Revert `bundleController.js` — remove `p.product_type` from getCabinets() SELECT
- Revert `bundle-builder.ejs` — restore original `modelBuckets()`, `getSizeFilteredSkus()`, `pickSize()`
- Revert `collectionsController.js` — restore mgOptRows query and mgAvailSizes computation
- Revert `collection.ejs` — restore single-line chipLabel logic

---

## Bundle Builder — First-Add-to-Cart Bug Fix
**Date:** 2026-08-10

### Root cause
`saveUninitialized: false` in express-session means that on a first visit with no session cookie (e.g., after clearing cache + cookies), the session is created in memory but **the cookie is not sent** and the session is not written to MySQL — because nothing modified the session during the page request.

The CSRF token embedded in the page is derived from `_makeCsrf(req.sessionID)`. When the bundle builder then calls `POST /cart/add`, the browser has no session cookie, so express-session generates a **brand-new session ID**. The CSRF check computes `_makeCsrf(new-id)`, which does not match the `_makeCsrf(old-id)` token in the page → **403 CSRF mismatch**.

The `addToCart` function never checked `response.ok` on the fetch calls, so the 403 silently resolved, the reduce chain completed, and `window.location.href = '/cart'` fired — landing on an empty cart with no error shown.

The second attempt worked because the browser visiting `/cart` caused `getCart()` to initialize `req.session.cart`, which **modified the session** → session saved to MySQL → cookie set. On the next bundle-builder visit the cookie was present, session IDs matched, and CSRF passed.

### Fix 1 — `src/server.js` (root cause)
Changed the global template middleware that sets `res.locals.cart` to also **initialize the cart on every page request**. This ensures the session is modified (and thus saved + cookie sent) on the very first page visit — not just when /cart is viewed.

```js
// Before:
res.locals.cart = req.session.cart || { items: [], count: 0 };

// After:
if (!req.session.cart) req.session.cart = { items: [], count: 0, subtotal: 0 };
res.locals.cart = req.session.cart;
```

### Fix 2 — `views/pages/bundle-builder.ejs` (defensive)
Added `response.ok` checking to each fetch call in the `addToCart` reduce chain. HTTP 4xx/5xx responses now throw an error, which propagates to the `.catch()` block and shows an alert with the server's error message instead of silently redirecting to an empty cart.

### To undo
- **Fix 1:** Revert the two-line change in `src/server.js` back to `res.locals.cart = req.session.cart || { items: [], count: 0 };`
- **Fix 2:** Remove the `.then(resp => { if (!resp.ok) ... })` wrapper from the fetch call in `bundle-builder.ejs addToCart`

---

## Security Hardening Sprint — LOW fixes + Autocomplete sweep
**Date:** 2026-08-05
**Audit source:** `BVO_SECURITY_AUDIT.md` (LOW-1, LOW-2, LOW-4, LOW-5, LOW-7, LOW-8, LOW-9)

### LOW-1 · `res.redirect('back')` removed
**File:** `src/controllers/adminController.js:603, 609`
**Problem:** `redirect('back')` trusts the client-supplied `Referer` header — an attacker could set `Referer: https://evil.com` and redirect an admin there after bulk action.
**Fix:** Changed both `activate` and `deactivate` bulk-action redirects to the explicit safe path `/admin/products`.

---

### LOW-2 · XLSX formula injection disabled
**File:** `src/controllers/adminController.js:1259`
**Problem:** `_xlsxLib.read()` with default options parses and caches formula strings. A malicious XLSX with `=HYPERLINK(...)` or similar could exfiltrate data when the formula is later serialized.
**Fix:** Added `cellFormula: false` to the `_xlsxLib.read()` call — formulas are now stripped at parse time.

---

### LOW-4 · DB_PASS startup guard
**File:** `src/config/database.js`
**Problem:** `process.env.DB_PASS || ''` silently connected to MySQL with an empty password if the env var was missing, opening the DB to unauthenticated local connections.
**Fix:** Added `process.exit(1)` guard at module load if `DB_PASS` is absent — same pattern as `SESSION_SECRET` in `server.js`.

---

### LOW-5 · Password complexity increased
**Files:** `src/controllers/accountController.js`, `views/pages/account/register.ejs`
**Problem:** Minimum of 8 characters with no complexity requirement allows trivially brute-forced passwords.
**Fix:** Registration now requires ≥12 characters + at least one digit + at least one non-alphanumeric character. `minlength` attribute on the form input updated to 12. Error message updated accordingly.

---

### LOW-7 · Unused `csv-parse` dependency removed
**File:** `package.json`
**Problem:** `csv-parse ^5.4.0` was listed as a production dependency but had zero `require()` calls anywhere in `src/`. Dead dependencies increase attack surface and supply-chain risk.
**Fix:** Removed the dependency. Run `npm install` after deploy to clean `node_modules`.

---

### LOW-8 · Raw `err.message` no longer returned to admin browser
**File:** `src/controllers/adminController.js` (all 500-level JSON error responses)
**Problem:** Database error messages, file-system paths, and stack fragments were forwarded directly to the admin browser in JSON error bodies, leaking internal implementation details.
**Fix:** Replaced all `res.status(500).json({ ok: false, error: err.message })` and `res.json({ ok: false, error: err.message })` with `'An unexpected error occurred.'`. Full errors are still logged server-side via the existing `console.error` calls. 400-level multer/input-validation errors were left unchanged (those messages are safe and useful to the admin).

---

### LOW-9 · CHIP_SQL parameter binding documented
**File:** `src/controllers/bundleController.js:30`
**Problem:** `CHIP_SQL` contains a positional `?` placeholder for `brand`. Every query that embeds it must supply `brand` as its first bind param. This was undocumented, making refactors fragile.
**Fix:** Added explicit comment on the `CHIP_SQL` constant documenting the required parameter position.

---

### Autocomplete DevTools sweep
**Files:** `views/pages/admin/product-edit.ejs`, `views/pages/admin/category-edit.ejs`, `views/pages/admin/model-edit.ejs`
**Problem:** Browser flagged admin data-entry fields (`name`, `brand`, `color`, `material`, etc.) as missing `autocomplete` attributes. User-facing forms (login, register, checkout) already had correct `autocomplete` values.
**Fix:** Added `autocomplete="off"` to the `<form>` element of all three admin edit forms. This suppresses browser autofill on data fields where it makes no sense and clears the DevTools violation.

---

## Security Hardening Sprint — CRIT / HIGH / MED fixes
**Date:** 2026-08-05
**Audit source:** `BVO_SECURITY_AUDIT.md`

### CRIT-5 · Stored XSS in header.ejs
**File:** `views/partials/header.ejs` lines 106, 108
**Problem:** Promo bar used `<%-` (unescaped output) for `_vmp.title` and `_vmp.cta`. Any admin-entered promo text containing `<script>` would execute in every visitor's browser.
**Fix:** Changed both to `<%= %>` (HTML-escaped). Also removed `<br>` from the default fallback string since `<%=` encodes angle brackets.
**To reverse:** Change `<%= _vmp.title %>` back to `<%- _vmp.title %>` (not recommended).

---

### HIGH-1 · Full CSRF Protection
**Files:** `src/server.js`, `views/layouts/main.ejs`, `views/layouts/admin.ejs`, all form-containing view files (28 forms total)
**Problem:** No CSRF tokens anywhere — any malicious site could silently POST to authenticated routes on behalf of logged-in admins or customers.
**Fix:**
- `src/server.js`: Added token-generation middleware (after session) — generates `crypto.randomBytes(32).toString('hex')` per session, stored as `req.session.csrfToken`, exposed as `res.locals.csrfToken`.
- `src/server.js`: Added validation middleware (before routes) — rejects all non-GET/HEAD/OPTIONS requests to non-`/api/` paths if token is missing or mismatched. Returns 403 JSON for AJAX, 403 HTML error page for form POSTs.
- `/api/*` routes exempted (they use their own auth).
- `views/layouts/main.ejs` + `views/layouts/admin.ejs`: Added `<meta name="csrf-token">` tag + global `fetch` interceptor that auto-attaches `X-CSRF-Token` header to all non-GET fetch calls.
- All 28 forms: Added `<input type="hidden" name="_csrf" value="<%= csrfToken %>">`.

**Forms covered:**
`account/login`, `account/register`, `account/dashboard`, `account/favorites`, `account/orders`, `admin/login`, `checkout`, `cart` (×2), `product`, `cart-drawer` (×2), `admin/models` (×2), `admin/theme`, `admin/category-edit` (×2), `admin/bulk-edit`, `admin/product-edit` (×2), `admin/color-report` (×2), `admin/categories`, `admin/products` (×3 + delete), `admin/model-edit` (×2), `admin/orders`

**Bug fixed during implementation:** Automated regex script matched `%>` inside EJS action URLs as form-tag end, injecting the hidden input mid-attribute. Manually corrected 9 malformed injections in: `product-edit.ejs`, `models.ejs` (×2), `category-edit.ejs` (×2), `categories.ejs`, `model-edit.ejs` (×2).

**To reverse:** Remove the two middleware blocks from `server.js`. Remove `<meta name="csrf-token">` and the fetch interceptor script from both layouts. Remove `_csrf` hidden inputs from all forms.

---

### Bulk Edit Save Bug Fix
**File:** `src/controllers/adminController.js` — `productBulkEditSave()`
**Problem:** `express.urlencoded({ extended: false })` does not parse bracket-notation keys (`rows[0][price]`) into nested objects — treats them as literal string keys. `req.body.rows` was always `undefined`, so bulk edit saved 0 products every time.
**Fix:** Manually parse the flat bracket-notation keys from `req.body` using a regex: `/^rows\[(\d+)\]\[([^\]]+)\]$/`. Builds the expected `{ idx: { field: value } }` structure before the save loop.
**Root cause note:** `extended: false` was intentional — `extended: true` (qs) mangles dot-path keys in theme settings (`nav.links[0].label` collapses to a URL string). The fix is in the controller, not the body parser.

---

### HIGH-2 · Rate Limiting on Auth Routes
**File:** `src/server.js`
**Problem:** No rate limiting on login/register — brute-force attacks against customer passwords or admin panel were unrestricted.
**Fix:** Added two `express-rate-limit` limiters (package already in `package.json`):
- `authLimiter`: 10 failed attempts / 15 min per IP on `POST /account/login` and `POST /account/register`
- `adminAuthLimiter`: 5 failed attempts / 15 min per IP on `POST /admin/login`
- Both use `skipSuccessfulRequests: true` — successful logins do not count toward the limit.
- Applied as route-prefix middleware before the router mounts: `app.use('/account/login', authLimiter)` etc.

**Bug during deploy:** Duplicate `const rateLimit = require('express-rate-limit')` — package was already required at line 24. Fixed by removing the second declaration added inside the routes block.

---

### HIGH-4 · File Upload Security
**File:** `src/controllers/adminController.js` lines 16–84 + 5 middleware wrappers + `productImportMiddleware`
**Problem:** All three multer instances (`_upload`, `_docUpload`, `_videoUpload`) relied on `file.mimetype` alone for filtering — trivially spoofed by the client. No extension whitelist. `productImportMiddleware` (CSV) had no filter at all.
**Fix:**
- Added extension whitelists as `Set` constants:
  - `ALLOWED_IMAGE_EXTS`: `.jpg .jpeg .png .gif .webp`
  - `ALLOWED_DOC_EXTS`: `.pdf .doc .docx .jpg .jpeg .png`
  - `ALLOWED_VIDEO_EXTS`: `.mp4 .webm .mov`
- Updated all three `fileFilter` callbacks to check extension AND MIME type.
- Added `_imageMagicOk(file)` helper: reads first 8 bytes from disk after upload; validates against known magic byte signatures (JPEG `FF D8 FF`, PNG `89 50 4E 47…`, GIF `47 49 46 38`, WebP `52 49 46 46`). Returns `false` if extension unknown or bytes don't match.
- Added magic byte check to all 5 image upload middleware wrappers: `productAddImageMiddleware`, `uploadMiddleware`, `categoryImageAjaxMiddleware`, `categoryImageMiddleware`, `modelImageAjaxMiddleware`. If check fails, file is deleted from disk and 400 returned.
- `productImportMiddleware` (CSV): added `fileFilter` rejecting any extension other than `.csv`.

**To reverse:** Remove `ALLOWED_*_EXTS` constants, `_IMG_MAGIC` object, and `_imageMagicOk()` function. Revert the three `fileFilter` callbacks to MIME-only checks. Remove magic check calls from the 5 middleware wrappers. Remove CSV fileFilter.

---

### HIGH-5 · Clover Redirect Domain Validation
**File:** `src/controllers/checkoutController.js`
**Problem:** Server blindly redirected to whatever URL Clover's API returned in `data.href` — an open redirect if the response were ever tampered with.
**Fix:** Validate `data.href` starts with one of three known Clover domains before redirecting: `https://checkout.clover.com/`, `https://sandbox.dev.clover.com/`, `https://scl.clover.com/`. Throws an error (caught by the existing try/catch) if the domain doesn't match.
**Note:** Clover is not yet configured. This code path is unreachable until `CLOVER_API_KEY` is set in Hostinger env vars.

---

### HIGH-6 · Typesense filter_by Injection via catSlug
**File:** `src/routes/search.js` line 42
**Problem:** `req.query.category` was embedded directly into the Typesense `filter_by` string: `` `category_slug:${catSlug} && in_stock:true` ``. An attacker could inject arbitrary Typesense filter conditions via the query string.
**Fix:** Validate `catSlug` against `/^[a-z0-9-]+$/` before use. Any value that doesn't match is treated as `null` (no category filter applied). The MySQL fallback already used parameterized queries and was safe.

---

### MED-4 · syncSettings.js Wrong Data Path
**File:** `src/services/syncSettings.js` line 11
**Problem:** `path.join(__dirname, '../data/sync_settings.json')` resolves to `src/data/sync_settings.json` — one level too shallow. The `data/` directory is at the project root, not inside `src/`. `themeSettings.js` correctly uses `../../data/`.
**Fix:** Changed to `path.join(__dirname, '../../data/sync_settings.json')`.

---

### MED-5 · require() Inside Exported Function Body
**File:** `src/controllers/accountController.js` line 178 (before fix)
**Problem:** `const { bvoPool } = require('../config/database')` was inside `exports.newsletter` — called on every newsletter POST. Node.js caches `require()` calls so this is functionally harmless, but it's an anti-pattern that makes dependencies invisible and complicates static analysis.
**Fix:** Moved `const { bvoPool } = require('../config/database')` to the top of the file with the other imports. Removed the inline require from the function body.

---

### MED-6 · No Length Validation on Customer String Fields
**Files:** `src/controllers/accountController.js`, `src/controllers/checkoutController.js`
**Problem:** `first_name`, `last_name`, and `phone` from user input were passed directly to DB queries and external APIs (Clover) with no length cap. A sufficiently long string could corrupt DB column values or cause unexpected API behavior.
**Fix:**
- `accountController.js` (registration): `first_name` and `last_name` capped at 100 chars via `.trim().slice(0, 100)` before `Customer.create()` call.
- `checkoutController.js` (Clover payload): `first_name` / `last_name` capped at 100 chars, `phone` capped at 30 chars, all trimmed before the Clover API payload is built.

---

### MED-7 · megaMenuData Middleware Silently Swallows DB Errors
**File:** `src/middleware/megaMenuData.js` line 71
**Problem:** The `catch` block returned empty arrays silently — if the mega menu DB query failed repeatedly, there would be no log trace to diagnose it.
**Fix:** Changed `} catch {` to `} catch (err) {` and added `console.error('[megaMenuData] DB error:', err.message)`. The graceful degradation (empty arrays) is preserved; errors are now visible in Hostinger's Node.js log panel.

---

---

## Task #66–70 — Cart Page 500 Error Fix
**Date:** 2026-08-01

### Problem
Visiting `/cart` after adding bundle builder items showed "Something went wrong / An unexpected error occurred." Cart count badge correctly showed N items, but the cart page crashed with a 500.

### Root Cause — FormData vs urlencoded (primary bug)
`bundle-builder.ejs` `addToCart()` used `new FormData()` to POST items to `/cart/add`. `FormData` sends `Content-Type: multipart/form-data`. Express's `express.urlencoded()` middleware **only** parses `application/x-www-form-urlencoded` — it silently ignores multipart bodies. As a result:

- `req.body` was `{}` for every bundle add request
- `product_id`, `name`, `price`, `slug`, `image` were all `undefined`
- `parseFloat(undefined)` = `NaN`
- `recalc()` computed `subtotal = parseFloat(NaN.toFixed(2))` = NaN
- `JSON.stringify(NaN)` = `null` (JS spec: NaN serialises to null in JSON)
- Session stored `{ items: [{ product_id: null, price: null, ... }], subtotal: null }`
- On `/cart` GET, `cart.subtotal.toLocaleString(...)` threw `TypeError: Cannot read properties of null (reading 'toLocaleString')` → 500

The AJAX response still returned `{ ok: true, count: 1 }` (count from `recalc`), so the cart badge showed "1", masking the underlying data corruption.

### Why it wasn't caught locally
- Local test (node -e with ejs.render) proved the template was fine with valid data
- Full server test couldn't run in the sandbox (express-mysql-session not installed)
- The bug only manifested end-to-end via AJAX add → redirect to /cart

### How to detect recurrence
- Cart badge shows items but `/cart` crashes → check for null prices in session
- `console.error('[ERROR]', err.stack)` in the error handler will log the full stack to PM2 logs on Hostinger (check via Hostinger panel → Node.js → Logs)
- Look for: `TypeError: Cannot read properties of null (reading 'toLocaleString')`

### How to unwind
If session data is poisoned (nulls in cart items), users need to clear their cart. There's no admin purge UI. Options:
1. User clears browser cookies/session (easiest)
2. Admin can run: `DELETE FROM sessions WHERE data LIKE '%"price":null%';` in phpMyAdmin
3. The defensive guards added in this fix (`parseFloat(x)||0`) mean poisoned sessions now render correctly with $0.00 rather than crashing

### Changes Made

**`views/pages/bundle-builder.ejs`** (primary fix)
- `addToCart()`: changed `new FormData()` → `new URLSearchParams()`
- Added explicit `Content-Type: application/x-www-form-urlencoded` header to the fetch call
- Added explanatory comment warning about the multipart/urlencoded distinction
- `URLSearchParams` serialises identically to HTML form POST bodies, so all existing urlencoded middleware parses it correctly

**`src/controllers/cartController.js`** (defensive hardening)
- `recalc()`: changed bare `i.price` → `(parseFloat(i.price) || 0)` in the reduce so NaN can never propagate to `subtotal`
- `add()`: added guard block at top — if `product_id` is missing (body parse failure), return 400 JSON for AJAX or redirect for form POSTs rather than storing garbage
- `add()`: changed `parseFloat(price)` → `parseFloat(price) || 0` so pricef is always a valid number
- `add()`: changed `slug, name` → `slug: slug || '', name: name || ''` so string fields are always strings

**`views/pages/cart.ejs`** (defensive rendering)
- `item.price.toLocaleString(...)` → `(parseFloat(item.price)||0).toLocaleString(...)` (line 38)
- `item.qty * item.price` → `item.qty * (parseFloat(item.price)||0)` (line 59)
- `cart.subtotal.toLocaleString(...)` → `(parseFloat(cart.subtotal)||0).toLocaleString(...)` (lines 71, 79, both uses)
- These guards ensure old poisoned sessions render $0.00 rather than crashing

**`views/partials/cart-drawer.ejs`** (2 separate bugs fixed)
- `_total`: changed `parseFloat(_cartItems.total || 0)` → `parseFloat(_cartItems.subtotal || _cartItems.total || 0)` — cart uses `subtotal` not `total`; drawer was always showing $0.00 in footer
- `item.productId` (camelCase) → `item.product_id` (snake_case) in 4 places: hidden input `name="product_id"`, hidden `value=`, and 2 `data-id=` attributes on qty buttons — cart items are stored with snake_case key so camelCase was always undefined

### Future Notes
- Never use `new FormData()` for AJAX POSTs to Express unless you add `multer` middleware to that route. Use `URLSearchParams` or `JSON.stringify` with `Content-Type: application/json` instead.
- The cart drawer qty +/- buttons use `type="button"` with `data-action` attributes — they don't submit the form directly. There must be JS in site.js listening for those (or it needs to be added) for qty changes in the drawer to work.
- `/checkout` route does not exist yet — "Proceed to Checkout" link currently hits the 404 handler.

---

## Task #65 — Stone Material Swatches (Bundle Builder + Tops Collection Sidebar)
**Date:** 2026-08-01

### Problem
- Bundle builder Step 2 (stone tops) showed no material swatches because all 144 top SKUs have `color=NULL` and `model=NULL` — the existing swatch renderer relied on `sku.color`, which is always null for tops.
- `/collections/bathroom-vanity-tops` sidebar had no material filter; shoppers could only browse by width or price.

### Root Cause
Stone tops are a homogeneous category — one SKU per material per size, no colour variants. The existing "finish swatch" system groups by `products.color`, which is unused for stone. A different swatch mechanism is needed: one swatch per unique material, clicking jumps to that top.

### Matching Strategy — Name Keyword Overlap
JM ships "Stone Sample - <Material>" products (`category_id=10`) with photo swatches. To connect tops to samples:
1. Extract material from top name via regex: `/,\s*\d+(?:\.\d+)?\s*CM\s+(.+?)\s+w\/\s*Sink/i` → "Carrara White Marble"
2. Strip "Stone Sample - " prefix from sample name
3. Score overlap by counting words > 3 chars that appear in both strings
4. Best-score sample's image becomes `stone_image` on the top row
5. Unmatched tops get `stone_image: null` → grey `#C9B89A` fallback swatch

New fields added to top rows at server-render time: `stone_material`, `stone_image`.

### Changes Made

**`src/controllers/bundleController.js`**
- Added `getStoneSamples()` — queries `category_id=10`, `name LIKE 'Stone Sample -%'`, brand=JM
- Added `extractTopMaterial(topName)` — regex extract between ", N CM " and " w/ Sink"
- Added `wordOverlapScore(a, b)` — counts overlapping words > 3 chars
- Added `enrichTopsWithMaterial(topRows, sampleRows)` — attaches `stone_material` + `stone_image` to each top row
- `getBundleBuilder()`: now fetches stone samples in parallel (`Promise.all`), calls `enrichTopsWithMaterial` before `groupByModel`

**`views/pages/bundle-builder.ejs`**
- Added `topMatSwatchHtml(material, imgUrl, topIdx, isActive)` — renders `<button class="bb-swatch bb-swatch--topmat">` with `data-top-idx`; uses sample image background or grey fallback
- Added `renderTopMatSwatches()` — calls `activeTops()`, deduplicates by `stone_material`, renders one swatch per unique material at its first `activeTops()` index; also updates `bb-finish-top` span with current material name
- Modified `renderViewer(step)` swatch block: branches on `step === 'top'` → calls `renderTopMatSwatches()` instead of standard colour-swatch loop
- Added `pickTopMat(topIdx)` — sets `gIdx.top = topIdx` and re-renders Step 2
- `onPageClick` handler: `.bb-swatch--topmat` match added BEFORE `.bb-swatch[data-step]` check to avoid interference
- `unlockTopStep()`: picker label changed from `"Finish"` → `"Stone Material"` for tops card

**`src/controllers/collectionsController.js`**
- For `category.id === 7` (tops): reads `req.query.countertop_material`, injects into `attrFilters['countertop_material']` so `Product.findByCategory()` applies it as an EAV EXISTS subquery (no changes to Product.js needed)
- Fetches stone samples for sidebar swatch display; builds `stoneMaterialSwatches` array: `[{ material, imgUrl }]`
- Passes `stoneMaterialSwatches` + `stoneMaterialActive` to template render call

**`views/pages/collection.ejs`**
- Added "Stone Material" filter group before Price Range, gated on `category.id === 7`
- Renders `.stone-mat-grid` (2-column CSS grid) of `.stone-mat-sw` buttons with `data-material`, `title`, and `style="background-image:..."` (or grey fallback)
- Active material hidden inputs preserve selection when other filters fire `form.submit()`
- Hover tooltip via CSS `::after` with `content: attr(title)` — no extra markup needed

**`public/js/site.js`**
- Added IIFE stone material swatch handler (mirrors colour filter IIFE pattern)
- Reads `window.location.search` → URLSearchParams → `getAll('countertop_material')`
- Toggle logic: clicking active swatch removes it; clicking inactive appends it
- Calls `navigate(materials)` which rebuilds URL, resets `page=`, navigates

**`public/css/site2.css`**
- `.bb-swatch--topmat` — CSS tooltip via `::after` + `content:attr(title)`; inherits size/border/active from `.bb-swatch`
- `.stone-mat-grid` — `grid-template-columns: repeat(2, 1fr); gap: .5rem`
- `.stone-mat-sw` — square (aspect-ratio: 1, max-width: 52px), rounded, `background-size:cover`; hover scale + border darken; active amber border + outline
- `.stone-mat-sw::after` — same tooltip pattern as bundle builder

### Key Design Decisions
- **No `attribute_definitions` DB row needed** for `countertop_material` — the controller injects it directly into `attrFilters` for category 7. `Product.findByCategory()` handles arbitrary EAV keys.
- **"Stone Material" label** used throughout (bundle builder Step 2 picker + sidebar group header) instead of "Finish" — per user direction 2026-08-01.
- **Composite tops excluded** from both surfaces — `SLUG_DEFAULT_PRODUCT_TYPES` gates `/collections/bathroom-vanity-tops` to `product_type = 'Stone Top'` only (Task #60). Composite tops appear only in combo product displays.
- **Grey fallback** `#C9B89A` used when no stone sample image matches a top; no separate "Other" grouping.

### EAV Filter Flow (countertop_material)
```
URL: ?countertop_material=Carrara+White+Marble
→ collectionsController: attrFilters['countertop_material'] = ['Carrara White Marble']
→ mergedAttrFilters includes it
→ Product.findByCategory() adds: AND EXISTS (
    SELECT 1 FROM product_attribute_values
    WHERE product_id = p.id
      AND attr_key   = 'countertop_material'
      AND value_text IN ('Carrara White Marble')
  )
```

### Future Notes
- If new stone materials are added via JM feed re-import, their "Stone Sample -" products auto-appear in the sidebar with no code changes.
- The word-overlap matching is case-insensitive and ignores short words (≤3 chars). If a material name has very short words only, it falls back to grey swatch.
- Multi-select is supported (clicking multiple swatches adds multiple `countertop_material` params).

---

---

## Scope — Universal Swatch & Chip Layout (Rule 13)
**Date:** 2026-07-21

### Summary
Established a universal, locked-in layout standard for size chips and color swatches across ALL card types on the site. This resolved a series of card-by-card discrepancies that accumulated across sessions.

### Changes Made

**`public/css/site2.css`** (at v13 after all changes):
- Labels: `.model-card-swatches-label` / `.model-card-sizes-label` — `font-size: .68rem`, `font-weight: 600`, `min-width: 5rem`, `color: #9CA3AF`, `text-transform: uppercase`
- Swatches row: `.model-card-swatches` — `gap: .35rem`, `margin-bottom: .5rem`
- Swatch shift: `.model-card-swatches .model-card-swatch:first-of-type` — `margin-left: -.5rem`
- Sizes row: `.model-card-sizes-row` — `gap: .35rem`, `margin-bottom: .5rem`
- Chip container shift: `.model-card-size-chips` — `margin-left: -.55rem`
- Chip button: `.model-card-size-btn` — `padding: .13rem`, `font-size: .68rem`, `font-weight: 600`, `border-radius: 3px`

**`views/pages/collection.ejs`:**
- Removed `"` from all size chip button visible text (model-group cards + product cards)
- Restored `FINISHES:` / `SIZES:` labels on all card types
- Removed 5-chip cap (+N overflow) — all sizes now shown
- Model-group chip template updated to use `sz.key` / `sz.label` (bucketed objects from SIZE_BUCKETS)

**`views/pages/index.ejs`:**
- Removed `"` from all size chip button visible text (carousel + featured product cards)
- Restored `FINISHES:` / `SIZES:` labels
- Removed 5-chip cap (+N overflow)

**`src/controllers/collectionsController.js`:**
- Applied SIZE_BUCKETS bucketing to model-group `m.sizes` (was raw numbers; now `{label, key}` objects)
- Fixed model-group filter options query: added `AND p.category_id = ?` scope
- Fixed model-group main WHERE: added `AND p.category_id = ?` scope

### Permanent Rule
See **Rule 13** in `BVO_AUDIT_BRIEF.md` for the canonical values and violation checklist.

---

## Scope 1 — Bug 3: Listing Grid Mobile Breakpoint + Pagination Fix
**Commit:** `7f292fb` — *"Bug 3: fix listing-grid mobile breakpoint + increase PER_PAGE to 24"*

### Problem
- On phones (≤480px), product cards in collection pages (e.g. `/collections/bathroom-vanities`) were showing 1 per row at full width, stretching the card layout.
- Pagination was 354 pages for 4,237 JM products — far too many.

### Changes
**`public/css/site.css`** — Added `listing-grid` to the existing `@media (max-width: 480px)` block:
```css
@media (max-width: 480px) {
  .category-grid { grid-template-columns: 1fr; }
  .product-grid  { grid-template-columns: 1fr; }
  .listing-grid  { grid-template-columns: 1fr; }   ← ADDED
  .value-bar     { grid-template-columns: 1fr; }
  .trust-band    { grid-template-columns: 1fr; }
  .footer-grid   { grid-template-columns: 1fr; }
  .parallax-title { font-size: 2rem; }
}
```

**`src/models/Product.js` line 5:**
```js
// BEFORE:
const PER_PAGE = 12;
// AFTER:
const PER_PAGE = 24;
```
→ Reduces pagination from 354 pages to ~177 pages for 4,237 JM products.

### To Reverse
- Revert `PER_PAGE` back to `12` in `src/models/Product.js`
- Remove the `.listing-grid { grid-template-columns: 1fr; }` line from the `@media (max-width: 480px)` block in `site.css`

---

## Scope 2 — Mobile Layout: Carousel, Filter Drawer, Related Products Grid
**Commit:** `fb1159b` — *"Mobile layout: responsive carousel, filter drawer, fix related products grid"*

### Problem
Three separate mobile layout issues observed in phone screenshots:
1. Related products section on product detail page always showed 4 columns on mobile (hardcoded inline style overriding all CSS media queries)
2. Homepage featured-models carousel showed 4 tiny cards on phone (~57px each), text completely clipped
3. Filter sidebar stacked above products on mobile, pushing all products far down the page

### Changes

**`views/pages/product.ejs` line 324** — Removed hardcoded inline style:
```html
<!-- BEFORE -->
<div class="product-grid" style="grid-template-columns:repeat(4,1fr)">
<!-- AFTER -->
<div class="product-grid">
```
→ Allows existing CSS breakpoints to work: 4 cols desktop, 3 at ≤1100px, 2 at ≤860px, 1 at ≤480px.

**`public/js/site.js`** — Made carousel `VISIBLE` responsive (was hardcoded `var VISIBLE = 4`):
```js
// BEFORE:
var VISIBLE = 4;
var GAP = 20;
function sizeCards() {
  var trackW = track.offsetWidth;
  if (!trackW) return;
  var cardW = Math.floor((trackW - (VISIBLE - 1) * GAP) / VISIBLE);

// AFTER:
var GAP = 20;
function sizeCards() {
  var trackW = track.offsetWidth;
  if (!trackW) return;
  var vw = window.innerWidth;
  var VISIBLE = vw < 520 ? 1.2 : vw < 768 ? 2 : 4;
  var cardW = Math.floor((trackW - (VISIBLE - 1) * GAP) / VISIBLE);
```
→ 4 cards on desktop, 2 on tablet, 1.2 on phone (full card + peek of next).

**`views/pages/collection.ejs`** — Added filter overlay div, close button, and mobile "Filters" toggle button:
```html
<!-- overlay (before .listing-layout) -->
<div class="filter-overlay" id="filterOverlay" aria-hidden="true"></div>

<!-- close button (inside .filter-header) -->
<button type="button" class="filter-close-btn" id="filterCloseBtn" aria-label="Close filters">
  <svg viewBox="0 0 24 24" width="18" height="18" ...><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
</button>

<!-- mobile toggle button (first element in .listing-toolbar) -->
<button type="button" class="mobile-filter-btn" id="mobileFilterBtn" aria-label="Open filters">
  <svg ...>...</svg>
  Filters<% if (hasActiveFilters) { %> <span class="mobile-filter-dot">●</span><% } %>
</button>
```

**`public/css/site.css`** — Appended mobile filter drawer CSS (now in site2.css after Scope 3 split):
```css
.mobile-filter-btn, .filter-close-btn, .filter-overlay { display: none; }

@media (max-width: 720px) {
  .filter-panel {
    position: fixed !important;
    top: 0; left: 0;
    width: 82%; max-width: 300px; height: 100%;
    transform: translateX(-110%);
    transition: transform .28s ease;
    z-index: 600;
    overflow-y: auto;
    border-radius: 0;
    box-shadow: 4px 0 24px rgba(24,40,64,.18);
    padding: 20px;
  }
  .filter-panel.is-open { transform: translateX(0); }
  .filter-overlay { display: block; position: fixed; inset: 0; background: rgba(24,40,64,.45); z-index: 599; opacity: 0; pointer-events: none; transition: opacity .28s ease; }
  .filter-overlay.is-open { opacity: 1; pointer-events: auto; }
  .mobile-filter-btn { display: inline-flex; ... }
  .filter-close-btn { display: inline-flex; ... }
}
```

**`public/js/site.js`** — Appended mobile filter drawer IIFE at end of file:
```js
(function () {
  var panel   = document.querySelector('.filter-panel');
  var openBtn = document.getElementById('mobileFilterBtn');
  var closeBtn = document.getElementById('filterCloseBtn');
  var overlay  = document.getElementById('filterOverlay');
  if (!panel || !openBtn) return;
  function openDrawer()  { panel.classList.add('is-open'); if (overlay) overlay.classList.add('is-open'); document.body.style.overflow = 'hidden'; }
  function closeDrawer() { panel.classList.remove('is-open'); if (overlay) overlay.classList.remove('is-open'); document.body.style.overflow = ''; }
  openBtn.addEventListener('click', openDrawer);
  if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
  if (overlay)  overlay.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
})();
```

### To Reverse
- `product.ejs` line 324: restore `style="grid-template-columns:repeat(4,1fr)"` on the `.product-grid` div
- `site.js`: restore `var VISIBLE = 4;` as outer constant; remove `var vw = ...` and `var VISIBLE = ...` inside `sizeCards()`
- `collection.ejs`: remove the `filter-overlay` div, `filter-close-btn` button, and `mobile-filter-btn` button
- `site.css` / `site2.css`: remove the mobile filter drawer CSS block
- `site.js`: remove the mobile filter drawer IIFE at the end of the file

---

## Scope 3 — CSS Split: Bypass Hostinger 80KB CDN File Size Limit
**Commit:** *(pending push)* — *"fix: split site.css → site.css + site2.css to bypass Hostinger 80KB CDN limit"*

### Problem Discovered
The Hostinger CDN was silently truncating `public/css/site.css` at approximately **79,600 bytes**. The local file grew to **105,333 bytes** (2,706 lines) over the course of development. Everything past byte 79,600 — approximately line 1,689 onwards — was never served to browsers. This meant the following CSS sections were **completely invisible to the live site**:
- Newsletter section
- Testimonials section  
- Cart drawer
- Cart count badge
- Related products
- Trust band
- Model card swatches (`.model-card-swatches`, `.model-card-swatch`, `.model-card-sizes-row`)
- Favorites / heart button
- **Mobile filter drawer** (added in Scope 2)
- Various responsive breakpoints

This was the root cause of Scope 1 and Scope 2 fixes "not working" after deployment — the CSS was never reaching the browser.

### Changes

**`public/css/site.css`** — Trimmed to lines 1–1688 (77,540 bytes). Ends just before the NEWSLETTER section.

**`public/css/site2.css`** *(new file)* — Lines 1689–2706 of the original site.css (27,793 bytes). Contains:
- NEWSLETTER section
- TESTIMONIALS section
- CART DRAWER
- Cart count badge
- Related products
- Trust band
- Model card swatches + sizes
- Favorites / heart button styles
- Mobile filter drawer CSS (from Scope 2)

**`views/layouts/main.ejs`** — Added second stylesheet link:
```html
<!-- BEFORE -->
<!-- Site CSS -->
<link rel="stylesheet" href="/css/site.css">

<!-- AFTER -->
<!-- Site CSS (split to stay under CDN 80KB file-size limit) -->
<link rel="stylesheet" href="/css/site.css">
<link rel="stylesheet" href="/css/site2.css">
```

### To Reverse
- Concatenate `site.css` + `site2.css` back into a single `site.css`: `cat site.css site2.css > site_full.css && mv site_full.css site.css`
- Delete `site2.css`
- Remove the `site2.css` link from `main.ejs`
- Note: the combined file will exceed the ~79KB CDN limit and the problem will return unless the Hostinger CDN limit is raised or the CSS is minified

### Long-term Recommendation
If the CSS continues to grow, consider one of:
1. **Minify CSS** at deploy time (e.g. `cssnano` or `cleancss`) — a minified version of this file would be ~45–55KB, well under any limit
2. **Raise Hostinger's limit** — check nginx config or CDN settings for `client_max_body_size` / file-size caps
3. **Create a `site3.css`** if/when `site2.css` approaches 79KB

---

## Feature: James Martin Bundle Builder — `/bundle-builder`
**Commits:** `(bundleController)` → `a3ed0a9` (model-viewer redesign)
**Last updated:** 2026-07-30
**Rollback:** `git reset --hard 9d30d47` removes the entire feature (all 4 files)

---

### 1. Purpose

A dedicated page at `/bundle-builder` that lets shoppers assemble a James Martin bathroom set (cabinet + top + optional mirror + optional faucet) and earn a tiered discount — 5% for cabinet+top, 10% if they add a mirror, 15% when faucet is available. Each item is added to the cart individually at the discounted price so standard cart/checkout logic is unchanged.

---

### 2. Files Involved

| File | Role |
|---|---|
| `src/controllers/bundleController.js` | Fetches all JM SKUs for each step, groups by model, passes to view |
| `src/routes/bundle.js` | Registers `GET /bundle-builder` → bundleController.getBundleBuilder |
| `src/server.js` | Mounts bundle router: `app.use('/', bundleRouter)` |
| `views/pages/bundle-builder.ejs` | Full page template + inline client-side JS state machine |
| `public/css/site2.css` | All `.bb-*` styles (lines after the BUNDLE BUILDER comment header) |
| `views/layouts/main.ejs` | CSS version bump (currently `?v=31`) |

---

### 3. Database Layer — bundleController.js

#### Brand constant
```js
const JM_BRAND = 'James Martin Vanities';
// NOTE: never abbreviate to 'James Martin' — that matches zero rows
```

#### CHIP_SQL — color chip photo subquery
Each SKU row includes a `chip_image` column, fetched from the Sample products JM provides:

```sql
(SELECT pi2.url FROM product_images pi2
 INNER JOIN products s ON s.id = pi2.product_id
 WHERE s.brand       = ?          -- param 1: JM_BRAND
   AND s.model       = p.model    -- same collection name
   AND s.color       = p.color    -- same finish/color
   AND s.category_id = 10         -- category_id=10 = Sample products
 ORDER BY pi2.sort_order ASC, pi2.id ASC LIMIT 1) AS chip_image
```

**Key assumption:** JM Sample products (category_id=10, product_type='Sample') are the swatch/chip images JM bundles with every collection. They are matched by exact `brand + model + color` string. If color naming drifts between the regular product catalog and Sample products (e.g. "White" vs "White Glossy"), `chip_image` will return NULL and the swatch falls back to `FAMILY_HEX[color_family]` hex color.

#### IMG_SQL — primary product image
```sql
COALESCE(
  (SELECT pi.url FROM product_images pi
   WHERE pi.product_id = p.id
   ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1),
  p.primary_image_url
) AS primary_image
```
No bind params — scoped to the product itself via `p.id`.

#### Parameter count per query
Each query has exactly **2 bind params**: `[JM_BRAND, JM_BRAND]`.
- CHIP_SQL: 1 `?` (s.brand = ?)
- Main WHERE: 1 `?` (p.brand = ?)
- IMG_SQL: 0 `?` (no outer bind)

**Bug fixed in commit a3ed0a9:** original code passed `[JM_BRAND, JM_BRAND, JM_BRAND]` (3 params) — MySQL would throw "Parameter count mismatch". Now correctly `[JM_BRAND, JM_BRAND]`.

#### Three queries

**Step 1 — Cabinets:**
```sql
WHERE p.brand        = ?
  AND c.slug         = 'vanities'
  AND p.product_type = 'Cabinet Only'
  AND p.is_active    = 1
ORDER BY p.model ASC, p.width_in ASC, p.price ASC
```
`product_type = 'Cabinet Only'` mirrors exactly what the megamenu "Cabinet Only" link sends (`?type=Cabinet+Only`). The collectionsController maps `req.query.type` → `p.product_type` in a WHERE clause.

**Step 2 — Tops:**
```sql
WHERE p.brand      = ?
  AND c.slug       = 'vanity-tops'
  AND p.is_active  = 1
  AND (
    p.name         LIKE '%Quartz%'
    OR p.name      LIKE '%Marble%'
    OR p.product_type LIKE '%Quartz%'
    OR p.product_type LIKE '%Marble%'
  )
ORDER BY p.model ASC, p.width_in ASC, p.price ASC
```
**Assumption:** We only offer quartz/marble tops in the bundle. The LIKE filter is intentionally broad — it catches both product name and product_type. If JM introduces tops with different material names (e.g. "Granite"), this query will silently exclude them. **TODO: revisit once we verify all JM top product_type values in the DB.**

Width filtering for tops happens **client-side**, not in SQL — all tops are fetched up front, then the JS `activeTops()` function filters `TOP_MODELS` to only include models that have a SKU matching the selected cabinet's `width_in`. This avoids an extra round-trip when the cabinet selection changes.

**Step 3 — Mirrors:**
```sql
WHERE p.brand         = ?
  AND (c.slug = 'accessories' OR c.slug = 'mirrors')
  AND p.product_type  LIKE '%Mirror%'
  AND p.is_active     = 1
ORDER BY p.model ASC, p.width_in ASC, p.price ASC
```
**Assumption:** Mirrors live in either `accessories` or `mirrors` category slugs. If the import puts them elsewhere, this returns zero results. Verify with `SELECT DISTINCT c.slug FROM products p JOIN categories c ON c.id=p.category_id WHERE p.brand='James Martin Vanities' AND p.product_type LIKE '%Mirror%'`.

#### groupByModel(rows)
Converts a flat array of SKU rows into an array of `{ model, skus[] }` objects, sorted alphabetically by model name:
```js
[
  { model: 'Brookfield', skus: [{ id, slug, name, model, price, width_in, color, color_family, primary_image, chip_image }, ...] },
  { model: 'Hudson',     skus: [...] },
  ...
]
```
The `model` column in the DB = JM's "Collection Name" (e.g. "Hudson", "Brookfield", "De Soto"). Models with NULL model are grouped under key `'Other'`.

#### View render call
```js
res.render('pages/bundle-builder', {
  cabinetModels: groupByModel(cabinets),   // array of { model, skus[] }
  topModels:     groupByModel(tops),       // same shape
  mirrorModels:  groupByModel(mirrors),    // same shape
  familyHex:     FAMILY_HEX,              // { white: '#f5f5f3', cream: '#e8d9b8', ... }
});
```

`FAMILY_HEX` is built from `src/config/colorFamilies.js` FAMILIES array. Each key maps to a hex color used as swatch background fallback when `chip_image` is NULL. Also adds `key + '_border'` entry for border color (currently same as fill for most families).

---

### 4. EJS Template — bundle-builder.ejs

The template does **no server-side rendering of product state** beyond injecting the three `*Models` arrays and `familyHex` as JSON into JS constants. All display logic is client-side.

```html
<script>
var CABINET_MODELS = <%- JSON.stringify(cabinetModels) %>;
var TOP_MODELS     = <%- JSON.stringify(topModels) %>;
var MIRROR_MODELS  = <%- JSON.stringify(mirrorModels) %>;
var FAMILY_HEX     = <%- JSON.stringify(familyHex) %>;
</script>
```

**Breadcrumb:** Uses `<div class="breadcrumb">` (not `<nav>`), matching the pattern in `collection.ejs`. Site.css already styles `.breadcrumb` at `.78rem` / `var(--muted)` color.

**Tier bar:** 3 entries only — "Vanity + Top = 5%", "+ Mirror = 10%", "+ Faucet = 15%". No "0% Vanity only" entry. Active tier highlighted by JS `updateSummary()` toggling `.is-active`.

**Step sections:** Each step has an identical HTML skeleton:
- `.bb-step-hd` — number circle, title/meta text, `‹ N/M ›` navigator (`#bb-vnav-*`), selected badge (`#bb-badge-*`)
- `.bb-mcard` — 2-column grid (`.bb-mcard-img-col` + `.bb-mcard-info`)

Step 2 (Top) starts with `.bb-step--locked` class and a lock message inside `.bb-mcard` instead of the card columns. The card columns are injected by JS `unlockTopStep()` when a cabinet is selected.

**Heart button:** Uses `.heart-btn` class with `data-product-id` and `data-product-slug` attributes. Site.js handles this globally via event delegation at `POST /account/favorites/toggle`. The bundle builder does not need any special heart logic — it just keeps the attributes updated as the displayed SKU changes.

**Size chips:** Use `.model-card-size-btn` class (same as `collection.ejs`) with `data-step` and `data-size` (float) attributes. The `is-active` class is toggled by `pickSize()`.

**Finish swatches:** `.bb-swatch` buttons with `data-step` and `data-color` attributes. Background is either `background-image: url(chip_image)` (JM sample photo) or `background-color: hex` fallback. `title` attribute = color name (shown on browser hover). `is-active` class toggled by `pickColor()`.

---

### 5. Client-Side State Machine

#### Global variables
```js
// Which model index is visible per step (0-based)
var gIdx   = { cabinet: 0, top: 0, mirror: 0 };

// Currently selected size filter per step (null = show all)
// Size persists when navigating between models
var gSize  = { cabinet: null, mirror: null };
// NOTE: top step has no size picker — width is locked to cabinet

// Currently selected color per step (null = show cheapest/first available)
// Color resets when navigating to a different model
var gColor = { cabinet: null, top: null, mirror: null };

// Confirmed selections (the SKU objects the shopper has clicked "Select" on)
var state  = { cabinet: null, top: null, mirror: null };
```

#### Key functions and their responsibilities

**`getModels(step)`** — Returns the right models array for a step. For 'top', returns `activeTops()` (width-filtered) instead of raw `TOP_MODELS`.

**`activeTops()`** — Filters `TOP_MODELS` to only include models that have at least one SKU matching `state.cabinet.width_in`. If no cabinet is selected yet, returns all `TOP_MODELS`. This is the mechanism that makes the top step only show compatible tops.

**`getSizeFilteredSkus(step, model)`** — Returns the SKUs for a model filtered by `gSize[step]`. For 'top', always returns all model.skus (no size filter). If the size filter would result in 0 SKUs (e.g. the user picked 36" but this model only comes in 30" and 48"), falls back to all SKUs — this prevents blank cards when navigating to a model that doesn't carry the selected size.

**`getDisplaySku(step, model)`** — The single SKU whose image/name/price is displayed. Tries to match `gColor[step]` within the size-filtered SKUs. If no color match, returns the first SKU. This is the "currently displayed product" — not necessarily the selected one.

**`renderViewer(step)`** — Full re-render of a step's card. Called after model navigation, size chip picks, and step init. Rebuilds image, name, price, size chips, swatches, select button state, nav counter.

**`updateCard(step, displaySku)`** — Lightweight update (image/name/price/finish label/view link/heart) after a swatch pick, without rebuilding the chip/swatch HTML. Avoids flicker.

**`navModel(step, dir)`** — Advances `gIdx[step]` by +1 or -1, resets `gColor[step]` to null (new model = new color context), calls `renderViewer()`.

**`pickSize(step, size)`** — Toggles `gSize[step]` (clicking active chip de-selects it). Resets `gColor[step]`. Calls `renderViewer()`.

**`pickColor(step, color)`** — Toggles `gColor[step]`. Updates swatch `.is-active` classes in-place. Calls `updateCard()` for a lightweight image/price swap.

**`selectProduct(step)`** — If the displayed SKU is already `state[step]`, clears it (deselect). Otherwise sets `state[step]` to the displayed SKU. If step is 'cabinet' and we're clearing, also calls `lockTopStep()`. If step is 'cabinet' and we're selecting, calls `unlockTopStep()`. Always calls `updateBadge()`, `renderViewer()`, `updateSummary()`.

**`lockTopStep()`** — Clears `state.top`, resets top viewer indices, replaces `.bb-mcard-top` innerHTML with lock message, disables nav buttons, re-adds `.bb-step--locked` to step section.

**`unlockTopStep()`** — Removes `.bb-step--locked`, rebuilds `.bb-mcard-top` innerHTML with full card columns (including all the element IDs the rest of the JS expects), then calls `renderViewer('top')`. Because the top step starts locked, these elements don't exist in the initial HTML — they are injected here.

**`updateBadge(step)`** — Shows/hides the green "Selected ✓ [name]" badge in the step header based on `state[step]`.

**`updateSummary()`** — Rebuilds the sticky summary bar:
  1. Determines `itemCount()` (0–3, faucet always 0 for now)
  2. Looks up `discount()` from `TIERS` array
  3. Highlights the active `.bb-tier`
  4. Updates the badge text and `.has-discount` class
  5. Calculates `orig` total and `final` total with discount applied
  6. Rebuilds each summary row with per-item discounted price + strikethrough original
  7. Enables/disables the "Add Bundle to Cart" button (enabled once cabinet is selected)

**`addToCart()`** — Posts each selected item to `POST /cart/add` in parallel using `Promise.all`. Each POST includes:
  - `product_id`, `slug`, `name`, `image` — standard cart fields
  - `price` — the **discounted** unit price (original × (1 - disc/100)), 2 decimal places
  - `original_price` — unmodified price (for strikethrough in cart)
  - `bundle_discount_pct` — the percentage (5, 10, or 15)
  - `qty: 1`

On success, redirects to `/cart`. On failure, re-enables the button and alerts.

**`onPageClick(e)` (event delegation)** — Single global click handler for all interactive elements. Uses `closest()` to identify:
  - `[id^="bb-prev-"]` / `[id^="bb-next-"]` → `navModel()`
  - `.model-card-size-btn[data-step]` → `pickSize()`
  - `.bb-swatch[data-step]` → `pickColor()`
  - `[id^="bb-select-"]` → `selectProduct()`
  - `#bb-add-cart` → `addToCart()`

Heart buttons (`.heart-btn`) are handled by site.js globally — no special handler needed.

---

### 6. Discount Tiers

```js
var TIERS = [0, 0, 5, 10, 15];
//            ^  ^  ^   ^   ^
//            |  |  |   |   └── 4 items (cab+top+mirror+faucet) = 15%
//            |  |  |   └────── 3 items (cab+top+mirror) = 10%
//            |  |  └────────── 2 items (cab+top) = 5%
//            |  └───────────── 1 item (cabinet only) = 0%
//            └──────────────── 0 items = 0%
```

`discount()` = `TIERS[Math.min(itemCount(), 4)]`. Faucet is "coming soon" so `itemCount()` maxes at 3 for now → max live discount is 10%. When faucet is added, simply increment the counter logic; the TIERS array already has 15% at index 4.

---

### 7. CSS — site2.css `.bb-*` Block

The entire bundle builder CSS lives in one contiguous block in `site2.css`, starting at the `BUNDLE BUILDER` comment. The `.bt-*` bundle teaser section (homepage cards) immediately follows and must **not** be touched when editing bundle builder CSS.

**Key classes:**
- `.bb-wrap` — max-width 1280px page wrapper
- `.bb-hero` — centered hero with eyebrow/title/subtitle/tier bar
- `.bb-tiers` / `.bb-tier` / `.bb-tier-label` / `.bb-tier-pct` / `.bb-tier-arrow` — discount bar
- `.bb-steps` / `.bb-step` / `.bb-step--locked` / `.bb-step--coming-soon` — step containers
- `.bb-step-hd` / `.bb-step-num` / `.bb-step-title` / `.bb-step-meta` — step header
- `.bb-vnav` / `.bb-vnav-btn` / `.bb-vnav-count` — ‹ N/M › navigator
- `.bb-sel-badge` — green "Selected ✓" chip in step header
- `.bb-mcard` — 2-column grid (image | controls), collapses to 1-col at ≤820px
- `.bb-mcard-img-col` — image box with `aspect-ratio: 4/3`, `object-fit: contain`
- `.bb-mcard-img-col .heart-btn` — overlaid absolute heart button (top-right of image)
- `.bb-mcard-info` — flex column of controls
- `.bb-mcard-collection` / `.bb-mcard-name` / `.bb-mcard-price` — product identity
- `.bb-picker-row` / `.bb-picker-lbl` — label + control row layout
- `.bb-size-chips` — wrapping flex for `.model-card-size-btn` chips (reuses collection page class)
- `.bb-swatches-wrap` / `.bb-swatches` / `.bb-swatch` — swatch circles (26px, chip photo or hex)
- `.bb-finish-name` — italic color name that updates next to swatches
- `.bb-view-link` — subtle "View product page ›" text link
- `.bb-select-btn` — full-width Select button; `.is-selected` = green "Selected ✓"
- `.bb-locked-msg` — centered lock icon + text when step is disabled
- `.bb-coming-soon-card` — dashed border card for Step 4 (Faucet)
- `.bb-summary` — sticky bottom bar
- `.bb-sum-*` — summary row/cell classes
- `.bb-cart-btn` / `.bb-cart-note` — Add to Cart button + disclaimer

---

### 8. Key Assumptions & Potential Failure Points

| Assumption | Risk | How to detect |
|---|---|---|
| `product_type = 'Cabinet Only'` matches all JM vanity cabinet SKUs | If importer uses a different value, Step 1 returns zero products | `SELECT DISTINCT product_type FROM products WHERE brand='James Martin Vanities' AND category_id IN (SELECT id FROM categories WHERE slug='bathroom-vanities')` |
| Tops live in `c.slug = 'vanity-tops'` | If importeer maps to different slug, Step 2 empty | `SELECT DISTINCT c.slug FROM products p JOIN categories c ON c.id=p.category_id WHERE p.brand='James Martin Vanities' AND p.product_type LIKE '%Quartz%'` |
| Mirrors in `c.slug = 'accessories'` OR `'mirrors'` | Wrong slug → Step 3 empty | `SELECT DISTINCT c.slug, p.product_type FROM products p JOIN categories c ON c.id=p.category_id WHERE p.brand='James Martin Vanities' AND p.product_type LIKE '%Mirror%'` |
| JM Sample products at `category_id = 10` | category_id might differ; chip_image NULLs everywhere | `SELECT id, name FROM categories WHERE id=10` |
| Sample products matched by exact `color` string | Minor naming inconsistency → NULL chip_image (falls back to hex, still works) | `SELECT DISTINCT s.color FROM products s WHERE s.category_id=10 AND s.brand='James Martin Vanities' LIMIT 20` — compare to regular product color values |
| Top width matching uses exact `width_in` float equality | Floating-point drift (e.g. 36.0 vs 36) could cause tops to not match cabinet | Fixed with `parseFloat()` on both sides in `activeTops()` |
| `POST /cart/add` accepts `original_price` and `bundle_discount_pct` fields | Cart controller may not store these — bundle context lost in cart | Verify `src/controllers/cartController.js` reads and stores these fields |
| Cabinet must be selected before Top step unlocks | This is intentional UX — no bypass needed | N/A |

---

### 9. What Is NOT Yet Done

- **Faucet step** is a "Coming Soon" placeholder. When JM faucets are imported, Step 4 needs a real query added to bundleController, mirror/cabinet viewer logic wired up, and `itemCount()` updated to include `state.faucet`.
- **Homepage bundle teaser section** (`#42` in task list) — the `.bt-*` CSS exists but the homepage section (index.ejs) has not been added yet.
- **No server-side validation** on the cart add payload. A malicious user could POST arbitrary prices. The cart endpoint should re-verify discount eligibility server-side (check that the combination of product IDs legitimately earns the stated bundle_discount_pct).
- **No persistence of bundle state** across page reloads. If the user leaves and returns, their selections are lost. Future: save to `localStorage` or a session key.
- **No analytics events** on step completion or cart add. Consider adding `gtag('event', 'bundle_step_complete', ...)` calls.

---

## Taxonomy Overhaul — 4-Value product_type + New Display Category Slugs
**Commits:** `5d6db53b` (taxonomy overhaul) · `b974e2b2` (SEO slug renames) · pending push (sidebar fix + admin fixes)
**Date:** 2026-07-31 – 2026-08-01
**Rollback:** Revert these commits; run inverse SQL (see "To Reverse" below)

---

### 1. Problem

The old `product_type` system had only 2 meaningful values for vanities (`Single Sink`, `Double Sink`) plus `Cabinet Only`. This made it impossible to distinguish between:
- A vanity *with* a countertop included vs a cabinet-only unit
- A single-sink vs double-sink cabinet

Additionally, the JM feed importer had a silent root bug: `PRODUCT_CATEGORY_MAP` used key `'vanity'` (singular) but the JM feed always sends `'Vanities'` (plural). Result: ALL 4,473 Vanities-category products fell through to `PRODUCT_TYPE_MAP`, where `Product Type='Cabinet'` routed to Storage (category_id=6) with `product_type=NULL`.

---

### 2. New Canonical product_type Values (bathroom-vanities products only)

| Old value | New value | Trigger condition |
|---|---|---|
| `Single Sink` | `Single Sink Vanity With Top` | JM: Vanities/Vanity + sink_count=1 |
| `Double Sink` | `Double Sink Vanity With Top` | JM: Vanities/Vanity + sink_count=2 |
| `Cabinet Only` (single) | `Single Sink Cabinet Only` | JM: Vanities/Cabinet or Cabinet/Cabinet + no "Double" in name |
| `Cabinet Only` (double) | `Double Sink Cabinet Only` | JM: Vanities/Cabinet or Cabinet/Cabinet + "Double" in name |

### 3. New Display Category Slugs

| Slug | Display Name | display_mode | Auto-filter applied |
|---|---|---|---|
| `bathroom-vanities-with-tops` | Bathroom Vanities With Tops | `model-group` | `product_type IN ('Single Sink Vanity With Top', 'Double Sink Vanity With Top')` |
| `bathroom-vanity-cabinets` | Bathroom Vanity Cabinets | `model-group` | `product_type IN ('Single Sink Cabinet Only', 'Double Sink Cabinet Only')` |

Products physically remain in `bathroom-vanities` (category_id=1). These are routing/display-only categories.

### 4. Slug Renames (Rule 12)

| Old slug | New slug | New display name |
|---|---|---|
| `mirrors` | `bathroom-mirrors` | Bathroom Mirrors |
| `vanity-tops` | `bathroom-vanity-tops` | Bathroom Vanity Tops |

`vanity-tops` / `bathroom-vanity-tops` is a REAL category containing standalone top SKUs — not a display category. The bundle builder Step 2 queries this slug.

---

### 5. Code Changes

#### `src/jobs/importJamesMartinFeed.js`
- `PRODUCT_CATEGORY_MAP`: `'vanity'` → `'vanities'` (plural — matches live JM feed; fixes root bug)
- `PRODUCT_CATEGORY_MAP`: added `'tops': 7` for JM `'Tops'` Product Category
- `PRODUCT_TYPE_MAP`: `'cabinet': 6` → `'cabinet': 1` (Cabinet was routing to Storage instead of bathroom-vanities)
- `PRODUCT_TYPE_MAP`: added `'knobs & legs': 4`, `'metal sample': 10`, `'stone sample': 10`, `'wood sample': 10`
- `product_type` assignment block: full replacement from old 2-value to new 4-value system:
  ```js
  if (categoryId === 1) {
    const sinkCount = cleanNum(row['Number of Sinks Included (0, 1, or 2)']);
    if (catLower === 'vanities' && productTypLower === 'vanity') {
      if (sinkCount === 2)      productType = 'Double Sink Vanity With Top';
      else if (sinkCount === 1) productType = 'Single Sink Vanity With Top';
    } else if (
      (catLower === 'vanities' && productTypLower === 'cabinet') || catLower === 'cabinet'
    ) {
      if (/double/i.test(nameLower)) productType = 'Double Sink Cabinet Only';
      else                           productType = 'Single Sink Cabinet Only';
    } else if (catLower === 'vanity') {
      // Legacy older-feed format
      if (sinkCount === 2)      productType = 'Double Sink Vanity With Top';
      else if (sinkCount === 1) productType = 'Single Sink Vanity With Top';
    }
  } else {
    productType = CATEGORY_TYPE_MAP[catLower] || CATEGORY_TYPE_MAP[productTypLower] || null;
  }
  ```
- `CATEGORY_TYPE_MAP`: now dual-key lookup (`catLower || productTypLower`) — fixes General Products rows
- Comment references updated: `mirrors` → `bathroom-mirrors`, `vanity-tops` → `bathroom-vanity-tops`

#### `src/controllers/collectionsController.js`
- `const mgActiveTypes` → `let mgActiveTypes` (must be reassignable for auto-injection)
- Added `SLUG_DEFAULT_TYPES` map and auto-injection block:
  ```js
  const SLUG_DEFAULT_TYPES = {
    'bathroom-vanities-with-tops': ['Single Sink Vanity With Top', 'Double Sink Vanity With Top'],
    'bathroom-vanity-cabinets':    ['Single Sink Cabinet Only',    'Double Sink Cabinet Only'],
  };
  if (SLUG_DEFAULT_TYPES[slug] && mgActiveTypes.length === 0) {
    mgActiveTypes = SLUG_DEFAULT_TYPES[slug];
  }
  ```
- `mgCsRows` WHERE clause made dynamic — adds `AND p.product_type IN (...)` when `mgActiveTypes.length > 0`:
  ```js
  let mgCsWhere = `p.is_active = 1 AND p.category_id = ? AND p.model IN (...) AND p.color IS NOT NULL`;
  if (mgActiveTypes.length) {
    mgCsWhere += ` AND p.product_type IN (${mgActiveTypes.map(() => '?').join(',')})`;
    mgCsParams.push(...mgActiveTypes);
  }
  ```
- `mgAvailTypes` sidebar scoping fix (2026-08-01) — prevents cabinet types appearing on `bathroom-vanities-with-tops` and vice versa:
  ```js
  // BEFORE (bug):
  const mgAvailTypes = [...new Set(mgOptRows.map(r => r.product_type).filter(Boolean))].sort();

  // AFTER (fix):
  const mgRawAvailTypes = [...new Set(mgOptRows.map(r => r.product_type).filter(Boolean))].sort();
  const mgAvailTypes    = SLUG_DEFAULT_TYPES[slug]
    ? mgRawAvailTypes.filter(t => SLUG_DEFAULT_TYPES[slug].includes(t))
    : mgRawAvailTypes;
  ```

#### `src/controllers/bundleController.js`
- `getCabinets()`: `AND p.product_type = 'Cabinet Only'` → `AND p.product_type IN ('Single Sink Cabinet Only', 'Double Sink Cabinet Only')`
- `getTops()`: `c.slug = 'vanity-tops'` → `c.slug = 'bathroom-vanity-tops'`
- `getMirrors()`: `c.slug = 'mirrors'` → `c.slug = 'bathroom-mirrors'` (alongside existing `accessories` fallback)

#### `src/services/themeSettings.js` (code defaults only — live settings come from DB `app_settings` table)
- Nav link: `/collections/mirrors` → `/collections/bathroom-mirrors`
- Footer link: `/collections/mirrors` → `/collections/bathroom-mirrors`
- `vanities_mega.links` updated to new taxonomy URLs

#### `src/services/rflposSync.js`
- `CAT_MAP`: `'mirror'`, `'mirrors'`, `'bathroom mirror'` → `'bathroom-mirrors'`

#### `views/pages/collection.ejs`
- Configuration sidebar filter (regular collection path): replaced 3-option mixed `sink_count`/`type` filter with 4-option pure `product_type` filter. Removed `sink_count` EAV from sidebar.
- `_mgTypeLabel` map (model-group path): updated from old 3 values to new 4 canonical values

#### `data/theme_settings.json` *(gitignored — does NOT deploy via git)*
- Nav + footer mirror URLs: `/collections/mirrors` → `/collections/bathroom-mirrors`
- `vanities_mega.links` — 3 Shop By Type links updated to:
  - `Single Sink Vanity With Top` → `/collections/bathroom-vanities-with-tops?type=Single+Sink+Vanity+With+Top`
  - `Double Sink Vanity With Top` → `/collections/bathroom-vanities-with-tops?type=Double+Sink+Vanity+With+Top`
  - `Cabinet Only` → `/collections/bathroom-vanity-cabinets`
- ⚠️ **Must update live server manually** via Admin → Theme Editor → Navigation after push

---

### 6. DB Changes Required (Script 1 — run in phpMyAdmin)

```sql
-- 1. Add new display categories
INSERT INTO categories (name, slug, display_mode, is_active) VALUES
  ('Bathroom Vanities With Tops', 'bathroom-vanities-with-tops', 'model-group', 1),
  ('Bathroom Vanity Cabinets',    'bathroom-vanity-cabinets',    'model-group', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- 2. Slug renames
UPDATE categories SET slug='bathroom-mirrors',     name='Bathroom Mirrors'     WHERE slug='mirrors';
UPDATE categories SET slug='bathroom-vanity-tops', name='Bathroom Vanity Tops' WHERE slug='vanity-tops';

-- 3. Update existing vanity-with-top product_type values
UPDATE products SET product_type='Single Sink Vanity With Top' WHERE product_type='Single Sink';
UPDATE products SET product_type='Double Sink Vanity With Top' WHERE product_type='Double Sink';

-- 4. Split Cabinet Only → Single / Double by name
UPDATE products SET product_type='Double Sink Cabinet Only'
  WHERE product_type='Cabinet Only' AND name LIKE '%Double%';
UPDATE products SET product_type='Single Sink Cabinet Only'
  WHERE product_type='Cabinet Only' AND name NOT LIKE '%Double%';

-- 5. Move JM cabinet SKUs stranded in Storage → bathroom-vanities
UPDATE products SET category_id=1
  WHERE category_id=6
    AND brand='James Martin Vanities'
    AND (name LIKE '%Cabinet%'
         OR product_type IN ('Single Sink Cabinet Only','Double Sink Cabinet Only'));
```

---

### 7. To Reverse

**Code:** Revert commits `5d6db53b`, `b974e2b2`, and the pending push.

**DB inverse SQL:**
```sql
-- Reverse slug renames
UPDATE categories SET slug='mirrors',     name='Mirrors'     WHERE slug='bathroom-mirrors';
UPDATE categories SET slug='vanity-tops', name='Vanity Tops' WHERE slug='bathroom-vanity-tops';

-- Remove new display categories
DELETE FROM categories WHERE slug IN ('bathroom-vanities-with-tops','bathroom-vanity-cabinets');

-- Reverse product_type values
UPDATE products SET product_type='Single Sink'  WHERE product_type='Single Sink Vanity With Top';
UPDATE products SET product_type='Double Sink'  WHERE product_type='Double Sink Vanity With Top';
UPDATE products SET product_type='Cabinet Only' WHERE product_type IN ('Single Sink Cabinet Only','Double Sink Cabinet Only');
```

---

## Admin Fixes — Theme Editor URL Input + Category Image Nested Form Bug
**Commits:** `e2840b6` (category-edit AJAX, local only — deploys with next push) · pending push
**Date:** 2026-08-01

### 1. Theme Editor Nav Link URL Input Box (admin-theme-editor.css + theme.ejs)

**Problem:** The nav link row in the Theme Editor used `te4-row3` (3-column CSS grid) but had 4 children (Label, URL, Highlight toggle, Mega menu toggle). The URL input was the 4th child squeezed into a 3-column grid — rendered ~2 characters wide, non-functional.

**Fix — `public/css/admin-theme-editor.css`:**
```css
/* Added after .te4-row3 rule */
.te4-nav-link-row {
  display: grid;
  grid-template-columns: 1fr 2fr auto auto;
  gap: 8px;
  align-items: end;
}
```
Label: 1fr, URL: 2fr (double-wide), Highlight toggle: auto, Mega menu toggle: auto.

**Fix — `views/pages/admin/theme.ejs` (2 locations):**
- Line 499 (live nav link rows): `te4-array-fields te4-row3` → `te4-array-fields te4-nav-link-row`
- Line 512 (new-row template): `te4-array-fields te4-row3` → `te4-array-fields te4-nav-link-row`
- Line 210: `admin-theme-editor.css` → `admin-theme-editor.css?v=2` (cache bust)

**To reverse:** Change `te4-nav-link-row` back to `te4-row3` in theme.ejs (2 places); remove `.te4-nav-link-row` rule from admin-theme-editor.css.

---

### 2. Category Image Nested Form Bug (category-edit.ejs)

**Problem:** The category edit admin page had a standard HTML `<form enctype="multipart/form-data">` for image upload nested inside the main `catEditForm`. Browsers silently ignore nested forms — clicking "Upload image" submitted the outer save form instead, which saved the category record without an image, clearing `image_url` to NULL. This caused all category card images to disappear after any admin category edit.

**Root cause of missing category images on homepage:** The `categories.image_url` column was being set to NULL by this bug each time the admin opened and saved a category.

**Fix — `views/pages/admin/category-edit.ejs`:**
- Image upload converted to AJAX (`fetch POST /admin/categories/:id/image/ajax`) instead of a nested form
- File input uses `type="file"` without a wrapping `<form>` element
- Image remove button also uses `fetch POST /admin/categories/:id/image/remove`
- Danger zone delete form moved entirely outside `catEditForm` to its own standalone `<form>`
- Comment added: *"Upload via AJAX — avoids nested-form bug (this card is inside catEditForm)"*

**To reverse:** Replace AJAX fetch with a nested `<form enctype="multipart/form-data">` around the file input. Not recommended — this reintroduces the image-clearing bug.

---

## Scope — Stone/Composite Top Distinction + Bundle Builder Faucet Step
**Date:** 2026-08-01

### Summary
Introduced a two-type top taxonomy (Stone vs Composite), added a stone-top-compatibility depth filter to the bundle builder Step 1, wired up the faucet step with real products, and pinned category card CTAs to card bottom.

---

### Top Material Types (new product_type values)

Two new canonical `product_type` values replace the generic `'Vanity Top'` for products in `category_id=7`:

| Type | Detection | Value stored |
|---|---|---|
| Stone | Name or `countertop_material` EAV contains "Quartz" or "Marble" | `'Stone Top'` |
| Composite | All other tops in category 7 (not Backsplash) | `'Composite Top'` |

Backsplash SKUs in category 7 are unaffected — they continue to receive `product_type = 'Backsplash'`.

---

### Stone-Top Compatibility Rule (James Martin Vanities only)

**Rule:** James Martin vanity cabinets with `depth_in >= 22.5"` accept the 23–23.5" stone tops (Quartz/Marble). Cabinets shallower than 22.5" require Composite tops.

**Scope:** This rule is JM-SPECIFIC. The 23–23.5" stone tops are exclusive to JM cabinets. Other brands added to BVO in future will have different depth specs and must NOT be filtered by the 22.5" threshold.

---

### Files Changed

**`src/jobs/importJamesMartinFeed.js`**
- Added dedicated `else if (categoryId === 7)` branch before the generic `else` block
- Backsplash sub-type detected first via `CATEGORY_TYPE_MAP` (`'Backsplash'` pass-through)
- All other tops: `isStone = /quartz|marble/i.test(nameLower || matField)` → `'Stone Top'` or `'Composite Top'`
- Added full rule comment with JM-only scope caveat

**`src/controllers/bundleController.js`**
- `getCabinets()`: Added `INNER JOIN product_attribute_values pav_depth ON attr_key='depth_in' AND value_num >= 22.5` — only shows stone-top-compatible cabinets in bundle builder. Added rule comment.
- `getTops()`: Changed filter from fragile `name LIKE '%Quartz%' OR '%Marble%'` to clean `product_type = 'Stone Top'`
- Added `getFaucets()`: Queries `c.slug = 'faucets'`, all brands (no JM restriction). No `CHIP_SQL` (faucets are not JM products).
- `getBundleBuilder()`: Added `getFaucets()` to `Promise.all`, passes `faucetModels` to template.

**`views/pages/bundle-builder.ejs`**
- Step 1 meta text: updated to "Stone-top-compatible cabinets"
- Step 4: Replaced "coming soon" placeholder with full viewer card (image, swatches, size chips, select button)
- Added `.bb-compat-note` above faucet card: "James Martin vanities use standard 8" widespread faucet holes — compatible with any brand. Mix and match freely."
- `FAUCET_MODELS` server data variable added
- `gIdx`, `gSize`, `gColor`, `state` all extended to include `'faucet'`
- `getModels()` returns `FAUCET_MODELS` for `step === 'faucet'`
- `itemCount()` includes `state.faucet`
- `updateSummary()` totals and row rendering include faucet
- `addToCart()` items array includes faucet
- `init()` calls `renderViewer('faucet')`
- Summary bar static faucet row updated (removed "Coming soon" placeholder)

**`public/css/site2.css`**
- Added `.bb-compat-note` styles (blue info box with icon, shown above faucet viewer card)

**`public/css/site.css`**
- `.cat-card`: `display: block` → `display: flex; flex-direction: column` (pins CTA to bottom)
- `.cat-body`: added `flex: 1; display: flex; flex-direction: column`
- `.cat-link`: added `margin-top: auto; display: block` (pins "Shop Now →" to bottom of card)

---

### DB Script — Update Existing Tops

Run AFTER Script 1 (slug renames). Updates `product_type` for all existing top SKUs in category 7:

```sql
-- 1. Mark stone tops (Quartz/Marble — by name or countertop_material EAV)
UPDATE products p
SET p.product_type = 'Stone Top'
WHERE p.category_id = 7
  AND (
    p.name LIKE '%Quartz%' OR p.name LIKE '%Marble%'
    OR EXISTS (
      SELECT 1 FROM product_attribute_values pav
      WHERE pav.product_id = p.id
        AND pav.attr_key   = 'countertop_material'
        AND (pav.value_text LIKE '%Quartz%' OR pav.value_text LIKE '%Marble%')
    )
  );

-- 2. All remaining category-7 tops that aren't already 'Stone Top' or 'Backsplash'
UPDATE products SET product_type = 'Composite Top'
WHERE category_id = 7
  AND product_type NOT IN ('Stone Top', 'Backsplash');
```

**To reverse:**
```sql
UPDATE products SET product_type = 'Vanity Top'
WHERE category_id = 7 AND product_type IN ('Stone Top', 'Composite Top');
```

---

### Faucet Notes

- Initial brand: Huntington Brass (one SKU added manually)
- Additional brands to be added via import or manual entry over time
- JM vanities use 8" widespread faucet holes — standard universal sizing, any brand fits
- Bundle builder Step 4 does NOT restrict by brand; `getFaucets()` queries all active products in the `faucets` category slug

---

---

## Tasks #71–75 — Product/Cart/Checkout Conversion Improvements
**Date:** 2026-08-01

### Overview
Implemented Phase 1 of the cart page industry analysis recommendations: trust signals, payment logos, Google Reviews, bundle savings callout, a full checkout page, and Clover Hosted Checkout payment integration.

### Files Changed

**`src/services/themeSettings.js`**
- Added `google_reviews_rating` (default `'4.9'`) and `google_reviews_count` (default `'150'`) to `DEFAULTS.global`
- Admin can update these values in the Theme Editor under the global settings panel
- User should look up actual values from Google Business Profile for "Bathroom Vanities Outlet" and update accordingly

**`views/pages/product.ejs`**
- Added three blocks after the `.detail-ctas` div (after wishlist button):
  1. Google Reviews star rating row (conditional on `settings.global.google_reviews_rating > 0`)
  2. Three-item trust bar: 30-Day Returns · Free Shipping · Secure Checkout
  3. Payment logos row: Visa, Mastercard, Amex, PayPal, Apple Pay, Google Pay (inline SVGs)

**`src/controllers/cartController.js`**
- `add()` now captures `original_price` and `bundle_discount_pct` from request body
- Stores both on the cart item so cart.ejs can compute "You save $X" callout
- Backward-compatible: if not sent, defaults to `pricef` / `0`

**`views/pages/cart.ejs`**
- Added bundle savings callout ("🎉 Bundle savings: −$X") in order summary (conditional on items having `bundle_discount_pct > 0`)
- Added three-icon trust row (SSL · Returns · Free Shipping) below Continue Shopping button
- Added payment logos (same 6 brands as product page) in order summary
- Added Google Reviews rating in order summary (conditional)

**`src/controllers/checkoutController.js`** *(new file)*
- `GET /checkout` — renders checkout.ejs, passes cart + optional error message
- `POST /checkout` — validates email, calls Clover Hosted Checkout API, redirects to Clover's payment page
- `GET /checkout/success` — clears cart from session, renders confirmation page
- `GET /checkout/cancel` — renders cancellation page (cart preserved)

**`src/routes/checkout.js`** *(new file)*
- Registers GET `/`, POST `/`, GET `/success`, GET `/cancel` — all handled by checkoutController

**`src/server.js`**
- Added `app.use('/checkout', require('./routes/checkout'))` between `/cart` and `/account`

**`views/pages/checkout.ejs`** *(new file)*
- Two-column layout: left = contact form (email, name, phone) + order item review; right = sticky order summary + submit CTA
- Submit button uses `form="checkout-form"` cross-reference pattern — submits the left-column form from the right column
- Trust row and payment logos repeated in summary sidebar

**`views/pages/checkout-success.ejs`** *(new file)*
- Confirmation page shown after Clover redirects back on successful payment
- Displays customer first name, email, order total from session
- Clears cart and `pendingCheckout` from session on render

**`views/pages/checkout-cancel.ejs`** *(new file)*
- Shown when customer cancels or payment fails on Clover's page
- Cart is NOT cleared — customer can retry

**`public/css/site2.css`**
- Appended all new CSS sections:
  - `.pdp-google-rating` / `.cart-google-rating` — star rating row
  - `.pdp-trust-bar` / `.ptb-item` — 3-item trust bar on product page
  - `.pay-logo` — shared payment logo SVG sizing
  - `.pdp-payment-logos` / `.cart-payment-logos` — logo container rows
  - `.cart-trust-row` / `.ctr-item` — compact trust row in cart/checkout summary
  - `.summary-savings` — green savings callout badge
  - `.checkout-page`, `.checkout-layout`, `.checkout-card`, `.checkout-form`, `.checkout-field`, `.checkout-field-row`, `.co-item`, `.co-sum-*`, `.checkout-submit-btn` — full checkout page layout
  - `.checkout-confirm-page`, `.confirm-icon`, `.confirm-heading`, `.confirm-actions` — success/cancel pages
  - Responsive breakpoints at 900px and 600px

### Clover Hosted Checkout Setup

**Required `.env` variables** (add to `.env` on Hostinger before activating payment):
```
CLOVER_API_KEY=your_private_api_key_here
CLOVER_ENV=production
```

**How to get the API key:**
1. Log into your Clover Merchant Dashboard
2. Go to: Account & Setup → Ecommerce API Tokens
3. Copy the **Private API Token**
4. Add as `CLOVER_API_KEY` in `.env`

**Payment flow:**
1. Customer fills email on `/checkout`
2. POST → server calls `POST https://scl.clover.com/invoicingcheckout/v1/checkouts`
3. Clover returns `{ href: "https://checkout.clover.com/v1/checkout/SESSION_ID" }`
4. Server redirects customer to Clover's PCI-compliant hosted payment page
5. Clover collects card + shipping → processes payment
6. On success → Clover redirects to `https://bathroomvanitiesoutlet.com/checkout/success`
7. On cancel/failure → `https://bathroomvanitiesoutlet.com/checkout/cancel`

**CSP:** No changes needed — `res.redirect()` is a 302 header, not a fetch/iframe.

**Docs:** https://docs.clover.com/dev/docs/hosted-checkout-api

### To Undo
Remove `app.use('/checkout', ...)` from server.js, delete the 5 new files, revert cart.ejs, cartController.js, product.ejs to their previous versions, remove the new CSS block from site2.css, and remove the `google_reviews_*` keys from themeSettings.js defaults.

---

---

## SEO & Site Speed Improvement Sprint — Lighthouse 11-Point Scope
**Date:** 2026-08-10
**Source:** Lighthouse / SEO reviewer report, 11 flagged issues

### What was done (10 of 11 items)

**Issue #1 · Cache TTLs — `public/.htaccess` (new file)**
- **Problem:** Node.js server.js sets `Cache-Control: public, max-age=604800` for all static assets, but Hostinger's LiteSpeed layer was stripping/overriding those headers. Lighthouse reported "None" for all CSS and JS files (~69 KiB savings left on table).
- **Fix:** Created `public/.htaccess` with `mod_expires` and `mod_headers` directives. LiteSpeed reads `.htaccess` directly and will honor the cache rules at the proxy layer. 1-year cache on all CSS, JS, images, and fonts. Gzip compression block also added.
- **To undo:** Delete `public/.htaccess`.

**Issue #2 · Image delivery — WebP logo**
- **Problem:** Logo file `BVOLOGOSQ_512.png` (19 KB, 512×512) served at ~90–158px display size.
- **Fix:** Added `BVOLOGOSQ_512.webp` (3 KB) to `public/images/logos/`. Updated `views/partials/header.ejs` to use a `<picture>` element — WebP for modern browsers, PNG fallback for older ones. Logic is conditional: only swaps to WebP when the default logo is in use; custom admin-uploaded logos are passed through unchanged.
- **To undo:** Revert `header.ejs` logo block to the original `<img>` tag. Delete `BVOLOGOSQ_512.webp`.

**Issue #3 · Network dependency chain** — Already handled via existing preconnect + async font load pattern. No change needed.

**Issue #4 · Unused preconnect to `i.ytimg.com`** — Not present in source code. Injected at runtime by GTM. Fix is a GTM container change (remove the YouTube tracking tag adding it), not a code change.

**Issue #5 · Font display** — Current `display=optional` is already better than `display=swap` for Core Web Vitals CLS. Lighthouse recommendation rejected — no change.

**Issue #7 · DOM size (926 elements)** — Reduction requires redesigning mega menu and carousels. Not worth the risk at this stage. Deferred.

**Issue #8 · Minify CSS (~20 KiB savings)**
- **Problem:** All 5 CSS files (brand, site, site2, site3, site4) were unminified development-style source.
- **Fix:** Ran `clean-css` (level 2) across all 5 files. Result: **259 KB → 152 KB (102 KB saved)**. Bumped versions: brand.css v3, site.css v6, site2.css v48, site3.css v16, site4.css v15.
- **To undo:** Restore CSS files from git. Revert version numbers in `views/layouts/main.ejs`.

**Issue #9 · Minify JavaScript (~3 KiB savings)**
- **Problem:** `site.js` was unminified (40 KB).
- **Fix:** Ran `terser` with mangle + compress. Result: **40 KB → 19 KB (21 KB saved)**. Bumped to site.js v6.
- **To undo:** Restore `public/js/site.js` from git. Revert `?v=6` to `?v=5` in `main.ejs`.

**Issue #10 · Reduce unused CSS** — PurgeCSS too risky without a proper build pipeline and safelist (dynamic EJS class names would be stripped). Deferred.

**Issue #11 · `iwt-img` missing width/height (CLS)**
- **Problem:** `views/pages/index.ejs` line 704 — `.iwt-img` had no `width`/`height` attributes, causing layout shift as images load.
- **Fix:** Added `width="380" height="285"` (4:3 ratio matching CSS `max-width: 380px`). Browser uses these as intrinsic aspect ratio to reserve space; CSS still controls actual displayed size.
- **To undo:** Remove `width="380" height="285"` from that `<img>` tag.

**Mobile accordion (bonus — not in original Lighthouse scope)**
- **Problem:** Mobile drawer listed all "Bathroom Vanities" sub-items flat (type links, color families, 9 style links), making the drawer a long unstructured scroll.
- **Fix:** Restructured mobile drawer in `header.ejs` — top-level "Bathroom Vanities" link now has a ▼ toggle button; sub-items are wrapped in a `<ul class="mobile-sub-list" hidden>` that expands/collapses on tap. Added accordion CSS to `site4.css` (v16). Toggle JS is a small inline `<script nonce>` at the bottom of `header.ejs`.
- **CSS bug fix:** `.mobile-menu ul { display: flex }` in site.css was overriding the `[hidden]` attribute on `.mobile-sub-list`. Added `.mobile-sub-list[hidden] { display: none !important }` to site4.css.
- **To undo:** Revert `header.ejs` mobile drawer block to original flat structure. Remove accordion CSS from bottom of `site4.css`. Revert site4.css to v15 in `main.ejs`.

---

## SEO Sprint — Issue #6: Conditional site3.css Loading (render-blocking CSS)
**Date:** 2026-08-10
**Status:** IN PROGRESS

### Problem
Five CSS files are loaded synchronously in `<head>` on every page, blocking render for ~3,420ms per Lighthouse. After minification the total is 152 KB across 5 files. `site3.css` (37 KB) contains styles for checkout, blog, CMS pages, inspiration guides, and lookbook — none of which are needed on the homepage, collection pages, or product pages (the highest-traffic SEO-critical pages).

### What is changing

**`views/layouts/main.ejs`**
- Remove the global `<link rel="stylesheet" href="/css/site3.css?v=16">` from `<head>`.
- Reduces blocking CSS from 5 files (152 KB) to 4 files (115 KB) on all pages that don't inject site3.css themselves.

**Pages that DO need site3.css — each gets it injected via their `<%- style %>` slot:**
- `views/pages/checkout.ejs` — checkout layout, payment logos, trust bar
- `views/pages/checkout-success.ejs` — confirmation page styles
- `views/pages/checkout-cancel.ejs` — cancel page styles
- `views/pages/cart.ejs` — cart trust/payment styles
- `views/pages/blog-list.ejs` — blog card styles
- `views/pages/blog-post.ejs` — blog post layout
- `views/pages/inspiration-hub.ejs` — inspiration card grid
- `views/pages/inspiration-guide.ejs` — guide hero, reading meta, product showcase
- `views/pages/lookbook.ejs` — lookbook gallery
- Any CMS `views/pages/page.ejs` — static CMS page styles

**Pages that do NOT get site3.css (and gain the performance benefit):**
- `views/pages/index.ejs` (homepage) ← most important for SEO
- `views/pages/collection.ejs` (category/collection pages)
- `views/pages/collections.ejs` (all-collections hub)
- `views/pages/product.ejs` (product detail pages)
- `views/pages/bundle-builder.ejs`
- `views/pages/account/*.ejs`
- All admin pages (already excluded from public Lighthouse tests)

### How to reverse (complete rollback)
1. In `views/layouts/main.ejs`, add back: `<link rel="stylesheet" href="/css/site3.css?v=16">` in the CSS block (after site2.css, before site4.css).
2. Remove the `<% style %>` site3.css injection lines from each of the 10 page templates listed above.
3. No server-side, database, or controller changes are involved — this is purely template changes.

*End of brief*

---

## 2026-10-21 — A declined card stranded two paid orders

### What happened

`handleSessionCompleted`, the webhook handler that turns a Stripe
authorisation into an order, was guarded on:

```sql
WHERE id = ? AND payment_status = 'pending'
```

A buyer whose card is declined and who then retries successfully does not
arrive on `pending`. `payment_intent.payment_failed` has already moved the
row to `failed`. The UPDATE matched nothing, `affectedRows` was 0, and the
handler took its replay path — returning HTTP 200 to Stripe, writing no
order and sending no confirmation email.

Every outward sign was correct, which is why it ran unnoticed:

- Stripe showed the authorisation, money held, uncaptured
- the success page said "authorised" — it reads the PaymentIntent from
  Stripe directly, not the order row
- the Stripe webhook log showed `200 OK` with `{"received": true}`

Only the admin order list disagreed, by not listing the order.

**Affected:** `BVO-2026-10-19-00122` ($657) and `BVO-2026-10-21-00125`
($2,694.60). Both had live authorisations invisible to staff.

### Why it only started last week — it was NOT a recent regression

The owner's instinct was that something in the last six days caused this.
It did, but not by introducing the defect. `git log -S` on the guard:

| When | Commit | What |
|---|---|---|
| 2026-09-25 | `ccae591` | Stripe rewrite introduces BOTH the `'pending'`-only guard AND the `payment_failed → 'failed'` transition that contradicts it. Latent: firing needs a decline *and* a successful retry. |
| 2026-09-26 | `482a465` | Admin order list starts hiding `draft`/`pending`, so a stranded order has nowhere to show. |
| ~2026-10-05 to 10-19 | — | Checkout returned **409 "Your order total changed" on every attempt**. `1091b229` puts it plainly: *"Checkout had been dead for fourteen days (two bugs, cbafe9f)."* Nobody completed a payment, so nobody reached a successful retry. The defect was unreachable. |
| 2026-10-19 11:48 | `cbafe9f` | Fixes the 409. Checkout starts working. |
| 2026-10-19 14:55 | — | Order 00122 strands. **Three hours later.** |

So `cbafe9f` did not break this; it removed what was masking it. Neither
the guard nor the admin filter has been touched since September.

Worth writing down because the obvious investigation — "what changed in
the last week" — leads to `cbafe9f`, which is correct code. The lesson is
that fixing an upstream blocker exposes every latent defect downstream of
it at once, and that is the moment to re-test the whole path rather than
only the thing that was fixed.

### The three fixes

1. **`checkoutController.handleSessionCompleted`** — guard widened to
   `payment_status IN ('pending', 'failed')`. Deliberately NOT widened to
   `auth_only`, `captured`, `canceled` or `refunded`: those are decided,
   and re-opening them is how a webhook redelivery sends a second email or
   a refunded order becomes live again.

2. **Terminal events are scoped to their own PaymentIntent.**
   `markPaymentStatus` now takes the event's PI id and will not move an
   order whose `payment_transaction_id` is a different intent. One order
   owns several PIs once a buyer retries; matched on `order_id` alone, a
   cancel belonging to a dead attempt would mark an order canceled while
   Stripe still held the money. Structural hazard, not yet observed.

3. **`revenue.js`** — `'failed'` added to `PLACEHOLDER_PAYMENT`. Without
   it a declined order passed `IS_REAL` (counted as stock committed to a
   customer) and `IS_AUTHORIZED` (counted as money in flight). Neither is
   true of a decline. `IS_COUNTED` was never wrong because it also demands
   `payment_captured_at` — which is exactly why this went unseen: every
   dollar figure was right and only the unit and in-flight figures lied.

Also widened for the same reason, so a declined buyer is not thrown back
to step 1 with their details gone: `EDITABLE`, the `setOrderDetails`
guard, and the provider-outage revert-to-draft.

### Why the gate is shaped the way it is

`buildPaymentStatusUpdate` was split out as a pure function returning
`{sql, params}` so `gate_payment_retry` can CALL the guard rather than
grep for it. Rule 14 says no gate opens a database connection, so a guard
living only inside an async DB call can be tested only by matching its
text — and matching text agrees with whatever the text says, including
when it is wrong. That is precisely how the `'pending'`-only guard
survived review.

`mutate_payment_gate.sh` M1 restores the original defect verbatim. If that
mutation ever stops turning the gate red, the gate is worthless.

Three pre-existing gates had to be corrected: they asserted the
placeholder list as the literal string `NOT IN ('draft', 'pending')`, so
they went red when the rule became *stricter*. A gate that fails on a
right answer gets edited away. All three now assert state by state.

### Recovery

See `docs/RECOVER_STRANDED_ORDERS.md`.

### How to reverse

Revert the three source changes; no schema change is involved. Reverting
re-introduces the defect, so only do it to isolate an unrelated problem,
and re-apply immediately.

### The second half of the fix — a backstop, not just a guard

Fixing the guard closes one cause. The class stays open: the webhook was
the ONLY thing that could turn an authorisation into an order, and nothing
ever checked whether it had run. `/checkout/return` is read-only by design
(so it cannot race the webhook and double-send the email), and the webhook
acknowledges Stripe BEFORE it does its work — so any exception after
`res.json({received:true})` is permanent, because Stripe has been told
"handled" and will never retry.

That leaves at least five live ways to lose an order with the money held:
endpoint disabled or re-pointed, signing secret rotated in Stripe but not
in Hostinger, Node restarting through every Stripe retry, any throw inside
the handler, and a future edit reintroducing the same shape.

`src/jobs/reconcileStripeOrders.js` closes the class. Every 15 minutes it
finds orders that reached Stripe but are still in an open payment state,
asks Stripe what actually happened, and settles only those Stripe says are
committed — by driving `checkoutController._handleSessionCompleted`, the
webhook's own handler, never a copy of it.

It cannot capture, cancel or move money. The decision is `shouldSettle()`,
a pure function, so `gate_stripe_reconcile` executes it over every
PaymentIntent status Stripe defines rather than the three the author
thought of. When it settles anything it says so loudly: a reconciler that
settles an order means the WEBHOOK failed, which is worth investigating,
not routine.

`mutate_reconcile_gate.sh` — 17 mutations, 0 missed. It found two real
holes in its own gate: `/_handleSessionCompleted/` matched the file's own
header comment, so replacing the real call with `Promise.resolve()` left
the gate green while the backstop did nothing; and
`payment_status IN ('pending','failed')` also occurs in `setOrderDetails`,
so narrowing the authorisation guard back to `'pending'` matched elsewhere
and passed. Both are the Rule 18 corollary again — a string that appears in
prose, and a string that appears in a different statement.

### `docs/CHECKOUT_PAYMENT_LIFECYCLE.md`

The artifact of record for this whole area, written because every session
so far has had to rediscover the state machine by reading 2,500 lines of
controller, and rediscovery is where these mistakes come from. It carries
both state machines, all eleven writers of those columns with their
guards, the end-to-end path, the defect history with the shape each one
shared, and the open items with the reasoning for each deferral.

Two things it records that are NOT fixed, deliberately:

- `ordersController.capturePayment` and `cancelAuthorization` check
  `payment_status` in JavaScript and then issue an UNGUARDED
  `UPDATE ... WHERE id = ?`. A webhook landing between the SELECT and the
  UPDATE would be overwritten. Narrow window, not observed, and left alone
  on 2026-10-21 to keep that day's blast radius small. It needs its own
  change and its own gate.
- `status` and `payment_status` have no enforced correspondence at all. An
  order can read `shipped` with `payment_status='pending'`, or `cancelled`
  while Stripe still holds the money. Accepted rather than fixed:
  transition rules would break legitimate manual recovery.

Also noted: `src/config/orderStatuses.js` claims `pending` is never set by
code. It is — `checkoutController` sets it at session creation. The comment
has been stale since the three-page checkout landed.

### The actual fix — three triggers, not one plus a cron

The owner's verdict on the reconciler-only version was "this seems like a
half ass fix", and he was right. A cron sweeping up after a single point of
failure leaves the single point of failure in place. It is a compensating
control, not a repair.

`GET /checkout/return` now settles the order itself.

It was read-only on this comment, present since the Stripe rewrite:

> "Read-only. This handler must not write the order — the webhook owns
> that, and racing it here would double-send the confirmation email."

**That reasoning was obsolete and nobody re-checked it.**
`handleSessionCompleted` is idempotent by construction: its UPDATE is
guarded on the open payment states, and `if (upd.affectedRows === 0) return;`
is the FIRST statement after it — 130 lines before `sendConfirmation`. The
UPDATE is atomic and InnoDB row-locks it, so of two concurrent callers
exactly one matches a row and the other returns before the email. The
double-send the comment warns about cannot happen, and could not have
happened at any point since the guard was written.

The cost of believing it was that the webhook became the ONLY path from
"Stripe is holding the money" to "an order exists" — no second trigger, on
the money path, with the handler acknowledging Stripe before doing its work
so that any exception was permanent.

Three independent triggers into one idempotent handler:

1. the buyer's own return — the normal path, fires in the same second as
   the payment, needs no Stripe webhook infrastructure at all
2. the webhook — covers a buyer who closes the tab before returning
3. reconcileStripeOrders — covers both failing

Settlement at the return is AWAITED, so the admin list is correct before the
buyer's success page paints, and WRAPPED, so a failure there never costs a
buyer who has already paid their confirmation screen. Reaching that catch is
logged loudly, because it means two of three triggers are now resting on the
third.

gate_stripe_reconcile section 6 asserts all three exist, and asserts the
replay guard still precedes the confirmation email — the single line that
makes three triggers safe. mutate_reconcile_gate R20-R22 re-break each:
reverting to webhook-only, dropping the await, and moving the email above
the guard. 23 mutations, 0 missed.

### docs/SESSION_HANDOFF.md

Written at the owner's request, because context keeps being rebuilt badly
between sessions and he has lost days to it. Carries the live commit state,
the outstanding manual actions (the two stranded orders are NOT
self-healing), the deploy steps not yet confirmed, how this owner works,
the deferred items with their reasoning, and the verification state. It is
meant to be read completely by a new session before it says anything.
