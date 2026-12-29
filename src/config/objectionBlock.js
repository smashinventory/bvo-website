'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   objectionBlock.js — the standing objection module, defined once.
   Build-plan item 3.2. Keyword plan §2.4(ii).

   ── WHY A STANDING MODULE AND NOT PER-PAGE COPY ──
   The fears do not appear in the search volume. All 8,240 rows of the
   export were searched for shipping, freight, delivery, damage, returns,
   warranty, refund, trust, legit, reputable, free shipping: ZERO keywords
   and zero volume in every one of those categories. Buyers do not search
   their worries at the category level — they search the product and carry
   the worry in silence.

   So someone searching `60 inch double sink vanity` has every one of these
   fears and typed none of them. The answer is one module on every landing
   page, reordered per page rather than rewritten. Without it, each new
   long-tail term needs a bespoke page, and the honest prediction is that
   those pages never get built.

   ── WHY THE COPY IS HERE AND NOT IN THE DATABASE ──
   Deliberate, and it is the opposite of the choice made for the vendor
   hub. gate_positioning_claims.js reads repo files and cannot read the
   `pages` table, so CMS copy is ungated. This block appears on dozens of
   landing pages and carries the same operational promises as the hub, so
   it goes where a gate can see every word of it.

   ── ORDER IS THE ARGUMENT (§2.4) ──
   The expert leads. Not because it reads well, but because "am I picking
   the right one" is the biggest fear and the only one a big box
   structurally cannot answer. Construction proof goes LAST: it is
   substantiation, and leading with it argues the cabinet is good, which
   every dealer claims and no anxious buyer is reassured by.

   ── THE PROMISES ARE OPERATIONAL, CONFIRMED 2026-12-28 ──
   Photo review of plumbing, door swing / toilet clearance check, and
   faucet drilling match are all things BVO does every time, on request.
   Hours and channels are stated; response time deliberately is not.
   "The same person who took your order fixes it" is NOT guaranteed and
   must not appear — the structural claim is used instead. A gate asserts
   all of this.
   ═══════════════════════════════════════════════════════════════════════ */

/* Hours are NOT written here. {{contact_hours}} is substituted at render
   time from settings.global.contact_hours, the same single source the
   vendor hub uses. themeSettings.js records what two copies cost: a
   customer read Saturday 5:30pm on one page, called, and reached nobody. */
const HOURS_TOKEN = '{{contact_hours}}';

/* Each block is keyed so a page can name the order it wants. `body` is
   HTML because these carry proof links, and a claim that links to its own
   evidence stops being a claim (§8.4). */
const BLOCKS = {

  /* 1 — THE EXPERT. First on every page, always. The §2.3b rule: naming
     the specific mistake is what converts, because that is how the reader
     learns there was a mistake available to make. "Expert support" as a
     phrase does nothing. */
  expert: {
    key:   'expert',
    title: 'Not sure you are picking the right one?',
    body:
      '<p>Our team includes former builders and contractors — people who have '
      + 'actually built bathrooms, not only sold furniture. Send us the two you '
      + 'are weighing and we will tell you which one we would put in our own '
      + 'house, and why.</p>'
      + '<p>The kind of thing a person catches and a filter cannot: marble in a '
      + 'kids&rsquo; bath will stain, and at 60 inches a double sink leaves about '
      + 'eight inches of usable counter each side. '
      + '<a href="/pages/why-buy-from-bvo">How we work, in full</a>.</p>'
      + '<p>Phone, text and email. <strong>' + HOURS_TOKEN + '</strong>. '
      + '<a href="/text-us">Text us a photo or a question</a>.</p>',
  },

  /* 2 — FIT. ~15,000/mo of narrow/shallow/depth terms sit behind this one
     fear, and it is the only block with that much direct volume. */
  fit: {
    key:   'fit',
    title: 'Will it actually fit?',
    body:
      '<p>Depth, width, door swing and plumbing offset are four separate ways a '
      + 'vanity that measures fine on the wall still does not work. Send us your '
      + 'measurements — or a photo of the wall behind where it goes — and we '
      + 'will check it before you order.</p>'
      + '<p><a href="/inspiration/bathroom-vanity-measuring-mistakes">The ten '
      + 'measuring mistakes we see most</a> · '
      + '<a href="/inspiration/bathroom-vanity-depth-guide">how depth actually '
      + 'works</a></p>',
  },

  /* 3 — DELIVERY. The silent three-week freight wait is where trust dies
     (§2.3b, "during"). */
  delivery: {
    key:   'delivery',
    title: 'How it gets to you',
    body:
      '<p>A vanity is around 300 pounds on a freight pallet, so it ships by '
      + 'appointment with a lift gate — a freight truck has no other way to get '
      + 'it off the deck. We inspect before dispatch, and you will know where it '
      + 'is rather than wondering for three weeks.</p>'
      + '<p>At the door: look at the crate before you sign. Note anything you see '
      + 'on the delivery paperwork, even if it looks minor.</p>',
  },

  /* 4 — DAMAGE. B pillar. The promise is that BVO chases the carrier, not
     the customer — that is the part competitors quietly omit. */
  damage: {
    key:   'damage',
    title: 'If it arrives damaged',
    body:
      '<p>It happens across this whole industry, to every seller. What matters is '
      + 'what follows: you send us photos, and <strong>we file the carrier '
      + 'claim</strong>. Not you.</p>'
      + '<p>The timing that protects your claim is written down — '
      + '<a href="/pages/returns-policy">our damage and returns terms</a>. Worth '
      + 'reading before you buy from anyone.</p>',
  },

  /* 5 — COST. C pillar. "No surprises", never a price claim: BVO is not
     the cheapest and the copy says so, which is the more credible move. */
  cost: {
    key:   'cost',
    title: 'What it really costs',
    body:
      '<p>Cabinet, top and sink are one price — not a cabinet price with the top '
      + 'discovered later. Freight is stated before you pay rather than estimated '
      + 'after, and the return terms are written down rather than described.</p>'
      + '<p>We are not the cheapest place to buy a vanity. What we will do is make '
      + 'sure the number you see is the number.</p>',
  },

  /* 6 — CONSTRUCTION. LAST, deliberately. Substantiation under the other
     five, never the lead: every dealer claims quality, so it persuades
     nobody until the reader already believes the rest. */
  construction: {
    key:   'construction',
    title: 'Why these cabinets',
    body:
      '<p>Solid-wood, furniture-grade construction rather than the '
      + 'particleboard-cored units that dominate the big-box price points. That '
      + 'is a difference you can check yourself on any vanity, ours or anyone '
      + 'else&rsquo;s: <a href="/inspiration/real-wood-bathroom-vanity-guide">how '
      + 'to tell real wood from a photograph of wood</a>.</p>',
  },
};

