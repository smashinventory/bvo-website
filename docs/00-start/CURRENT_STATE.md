# BVO — CURRENT STATE

> What this site is, what keeps it running, and what is currently wrong with
> it. Written 2026-12-09. This is the "where are we" document — the decision
> log answers "how did we get here" and lives in `docs/history/`.

⚠️ THIS FILE IS DELIBERATELY SHORT. It exists because the docs tree had
grown to the point where nothing answered "what is this and what keeps it
alive" without reading 250 KB of history. If you are tempted to append a
decision, a rollback note or a session summary here — don't. Those go to
`docs/history/CHANGE_LOG_BRIEF.md`. This file only changes when the SYSTEM
changes.

---

## What it is

BathroomVanitiesOutlet.com — an Express + EJS storefront with its own admin,
running on Hostinger under Passenger, against MariaDB.

| | |
|---|---|
| Runtime | Node 18 (`engines: >=18.0.0`); Hostinger's build pins 18.20.8 |
| App | Express 4, EJS 3, `src/server.js` |
| Database | MariaDB 12.3.4, via `mysql2` 3.26.4 |
| Payments | Stripe (Payment Element). Authorize.Net env vars survive but the path is retired |
| Email | Brevo, templates stored in the `email_templates` table |
| Freight | WWEX SpeedShip V4 — LTL and SMALLPACK are separate credential sets |
| Deploy | Push to `main` → Hostinger auto-build (`npm install`, not `npm ci`) → restart |

## What feeds it

Product data is not authored here. It arrives:

- **James Martin** — Salsify FTP drop to a raw IP (`82.25.87.178`, not DNS),
  picked up by `importJamesMartinFeed.js`
- **Huntington Brass** — `importHuntingtonBrass.js`
- **RFL POS** — a second database (`RFLPOS_DB_*`) for inventory
- **Water Creation** — snapshot files, rolled up by `wcMovementRollup.js`

If a feed stops, the catalogue goes stale silently. That is the single most
likely way this site is wrong without anyone noticing.

## What runs on a schedule

Fourteen jobs in `src/jobs/`, invoked by Hostinger cron wrappers — **not** by
the app. `docs/architecture/SERVER_CRON_TOPOLOGY.md` is the authority on what
runs when; it is kept current and is worth reading before touching anything
scheduled.

The ones whose silence costs money: the JM feed import, `cartRecovery.js`,
`reconcileStripeOrders.js`, `shipmentStatusPoll.js`.

## Where configuration actually lives

Three places, and confusing them is a recurring source of bugs:

1. **`.env` on the server** — credentials, hosts, API keys. `DB_HOST` is
   `localhost` there. The local `.env` in this repo points somewhere else and
   is NOT production.
2. **`settings` table via `themeSettings.js`** — anything editable in the
   Theme Editor: copy, colours, section visibility, `contact_email`.
3. **Hardcoded in `src/config/`** — things that must not be editable without
   a review: the revenue rule, claims register, delivery-location logic.

## The deploy trap worth knowing

`public/css/site-bundle.css` is the ONLY stylesheet the storefront loads. It
is a build artefact: `brand.css + site.css + site2.css` plus **only the part
of `site4.css` above the `ORDER MANAGEMENT` banner**. Everything below that
banner is admin-only.

Editing `site4.css` below the banner and expecting a customer to see it is a
silent failure — it has happened twice, most recently 2026-12-09.
`gate_bundle_slice.js` now catches it. Changing the bundle also requires
bumping `?v=` in `main.ejs` and re-recording the hash in
`bundle-version.json`, or returning visitors keep the old file.

---

## ⚠️ What is currently wrong

**The red-gate backlog is cleared: 4 red of 122, all four legitimate.**
Resolved 2026-12-09. The remaining four cannot pass in a dev shell and are
not findings:

| Gate | Why red | Real? |
|---|---|---|
| `gate_canonical_host_live` | needs live HTTP | environment only |
| `gate_model_card_scope_live` | needs live HTTP | environment only |
| `gate_email_templates_have_senders` | needs the DB | environment only |
| `gate_entity_segregation` | `config/segregation.json` unfilled | by design |

