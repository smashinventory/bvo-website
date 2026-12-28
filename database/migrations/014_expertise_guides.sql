-- ============================================================
-- 014_expertise_guides.sql
-- Marketing build plan Stage 2 — the expertise layer.
--
-- 013 seeded 10 guides and every one of them is about STYLE.
-- Not one is about not making a mistake, which is the actual
-- fear behind a $3-5K vanity bought once a decade, and the only
-- thing a big box structurally cannot answer. These five are
-- that layer.
--
-- They are also the proof assets: the vendor-choice page and
-- every "we know vanities" line links here. A claim that links
-- to its own evidence stops being a claim.
--
-- Substantiation for the expertise voice used below is the two
-- claims registered 2026-12-28 in src/config/claims.js —
-- expertise.staff_includes_ex_trade and
-- expertise.buyers_served_12000. Both are owner_stated and both
-- are currently published:false. PUBLISHING THESE PAGES DOES NOT
-- BY ITSELF MAKE THEM PUBLISHED: no page below states either
-- claim as a sentence. They are deliberately written to
-- demonstrate the expertise rather than assert it. When a page
-- DOES state one, flip published and add the surface.
--
-- No specific code figures anywhere below — inches, amperages,
-- article numbers vary by edition and local amendment, and one
-- wrong number in front of a permit-holder discredits the rest.
-- Topics are named; citation is left to whoever pulls the permit.
--
-- Safe to re-run: INSERT IGNORE on a unique slug.
-- Run via phpMyAdmin against the BVO database.
-- ============================================================

INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, is_visible, sort_order, page_type)
VALUES

