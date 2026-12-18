# Pricing: coupons, true sale, GA tax — SPEC

> The four pricing workstreams: true per-SKU sale, the sale page onto real markdowns, coupons, and the self-maintained Georgia tax table.

Written 2026-12-14. **Design only. No code written. Nothing approved yet.**

Owner decisions captured 2026-12-14 are marked ✅. Open questions are marked ❓
and must be closed before the step that depends on them.

---

## 0. What this covers, and why it is one document

The request started as "a coupon code field at checkout". Establishing where a
coupon hooks into pricing surfaced three more things, and they interlock — the
coupon's stacking rule is meaningless until there is a real sale price to not
stack with. So the pricing rules are settled here in one go, and then built and
shipped as **four separate pieces**:

| # | Workstream | Depends on | Ship |
|---|---|---|---|
| 1 | True per-SKU sale (`sale_discount_*`) | — | first |
| 2 | Sale page reworked onto real markdowns | 1 | second |
| 3 | Coupon codes + admin + redemption log | 1 | third |
| 4 | GA sales tax via Stripe Tax | — | independent |

4 is independent of 1–3 and can go at any time.

---

## 1. The pricing model as it exists TODAY

Verified in code 2026-12-14, not from memory.

**Two price points on `products`:**

- `compare_price` — MSRP
- `price` — the MAP selling price

The "savings" shown across the site is `compare_price − price`. ⚠️ **That is not
a markdown.** It is the standing gap between MSRP and MAP. Nothing on the site
is currently "on sale" in the ordinary sense, which is why a no-stacking rule
has had nothing to bite on.

**Three discount paths, all in `src/utils/cartPricing.js`:**

```
effectiveDiscountPct(item, tierPct) = Math.max(bundleDiscountPct(item), tierPct)
unitPrice(item, tierPct)            = price × (1 − effectiveDiscountPct/100)
priceCart(items, opts)              → { subtotal, discount, ... }
```

- **Bundle %** — 0/5/10/15, allow-listed (`ALLOWED_BUNDLE_DISC`)
- **Tier %** — Platinum / trade
- **Free samples** — a credit subtracted after line pricing

Bundle and tier already **do not stack**: the better of the two wins. That
precedent is the reason the rules below are shaped the way they are.

**`is_deal` already exists** (`adminController.js:1646`) and is a hand-pick that
admits a product to `/collections/sale` via `saleRule.SALE_WHERE`. ⚠️ It applies
**no discount** — inclusion only. Half of what the owner described is already
built; the marking-down half is not.

**Sale page admission today** — `src/config/saleRule.js`:

```
p.is_active = 1 AND ( p.is_deal = 1
                      OR (compare_price > 0
                          AND (compare_price − price)/compare_price >= ?) )
```

Threshold `DEFAULT_DEALS_FRAC = 0.375` (**37.5%**, not 35%), overridable by
`seo.deals_min_discount_pct` in the Theme Editor.

**Tax today** — `checkoutController.js:1086` and `:1120` write
`tax = 0, total = subtotal` unconditionally. No tax is calculated for anyone,
including Georgia. This is a live exposure independent of everything else here.

---

## 2. The pricing model as it SHOULD be

### 2.1 A third price point ✅

Add a true sale layer to `products`, expressed as a **discount against the MAP
`price`**, not as a stored sale price:

- `sale_discount_type` — `percent` | `amount`
- `sale_discount_value` — DECIMAL(10,2)
- `sale_starts_at` / `sale_ends_at` — DATETIME NULL
- `sale_label` — VARCHAR, e.g. "MegaSale", for the badge

⚠️ **Stored as a rule, not a derived price, and that is the point.** The JM
nightly feed overwrites `price`. A stored `sale_price` would silently become
wrong the next time JMV moved the underlying price; a percent or amount against
whatever `price` currently is stays correct by construction. Owner's reasoning,
and it is right.

Display becomes **MSRP → regular → sale**, three points, where today there are two.

⚠️ **ENUM HAZARD — the recurring defect in this codebase.** MySQL in non-strict
mode stores an **empty string** for an out-of-range ENUM rather than erroring.
`sale_discount_type` must therefore be validated in application code before the
write, and the gate must EXECUTE the resolution (Rule 14) rather than grep for
it. See the ship_address_type and ENUM notes in OPEN_ITEMS for prior instances.

