# About Us — paste-ready copy

> The four pillars written as finished copy from the owner's own material, plus "What we don't carry, and why". For /pages/about-us.

Paste into **/admin/pages → About Us**. Back up the current page first.

**Founder name resolved 2026-12-29** from /admin/authors (author id 1): Sam Nazer, Founder. 1B.2 said
*"I am open to naming"* but the name was never given, so it is a placeholder rather than a guess.

---

# The Bathroom Renovation Experts

## We don't sell you a vanity. We make sure your bathroom turns out right.

There is a version of this business that just lists products and waits. Anyone can do that, and
plenty of people are. We would rather be the firm you call when it actually matters which vanity
you pick — because it does matter, and because most of what goes wrong is decided before anything
is ordered.

Here is what we bring to that.

---

## Expertise

Sam Nazer has been in construction services and retail since 1999, with eleven of those years
spent running bathroom remodeling showrooms — the kind where people walk in with a tape measure
and a photo on their phone, and leave with something that fits.

Behind that is a team of five, each with six to ten years in bath showroom retail. Between them
they have handled more bathrooms than most contractors see in a career, and they have seen every
way a job can go sideways: the wall that is out of square, the drain that sits two inches off, the
finish that looked right on a screen and wrong in daylight.

That experience is why we do this online the way we do. Nobody here is reading a spec sheet back
to you.

## Taste

Watch wood tones for twenty years and you learn something. First it was golden oak. Then cherry.
Then mahogany. Then ebony. Now it is natural oak and warm walnut, and somebody is already deciding
what comes after.

White and cream have outlasted all of it.

We are not against a trend — some of the best bathrooms we have sold were firmly of their moment.
But you are buying something you will live with for fifteen years, and we think you deserve to know
which choices age and which ones don't. When you ask us, you will get a straight answer, including
the one that costs us the bigger sale.

## Trust

We carry a lot. We also refuse things, and we will tell you exactly why.

The clearest example is vessel sinks. They were everywhere for a while, and we watched the
problems pile up: they leak at the seal, they eat the counter space you were trying to gain, and
using one puts your hands above your elbows so the water runs down your forearms and into your
sleeves. Undermount sinks have been around for decades and have none of those problems. So we
don't stock vessel sinks, and we would rather lose that order than sell you a daily annoyance.

The same instinct runs through how we handle the parts customers never think about until they go
wrong — freight, damage, claims, warranty. Our terms are written to be read before you buy, not
after something breaks.

## Character

We are a small team that answers the phone. Sam Nazer is a real person whose name is on this,
not a brand voice.

We will not be the cheapest listing you find today, and we are not trying to be. What we will be
is the people who told you the truth about a product, picked up when you called, and were still
here in three years when the soft-close hinge needed a part.

---

## What we don't carry, and why

Most retailers judge themselves by how much they stock. We think a catalogue is also a set of
decisions about what *not* to sell.

### Vessel sinks

Three reasons, and all three come from watching customers live with them:

- **They leak.** The seal between bowl and counter is the failure point, and it is a maintenance
  item for as long as you own it.
- **They are uncomfortable to use.** The bowl sits above the counter, so your hands end up above
  your elbows. Water runs down your forearms and wets your sleeves. You notice it every single day.
- **They take the counter space you were trying to create.** A vessel occupies the surface instead
  of sitting under it.

Undermount sinks have been the standard for decades and avoid all three. We have no interest in
selling you something we would not put in our own bathroom.

---

## Why the warranty is worth reading

A twenty-five-year limited warranty on cabinetry, where most of this category offers one year —
and ninety days is not unusual.

It is not the longest term anybody publishes, and we are not going to pretend otherwise. It is
among the longest, and it is twenty-five times the median. Ask us what it covers and what it
doesn't, including stone tops, and we will tell you before you order rather than after.

---

## Notes for whoever pastes this

- ~~Replace the founder placeholder~~ DONE 2026-12-29 — Sam Nazer, from the Authors record.
- **Do not name the other business anywhere on this page.** §1.4 of the positioning plan: the
  person may be named, the showroom entity may not. `gate_entity_segregation` enforces this on
  templates, but this page lives in the database where the gate cannot reach.
- The warranty figures are computed in `src/config/warrantyComparison.js` — "25 times the median"
  and "among the longest" both come from `standing()`. If those sourced rows change, re-check this
  section before republishing.
- "Among the longest" is deliberate and is the strongest *true* version. See `APPROVED_CLAIMS` in
  that file for the other sanctioned phrasings if you want a different line.
- The team figures say "a team of five" rather than making claims about order or session counts.
  Those figures exist but carry their own wording rule ("our team", never "we") and are not used here.
- Nothing on this page claims BVO has traded since 1999. The *founder* has. Keep that distinction
  if you edit it.
