# White Glove positioning — where the plan lives, and what state it is in

> Pointer to the BVO Messaging Enhancement Plan, which lives in Claude Docs and not in this repo, plus the real status of its tasks as verified against the code on 2026-12-18.

**The plan is not a file in this repository.** It is a three-tab Claude Doc:

<https://claude.ai/artifact/WNpMEDeRW718rTx7QPVGa4>

| Tab | `#fragment` | Dated | What it holds |
|---|---|---|---|
| Tab 1 — the strategy | `#137774e3-5dc3` | 2026-11-23 | Premise · §1 four About pillars · §2 hero and headers · §3 outcome focus · §4 trust proof · §5 three infographics · §6 network · §7 Expert Reviews Section · **§8 decision register, 18 items** · §9 what step two looks like |
| Step 2 — Implementation Plan | `#4ab2b7ae-8af0` | 2026-12-02 | Phase 0 (0.1–0.7) · Gate 1A (commercial) + Gate 1B (raw material) · **Phase 2 streams A–F** · the proof gate G1–G3 · Phase 3 cutover and removals R1–R5 · owner split |
| Phase 0 — Findings | `#a0267ad5-515a` | 2026-12-03 | 0.4 and 0.5 answered, and two corrections to Tab 1 |

Append the fragment to the plain URL to link one tab.

## Why this file exists

Between 2026-11-23 and 2026-12-12 this strategy was written into **code** — `src/config/claims.js`,
`competitorWording.js`, `warrantyComparison.js`, three gates — and into **chat**, but never into
`docs/`. On 2026-12-18 it took most of a session to find again: every search was scoped to this
repo, and the plan has no byte in it. `git log --all --diff-filter=DR`, `git grep`, a full-folder
grep for "White Glove", and the session transcript all returned nothing, because there was nothing
here to return. The 2026-12-09 docs restructure exists to prevent exactly this. This pointer is
the fix; keep it current rather than rediscovering the plan a third time.

The same pattern is already in use next door: `Desktop/RFL Marketing Project/` keeps `.url`
shortcuts beside its Claude Docs. BVO had none.

## Status, verified against the code — not against the plan's own "Not started" column

The plan's status columns are stale. These were checked on 2026-12-18.

### Done, though the plan still says otherwise

| Item | Built as | Evidence |
|---|---|---|
| 0.1 — dated pre-change baseline | `docs/baseline/BASELINE_2026-12-05.md` | Commerce, `site_events`, GA4 and Search Console all captured on a matched window. Its own §3 reads "0.1 is complete." **Stream D is therefore unblocked.** |
| 0.4 — does `site_tagline` render | Phase 0 — Findings tab | Confirmed dead code. `themeSettings.js:266`, editable at `theme.ejs:954`, read by no template. R1 is a hygiene no-op, not a positioning change |
| 0.5 — price/discount/urgency inventory | Phase 0 — Findings tab | **No urgency messaging exists anywhere** — nothing to remove. What exists is 14 "Save $" badges on the homepage and 24 on one collection page |
| D1 — competitive wording research | `src/config/competitorWording.js` | Carries "Plan item D1", checked 2026-12-07 |
| F4 / §5.3 — warranty comparison | `src/config/warrantyComparison.js` | Carries "plan item F4". Records that *"longest warranty in the industry"* is **false** — Signature Hardware also lists 25 years, CNC Cabinetry lists limited lifetime. Compare against the median, never against the best |
| G1/G2 — claims register + gate | `src/config/claims.js` (8 claims) + `gates/gate_positioning_claims.js` + harness | Shipped in `d5843fc`, 2026-12-12 |
| G3 — segregation gate | `gates/gate_entity_segregation.js` + harness + `segregation.example.json` | Shipped in `d5843fc`. **Currently RED** — see below |

### Shipped since, 2026-12-18 to 2026-12-22

| Item | What landed | Commit |
|---|---|---|
| Special-order disclosure | The returns policy claimed special orders were "marked as such on the product page"; nothing on `product.ejs` said so. Now disclosed before checkout, gated, mutation-tested three ways | `c55a673` |
| Damage remedy wording | Paste-ready replacement in `docs/policy/DAMAGE_RESOLUTION_SECTION_DRAFT.md` — states that the remedy is the manufacturer's choice and that labour is excluded. **Still needs pasting into /pages/returns-policy** | `c55a673` |
| **R1 — the dead tagline** | `site_tagline` and its Theme Editor field both removed. It was a control that edited a string no template read | this commit |
| **#371 — the shipping claim** | Two templates contradicted the published policy. `product.ejs` promised "5–10 business days" against the policy's 5–12, unqualified; `bundle-builder.ejs` said "each item ships free" flat out. Both now match the policy | this commit |

**The open questions are now a form, not prose:** `docs/briefs/WHITE_GLOVE_OPEN_DECISIONS.xlsx` —
21 questions with a recommendation and its reasoning against each, a team-capacity sheet, and a
sheet of items already settled so they are not re-raised.

### The one thing blocking a green suite

`gate_entity_segregation` is red for a reason that is a decision, not a defect:

> nothing is listed and `acknowledged` is not true. Either add the entity name, domain and phone,
> or set `acknowledged: true` to record that there is deliberately nothing to list.

It wants `config/segregation.json`. That path is gitignored at repo root (anchored `/config/`)
precisely so the showroom entity name stays out of git — see CONSTRAINTS §1.4. This is a one-time
owner entry, and until it is made the suite cannot go fully green.

### Genuinely not started

- **0.2** NKBA application — the longest clock in the project, and it gates two sections
- **0.3** audit memberships already held (BBB, chamber, builders association, DPHA)
- **0.6** what the carrier contract actually supports for White Glove, and cost per order
- **0.7** where video is shot + the segregation scrub protocol
- **Gate 1A** all four surviving commercial decisions (1A.4 was dissolved by the 3 Dec scope change)
- **1B.1** the 5–10 installation mistakes — the highest-ratio input in the project: one input feeds §1.1, §3.2 and §7
- **A7** align BVO's published delivery policy with JMV's upstream terms
- **R3** the site-wide MSRP strikethrough and "Save $X" badge — owner decision, not an automatic removal
- **R4** the Deals page at `/collections/sale` — a direct conflict with the positioning

## The three findings worth not losing

1. **White Glove is a legal mechanism, not a service nicety.** JMV denies a damage claim outright
   if the bill of lading is not marked at delivery, and explicitly rejects "subject to inspection"
   as a hedge. The white-glove process is what preserves the customer's right to claim at all.
   §2.1 originally framed it as a courtesy; it is stronger than that, and it costs nothing to say.

2. **Stone tops are excluded from the 25-year warranty.** A large part of what BVO sells is not
   covered. Putting "25-year warranty" beside a stone-top combo without that caveat is a false claim.

3. **The most repeated bargain word on the site is the company's own name.** "Bathroom Vanities
   Outlet" is the H1 and the domain. §2 can change the tagline, the title and the hero; it cannot
   change that, and no proof gate will catch it. The repositioning has to be carried by proof and
   content rather than by vocabulary.

## Expect sessions to fall

If the repositioning works, bargain traffic leaves and revenue per session rises. Read against the
0.1 snapshot at four weeks and again at eight — on conversion rate and AOV, not sessions. A traffic
dashboard will read this as a failure for the first month or two.
