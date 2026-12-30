-- ───────────────────────────────────────────────────────────────────────────
-- 035_about_us_four_pillars.sql
--
-- /pages/about-us — replace "Our Story" + "Why Choose Us?" with the four
-- pillars from docs/briefs/ABOUT_PAGE_DRAFT.md. Plan §1.1–§1.4 plus
-- "What we don't carry, and why".
--
-- Founder named: Sam Nazer, from /admin/authors (author id 1,
-- "Founder, Bathroom Vanities Outlet · In construction since 1999").
-- That closes 1B.2, which said "I am open to naming" without giving one.
--
-- ⚠️ THE PARTNERS BLOCK IS NOT TOUCHED. Everything from `<h2>Our Partners:</h2>`
-- to the end of the page is carried across byte-for-byte, because it holds the
-- four Bunny logo tags that 034 just installed with width/height/loading. The
-- new copy is spliced in FRONT of it.
--
-- ⚠️ WHY SQL AND NOT THE ADMIN EDITOR. Quill strips loading="lazy" from every
-- image (verified on page 10: all 19 images lost it). Pasting this through the
-- editor would silently undo 034's attributes the same day they went in.
--
-- CLAIMS CHECKED BEFORE WRITING, not assumed:
--   warrantyComparison.standing() → {total:7, beatUs:1, equalUs:1, behindUs:4,
--   medianYears:1, multiple:25}. So "25 years, where most of this category
--   offers one" and "25 times the median" are both current, and "among the
--   longest" is the correct form — one brand beats us, so "the longest" would
--   be false. Both phrasings used here are in APPROVED_CLAIMS. None of
--   FORBIDDEN_SUPERLATIVES appears in this copy.
--
-- §1.4 ENTITY SEGREGATION: the founder is named, the showroom business is NOT,
-- and this page says nothing about BVO trading since 1999 — only that Sam has.
-- gate_entity_segregation covers templates; this page lives in the database
-- where the gate cannot reach, so the constraint is held by hand here.
--
-- RUN ORDER: 0, read 1, then 2, then 3.
-- ───────────────────────────────────────────────────────────────────────────


-- ── 0. BACKUP ──────────────────────────────────────────────────────────────
-- Separate from 034's backup, so either change can be reverted on its own.
-- Revert: UPDATE pages p JOIN pages_backup_about_pillars b ON b.id = p.id
--         SET p.content = b.content WHERE p.slug = 'about-us';

CREATE TABLE IF NOT EXISTS pages_backup_about_pillars AS
SELECT * FROM pages WHERE slug = 'about-us';

SELECT COUNT(*) AS rows_backed_up, LENGTH(content) AS content_bytes
  FROM pages_backup_about_pillars;


-- ── 1. PRE-CHECK ───────────────────────────────────────────────────────────
-- partners_anchor must be 1 — the splice point. on_bunny must be 4, meaning
-- 034 ran and the logos are in place. If partners_anchor is 0, STOP: the
-- heading text differs and the splice would drop the whole Partners section.

SELECT
  LENGTH(content)                                          AS bytes_before,
  content LIKE '%<h2>Our Partners:</h2>%'                  AS partners_anchor_expect_1,
  (LENGTH(content) - LENGTH(REPLACE(content, 'images.bathroomvanitiesoutlet.com', '')))
    / LENGTH('images.bathroomvanitiesoutlet.com')          AS on_bunny_expect_4,
  content LIKE '%Our Story%'                               AS old_copy_present_expect_1
FROM pages WHERE slug = 'about-us';


-- ── 2. THE EDIT ────────────────────────────────────────────────────────────
-- New copy, then everything from the Partners heading onward, unchanged.