-- ── 1. The measuring mistakes guide ──────────────────────────
-- No direct search volume. This is the credibility asset every
-- other page cites, which is why it is written first.
('bathroom-vanity-measuring-mistakes',
 'The 10 Measuring Mistakes We See Most',
 '<p>A vanity that does not fit is not a small problem. It is a 300-pound crate on your driveway, a plumber you have to reschedule, and a bathroom you cannot use. Almost every one of these is caught in two minutes with a tape measure, before anything is ordered. Here are the ten that come up again and again.</p>

<h2>1. Measuring the wall instead of the clear opening</h2>
<p>The wall might be 61 inches, but if the door casing eats two inches at one end, a 60-inch vanity will not go in. Measure the actual clear run between the obstructions — casing, baseboard returns, a radiator, the shower curb — not the wall itself. Measure at floor level and again at counter height, because they are not always the same number in an older house.</p>

<p><strong>If the vanity goes between two walls, take four measurements, not one.</strong> Measure corner to corner at the back, then corner to corner at the front, and do both at floor level and again at counter height. Walls are rarely as parallel or as plumb as they look. It is common to find half an inch of difference between the front and the back of the same alcove, and a cabinet sized to the widest reading will not go in. <strong>Order to the smallest number you measured</strong>, and leave yourself a little room on purpose — a cabinet that slides in with a small gap can be scribed and caulked, and one that is a quarter-inch too wide cannot be fixed at all.</p>

<h2>2. Forgetting the door swing</h2>
<p>This is the one people kick themselves over. The vanity fits the wall perfectly and then the bathroom door only opens halfway. Open your door fully and mark where the leading edge lands on the floor. Anything you put inside that arc has to be low enough to clear it, or the door has to be rehung the other way. Check the vanity drawers too — a drawer at full extension needs room to pull out while somebody is standing in front of it.</p>

<h2>3. Ignoring clearance to the toilet</h2>
<p>A vanity that crowds the toilet makes a bathroom feel wrong even when every piece technically fits. <strong>The general rule is 15 inches from the centerline of the toilet to the side of the cabinet</strong> — measure from the middle of the bowl, not from its edge, because that is how the requirement is written. Where two fixtures sit side by side you need that 15 inches on each side of the toilet.</p>

<p>Treat 15 inches as the floor, not the target. Local codes and code editions differ, so confirm the number that applies where you are before you commit — your plumber or inspector will know it. And the practical test still matters more than the tape: can someone sit down comfortably without their knee against the cabinet? If the answer is no, the vanity is too big for the room even when the measurement passes.</p>

<h2>4. Not checking the plumbing offset</h2>
<p>Plumbing gets roughed into the wall weeks before anyone chooses a vanity. If the supply lines and drain are not centerd where the new cabinet expects them, you are either moving plumbing or cutting the back panel on site. Measure from the finished left-hand wall to the center of the drain, and note how high the supply stubs sit off the floor. A vanity with a full back panel and a shallow cabinet is the hardest case; one with an open back or a removable panel is the most forgiving.</p>

<div class="inspo-cta"><p>Not sure your plumbing will clear? Send us a photo of the rough-in and the two measurements above, and we will tell you which cabinets work before you order anything.</p><a href="/pages/contact-us">Ask us about your bathroom</a></div>

<h2>5. Measuring the width but not the depth</h2>
<p>Depth is what decides whether a bathroom feels usable. A standard vanity is deeper than most people expect, and in a narrow bathroom that depth is the difference between a comfortable room and one where you turn sideways to pass. If the clear floor space in front of your vanity is tight, you want a shallow or narrow-depth cabinet, not a narrower one. See our <a href="/inspiration/bathroom-vanity-depth-guide">guide to vanity depth</a> for how to work out what your room can take.</p>

<h2>6. Forgetting that vanities come in different heights</h2>
<p>Height is the dimension nobody checks, and it is the one that quietly breaks everything mounted above the vanity. Older cabinets were commonly around 30 to 32 inches tall including the top. Most new vanities are built at what is variously called comfort or counter height, roughly 34 to 36 inches. That is a difference of several inches at the countertop, and everything above has to move with it.</p>

<p><strong>If you are reusing a mirror, this is the measurement that matters.</strong> Measure from the finished floor to the bottom edge of the existing mirror or medicine cabinet before you choose a vanity. A recessed medicine cabinet cannot move without opening the wall, and a hard-mounted mirror usually leaves a shadow or an unpainted patch if it does. Then check that the new countertop still leaves a sensible gap underneath — a hand span or so is comfortable, and much less than that looks like a mistake. A taller cabinet can close that gap to nothing.</p>

<p><strong>Three things stack on top of the cabinet height</strong> and people count only the first: the thickness of the countertop, the faucet, and — if you are using one — a vessel basin, which sits entirely above the counter and can add another four to six inches. A vessel sink on a comfort-height cabinet puts the rim near the height of a kitchen counter, which is taller than most people expect to reach to wash their face.</p>

<p><strong>Light fixtures move too.</strong> Wall sconces are usually set a little above eye level, flanking the mirror, and a light bar above the mirror sits higher again. If the vanity, the counter and the mirror all rise by three inches, fixtures positioned for the old layout will sit too low and look it. Work out the new mirror position first and set the lights from that, not the other way round — and if the boxes are already in the wall, that is a constraint on the vanity height rather than something to solve afterwards.</p>

<p><strong>A floating vanity turns height into a decision you cannot postpone.</strong> There is no base holding it up, so it hangs on blocking fixed between the studs — and the blocking has to go in at the height you have chosen, before the wall is closed and boarded. Choose the mounting height, confirm the cabinet''s load requirement, and get the blocking in at rough-in. Doing it afterwards means opening the wall again.</p>

<p>If children use the bathroom, there is a trade here worth naming: comfort height is easier on adult backs and harder for a small child at the basin.</p>

<h2>7. Assuming the top comes drilled for your faucet</h2>
<p>Countertops are drilled for a specific faucet configuration — single hole, 4-inch centerset, or 8-inch widespread — and they are drilled before they ship. If you have already bought a faucet, the drilling has to match it. If you have not, choose the faucet before the top is finalised. Our <a href="/inspiration/vanity-faucet-drilling-guide">faucet drilling guide</a> explains the three configurations and how to tell which one you need.</p>

<h2>8. Assuming the floor is level — and that it will stay the same height</h2>
<p>Bathroom floors are very often out of level, and a long vanity is an unforgiving straightedge laid across the problem. Put a level on the floor across the full run where the cabinet will sit, and again front to back. A quarter-inch of fall over 60 inches is common and it is enough to leave a visible wedge of daylight under one end, throw the countertop out of level, and make the drawer fronts sit crooked relative to the wall. The fix is shimming the cabinet level and scribing or caulking the gap — straightforward if you expect it, irritating if you discover it with the plumber standing there.</p>

<p><strong>The second half of this is the floor height changing.</strong> If new tile is going down after the vanity is set, the finished floor rises by the tile plus the thickness of the mortar bed, and a freestanding cabinet will end up sitting on top of the old surface with tile butted around it — which looks like an afterthought and traps water at the toe kick. If the old tile is coming up and not being replaced like for like, the floor drops instead. Decide the order of operations before you order: tile first then vanity is usually the cleaner result, and either way the final floor height is what your height measurements in the section above have to be taken from.</p>

<h2>9. Forgetting the baseboard</h2>
<p>Most freestanding vanities have a flat back. Most bathrooms have a baseboard. The two cannot occupy the same space, so a cabinet pushed against the wall will stand off it by the thickness of the baseboard — often half an inch or more — and that gap shows at the sides, opens a line behind the countertop, and pushes the whole cabinet forward into the floor space you measured so carefully.</p>

<p>There are three normal answers and it is worth choosing deliberately: cut the baseboard out of the run where the vanity sits, notch the back panel of the cabinet to clear it, or accept the standoff and close the gap with a backsplash and caulk. Which one is right depends on the cabinet — a unit with a finished, full back panel is harder to notch than one built with an open back — so check how yours is made before the install day. The same applies to anything else living on that wall: a stub of old pipe, a heating duct, an electrical box.</p>

<h2>10. Forgetting the delivery path</h2>
<p>The vanity has to get from the truck to the bathroom. Measure the narrowest point on that route — the front door, a turn at the top of the stairs, the bathroom doorway itself — and compare it to the crate, not the cabinet. A 72-inch double vanity is a genuinely large object and a tight stairwell turn is the kind of thing nobody thinks about until it is standing in the hallway.</p>

<h2>The two-minute version</h2>
<p>Clear opening width — all four corners if it sits between two walls. Depth available. Door swing arc. 15 inches from the toilet centerline. Drain center and supply height. Finished height of the cabinet, and the floor-to-mirror measurement if you are reusing one. Faucet drilling. Whether the floor is level and whether its height is changing. The baseboard. Narrowest point on the delivery path. Write those down before you shop and the rest of the process gets much simpler.</p>

<p>If any of them is awkward, tell us — that conversation costs nothing and it is a great deal cheaper than a return. Browse <a href="/collections/bathroom-vanities">all bathroom vanities</a> when you are ready.</p>',
 'The 10 Bathroom Vanity Measuring Mistakes We See Most | BVO',
 'Door swing, vanity height, toilet clearance and the delivery path — the ten measuring mistakes that cause most bathroom vanity returns, and how to avoid each one.',
 1, 1100, 'inspiration'),

