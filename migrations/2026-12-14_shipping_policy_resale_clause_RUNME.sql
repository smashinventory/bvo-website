-- ═══════════════════════════════════════════════════════════════════════════
--  Shipping Policy — narrow the Order Acceptance resale clause
--  2026-12-14. Run in phpMyAdmin, one step at a time, in order.
--
--  WHY. The published clause reserves the right to cancel "purchases for
--  resale". The owner's actual intent (stated 2026-12-13) is to keep out
--  COMPETING RETAILERS. Designers, builders and contractors buying for their
--  own residential projects or clients are welcome and are the Trade
--  Program's audience. As published, the words cover a designer who buys a
--  vanity and bills it on to a client — exactly the customer the program
--  exists to serve. Raised 2026-10-22; wording agreed 2026-12-13.
--
--  ALSO RETIRES "unusual quantities", which would have caught a contractor
--  ordering eight vanities for one job. Replaced with an explicit statement
--  that project quantities are expected on trade accounts.
--
--  ⚠️ THIS IS LEGALLY OPERATIVE CUSTOMER-FACING TEXT. Step 1 takes a backup
--     before anything changes. Do not skip it and do not reorder the steps.
--
--  ⚠️ STEP 3 USES REPLACE() ON THE EXACT SENTENCE. If the stored content has
--     markup inside the sentence (a <strong>, a stray entity), REPLACE finds
--     nothing and reports "0 rows affected" — it does NOT corrupt anything,
--     it just does nothing. If that happens, STOP and send me what step 2
--     printed; do not hand-edit around it.
-- ═══════════════════════════════════════════════════════════════════════════


-- ── STEP 1 — BACKUP. Run this alone, first. ────────────────────────────────
CREATE TABLE IF NOT EXISTS `pages_backup_20261214` LIKE `pages`;

INSERT INTO `pages_backup_20261214`
SELECT * FROM `pages` WHERE `slug` = 'shipping-policy';

-- Confirm exactly one row was stored before going on.
SELECT COUNT(*) AS rows_backed_up,
       CHAR_LENGTH(`content`) AS content_chars
FROM `pages_backup_20261214`
WHERE `slug` = 'shipping-policy';
-- EXPECT: rows_backed_up = 1, content_chars > 0.  If not, STOP.


-- ── STEP 2 — LOOK AT WHAT IS THERE NOW. Read-only. ────────────────────────
-- Prints the clause as stored, so you can see any markup inside it before
-- step 3 tries to match it.
SELECT
  LOCATE('purchases for resale', `content`)            AS found_at,
  SUBSTRING(`content`,
            GREATEST(LOCATE('We reserve the right to decline', `content`), 1),
            420)                                        AS clause_as_stored
FROM `pages` WHERE `slug` = 'shipping-policy';
-- EXPECT: found_at > 0. If found_at = 0 the wording has already changed —
-- STOP, nothing to do.


-- ── STEP 3 — THE EDIT. ────────────────────────────────────────────────────
UPDATE `pages`
SET `content` = REPLACE(
      `content`,
      'We reserve the right to decline or cancel any order for any lawful reason, including but not limited to prohibitive freight cost, suspected fraud, purchases for resale, or unusual quantities.',
      'We reserve the right to decline or cancel any order for any lawful reason, including but not limited to prohibitive freight cost, suspected fraud, or purchases intended for resale through another retail channel. Designers, builders and contractors buying for their own residential projects or clients are welcome, and Trade Program accounts are expected to order in project quantities.'
    )
WHERE `slug` = 'shipping-policy';
-- EXPECT: 1 row affected.
-- If 0 rows affected: the sentence does not match byte-for-byte (markup
-- inside it, or a different dash/spacing). STOP and send step 2's output.


-- ── STEP 4 — VERIFY. Read-only. ───────────────────────────────────────────
SELECT
  LOCATE('purchases for resale, or unusual quantities', `content`) AS old_wording_gone,
  LOCATE('resale through another retail channel',        `content`) AS new_wording_present,
  LOCATE('Designers, builders and contractors',          `content`) AS welcome_present
FROM `pages` WHERE `slug` = 'shipping-policy';
-- EXPECT: old_wording_gone = 0, new_wording_present > 0, welcome_present > 0.


-- ── ROLLBACK, if the page looks wrong after you reload it ─────────────────
-- Restores the exact bytes captured in step 1. Safe to run any time while
-- the backup table still exists.
--
-- UPDATE `pages` p
--   JOIN `pages_backup_20261214` b ON b.`slug` = p.`slug`
-- SET p.`content` = b.`content`
-- WHERE p.`slug` = 'shipping-policy';


-- ── AFTERWARDS ────────────────────────────────────────────────────────────
-- 1. Reload https://www.bathroomvanitiesoutlet.com/pages/shipping-policy and
--    read the Order Acceptance paragraph.
-- 2. Keep `pages_backup_20261214` for now. It is small, and it is the only
--    copy of the previous wording.
-- 3. The Trade Program's clause 7 is about RESALE CERTIFICATES — the
--    sales-tax instrument a contractor legitimately uses. The new wording
--    says "resale through another retail channel" to keep that separate from
--    this channel restriction. Worth a look from whoever reviews the trade
--    terms; the two documents need to agree.
