-- ============================================================
-- 021_hotlink_repoint.sql
-- Repoint the last three competitor-hosted hero images onto our
-- own CDN. 2026-12-29.
--
-- WHAT THIS IS NOT: a change of picture. All three heroes are
-- James Martin product photography that BVO is licensed for. The
-- only thing wrong is the HOST: we were serving them from
-- bathgems.com, ostkcdn.com and usbathstore.com, which means a
-- competitor's logs saw our traffic, and any of them could have
-- broken or swapped the image on our page at will. Owner, asked
-- directly, said "I am ok with repointing like for like - even
-- the boston", so every replacement below is the SAME MODEL, the
-- SAME SIZE and, where the source named one, the SAME FINISH AND
-- TOP, found on our own Bunny zone.
--
-- This is the same fix applied to farmhouse-bathroom-vanity-ideas
-- in migration 020 section 7. docs/briefs/HOTLINKED_IMAGES_HANDOFF.md
-- (2026-09-23) predicted exactly these three would still be out
-- there; Verify 5 of migration 020 found them.
--
-- SOURCE -> REPLACEMENT, and how each was matched:
--
--   floating-bathroom-vanity-ideas
--     was: bathgems.com .../48-allamari-single-vanity-in-sable-by-
--          james-martin-vanities-white-zeus-silestone-5.webp
--     now: D640-V48-SBL-3WZ index 4
--     Allamari 48 in Sable with 3 CM White Zeus Silestone - the
--     filename named the model, size, finish and top, and we carry
--     that exact SKU. Index 4 is a room scene showing the cabinet
--     wall-hung with open floor beneath it, which is the whole
--     subject of a floating-vanity page.
--
--   small-bathroom-vanity-ideas
--     was: ak1.ostkcdn.com .../James-Martin-Vanities-055BK1631.5WG2-
--          Boston-31-1-2...
--     now: C105V31.5MBKWG index 2
--     Boston 31.5in console with white glossy composite top. The
--     source filename carried no finish I could read, so finish was
--     the one open variable: of the three we stock, Matte Black is
--     the only one photographed in depth (10 images against 4 and
--     5), which is also why a competitor would have used it.
--     Index 2 is the compact powder-room scene - an open-leg
--     console reads "small bathroom" far better than index 3,
--     which is a loft with an armchair in it.
--
--   bathroom-vanity-buying-guide
--     was: usbathstore.com .../James-Martin-Vanities-Solene-72-
--          Seaside-Oak-Double-Vanity-7.jpg
--     now: D225-V72-SSO-3WZ index 3
--     Solene 72 double in Seaside Oak. The source named no top, so
--     3 CM White Zeus - the same neutral top used across the rest
--     of the batch. Index 3 is the wide establishing shot with both
--     mirrors, which suits a general buying guide.
--
-- INDEX WARNING, repeating it because I got this wrong once
-- already: the room-scene index is NOT a pattern. It is 4 here,
-- 2 there and 3 on the third. Every one of these was read off a
-- contact sheet of the whole folder, not guessed.
--
-- SAFETY: each UPDATE is guarded on the competitor host, so it is
-- idempotent and cannot touch a hero someone has since changed by
-- hand in /admin/pages. Re-running it affects 0 rows.
-- ============================================================


-- ── 1. Floating vanity guide → Allamari 48 Sable ─────────────
UPDATE pages
   SET og_image = 'https://images.bathroomvanitiesoutlet.com/D640-V48-SBL-3WZ/bathroom-vanities-allamari-48-sable-d640-v48-sbl-3wz-4.webp?width=1600'
 WHERE slug = 'floating-bathroom-vanity-ideas'
   AND og_image LIKE '%bathgems.com%';
-- Expect: 1 row affected.


-- ── 2. Small bathroom guide → Boston 31.5 Matte Black ────────
UPDATE pages
   SET og_image = 'https://images.bathroomvanitiesoutlet.com/C105V31.5MBKWG/boston-31-5-in-single-console-vanity-matte-black-w-white-glossy-composite-stone-top-c105v31-5mbkwg-2.webp?width=1600'
 WHERE slug = 'small-bathroom-vanity-ideas'
   AND og_image LIKE '%ostkcdn.com%';
-- Expect: 1 row affected.


-- ── 3. Buying guide → Solene 72 Seaside Oak double ───────────
UPDATE pages
   SET og_image = 'https://images.bathroomvanitiesoutlet.com/D225-V72-SSO-3WZ/bathroom-vanities-solene-72-seaside-oak-d225-v72-sso-3wz-3.webp?width=1600'
 WHERE slug = 'bathroom-vanity-buying-guide'
   AND og_image LIKE '%usbathstore.com%';
-- Expect: 1 row affected.


-- ============================================================
-- VERIFICATION
-- ============================================================

-- ── Verify 1: the three heroes now point at our own CDN ──────
SELECT
  slug,
  og_image,
  og_image LIKE 'https://images.bathroomvanitiesoutlet.com/%' AS our_cdn,
  og_image LIKE '%bathgems%'
    OR og_image LIKE '%ostkcdn%'
    OR og_image LIKE '%usbathstore%'                          AS still_foreign
FROM pages
WHERE slug IN ('floating-bathroom-vanity-ideas',
               'small-bathroom-vanity-ideas',
               'bathroom-vanity-buying-guide')
ORDER BY slug;

-- Expect 3 rows. our_cdn 1 on all three, still_foreign 0 on all three.


-- ── Verify 2: NO page anywhere still hotlinks a competitor ───
-- This is the one that matters. The handoff doc has been wrong
-- about "that's all of them" twice now, so this sweeps every page
-- and every column that can hold an image, not just the three
-- above and not just og_image.
SELECT
  slug,
  CASE WHEN og_image REGEXP 'bathgems|ostkcdn|usbathstore|wayfair|homedepot|lowes|overstock|build\\.com'
       THEN 'og_image' ELSE 'content' END                     AS where_found,
  LEFT(og_image, 120)                                         AS og_image
FROM pages
WHERE og_image REGEXP 'bathgems|ostkcdn|usbathstore|wayfair|homedepot|lowes|overstock|build\\.com'
   OR content  REGEXP 'bathgems|ostkcdn|usbathstore|wayfair|homedepot|lowes|overstock|build\\.com'
ORDER BY slug;

-- Expect 0 rows. Any row here is a hotlink this migration missed.


-- ── Verify 3: nothing else moved ─────────────────────────────
-- The three pages keep their own titles and copy. This migration
-- touches one column on three rows and nothing else.
SELECT
  slug,
  LEFT(title, 50)                                             AS title,
  LENGTH(content)                                             AS content_bytes,
  is_visible,
  page_type
FROM pages
WHERE slug IN ('floating-bathroom-vanity-ideas',
               'small-bathroom-vanity-ideas',
               'bathroom-vanity-buying-guide')
ORDER BY slug;

-- Expect 3 rows, page_type inspiration, is_visible 1, and the
-- same titles and byte counts they had before this ran.
