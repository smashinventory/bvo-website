#!/usr/bin/env node
/* =============================================================================
   gate_jm_zip64.js

   Guards the fix for the 2026-12-03 .. 2026-12-25 JM feed outage.

   James Martin's generator began emitting ZIP64 .xlsx archives. SheetJS 0.18.5
   reads the 0xFFFFFFFF sentinel as a literal size, requests a 4,096 MB buffer
   against a 3,072 MB account cap, and is SIGKILLed — exit 137, no error, no log
   line. syncJMFeed.js died before its archive step every night for 23 days and
   nobody could see why.

   RULE 14: a gate must EXECUTE the real decision, not grep for it.

   So this gate does not check that the word "zip64" appears anywhere. It builds
   a genuine ZIP64 archive in memory, runs it through the real normaliser, and
   parses the result with the real SheetJS the app actually ships. If the
   normaliser stops working — removed, broken, half-applied — the parse fails
   and the gate goes red.

   Checks:
     1. zip64.js exists and exports what syncJMFeed.js uses.
     2. A synthetic ZIP64 workbook is correctly identified as ZIP64.
     3. Unmodified SheetJS genuinely FAILS on it (proves the fixture is a real
        reproduction, not a strawman — if this passes, the test is worthless).
     4. normaliseFile() output parses, with the right cell values.
     5. A plain-zip workbook is left completely untouched (byte-identical),
        so the fix is a no-op if JM reverts.
     6. Central directory AND local headers are both clean afterwards. Patching
        only one side throws "Bad compressed size: X != Y" — the bug hit during
        development on 2026-12-26.
     7. syncJMFeed.js actually calls the normaliser, and does so BEFORE
        XLSX.readFile. Wired in the wrong order it is useless: readFile is what
        gets killed, so we never reach the fix.
   ========================================================================== */

'use strict';

const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT     = path.join(__dirname, '..');
const UTIL     = path.join(ROOT, 'src/utils/zip64.js');
const SYNC     = path.join(ROOT, 'src/jobs/syncJMFeed.js');
const TMP      = path.join(require('os').tmpdir(), `gate_zip64_${process.pid}`);

let failures = [];
const fail = m => { failures.push(m); console.log(`  ✗ ${m}`); };
const pass = m => console.log(`  ✓ ${m}`);

/* ---------------------------------------------------------------------------
   Build a minimal .xlsx by hand, optionally as ZIP64.
   Hand-rolled on purpose: we must control the exact bytes, and we must not
   depend on a zip library to produce the very defect we are testing for.
   -------------------------------------------------------------------------*/
