-- ───────────────────────────────────────────────────────────────────────────
-- 022_privacy_policy_google_ads.sql
--
-- Privacy Policy — disclose Google Ads conversion tracking and enhanced
-- conversions (the hashed email). Wording approved by the owner 2026-12-29.
-- Source of the wording: docs/briefs/PRIVACY_POLICY_GOOGLE_ADS_DRAFT.md
--
-- ⚠️ WHY THIS IS SQL AND NOT AN ADMIN EDIT.
-- The page editor at /admin/pages/5/edit is Quill. Quill does not support
-- tables: it strips <table> on load. Verified 2026-12-29 — the editor's
-- .ql-editor contained ZERO <table> elements and had already dropped the
-- class="policy-effective" wrapper, while the live page renders a six-row
-- class="policy-table" vendor disclosure. Pressing Save in that editor would
-- have silently deleted the entire vendor table from a legally operative
-- page. DO NOT EDIT THIS PAGE, OR ANY PAGE CONTAINING A TABLE, THROUGH THE
-- ADMIN EDITOR. Use targeted REPLACE() like the below.
--
-- ⚠️ ORDERING. The sentence "neither the Meta pixel nor the Google Ads tag is
-- loaded in that browser" is only true because 57ebe4b put the AW-447517768
-- config inside a !adOptOut guard in views/layouts/main.ejs, verified live
-- (opted-out render: AW absent, Meta absent, GA4 present). If that guard is
-- ever removed, this paragraph becomes a false statement on a privacy policy.
-- gate_google_ads_tag.js §1 exists to stop exactly that.
--
-- RUN ORDER: step 0, then step 1 (read the flags), then step 2, then step 3.
-- If any flag in step 1 is not 1, STOP and do not run step 2.
-- ───────────────────────────────────────────────────────────────────────────


-- ── 0. BACKUP ──────────────────────────────────────────────────────────────
-- A full copy of the row, in the database, before anything is touched.
-- Revert is: UPDATE pages p JOIN pages_backup_20261229 b ON b.id = p.id
--            SET p.content = b.content WHERE p.slug = 'privacy-policy';

CREATE TABLE IF NOT EXISTS pages_backup_20261229 AS
SELECT * FROM pages WHERE slug = 'privacy-policy';

SELECT COUNT(*) AS rows_backed_up, LENGTH(content) AS content_bytes
  FROM pages_backup_20261229;


-- ── 1. PRE-CHECK ───────────────────────────────────────────────────────────
-- Every anchor string must be present. A 0 means the stored markup differs
-- from what was read off the live page and the REPLACE would silently no-op.

SELECT
  content LIKE '%<strong>Google</strong> (Analytics and Tag Manager)%'            AS a1_vendor_name,
  content LIKE '%Browsing behavior, device information, approximate location%'    AS a2_vendor_data,
  content LIKE '%>Site analytics<%'                                               AS a3_vendor_purpose,
  content LIKE '%We use the <strong>Meta pixel</strong> on this site.%'           AS a4_adv_opening,
  content LIKE '%for cross-context behavioral advertising.%'                      AS a5_adv_tail,
  content LIKE '%Once you opt out, the Meta pixel is not loaded in that browser.%' AS a6_optout,
  content LIKE '%Meta uses this information under its own privacy policy.%'       AS a7_third_para,
  content LIKE '%Effective October 30, 2026%'                                     AS a8_effective
FROM pages WHERE slug = 'privacy-policy';


-- ── 2. THE EDITS ───────────────────────────────────────────────────────────
-- Each is a single targeted REPLACE. Run the whole block.

-- 2a. Vendor table, Google row — the "Who" cell.
UPDATE pages SET content = REPLACE(content,
  '<strong>Google</strong> (Analytics and Tag Manager)',
  '<strong>Google</strong> (Analytics, Tag Manager and Google Ads)')
WHERE slug = 'privacy-policy';

-- 2b. Vendor table, Google row — the "What they receive" cell.
--     Adds the conversion data and the hashed email. "Hashed" alone means
--     nothing to a shopper, hence the parenthetical.
UPDATE pages SET content = REPLACE(content,
  'Browsing behavior, device information, approximate location',
  'Browsing behavior, device information, approximate location, pages and products viewed, checkouts and purchase values, and a hashed (scrambled) version of your email address when you place an order')