/* The default order. `expert` first and `construction` last are not
   stylistic preferences — see the header. A page may reorder the middle
   four; resolve() enforces the two ends. */
const DEFAULT_ORDER = ['expert', 'fit', 'delivery', 'damage', 'cost', 'construction'];

/**
 * Resolve the blocks for a page.
 *
 * @param {string[]} [order] preferred key order. Unknown keys are dropped,
 *        missing keys are appended in DEFAULT_ORDER position, and the two
 *        fixed ends are forced back into place whatever the caller asked
 *        for. A caller that puts construction first has misunderstood the
 *        module, and silently correcting it is better than rendering an
 *        argument that does not work.
 * @returns {{key:string,title:string,body:string}[]}
 */
function resolve(order) {
  const want = Array.isArray(order) && order.length ? order : DEFAULT_ORDER;
  const seen = new Set();
  const keys = [];
  for (const k of want) {
    if (BLOCKS[k] && !seen.has(k)) { seen.add(k); keys.push(k); }
  }
  for (const k of DEFAULT_ORDER) {
    if (!seen.has(k)) { seen.add(k); keys.push(k); }
  }
  // The two fixed ends.
  const mid = keys.filter(k => k !== 'expert' && k !== 'construction');
  return ['expert', ...mid, 'construction'].map(k => BLOCKS[k]);
}

/**
 * What a collection render actually needs: resolved, hours substituted,
 * or null when this page should not carry the module at all.
 *
 * ── WHY THIS EXISTS RATHER THAN TWO CALL SITES ──
 * collectionsController renders 'pages/collection' from THREE places: the
 * model-group branch returns at ~line 989, and the general path falls
 * through to ~1772. On 2026-12-28 a landing-page fix was written into the
 * second path only, shipped green, and did nothing on the model-group
 * collections because that branch had already returned 573 lines earlier.
 * One function, called from every render, is the fix that stuck — the
 * same reasoning that produced src/utils/filterLanding.js.
 *
 * @param {object} res      express res — for res.locals.settings
 * @param {object|null} landing  the resolved filter-landing record, if any
 * @param {string[]} [order]     optional per-page ordering
 * @returns {object[]|null}
 */
function forRender(res, landing, order) {
  /* LANDING PAGES ONLY. The module answers the fears of someone who
     arrived on a specific term with money in hand. On /collections/
     bathroom-vanities — 4,549 products, a browse — it would be six
     reassurance panels under a wall of grid, which is noise. */
  if (!landing) return null;

  const hours = (res && res.locals && res.locals.settings
              && res.locals.settings.global
              && res.locals.settings.global.contact_hours) || '';

  return resolve(order).map(b => ({
    key:   b.key,
    title: b.title,
    /* One substitution, in one place, from the one setting — the same
       rule pagesController follows for the vendor hub. If hours are
       unset the token is replaced with nothing rather than printed raw
       at a customer. */
    body:  b.body.split(HOURS_TOKEN).join(hours),
  }));
}

module.exports = { BLOCKS, DEFAULT_ORDER, HOURS_TOKEN, resolve, forRender };
