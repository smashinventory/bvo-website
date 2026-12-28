'use strict';

// Load .env from the git repo — must run before any other require
require('dotenv').config({
  path: '/home/u222311468/domains/bathroomvanitiesoutlet.com/nodejs/.env',
});

/**
 * syncJMFeed.js — Daily JM Feed Auto-Importer
 * ─────────────────────────────────────────────
 * Scans /public_html/JM_Feed/ for any .xlsx file dropped by the
 * James Martin team, imports it via importFromWorkbook(), then
 * archives the file to /public_html/JM_Feed/archive/ with a
 * datestamp so nothing is overwritten or lost.
 *
 * Triggered by Hostinger cron TWICE daily. OBSERVED run times, read off
 * jmv_sync/logs/sync_YYYY-MM-DD.log, are 04:59 and 17:00 server time
 * (consistent across 2026-12-26 and 2026-12-27, both runs starting :01).
 *
 * Hostinger hPanel cron command:
 *   /usr/bin/node /home/u222311468/domains/bathroomvanitiesoutlet.com/nodejs/src/jobs/syncJMFeed.js >> /home/u222311468/domains/bathroomvanitiesoutlet.com/nodejs/logs/jm-sync.log 2>&1
 *
 * Cron schedule (hPanel):  NOT VERIFIED — read it in hPanel before relying
 *   on it. Two separate entries are implied by the observed times, since no
 *   single expression yields both 04:59 and 17:00.
 *
 *   History of this comment, because it has now been wrong twice and each
 *   time it cost investigation hours:
 *     - Originally said "59 4 * * *" — matches the observed 04:59 run, but
 *       accounts for only one of the two daily runs.
 *     - Changed 2026-12-27 (47d488c) to "59 0,12 * * *" on an assumption.
 *       That was wrong: the logs show 04:59 and 17:00, not 00:59 and 12:59.
 *     - 2026-12-27, this edit: replaced the guess with the observed times
 *       and an explicit "not verified" on the expression itself.
 *   Do not write a cron expression here that has not been read from hPanel.
 *
 * DOMAIN MIGRATION DONE — 2026-09-30. Hostinger's activity log records
 * "Website slategrey-falcon-350174.hostingersite.com domain was changed to
 * bathroomvanitiesoutlet.com" at 00:37:54, which RENAMES the account
 * directory. The paths above were swapped to match the same day.
 *
 * The old path did not fail loudly: every consumer of it used
 * mkdir -p / mkdirSync({recursive:true}), which creates a missing tree
 * instead of erroring. So the app quietly built a ghost JM_Feed at the
 * dead path while James Martin's FTP wrote to the real one. Nothing
 * logged; the feed just stopped arriving.
 */

const path = require('path');
const fs   = require('fs');
const XLSX = require('xlsx');

const { importFromWorkbook } = require('./importJamesMartinFeed');
const { normaliseFile }      = require('../utils/zip64');

// ── Paths ─────────────────────────────────────────────────────────────
const FEED_DIR    = '/home/u222311468/domains/bathroomvanitiesoutlet.com/public_html/JM_Feed';
const ARCHIVE_DIR = '/home/u222311468/domains/bathroomvanitiesoutlet.com/public_html/JM_Feed/archive';

// ── Logging ───────────────────────────────────────────────────────────
const log = msg => console.log(`[${new Date().toISOString()}] ${msg}`);

// ── Main ──────────────────────────────────────────────────────────────
(async () => {
  log('=== JM Feed Sync Start ===');

  // 1. Find xlsx files (skip archive subfolder)
  if (!fs.existsSync(FEED_DIR)) {
    fs.mkdirSync(FEED_DIR, { recursive: true });
    log(`Created feed directory: ${FEED_DIR}`);
  }

  const files = fs.readdirSync(FEED_DIR).filter(f =>
    f.toLowerCase().endsWith('.xlsx') && !f.startsWith('~$')
  );

  if (files.length === 0) {
    log('No .xlsx file found in JM_Feed — nothing to import.');
    log('=== JM Feed Sync End ===');
    process.exit(0);
  }

  if (files.length > 1) {
    log(`WARNING: ${files.length} xlsx files found — importing the most recent one only.`);
  }

  // Pick the most recently modified file if multiple exist
  const target = files
    .map(f => ({ name: f, mtime: fs.statSync(path.join(FEED_DIR, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)[0].name;

  const filePath = path.join(FEED_DIR, target);
  log(`Importing: ${target} (${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB)`);

  /* 1b. ZIP64 guard — see src/utils/zip64.js for the full history.
     James Martin's generator started emitting ZIP64 archives on 2026-12-03.
     SheetJS 0.18.5 reads the 0xFFFFFFFF sentinel as a literal size and asks
     for a 4,096 MB buffer, which the 3,072 MB account cap refuses: the kernel
     SIGKILLs us (exit 137) with no error and no log line, so the import died
     silently every night and 14 feeds piled up unprocessed in the inbox.
     normaliseFile() is a no-op on a plain zip, so this stays correct if JM
     reverts. It must run BEFORE XLSX.readFile or we never get control back. */
  let parsePath = filePath;
  try {
    const z = normaliseFile(filePath, filePath.replace(/\.xlsx$/i, '.z64fix.xlsx'));
    if (z.changed) {
      parsePath = z.path;
      log(`ZIP64 detected — normalised ${z.patched}/${z.entries} entries -> ${path.basename(parsePath)}`);
    }
  } catch (err) {
    log(`ERROR: ZIP64 normalisation failed — ${err.message}`);
    log('Refusing to hand a ZIP64 archive to SheetJS: it would be SIGKILLed with no error.');
    process.exit(1);
  }

  // 2. Parse workbook
  let wb;
  try {
    wb = XLSX.readFile(parsePath, { cellDates: false });
  } catch (err) {
    log(`ERROR: Could not parse workbook — ${err.message}`);
    process.exit(1);
  } finally {
    // Drop the normalised copy; the original is what gets archived.
    if (parsePath !== filePath && fs.existsSync(parsePath)) {
      try { fs.unlinkSync(parsePath); } catch (_) { /* best effort */ }
    }
  }

  // 3. Import
  let result;
  try {
    result = await importFromWorkbook(wb, {
      onProgress: (n, total) => { if (n % 100 === 0) log(`  Progress: ${n} / ${total}`); },
    });
  } catch (err) {
    log(`ERROR: Import failed — ${err.message}`);
    process.exit(1);
  }

  log(`Import complete — imported: ${result.imported}, skipped: ${result.skipped}, errors: ${result.errors}`);

  if (result.errors > 0) {
    log('Error details:');
    result.errorList.forEach(e => log(`  ${e}`));
  }

  // 4. Archive the file
  if (!fs.existsSync(ARCHIVE_DIR)) fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

  const stamp      = new Date().toISOString().slice(0, 10);           // YYYY-MM-DD
  const archiveName = target.replace('.xlsx', `_imported_${stamp}.xlsx`);
  const archivePath = path.join(ARCHIVE_DIR, archiveName);

  fs.renameSync(filePath, archivePath);
  log(`Archived to: archive/${archiveName}`);

  log('=== JM Feed Sync End ===');
  process.exit(result.errors > 0 ? 1 : 0);
})();
