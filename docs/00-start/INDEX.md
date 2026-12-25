# BVO — DOCUMENT INDEX

> Generated file. Do not hand-edit — run `node docs/00-start/reindex.js`.

Every document for this project. Nothing lives outside `BVO Node.js/docs/`.

**New session:** you have a summary of ONE previous thread. This is all of
them. Read what the task touches BEFORE forming a view.

## ⚠️ READ THESE THREE IN FULL. CONSULT THE REST.

| | |
|---|---|
| `CLAUDE.md` | auto-loaded, working rules |
| `docs/00-start/CURRENT_STATE.md` | what the site is, what keeps it alive, what is wrong with it now |
| `docs/00-start/CONSTRAINTS.md` | the standing "do not do this" list |

Everything else below is REFERENCE — open it when the task touches it,
not before. That distinction is the whole point of this restructure:
on 2026-12-09 the "read before any work" set measured 373 KB, roughly
95k tokens, which a session paid before doing anything. Most of it was
closed history nobody needed. Reading a 98 KB brief to change a CSS
rule is not diligence, it is the reason sessions ran out of room.

**The numbered Rules (8, 9, 10, 11, 13, 14) are in**
`docs/00-start/BVO_AUDIT_BRIEF.md` — not in CLAUDE.md.

Descriptions come from each file's own `> ` line, so they cannot drift
from the document. A row flagged in the Purpose column has no such
line — add one to the top of that file, under its H1, then reindex.

---

## START HERE — three to read, the rest to consult

| Document | Purpose |
|---|---|
| `CLAUDE.md` (repo root) | Working rules, brand canon, process. Auto-loaded by every session. |
| `docs/00-start/BVO_AUDIT_BRIEF.md` | The numbered Rules (8, 9, 10, 11, 13, 14), architecture, the category table and the live DB inventory. Open this before any structural work. |
| `docs/00-start/CONSTRAINTS.md` | Things that must NOT be done, and why. Each one is here because doing it |
| `docs/00-start/CURRENT_STATE.md` | What this site is, what keeps it running, and what is currently wrong with |
| `docs/00-start/OPEN_ITEMS.md` | Outstanding work, numbered. Check here before starting anything — it may already be logged. |
| `docs/00-start/PROJECT_BRIEF.md` | What BVO is, its scope and history, and the owner preferences every session should follow. |
| `docs/00-start/SCOPE_45.md` | The owner's 45-point scope, verbatim and numbered. THE canonical numbering: an item number quoted anywhere — commit, gate, conversation — means the number in this file. Check status here before starting anything in the payment-risk, address or checkout-stage work. |

## ARCHITECTURE — how a thing is built and why

| Document | Purpose |
|---|---|
| `docs/architecture/BVO Cart Page Analysis.md` | Cart page conversion review against industry patterns, with the changes that came out of it. |
| `docs/architecture/BVO_MODEL_BRAND_KEY_BRIEF.md` | Model-group and model-card architecture; why a model card is keyed on (model, brand) and never model alone. |
| `docs/architecture/CARD_CHANGES_2026-09-05.md` | Product card structure — badges, pricing rows, swatches and size chips. |
| `docs/architecture/SEARCH_AND_ORDERING_2026-09-06.md` | Search relevance scoring and result ordering across the storefront and admin. |
| `docs/architecture/SERVER_CRON_TOPOLOGY.md` | Everything scheduled on the Hostinger account: what runs it, what it reads, |
| `docs/architecture/VANITY_SIDEBAR_FILTERS.md` | Vanity collection sidebar: which filters appear, in what order, on both the grid and model-group render paths. |

## DEFINITIONS — settled meanings. Do not re-derive.

| Document | Purpose |
|---|---|
| `docs/definitions/JMV_CATALOGUE_STRUCTURE.md` | Shape of the James Martin catalogue — combos, bases, tops and the component edges between them. |
| `docs/definitions/JMV_COMBO_DEMAND_DEFINITION.md` | Estimated Combo Demand: the estimator, its joins, its four rules, and what is in and out of scope. |
| `docs/definitions/JMV_REVENUE_DEFINITION.md` | MAP revenue basis and the warranty haircut. Signed off — do not re-derive. |

