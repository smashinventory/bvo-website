-- ============================================================
-- 019_solid_wood_lp.sql
--
-- Build-plan item 3.3 — Tier A ad groups #1 and #2.
-- Owner decisions, 2026-12-28, in the order they were given:
--   1. "A guide, not a collection."
--   2. "Make a summary not a deep dive… top 3-5 points… top 9 models
--       with a button 'see more models'… a light priming landing page."
--   3. "I dont want to heavily educate people, I want to give them
--       reassurance and send them shopping."
--   4. "I need bullets not paragraphs."
--   5. "What you need to align with exactly is the KW list you created."
--   6. "You can change the name of the guide to match the objective.
--       and if you feel this makes the guide the wrong place, then
--       create a stand alone lp that will serve the KW and only be
--       accessed by the ad or by organic search results."
--
-- ── THIS IS A NEW PAGE. IT DOES NOT TOUCH THE REAL-WOOD GUIDE. ──
-- Earlier drafts of this migration REWROTE
-- /inspiration/real-wood-bathroom-vanity-guide into the priming page.
-- That was wrong, and the keyword plan is where it shows. The plan lists
-- these as two rows with two different jobs:
--
--   §Tier A #1/#2   solid wood bathroom vanity  5,400
--                   hardwood bathroom vanity    8,100   → BUILD a page
--   §Tier 1 guides  real-wood-bathroom-vanity-guide
--                   all wood vanity 2,900 · real wood bathroom vanities
--                   880 · real wood vanity 880 + a tier-1 PAA node
--                                                        ≈ 4,700/mo + PAA
--
-- Overwriting the guide would have spent an asset already serving
-- ~4,700/mo of its own terms in order to serve a different ad group, and
-- broken two inbound anchors that promise instruction a priming page
-- does not give. The guide is left exactly as it is, and the anchor
-- repoints that earlier drafts of this file performed are gone with it.
--
-- ── WHY NOT /collections/solid-wood-bathroom-vanity ──
-- That is the slug the plan names. It was investigated and dropped on
-- 2026-12-28: the owner confirmed ALL ER and James Martin vanities have
-- solid wood frames, and BVO carries no other vanity brand, so a
-- collection at that slug holds the same products in the same order as
-- /collections/bathroom-vanities — a duplicate competing with our own
-- page, which the canonical rules from item 1.1 exist to prevent. This
-- is that page's job done as content, at a URL that still carries the
-- primary term.
--
-- ── DELIBERATELY ORPHANED FROM THE HUB ──
-- ⚠️ DO NOT ADD THIS SLUG TO CATEGORIES IN inspirationController.js.
-- That file carries a warning about guides missing from the hub, because
-- a guide nothing links to is a guide nobody reads. This page is the one
-- exception that warning does not cover: the owner asked for an LP
-- "only accessed by the ad or by organic search results". So it is
-- absent from the hub and from every menu, and present in the sitemap —
-- sitemapController selects on page_type='inspiration' — which is
-- exactly the ad + organic surface that was asked for.
--
-- ── KEYWORD PLACEMENT, per the plan's four-places rule ──
-- The longer phrase owns the URL and the H1; the other takes a subhead.
--   URL    solid-wood-bathroom-vanity       ← primary
--   H1     Solid Wood Bathroom Vanity       ← primary
--   title  Solid Wood Bathroom Vanity | …   ← primary
--   para 1 opens on the primary term, character 6
--   H2     "…hardwood bathroom vanity…"     ← secondary, 8,100/mo
-- gate_solid_wood_guide.js §6b asserts all five.
--
-- ⚠️ ONE DEPARTURE FROM THE PLAN. It prescribes the title
-- "Solid Wood Bathroom Vanity | All-Wood, Furniture Grade | BVO".
-- "All-Wood" is dropped. The frame claim registered this morning is
-- scoped to the FRAME; the panels are plywood and this page says so. The
-- plan itself lists "whether JMV cabinets can truthfully be called solid
-- wood / hardwood" as an open question, and was written before it was
-- settled. An ad headline we cannot defend is worse than a weaker one.
--
-- Claims used: product.solid_wood_frames, product.cabinet_construction.
-- ⚠️ NO EJS COMMENT SYNTAX in the content string — it reaches the
-- customer as HTML. An earlier draft of this file carried one.
--
-- ── HERO IMAGE (og_image) ────────────────────────────────────
-- Placeholder, owner's instruction 2026-12-28. An open dovetailed drawer
-- with the stone top in frame — the page's second and third bullets,
-- photographed. On images.bathroomvanitiesoutlet.com, our own Bunny pull
-- zone, never a competitor's CDN; see migration 020's header for why that
-- distinction is load-bearing here.
-- Source is 2048x2048 and crops centred to 16:7, so the cabinet's top and
-- bottom are cut. Fine for a placeholder.
--
-- ROLLBACK:  DELETE FROM pages WHERE slug = 'solid-wood-bathroom-vanity';
-- ============================================================

INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type)
VALUES
('solid-wood-bathroom-vanity',
 'Solid Wood Bathroom Vanity',
 '<p>Every solid wood bathroom vanity we sell, no exceptions:</p>

<h2>What makes a hardwood bathroom vanity worth the money</h2>

<ul>
<li><strong>Solid wood frames.</strong> James Martin and ER Vanities, every model, every finish.</li>
<li><strong>Furniture-grade plywood panels.</strong> Back and sides. Will not swell or split in a humid bathroom.</li>
<li><strong>Well built cabinets.</strong> Dovetail drawers, solid wood bracing and blocks with pocket screws.</li>
<li><strong>Still square in year five.</strong> Doors stay aligned, drawers keep running true.</li>
<li><strong>Real wood grain.</strong> Enjoy the warmth and beauty of real wood in your bathroom.</li>
</ul>

<p><a href="/inspiration/real-wood-bathroom-vanity-guide">Learn more about our cabinet construction</a> &mdash; how to tell real wood from a photo finish, on any vanity.</p>

<div class="inspo-cta">
<p>Pick one below, or call us &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop All Bathroom Vanities</a>
</div>',
 'Solid Wood Bathroom Vanity | Furniture Grade | BVO',
 'Every solid wood bathroom vanity we sell is built on a solid wood frame with furniture-grade plywood panels, dovetail drawers and solid wood bracing. Shop the range.',
 'https://images.bathroomvanitiesoutlet.com/330-V36-LNO/bathroom-cabinet-breckenridge-36-light-natural-oak-330-v36-lno-8.webp?width=1600',
 1, 95, 'inspiration');

-- ── Verify 1: the new LP ─────────────────────────────────────
-- Expect one row. 5 bullets, 1 h2, hours token present, primary term in
-- H1/title/meta, secondary term in the body, no widened claim.
SELECT
  slug,
  LENGTH(content)                                              AS content_bytes,
  (LENGTH(content) - LENGTH(REPLACE(content, '<li>', ''))) / 4 AS bullet_count,
  title      LIKE '%Solid Wood Bathroom Vanity%'               AS h1_primary,
  meta_title LIKE '%Solid Wood Bathroom Vanity%'               AS title_primary,
  meta_desc  LIKE '%solid wood bathroom vanity%'               AS meta_primary,
  content    LIKE '%hardwood bathroom vanity%'                 AS h2_secondary,
  content    LIKE '%{{contact_hours}}%'                        AS hours_token,
  content    LIKE '%all solid wood%'                           AS overclaim_1,
  content    LIKE '%100%% solid wood%'                         AS overclaim_2,
  page_type, is_visible
FROM pages WHERE slug = 'solid-wood-bathroom-vanity';

-- ── Verify 2: the real-wood guide is UNTOUCHED ───────────────
-- This migration must not have altered it. Expect the original title
-- and the four-tests teaching section still present.
SELECT
  slug,
  title,
  content LIKE '%four places to look%' AS teaching_section_intact
FROM pages WHERE slug = 'real-wood-bathroom-vanity-guide';
