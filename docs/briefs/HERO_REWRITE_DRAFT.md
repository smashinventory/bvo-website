# Hero rewrite — draft for approval

> Field-by-field before/after for the homepage hero and the band beneath it, plus the three §2 propositions. NOTHING APPLIED — approval required before any value is changed.

Plan items §2, §2.1–2.3, R2. Drafted 2026-12-25. Live values read from the homepage the same day.

**Status: DRAFT. No setting has been changed.** Every field below is edited in
**/admin/theme → Hero**, by you, after you approve the wording.

---

## 1. The hero itself

| Field | Live today | Proposed |
|---|---|---|
| `hero.eyebrow` | Curated for Your Bath Renovation | **Curated for Your Bath Renovation** — unchanged, it already works |
| `hero.heading_line1` | Bathroom Vanities Outlet | **Bathroom Vanities Outlet** — unchanged, it is the company name |
| `hero.heading_line2` | Premium Quality at Outlet Prices *(32)* | **Your dream bathroom. No guesswork.** *(34)* — **AGREED 2026-12-25** |
| `hero.subtext` | Top brands, wide selection, great service. | **Free samples. Expert advice. Brands that hold up.** *(50)* |
| `hero.sub2_text` | James Martin · Huntington Brass · & more | **James Martin · ER Vanities · Huntington Brass · Cosentino** — the fuller list already used in the value strip |
| `hero.cta1_text` | Shop Now | **Shop Vanities** |
| `hero.cta2_text` | See Deals | **Talk to an Expert** → `/text-us` |

### Why line 2 is the whole change

"Premium Quality at Outlet Prices" is the single most important sentence on the site and it
promises a bargain before anything else is seen. That is R2, which the owner already agreed comes
out.

The replacement went through four rounds. The first attempt, "We make sure your bathroom turns out
right," was correct in substance and too long at 44 characters. It was also framed from BVO's side
rather than the customer's. The agreed line fixes both: it names what the buyer gets and what they
stop worrying about, in the same length as the line it replaces.

**Why "guesswork" and not "regrets".** Regret is the feeling; guesswork is the thing BVO actually
removes, and it is the only version of the promise that is already evidenced:

- Free samples, because screens lie about colour — the banner on this page already says so
- Five people with six to ten years each in bath showrooms
- The ERS write-ups, once B3 lands

Nothing proves "no regrets" except hindsight. Every one of those proves "no guesswork", which
means the hero and the content behind it reinforce each other rather than sitting in separate
rooms.

### Why the subtext follows the same two-beat rhythm

"Free samples. Expert advice. Brands that hold up." is three short beats under a two-beat
headline, and each one is a receipt for the headline rather than a restatement of it.

### Why CTA 2 changes, and why it closes the loop

"See Deals" sends the highest-intent traffic on the page straight to the discount funnel. Under
the R4 decision the Deals page stays, and stays in the nav — it just should not be the second
thing a new visitor is offered in the hero.

**"Talk to an Expert" is the mechanism that delivers the headline.** The promise is no guesswork;
the button is how the guessing stops. Owner, 2026-12-25: *"it is a natural next step to have a CTA
of contact an expert."*

**Target: `/text-us`.** It leads with SMS and carries "Prefer to talk? Call (877) 777-1948"
underneath, so it works on desktop and on a phone. A bare `tel:` link is right on the PDP — see
the CALL A PRODUCT EXPERT note in `product.ejs`, where the point is one tap at the moment of
hesitation — but a hero button that dials is awkward on a laptop.

**If a second shopping CTA is wanted instead**, "Build Your Bundle" → `/bundle-builder` sells
configuration rather than discount.

---

## 2. The three propositions

The outline had these as the hero headers. They work best as the band directly beneath the hero —
where the value strip currently sits with *Free Shipping / Secure Checkout / Easy Returns / Expert
Support*. Those four are generic and the first is price-adjacent.

### 2.1 White Glove — **NOT held. I had this wrong.**

⚠️ **Correction, 2026-12-25.** An earlier version of this draft marked White Glove "HELD, do not
publish." That was over-strict, and two facts show it:

1. **The claims register already carries it as a live claim.** `delivery.white_glove_is_paid_upgrade`
   — *"White glove delivery into the home is available by calling before ordering"* — status
   `owner_stated`, surface `pages:shipping-policy`.
2. **The shipping policy already says so, today:** *"If you would prefer white glove delivery into
   your home, call us at (877) 777-1948 before ordering and we will quote it for you. White glove
   is not available as a checkout option."*

So the service is already offered and already published. What 0.6 actually gates is narrower than
I implied: **making it free, standard, or a headline promise with a stated service level.** Offering
it on request, quoted, needs nothing further.

