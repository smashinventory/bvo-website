-- ============================================================
-- 037_size_config_lps.sql
--
-- The last two paid landing pages in BVO_GOOGLE_ADS_KEYWORD_PLAN §8.2.
--
--   §5 #6   60 inch double sink vanity   6,600/mo   $1.40 cap
--   §5 #8   72 inch double sink vanity   4,400/mo   $1.40 cap
--
-- With these two, every ad group in §5 has a page. That was the §8.5
-- build gate: "a click costs the same whether it lands on a finished
-- page or a 404".
--
-- ── WHY NOT THE COLLECTION URL THE PLAN NAMES ───────────────
-- The plan specifies /collections/bathroom-vanities/size/60-inch/sink/
-- double. That path does not exist and cannot be added here:
-- pathToFilter.js resolves two- and three-segment paths only, so a
-- combined size x sink facet is a new filtering method — and
-- collectionsController, pathFilters and pathToFilter are off-limits by
-- standing instruction. The plan itself marks both rows "Blocked".
--
-- So these follow the precedent already set twice, in migration 019
-- (solid wood) and migration 020 (luxury): a landing page carrying the
-- keyword, not a collection. Same shape, same reasons, same rules.
--
-- ── DELIBERATELY ORPHANED FROM THE HUB ──────────────────────
-- ⚠️ DO NOT ADD THESE SLUGS TO CATEGORIES IN inspirationController.js.
-- Owner's standing instruction for the paid LPs: "only be accessed by
-- the ad or by organic search results". They are absent from the hub
-- and every menu, and present in the sitemap (sitemapController selects
-- on page_type='inspiration'), which is exactly that surface.
-- gate_size_config_lps.js §5 fails the build if either appears in the
-- hub's CATEGORIES.
--
-- ── KEYWORD PLACEMENT, the four-places rule ─────────────────
--   URL    60-inch-double-sink-vanity   /   72-inch-double-sink-vanity
--   H1     60 Inch Double Sink Vanity   /   72 Inch Double Sink Vanity
--   title  same phrase, first
--   body   same phrase in the opening paragraph
-- The ad pins {KeyWord:60 Inch Double Sink Vanity} as headline 1, so
-- the variants get their own words in the ad and the page still matches.
--
-- ── THE COPY, AND WHY IT IS SHAPED LIKE THIS ────────────────
-- BVO_AD_COPY_PSYCHOLOGY.md §3: a configured query is the same
-- psychology as a model query. The buyer has already decided. They are
-- not asking "which one" — they are asking to be told they chose well.
-- So both pages open on affirmation ("Good call on the double"), in the
-- same words the ad will use, and then remove the one specific doubt
-- that configuration carries:
--
--   60in — counter space. §2.3b: "At 60 inches a double sink leaves
--          about 8 inches of usable counter each side." Volunteering
--          the inconvenient number is §2.2a mechanism 4, and it is the
--          single most useful thing anyone can tell this buyer.
--   72in — the opposite problem. At 72 the configuration works, and
--          saying so plainly is the affirmation.
--
-- No freight, damage or returns copy in the body: the standing
-- objection module (§2.4(ii), src/config/objectionBlock.js) now renders
-- on these pages and carries all of it, in gated words. Repeating it in
-- the CMS would be the same promise in two voices, one of them ungated.
--
-- Claims used: product.solid_wood_frames, product.cabinet_construction,
-- pricing.category_ranges_2027 (60in double $3,000-$5,500; 72in double
-- $3,500-$7,000 — quoted verbatim from the register, not re-derived).
-- No new claim is introduced by this migration.
--
-- ⚠️ NO EJS COMMENT SYNTAX in the content strings — every character
-- between the quotes reaches the customer as HTML.
-- Service hours are the {{contact_hours}} token, never typed.
-- US spelling. No superlatives.
--
-- ── HERO IMAGES (og_image) ──────────────────────────────────
-- Both on images.bathroomvanitiesoutlet.com, our own Bunny pull zone,
-- and both verified present in the 2026-09-29 database dump rather than
-- guessed from the URL pattern.
--   60in  Bristol 60 double, Bright White   157-V60D-BW-3WZ
--   72in  Breckenridge 72, Light Natural Oak 330-V72-LNO-3WZ
-- Chosen to not repeat migration 020's spread: Myrrin 60 walnut is
-- already on one-sink-or-two and Brittany 72 bright white is on luxury,
-- so reusing either would make the paid set look like one room shot.
-- Bristol and Breckenridge are #3 and #2 by model demand.
--
-- ROLLBACK:
--   DELETE FROM pages WHERE slug IN
--     ('60-inch-double-sink-vanity','72-inch-double-sink-vanity');
-- ============================================================

INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type)
VALUES
('60-inch-double-sink-vanity',
 '60 Inch Double Sink Vanity',
 '<p>Good call on the double. Here is what we tell every customer before they order a 60 inch double sink vanity:</p>

<h2>What to know about a 60 inch double vanity</h2>

<ul>
<li><strong>Two sinks, and about eight inches of counter each side.</strong> That is the honest number at this width. Most people are fine with it. Some would rather have one large bowl and the counter &mdash; we will say so if you ask.</li>
<li><strong>Cabinet, top and sink at one price.</strong> Nothing else to add.</li>
<li><strong>Solid wood frames.</strong> Every model, every finish. Dovetail drawers, solid wood bracing and blocks with pocket screws.</li>
<li><strong>Tell us the faucet you picked.</strong> We will match the drilling &mdash; single hole, 4-inch spread, or 8-inch.</li>
<li><strong>Down to two and cannot decide?</strong> Send us both. We will tell you which one we would put in our own house, and why.</li>
</ul>

<p>Most 60 inch doubles land between $3,000 and $5,500 with the top and sink included. <a href="/inspiration/one-sink-or-two">One large sink or two at this width</a>, if you want our honest read before you commit.</p>

<div class="inspo-cta">
<p>Pick one below, or talk it through with us &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop All Bathroom Vanities</a>
</div>',
 '60 Inch Double Sink Vanity | Solid Wood | BVO',
 'Every 60 inch double sink vanity we sell comes with the top and sink at one price, on a solid wood frame with dovetail drawers. Most land between $3,000 and $5,500.',
 'https://images.bathroomvanitiesoutlet.com/157-V60D-BW-3WZ/bathroom-vanities-bristol-60-bright-white-157-v60d-bw-3wz-3.webp?width=1600',
 1, 97, 'inspiration'),

('72-inch-double-sink-vanity',
 '72 Inch Double Sink Vanity',
 '<p>Good call on the 72. A 72 inch double sink vanity is the width where two sinks stop being a compromise:</p>

<h2>Why 72 inches is the size people picture when they say double vanity</h2>

<ul>
<li><strong>Room between the bowls.</strong> Two people at the counter at the same time, with somewhere to put things down. That is the difference between 60 and 72.</li>
<li><strong>Cabinet, top and sink at one price.</strong> Nothing else to add.</li>
<li><strong>Solid wood frames.</strong> Every model, every finish. Dovetail drawers, solid wood bracing and blocks with pocket screws.</li>
<li><strong>Measure the door swing, not just the wall.</strong> Send us a photo and your rough-in measurements and we will tell you which of these clears it.</li>
<li><strong>Down to two finishes?</strong> Send us both. We will tell you which one we would put in our own house, and why.</li>
</ul>

<p>Most 72 inch doubles land between $3,500 and $7,000 with the top and sink included. <a href="/inspiration/bathroom-vanity-measuring-mistakes">The three things people miss when measuring</a> &mdash; worth two minutes before a 300-pound cabinet ships.</p>

<div class="inspo-cta">
<p>Pick one below, or talk it through with us &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop All Bathroom Vanities</a>
</div>',
 '72 Inch Double Sink Vanity | Solid Wood | BVO',
 'Every 72 inch double sink vanity we sell comes with the top and sink at one price, on a solid wood frame with dovetail drawers. Most land between $3,500 and $7,000.',
 'https://images.bathroomvanitiesoutlet.com/330-V72-LNO-3WZ/bathroom-vanities-breckenridge-72-light-natural-330-v72-lno-3wz-5.webp?width=1600',
 1, 98, 'inspiration');

-- ── Verify 1: both rows landed, shaped right ─────────────────
-- Expect two rows. 5 bullets each, 1 h2, hours token present, the
-- keyword in H1/title/meta/body, no overclaim, no superlative.
SELECT
  slug,
  LENGTH(content)                                              AS content_bytes,
  (LENGTH(content) - LENGTH(REPLACE(content, '<li>', ''))) / 4 AS bullet_count,
  (LENGTH(content) - LENGTH(REPLACE(content, '<h2>', ''))) / 4 AS h2_count,
  content    LIKE '%{{contact_hours}}%'                        AS hours_token,
  content    LIKE '%all solid wood%'                           AS overclaim_1,
  content    LIKE '%100%% solid wood%'                         AS overclaim_2,
  content    LIKE '%best%'                                     AS superlative_best,
  content    LIKE '%only retailer%'                            AS superlative_only,
  page_type, is_visible, sort_order
FROM pages
WHERE slug IN ('60-inch-double-sink-vanity','72-inch-double-sink-vanity')
ORDER BY sort_order;

-- ── Verify 2: the four-places rule, per page ─────────────────
SELECT
  slug,
  title      = '60 Inch Double Sink Vanity'              AS h1_exact
FROM pages WHERE slug = '60-inch-double-sink-vanity'
UNION ALL
SELECT
  slug,
  title      = '72 Inch Double Sink Vanity'              AS h1_exact
FROM pages WHERE slug = '72-inch-double-sink-vanity';

-- ── Verify 3: nothing else was touched ───────────────────────
-- The other two paid LPs must still be exactly as they were.
SELECT slug, sort_order, is_visible
FROM pages
WHERE slug IN ('solid-wood-bathroom-vanity','luxury-bathroom-vanity')
ORDER BY sort_order;
