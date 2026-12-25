# White Glove — the owner's answers, 2026-12-24

> All 21 decisions from WHITE_GLOVE_OPEN_DECISIONS.xlsx recorded as data, plus team capacity, plus three corrections where an answer and the code disagree.

Source: `docs/briefs/WHITE_GLOVE_OPEN_DECISIONS.xlsx`, returned filled in on 2026-12-24.
Answers are quoted as given. Where I have added anything it is marked **Claude:**.

---

## Gate 1A — the commercial model

| Ref | Decision |
|---|---|
| **1A.1** Member tier | "Free tier. Revisit paid in Q2 once the list is over 500." |
| **1A.2** Elite offer | "Let us defer this until Q2 — However, to answer the question the 250 is not refundable. Credit does expire in 12 months." |
| **1A.3** Concierge | "We will decide at the end of Q1 or Q2 depending on sales." |
| **1A.5** The three ladders | "Ok — One ladder it is." |

**Claude:** 1A.1 and 1A.5 are settled and unblock work now. 1A.2 and 1A.3 are deferred,
which means **all of §5 and most of §3 stay blocked** — no Elite page, no process graphic, no
membership-tier graphic, no concierge claim. That is a legitimate choice, but it should be a
known one: Stream F has no entry condition until Gate 1A closes, and §3.1 Concierge Service
cannot be written at all. The free tier does let the list start building in the meantime, which
is the thing 1A.2 needs before it can be priced sensibly.

## Gate 1B — the raw material

| Ref | Decision |
|---|---|
| **1B.1** Installation mistakes | "I have given you this before — find it in the chat session notes — it is from within the last 5 weeks." |
| **1B.2** Name the founder | "I am open to naming." |
| **1B.3** Refuse-to-carry | "I have given you this before — find it in the chat session notes — it is from within the last 5 weeks." |

### 1B.3 — FOUND. This is publishable material.

Recovered from an earlier session in this conversation's transcript, in the owner's own words:

> We do not sell vessel sinks because we do not want to have poor customer experience.

With the reasoning, given separately:

> Vessel mounted sinks became all the rage in recent years, but maintenance issues (leaking
> sinks), comfort of use (hands above elbows causes water to travel down a person's arms and
> wetting their sleeves), and hogging of counter space have been a short lived fad — undermount
> sinks have been around for decades and avoid the issues caused by vessel sinks.

**Claude:** that is three named, checkable failure modes plus a durability argument. It is enough
to write "What we don't carry, and why" on its own. The hands-above-elbows detail is the kind of
thing only somebody who has sold these knows, which is exactly what §1.1 Expertise needs.

### §1.2 Taste — also found, and it is a stronger argument than the plan had

> Wood tones have changed over the last 2 decades. First came golden oak, then cherry, then
> mahogany, then ebony, now natural oak and warm walnut. While colors like white and cream have
> lasted over the decades.

**Claude:** this is the Taste pillar's whole case in three sentences, and it is checkable against
any twenty-year-old catalogue. It also sells the catalogue BVO actually carries.

### §1.4 Character — found

> As the founder, I have been in the construction services, and retail business since 1999 — with
> 11 years operating bathroom remodeling goods showrooms. My team has 5 experienced members
> ranging from 6-10 years of retail showroom experience with bathroom remodeling goods.

Combined with 1B.2 ("I am open to naming"), the About page can now be written. The §1.4
constraint still binds: **the person may be named, the showroom business may not.**

### 1B.1 — NOT FOUND, and not findable from here

**Claude:** I searched properly before saying so. Extracted all 5,444 user messages from this
conversation's 1.39 GB transcript, de-duplicated to 5,009, and swept them for installation,
plumbing and failure-mode language — `rough-in`, `P-trap`, `wall out of square`, `drain height`,
`measure twice`, `mistake`, `goes wrong`. The 31 messages containing "mistake" are all about
this project's own bugs, not about bathroom installation. I also listed every other local session:
there are seven, and they are video scripts, PPC, a MacBook error and a marketing-skills overview.

An early keyword count suggested hits, which was my own grep commands being echoed back into the
transcript and matching themselves. Corrected before reporting.

So the list exists, but in a session this machine cannot reach — most likely the same
claude.ai web conversation that holds the plan document itself. **Paste it into chat, or point me
at the conversation, and all three dependent sections unblock at once.** It remains the
highest-ratio input in the project: §1.1, §3.2 and §7 all come from it.