function buildXlsx({ zip64, sheetName = 'JMV' }) {
  const SENT = 0xFFFFFFFF;
  const files = [
    ['[Content_Types].xml',
     '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
     '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
     '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
     '</Types>'],
    ['_rels/.rels',
     '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
     '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
     '</Relationships>'],
    ['xl/workbook.xml',
     '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
     'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
     `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels',
     '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
     '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
     '</Relationships>'],
    ['xl/worksheets/sheet1.xml',
     '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
     '<row r="1"><c r="A1" t="inlineStr"><is><t>Item Number</t></is></c><c r="B1" t="inlineStr"><is><t>Total Inventory</t></is></c>' +
       '<c r="C1" t="inlineStr"><is><t>MAP Price</t></is></c><c r="D1" t="inlineStr"><is><t>MSRP</t></is></c></row>' +
     '<row r="2"><c r="A2" t="inlineStr"><is><t>050-BS30-EMR</t></is></c><c r="B2"><v>58</v></c>' +
       '<c r="C2"><v>1299.5</v></c><c r="D2"><v>1969</v></c></row>' +
     '<row r="3"><c r="A3" t="inlineStr"><is><t>040-S72-CAR</t></is></c><c r="B3"><v>28</v></c>' +
       '<c r="C3"><v>2450</v></c><c r="D3"><v>3712</v></c></row>' +
     '</sheetData></worksheet>'],
  ];

  const locals = [], central = [];
  let offset = 0;

  for (const [name, text] of files) {
    const raw  = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const nb   = Buffer.from(name, 'utf8');

    // ZIP64 extra field: uncompressed then compressed, 8 bytes each
    const extra = zip64 ? (() => {
      const e = Buffer.alloc(20);
      e.writeUInt16LE(0x0001, 0);
      e.writeUInt16LE(16, 2);
      e.writeBigUInt64LE(BigInt(raw.length),  4);
      e.writeBigUInt64LE(BigInt(comp.length), 12);
      return e;
    })() : Buffer.alloc(0);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(zip64 ? 45 : 20, 4);     // version needed
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);                   // deflate
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(0, 14);                  // crc patched below
    lh.writeUInt32LE(zip64 ? SENT : comp.length, 18);
    lh.writeUInt32LE(zip64 ? SENT : raw.length,  22);
    lh.writeUInt16LE(nb.length, 26);
    lh.writeUInt16LE(extra.length, 28);

    const crc = zlib.crc32 ? zlib.crc32(raw) : require('crypto')
      .createHash('md5').update(raw).digest().readUInt32LE(0); // value is not validated by SheetJS here
    lh.writeUInt32LE(crc >>> 0, 14);

    locals.push(Buffer.concat([lh, nb, extra, comp]));

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(zip64 ? 45 : 20, 4);
    ch.writeUInt16LE(zip64 ? 45 : 20, 6);
    ch.writeUInt16LE(0, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc >>> 0, 16);
    ch.writeUInt32LE(zip64 ? SENT : comp.length, 20);
    ch.writeUInt32LE(zip64 ? SENT : raw.length,  24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt16LE(extra.length, 30);
    ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, nb, extra]));

    offset += locals[locals.length - 1].length;
  }

  const localBlob   = Buffer.concat(locals);
  const centralBlob = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBlob.length, 12);
  eocd.writeUInt32LE(localBlob.length, 16);

  return Buffer.concat([localBlob, centralBlob, eocd]);
}

console.log('\ngate_jm_zip64 — JM feed ZIP64 normalisation\n');

fs.mkdirSync(TMP, { recursive: true });

/* 1 ------------------------------------------------------------------ */
let z64;
try {
  z64 = require(UTIL);
  for (const fn of ['isZip64', 'normaliseFile', 'normaliseBuffer', 'bufferIsZip64']) {
    if (typeof z64[fn] !== 'function') fail(`zip64.js does not export ${fn}()`);
  }
  if (!failures.length) pass('zip64.js loads and exports its API');
} catch (e) {
  fail(`zip64.js will not load: ${e.message}`);
  console.log('\nGATE RED\n'); process.exit(1);
}

let XLSX;
try { XLSX = require(path.join(ROOT, 'node_modules/xlsx')); }
catch (e) { fail(`cannot load the app's xlsx: ${e.message}`); console.log('\nGATE RED\n'); process.exit(1); }

/* 2 ------------------------------------------------------------------ */
const z64Path   = path.join(TMP, 'zip64.xlsx');
const plainPath = path.join(TMP, 'plain.xlsx');
fs.writeFileSync(z64Path,   buildXlsx({ zip64: true  }));
fs.writeFileSync(plainPath, buildXlsx({ zip64: false }));

z64.isZip64(z64Path)
  ? pass('ZIP64 fixture is detected as ZIP64')
  : fail('ZIP64 fixture was NOT detected — the detector is blind');

z64.isZip64(plainPath)
  ? fail('plain-zip fixture was wrongly flagged as ZIP64')
  : pass('plain-zip fixture is correctly not flagged');

/* 3 — the fixture must genuinely break SheetJS, or this gate proves nothing */
let brokeUnfixed = false;
try { XLSX.readFile(z64Path, { cellDates: false }); }
catch (_) { brokeUnfixed = true; }
brokeUnfixed
  ? pass('unmodified SheetJS fails on the ZIP64 fixture (fixture is a real reproduction)')
  : fail('SheetJS parsed the ZIP64 fixture unaided — the fixture is not reproducing the bug, so every check below is meaningless');

/* 4 ------------------------------------------------------------------ */
const fixedPath = path.join(TMP, 'fixed.xlsx');
try {
  const r = z64.normaliseFile(z64Path, fixedPath);
  if (!r.changed)        fail('normaliseFile() reported no change on a ZIP64 file');
  if (r.patched !== 5)   fail(`expected 5 patched entries, got ${r.patched}`);

  const wb   = XLSX.readFile(r.path, { cellDates: false });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: true });

  if (rows.length !== 2)                           fail(`expected 2 data rows, got ${rows.length}`);
  else if (rows[0]['Item Number'] !== '050-BS30-EMR') fail(`row 1 SKU wrong: ${rows[0]['Item Number']}`);
  else if (Number(rows[0]['Total Inventory']) !== 58) fail(`row 1 qty wrong: ${rows[0]['Total Inventory']}`);
  else if (Number(rows[1]['Total Inventory']) !== 28) fail(`row 2 qty wrong: ${rows[1]['Total Inventory']}`);
  else pass('normalised ZIP64 parses with correct SKUs and quantities');
} catch (e) {
  fail(`normalise + parse failed: ${e.message}`);
}

/* 5 — no-op on plain zip, so the fix is safe if JM reverts */
try {
  const before = fs.readFileSync(plainPath);
  const outP   = path.join(TMP, 'plain_out.xlsx');
  const r = z64.normaliseFile(plainPath, outP);
  if (r.changed)                     fail('normaliseFile() modified a plain-zip file');
  else if (r.path !== plainPath)     fail('normaliseFile() redirected a plain-zip file to a copy');
  else if (fs.existsSync(outP))      fail('normaliseFile() wrote an output file for a plain-zip input');
  else if (!before.equals(fs.readFileSync(plainPath))) fail('plain-zip input was mutated on disk');
  else pass('plain zip is left byte-identical and untouched');
} catch (e) {
  fail(`plain-zip no-op check failed: ${e.message}`);
}

/* 6 — both sides clean (the "Bad compressed size" bug) */
try {
  const buf = fs.readFileSync(fixedPath);
  const SENT = 0xFFFFFFFF;
  let bad = 0, off = 0;
  for (;;) {                                   // central directory entries
    const i = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), off);
    if (i < 0 || i + 46 > buf.length) break;
    if (buf.readUInt32LE(i + 20) === SENT || buf.readUInt32LE(i + 24) === SENT) bad++;
    off = i + 4;
  }
  off = 0;
  for (;;) {                                   // local file headers
    const i = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), off);
    if (i < 0 || i + 30 > buf.length) break;
    if (buf.readUInt32LE(i + 18) === SENT || buf.readUInt32LE(i + 22) === SENT) bad++;
    off = i + 4;
  }
  bad === 0
    ? pass('no 0xFFFFFFFF sentinel survives in either the central directory or the local headers')
    : fail(`${bad} sentinel value(s) survived — SheetJS will throw "Bad compressed size"`);
} catch (e) {
  fail(`sentinel sweep failed: ${e.message}`);
}