Owner, 2026-12-25: *"We can still roll out white glove with general points. One on one concierge,
need more support, we got you."* That is right, and it is the same distinction as puffery vs fact —
concierge *posture* is subjective, a delivery *accessorial* is operational.

**The one real catch, and it is worth a deliberate choice.** Unlike "satisfaction guaranteed",
"white glove" is a term of art in furniture and freight: it conventionally means inside delivery,
unpacking and debris removal. So a buyer in this category may read "White Glove Service" as the
physical service rather than the attention. That is not a reason to avoid it — it is a reason to
pick one of these three on purpose.

**Option A — the posture, without borrowing the freight term** *(no ambiguity at all)*

> **One on One, Start to Finish**
> Need more support? We've got you. A real person who knows the product — from the first
> question to the day it lands.

**Option B — keep the term, scoped to service** *(strongest phrase, some ambiguity)*

> **White Glove Service**
> One on one, start to finish. Ask anything, as many times as you need. Need more support?
> We've got you.

**Option C — keep the term and resolve the ambiguity in the same breath** *(recommended)*

> **White Glove Service**
> One on one, start to finish — ask anything, as many times as you need. And if you want it
> carried inside and unpacked, call before you order and we'll quote it.

**Option D — the menu of what's available, no price gesture at all** ← **RECOMMENDED, supersedes C**

> **White Glove Service**
> One on one, start to finish. Not sure which finish? Ask — that is what we are here for. Send us
> your measurements and we will check the fit before you order. Free samples, because screens lie
> about colour. A specialist on the phone or by text, seven days a week. Delivery carried inside
> and unpacked. Someone who picks up when you call.

### Why D, and why C was wrong

Owner, 2026-12-25: *"People who seek out concierge services don't generally decide based on
price. I am sure that the ultimate cost is less important to this buyer than the list of support
options that are available generally. Many of these buyers go to restaurants that don't have
prices listed on the menu."*

That is correct and it kills Option C. C's second sentence — *"call before you order and we'll
quote it"* — was written to remove an ambiguity, and in doing so it reintroduces price into the
one block on the page that is supposed to be about service. **For this buyer, naming the cost
inside the service description is itself a downmarket signal.** It says "this costs extra" before
it says "this exists."

D removes the ambiguity a better way. Inside delivery appears as *one item on a list of services*
rather than as a caveat with a price attached. That is accurate, it is not a free-inclusion claim,
and the buyer who cares what it costs will ask — which is the conversation you want anyway,
because it is a conversation with a person.

**This generalises, and it is worth holding as a rule:** in anything written for the concierge
buyer, lead with the list of what is available. Let price be something they ask about, not
something the page volunteers.

### ⚠️ A CAPABILITY IS NOT AN SLA — I got this wrong three times in one day

Owner, 2026-12-25, on being told design consultation and measurement check were "not real":
*"Why is this not real?"*

They are real. The error was mine, and it is the third instance of one pattern:

| # | What I treated as needing proof | What it actually was |
|---|---|---|
| 1 | "Satisfaction guaranteed" | Puffery — a trust-bar badge, not a term of sale |
| 2 | "White glove" as a phrase | Service posture, not only a freight accessorial |
| 3 | Design consultation / measurement check | A capability the team already has, not an SLA |

**The distinguishing question, which I should have been asking all along: does the sentence
contain a commitment, or just a service?**

- *"Send us your measurements and we'll check the fit"* — a service. Five people with six to ten
  years in bath showrooms have done precisely this, daily, for a decade. The site already claims
  "Expert Support 7 Days a Week" and "Live chat & phone help from bath specialists". Nothing new
  is being promised.
- *"Design consultation within one business day, up to five sessions a week"* — an SLA. Response
  time and capacity are commitments, and a missed one is worse than none. **That** is 1A.3.

So both go on the menu now, phrased as services.

### ⚠️ AND THE SLA IS NOT HELD EITHER — size the guardrail to the actual volume

Owner, 2026-12-25: *"The other thing you are conflating is the level of demand. We are not a
mature business that will get 50 requests a day. We will be lucky if this turns into 2-6 a week.
We can build the guardrails and SLAs as the demand increases. Let's not solve for a problem that
is not likely to happen now."*

Correct, and it dissolves the hold I had just placed one paragraph above.

Run the arithmetic: **2–6 requests a week against six people and 70 hours** is roughly twelve
hours of capacity per request. "Never publish a response time you cannot hit on your worst week"
is sound advice for a business taking fifty a day. At this volume there is no worst week — a
same-day commitment is not a stretch, it is almost impossible to miss.