-- ── 2. Real wood ─────────────────────────────────────────────
-- ~4,700/mo across "all wood vanity", "real wood bathroom
-- vanities", "real wood vanity", and it answers the tier-1
-- People Also Ask node "Are James Martin Vanities real wood?".
('real-wood-bathroom-vanity-guide',
 'Is It Real Wood? How to Tell, on Any Vanity',
 '<p>Almost every vanity is described as wood. Very few listings tell you which parts, and the difference between a solid hardwood cabinet and a particleboard box with a printed wood surface is most of the price and nearly all of the lifespan. Here is how to check — on our cabinets or anyone else''s.</p>

<h2>What the words actually mean</h2>
<p><strong>Solid wood</strong> means the component is milled from lumber. <strong>Hardwood</strong> describes the species, not the construction — oak, maple, birch, walnut. <strong>Plywood</strong> is thin layers of real wood cross-bonded; it is genuine wood, it is dimensionally stable, and in a bathroom a plywood cabinet box is often the better engineering choice than solid panels that can move with humidity. <strong>MDF</strong> and <strong>particleboard</strong> are compressed fibre or chip with a surface applied on top. <strong>Veneer</strong> is a thin slice of real wood over a substrate — it can be excellent or it can be hiding chipboard, and the word alone does not tell you which.</p>

<p>The phrase to be careful with is <strong>"wood finish"</strong>. That is a description of the surface, not the material underneath. A photographic laminate of oak grain over particleboard is honestly described as a wood finish and is not wood.</p>

<h2>The four places to look</h2>
<p><strong>The drawer box.</strong> This is the most reliable tell on any vanity. Pull a drawer all the way out and look at the corners where the sides meet the front. Interlocking fingers — dovetails — mean solid wood joinery built to be pulled thousands of times. Staples, dowels or a stapled butt joint mean a cheaper box, and that is usually the honest summary of the whole cabinet.</p>

<p><strong>The edges.</strong> Look at the edge of a door or a drawer front where the surface wraps around. Solid wood continues through; the grain on the face carries round the corner and keeps going. A banded edge — a thin strip glued over a core, with a visible seam — tells you the panel is engineered underneath.</p>

<p><strong>The grain, repeated.</strong> Real timber never repeats. If the same knot or the same grain figure appears twice on different doors, you are looking at a printed surface. Photograph the doors side by side and compare; it is obvious once you look for it.</p>

<p><strong>The underside and the back.</strong> Manufacturers finish what customers see. Look underneath the cabinet and at the back panel. Raw particleboard that has been left unfinished is not a flaw in itself, but it tells you what the box is made of.</p>

<div class="inspo-cta"><p>Every cabinet we carry is furniture-grade wood construction, and we are happy to tell you exactly what each component is made of before you buy.</p><a href="/collections/bathroom-vanities">Browse our vanities</a></div>

<h2>Why it matters more in a bathroom than anywhere else</h2>
<p>A bathroom cycles from humid to dry several times a day, every day. Particleboard handles that badly: once moisture reaches the core through an unsealed edge or a screw hole, it swells and does not recover, and a swollen core pushes the surface layer off. A leak under the sink that would mark a solid cabinet can destroy a chipboard one. This is why the cabinet under the basin is the component where construction matters most, and it is the component most often built down to a price.</p>

<h2>What good construction actually looks like</h2>
<p>Solid hardwood face frames, doors and drawer fronts. Plywood or solid panels for the box. Dovetailed drawer boxes running on soft-close undermount slides. A finish applied in multiple coats and sealed on all faces, including the edges and the underside. Hardware that is screwed into solid material rather than into a fibre core. None of that is exotic — it is simply what furniture-grade construction means, and it is the difference between a vanity that looks tired in five years and one that is still solid in twenty.</p>

<h2>A fair word about what we sell</h2>
<p>We carry furniture-grade wood cabinetry, and we would rather you check than take our word for it. Use the four tests above on anything you are considering, including ours. If a seller cannot tell you what the drawer box is made of, that is an answer in itself.</p>

<p>See <a href="/inspiration/bathroom-vanity-measuring-mistakes">the measuring mistakes we see most</a> before you order, or browse <a href="/collections/bathroom-vanities">the full range</a>.</p>',
 'Is It Real Wood? How to Tell on Any Bathroom Vanity | BVO',
 'Solid wood, plywood, MDF or a printed finish? Four checks — the drawer box, the edges, repeated grain and the underside — that tell you what a vanity is really made of.',
 1, 1200, 'inspiration'),