## Phase 0

| Ref | Decision |
|---|---|
| **0.2** NKBA | "I will apply Jan 4th to have a full year membership." |
| **0.3** Existing memberships | "None currently" |
| **0.6** White Glove carrier cost | "I am waiting for pricing, however our rep said to expect an approximate 75-150 extra depending on conditions like upstairs vs main floor, distance (ex: going around the house to enter the basement)." |
| **0.7** Video location + scrub | "It will be taken at our offices in Roswell. There will be no other brand or logo seen in the video (Renovate for Less, etc)." |

**Claude:** 0.3 closes the §4 badge row until NKBA lands in January — so the footer badge slots
(A6) have nothing to hold yet and should not be built as empty furniture.

On 0.6: $75–150 per order is a real number and it is worth noting what it does to the offer. On a
$2,000 vanity that is 4–8% of the ticket, which is survivable as a paid upgrade and is not
survivable as a free inclusion at current margins. The claims register keeps "White Glove
delivery" blocked until the written quote arrives, not the verbal one.

## Streams A, B, E

| Ref | Decision |
|---|---|
| **A5** Customer photos | "None currently, but I would like to create the framework for when they come in so that I just have to upload one and it will begin to show." |
| **B4** ERS grading | "Yes — we were thinking a rating based on 5 factors. 1. Material 2. Design 3. Hardware 4. Coating/finish 5. Innovative Features" |
| **B5** ERS scope + cadence | "We will start with 4-5 from the top 10 sellers list (model vs exact sku). Then 2-3 per month until we have the top 15 models done. Then we will do the remaining based on request." |
| **E1** Combo images | "We will do a mix. We will try to use mostly live footage from ERS videos in our collateral. We also have a plethora of high quality professional photography from JMV." |
| **E3** Combo maintenance | "This is automatically handled by our nightly cron job." |
| **E4** AI visualization | "Phase 2" |

**Claude on B4:** five factors, equal weight, is exactly the recommendation — and these five are
better than generic ones because four of them are physically inspectable with the product in hand,
which is the advantage nobody reviewing from a photo has. "Innovative Features" is the soft one;
it will need a written definition or it becomes a place to hide a score.

**Claude on E1:** using ERS footage as the source for combo imagery is better than either option
I offered. It means the proof content and the merchandising content are the same shoot, so Stream
C feeds Stream E as well as Stream B. That makes C2 (filming) the real bottleneck for three
streams, not one.

**Claude on A5:** "framework first, photos later" is the right order and it is buildable now
without any further input — the upload path, the gating so an empty gallery renders nothing, and
the permission record. Worth doing while waiting on customers.

## Phase 3 — what comes off

| Ref | Decision |
|---|---|
| **R3** Save $X badge | "Ok with your suggestion — However, even RH has a Regular / Discount price methodology. Theirs is Member price / Regular Price. I would like you to do more research and make further suggestions." |
| **R3** — CLOSED 2026-12-25 | "Let us hold off for now. We can keep the current price display structure and drive value via service level vs price level for member vs non-member." |
| **R4** Deals page | "Even RH has a sale/deal section. I do not see the need to remove the link from the main nav. I do agree that we should not advertise it to high end buyers." |
| **R5** Bargain keywords | "We can have multiple target audiences with differing talking points. Home Depot shoppers still buy JMV cabinets. So we can do ads targeting upper echelon clients and mid-income audiences too. However, our story, landing page, etc will be geared to the upper echelon. We can drop mid-income campaigns onto the deals page." |

**Claude:** R5 is a better answer than my recommendation was. I framed bargain keywords as a leak
to be stopped; segmenting by audience with the Deals page as the mid-income landing surface keeps
the revenue and protects the positioning, provided the two funnels never cross. That makes the
Deals page load-bearing rather than vestigial, which also settles R4 — and means it should NOT be
retired. **R3 research is outstanding and is mine to do.**

## Gates

| Ref | Answer |
|---|---|
| **G3** segregation.json | "I don't quite understand what this means. Are you referring to retail location? This is an online only business." |

### Claude: this answer rests on a misunderstanding, and the owner's own earlier words resolve it

G3 is not about a BVO retail location. BVO is online-only and nothing here disputes that. It is
about the **other business** — recorded earlier in this conversation, in the owner's own words:

> We still own and operate as a separate division/entity. BVO however is set up as an ecommerce
> business.

