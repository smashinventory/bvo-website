-- ───────────────────────────────────────────────────────────────────────────
-- 023_about_us_images_to_bunny.sql
--
-- /pages/about-us — move all four partner logos onto the Bunny pull zone.
--
-- MEASURED 2026-12-29, before this ran:
--   page rendered at 373,343 bytes for 3,421 characters of visible text
--   366,248 of those bytes (98%) were two logos pasted in as base64 data URIs
--   the other two logos were hotlinked from hosts we do not control
--
-- The four files were re-encoded to WebP, capped at 1000px wide, and uploaded
-- to the bvo-images storage zone under pages/ (created for this; the zone was
-- otherwise all SKU folders, and these are not product images):
--
--   ER Vanities       2181x801 PNG  267 KB base64 -> 1000x367 WebP  10.8 KB
--   Huntington Brass  1398x402 PNG   91 KB base64 -> 1000x288 WebP   6.5 KB
--   Cosentino          900x500 PNG   hotlinked    ->  900x500 WebP   5.4 KB
--   James Martin      1445x413 AVIF  hotlinked    -> 1000x286 WebP  35.8 KB
--
-- All four verified loading from images.bathroomvanitiesoutlet.com/pages/
-- at the dimensions above BEFORE this migration was written.
--
-- ⚠️ WHY SQL AND NOT THE ADMIN EDITOR. The page editor is Quill, which strips
-- srcset/sizes/loading from every image (verified on page 10: all 19 images
-- lost them) and deletes tables outright. See 022's header. The editor
-- replacement is parked until after White Glove.
--
-- ⚠️ TAG SHAPE. All four source tags are exactly `<img src="..." alt="...">`
-- with no other attributes and no '>' inside any attribute value — confirmed
-- by reading the rendered DOM. The hotlink replacements below rely on that:
-- they locate the tag by its opening `<img src="https://HOST` and its closing
-- `alt="...">`, because the first '">' inside the tag ends the src, not the
-- tag. If a tag ever gains attributes, re-read before reusing this pattern.
--
-- RUN ORDER: 0, read 1, then 2a-2d, then 3.
-- ───────────────────────────────────────────────────────────────────────────


-- ── 0. BACKUP ──────────────────────────────────────────────────────────────
-- Revert: UPDATE pages p JOIN pages_backup_about_20261229 b ON b.id = p.id
--         SET p.content = b.content WHERE p.slug = 'about-us';

CREATE TABLE IF NOT EXISTS pages_backup_about_20261229 AS
SELECT * FROM pages WHERE slug = 'about-us';

SELECT COUNT(*) AS rows_backed_up, LENGTH(content) AS content_bytes
  FROM pages_backup_about_20261229;


-- ── 1. PRE-CHECK ───────────────────────────────────────────────────────────
-- All five flags must be 1 and inline_imgs must be 2. Anything else means the
-- stored markup differs from what was read off the page — STOP.

SELECT
  LENGTH(content)                                                          AS bytes_before,
  (LENGTH(content) - LENGTH(REPLACE(content, '<img src="data:', ''))) / 15 AS inline_imgs_expect_2,
  content LIKE '%<img src="data:image/png;base64,%'                        AS a1_data_uri_shape,
  content LIKE '%<img src="https://jamesmartinvanities.com%'               AS a2_jm_tag,
  content LIKE '%alt="James Martin Vanities">%'                            AS a3_jm_close,
  content LIKE '%<img src="https://findvectorlogo.com%'                    AS a4_fvl_tag,
  content LIKE '%FindVectorLogo.Com">%'                                    AS a5_fvl_close
FROM pages WHERE slug = 'about-us';


-- ── 2. THE EDITS ───────────────────────────────────────────────────────────

-- 2a. ER Vanities — first inline data URI.
UPDATE pages
   SET content = CONCAT(
         SUBSTRING_INDEX(content, '<img src="data:', 1),
         '<img src="https://images.bathroomvanitiesoutlet.com/pages/about-us-er-vanities.webp" alt="ER Vanities" width="1000" height="367" loading="lazy">',
         SUBSTRING(content, LOCATE('">', content, LOCATE('<img src="data:', content)) + 2)
       )
 WHERE slug = 'about-us' AND content LIKE '%<img src="data:%';

-- 2b. Huntington Brass — the remaining inline data URI.
UPDATE pages
   SET content = CONCAT(
         SUBSTRING_INDEX(content, '<img src="data:', 1),
         '<img src="https://images.bathroomvanitiesoutlet.com/pages/about-us-huntington-brass.webp" alt="Huntington Brass" width="1000" height="288" loading="lazy">',
         SUBSTRING(content, LOCATE('">', content, LOCATE('<img src="data:', content)) + 2)
       )
 WHERE slug = 'about-us' AND content LIKE '%<img src="data:%';

-- 2c. James Martin Vanities — was hotlinked from jamesmartinvanities.com.
UPDATE pages
   SET content = CONCAT(
         SUBSTRING_INDEX(content, '<img src="https://jamesmartinvanities.com', 1),
         '<img src="https://images.bathroomvanitiesoutlet.com/pages/about-us-james-martin.webp" alt="James Martin Vanities" width="1000" height="286" loading="lazy">',
         SUBSTRING(content,
           LOCATE('alt="James Martin Vanities">', content)
           + LENGTH('alt="James Martin Vanities">'))
       )
 WHERE slug = 'about-us' AND content LIKE '%<img src="https://jamesmartinvanities.com%';

-- 2d. Cosentino — was hotlinked from findvectorlogo.com, a third-party logo
--     aggregator, and its alt text was that site's listing title rather than
--     a description. Both fixed here.
UPDATE pages
   SET content = CONCAT(
         SUBSTRING_INDEX(content, '<img src="https://findvectorlogo.com', 1),
         '<img src="https://images.bathroomvanitiesoutlet.com/pages/about-us-cosentino.webp" alt="Cosentino" width="900" height="500" loading="lazy">',
         SUBSTRING(content,
           LOCATE('FindVectorLogo.Com">', content)
           + LENGTH('FindVectorLogo.Com">'))
       )
 WHERE slug = 'about-us' AND content LIKE '%<img src="https://findvectorlogo.com%';


-- ── 3. VERIFY ──────────────────────────────────────────────────────────────
-- The three "expect_0" columns must all be 0, the four v_ flags must be 1,
-- total_imgs must still be 4, and bytes_after should land near 4 KB.

SELECT
  LENGTH(content)                                                          AS bytes_after,
  (LENGTH(content) - LENGTH(REPLACE(content, '<img src="data:', ''))) / 15 AS inline_left_expect_0,
  content LIKE '%jamesmartinvanities.com%'                                 AS jm_hotlink_expect_0,
  content LIKE '%findvectorlogo.com%'                                      AS fvl_hotlink_expect_0,
  content LIKE '%/pages/about-us-er-vanities.webp%'                        AS v_er_vanities,
  content LIKE '%/pages/about-us-huntington-brass.webp%'                   AS v_huntington,
  content LIKE '%/pages/about-us-james-martin.webp%'                       AS v_james_martin,
  content LIKE '%/pages/about-us-cosentino.webp%'                          AS v_cosentino,
  (LENGTH(content) - LENGTH(REPLACE(content, '<img', ''))) / 4             AS total_imgs_expect_4,
  (LENGTH(content) - LENGTH(REPLACE(content, 'images.bathroomvanitiesoutlet.com', '')))
    / LENGTH('images.bathroomvanitiesoutlet.com')                          AS on_bunny_expect_4
FROM pages WHERE slug = 'about-us';