### What the eight "stale" gates actually turned out to be

The eight were repointed one at a time, each treated as a real regression
until the code proved otherwise. They were not all the same thing, and the
label "stale" was wrong about three of them:

- **`gate_cutover_config` was CORRECT.** Four files written after it —
  `tradeController`, `cartRecovery`, `stockNotify`, `unsubscribeToken` —
  had copied the canonical host back in as a literal, which is the exact
  defect `siteUrl.js` exists to prevent and which its header predicted
  ("the next file that needs a base URL copies whichever literal it
  happens to see"). The most concrete consequence: every unsubscribe link
  in every sent email baked `https://www.…` and ignored `SITE_URL`
  entirely. **The code was fixed, not the gate.**
- **`gate_deals_banners` had seven checks that could not fail.** They
  executed a *copy* of `fracFromSetting` written inside the gate, so they
  asserted the gate agreed with itself. `saleRule.js` already exported the
  real function for exactly this purpose. One more assertion was enforcing
  a *superseded decision* (`is_deal` leading the sort), which the owner
  deliberately changed on 2026-10-24.
- **`gate_remember_device`'s fixation guard was passing vacuously.**
  `!/customerId/.test('')` is true, so after the carry-list moved to
  `sessionIdentities.js` the check protecting against session fixation was
  asserting nothing — while sitting quietly among red neighbours.
- The other five (`cart_pricing`, `pending_bundle`, `tiers_and_trade`,
  `saved_bundles`, `customer_outreach`) were genuinely stale: the code had
  moved or been strengthened and the assertion pinned a spelling. Three of
  them had a *stronger* implementation than the gate demanded.

### The lesson, because it will recur

Two failure modes produced all of this, and both are invisible in a green
run:

1. **A gate that matches source text rather than executing behaviour**
   breaks on the next refactor. Rule 14 already says this; the eight are
   what ignoring it costs.
2. **A check whose subject has vanished passes.** `indexOf` returning -1,
   a regex against `''`, a word found in a comment instead of in code.
   Three separate instances were found and fixed this day.

So: a repointed gate is not finished until a mutation harness shows each
check going RED when its property is removed, **and** staying GREEN under
the kind of refactor that broke the old version. Harnesses live beside the
gates — `gates/mutate_tiers_and_trade.sh`, `mutate_remember_device.sh`,
`mutate_repointed_2026_12_09.sh` (10/10, 12/12 and 24/24 as of this date).
Anchor mutations on code, never on line numbers: adding one `require` to
`tradeController` silently un-matched three of them within the hour.

Deleting a gate is a legitimate answer if the thing it guarded is gone.
Carrying it red is not.

**Node 18 is EOL**, and dependency CVE fixes are starting to outrun it:
`brace-expansion@5.0.13` sits in the production tree declaring `node 20 ||
>=22`. It does not currently break anything because `ejs` only loads `jake`
for its CLI, never at render time. Moving Hostinger to Node 20 or 22 would
clear it.

**`xlsx@0.18.5`** — HIGH severity, no fix on npm (SheetJS moved to their own
CDN). Production dependency, parses an admin-uploaded file, reachable only by
an authenticated admin, `cellFormula:false` already set. Needs a decision,
not a patch.

**`src/jobs/searchSync.js` does not parse.** A cron expression inside a block
comment closes the comment early. Fails `node --check`. That job cannot be
running and has not been for some time.

---

## Where to look next

| Question | Document |
|---|---|
| What must I never do? | `docs/00-start/CONSTRAINTS.md` |
| What is still outstanding? | `docs/00-start/OPEN_ITEMS.md` |
| What are the numbered Rules? | `docs/00-start/BVO_AUDIT_BRIEF.md` |
| What runs on a schedule? | `docs/architecture/SERVER_CRON_TOPOLOGY.md` |
| How does checkout work end to end? | `docs/CHECKOUT_PAYMENT_LIFECYCLE.md` |
| Why was X done this way? | `docs/history/CHANGE_LOG_BRIEF.md` — grep it, do not read it |
| Everything else | `docs/00-start/INDEX.md` |