> We are trying to segregate the 2 businesses as to have differing pricing tiers, story telling,
> strategy and accounting.

The 0.7 answer on this very form names it in passing while describing the video scrub protocol.
So there **is** an entity to segregate, which means `acknowledged: true` would be false:
it records "there is deliberately nothing to list."

What the file is for: once the name, domain and phone are listed, `gate_entity_segregation` can
mechanically assert that no rendered template names that business, no link points at its domain,
and the schema stays `Organization` / `OnlineStore` with no `LocalBusiness` and no `openingHours`.
Set to `true` instead, the gate passes while checking nothing — which is the failure mode the
whole proof-gate idea exists to prevent.

`config/` is gitignored at repo root (anchored `/config/`) specifically so this file never reaches
GitHub. See CONSTRAINTS §1.4. It is a local file, three fields, and it stays on the machine.

### Claude: E3 is right about the bundle builder, and does not cover the two cases that matter

Verified rather than assumed. `importJamesMartinFeed.js:1233` sets
`is_active = (rowStatus !== 'active' || finalPrice === 0) ? 0 : 1`, and `bundleController`
filters every query on `is_active = 1`. So a SKU **that James Martin marks discontinued in the
feed** does drop out of the bundle builder overnight, with no human involvement. That part of the
answer is correct.

Two things the nightly job cannot do:

1. **A SKU that silently vanishes from the feed is not marked discontinued — it is just absent.**
   Nothing currently deactivates it. That is open items #345 and #347, and #347 is deliberately
   worded "surface feed-absent SKUs for review (never auto-hide)", because auto-hiding on absence
   would empty the catalogue the first time a feed arrives truncated.
2. **§2.3 curated combos are not BVO products.** The materials list names third-party items —
   paint codes, tile, hardware. A discontinued Sherwin-Williams colour is not in the James Martin
   feed and no cron can see it. That is precisely what register item 8 was asking about, and it is
   still unanswered.

So the honest position: BVO SKUs inside the bundle builder are handled; a published curated
materials list naming outside products is not, and will go stale silently.

---

## Team and capacity — the ownership column is re-cut

Six people, 70 hours a week between them.

| Person | Hours/wk | A5 photo outreach | C2 filming | B3 ERS drafts |
|---|---|---|---|---|
| SN | 20 | Yes | Yes | Yes |
| IN | 10 | Yes | Yes | Yes |
| MN | 10 | Yes | Yes | Yes |
| TS | 10 | Yes | — | — |
| NS | 10 | Yes | — | — |
| NA | 10 | Yes | — | — |

**Claude:** this changes the critical path. The plan assumed two people and concluded the owner's
time was the bottleneck. With three people able to film and draft ERS write-ups, **streams A, B
and C can run in parallel from the start** rather than queueing behind one person.

Concretely: C2 filming is now a three-person job rather than the owner's, and because E1 sources
combo imagery from the ERS footage, that one shoot feeds Streams B, C and E together. B3 drafts
can be split three ways against the B4 rubric once that rubric has its written definitions.

The owner's remaining irreducible items are the ones no staff member can do: **1B.1**, Gate 1A's
money decisions, and the NKBA application.

---

## What this unblocks, and what is still blocked

**Unblocked now:**

- "What we don't carry, and why" — 1B.3 is answered in full
- The About page / §1.4 Character — founder background, team, and naming approved
- §1.2 Taste — the wood-tone argument
- A5 framework — upload path and gating, photos later
- B4 rubric — five factors, pending written definitions
- B5 scope — 4–5 of the top 10 models, then 2–3 a month
- One ladder (1A.5), free tier (1A.1)

**Still blocked, and on what:**

| Blocked | Waiting on |
|---|---|
| All of §5, §3.1 Concierge, the Elite page | Gate 1A — 1A.2 and 1A.3, deferred to Q1/Q2 |
| §1.1 Expertise, §3.2 Problem Avoidance, §7 ERS backbone | **1B.1** — exists, not reachable from this machine |
| "White Glove delivery" as a published phrase | 0.6 — written carrier quote, not the verbal $75–150 |
| §4 trust badges | 0.2 — NKBA, applying 4 January |
| ~~R3 final call~~ | **Closed 2026-12-25** — price display unchanged, membership earns service not price. See R3_PRICE_DISPLAY_RESEARCH.md |
| A green gate suite | `config/segregation.json` — see above |
| Curated combo staleness | Register item 8 — third-party items, still open |
