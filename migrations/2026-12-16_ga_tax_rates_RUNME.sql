-- ════════════════════════════════════════════════════════════════════════
-- WORKSTREAM 4, SCOPE 1 — the Georgia sales tax rate table
--
-- The rate chart only. No resolver, no checkout wiring, nothing that can
-- change a price. This table is inert until something reads it, and
-- nothing reads it yet.
--
-- ✅ ALREADY RUN — 2026-12-16, via phpMyAdmin Import, against
-- u222311468_BVO_website. 334 rows (167 + 167). Step 4 returned
-- rows_total 334, quarters_loaded 2, counties_001_159 159,
-- state_rate_excluded 4, rate_out_of_range 0, duplicate_code_periods 0.
-- Step 5 spot-check confirmed 044/044A/060/060A/800/803/804/805.
-- This file is now a record, not a to-do. Re-running Step 2 will fail on
-- the existing table; that is expected.
--
-- ⚠️⚠️ SELECT THE DATABASE FIRST — the one thing that actually matters.
-- The coupons migration failed earlier the same day with #1044 because the
-- session's active database was information_schema, so CREATE TABLE tried
-- to create inside it. phpMyAdmin reported success AND the error in the
-- same response. Import itself was never the problem, and Import is what
-- loaded this file (the two INSERTs are ~25,000 chars each — too much to
-- type into the SQL tab's editor reliably). Before running anything:
-- click u222311468_BVO_website in the sidebar and confirm the page header
-- names it. On the Import page that header reads
-- 'Importing into the database "u222311468_BVO_website"'.
--
-- ⚠️ NO INFORMATION_SCHEMA IN THIS FILE, for the same reason: SHOW and
-- COUNT(*) are scoped to the current database by definition and cannot be
-- answered by the wrong schema.
--
-- ── WHERE THE DATA CAME FROM ────────────────────────────────────────────
--
-- Georgia DOR "General Rate Chart", the authoritative published source:
--   https://dor.georgia.gov/sales-tax-rates-general
--
-- Two quarters are loaded:
--   2026-10-01 .. 2026-12-31   the chart in force when this was written
--   2027-01-01 .. 2027-03-31   already published by DOR, live in ~2 weeks
--
-- ⚠️ THE ROWS WERE PARSED, NOT TYPED. The two charts were fetched, written
-- to disk, and parsed by a script that refuses anything it cannot read
-- confidently — then asserted: 167 rows each, codes unique, all of 001-159
-- present, the 8 non-county codes present, and spot rates checked against
-- the published chart (Fulton 7.75, Fulton/Atlanta 8.9, DeKalb/Atlanta 8.9,
-- Cobb 6, Cent. Yards 3.9, College Prk 8.75). Hand-transcribing 334 tax
-- rates would have been indistinguishable from inventing them.
--
-- ── WHY THE QUARTERLY REFRESH IS NOT OPTIONAL ───────────────────────────
--
-- 16 of 159 counties change rate between these two charts:
--   Brooks 8->9      Catoosa 7->8    Clarke 8->9     Crisp 8->9
--   Dade 7->8        Dawson 8->9     Grady 8->9      Greene 8->9
--   Habersham 7->8   Haralson 8->9   Lamar 9->8      Laurens 8->9
--   Randolph 8->9    Rockdale 7->8   Spalding 7->6   Wilkinson 7->8
-- Fourteen rise. A table left stale under-collects in all fourteen, which
-- is the direction that carries liability. DOR also revises charts mid
-- quarter — the Jan-Mar 2026 chart carries "(Updated 12.23.25)" — which is
-- why the Scope 2 watcher runs MONTHLY rather than quarterly.
--
-- ── THREE THINGS THE SHAPE OF THIS TABLE ENCODES ────────────────────────
--
-- 1. jurisdiction_code IS A VARCHAR, NOT AN INT. '001' loses its leading
--    zeros as an integer and '044A' is not a number at all. The Atlanta
--    splits (044A DeKalb, 060A Fulton) are exactly the rows that matter
--    most, so this is not a cosmetic choice.
--
-- 2. includes_state_rate EXISTS BECAUSE TWO ROWS ARE DIFFERENT. DOR states
--    the 4% state portion is folded into every jurisdiction rate EXCEPT
--    803 Fulton (Cent. Yards) and 805 Fulton (S. Downtn), both 3.9%.
--    Anything that sums these rates without checking this flag will
--    undercharge those two jurisdictions by the whole state portion.
--
-- 3. ROWS ARE VERSIONED BY QUARTER AND NEVER UPDATED IN PLACE. A historical
--    order must always be re-priceable at the rate that applied on its own
--    date. Load a new quarter by INSERTing it, never by UPDATEing rows.
--
-- ── DELIBERATELY ABSENT: county_fips ────────────────────────────────────
--
-- There is no county_fips column yet, and that is a decision, not an
-- oversight. DOR codes run alphabetically (001 Appling .. 159 Worth) and
-- Georgia county FIPS are odd-numbered alphabetically, which makes
-- FIPS = 2 x code - 1 look correct — it tests clean on the early counties.
-- It is WRONG: Fulton is DOR 060 and FIPS 13121, not 13119, because
-- Georgia merged Campbell and Milton counties into Fulton in 1932 and the
-- FIPS sequence never closed up.
--
-- A column present but empty invites `WHERE county_fips = ?` to return
-- nothing, silently. Absent, any code that needs it fails loudly. It gets
-- added in the same change that brings a verified mapping.
--
-- ⚠️ NOT TAX ADVICE. Confirm with the CPA before any of this reaches a
-- customer-facing price.
-- ════════════════════════════════════════════════════════════════════════

-- ── STEP 1 — BEFORE. Expect 0 rows. ─────────────────────────────────────
SHOW TABLES LIKE 'ga_tax_rates';


-- ── STEP 2 — the table ──────────────────────────────────────────────────
CREATE TABLE ga_tax_rates (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,

  jurisdiction_code   VARCHAR(8)   NOT NULL
                      COMMENT 'DOR code. 001-159 counties, 044A/060A Atlanta splits, 800-805 special districts. VARCHAR: leading zeros are significant and 044A is not numeric',
  jurisdiction_name   VARCHAR(80)  NOT NULL
                      COMMENT 'As printed by DOR, trailing asterisk stripped',

  rate                DECIMAL(6,3) NOT NULL
                      COMMENT 'Whole percent as published, e.g. 7.750 means 7.75%',

  includes_state_rate TINYINT(1)   NOT NULL DEFAULT 1
                      COMMENT '0 ONLY for 803 and 805, where DOR excludes the 4% state portion. Never assume 1',

  rate_components     VARCHAR(64)  NULL DEFAULT NULL
                      COMMENT 'DOR type letters (M L E S T...) kept for audit, not used in arithmetic',

  effective_from      DATE         NOT NULL,
  effective_to        DATE         NOT NULL,

  source_chart        VARCHAR(160) NOT NULL
                      COMMENT 'Which published DOR chart this row came from',
  loaded_at           DATETIME     NOT NULL DEFAULT current_timestamp(),

  PRIMARY KEY (id),
  -- One row per jurisdiction per quarter. Makes a double-load impossible
  -- rather than merely unlikely.
  UNIQUE KEY uq_ga_rate_period (jurisdiction_code, effective_from),
  KEY idx_ga_rate_window (effective_from, effective_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ── STEP 3 — the rates ──────────────────────────────────────────────────
-- DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026
INSERT INTO ga_tax_rates
  (jurisdiction_code, jurisdiction_name, rate, includes_state_rate, rate_components, effective_from, effective_to, source_chart)
VALUES
  ('001', 'Appling', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('002', 'Atkinson', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('003', 'Bacon', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('004', 'Baker', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('005', 'Baldwin', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('006', 'Banks', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('007', 'Barrow', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('008', 'Bartow', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('009', 'Ben Hill', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('010', 'Berrien', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('011', 'Bibb', 8.000, 1, 'L E S O', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('012', 'Bleckley', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('013', 'Brantley', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('014', 'Brooks', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('015', 'Bryan', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('016', 'Bulloch', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('017', 'Burke', 7.000, 1, 'L S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('018', 'Butts', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('019', 'Calhoun', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('020', 'Camden', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('021', 'Candler', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('022', 'Carroll', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('023', 'Catoosa', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('024', 'Charlton', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('025', 'Chatham', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('026', 'Chattahoochee', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('027', 'Chattooga', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('028', 'Cherokee', 7.000, 1, 'E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('029', 'Clarke', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('030', 'Clay', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('031', 'Clayton (Not Clg Prk)', 8.000, 1, 'M L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('032', 'Clinch', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('033', 'Cobb', 6.000, 1, 'E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('034', 'Coffee', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('035', 'Colquitt', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('036', 'Columbia', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('037', 'Cook', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('038', 'Coweta', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('039', 'Crawford', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('040', 'Crisp', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('041', 'Dade', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('042', 'Dawson', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('043', 'Decatur', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('044', 'Dekalb (Not Atlanta)', 8.000, 1, 'M E H S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('044A', 'DeKalb (Atlanta)', 8.900, 1, 'M E H O m Ta', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('045', 'Dodge', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('046', 'Dooly', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('047', 'Dougherty', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('048', 'Douglas', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('049', 'Early', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('050', 'Echols', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('051', 'Effingham', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('052', 'Elbert', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('053', 'Emanuel', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('054', 'Evans', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('055', 'Fannin', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('056', 'Fayette', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('057', 'Floyd', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('058', 'Forsyth', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('059', 'Franklin', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('060', 'Fulton', 7.750, 1, 'M L E Tf', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('060A', 'Fulton (Atlanta)', 8.900, 1, 'M L E O m Ta', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('061', 'Gilmer', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('062', 'Glascock', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('063', 'Glynn', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('064', 'Gordon', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('065', 'Grady', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('066', 'Greene', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('067', 'Gwinnett', 6.000, 1, 'E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('068', 'Habersham', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('069', 'Hall', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('070', 'Hancock', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('071', 'Haralson', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('072', 'Harris', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('073', 'Hart', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('074', 'Heard', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('075', 'Henry', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('076', 'Houston', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('077', 'Irwin', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('078', 'Jackson', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('079', 'Jasper', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('080', 'Jeff Davis', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('081', 'Jefferson', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('082', 'Jenkins', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('083', 'Johnson', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('084', 'Jones', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('085', 'Lamar', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('086', 'Lanier', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('087', 'Laurens', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('088', 'Lee', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('089', 'Liberty', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('090', 'Lincoln', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('091', 'Long', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('092', 'Lowndes', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('093', 'Lumpkin', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('094', 'Macon', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('095', 'Madison', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('096', 'Marion', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('097', 'McDuffie', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('098', 'McIntosh', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('099', 'Meriwether', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('100', 'Miller', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('101', 'Mitchell', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('102', 'Monroe', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('103', 'Montgomery', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('104', 'Morgan', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('105', 'Murray', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('106', 'Muscogee', 9.000, 1, 'L E S O T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('107', 'Newton', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('108', 'Oconee', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('109', 'Oglethorpe', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('110', 'Paulding', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('111', 'Peach', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('112', 'Pickens', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('113', 'Pierce', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('114', 'Pike', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('115', 'Polk', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('116', 'Pulaski', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('117', 'Putnam', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('118', 'Quitman', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('119', 'Rabun', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('120', 'Randolph', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('121', 'Richmond', 9.000, 1, 'L E S O T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('122', 'Rockdale', 7.000, 1, 'E H S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('123', 'Schley', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('124', 'Screven', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('125', 'Seminole', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('126', 'Spalding', 7.000, 1, 'L E T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('127', 'Stephens', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('128', 'Stewart', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('129', 'Sumter', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('130', 'Talbot', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('131', 'Taliaferro', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('132', 'Tattnall', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('133', 'Taylor', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('134', 'Telfair', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('135', 'Terrell', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('136', 'Thomas', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('137', 'Tift', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('138', 'Toombs', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('139', 'Towns', 7.000, 1, 'L E O', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('140', 'Treutlen', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('141', 'Troup', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('142', 'Turner', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('143', 'Twiggs', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('144', 'Union', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('145', 'Upson', 9.000, 1, 'L E S T2 P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('146', 'Walker', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('147', 'Walton', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('148', 'Ware', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('149', 'Warren', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('150', 'Washington', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('151', 'Wayne', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('152', 'Webster', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('153', 'Wheeler', 8.000, 1, 'L E S T', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('154', 'White', 8.000, 1, 'L E S P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('155', 'Whitfield', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('156', 'Wilcox', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('157', 'Wilkes', 9.000, 1, 'L E S T P', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('158', 'Wilkinson', 7.000, 1, 'L E S', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('159', 'Worth', 8.000, 1, 'L E S T2', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('800', 'Fulton (Hapeville)', 8.750, 1, 'M L E O Tf', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('801', 'Fulton (College Prk)', 8.750, 1, 'M L E O Tf', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('802', 'Fulton (East Point)', 8.750, 1, 'M L E O Tf', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('803', 'Fulton (Cent. Yards)', 3.900, 0, 'M E O m Ta', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('804', 'Clayton (College Prk)', 9.000, 1, 'M L E S O', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026'),
  ('805', 'Fulton (S. Downtn)', 3.900, 0, 'M E O m Ta', '2026-10-01', '2026-12-31', 'DOR General Rate Chart - Effective October 1, 2026 through December 31, 2026');

-- DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027
INSERT INTO ga_tax_rates
  (jurisdiction_code, jurisdiction_name, rate, includes_state_rate, rate_components, effective_from, effective_to, source_chart)
VALUES
  ('001', 'Appling', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('002', 'Atkinson', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('003', 'Bacon', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('004', 'Baker', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('005', 'Baldwin', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('006', 'Banks', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('007', 'Barrow', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('008', 'Bartow', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('009', 'Ben Hill', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('010', 'Berrien', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('011', 'Bibb', 8.000, 1, 'L E S O', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('012', 'Bleckley', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('013', 'Brantley', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('014', 'Brooks', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('015', 'Bryan', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('016', 'Bulloch', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('017', 'Burke', 7.000, 1, 'L S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('018', 'Butts', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('019', 'Calhoun', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('020', 'Camden', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('021', 'Candler', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('022', 'Carroll', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('023', 'Catoosa', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('024', 'Charlton', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('025', 'Chatham', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('026', 'Chattahoochee', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('027', 'Chattooga', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('028', 'Cherokee', 7.000, 1, 'E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('029', 'Clarke', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('030', 'Clay', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('031', 'Clayton (Not Clg Prk)', 8.000, 1, 'M L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('032', 'Clinch', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('033', 'Cobb', 6.000, 1, 'E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('034', 'Coffee', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('035', 'Colquitt', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('036', 'Columbia', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('037', 'Cook', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('038', 'Coweta', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('039', 'Crawford', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('040', 'Crisp', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('041', 'Dade', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('042', 'Dawson', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('043', 'Decatur', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('044', 'Dekalb (Not Atlanta)', 8.000, 1, 'M E H S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('044A', 'DeKalb (Atlanta)', 8.900, 1, 'M E H O m Ta', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('045', 'Dodge', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('046', 'Dooly', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('047', 'Dougherty', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('048', 'Douglas', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('049', 'Early', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('050', 'Echols', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('051', 'Effingham', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('052', 'Elbert', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('053', 'Emanuel', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('054', 'Evans', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('055', 'Fannin', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('056', 'Fayette', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('057', 'Floyd', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('058', 'Forsyth', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('059', 'Franklin', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('060', 'Fulton', 7.750, 1, 'M L E Tf', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('060A', 'Fulton (Atlanta)', 8.900, 1, 'M L E O m Ta', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('061', 'Gilmer', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('062', 'Glascock', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('063', 'Glynn', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('064', 'Gordon', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('065', 'Grady', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('066', 'Greene', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('067', 'Gwinnett', 6.000, 1, 'E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('068', 'Habersham', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('069', 'Hall', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('070', 'Hancock', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('071', 'Haralson', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('072', 'Harris', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('073', 'Hart', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('074', 'Heard', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('075', 'Henry', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('076', 'Houston', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('077', 'Irwin', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('078', 'Jackson', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('079', 'Jasper', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('080', 'Jeff Davis', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('081', 'Jefferson', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('082', 'Jenkins', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('083', 'Johnson', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('084', 'Jones', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('085', 'Lamar', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('086', 'Lanier', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('087', 'Laurens', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('088', 'Lee', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('089', 'Liberty', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('090', 'Lincoln', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('091', 'Long', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('092', 'Lowndes', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('093', 'Lumpkin', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('094', 'Macon', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('095', 'Madison', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('096', 'Marion', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('097', 'McDuffie', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('098', 'McIntosh', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('099', 'Meriwether', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('100', 'Miller', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('101', 'Mitchell', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('102', 'Monroe', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('103', 'Montgomery', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('104', 'Morgan', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('105', 'Murray', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('106', 'Muscogee', 9.000, 1, 'L E S O T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('107', 'Newton', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('108', 'Oconee', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('109', 'Oglethorpe', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('110', 'Paulding', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('111', 'Peach', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('112', 'Pickens', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('113', 'Pierce', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('114', 'Pike', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('115', 'Polk', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('116', 'Pulaski', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('117', 'Putnam', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('118', 'Quitman', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('119', 'Rabun', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('120', 'Randolph', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('121', 'Richmond', 9.000, 1, 'L E S O T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('122', 'Rockdale', 8.000, 1, 'E H S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('123', 'Schley', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('124', 'Screven', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('125', 'Seminole', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('126', 'Spalding', 6.000, 1, 'L E', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('127', 'Stephens', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('128', 'Stewart', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('129', 'Sumter', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('130', 'Talbot', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('131', 'Taliaferro', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('132', 'Tattnall', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('133', 'Taylor', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('134', 'Telfair', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('135', 'Terrell', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('136', 'Thomas', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('137', 'Tift', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('138', 'Toombs', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('139', 'Towns', 7.000, 1, 'L E O', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('140', 'Treutlen', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('141', 'Troup', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('142', 'Turner', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('143', 'Twiggs', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('144', 'Union', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('145', 'Upson', 9.000, 1, 'L E S T2 P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('146', 'Walker', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('147', 'Walton', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('148', 'Ware', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('149', 'Warren', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('150', 'Washington', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('151', 'Wayne', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('152', 'Webster', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('153', 'Wheeler', 8.000, 1, 'L E S T', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('154', 'White', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('155', 'Whitfield', 7.000, 1, 'L E S', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('156', 'Wilcox', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('157', 'Wilkes', 9.000, 1, 'L E S T P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('158', 'Wilkinson', 8.000, 1, 'L E S P', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('159', 'Worth', 8.000, 1, 'L E S T2', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('800', 'Fulton (Hapeville)', 8.750, 1, 'M L E O Tf', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('801', 'Fulton (College Prk)', 8.750, 1, 'M L E O Tf', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('802', 'Fulton (East Point)', 8.750, 1, 'M L E O Tf', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('803', 'Fulton (Cent. Yards)', 3.900, 0, 'M E O m Ta', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('804', 'Clayton (College Prk)', 9.000, 1, 'M L E S O', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027'),
  ('805', 'Fulton (S. Downtn)', 3.900, 0, 'M E O m Ta', '2027-01-01', '2027-03-31', 'DOR General Rate Chart - Effective January 1, 2027 through March 31, 2027');

-- ── STEP 4 — AFTER. Verify. ─────────────────────────────────────────────
--
-- ⚠️ THIS QUERY IS ITS OWN PROOF. Every branch reads the real table, so it
-- cannot return rows unless the table exists and is populated. Expect
-- exactly these values:
--
--   rows_total                    334
--   quarters_loaded                 2
--   jurisdictions_per_quarter     167
--   counties_001_to_159           159   (per quarter)
--   state_rate_excluded             4   (803 and 805, both quarters)
--   rate_out_of_range               0   (nothing below 3 or above 10)
--   duplicate_code_periods          0
--
-- If rows_total is 334 but counties_001_to_159 is not 159, a county is
-- missing and the chart did not load whole.
SELECT 'rows_total' AS check_name, CAST(COUNT(*) AS CHAR) AS value FROM ga_tax_rates
UNION ALL
SELECT 'quarters_loaded', CAST(COUNT(DISTINCT effective_from) AS CHAR) FROM ga_tax_rates
UNION ALL
SELECT 'jurisdictions_2026Q4', CAST(COUNT(*) AS CHAR) FROM ga_tax_rates
  WHERE effective_from = '2026-10-01'
UNION ALL
SELECT 'jurisdictions_2027Q1', CAST(COUNT(*) AS CHAR) FROM ga_tax_rates
  WHERE effective_from = '2027-01-01'
UNION ALL
SELECT 'counties_001_159_2026Q4', CAST(COUNT(*) AS CHAR) FROM ga_tax_rates
  WHERE effective_from = '2026-10-01' AND jurisdiction_code REGEXP '^[0-9]{3}$'
    AND jurisdiction_code <= '159'
UNION ALL
SELECT 'state_rate_excluded', CAST(COUNT(*) AS CHAR) FROM ga_tax_rates
  WHERE includes_state_rate = 0
UNION ALL
SELECT 'rate_out_of_range', CAST(COUNT(*) AS CHAR) FROM ga_tax_rates
  WHERE rate < 3 OR rate > 10
UNION ALL
SELECT 'duplicate_code_periods', CAST(COUNT(*) AS CHAR) FROM (
  SELECT jurisdiction_code, effective_from FROM ga_tax_rates
   GROUP BY jurisdiction_code, effective_from HAVING COUNT(*) > 1
) d;


-- ── STEP 5 — eyeball the rows that matter most ──────────────────────────
-- Atlanta spans two counties at a rate neither county charges, and the two
-- special districts exclude the state portion. These are the rows a
-- county-only resolver gets wrong.
SELECT jurisdiction_code, jurisdiction_name, rate, includes_state_rate,
       effective_from, effective_to
  FROM ga_tax_rates
 WHERE jurisdiction_code IN ('044','044A','060','060A','803','805','800','804')
 ORDER BY effective_from, jurisdiction_code;


-- ── ROLLBACK — commented out. ───────────────────────────────────────────
-- Safe to drop: nothing reads this table yet, and no other table points at
-- it. Re-running the migration restores it exactly.
--
-- DROP TABLE ga_tax_rates;