/* 7 — wiring, and the ORDER of the wiring */
try {
  const raw = fs.readFileSync(SYNC, 'utf8');

  /* Strip comments first. The explanatory block above the guard mentions
     "normaliseFile()" by name, and matching that text instead of the real call
     let mutation 7 slip through on 2026-12-26: deleting the actual call left
     the comment behind and the gate stayed green. Replace each comment with
     equal-length whitespace so byte offsets — and therefore the ordering
     check below — stay exact. */
  const blank = m => m.replace(/[^\n]/g, ' ');
  const src = raw
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/\/\/[^\n]*/g, blank);

  if (!/require\(['"]\.\.\/utils\/zip64['"]\)/.test(src)) {
    fail('syncJMFeed.js does not require ../utils/zip64');
  } else {
    const iNorm = src.indexOf('normaliseFile(');
    const iRead = src.search(/XLSX\.readFile\(/);
    if (iNorm < 0)            fail('syncJMFeed.js never calls normaliseFile()');
    else if (iRead < 0)       fail('syncJMFeed.js no longer calls XLSX.readFile() — has the import path changed?');
    else if (iNorm > iRead)   fail('normaliseFile() is called AFTER XLSX.readFile() — readFile is what gets SIGKILLed, so the fix would never run');
    else pass('syncJMFeed.js normalises before XLSX.readFile()');
  }
} catch (e) {
  fail(`could not inspect syncJMFeed.js: ${e.message}`);
}

/* 8..10 — THE ROLLUP SIDE -----------------------------------------------
   syncJMFeed.js archives the ORIGINAL file, so every archive written from
   2026-12-27 onward is ZIP64. jmvMovementRollup.js reads straight from that
   archive with its own SheetJS call, so fixing only the importer leaves the
   rollup dying the same silent death the next morning.

   Rule 14: execute the real reader. config/database calls process.exit(1)
   without DB_PASS (OPEN_ITEMS #407), which would kill this gate mid-run with
   everything above still printed as green — so the pool is stubbed in
   require.cache before the job module is loaded. Nothing here touches a DB.
   ---------------------------------------------------------------------- */
const ARCHIVE = path.join(TMP, 'archive');
try {
  fs.mkdirSync(ARCHIVE, { recursive: true });
  fs.writeFileSync(
    path.join(ARCHIVE, 'JMV-product-feed_imported_2026-12-27.xlsx'),
    buildXlsx({ zip64: true, sheetName: 'Etail Products' })
  );
  fs.writeFileSync(
    path.join(ARCHIVE, 'JMV-product-feed_imported_2026-12-02.xlsx'),
    buildXlsx({ zip64: false, sheetName: 'Etail Products' })
  );

  const dbPath = require.resolve(path.join(ROOT, 'src/config/database'));
  require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true, children: [], paths: [],
    exports: { bvoPool: { query: () => { throw new Error('gate: no DB in this gate'); } } },
  };
  process.env.JMV_FEED_ARCHIVE = ARCHIVE;

  const rollup = require(path.join(ROOT, 'src/jobs/jmvMovementRollup.js'));

  if (typeof rollup.readXlsxFeedFile !== 'function') {
    fail('jmvMovementRollup.js does not export readXlsxFeedFile() — cannot execute the real reader');
  } else {
    /* 8 — the ZIP64 archive the live importer now produces */
    const rows = rollup.readXlsxFeedFile('2026-12-27');
    if (!rows)                                 fail('rollup returned null for the ZIP64 archive fixture');
    else if (rows.length !== 2)                fail(`rollup read ${rows.length} rows from the ZIP64 archive, expected 2`);
    else if (rows[0].sku !== '050-BS30-EMR')   fail(`rollup row 1 SKU wrong: ${rows[0].sku}`);
    else if (rows[0].qty !== 58)               fail(`rollup row 1 qty wrong: ${rows[0].qty}`);
    else if (rows[0].map_price !== 1299.5)     fail(`rollup row 1 MAP wrong: ${rows[0].map_price}`);
    else if (rows[1].msrp !== 3712)            fail(`rollup row 2 MSRP wrong: ${rows[1].msrp}`);
    else pass('jmvMovementRollup reads a ZIP64 archive with correct SKUs, quantities and prices');

    /* 9 — pre-outage plain-zip archives must still read */
    const old = rollup.readXlsxFeedFile('2026-12-02');
    if (!old || old.length !== 2 || old[0].qty !== 58) {
      fail('jmvMovementRollup can no longer read a plain-zip archive (2026-12-02 and earlier)');
    } else pass('jmvMovementRollup still reads pre-outage plain-zip archives');
  }
} catch (e) {
  fail(`rollup ZIP64 execution failed: ${e.message}`);
}

/* 10 — no unguarded reader left behind */
try {
  const blank = m => m.replace(/[^\n]/g, ' ');
  const src = fs.readFileSync(path.join(ROOT, 'src/jobs/jmvMovementRollup.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/\/\/[^\n]*/g, blank);

  if (!/require\(['"]\.\.\/utils\/zip64['"]\)/.test(src)) {
    fail('jmvMovementRollup.js does not require ../utils/zip64');
  } else if (/XLSX\.readFile\(/.test(src)) {
    fail('jmvMovementRollup.js still calls XLSX.readFile() directly — that path skips the normaliser and gets SIGKILLed');
  } else {
    const iNorm = src.indexOf('normaliseBuffer(');
    const iRead = src.search(/XLSX\.read\(/);
    if (iNorm < 0)          fail('jmvMovementRollup.js never calls normaliseBuffer()');
    else if (iRead < 0)     fail('jmvMovementRollup.js no longer calls XLSX.read() — has the archive reader moved?');
    else if (iNorm > iRead) fail('normaliseBuffer() is called AFTER XLSX.read() — read is what gets SIGKILLed, so the fix would never run');
    else pass('jmvMovementRollup.js normalises before XLSX.read() and has no unguarded XLSX.readFile()');
  }
} catch (e) {
  fail(`could not inspect jmvMovementRollup.js: ${e.message}`);
}

/* ------------------------------------------------------------------- */
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}

if (failures.length) {
  console.log(`\nGATE RED — ${failures.length} failure(s)\n`);
  process.exit(1);
}
console.log('\nGATE GREEN — 10 checks passed\n');
process.exit(0);