UPDATE pages
   SET content = CONCAT(
'<h2>The Bathroom Renovation Experts</h2>',
'<p><strong>We don’t sell you a vanity. We make sure your bathroom turns out right.</strong></p>',
'<p>There is a version of this business that just lists products and waits. Anyone can do that, and plenty of people are. We would rather be the firm you call when it actually matters which vanity you pick — because it does matter, and because most of what goes wrong is decided before anything is ordered.</p>',
'<p>Here is what we bring to that.</p>',

'<h2>Expertise</h2>',
'<p>Sam Nazer has been in construction services and retail since 1999, with eleven of those years spent running bathroom remodeling showrooms — the kind where people walk in with a tape measure and a photo on their phone, and leave with something that fits.</p>',
'<p>Behind that is a team of five, each with six to ten years in bath showroom retail. Between them they have seen every way a job can go sideways: the wall that is out of square, the drain that sits two inches off, the finish that looked right on a screen and wrong in daylight.</p>',
'<p>That experience is why we do this online the way we do. Nobody here is reading a spec sheet back to you.</p>',

'<h2>Taste</h2>',
'<p>Watch wood tones for twenty years and you learn something. First it was golden oak. Then cherry. Then mahogany. Then ebony. Now it is natural oak and warm walnut, and somebody is already deciding what comes after.</p>',
'<p>White and cream have outlasted all of it.</p>',
'<p>We are not against a trend — some of the best bathrooms we have sold were firmly of their moment. But you are buying something you will live with for fifteen years, and we think you deserve to know which choices age and which ones don’t. When you ask us, you will get a straight answer, including the one that costs us the bigger sale.</p>',

'<h2>Trust</h2>',
'<p>We carry a lot. We also refuse things, and we will tell you exactly why.</p>',
'<p>The clearest example is vessel sinks. They were everywhere for a while, and we watched the problems pile up: they leak at the seal, they eat the counter space you were trying to gain, and using one puts your hands above your elbows so the water runs down your forearms and into your sleeves. Undermount sinks have been around for decades and have none of those problems. So we don’t stock vessel sinks, and we would rather lose that order than sell you a daily annoyance.</p>',
'<p>The same instinct runs through how we handle the parts customers never think about until they go wrong — freight, damage, claims, warranty. Our terms are written to be read before you buy, not after something breaks.</p>',

'<h2>Character</h2>',
'<p>We are a small team that answers the phone. Sam Nazer is a real person whose name is on this, not a brand voice.</p>',
'<p>We will not be the cheapest listing you find today, and we are not trying to be. What we will be is the people who told you the truth about a product, picked up when you called, and were still here in three years when the soft-close hinge needed a part.</p>',

'<h2>What we don’t carry, and why</h2>',
'<p>Most retailers judge themselves by how much they stock. We think a catalogue is also a set of decisions about what <em>not</em> to sell.</p>',
'<h3>Vessel sinks</h3>',
'<p>Three reasons, and all three come from watching customers live with them:</p>',
'<ul>',
'<li><strong>They leak.</strong> The seal between bowl and counter is the failure point, and it is a maintenance item for as long as you own it.</li>',
'<li><strong>They are uncomfortable to use.</strong> The bowl sits above the counter, so your hands end up above your elbows. Water runs down your forearms and wets your sleeves. You notice it every single day.</li>',
'<li><strong>They take the counter space you were trying to create.</strong> A vessel occupies the surface instead of sitting under it.</li>',
'</ul>',
'<p>Undermount sinks have been the standard for decades and avoid all three. We have no interest in selling you something we would not put in our own bathroom.</p>',

'<h2>Why the warranty is worth reading</h2>',
'<p>A twenty-five-year limited warranty on cabinetry, where most of this category offers one year — and ninety days is not unusual.</p>',
'<p>It is not the longest term anybody publishes, and we are not going to pretend otherwise. It is among the longest, and it is twenty-five times the median. Ask us what it covers and what it doesn’t, including stone tops, and we will tell you before you order rather than after.</p>',

         SUBSTRING(content, LOCATE('<h2>Our Partners:</h2>', content))
       )
 WHERE slug = 'about-us'
   AND content LIKE '%<h2>Our Partners:</h2>%';


-- ── 3. VERIFY ──────────────────────────────────────────────────────────────
-- The four pillar headings must be present, the old copy gone, and the
-- Partners block must still carry all four Bunny logos with loading="lazy".

SELECT
  LENGTH(content)                                          AS bytes_after,
  content LIKE '%<h2>Expertise</h2>%'                      AS v_expertise,
  content LIKE '%<h2>Taste</h2>%'                          AS v_taste,
  content LIKE '%<h2>Trust</h2>%'                          AS v_trust,
  content LIKE '%<h2>Character</h2>%'                      AS v_character,
  content LIKE '%Sam Nazer%'                               AS v_founder_named,
  content LIKE '%<h3>Vessel sinks</h3>%'                   AS v_dont_carry,
  content LIKE '%twenty-five times the median%'            AS v_warranty,
  content LIKE '%Our Story%'                               AS old_copy_gone_expect_0,
  content LIKE '%Why Choose Us%'                           AS old_copy2_gone_expect_0,
  (LENGTH(content) - LENGTH(REPLACE(content, 'loading="lazy"', '')))
    / LENGTH('loading="lazy"')                             AS lazy_imgs_expect_4,
  (LENGTH(content) - LENGTH(REPLACE(content, '<img', ''))) / 4  AS total_imgs_expect_4,
  content LIKE '%<h2>Our Partners:</h2>%'                  AS partners_intact_expect_1
FROM pages WHERE slug = 'about-us';
