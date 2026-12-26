-- ═══════════════════════════════════════════════════════════════════
--  appointments — the complimentary design & Q&A session, 2026-12-25
--
--  Plan item §3.1 / 1A.3. Run through phpMyAdmin. Safe to re-run:
--  CREATE TABLE IF NOT EXISTS throughout, no backfill, no data touched.
--
--  ✅ RAN 2026-12-25 against u222311468_BVO_website. This file now matches
--     what is actually in the database, including the two corrections below.
--
--  ⚠️ THIS SERVER IS MariaDB, NOT MySQL, AND THE GRANTS ARE RESTRICTED.
--
--  WHAT ACTUALLY FAILED: the verification block, which queried
--  INFORMATION_SCHEMA.STATISTICS. This database user is denied access to
--  information_schema (#1044), and phpMyAdmin aborts the WHOLE BATCH at the
--  first error — so the CREATE never ran even though the error message
--  displayed the CREATE statement. The table did not exist afterwards.
--  Verification now uses SHOW INDEX, which reads the table directly and
--  needs no extra privilege.
--
--  WHAT DID NOT FAIL, CONTRARY TO MY FIRST GUESS: the JSON column type.
--  2026-10-12_order_deletions and 2026-10-19_customer_outreach both declare
--  JSON columns and both ran on this database, so MariaDB here is >= 10.2
--  and accepts it. photo_paths is nonetheless declared LONGTEXT, because in
--  MariaDB JSON is only an ALIAS for LONGTEXT — identical storage, one less
--  version dependency, and no behaviour change. The read path in
--  adminSessionsController already handles a string or an object.
--
--  LESSON FOR THE NEXT MIGRATION: run the DDL on its own. A verification
--  query that fails takes the schema change down with it, and the error it
--  prints may name the wrong statement.
--
--  WHAT THIS IS FOR
--  ────────────────
--  A free 45-minute design session, booked from the storefront. It is NOT
--  a support channel — phone and text already serve anyone with a question.
--  This is the exclusive-attention product, which is why the slot display
--  is throttled (see src/config/sessionSlots.js) and why there is no
--  open-ended "tell us when suits you" escape hatch.
--
--  CAPACITY IS NOT CONTENTION
--  ──────────────────────────
--  Six staff can each take a session, so two bookings at 2pm Tuesday are
--  two people being busy, not a conflict. There are deliberately NO slot
--  holds, NO per-visitor slot pinning and NO conflict resolution: at an
--  expected 2-6 requests a WEEK against six people, the collision those
--  would protect against cannot meaningfully occur. Owner decision,
--  2026-12-25. If volume ever reaches the point where it can, add a hold
--  then — not now.
--
--  WHY booking_ref AND NOT THE PRIMARY KEY
--  ───────────────────────────────────────
--  The confirmation page and the reminder emails are reachable without a
--  login. A sequential id in that URL lets anyone walk /session/1,2,3 and
--  read other people's names, phone numbers and photos. booking_ref is
--  random, and it is what every public URL carries. The id never leaves
--  the server.
--
--  WHY THE PHOTOS ARE NOT IN public/
--  ─────────────────────────────────
--  photo_paths holds filenames only, resolved against a directory OUTSIDE
--  the web root. public/images/uploads is served by express.static
--  (server.js:567), and PHP exists on this host, so a file written there
--  that is not really an image is a code-execution path rather than a
--  privacy problem. Uploads are re-encoded through sharp before they are
--  written at all, which is the actual defence — a polyglot does not
--  survive decode-and-re-encode. See docs/briefs/ for the full reasoning.
-- ═══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS appointments (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,

  -- public identifier. Random, never sequential. Every customer-facing
  -- URL and every email link carries this and nothing else.
  booking_ref       CHAR(22)     NOT NULL,

  -- who
  customer_id       INT UNSIGNED NULL,
  name              VARCHAR(120) NOT NULL,
  email             VARCHAR(190) NOT NULL,
  phone             VARCHAR(40)  NOT NULL,

  -- when. starts_at is UTC. The slot was validated against the generated
  -- set server-side before this row was written: the posted datetime is a
  -- request, never a fact.
  starts_at         DATETIME     NOT NULL,
  duration_min      SMALLINT UNSIGNED NOT NULL DEFAULT 45,

  -- the questionnaire. VARCHAR not ENUM, with the allow-list enforced in
  -- src/config/sessionSlots.js, because MySQL in non-strict mode stores an
  -- EMPTY STRING for an out-of-range ENUM rather than refusing the write.
  -- Same hazard the sale_discount_type column was given VARCHAR for.
  bathroom_type     VARCHAR(32)  NULL,   -- master|powder|hall|secondary|basement
  approx_size       VARCHAR(16)  NULL,   -- 20-|25|30|36|42|48|60|72|84+|unsure
  timeframe         VARCHAR(16)  NULL,   -- 2-4w|4-6w|6-8w|later
  notes             TEXT         NULL,

  -- uploaded photos: a JSON array of filenames, resolved against the
  -- non-public upload dir. Filenames are generated, never the original.
  -- ⚠️ LONGTEXT, not JSON — see the MariaDB note in the header.
  photo_paths       LONGTEXT     NULL,

  -- how the session is held.
  --
  -- ⚠️ THESE THREE COLUMNS SHIP EMPTY ON PURPOSE. v1 is phone-only (owner
  -- decision 2026-12-25) and Google Meet is a later addition — task #466. They
  -- are here now because adding them later means an ALTER on a table holding
  -- live bookings, and because every one of them is NULLABLE or defaulted, so
  -- the phone-only rows written before Meet exists stay valid with no backfill.
  --
  -- meeting_provider: 'phone' today; 'google_meet' when #466 lands.
  -- meeting_url:      NULL for phone. The Meet link when there is one.
  --                   ⚠️ NEVER render this on a public page — anyone holding
  --                   the link can join the call. Customer email and admin only.
  -- calendar_event_id: the Google Calendar event, so a reschedule or a cancel
  --                   can patch the real event instead of orphaning it.
  meeting_provider  VARCHAR(24)  NOT NULL DEFAULT 'phone',
  meeting_url       VARCHAR(500) NULL,
  calendar_event_id VARCHAR(190) NULL,

  -- lifecycle
  status            VARCHAR(24)  NOT NULL DEFAULT 'booked',
                    -- booked|started|completed|no_show|cancelled
  assigned_to       VARCHAR(80)  NULL,
  started_at        DATETIME     NULL,   -- set when staff marks it started
  completed_at      DATETIME     NULL,
  cancelled_at      DATETIME     NULL,
  cancel_reason     VARCHAR(255) NULL,

  -- notification bookkeeping. NULL means not yet sent; the reminder cron
  -- reads these so a restart cannot double-send or skip.
  confirm_sent_at   DATETIME     NULL,
  remind_24h_at     DATETIME     NULL,
  remind_1h_at      DATETIME     NULL,
  escalated_at      DATETIME     NULL,   -- the dead-man switch fired

  -- abuse forensics. Kept because this form is public and unauthenticated.
  created_ip        VARCHAR(45)  NULL,
  user_agent        VARCHAR(255) NULL,
  is_test           TINYINT(1)   NOT NULL DEFAULT 0,

  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                 ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE  KEY uq_booking_ref (booking_ref),

  -- the reminder cron's only query shape: open sessions in a time window.
  KEY idx_due        (status, starts_at),
  -- the admin list, sorted by how live the buyer is
  KEY idx_timeframe  (timeframe, starts_at),
  KEY idx_email      (email),
  KEY idx_phone      (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ── Verification ──────────────────────────────────────────────────────
--
-- ⚠️ RUN THESE SEPARATELY, AFTER the CREATE above has returned. Do not
-- paste them in the same batch: phpMyAdmin stops the batch at the first
-- error, so a verification query that fails on a privilege takes the
-- schema change with it. That is exactly what happened the first time.
--
-- Expect: the table exists, 0 rows, and 6 index entries — PRIMARY,
-- uq_booking_ref, idx_due (2 rows, one per column), idx_timeframe (2),
-- idx_email, idx_phone.
--
--   SELECT COUNT(*) AS rows_now FROM appointments;
--   SHOW INDEX FROM appointments;
--
-- SHOW INDEX is used rather than INFORMATION_SCHEMA.STATISTICS because
-- this database user is denied access to information_schema (#1044).
