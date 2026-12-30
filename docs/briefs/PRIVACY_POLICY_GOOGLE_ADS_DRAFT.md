# Privacy Policy — proposed changes for Google Ads conversion tracking

**Status: DRAFT. Nothing has been published.** 2026-12-29.

The policy page is legally operative text and is edited by hand in
`/admin/pages`. Per standing instruction it changes only on the owner's
explicit say-so, **with a backup taken first**.

---

## Why this is needed at all

Current policy, effective 2026-10-30, verified live today:

- The vendor table lists **Google (Analytics and Tag Manager)** with the
  purpose **"Site analytics."** Google is disclosed as a measurement
  vendor and nothing else.
- The **Advertising and Your Opt-Out** section says, in full, "We use the
  Meta pixel on this site." Meta is the only advertising recipient named.
- The word **"hashed" does not appear anywhere** in the document.

Two things we are about to do are therefore not covered:

1. **Google Ads conversion tracking** makes Google an advertising
   recipient, not just an analytics one. Under the same state-law
   reasoning the policy already applies to Meta, that is "sharing" for
   cross-context behavioral advertising.
2. **Enhanced conversions** sends Google a **hashed email address** with
   each conversion. Hashing is not anonymisation — it is a persistent
   identifier Google can match to an account. Sending a customer
   identifier to an ad platform is a materially different disclosure from
   "browsing behavior, device information, approximate location," and the
   current text would not support it.

Enhanced conversions is the single biggest accuracy win available (cookie
loss means a real share of conversions otherwise go unattributed), so the
recommendation is to disclose it properly rather than skip it.

---

## Change 1 — the vendor table row

**Current:**

| Google (Analytics and Tag Manager) | Browsing behavior, device information, approximate location | Site analytics |

**Proposed:**

| Google (Analytics, Tag Manager and Google Ads) | Browsing behavior, device information, approximate location, pages and products viewed, checkouts and purchase values, and a hashed (scrambled) version of your email address when you place an order | Site analytics, and measuring and showing our ads on Google. Unless you opt out. |

Notes on the wording:

- **"hashed (scrambled)"** — "hashed" alone means nothing to a shopper.
  The parenthetical is there so the sentence is honest to a non-technical
  reader, which is the standard a privacy disclosure is held to.
- **"Unless you opt out."** mirrors the Meta row exactly. Same promise,
  same words, because the opt-out genuinely does cover both once the AW
  tag is gated on `adOptOut` as planned.
- The analytics purpose is kept, not replaced. Google is doing both jobs.

---

## Change 2 — the Advertising and Your Opt-Out section

**Current first paragraph:**

> We use the Meta pixel on this site. It tells Meta (Facebook and
> Instagram) which pages and products you view, when you add to cart or
> check out, and the value of a purchase, along with device information,
> IP address and cookie identifiers. We use this to measure whether our
> ads work and to show our ads to people likely to be interested. We do
> not sell your personal information, but under some state privacy laws,
> including California's, this counts as "sharing" for cross-context
> behavioral advertising.

**Proposed replacement for that paragraph, plus one new paragraph after
it:**

> We use the Meta pixel and Google Ads conversion tracking on this site.
> They tell Meta (Facebook and Instagram) and Google which pages and
> products you view, when you add to cart or check out, and the value of
> a purchase, along with device information, IP address and cookie
> identifiers. We use this to measure whether our ads work and to show
> our ads to people likely to be interested. We do not sell your personal
> information, but under some state privacy laws, including California's,
> this counts as "sharing" for cross-context behavioral advertising.
>
> When you place an order, we also send Google a scrambled (hashed)
> version of your email address. This lets Google tell us that an ad led
> to a sale when cookies alone cannot, so we can stop paying for ads that
> do not work. It is scrambled before it leaves our site, Google uses it
> only to match the sale to an ad click, and if you have opted out we do
> not send it at all.

**Current second paragraph** ("You can opt out at any time… Once you opt
out, the Meta pixel is not loaded in that browser."):

Change the one clause to:

> Once you opt out, neither the Meta pixel nor the Google Ads tag is
> loaded in that browser.

**Current third paragraph** ("Meta uses this information under its own
privacy policy…"):

> Meta and Google use this information under their own privacy policies.
> You can also manage ad preferences in your Facebook and Instagram
> settings, and in your Google account's ad settings.

---

## ⚠️ What makes the opt-out sentence true, and what would make it a lie

The sentence "neither the Meta pixel nor the Google Ads tag is loaded in
that browser" is a **promise about code that does not exist yet.**

Today the Meta pixel block in `views/layouts/main.ejs` is wrapped in
`!adOptOut`, and **GA4 is not**. That is defensible while Google is
analytics-only. The moment an `AW-` destination is added, the thing
loading for opted-out visitors becomes an advertising tag, and this
paragraph becomes false.

**So the policy edit and the code change must ship in the right order:**

1. Add the `AW-` config to `main.ejs` **inside a `!adOptOut` guard** —
   not appended to the existing ungated `gtag('config', …)` line.
2. Verify with GPC on that no `AW-` request is made.
3. **Then** publish the policy text.

Publishing first would put a promise on the site that the code does not
keep. `gate_funnel_signals.js` §5 already bans an AW send from the guide
template for this reason; an equivalent check belongs on `main.ejs` when
the tag goes in.

---

## Checklist before publishing

- [ ] Owner has read and approved the wording above
- [ ] Backup of the current `/pages/privacy-policy` content taken
- [ ] `AW-` config live in `main.ejs` behind `!adOptOut`
- [ ] Verified with GPC enabled: no googleadservices / AW request fires
- [ ] `www.googleadservices.com` added to `connect-src`
- [ ] Effective date updated from October 30, 2026
- [ ] Gate added asserting the AW config in `main.ejs` carries the guard

---

## Not a lawyer

This is drafted to match what the code will actually do, in the plain
language the rest of the policy uses. It is not legal advice, and a US
retailer disclosing hashed-identifier sharing to an ad platform is
exactly the kind of paragraph worth having counsel glance at if that
option is available.
