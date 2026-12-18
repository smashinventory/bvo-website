# The 172 untyped products — what they are and what to call them

> Proposal for the 172 untyped products turned up by a Merchant Center review. PROPOSAL only — nothing has been changed.

**Status: PROPOSAL. Nothing has been changed.** Written 2026-11-28 after a
Merchant Center review turned up 171 products Google had crawled off the
site rather than received in the feed.

---

## What was actually wrong

The Merchant Center issue list read:

```
Missing local inventory data   6,243 (97.3%)
Missing shipping weight          171 (2.7%)
Mismatched product availability   70 (1.1%)
Missing product image             13
Invalid image encoding            12
Automatic updates: price          13
Product page unavailable           8
Missing attribute availability_date 1
```

Three data sources feed that account, and they add up exactly:

| Source | Type | Products |
|---|---|---|
| PRODUCTS SOURCE 5 | File (URL) — our `/feeds/google-shopping.xml` | **5,873** |
| Shopify App API | Merchant API — leftover integration | **370** |
| Found by Google | automatic crawl of the website | **171** |
| | **total** | **6,414** |

6,414 is the "needs attention" count. So:

**The 171 "missing shipping weight" products are not missing a weight.**
They are the *Found by Google* source in its entirety — products Google
discovered by crawling the site because our feed does not contain them. A
crawled page carries no shipping weight, so every one flags. Checked
against the database: only **3** active products genuinely lack a weight.

The feed's own header says the same thing from the other side:

```
scanned  6059 active products
included 5873
skipped  186
        172  no product_type     <-- these
         11  no https image
          3  product_type excluded by policy
```

172 skipped for no `product_type`; 171 found by the crawler. Same products.

---

## Why they are untyped

Not a bug. `importJamesMartinFeed.js`, in the product_type block:

```js
// console / console base / floating console → productType stays null;
// grouped by model card later (Boston, Addison, Athena)
```

And the cost was known. `models/Product.js`, on `requireProductType`:

> *Accessories sit in the bathroom-vanities category with no product_type —
> drawer units, wall brackets, storage cabinets, door pulls — so they
> appeared in the shopping grid. At 25" wide, ten of the first twelve cards
> were Bellshire Drawer Units.*
>
> *This also hides the console vanities, which are untyped BY DESIGN. That
> is a real cost, **~28 products**, accepted deliberately as the immediate
> fix. **Typing the accessories is what removes the cost.***

⚠️ **The estimate was ~28. The real number is 172.** And it is dearer than
"hidden from the grid", because `product_type IS NOT NULL` gates four
separate things:

| Where | What breaks |
|---|---|
| `Product.findByCategory` | not in the collection grid |
| `Product.getProductTypesForCategory` | not in the Product Type filter |
| `Product.getAvailableWidths` | not in the width facets |
| `feedController.buildItems` | **not in Google Shopping at all** |

All 172 are James Martin, all priced ($9.99–$1,922), and they already
have shipping weights. One empty column is keeping them out of four places.

---

## Proposed mapping

Counts are from the JM Etail feed in the repo (2022-08-31) and show the
**shape**, not today's exact totals — the current feed will differ and the
live split needs one query. The BVO terms follow the existing canonical
vocabulary in `CATEGORY_TYPE_MAP` and `COMPONENT_TYPES`.

| JM `Product Type` | JM rows | Proposed BVO `product_type` | Sellable on its own? | Note |
|---|---|---|---|---|
| `Console` | 155 | `Single Sink Console` / `Double Sink Console` | **yes** | Split by name, mirroring the existing Single/Double convention. A console vanity *is* a complete vanity — cabinet, top and sink on legs. |
| `Console Base` | 23 | `Console Base` | no — component | e.g. *Boston 20" Stainless Steel Sink Console*. A metal base, not a vanity. |
| `Floating Console` | 42 | `Wall Bracket` | no — component | ⚠️ **JM's own label is misleading.** Every example is a bracket: *Boston 15 1/4" Wall Bracket*. Typing these as any kind of "console" would put brackets in the vanity grid — the exact problem `requireProductType` was added to stop. |
| `Sink` | 4 | `Sink` | no — component | Already in `COMPONENT_TYPES`. |
| `Pedastal` *[sic]* | 2 | `Pedestal Sink` | yes | JM misspells it. Map **both** spellings — correcting only ours leaves these untyped the day JM fixes theirs. |
| `Storage Etagere` | 1 | `Storage Cabinet` | yes | Or its own term if you want it filterable separately. |
| `Medicine Cabinet` | 1 | `Medicine Cabinet` | yes | *Lakeside 25" Mirror (Medicine Cabinet Style)* — a mirrored cabinet; arguably belongs in Mirrors. |
| *(blank)* | 6 | **leave NULL** | — | No basis to guess. Should be surfaced for review, never auto-assigned. |

### The decision this rests on

**Sellable vs component is the real split, and `product_type` alone cannot
express it.** Consoles belong in the vanity grid and in Google Shopping.
Console bases, wall brackets and sinks do not — they are parts, and putting
them in the grid recreates the Bellshire Drawer Unit problem that
`requireProductType` was introduced to fix.

So typing everything is necessary but not sufficient. One of:

- **(a)** Type them all, and have the grid filter on a list of *sellable*
  types rather than on `IS NOT NULL`. Explicit, and the list is reviewable.
- **(b)** Type them all, and set `component_role` on the parts (the column
  already exists in the importer's INSERT), filtering the grid on that.
  Fits the existing schema better.
- **(c)** Type only the consoles and the three one-offs; leave the true
  components untyped. Smallest change, but it keeps `IS NOT NULL` doing two
  jobs at once — which is what made this hard to see in the first place.

Recommendation: **(b)**. `component_role` already exists for exactly this
distinction, and it separates "what is this" from "should it be merchandised",
which is the conflation that produced the bug.

---

## What is NOT proposed here

- **Turning off the "Found by Google" crawl.** It is currently the *only*
  reason these 172 appear on Google at all. Switch it off before fixing the
  feed and they vanish from Shopping entirely. After the fix it becomes
  redundant and can go.
- **The Shopify App API source (370 products).** A separate leftover, and
  the likeliest cause of the 70 availability and 13 price mismatches. Worth
  removing — but *after* the 172 are in the feed, so one change is being
  measured at a time.
- **Any database write.** Nothing here has been applied.

## To finish this, one query is needed

The exact live split by name pattern across the 172, to turn the shape above
into a per-SKU mapping. The phpMyAdmin session expired mid-investigation; the
counts above come from the repo's 2022 feed file and the feed's own header.