WHERE slug = 'privacy-policy';

-- 2c. Vendor table, Google row — the "Why" cell. Analytics is kept, not
--     replaced: Google is doing both jobs. "Unless you opt out." mirrors the
--     Meta row word for word, because the opt-out genuinely covers both.
UPDATE pages SET content = REPLACE(content,
  '>Site analytics<',
  '>Site analytics, and measuring and showing our ads on Google. Unless you opt out.<')
WHERE slug = 'privacy-policy';

-- 2d. Advertising section, opening sentence — name both recipients.
UPDATE pages SET content = REPLACE(content,
  'We use the <strong>Meta pixel</strong> on this site. It tells Meta (Facebook and Instagram) which',
  'We use the <strong>Meta pixel</strong> and <strong>Google Ads conversion tracking</strong> on this site. They tell Meta (Facebook and Instagram) and Google which')
WHERE slug = 'privacy-policy';

-- 2e. New paragraph after that one — the hashed email, in plain language.
--     Hashing is not anonymisation; it is a persistent identifier Google can
--     match to an account, so it gets its own disclosure rather than a clause.
UPDATE pages SET content = REPLACE(content,
  'for cross-context behavioral advertising.</p>',
  'for cross-context behavioral advertising.</p><p>When you place an order, we also send Google a scrambled (hashed) version of your email address. This lets Google tell us that an ad led to a sale when cookies alone cannot, so we can stop paying for ads that do not work. It is scrambled before it leaves our site, Google uses it only to match the sale to an ad click, and if you have opted out we do not send it at all.</p>')
WHERE slug = 'privacy-policy';

-- 2f. The opt-out promise — now covers both tags. See the ORDERING note above.
UPDATE pages SET content = REPLACE(content,
  'Once you opt out, the Meta pixel is not loaded in that browser.',
  'Once you opt out, neither the Meta pixel nor the Google Ads tag is loaded in that browser.')
WHERE slug = 'privacy-policy';

-- 2g. Third paragraph — both vendors, and where to manage preferences.
UPDATE pages SET content = REPLACE(content,
  'Meta uses this information under its own privacy policy. You can also manage ad preferences in your Facebook and Instagram settings.',
  'Meta and Google use this information under their own privacy policies. You can also manage ad preferences in your Facebook and Instagram settings, and in your Google account’s ad settings.')
WHERE slug = 'privacy-policy';

-- 2h. Effective date.
UPDATE pages SET content = REPLACE(content,
  'Effective October 30, 2026',
  'Effective December 29, 2026')
WHERE slug = 'privacy-policy';


-- ── 3. VERIFY ──────────────────────────────────────────────────────────────
-- Every flag must be 1. table_rows must still be 6 — if the vendor table
-- lost rows, something edited this page through Quill and step 0's backup
-- is the way back.

SELECT
  content LIKE '%(Analytics, Tag Manager and Google Ads)%'                        AS v1_vendor_name,
  content LIKE '%hashed (scrambled) version of your email address%'               AS v2_vendor_data,
  content LIKE '%measuring and showing our ads on Google. Unless you opt out.%'   AS v3_vendor_purpose,
  content LIKE '%<strong>Google Ads conversion tracking</strong> on this site%'   AS v4_adv_opening,
  content LIKE '%It is scrambled before it leaves our site%'                      AS v5_hashed_para,
  content LIKE '%neither the Meta pixel nor the Google Ads tag is loaded%'        AS v6_optout,
  content LIKE '%Meta and Google use this information under their own%'           AS v7_third_para,
  content LIKE '%Effective December 29, 2026%'                                    AS v8_effective,
  content LIKE '%Effective October 30, 2026%'                                     AS v9_old_date_gone_expect_0,
  content LIKE '%the Meta pixel is not loaded in that browser%'                   AS v10_old_optout_gone_expect_0,
  (LENGTH(content) - LENGTH(REPLACE(content, '<tr', ''))) / 3                     AS table_rows_expect_7,
  LENGTH(content)                                                                 AS content_bytes
FROM pages WHERE slug = 'privacy-policy';