Also required: a floor. `amount` must not exceed `price`, and `percent` must be
0–100, or a $50-off rule on a $40 accessory produces a negative line.

### 2.2 The interaction table ✅

| Combination | Rule | Decided |
|---|---|---|
| Sale × Tier (Platinum/trade) | **Better of the two** (`max`) | ✅ owner |
| Sale × Bundle | **Better of the two** (`max`) — consistent with existing bundle×tier | ✅ owner 2026-12-14 |
| Bundle × Tier | Better of the two (`max`) | existing behaviour |
| Coupon × Sale item | **No stack** — sale lines excluded from coupon | ✅ owner |
| Coupon × Bundle | **Stacks** | ✅ owner |
| Coupon × Tier | **Better of the two** (`max`) | ✅ owner 2026-12-14 |
| Coupon × free samples | Samples are a credit, not a discount — unaffected | proposed |

All four line-level discounts now resolve the same way: **one discount per line,
always the largest.** Sale, bundle and tier go into a single `max()`; a coupon on
a non-sale line is compared against whatever tier would have given and the better
one wins. There is one rule on the site, not four, which is the whole reason the
existing `cartPricing.js:116` precedent was worth following rather than
overriding.

⚠️ **Coupon × Tier is `max()`, not a stack, and that has a consequence worth
stating.** A Platinum member holding a 10% code gets nothing from it, because
their tier already gives them 10%. That is the correct outcome under this rule
and it will generate support questions. The checkout must therefore say *why*
a code produced no change — "your Trade pricing already saves you more than this
code" — rather than silently applying $0 or, worse, rejecting the code as
invalid. Spelled out here so the message gets built in workstream 3, not
discovered in a ticket.

The one combination that still stacks is **coupon × bundle**, by owner decision.
That is deliberate and it is the only multiplication of discounts in the model,
so the floor check in §2.1 matters most there.

### 2.3 Order of operations ✅

```
1. line price   = price × (1 − max(sale%, bundle%, tier%) / 100)
2. subtotal     = Σ lines − sample credit
3. coupon       = applied to the portion of subtotal from NON-sale lines
4. taxable base = subtotal − coupon          (discount before tax ✅ owner)
5. tax          = Stripe Tax on the delivery address
6. total        = taxable base + tax         (shipping is free; moot)
```

⚠️ Step 3 needs the subtotal split by sale/non-sale, which `priceCart` does not
currently return. It will need to expose that, which is a change to a function
three paths depend on — the kind of change that gets a no-op proof first, as
`cartPricing.js` and `inventory.js` both did.

---

## 3. Workstream 1 — true per-SKU sale

**Schema:** the five columns in §2.1 on `products`.

**Pricing:** `cartPricing.saleDiscountPct(item)` resolving type+value+window to a
percent, folded into `effectiveDiscountPct` as another `max()` term.

**Admin:** sale fields on the existing product edit form — type, value, window,
label. Plus a bulk action on the product list ("apply sale to selected"),
because setting this one SKU at a time is the thing that makes a sale not happen.

**Display:** sale badge on card and PDP; three-point price block.

**Feed safety:** the JM importer must **not** clear the sale columns on update.
⚠️ The importer's `ON DUPLICATE KEY UPDATE` lists columns explicitly, so the new
ones are safe by omission — but a gate should pin that, because the failure is
silent and would wipe every active sale overnight.

---

## 4. Workstream 2 — sale page onto real markdowns

Today's admission rule mixes a real signal (`is_deal`) with a different one (the
MSRP−MAP gap ≥ 37.5%).

✅ **Owner decision 2026-12-14: keep both, and label the difference.** The
admission rule gains a third clause rather than losing one:

```
p.is_active = 1 AND ( active sale rule today          ← new, a real markdown
                      OR p.is_deal = 1                ← existing hand-pick
                      OR (compare_price − price)/compare_price >= ?  ← kept
                    )
```

A SKU carrying an active sale rule renders a **MegaSale badge**; a SKU admitted
only by the gap or the hand-pick renders the existing savings treatment. Both
kinds appear on the page together.

