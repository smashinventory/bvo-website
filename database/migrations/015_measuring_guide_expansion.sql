-- ============================================================
-- 015_measuring_guide_expansion.sql
-- Owner review of the measuring guide, 2026-12-28. Three
-- additions from someone who has done this on site:
--
--   * the 15-inch toilet clearance, measured from the CENTERLINE
--   * a height section — vanity heights vary, and reusing a fixed
--     mirror or existing light boxes makes height the governing
--     dimension, not an afterthought
--   * how to measure an alcove: four corners, not one, because
--     walls are rarely parallel
--
-- Then expanded to ten, which is the normal shape for a guide like
-- this and gave room for two more real ones: an out-of-level floor
-- (and a floor height that changes with the tile), and the
-- baseboard a flat-backed cabinet cannot sit against.
--
-- These rows are ALREADY LIVE from 014, so this is an UPDATE, not
-- an insert. A backup table is taken first; the rollback is at the
-- bottom of this file.
--
-- Run in phpMyAdmin against the BVO database.
-- ============================================================

DROP TABLE IF EXISTS pages_backup_015_20261228;
CREATE TABLE pages_backup_015_20261228 AS
  SELECT * FROM pages WHERE slug IN ('bathroom-vanity-measuring-mistakes', 'bathroom-vanity-depth-guide');

UPDATE pages SET
  title      = 'The 10 Measuring Mistakes We See Most',
  content    = '<p>A vanity that does not fit is not a small problem. It is a 300-pound crate on your driveway, a plumber you have to reschedule, and a bathroom you cannot use. Almost every one of these is caught in two minutes with a tape measure, before anything is ordered. Here are the ten that come up again and again.</p>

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
  meta_title = 'The 10 Bathroom Vanity Measuring Mistakes We See Most | BVO',
  meta_desc  = 'Door swing, vanity height, toilet clearance and the delivery path — the ten measuring mistakes that cause most bathroom vanity returns, and how to avoid each one.'
WHERE slug = 'bathroom-vanity-measuring-mistakes' AND page_type = 'inspiration';

UPDATE pages SET
  title      = 'How Deep Is a Bathroom Vanity? And How to Tell If Yours Fits',
  content    = '<p>Width is the number everyone measures. Depth is the number that decides whether the finished bathroom feels comfortable or cramped — and it is the one most people only think about once the cabinet is in the room.</p>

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
  meta_title = 'How Deep Is a Bathroom Vanity? Depth & Fit Guide | BVO',
  meta_desc  = 'Cabinet depth versus counter depth, the clear floor space that really governs the room, when a shallow vanity is the answer, and the plumbing problem that comes with it.'
WHERE slug = 'bathroom-vanity-depth-guide' AND page_type = 'inspiration';

-- ── Verify ───────────────────────────────────────────────────
SELECT slug, title,
       CHAR_LENGTH(content)                        AS content_len,
       content LIKE '%<h2>10. %'                   AS has_item_10,
       content LIKE '%centerline of the toilet%'   AS has_15_inch,
       content LIKE '%different heights%'          AS has_height,
       content LIKE '%corner to corner%'           AS has_alcove
  FROM pages
 WHERE slug IN ('bathroom-vanity-measuring-mistakes', 'bathroom-vanity-depth-guide');

-- ── Rollback ─────────────────────────────────────────────────
-- UPDATE pages p JOIN pages_backup_015_20261228 b ON b.id = p.id
--    SET p.title=b.title, p.content=b.content,
--        p.meta_title=b.meta_title, p.meta_desc=b.meta_desc;