## BRIEFS — feature and integration specs

| Document | Purpose |
|---|---|
| `docs/briefs/ABOUT_PAGE_DRAFT.md` | The four pillars written as finished copy from the owner's own material, plus "What we don't carry, and why". For /pages/about-us. |
| `docs/briefs/BVO_ANALYTICS_OPPORTUNITIES.md` | Top 10 opportunities read off Search Console, GA4 and Clarity on 2026-11-29. Ranked by consequence times likelihood of improvement, not by effort. |
| `docs/briefs/BVO_BRAND_ONBOARDING_PLAYBOOK.md` | Step-by-step playbook for adding a new brand to the catalogue. |
| `docs/briefs/BVO_CHECKOUT_SPEC.md` | Specification for the multi-page checkout, superseding the single-page version. Nothing here is approved for implementation. |
| `docs/briefs/BVO_COMMERCE_STACK_BRIEF.md` | The canonical record of how BVO takes money, what happens to an order between |
| `docs/briefs/BVO_GMC_ADS_STRATEGY.md` | Merchant Center feed requirements and a Google Ads plan for a national launch. Research and proposal only — nothing here is implemented or approved. |
| `docs/briefs/BVO_ISSUE1_BRIEF.md` | Rollout log for colorFamilies.js — the colour family buckets and normalisation. |
| `docs/briefs/BVO_MOBILE_PERFORMANCE.md` | What was actually done to mobile homepage performance, sourced from the commit record and the measurements quoted in those commits. |
| `docs/briefs/BVO_PAYMENT_RISK_AND_CHECKOUT_SCOPE.md` | Approved payment-risk and checkout scope. Owner decisions are recorded inline and dated; a dated decision is not to be relitigated. |
| `docs/briefs/BVO_RFLPOS_SYNC_BRIEF.md` | Design brief for the BVO to RFLpos inventory sync. |
| `docs/briefs/BVO_TYPOGRAPHY_DECISION.md` | The typography decision — Georgia headings, system-ui body — settled 2026-09-24, and why it keeps coming undone. |
| `docs/briefs/HERO_REWRITE_DRAFT.md` | Field-by-field before/after for the homepage hero and the band beneath it, plus the three §2 propositions. NOTHING APPLIED — approval required before any value is changed. |
| `docs/briefs/HOTLINKED_IMAGES_HANDOFF.md` | Which images are still served from hosts BVO does not control. The original list of 14 is mostly closed; the problem has recurred with new entries. Cutover blocker. |
| `docs/briefs/PRICING_COUPONS_SALE_TAX_SPEC.md` | The four pricing workstreams: true per-SKU sale, the sale page onto real markdowns, coupons, and the self-maintained Georgia tax table. |
| `docs/briefs/R3_PRICE_DISPLAY_RESEARCH.md` | Requested research on RH's Member/Regular methodology. Finds that BVO's current MSRP strikethrough carries a different and larger risk than the one R3 was raised about, and that the already-decided free member tier is the fix. |
| `docs/briefs/REVERT_NOTES_2026-09-23.md` | Everything shipped today, newest first, with the exact command to undo each |
| `docs/briefs/SHIPPING_GAP_ANALYSIS.md` | Field-by-field gap analysis between the BVO shipping form and the SpeedShip API. |
| `docs/briefs/SHIPPING_WWEX_BRIEF.md` | WWEX / SpeedShip V4 integration. Read before touching wwexService, shippingController or the shipping admin views. |
| `docs/briefs/SHOPIFY_IMPORT_BRIEF.md` | Standing rules for importing the Shopify catalogue. |
| `docs/briefs/UNTYPED_PRODUCTS_PROPOSAL.md` | Proposal for the 172 untyped products turned up by a Merchant Center review. PROPOSAL only — nothing has been changed. |
| `docs/briefs/WC_MARKET_ANALYSIS.md` | WC national demand arc, seasonality and the RFL store-level comparison, plus the two data-integrity findings that void all pre-2024 RFL revenue and any quote-conversion metric. Read the ⚠️ section before quoting any RFL number earlier than Jan 2024. |
| `docs/briefs/WC_REPORTS_SPEC.md` | Parked spec for a WC analogue of the JMV reports dashboard — models, velocity, colours, sizes and tops from the national inventory feed. Units only, no financials. Not approved; see OPEN_ITEMS #22. |
| `docs/briefs/WHITE_GLOVE_DECISIONS_2026-12-24.md` | All 21 decisions from WHITE_GLOVE_OPEN_DECISIONS.xlsx recorded as data, plus team capacity, plus three corrections where an answer and the code disagree. |
| `docs/briefs/WHITE_GLOVE_POSITIONING.md` | Pointer to the BVO Messaging Enhancement Plan, which lives in Claude Docs and not in this repo, plus the real status of its tasks as verified against the code on 2026-12-18. |
| `docs/briefs/WWEX_SUPPORT_REQUEST.md` | Open integration questions raised with WWEX, and their answers. |
| `docs/briefs/james-martin-feed-analysis.md` | The JM feed: its columns, its quirks, and how each maps into the BVO schema. |
| `docs/briefs/jmv-sync-interface-note.md` | Interface contract for the JMV sync — what each side sends and expects. |