**Why this is the better answer than dropping the clause.** The honesty problem
was never that the page listed wide-gap items — a $400 saving off MSRP is real
money to the customer either way. It was that the page gave the customer no way
to tell a markdown from a standing margin gap. A label fixes exactly that, and
costs nothing, whereas dropping the clause fixes it by deleting inventory from a
URL with indexed history (#365, #366) and risks an empty page on day one. The
label is the smaller change and the larger improvement.

⚠️ **The badge must key off the sale rule, not off `is_deal`.** `is_deal` is a
hand-pick that admits without discounting; if the MegaSale badge were wired to
it, the page would promise a markdown on items that have none — the precise
dishonesty this decision was meant to remove. The gate must EXECUTE the badge
resolution against a product with `is_deal = 1` and no sale rule and assert the
badge is absent (Rule 14).

⚠️ **Sort order.** Mixing two populations means the sale rules can be buried
under wide-gap items if the page sorts by savings alone. The existing order was
settled 2026-10-24 (savings-first, `COALESCE`, `p.id DESC` last) and
`gate_deals_banners.js` pins it — a prior version of that gate was found
enforcing a *superseded* owner decision, so changing the sort here means
repointing the gate deliberately, not quietly. Whether MegaSale items should
float to the top is NOT decided; raise it when the page has real sale rules on
it and the ordering can be judged against something real rather than guessed.

---

## 5. Workstream 3 — coupons

### 5.1 `coupons`

| Column | Notes |
|---|---|
| `code` | UNIQUE, stored uppercase, compared case-insensitively |
| `campaign_name` | ✅ owner |
| `notes` | ✅ owner |
| `discount_type` | `percent` \| `amount` — same ENUM hazard as §2.1 |
| `discount_value` | |
| `starts_at` / `ends_at` | ✅ owner (valid-through) |
| `status` | draft \| active \| paused \| expired — never delete, history matters |
| `min_subtotal` | stops a $50 code on a $60 faucet |
| `max_uses_total` | the leak guard |
| `max_uses_per_customer` | |
| `excludes_sale_items` | default TRUE per ✅ no-stack |
| `created_at` / `created_by` | |

### 5.2 `coupon_redemptions`

`coupon_id, order_id, customer_id, code_used, discount_applied, redeemed_at`

Without this the campaign_name field earns nothing — "did that campaign work?"
is unanswerable, and per-customer limits cannot be enforced.

### 5.3 Checkout

A code field on the checkout page. ⚠️ **Validation and the discount are computed
server-side only.** `cartPricing.effectiveDiscountPct` already refuses a string
`tierPct` specifically so a query parameter can never become a price change
(see its ⚠️ comment) — the coupon path inherits that stance or it is the obvious
way to get free vanities.

Rate-limit the apply endpoint: an unthrottled validator is a code-guessing oracle.

### 5.4 Admin

List with campaign, status, window, uses/limit, discount given. Create/edit.
Per-campaign totals: redemptions, discount given, revenue attributed.

---

## 6. Workstream 4 — GA sales tax, self-maintained table ✅

**The assumption that was corrected first.** Georgia is **destination-sourced**:
the rate follows the delivery address, not BVO's Fulton County location. A flat
7.75% (Fulton-outside-Atlanta) would over-collect in some counties and
**under-collect in others — the direction that carries liability**.

**Decision reversed 2026-12-14.** Stripe Tax was chosen first; the owner then
asked whether a self-maintained table would do, and on checking, it will. Owner
chose the DIY table. The reasoning, and the correction that came with it:

⚠️ **THE CHARTS UPDATE QUARTERLY, NOT ANNUALLY.** The owner's working
assumption was an annual refresh. Georgia DOR republishes the rate chart every
quarter — 1 January, 1 April, 1 July, 1 October — and maintains a separate
"upcoming rate changes" page. An annual refresh would leave BVO charging a stale
rate for up to nine months, silently, in the under-collecting direction as often
as the over. Four refreshes a year is the real commitment, and a missed one
makes no noise.

**Why DIY is reasonable HERE and would not be generally:** BVO owes tax in ONE
state. 159 counties is a small table. The same approach across 50 states is how
businesses end up buying Avalara.

**What the DOR publishes.** A general rate chart organised by **county
jurisdiction code**, with the 4% state portion already folded into each
jurisdiction rate — except Code 803, Fulton (Central Yards), where it is not.
DOR states the rule plainly: tax is due at the rate of the county where the
customer takes delivery.

**The rate table is the easy half. Address → county is the hard half.**
ZIP codes do not respect county lines; a single ZIP can straddle two counties at
different rates, and a published ZIP rate is a MINIMUM rather than an answer.
A ZIP-keyed table would be wrong at exactly the boundaries nobody checks.

✅ **The asset that makes this tractable, found 2026-12-14.**
`src/services/geocodeService.js` already calls the free US Census geocoder on
every order. It currently hits the `locations` endpoint, which returns
coordinates only. The **`geographies`** endpoint — same API, same address, no
new vendor and no per-transaction fee — returns the **county FIPS code**, which
is precisely the key a DOR county table needs. That is an endpoint change to
code already in production, not a new integration.

⚠️ **ATLANTA IS THE REMAINING WRINKLE AND MUST BE TESTED, NOT ASSUMED.** The
city levies its own tax on top of state and county, and the city limits follow
neither county nor ZIP boundaries — Atlanta spans Fulton AND DeKalb, and a ZIP
can be partly inside and partly outside the line. County-level resolution alone
gets Atlanta addresses wrong in both directions. The Census `geographies`
response also carries a place code, so it is solvable; it is listed here as the
thing to verify against real addresses before the feature is trusted, because
getting it wrong is invisible until an audit.

**Still open, not blocking the build:** no official DOR address-level lookup
tool was found to check results against. That is a gap in what was searched, not
a finding that none exists.

**Shape of the build, when it happens:**

1. `ga_tax_rates` table — county FIPS, jurisdiction code, rate, effective-from,
   effective-to. Rows are versioned by quarter, never updated in place, so a
   historical order can always be re-priced at the rate that applied on its own
   date.
2. Census `geographies` lookup → county FIPS (+ place code for Atlanta).
3. A resolver with the same shape as `saleDiscount.resolve`: pure, injectable
   clock, returns 0 for anything it cannot determine.
4. ⚠️ **It must FAIL LOUDLY, not fail to zero.** A tax resolver that silently
   returns 0 for an unrecognised address is the current bug with extra steps.
   An unresolvable GA address should block checkout and alert, not quietly
   undercharge.
5. A scheduled quarterly reminder to refresh the chart, plus a staleness check
   that warns when the newest `effective_to` is in the past.

**Also required:** confirmation with the CPA before any of it goes live.
⚠️ Not tax advice.

Sources consulted 2026-12-14: DOR rate-chart and upcoming-changes pages.

---

## 7. Gates to build

Each follows Rule 14 — execute the rule, do not grep for it — and each gets a
mutation harness proving every check goes RED when its property is removed.

1. `gate_sale_pricing` — resolution of type/value/window; the `max()` against
   bundle and tier; the floor (no negative line); ENUM executed not matched
2. `gate_sale_feed_safety` — the JM importer cannot clear sale columns
3. `gate_coupon_rules` — min subtotal, usage caps, sale exclusion, window,
   status; server-side only; a string value cannot become a discount
4. `gate_tax_destination` — tax derives from the ship-to address, never bill-to,
   never a flat constant

---

## 8. Decisions

### Closed 2026-12-14 ✅

| Decision | Outcome |
|---|---|
| Coupon × Tier | Better of the two (`max`), not a stack — §2.2 |
| Sale × Bundle | Better of the two (`max`) — §2.2 |
| Sale page composition | Keep the 37.5% gap clause; add sale rules alongside it; a **MegaSale label** distinguishes a real markdown — §4 |

Workstreams 1, 2 and 3 are unblocked. 1 is approved to build.

### Still open ❓

| ❓ | Blocks | Why it is not a guess to be made |
|---|---|---|
| Stripe Tax behaviour under manual capture (3 questions, §6) | Workstream 4 only | Every PaymentIntent here is `capture_method: 'manual'`. Searching found Stripe Tax pricing and **nothing** on how it behaves when capture is deferred — whether tax is calculated at authorization or at capture, which figure the Tax dashboard reports for an authorized-but-uncaptured order, and what happens to the tax record when an auth expires uncaptured. An answer assuming automatic capture would be wrong in the one way that costs money, so this needs Stripe's own documentation, not a blog. |
| MegaSale sort position on `/collections/sale` | Nothing — deferred on purpose | Raise once the page carries real sale rules; §4 explains why guessing now is worse than deciding later. |

---

## 9. Not in scope

Shipping is free, so no shipping-tax question. No nexus outside GA, per owner.
Gift cards, store credit and referral codes are not part of this.