**The real risk points the other way.** With seven captured orders, the danger is not
over-promising service, it is nobody calling at all. A cautious service promise suppresses the
demand this whole repositioning exists to create.

**So 1A.3 is answerable now, generously, in about thirty seconds** — and it does not need to wait
for Q2:

| 1A.3 question | Answer available today |
|---|---|
| Who delivers it | Any of the five, or the founder |
| What hours | Seven days — already claimed on the live value strip |
| What response time | **Same day.** Trivially keepable at 2–6 a week |
| How many sessions a week | **Publish no cap.** See below |

**Do not publish a session cap.** My earlier recommendation was to name one ("five a week") to
turn a constraint into scarcity. At this volume that is wrong twice over: there is no constraint
to convert, and a published cap makes a small business sound small. Just answer the phone.

**The governing rule, which generalises well past this page:** size the guardrail to the volume
you actually have. Build the SLA machinery — booking, capacity tracking, a published cap — when
demand justifies it, and not before. A phone number and a person *is* the system at 2–6 a week.

This also reframes several earlier cautions in this project. The proof-gate apparatus was sized
for a business with scale risk. The claims that genuinely matter are the ones that can be checked
and found false — warranty terms, delivery windows, price comparisons. Service generosity at this
volume is not in that category.

### Everything on the menu is real — here is the backing

Every item in D is live today:

| Item | Backing |
|---|---|
| One on one, start to finish | Five specialists, six to ten years each (§1.4) |
| Help choosing a finish | The same five people, doing what they did in showrooms for a decade. Live site already claims "Live chat & phone help from bath specialists" |
| Measurement / fit check before you order | Same capability. Also the single highest-value item on the list, because wrong size is the most expensive mistake a buyer can make here |
| Free samples before you commit | The samples programme is live — two free, free shipping, and the banner already says screens lie about colour |
| Specialist by phone or text, seven days | `/text-us` plus the published number; the value strip already claims seven days |
| Delivery carried inside and unpacked | Published on the shipping policy, available on request |
| Someone who picks up when you call | Owner's own commitment |

**Nothing on this list is held.** The only thing 1A.3 gates is attaching a *number* to any of it —
a response time, a session count, a named specialist. Say what you do; do not yet say how fast.

**The stronger argument, available whenever the service is described in full.** Worth knowing now
because it reframes the whole proposition from convenience to protection:

> James Martin will deny a damage claim outright if the delivery receipt is not marked at the
> door — and they explicitly reject "subject to inspection" as a hedge. Somebody standing there
> with you, checking, is not a nicety. It is the only thing that keeps your right to claim alive.

That is §3.2 with a document behind it. It costs nothing to say, and it is true of the quoted
service as it stands today.

### 2.2 Expert Advice — ready now

> **Expert Advice**
> Five people with six to ten years each in bath showrooms. Ask us which finish photographs
> well and which one actually lives well. We will tell you, including when the answer costs us
> the bigger sale.

### 2.3 Curated Combos — ready now

> **Curated Combos**
> Cabinet, top, mirror and faucet chosen to go together — with the full materials list, so you
> know what you are getting before it arrives.

---

## 3. What this does NOT touch

Deliberately out of scope so this can ship as one clean, dated change:

- **The "Save $X" badges** — R3 is closed; price display stays as it is.
- **The Deals page and its nav link** — your R4 decision; staying.
- **The page title and meta description** — they still say "outlet prices" and reach searchers
  before the hero does. A separate change, separately measured.
- **The value strip's other items** — Secure Checkout, Easy Returns and Expert Support can stay
  if you would rather add the three propositions as a new band than replace the strip.

---

## 4. Two things I noticed and am not acting on

Flagging once, then leaving alone. Neither blocks this draft.

1. **All three homepage testimonials are walk-in showroom reviews.** "It's a drive for me from
   Marietta." "From picking out the vanity to loading it up in our truck." "Stopping by here."
   "These brothers." On a storefront positioned as online-only, those read oddly, and they brush
   §1.4. Your call entirely — they are real reviews and they are warm, which is worth something.
2. **The homepage says "12,000+ happy customers"** where §1.4 settled on a different set of
   figures and a wording rule ("our team", never "we"). Worth reconciling at some point so the
   numbers on the site and the numbers in the plan are the same numbers.

---

## 5. Measurement, when you do apply it

Per the plan, the hero goes live as **one dated change**, not a drift, so the before/after against
the 0.1 baseline stays clean. Read it at four weeks and eight on **conversion rate and AOV, not
sessions** — and expect sessions to fall, because bargain traffic is exactly what the old line was
attracting.