## REFERENCE — policy, legal, launch

| Document | Purpose |
|---|---|
| `docs/reference/POLICY_ANSWERS.md` | Agreed answers to the store policy questions — returns, damage, freight. |
| `docs/reference/POLICY_INTAKE_QUESTIONNAIRE.md` | The questionnaire the policy answers came from. |
| `docs/reference/PRE_LAUNCH_CHECKLIST.md` | Everything that must be true before cutover. |
| `docs/reference/SHIPPING_POLICY_REVISION_2026-10-22.md` | Proposed revision to the Shipping Policy page, for the owner to review and paste into the admin Pages editor. The existing policy is good and is not rewritten. |
| `docs/reference/TRADE_PROGRAM_SPEC.md` | Trade program: eligibility, pricing visibility rules and the gating requirement. |
| `docs/reference/TRADE_TERMS_DRAFT_2026-10-22.md` | Draft Trade Program Terms. Not published and not wired in; needs an owner read and a lawyer's check before it replaces the live version. |
| `docs/reference/URL_CUTOVER_CHECKLIST.md` | The technical sequence for pointing the domain at the Node.js site without losing search traffic. Business and legal items live in PRE_LAUNCH_CHECKLIST. |
| `docs/reference/VENDOR_POLICY_CONSTRAINTS.md` | What each vendor permits and forbids — the constraints our policies must sit inside. |

## AUDITS

| Document | Purpose |
|---|---|
| `docs/audits/AUDIT_2026-09-11.md` | Site audit, 11 Sept 2026 — 404s, SEO, headers, responsive review. |
| `docs/audits/BVO_SECURITY_AUDIT.md` | Security and code-quality audit of the storefront, with findings and fixes. |

## ROLLBACKS — how to undo a specific change

| Document | Purpose |
|---|---|
| `docs/rollbacks/HERO_CURRENT_STATE_2026-09-13.md` | State of the hero before the duplicate-h1 fix, so it can be restored exactly. |
| `docs/rollbacks/HERO_UNWIND_2026-10-06.md` | Written BEFORE any change, at Sam's instruction: *"create a detailed set of |
| `docs/rollbacks/ROLLBACK_hero_bg_video.md` | How to undo the hero background video. |
| `docs/rollbacks/ROLLBACK_jmv_rollup_env.md` | How to undo the jmv_rollup.sh credential conversion. |
| `docs/rollbacks/ROLLBACK_product_variant_selector.md` | How to undo the product page variant selector. |

## HISTORY — what changed, when, and why

