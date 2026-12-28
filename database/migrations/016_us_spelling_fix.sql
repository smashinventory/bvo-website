-- ============================================================
-- 016_us_spelling_fix.sql
--
-- US spelling. BVO sells in the United States and the guides
-- shipped with British forms in live customer-facing copy:
--
--   centreline / centre to centre  -> centerline / center to center
--   shower kerb                    -> shower curb
--
-- "centre to centre" is in the faucet drilling guide twice and
-- "centreline" is in the measuring guide, so this is not cosmetic
-- — those are the two instructions a reader measures against.
--
-- Scoped to page_type='inspiration' and done with REPLACE() rather
-- than rewriting whole rows, so it cannot disturb anything else in
-- the content and is safe to run again. The repo copies of 014 and
-- 015 are already corrected, so a fresh database never sees this.
--
-- Run in phpMyAdmin against the BVO database.
-- ============================================================

DROP TABLE IF EXISTS pages_backup_016_20261228;
CREATE TABLE pages_backup_016_20261228 AS
  SELECT * FROM pages WHERE page_type = 'inspiration';

-- Longest forms first: replacing 'centre' before 'centreline' would
-- leave 'centerline' half-done as 'centerline' is not matched again.
UPDATE pages SET
  content    = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                 content,
                 'Centreline', 'Centerline'),
                 'centreline',  'centerline'),
                 'Centre',      'Center'),
                 'centre',      'center'),
                 'Kerb',        'Curb'),
                 'kerb',        'curb'),
                 'colour',      'color'),
                 'Colour',      'Color'),
  title      = REPLACE(REPLACE(title,      'centre', 'center'), 'Centre', 'Center'),
  meta_title = REPLACE(REPLACE(meta_title, 'centre', 'center'), 'Centre', 'Center'),
  meta_desc  = REPLACE(REPLACE(meta_desc,  'centre', 'center'), 'Centre', 'Center')
WHERE page_type = 'inspiration';

-- ── Verify: every count below must be 0 ──────────────────────
SELECT
  SUM(content    LIKE '%centre%') AS content_centre,
  SUM(content    LIKE '%kerb%')   AS content_kerb,
  SUM(content    LIKE '%colour%') AS content_colour,
  SUM(title      LIKE '%centre%') AS title_centre,
  SUM(meta_desc  LIKE '%centre%') AS meta_centre,
  SUM(content    LIKE '%center to center%') AS should_be_2_or_more
FROM pages WHERE page_type = 'inspiration';

-- ── Rollback ─────────────────────────────────────────────────
-- UPDATE pages p JOIN pages_backup_016_20261228 b ON b.id = p.id
--    SET p.content=b.content, p.title=b.title,
--        p.meta_title=b.meta_title, p.meta_desc=b.meta_desc;
