-- ============================================================
-- 020_guides_and_lps.sql
--
-- The remaining content from BVO_GOOGLE_ADS_KEYWORD_PLAN.md §8.2/§8.3.
-- Six pages: five guides and one paid landing page.
-- Owner instruction 2026-12-28: "build out all the guides and lps for
-- the top KWs we are looking to target… I will read through and ask for
-- edits then we will push them all at once."
--
-- ── WHAT IS HERE, AND WHY EACH ONE ──
--   1 narrow-shallow-bathroom-vanity-guide   ~9,000/mo  Tier 1 — the
--     single biggest organic gap left in the plan.
--   2 best-bathroom-vanity-brands            PAA tier-1 "which brand is
--     considered the best" + `best bathroom vanities` 1,600
--   3 bathroom-vanity-cost-guide             "how much do James Martin
--     Vanities cost" ×3 in the PAA tree + 590 + 260
--   4 james-martin-vanities-review           "are James Martin Vanities
--     good quality" — 4×, the dominant node in the tree
--   5 one-sink-or-two                        supports every double-sink
--     LP; the counter-space mistake from §2.3b
--   6 luxury-bathroom-vanity                 Tier A #4/#5, luxury 1,900
--     + high end 1,300 — a PAID LP, not a guide
--
-- ── THE TWO PAGE SHAPES, AND WHY THEY DIFFER ──
-- GUIDES (1-5) teach. They go on the /inspiration hub, they are linked
-- from the vendor hub, and their job is to make pillar A believable.
-- Long-form is correct for them.
--
-- THE LP (6) does not teach. Owner, 2026-12-28: "I dont want to heavily
-- educate people, I want to give them reassurance and send them
-- shopping", and "I need bullets not paragraphs". It follows the
-- solid-wood pattern from migration 019 exactly: bullets, a nine-model
-- showcase, a "See more models" button, and no place in the hub or any
-- menu — "only be accessed by the ad or by organic search results".
--
-- ⚠️ DO NOT ADD 'luxury-bathroom-vanity' TO CATEGORIES in
-- inspirationController.js. The five guides below ARE added there in the
-- same commit; the LP is deliberately orphaned. That controller carries
-- a warning about guides missing from the hub — this is the exception it
-- does not cover, same as solid-wood-bathroom-vanity.
--
-- ── EDITORIAL STANDING ORDERS APPLIED ──
--   · Owner, on the Tier 2 opinion pages: "favorable but honest" — no
--     invented praise, weaknesses stated in general terms, competitors
--     not named. So these pages criticise CATEGORIES of product
--     (particleboard cores, photo-finish surfaces, flat-pack) and never
--     a company.
--   · §1.4 entity segregation: the showroom business is never named,
--     never linked, never cited for reviews. gate_entity_segregation
--     enforces it.
--   · No superlatives — gate_positioning_claims carries the ban list.
--   · US spelling throughout: color, not colour.
--   · Service hours are the {{contact_hours}} token, never typed. One
--     source: settings.global.contact_hours.
--   · ⚠️ NO EJS COMMENT SYNTAX inside any content string. Every
--     character between the quotes reaches the customer as HTML.
--
-- ── ⚠️ FIGURES THE OWNER MUST CONFIRM BEFORE THIS SHIPS ──
-- The cost guide is the only page here carrying dollar amounts. They are
-- derived from BVO_GOOGLE_ADS_KEYWORD_PLAN.md §2.1, which records a
-- $2,000-$10,000 catalogue span and per-size AOV from $2,302 (30") to
-- $5,225 (72" double). The page states RANGES around those averages, not
-- the averages themselves, because an AOV is our number and a range is
-- the customer's. Our gross margin appears nowhere, deliberately — the
-- same reasoning that moved the public demand chart to percentages.
-- If any range below is wrong, it is wrong on a page that exists to be
-- trusted about money. Check them.
--
-- ROLLBACK:
--   DELETE FROM pages WHERE slug IN (
--     'narrow-shallow-bathroom-vanity-guide','best-bathroom-vanity-brands',
--     'bathroom-vanity-cost-guide','james-martin-vanities-review',
--     'one-sink-or-two','luxury-bathroom-vanity');
-- ============================================================

-- ── HERO IMAGES (og_image) ───────────────────────────────────
-- Owner, 2026-12-29: "use the most popular vanities in our images. We
-- have the data and are not using it", then "take options from the top 5
-- models with a sample of top 3 colors. So we need at least one white
-- option", then "skip the boston".
--
-- ── THE SPREAD THAT RESULTS ──────────────────────────────────
--   Bristol 30      Bright White          narrow-shallow
--   Breckenridge 48 Light Natural Oak     brands
--   Amberly 48      Mid-Century Walnut    cost
--   Breckenridge 36 Light Natural Oak     JM review  (joinery detail)
--   Myrrin 60 dbl   Mid-Century Walnut    one-sink-or-two
--   Brittany 72     Bright White          luxury
-- Five distinct models. Each of the top three finishes used twice. Two
-- white options. Breckenridge appears twice because one of those is a
-- close-up of a drawer box, not a room, so they do not read as a repeat.
--
-- ── WHERE THE RANKING COMES FROM ─────────────────────────────
-- MODEL rank: /collections/vanity-models orders by SUM(demand_score) DESC
-- (collectionsController ~line 701). Measured 2026-12-29:
--   1 Brittany  2 Breckenridge  3 Bristol  4 Myrrin  5 Boston  6 Amberly
-- SIZE rank: Product.list maps sort 'popularity' to demand_score DESC and
-- collectionsController defaults to it on long lists, so the first item
-- on /collections/bathroom-vanities/size/N IS the top seller at N.
-- COLOUR rank: the customer-facing demand panel —
--   Mid-Century Walnut 12.2%, Bright White 10.0%, Light Natural Oak 9.4%.
--
-- ⚠️ TWO SUBSTITUTIONS, BOTH FORCED, BOTH DELIBERATE.
--   Boston is #5 by model demand and is EXCLUDED on the owner's
--   instruction. It is also a 20-31.5in console line whose product page
--   would not resolve a clean image folder, so it could not have been
--   used reliably anyway. Amberly takes the fifth slot: #6 by model
--   total but the #1 seller at both 48in and 60in, so it is not a
--   consolation pick.
--   Bristol was tried at 72in for the luxury page and dropped: the
--   157-V72-BW-3WZ set has no room scene at all and indices 6-7 are
--   404s. Bristol moved to 30in, where it has one, and Brittany 72
--   Bright White took the luxury slot.
--
-- ⚠️ EVERY INDEX WAS CHOSEN BY LOOKING. There is no pattern — the room
-- scene sits at 3 for Bristol 30 and Brittany 72, 5 for Breckenridge 48
-- and Myrrin 60, 8 for Amberly 48, and the Amberly 60 double has none
-- before 7. An earlier draft of this file claimed "index 5 is the room
-- scene in every set checked"; that was true of three Breckenridge sets
-- and false of almost everything else. Build a contact sheet.
--
-- ⚠️ PATHS CANNOT BE DERIVED. Filenames truncate the finish and do it
-- inconsistently ("amberly-48-mid-century-walnut" but
-- "myrrin-60-mid-century-walnut" and "amberly-60-mid-century"). Read the
-- srcset off the product page. Room scenes are only in the
-- vanity-WITH-TOP folders (cabinet SKU + top code), never cabinet-only.
--
-- ⚠️ RE-MEASURE BEFORE REUSING. demand_score moves; a ranking taken in
-- December is stale by spring.
--
-- ⚠️ ALL ON OUR OWN BUNNY ZONE; gate_guides_batch section 10 fails the
-- build if any page here ever points outside it. Section 7 below
-- repoints the farmhouse guide off a competitor's CDN.
--
-- ⚠️ 2048x2048 SOURCES crop centred to 16:7. Check the Myrrin 60 double
-- especially: a centred crop can cut the two mirrors that are the entire
-- reason that image is on that page.
--
-- Why each one:
--   narrow-shallow — Bristol 30 Bright White, model #3, smallest width
--     we sell, shot in a room. The page is about tight bathrooms.
--   brands — Breckenridge 48 Light Natural Oak, model #2. The page sorts
--     the market by how cabinets are built.
--   cost — Amberly 48 Mid-Century Walnut: #1 seller at 48in in the #1
--     finish, a mid-width single in the middle of every range quoted.
--   james-martin-vanities-review — THE EXCEPTION. Not a room scene: an
--     open drawer with the dovetails visible. The page answers "are they
--     good quality" and that photograph is the answer. Relevance beats
--     rank here.
--   one-sink-or-two — Myrrin 60 DOUBLE, both mirrors and both basins in
--     frame. The page argues against a double at that width; show it.
--   luxury — Brittany 72 Bright White, the #1 model at the largest size.
--
-- ── AUTHOR ───────────────────────────────────────────────────
-- Owner instruction 2026-12-28: "please add me as the author for now."
--
-- Resolved by SLUG, not by a hardcoded id. The authors table is managed
-- through /admin/authors and is not seeded by any migration, so its ids
-- differ between the live database and any copy of it. A literal
-- author_id = 1 here would attach the wrong byline, or none, depending
-- on which database this runs against.
--
-- ⚠️ IF @author_id COMES BACK NULL, STOP. The pages still insert, but
-- with no byline, and authors.byId() fails soft so nothing errors — the
-- guides would simply render anonymous and nobody would notice. Verify 0
-- below checks for exactly that before the content inserts.
SET @author_id = (SELECT id FROM authors WHERE slug = 'sam-nazer' LIMIT 1);

-- ── Verify 0: the author resolved. RUN THIS FIRST. ───────────
-- Expect one row with a non-null id. If it is NULL, the slug is wrong
-- for this database — check /admin/authors and fix the slug above
-- rather than inserting six anonymous guides.
SELECT @author_id AS resolved_author_id,
       (SELECT name FROM authors WHERE id = @author_id) AS author_name;

-- ════════════════════════════════════════════════════════════
-- 1. NARROW AND SHALLOW — ~9,000/mo, the biggest gap
-- ════════════════════════════════════════════════════════════
-- Serves `narrow bathroom vanity` 2,400 · `shallow bathroom vanity`
-- 1,300 · `narrow depth bathroom vanity` 1,000 · the 16/18/19-inch depth
-- terms ~4,000. The depth guide already covers "how deep is a vanity";
-- this one answers the harder question underneath it — what to do when
-- the standard depth does not fit. Keep them distinct: that one is
-- dimensions, this one is the decision.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('narrow-shallow-bathroom-vanity-guide',
 'Narrow Bathroom Vanity or Shallow? What Actually Fits',
 '<p>A standard bathroom vanity is 21 to 22 inches deep. If your bathroom cannot give up that much floor, you are looking for a narrow bathroom vanity or a shallow one &mdash; and those are two different problems with two different answers.</p>

<h2>Narrow means width. Shallow means depth.</h2>
<p>The words get used interchangeably online and they should not be. <strong>Narrow</strong> describes how much wall the cabinet takes: 18, 24 or 30 inches across. <strong>Shallow</strong> describes how far it sticks out into the room: 16, 18 or 19 inches front to back instead of the usual 21 to 22.</p>
<p>Which one you need depends on what is actually in the way. A cabinet that blocks a doorway is a depth problem. A cabinet that leaves no room beside the toilet is a width problem. Measure before you shop and you will search for the right thing.</p>

<h2>How shallow can you actually go?</h2>
<p>Depth is the harder constraint, because a sink has to fit inside it. Here is what each depth gives you:</p>
<ul>
<li><strong>21&ndash;22 inches.</strong> Standard. A full-size undermount bowl, usable counter on both sides of the faucet, and drawers deep enough for a hairdryer.</li>
<li><strong>18&ndash;19 inches.</strong> The usual compromise. Still takes a real sink, still has drawers, loses some counter either side of the bowl. Most people cannot tell by looking.</li>
<li><strong>16&ndash;17 inches.</strong> Tight. The bowl starts dictating the design, and the drawers behind the plumbing get shallow or disappear. Fine in a powder room, frustrating as a daily bathroom.</li>
<li><strong>Under 16 inches.</strong> You are into wall-mount and corner territory, usually with a vessel sink sitting on top rather than a bowl set into stone.</li>
</ul>
<p>The rule of thumb that matters: every inch of depth you give up comes out of the counter beside the faucet, not out of the sink. That strip is where the toothbrush and the soap live, and it is the thing people miss most once it is gone.</p>

<h2>The clearance nobody measures until it is too late</h2>
<p>Depth decisions fail in the doorway, not at the wall. Before you choose:</p>
<ul>
<li><strong>Door swing.</strong> Open the bathroom door fully and mark where its edge lands. A 22-inch vanity that clears the door by an inch will not clear it once a towel bar is on the back of the door.</li>
<li><strong>Walkway.</strong> Leave 30 inches of clear floor in front of the cabinet if you can, 24 at the absolute minimum. Less than that and two people cannot pass.</li>
<li><strong>Toilet clearance.</strong> Codes commonly want 15 inches from the toilet centerline to the nearest obstruction. A wide vanity beside a toilet is the most frequent reason a delivered cabinet goes back.</li>
<li><strong>Drawers vs the plumbing.</strong> On a shallow cabinet the drain stack eats the middle drawer. Ask which drawers are notched before you buy, not after.</li>
</ul>

<h2>Wall-mount: the trick that buys you floor without buying depth</h2>
<p>A floating vanity does not change its own depth, but it changes how the room reads. With open floor running underneath, the eye follows the tile to the wall and a small bathroom looks larger than the same room with a cabinet sitting on the ground. It also makes the floor far easier to clean.</p>
<p>The trade is storage &mdash; no toe-kick cabinet, no bottom drawer resting on the floor &mdash; and installation, because the weight goes into blocking in the wall rather than onto legs. If the wall is not already blocked, your installer is opening it.</p>

<h2>What to give up, in order</h2>
<p>When the numbers will not all fit, this is the order we would sacrifice things in:</p>
<ol>
<li><strong>Counter beside the faucet</strong> &mdash; annoying, survivable.</li>
<li><strong>One drawer</strong> &mdash; usually the middle one, to the plumbing.</li>
<li><strong>Sink size</strong> &mdash; a smaller bowl is a real daily difference.</li>
<li><strong>Walkway clearance</strong> &mdash; do not. A bathroom you edge through is a bathroom you resent.</li>
</ol>

<p>Still deciding? <a href="/inspiration/bathroom-vanity-depth-guide">Our depth guide</a> has the full dimension tables, and <a href="/inspiration/bathroom-vanity-measuring-mistakes">the measuring guide</a> covers the mistakes that cause most returns. Or send us a photo of the space and we will tell you what fits &mdash; we are here {{contact_hours}}.</p>

<div class="inspo-cta">
<p>Browse what we stock in smaller footprints.</p>
<a href="/collections/bathroom-vanities">Shop Bathroom Vanities</a>
</div>',
 'Narrow Bathroom Vanity & Shallow Depths: What Fits | BVO',
 'A narrow bathroom vanity is a width problem and a shallow one is a depth problem. What 16, 18 and 19-inch depths actually cost you, the clearances to check first, and what to give up when it will not all fit.',
 'https://images.bathroomvanitiesoutlet.com/157-V30-BW-3WZ/bathroom-vanities-bristol-30-bright-white-157-v30-bw-3wz-3.webp?width=1600',
 1, 16, 'inspiration', @author_id);

-- ════════════════════════════════════════════════════════════
-- 2. WHICH BRAND IS WORTH IT — PAA tier-1 + 1,600/mo
-- ════════════════════════════════════════════════════════════
-- Answers "Which bathroom vanity brand is considered the best?", which
-- is a tier-1 node in the §4.1 PAA tree, plus `best bathroom vanities`
-- 1,600 organically.
--
-- ⚠️ NO COMPETITOR IS NAMED. Owner's call, 2026-12-28: favorable but
-- honest, "competitors go unnamed". So the page compares CATEGORIES of
-- product — big-box house label, online flat-pack, custom millwork,
-- furniture-grade import — and never a company. This is also the safer
-- page: naming a competitor invites a correction we would have to
-- defend, and category criticism is both fairer and harder to dispute.
--
-- ⚠️ THE TITLE DOES NOT SAY WE ARE BEST. The H1 asks a question and the
-- page answers "it depends on which of four things you are buying".
-- gate_positioning_claims bans superlatives about BVO, and a page built
-- to rank for "best" is exactly where one would slip in.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('best-bathroom-vanity-brands',
 'Which Bathroom Vanity Brand Is Actually Worth It?',
 '<p>There is no single best bathroom vanity brand, and anyone who gives you one name is selling it. What there is: four distinct kinds of vanity on the market, at four price points, built to four different standards. Work out which one you are buying and the brand question mostly answers itself.</p>

<h2>The four kinds of vanity you can buy</h2>

<h3>1. The big-box house label &mdash; roughly $300 to $900</h3>
<p>Sold under a retailer&rsquo;s own name, usually particleboard or MDF with a laminate or thermofoil surface. It will look right in the showroom and for the first year or two at home. In a bathroom, the failure point is almost always the same: moisture reaches an unsealed edge, the core swells, and the surface lifts. You cannot repair it, because there is no wood underneath to repair.</p>
<p><strong>Worth it when:</strong> a rental, a flip, a powder room nobody showers in, or a budget that genuinely stops there.</p>

<h3>2. Online flat-pack &mdash; roughly $600 to $1,500</h3>
<p>Ships in a carton, assembles with cam locks and an Allen key. Some of it is decent plywood; much of it is not, and the listing rarely tells you which. The honest problem is that every joint is a fastener rather than joinery, and fasteners in sheet goods loosen. A flat-pack cabinet that gets racked during assembly stays racked.</p>
<p><strong>Worth it when:</strong> you need it this week, you are handy, and the room is not the main bathroom.</p>

<h3>3. Furniture-grade, built as furniture &mdash; roughly $2,000 to $10,000</h3>
<p>Solid wood frames, furniture-grade plywood panels, dovetail drawers, real joinery, a multi-step finish, and a stone top specified separately. This is the category we sell, and the reason is not loyalty to a label &mdash; it is that this is the band where a bathroom cabinet stops being a disposable item. A cabinet in this class is still square in year ten and can be refinished rather than replaced.</p>
<p><strong>Worth it when:</strong> it is your own bathroom, you intend to stay, or the room is part of a renovation you want to stop thinking about.</p>

<h3>4. Custom millwork &mdash; $8,000 and up</h3>
<p>A cabinetmaker builds to your drawing. Nothing else gives you an exact size, an exact species and an exact finish. It also takes eight to sixteen weeks, costs two to four times a comparable stock cabinet, and cannot be returned if you change your mind.</p>
<p><strong>Worth it when:</strong> the opening is genuinely non-standard, or the design will not survive a compromise.</p>

<h2>So what separates good from bad inside a category?</h2>
<p>Brand names move around. These four things do not:</p>
<ul>
<li><strong>What the frame is made of.</strong> Solid wood or sheet goods. This is the single biggest determinant of how a cabinet ages in a humid room.</li>
<li><strong>How the drawers are joined.</strong> Dovetails mean a box built to be pulled thousands of times. Staples mean it was built to be shipped.</li>
<li><strong>Whether the panels are plywood or particleboard.</strong> Plywood is real wood and dimensionally stable. Particleboard is chip and glue, and water ends it.</li>
<li><strong>Whether anyone will answer the phone in year three.</strong> A warranty is only worth the company standing behind it, and a finish or hardware question four years out is the test of that.</li>
</ul>

<h2>What we carry, and the honest limits of it</h2>
<p>We stock two lines, James Martin Vanities and ER Vanities, both in category three. Every vanity we sell is built on a solid wood frame with furniture-grade plywood panels, dovetail drawers and solid wood bracing.</p>
<p>What that does not mean: it is not the least expensive way to put a cabinet in a bathroom, and it is not custom. If your opening is 53 inches, stock will not fit it and we will tell you so rather than sell you a 48 and a filler strip. If your budget is $700, category three is not where you should be shopping, and we would rather say that than waste your afternoon.</p>

<p>More detail on the construction: <a href="/inspiration/real-wood-bathroom-vanity-guide">how to tell real wood from a photo finish on any vanity</a>, and <a href="/inspiration/bathroom-vanity-cost-guide">what a vanity should actually cost</a>.</p>

<div class="inspo-cta">
<p>Questions about a specific model? We are here {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop Bathroom Vanities</a>
</div>',
 'Which Bathroom Vanity Brand Is Worth It? | BVO',
 'Which bathroom vanity brand is worth it? Four kinds of vanity, four price points, four standards of construction. What separates good from bad inside each category, and how to tell which one you are actually buying.',
 'https://images.bathroomvanitiesoutlet.com/330-V48-LNO-3WZ/bathroom-vanities-breckenridge-48-light-natural-330-v48-lno-3wz-5.webp?width=1600',
 1, 17, 'inspiration', @author_id);

-- ════════════════════════════════════════════════════════════
-- 3. WHAT A VANITY SHOULD COST — PAA ×3 + 590 + 260
-- ════════════════════════════════════════════════════════════
-- "How much do James Martin Vanities cost?" appears three times in the
-- §4.1 PAA tree. Also `vanity prices` 590 and `bathroom vanity cost` 260.
--
-- ⚠️ EVERY DOLLAR FIGURE ON THIS PAGE IS A RANGE, NOT AN AVERAGE, AND
-- THAT IS DELIBERATE. The plan records our AOV per size ($2,302 at 30"
-- up to $5,225 at 72" double) and a 51% gross margin. Neither appears
-- here. An AOV is our number; a range is the customer's. Publishing
-- either would hand a competitor our economics, which is the same
-- reasoning that moved the public demand chart from units to
-- percentages on 2026-12-28.
--
-- ⚠️ A DATED PAGE DECAYS. The title says 2027 because a cost guide
-- without a year reads as stale the moment prices move, and a reader who
-- spots one wrong figure stops believing the other nine. Diary note:
-- re-check these ranges each January, or drop the year from the title.
--
-- ⚠️ "Prices as of" sentence is load-bearing. It is the difference
-- between a figure that aged and a figure that was wrong.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('bathroom-vanity-cost-guide',
 'What a Bathroom Vanity Should Cost in 2027',
 '<p>Bathroom vanity prices run from about $300 to well past $10,000 for the same basic object, which makes "what should this cost" a fair question and a hard one. Here is what the money actually buys, and where the jumps are.</p>

<h2>The short answer, by size</h2>
<p>For a furniture-grade cabinet &mdash; solid wood frame, plywood panels, dovetail drawers &mdash; with a stone top included, expect roughly:</p>
<ul>
<li><strong>24&ndash;30 inch single:</strong> $1,500&ndash;$3,000</li>
<li><strong>36&ndash;48 inch single:</strong> $2,000&ndash;$4,000</li>
<li><strong>60 inch double:</strong> $3,000&ndash;$5,500</li>
<li><strong>72 inch double:</strong> $3,500&ndash;$7,000</li>
<li><strong>Beyond 72 inches, or a specialty finish:</strong> $6,000&ndash;$12,000</li>
</ul>
<p>Those are ranges for the category, not for one brand, and they include a stone top. Prices quoted as of January 2027; cabinetry pricing moves with freight and hardwood costs, so check the current figure on the product page.</p>

<h2>Where the money actually goes</h2>
<p>Four things move a vanity price far more than the label does.</p>
<ul>
<li><strong>The top.</strong> This is the biggest single line. A cultured marble top is a few hundred dollars; natural marble or a premium quartz on the same cabinet can add $800 to $2,000. Two bowls instead of one adds both stone and plumbing.</li>
<li><strong>Width, and then bowl count.</strong> Price climbs with width, but it steps up at the point a cabinet goes from one sink to two &mdash; that is a different carcass, not a wider one.</li>
<li><strong>Construction.</strong> Solid wood frames, plywood panels and dovetail joinery cost more to build than a stapled particleboard box, and that difference is most of the gap between the $600 cabinet and the $3,000 one.</li>
<li><strong>Finish.</strong> A multi-step finish over real wood takes labor and drying time. Specialty and hand-applied finishes sit at the top of a model&rsquo;s range for that reason.</li>
</ul>

<h2>The costs that are not on the price tag</h2>
<p>Budget for these before you decide what you can spend on the cabinet:</p>
<ul>
<li><strong>Freight.</strong> A vanity with a stone top is heavy and ships by LTL freight, not parcel. Check what the delivery actually includes &mdash; curbside is not the same as inside.</li>
<li><strong>The faucet.</strong> Rarely included. A decent widespread faucet is $150&ndash;$600.</li>
<li><strong>Installation.</strong> A straightforward swap with the plumbing already in the right place is a few hundred dollars. Moving the supply or the drain is a different job.</li>
<li><strong>The mirror and lighting.</strong> Easy to forget until the cabinet is in and the wall above it is bare.</li>
</ul>

<h2>What you get by spending more &mdash; and what you do not</h2>
<p>Going from $600 to $3,000 buys real things: a frame that stays square, drawers that still run in year ten, a surface that can be repaired rather than replaced, and a top that is actual stone. That is the jump worth making if this is your own bathroom.</p>
<p>Going from $3,000 to $8,000 buys size, a rarer stone, a specialty finish and sometimes genuinely better hardware. It does not buy a fundamentally different cabinet. If the budget is tight, spend it on construction and a smaller footprint rather than on a bigger cabinet built cheaper.</p>

<h2>What ours cost</h2>
<p>Our catalogue runs from about $2,000 to $10,000 depending on size, top and finish. We do not compete at the $600 end and we will say so plainly rather than pretend a furniture-grade cabinet can be had for that.</p>

<p>Related: <a href="/inspiration/best-bathroom-vanity-brands">which kind of vanity is worth it</a> and <a href="/inspiration/real-wood-bathroom-vanity-guide">how to tell real wood from a photo finish</a>.</p>

<div class="inspo-cta">
<p>Want a figure for your exact size and top? Call us &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop Bathroom Vanities</a>
</div>',
 'What a Bathroom Vanity Should Cost in 2027 | BVO',
 'Bathroom vanity prices by size, what actually drives the cost, and the freight, faucet and installation costs that are not on the price tag. Honest ranges, not one brand.',
 'https://images.bathroomvanitiesoutlet.com/670-V48-WLT-3WZ/bathroom-vanities-amberly-48-mid-century-walnut-670-v48-wlt-3wz-8.webp?width=1600',
 1, 18, 'inspiration', @author_id);

-- ════════════════════════════════════════════════════════════
-- 4. JAMES MARTIN: AN HONEST ASSESSMENT — dominant PAA node
-- ════════════════════════════════════════════════════════════
-- "Are James Martin Vanities good quality?" appears FOUR times in the
-- §4.1 PAA tree and is the dominant node. "Real wood?" sits under it.
--
-- ⚠️ THIS IS THE RISKIEST PAGE IN THE BATCH, FOR TWO REASONS.
--
-- One: it is about a vendor we depend on. The owner asked for favorable
-- but honest. Every limitation below is one this project has already
-- hit and documented — stock-outs (hence the back-in-stock feature and
-- the ERV inventory sync), discontinued SKUs (OPEN_ITEMS #345-347),
-- freight damage on stone tops (hence the damage-resolution section of
-- the returns policy), and stock-size-only increments. NONE of it is
-- invented, and nothing here is a defect we have not personally handled.
-- If a limitation cannot be traced to something we have actually seen,
-- it does not belong on this page.
--
-- Two: a page that answers "are they good quality" with unbroken praise
-- answers nothing. The searcher is already suspicious — that is why they
-- typed the question — and the review sites they are comparing us
-- against will name the downsides. Naming them first is the only version
-- of this page that earns the click.
--
-- Construction claims used: product.solid_wood_frames and
-- product.cabinet_construction, both owner-stated 2026-12-28, both
-- scoped exactly as registered. Do not widen them here.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('james-martin-vanities-review',
 'Are James Martin Vanities Good Quality? An Honest Assessment',
 '<p>We sell James Martin Vanities, so read this knowing that. What follows is what we would tell you on the phone, including the parts that are not flattering.</p>

<h2>The short answer</h2>
<p>Yes, on construction. James Martin builds in the furniture-grade category: solid wood frames, furniture-grade plywood panels, dovetail drawers, solid wood bracing and blocks with pocket screws. That is a genuinely different object from the particleboard-cored cabinet at the big-box price point, and it is the reason we carry the line.</p>
<p>Whether it is right for you depends on the four things below, two of which are real limitations.</p>

<h2>What they do well</h2>
<ul>
<li><strong>The cabinet box.</strong> Solid wood frame, plywood where plywood belongs. In a humid room that is the combination that keeps doors aligned and stops panels swelling.</li>
<li><strong>Drawers.</strong> Dovetailed boxes, not stapled. This is the easiest thing to check yourself when the cabinet arrives, and the clearest signal of how the rest was built.</li>
<li><strong>Finish depth.</strong> Multi-step finishes over real wood, with the grain visible because it is actually there rather than printed.</li>
<li><strong>Range.</strong> Enough sizes, finishes and top options that most standard openings can be met from stock without a compromise.</li>
</ul>

<h2>What to know before you buy</h2>
<ul>
<li><strong>Stock sizes only.</strong> Cabinets come in standard widths. If your opening is 53 inches, nothing in the line fits it properly, and the honest answer is a smaller cabinet with filler or a different approach &mdash; not a 48 jammed in with trim.</li>
<li><strong>Availability moves.</strong> Finishes and sizes go out of stock, and occasionally a SKU is discontinued between catalogue years. We check stock before we take an order for exactly this reason, and we would rather tell you a date than take the money and go quiet.</li>
<li><strong>Stone tops travel badly.</strong> A natural stone or quartz top is heavy, ships by freight, and damage in transit is an industry-wide reality rather than a brand defect. Inspect before you sign for it &mdash; that signature is what decides who pays.</li>
<li><strong>It is not cheap.</strong> This is a $2,000&ndash;$10,000 category. If your budget is $700, the honest answer is that this is the wrong line for you, and we will say so.</li>
</ul>

<h2>Is it real wood?</h2>
<p>The frame is solid wood on every model, whatever the species of the particular finish. The large flat panels &mdash; back, sides &mdash; are furniture-grade plywood, which is real wood and is the better choice in a bathroom, because a wide solid panel moves with humidity until it cups or splits.</p>
<p>What it is not is solid wood from end to end, and anyone describing any furniture-grade vanity that way is being loose with the words. <a href="/inspiration/real-wood-bathroom-vanity-guide">Here is how to check for yourself</a>, on ours or anyone else&rsquo;s.</p>

<h2>Who it is not for</h2>
<p>A rental turnover. A powder room nobody showers in. A non-standard opening that needs millwork. A deadline inside a week. In each of those cases a furniture-grade stock cabinet is the wrong tool, and telling you that costs us one sale and saves you a return.</p>

<p>See also: <a href="/inspiration/bathroom-vanity-cost-guide">what a vanity should cost</a> and <a href="/inspiration/best-bathroom-vanity-brands">which category of vanity is worth it</a>.</p>

<div class="inspo-cta">
<p>Ask us anything about a specific model &mdash; we are here {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop James Martin Vanities</a>
</div>',
 'Are James Martin Vanities Good Quality? | Honest Review | BVO',
 'We sell them, so read this knowing that. What James Martin Vanities do well on construction, the four things to know before you buy, and who the line is not for.',
 'https://images.bathroomvanitiesoutlet.com/330-V36-LNO/bathroom-cabinet-breckenridge-36-light-natural-oak-330-v36-lno-5.webp?width=1600',
 1, 19, 'inspiration', @author_id);

-- ════════════════════════════════════════════════════════════
-- 5. ONE SINK OR TWO — supports every double-sink LP
-- ════════════════════════════════════════════════════════════
-- No direct volume of its own. It exists because the §2.3b counter-space
-- mistake is the most common regret at 60 and 72 inches, and because
-- `double sink bathroom vanity` 33,100 is the highest-AOV segment in the
-- plan ($5,026, 0.09% break-even). Every double-sink LP can cite this
-- page, which is worth more than the page's own traffic.
--
-- ⚠️ IT ARGUES AGAINST THE HIGHER-AOV PRODUCT AT 60 INCHES. That is
-- intentional and it is the point. A reader who buys a single-bowl 60
-- because this page talked them into it is a reader who does not return
-- the cabinet and does not write the review that says we oversold them.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('one-sink-or-two',
 'One Large Sink or Two? Honest Advice at 60 and 72 Inches',
 '<p>Once a vanity reaches 60 inches, you get a choice: one bowl with a long run of counter, or two bowls with the counter split between them. Most people assume two is the upgrade. At 60 inches it frequently is not.</p>

<h2>The arithmetic nobody does</h2>
<p>A 60-inch cabinet gives you about 58 inches of usable top. Put two bowls in it and each one needs roughly 20 inches of width for the basin and the faucet. What is left is split three ways: a narrow strip outside each bowl and a middle section between them, often 12 to 14 inches wide.</p>
<p>That middle strip is the only place left to put anything down. At 72 inches the same arithmetic leaves you a genuinely usable gap. At 60, it leaves you a ledge.</p>

<h2>When two bowls are the right call</h2>
<ul>
<li><strong>Two people share the bathroom on the same schedule.</strong> If you are both at the mirror at 7am, two bowls solve a real daily friction and no amount of counter does.</li>
<li><strong>You are at 72 inches or wider.</strong> There is room for two bowls and usable counter. This is where doubles stop being a compromise.</li>
<li><strong>Resale is a real factor.</strong> In a primary bathroom, a double is what buyers expect to see, and a single reads as a downgrade whether or not it functions better.</li>
</ul>

<h2>When one bowl is the better bathroom</h2>
<ul>
<li><strong>One person mostly uses it.</strong> A second bowl you do not use costs you counter you would have used every day.</li>
<li><strong>You are at 60 inches.</strong> One bowl at 60 gives you a long uninterrupted counter run, which is the thing people actually miss when it is gone.</li>
<li><strong>You keep things on the counter.</strong> Hair tools, a tray, a plant. Two bowls at 60 inches leaves nowhere for them.</li>
<li><strong>Budget is tight.</strong> A second bowl means more stone, a second faucet, a second drain and more plumbing labor.</li>
</ul>

<h2>The practical costs of a second bowl</h2>
<p>Beyond the cabinet price: a second faucet, a second drain assembly, a second set of supply lines, and the plumbing work to serve them. If the second drain is not already roughed in, that is wall or floor work. Ask your plumber before you order, not after the cabinet arrives.</p>

<h2>What we would do</h2>
<p>At 72 inches and above, two bowls, nearly always. At 60 inches, we would ask who uses the bathroom before answering &mdash; and for a single user or a couple on different schedules, we would take the single bowl and the counter. At 48 inches and below it is not a real choice; one bowl.</p>

<p>Before you decide, check that the size itself fits: <a href="/inspiration/bathroom-vanity-measuring-mistakes">the measuring mistakes guide</a> covers door swing and toilet clearance, which rule out more 72-inch cabinets than budget does.</p>

<div class="inspo-cta">
<p>Tell us who uses the bathroom and we will tell you which we would pick &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop Bathroom Vanities</a>
</div>',
 'One Sink or Two? Honest Advice at 60 and 72 Inches | BVO',
 'Two bowls is not automatically the upgrade. The counter arithmetic at 60 versus 72 inches, when a second bowl earns its place, and what it really costs to plumb.',
 'https://images.bathroomvanitiesoutlet.com/485-V60D-WLT-3WZ/bathroom-vanities-myrrin-60-mid-century-walnut-485-v60d-wlt-3wz-5.webp?width=1600',
 1, 20, 'inspiration', @author_id);

-- ════════════════════════════════════════════════════════════
-- 6. LUXURY — PAID LP, Tier A #4/#5
-- ════════════════════════════════════════════════════════════
-- `luxury bathroom vanity` 1,900 + `high end bathroom vanity` 1,300.
-- The plan names /collections/luxury-bathroom-vanities. Owner chose the
-- LP shape instead, 2026-12-28, for the same reason the solid-wood
-- collection was dropped: a collection at that slug needs a price floor
-- or a hand-picked list, and without one it holds the same products as
-- /collections/bathroom-vanities in the same order.
--
-- ── FOUR-PLACES RULE, per the plan ──
-- The longer phrase owns the URL and the H1; the other takes a subhead.
--   URL    luxury-bathroom-vanity          ← primary (1,900)
--   H1     Luxury Bathroom Vanity          ← primary
--   title  Luxury Bathroom Vanity | …      ← primary
--   para 1 opens on the primary term
--   H2     "…high end bathroom vanity…"    ← secondary (1,300)
--
-- ⚠️ ORPHANED ON PURPOSE. Not in CATEGORIES, not in any menu. Sitemap
-- only, because sitemapController selects on page_type='inspiration'.
-- Same exception as solid-wood-bathroom-vanity — see migration 019.
--
-- ⚠️ THE HARDEST PAGE IN THE BATCH TO KEEP HONEST. "Luxury" invites
-- exactly the superlatives gate_positioning_claims bans, and the
-- temptation is to write adjectives instead of facts. Every bullet below
-- is a construction or service fact that appears in the claims register
-- or on an existing page. If a bullet here cannot be checked, it is
-- decoration, and decoration on a page selling $10,000 cabinets reads as
-- a bluff to the exact buyer it is aimed at.
--
-- ⚠️ NO BYLINE ON THIS ROW, author_id IS NULL. The five guides carry
-- Sam Nazer as author; this one does not, and the difference is the
-- point. A byline is a claim of authorship over an article — it says a
-- named person with a credential stands behind the analysis, and the
-- author page counts the guides attached to it. A paid landing page is
-- not an article. Putting a founder's name and face on a five-bullet ad
-- destination cheapens the byline everywhere else it appears, and it
-- would inflate the "N guides" count on /admin/authors with pages that
-- are not guides. solid-wood-bathroom-vanity (migration 019) has no
-- byline for the same reason.
--
-- NOTE ON PRICE: the page states where the range starts. A luxury
-- searcher self-qualifies on price, and a page that hides it wastes the
-- click — the plan's §2.1 note that "cheap" traffic against a $4,280
-- average order is a bounce you paid for cuts both ways.
INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, og_image, is_visible, sort_order, page_type, author_id)
VALUES
('luxury-bathroom-vanity',
 'Luxury Bathroom Vanity',
 '<p>Every luxury bathroom vanity we sell is built as furniture, not as cabinetry:</p>

<h2>What separates a high end bathroom vanity from an expensive one</h2>

<ul>
<li><strong>Solid wood frames.</strong> Every model, every finish. Not a sheet-goods box with a premium price.</li>
<li><strong>Dovetail drawers.</strong> Solid wood bracing and blocks with pocket screws. Joinery, not fasteners.</li>
<li><strong>Natural stone and premium quartz tops.</strong> Specified to the cabinet, not an afterthought.</li>
<li><strong>Finishes with real grain under them.</strong> Multi-step, over actual wood.</li>
<li><strong>Live experts on the phone.</strong> Before you buy and after it arrives.</li>
</ul>

<p>From around $3,000 for a 60-inch double to $12,000 for an oversized cabinet in a specialty finish. <a href="/inspiration/bathroom-vanity-cost-guide">What drives the price</a>, if you want the detail.</p>

<div class="inspo-cta">
<p>Pick one below, or talk it through with us &mdash; {{contact_hours}}.</p>
<a href="/collections/bathroom-vanities">Shop All Bathroom Vanities</a>
</div>',
 'Luxury Bathroom Vanity | Furniture Grade | BVO',
 'Every luxury bathroom vanity we sell is built on a solid wood frame with dovetail drawers, furniture-grade plywood panels and natural stone tops. From around $3,000.',
 'https://images.bathroomvanitiesoutlet.com/655-V72-BW-3WZ/bathroom-vanities-brittany-72-bright-white-655-v72-bw-3wz-3.webp?width=1600',
 1, 96, 'inspiration', NULL);

-- ── Verify 1: all six rows landed ────────────────────────────
SELECT
  slug,
  page_type,
  is_visible,
  author_id,
  LENGTH(content)                                              AS bytes,
  (LENGTH(content) - LENGTH(REPLACE(content, '<h2>', ''))) / 4  AS h2_count,
  content LIKE '%{{contact_hours}}%'                            AS hours_token,
  -- CORRECTED 2026-12-29. This read '%<%%' when the migration was run,
  -- which matches ANY string containing '<' because both % are wildcards,
  -- so it returned 1 on all six rows and I reported a template leak that
  -- did not exist. A literal percent in LIKE needs the backslash escape.
  -- Re-run against the live rows with the corrected pattern: 0 on all six.
  content LIKE '%<\%%'                                          AS ejs_leak,
  content LIKE '%all solid wood%'                               AS overclaim_1,
  -- Same escape, same reason: '%100%% solid wood%' would also have matched
  -- "100 solid wood" with no percent sign at all.
  content LIKE '%100\% solid wood%'                             AS overclaim_2,
  content LIKE '%solid wood throughout%'                        AS overclaim_3
FROM pages
WHERE slug IN ('narrow-shallow-bathroom-vanity-guide','best-bathroom-vanity-brands',
               'bathroom-vanity-cost-guide','james-martin-vanities-review',
               'one-sink-or-two','luxury-bathroom-vanity')
ORDER BY sort_order;

-- Expect 6 rows. hours_token 1 on all six. ejs_leak, overclaim_1..3 all 0.

-- ── Verify 2: banned phrases nowhere in the batch ────────────
-- The superlative and price-claim ban list from gate_positioning_claims.
SELECT COUNT(*) AS rows_with_banned_phrase
FROM pages
WHERE slug IN ('narrow-shallow-bathroom-vanity-guide','best-bathroom-vanity-brands',
               'bathroom-vanity-cost-guide','james-martin-vanities-review',
               'one-sink-or-two','luxury-bathroom-vanity')
  AND (content LIKE '%lowest price%' OR content LIKE '%best price%'
    OR content LIKE '%unbeatable%'   OR content LIKE '%outlet prices%'
    OR content LIKE '%cheapest%'     OR content LIKE '%#1 %');
-- Expect 0.

-- ── Verify 3: the showroom entity is never named (§1.4) ──────
SELECT COUNT(*) AS rows_naming_other_entity
FROM pages
WHERE slug IN ('narrow-shallow-bathroom-vanity-guide','best-bathroom-vanity-brands',
               'bathroom-vanity-cost-guide','james-martin-vanities-review',
               'one-sink-or-two','luxury-bathroom-vanity')
  AND (content LIKE '%globalvaluesupply%' OR content LIKE '%bathvanitiesplus%'
    OR content LIKE '%Global Value Supply%' OR content LIKE '%Bath Vanities Plus%');
-- Expect 0.

-- ── Verify 4: every internal link resolves to a real page ────
-- Lists the slugs these pages link to that do NOT exist. Expect 0 rows.
SELECT DISTINCT 'MISSING TARGET' AS problem, t.slug
FROM (
  SELECT 'bathroom-vanity-depth-guide'          AS slug UNION ALL
  SELECT 'bathroom-vanity-measuring-mistakes'   UNION ALL
  SELECT 'real-wood-bathroom-vanity-guide'      UNION ALL
  SELECT 'best-bathroom-vanity-brands'          UNION ALL
  SELECT 'bathroom-vanity-cost-guide'
) t
LEFT JOIN pages p ON p.slug = t.slug AND p.is_visible = 1
WHERE p.id IS NULL;

-- ════════════════════════════════════════════════════════════
-- 7. REPOINT THE FARMHOUSE HERO OFF A COMPETITOR'S CDN
-- ════════════════════════════════════════════════════════════
-- ⚠️ THIS IS A LIVE LIABILITY FIX, NOT PART OF THE CONTENT BATCH.
-- Strike this section if you would rather handle it separately.
--
-- /inspiration/farmhouse-bathroom-vanity-ideas currently serves its hero
-- from usbathstore.com — a competitor's Shopify CDN. It is also that
-- page's Pinterest share image.
--
-- THE IMAGE ITSELF IS FINE. It is James Martin's own stock photography of
-- the Breckenridge 36 in Light Natural Oak with a 3cm Eternal Jasmine
-- Pearl top, and as a JM dealer we are licensed for it. The problem is
-- purely the host: a competitor serves our page, carries our bandwidth,
-- sees our referrer traffic, and can swap or kill the file whenever they
-- notice. On a commercial storefront that is somebody else's hand on our
-- most-shared image.
--
-- docs/briefs/HOTLINKED_IMAGES_HANDOFF.md logged this on 2026-09-23 as a
-- cutover blocker and recorded that THREE NEW competitor hosts had
-- appeared while the original list of fourteen was being cleaned. It is
-- still live three months later.
--
-- THE SAME FILE IS ALREADY ON OUR OWN BUNNY ZONE. Verified by eye
-- 2026-12-28: same model, same finish, same top, same frame — round
-- mirror, pendant, herringbone floor, freestanding tub. Visually
-- identical swap, so nothing about the page changes except who serves it.
--
-- ⚠️ WHERE THE LIFESTYLE SHOTS LIVE, because this cost an hour to find:
-- they are in the VANITY-WITH-TOP folders (330-V36-LNO-3EJP), NOT the
-- cabinet-only ones (330-V36-LNO). The cabinet-only folders hold white-
-- background cutouts and joinery details. Our filenames also truncate the
-- finish — "breckenridge-36-light" not "...-light-natural-oak" — so the
-- path cannot be derived from the SKU and finish by hand. Read the real
-- srcset off the product page.
UPDATE pages
   SET og_image = 'https://images.bathroomvanitiesoutlet.com/330-V36-LNO-3EJP/bathroom-vanities-breckenridge-36-light-330-v36-lno-3ejp-5.webp?width=1600'
 WHERE slug = 'farmhouse-bathroom-vanity-ideas'
   AND og_image LIKE '%usbathstore.com%';

-- ── Verify 5: no page in the table hotlinks a competitor ─────
-- Expect 0 rows. If any appear, they are pages this batch did not touch
-- and the handoff brief's prediction has held again.
SELECT slug, og_image
FROM pages
WHERE og_image REGEXP 'usbathstore|bathgems|ostkcdn|lampsplus|bathvanityexperts'
   OR content  REGEXP 'usbathstore|bathgems|ostkcdn|lampsplus|bathvanityexperts';