| Document | Purpose |
|---|---|
| `docs/history/CHANGE_LOG_BRIEF.md` | The running log of every change, with dates and reasons. Search here first when asking when something broke. |
| `docs/history/JOURNAL_2026-08-29.md` | Work journal, 29 Aug 2026. |
| `docs/history/RESOLVED_ITEMS.md` | Closed work, with the evidence that closed it. Split out of OPEN_ITEMS.md |
| `docs/history/VANITY_MODELS_CUTOVER_NOTES.md` | Notes from the vanity models cutover. |
| `docs/history/VERIFY_QUEUE.md` | ## ⚠️ THIS LIST WAS STALE — READ BEFORE TREATING ANYTHING BELOW AS OPEN |

## ⚠ UNFILED — these folders are not in the section list

Either move them into an existing section, or add the folder to
`SECTIONS` in `reindex.js`.

| Document | Purpose |
|---|---|
| `docs/BVO_GAP_ANALYSIS.md` | Gap analysis across the whole operation, discovery through returns to operator tooling. Every claim checked against the code or the database, nothing inferred. |
| `docs/CHECKOUT_PAYMENT_LIFECYCLE.md` | The artifact of record for checkout and payment. Read before touching checkoutController, capture/cancel, revenue.js or the Stripe webhook. |
| `docs/DEPENDENCY_SECURITY_STATE.md` | Dependency CVE state and the reasoning behind every patch-or-accept decision, written after the 2026-11-18 Hostinger scan reported 41 unpatched packages. |
| `docs/MODEL_DESCRIPTIONS_PREVIEW.md` | Preview of the 45 model landing-page descriptions. Every claim checked against product_attribute_values; features on only some SKUs say 'select sizes'. |
| `docs/QA_SITE_CHECKLIST.md` | Full-site QA checklist, everything short of pressing Pay. Every item is something this codebase has broken before, or something whose failure is silent. |
| `docs/RECOVER_STRANDED_ORDERS.md` | Recovery procedure for the two orders stranded by the 2026-10-21 webhook defect. The two need OPPOSITE treatment — do not treat them alike. |
| `docs/SCHEDULED_jmv_review_figures_refresh.md` | How to create the monthly JMV review-figure refresh. It cannot be created from a chat session; this note exists so nobody tries a third time. |
| `docs/SESSION_HANDOFF.md` | Read first and completely when picking up mid-scope. Context that has been expensively rebuilt between sessions before — do not re-derive or re-litigate it. |
| `docs/baseline/BASELINE_2026-12-05.md` | The dated 'before' picture for the White Glove positioning work (task 0.1), with proof of which database each query actually ran against. |
| `docs/policy/DAMAGE_RESOLUTION_SECTION_DRAFT.md` | Plan item A7. Replaces two paragraphs under 'Damaged or Missing Items' so the remedy reads as James Martin's to choose, with their labour exclusion stated. Owner decision 2026-12-18. |
| `docs/policy/WARRANTY_SECTION_DRAFT.md` | Draft warranty section for /pages/returns-policy. Not published: policy text is legally operative and needs an owner read and ideally a lawyer's. |

---

## WHERE NEW NOTES GO

Do not create a new top-level document. Add to the one that already
governs the area:

| If it is… | It goes in |
|---|---|
| a change that was made | `docs/history/CHANGE_LOG_BRIEF.md` |
| something still outstanding | `docs/00-start/OPEN_ITEMS.md` |
| a rule or architectural decision | `docs/00-start/BVO_AUDIT_BRIEF.md` |
| how a specific feature works | the matching file in `docs/architecture/` |
| a settled definition | the matching file in `docs/definitions/` |

A genuinely new area gets a file in the right subfolder, with a `> `
description line, then `node docs/00-start/reindex.js`. You cannot
forget to index it — the index is generated from what is on disk.

## NOT HERE ON PURPOSE

Different projects, in the parent folder. Do not pull them in:

    RFLPOS_BRIEF.md   RFLPOS_SECURITY_SWEEP.md   rflpos_roadmap.md
    WEBFLOW_BUILD_SPEC.md   PNC_Authorize_Net_*.md