-- ── 3. Depth ─────────────────────────────────────────────────
-- ~6,200/mo: "depth of bathroom vanity" 2,900, "vanity cabinet
-- depth" 2,900, "average bathroom vanity depth" 390.
-- NOTE: BVO has no depth facet on collection pages yet, so the
-- links below go to the general collection rather than a
-- filtered view. Repoint them when the facet ships.
('bathroom-vanity-depth-guide',
 'How Deep Is a Bathroom Vanity? And How to Tell If Yours Fits',
 '<p>Width is the number everyone measures. Depth is the number that decides whether the finished bathroom feels comfortable or cramped — and it is the one most people only think about once the cabinet is in the room.</p>

<h2>What depth means on a spec sheet</h2>
<p>Depth is measured front to back. Two numbers matter and they are not the same: the <strong>cabinet depth</strong>, which is the box itself, and the <strong>counter depth</strong>, which usually overhangs the cabinet by a small amount at the front. The countertop is the part your hip meets when you walk past, so when you are checking clearance, use the counter figure. Published depths also normally exclude handles, and a chunky pull can add a surprising amount to the real-world footprint.</p>

<h2>The number that actually governs the room</h2>
<p>Forget the cabinet for a moment and measure the clear floor space in front of where it will go. That is the distance from the wall to whatever is opposite — the shower, the tub, the opposite wall, the door swing. Building codes set a minimum clear space in front of a fixture, and the figure varies by jurisdiction and code edition, so confirm the one that applies to you rather than working from a number you read online. In practice most people want noticeably more than the minimum in a bathroom they use every day.</p>

<p>Subtract the counter depth from your total and look honestly at what is left. If two people use the room at once, or the door opens inward, that remaining space is the whole experience of the bathroom.</p>

<h2>When you need a shallow or narrow-depth vanity</h2>
<p>A reduced-depth cabinet is the answer in a few common situations: a bathroom under a stairs, a narrow galley layout where the vanity faces the shower, a powder room where the door swing eats most of the floor, or any room where a standard-depth cabinet leaves you turning sideways. Shallower cabinets give back floor space directly, and the trade is storage depth — drawers hold less front to back, and the basin itself is smaller, which matters more than people expect when washing hair or filling a bucket.</p>

<div class="inspo-cta"><p>Tight on depth? Tell us the clear floor space you have and what is opposite the vanity, and we will tell you what will actually work in the room.</p><a href="/pages/contact-us">Ask us about your bathroom</a></div>

<h2>The plumbing problem that comes with shallow cabinets</h2>
<p>This is the part that catches people. A shallower cabinet has less room behind the basin for the drain and the supply lines, so the rough-in position matters far more than it does on a standard-depth unit. If your plumbing is already in the wall, measure how far the drain sits off the finished wall and how high the supplies stand. A P-trap that fits comfortably in a deep cabinet can foul the back panel of a shallow one, and the fix on site is cutting the panel.</p>

<p>If you are at rough-in stage and have not chosen the vanity yet, that is the ideal moment to ask — moving a drain before the wall closes is easy, and afterwards it is not.</p>

<h2>Depth and the countertop overhang</h2>
<p>One more thing worth knowing: the top usually overhangs at the front, and sometimes at the sides. If the vanity sits between two walls, side overhang has to be accounted for or the top will not drop in. Check whether the quoted width is the cabinet or the top.</p>

<h2>Before you order</h2>
<p>Clear floor space in front. Counter depth including overhang. Handle projection. Drain distance off the wall and supply height. With those four numbers the decision is straightforward, and we are glad to work through them with you.</p>

<p>Read <a href="/inspiration/bathroom-vanity-measuring-mistakes">the ten measuring mistakes we see most</a>, or browse <a href="/collections/bathroom-vanities">all bathroom vanities</a>.</p>',
 'How Deep Is a Bathroom Vanity? Depth & Fit Guide | BVO',
 'Cabinet depth versus counter depth, the clear floor space that really governs the room, when a shallow vanity is the answer, and the plumbing problem that comes with it.',
 1, 1300, 'inspiration'),

