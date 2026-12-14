# Pricing: coupons, true sale, GA tax — SPEC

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
| Sale × Bundle | **Better of the two** (`max`) — consistent with existing bundle×tier | ❓ assumed, confirm |
| Bundle × Tier | Better of the two (`max`) | existing behaviour |
| Coupon × Sale item | **No stack** — sale lines excluded from coupon | ✅ owner |
| Coupon × Bundle | **Stacks** | ✅ owner |
| Coupon × Tier | ❓ **not yet decided** | ❓ |
| Coupon × free samples | Samples are a credit, not a discount — unaffected | proposed |

❓ Two gaps above. Coupon × Tier especially: a Platinum member with a coupon is
the likeliest real-world combination and the rule is currently undefined.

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

Today's admission rule mixes a real signal (`is_deal`) with a fake one (the
MSRP−MAP gap ≥ 37.5%). Proposed:

```
p.is_active = 1 AND ( active sale rule today
                      OR p.is_deal = 1 )
```

…dropping the percentage-gap clause, so `/collections/sale` means "genuinely
marked down" rather than "has a wide MAP gap".

❓ **This changes what is on the page, possibly to very little at first.** The
page currently populates off the 37.5% rule; if few SKUs get a sale rule on day
one, the page empties. Options: keep the gap clause behind a Theme Editor
toggle, or stage the cutover. Needs a decision, and the Deals page has SEO
history (task #365, #366) so an empty page is not free.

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

## 6. Workstream 4 — GA sales tax via Stripe Tax ✅

**The assumption that was corrected.** Georgia is **destination-sourced**: the
rate follows the delivery address, not BVO's Fulton County location. Marietta is
~6%, inside the City of Atlanta ~8.9%. A flat 7.75% (Fulton-outside-Atlanta)
would over-collect in some counties and **under-collect in others — the
direction that carries liability**. Owner chose Stripe Tax over a flat rate and
over a self-maintained ZIP table. Right call: Stripe already processes payments,
and it removes "the rate chart went stale" as a silent failure mode.

❓ **UNRESOLVED AND BLOCKING FOR THIS WORKSTREAM.** Every PaymentIntent is
created `capture_method: 'manual'` (`stripeService.js:343`), authorised at order
time and captured later by an admin (`admin.js:144`). A web search on
2026-12-14 found Stripe Tax pricing (~$0.50/txn API, 0.5% no-code) but **nothing
describing how Stripe Tax behaves with manual capture**. Before any code:

1. Does the Tax Calculation API attach to a PaymentIntent that is authorised now
   and captured days later?
2. The authorised amount must include tax, which changes the auth figure and
   therefore interacts with the ~7-day authorisation expiry and the existing
   re-confirmation flow.
3. If the captured amount differs from the authorised amount, which figure is
   the tax Transaction recorded against?

These go to Stripe's own docs, not a third-party blog.

**Also required:** a GA tax registration configured in the Stripe Dashboard, and
confirmation with the CPA. ⚠️ Not tax advice.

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

## 8. Decisions still open

| ❓ | Blocks |
|---|---|
| Coupon × Tier stacking rule | Workstream 3 |
| Sale × Bundle — confirm `max()` | Workstream 1 |
| Sale page: drop the 37.5% gap clause, or keep it behind a toggle? | Workstream 2 |
| Stripe Tax behaviour with manual capture (3 questions, §6) | Workstream 4 |

---

## 9. Not in scope

Shipping is free, so no shipping-tax question. No nexus outside GA, per owner.
Gift cards, store credit and referral codes are not part of this.