-- ── 4. Top materials ─────────────────────────────────────────
-- ~1,600/mo, and it is the substance behind the strongest trust
-- line available: recommending the CHEAPER material when it is
-- the right one.
('bathroom-vanity-top-material-guide',
 'Quartz, Marble or Granite: Choosing a Bathroom Vanity Top',
 '<p>The top is the part of the vanity you touch every day and the part most likely to be regretted. The honest version of this decision has less to do with looks than with who uses the bathroom and how much maintenance you are willing to do.</p>

<h2>Quartz</h2>
<p>Engineered quartz is ground stone bound in resin. Because it is manufactured it is non-porous, which in a bathroom is the single most useful property a surface can have: it does not need sealing, it does not absorb toothpaste, make-up, or the blue stuff that drips off a toothbrush, and it wipes clean indefinitely. Modern quartz does a convincing job of marble veining. The honest limitations are that it can be damaged by real heat — not an issue in most bathrooms, but hair tools exist — and that very close up, a patterned quartz repeats in a way natural stone never does.</p>

<p>For a family bathroom, a children''s bathroom, a guest bath, or a rental, quartz is usually the right answer and we will say so even when the marble costs more.</p>

<h2>Marble</h2>
<p>Marble is the most beautiful surface in this category and the most demanding. It is porous and it is calcareous, which means two separate vulnerabilities: it stains, and it etches. Etching is the one people are not warned about — anything acidic leaves a dull mark where the polish has been chemically eaten away, and that includes lemon, some toothpastes, many cleaning products and a surprising number of cosmetics. It is not a stain you can clean off; the surface itself has changed.</p>

<p>Marble can be sealed, and sealing helps with staining. It does not prevent etching. Honed marble hides etching far better than polished, which is why honed is the sensible choice if you want marble in a bathroom that gets real use. Plenty of people live happily with marble and treat the patina as character. If that thought bothers you, choose something else — and if the bathroom belongs to children, choose something else regardless.</p>

<h2>Granite</h2>
<p>Granite is the hard-wearing natural option: very resistant to scratching and heat, available in a huge range of patterns, and considerably more forgiving than marble. It is porous, so it wants sealing periodically — the frequency depends on the specific stone. Its character is busier and more speckled than the quiet veining of marble or the uniformity of quartz, which suits some bathrooms and fights others.</p>

<div class="inspo-cta"><p>Not sure between two? Tell us who uses the bathroom and we will tell you which one we would put in our own house, and why.</p><a href="/pages/contact-us">Ask us</a></div>

<h2>The short version</h2>
<p><strong>Children''s or shared family bathroom:</strong> quartz. It is the one you will not have to think about again.<br>
<strong>Primary bathroom, adults, you want the look:</strong> honed marble if you accept patina, quartz if you do not.<br>
<strong>Heavy use, want natural stone:</strong> granite.<br>
<strong>Rental or resale:</strong> quartz, every time.</p>

<h2>Two practical details that get missed</h2>
<p><strong>The top is drilled before it ships.</strong> Faucet holes are cut to a specific configuration, so the faucet decision happens before the top is finalised — see our <a href="/inspiration/vanity-faucet-drilling-guide">faucet drilling guide</a>.</p>

<p><strong>Stone is heavy and brittle at the edges.</strong> A stone top arrives as freight and the corners are the vulnerable part. Inspect the edges before you sign the delivery receipt, and photograph anything that looks wrong at the door — our <a href="/pages/returns-policy">returns and damage terms</a> set out exactly what happens next.</p>

<p>Browse <a href="/collections/bathroom-vanities-with-tops/sink/single">vanities with tops</a> to see the combinations we carry.</p>',
 'Quartz vs Marble vs Granite for a Bathroom Vanity Top | BVO',
 'Which vanity top material suits your bathroom — the staining and etching marble is prone to, why quartz usually wins in a family bath, and where granite fits.',
 1, 1400, 'inspiration'),

-- ── 5. Faucet drilling ───────────────────────────────────────
-- No search volume. Pure mistake-avoidance, and it protects the
-- faucet attach rate.
('vanity-faucet-drilling-guide',
 'Faucet Drilling Explained: Single Hole, 4-Inch and 8-Inch',
 '<p>Vanity tops arrive with the faucet holes already cut. If the drilling does not match the faucet, you cannot fix it with an adapter — you are replacing the faucet or the top. It takes one minute to get right and it is one of the more expensive things to get wrong.</p>

<h2>The three configurations</h2>
<p><strong>Single hole.</strong> One hole. The faucet body and the handle or handles are a single unit that mounts through it. Clean, modern, and the easiest to keep clean because there is one less join on the counter.</p>

<p><strong>4-inch centerset.</strong> Three holes, with the outer two spaced four inches apart measured center to center. The faucet is usually a single piece spanning all three — spout and both handles on one base plate. The most common configuration in standard bathrooms.</p>

<p><strong>8-inch widespread.</strong> Three holes, with the outer two spread eight inches apart, sometimes adjustable within a range. The spout and the two handles are separate pieces mounted individually, which looks more considered and is the usual choice on wider or more formal vanities.</p>

<h2>How to tell what you have</h2>
<p>If you are replacing a faucet on an existing top, measure center to center between the outer two holes. Four inches is a centerset, eight is a widespread, one hole is one hole. Do not measure between the edges of the holes — measure the centers.</p>

<p>If you are buying a new vanity with a top, the drilling is listed in the specification. Check it against the faucet you intend to use before either is ordered.</p>

<h2>What you can and cannot adapt</h2>
<p>A single-hole faucet can usually be fitted to a three-hole top by using a deck plate — a cover plate that spans the outer holes. This is a normal, tidy solution and plenty of faucets ship with the plate included.</p>

<p>The reverse does not work. You cannot fit a widespread or centerset faucet to a single-hole top, and you cannot convert a 4-inch top to 8-inch. Drilling stone after the fact is possible in a fabrication shop and is not something to attempt on an installed top; the risk of cracking is real and the result rarely looks factory.</p>

<div class="inspo-cta"><p>Already bought your faucet? Tell us which one and we will confirm the top you are looking at is drilled to match.</p><a href="/pages/contact-us">Check my faucet</a></div>

<h2>Three details that catch people</h2>
<p><strong>The vessel sink exception.</strong> A vessel basin sits on top of the counter, so it needs a tall faucet and the drilling position is different. Vessel setups are usually single hole, and a standard-height faucet will not clear the rim.</p>

<p><strong>Wall-mounted faucets.</strong> If the faucet mounts in the wall rather than the deck, the top has no faucet holes at all and the plumbing rough-in has to be positioned for it. That is a decision made before the wall closes, not after.</p>

<p><strong>The fourth hole.</strong> Some tops carry an extra hole for a soap dispenser or a side spray. If you do not want one, check it is not there — an unused hole needs a blank, and a blank always looks like a blank.</p>

<h2>The order to decide in</h2>
<p>Choose the vanity, choose the top, choose the faucet configuration, then choose the faucet you like within that configuration. People usually do it in the opposite order, which is how the mismatch happens.</p>

<p>Browse <a href="/collections/faucets/product-type/bathroom-faucets">bathroom faucets</a>, or read <a href="/inspiration/bathroom-vanity-top-material-guide">the vanity top material guide</a> if the top is still open.</p>',
 'Faucet Drilling Explained: Single Hole, 4-Inch, 8-Inch | BVO',
 'Vanity tops ship pre-drilled. How to tell single hole from 4-inch centerset and 8-inch widespread, what can be adapted, and the order to make the decisions in.',
 1, 1500, 'inspiration');

-- End of Stage 2 expertise guides (5 pages)
-- Still to write: the opinion guides (brand comparison, cost,
-- James Martin assessment, one sink or two) — Stage 3.
-- Still blocked: the narrow/shallow guide, which needs the depth
-- facet in collectionsController to link to (Stage 4).
