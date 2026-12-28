#!/usr/bin/env node
/* =============================================================================
   gate_trade_uploads.js — the hardened trade-document intake (task #464)

   RULE 14: execute the real decision, do not grep for it.

   gate_tiers_and_trade asserts the controller DELEGATES here. This one runs
   the real processTradeUploads() against real bytes, including a real
   polyglot, and checks what actually lands on disk.

   WHAT WAS WRONG, AND WHAT EACH CHECK PINS DOWN
   ─────────────────────────────────────────────
   The old intake used multer.diskStorage plus an extension+mimetype filter.
   An attacker supplies both of those values, so the filter was decoration;
   and diskStorage meant the bytes were written before anything looked at
   them. A file beginning with a valid JPEG header and continuing into PHP
   passed, and was stored verbatim under a name ending .jpg.

   The polyglot fixture below is that exact file. If any future edit makes
   the payload survive to disk, check 4 fails.

   ⚠️ NEEDS sharp. Without it there is no re-encode to test, so the gate says
   so loudly and exits RED rather than passing vacuously — a green run here
   must mean the defence was exercised.

   No network. No database.
   ========================================================================== */

'use strict';

const fs   = require('fs');
const os   = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TMP  = path.join(os.tmpdir(), `gate_trade_uploads_${process.pid}`);

let failures = [];
const fail = m => { failures.push(m); console.log(`  ✗ ${m}`); };
let passes = 0;
const pass = m => { passes++; console.log(`  ✓ ${m}`); };

console.log('\ngate_trade_uploads — trade document intake\n');

/* 1 ------------------------------------------------------------------ */
let tu;
try {
  tu = require(path.join(ROOT, 'src/utils/tradeUploads.js'));
  for (const fn of ['uploadMiddleware', 'replaceDocMiddleware',
                    'processTradeUploads', 'canAcceptUploads']) {
    if (!tu[fn]) fail(`tradeUploads does not export ${fn}`);
  }
  if (!failures.length) pass('tradeUploads loads with no DB and exports its API');
} catch (e) {
  fail(`tradeUploads will not load: ${e.message}`);
  console.log('\nGATE RED\n'); process.exit(1);
}

if (!tu.canAcceptUploads()) {
  console.log('  ✗ sharp does not resolve here — the re-encode cannot be tested');
  console.log('    A green run must mean the defence was exercised, so this is RED.');
  console.log('    Fix with: npm install sharp\n');
  console.log('GATE RED\n');
  process.exit(1);
}
pass('sharp resolves, so the re-encode is actually under test');

/* ---------------------------------------------------------------------
   Fixtures. The polyglot is the point: a real JPEG whose tail is PHP.
   ------------------------------------------------------------------- */
let sharp;
try { sharp = require(path.join(ROOT, 'node_modules/sharp')); }
catch (e) { fail(`cannot load sharp directly: ${e.message}`); console.log('\nGATE RED\n'); process.exit(1); }

const PAYLOAD = Buffer.from('<?php system($_GET["c"]); ?>', 'utf8');

(async () => {
  fs.mkdirSync(TMP, { recursive: true });

  const realJpeg = await sharp({
    create: { width: 40, height: 40, channels: 3, background: { r: 10, g: 20, b: 30 } },
  }).jpeg().toBuffer();

  const polyglot = Buffer.concat([realJpeg, PAYLOAD]);
  const notAnImage = Buffer.from('MZ\x90\x00 this is a windows executable, not a photo', 'utf8');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

  const asFile = buf => ({ buffer: buf, originalname: 'x.jpg', mimetype: 'image/jpeg' });

  /* 2 — a clean image is accepted ------------------------------------ */
  {
    const { saved, rejected } = await tu.processTradeUploads(
      { card_doc: [asFile(realJpeg)] }, TMP, ['card_doc']);
    if (!saved.card_doc)                      fail('a clean JPEG was rejected');
    else if (!/^trade-\d+-[a-f0-9]{16}\.webp$/.test(saved.card_doc))
      fail(`stored name is not the generated pattern: ${saved.card_doc}`);
    else if (rejected.length)                 fail('a clean JPEG also reported a rejection');
    else pass('a clean JPEG is accepted and stored under a generated .webp name');
  }

  /* 3 — the stored bytes are sharp's, not the uploader's -------------- */
  {
    const { saved } = await tu.processTradeUploads(
      { card_doc: [asFile(realJpeg)] }, TMP, ['card_doc']);
    const onDisk = fs.readFileSync(path.join(TMP, saved.card_doc));
    if (onDisk.equals(realJpeg)) fail('the uploaded bytes were stored verbatim — no re-encode happened');
    else if (onDisk.slice(0, 4).toString('ascii') !== 'RIFF')
      fail('stored file is not webp, so it is not sharp output');
    else pass('stored bytes are sharp output, not the uploaded bytes');
  }

  /* 4 — THE ONE THAT MATTERS: the polyglot's payload does not survive -- */
  {
    const { saved } = await tu.processTradeUploads(
      { card_doc: [asFile(polyglot)] }, TMP, ['card_doc']);
    if (!saved.card_doc) {
      pass('polyglot refused outright (also acceptable)');
    } else {
      const onDisk = fs.readFileSync(path.join(TMP, saved.card_doc));
      if (onDisk.includes(PAYLOAD)) {
        fail('THE PHP PAYLOAD SURVIVED TO DISK — this is the whole defect, reopened');
      } else if (onDisk.includes(Buffer.from('<?php'))) {
        fail('a PHP open tag survived to disk');
      } else {
        pass('polyglot accepted as an image but its PHP payload is gone from the stored file');
      }
    }
  }

  /* 5 — a non-image is refused even with image name and mimetype ------ */
  {
    const { saved, rejected } = await tu.processTradeUploads(
      { card_doc: [asFile(notAnImage)] }, TMP, ['card_doc']);
    if (saved.card_doc) fail('an executable named .jpg with image/jpeg was accepted');
    else if (!rejected.includes('card_doc')) fail('refusal was not reported to the caller');
    else pass('a non-image is refused despite a forged name and mimetype');
  }

  /* 6 — SVG is refused. It is XML and can carry script ---------------- */
  {
    const { saved } = await tu.processTradeUploads(
      { card_doc: [{ buffer: svg, originalname: 'a.svg', mimetype: 'image/svg+xml' }] },
      TMP, ['card_doc']);
    if (saved.card_doc) fail('SVG was accepted — it is a script-bearing document');
    else pass('SVG is refused');
  }

  /* 7 — PDF is refused (owner decision, 2026-12-27) ------------------- */
  {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>', 'utf8');
    const { saved } = await tu.processTradeUploads(
      { card_doc: [{ buffer: pdf, originalname: 'cert.pdf', mimetype: 'application/pdf' }] },
      TMP, ['card_doc']);
    if (saved.card_doc) fail('a PDF was accepted — nothing re-encodes a PDF, so it must be refused');
    else pass('PDF is refused on the way in');
  }

  /* 8 — but the ADMIN VIEWER still serves legacy .pdf ------------------
     Applications submitted before this change have PDFs on disk. Refusing
     to ACCEPT them must not also make the existing ones unreadable. */
  {
    const tc = fs.readFileSync(path.join(ROOT, 'src/controllers/tradeController.js'), 'utf8');
    if (!/'\.pdf':\s*'application\/pdf'/.test(tc)) {
      fail('the admin viewer no longer serves .pdf — documents already on disk became unreadable');
    } else pass('the admin viewer still serves legacy .pdf documents');
  }

  /* 8b — THE SNIFF ITSELF, CALLED DIRECTLY ----------------------------
     Added after mutation 6 went uncaught. Widening the sniff to admit
     %PDF- did not change any behavioural result, because sharp refuses to
     decode a PDF anyway — the refusal was a property of this libvips
     build, not of our code. VipsForeignLoadPdf is now blocked as well, but
     the allow-list still has to be pinned on its own, or a future widening
     goes unnoticed until the day a host ships PDF support. */
  {
    const cases = [
      ['%PDF-1.4 ....................', null, 'PDF'],
      ['<svg xmlns="http://www.w3.org/2000/svg"></svg>', null, 'SVG'],
      ['GIF89a;......................', null, 'GIF'],
      ['MZ\x90\x00....................', null, 'EXE'],
    ];
    let bad = 0;
    for (const [s, want, label] of cases) {
      const got = tu.sniff(Buffer.from(s, 'binary'));
      if (got !== want) { fail(`sniff admitted ${label} (returned ${got})`); bad++; }
    }
    if (tu.sniff(realJpeg) !== 'jpeg') { fail('sniff no longer recognises a real JPEG'); bad++; }
    if (!bad) pass('the sniff allow-list admits JPEG and refuses PDF, SVG, GIF and EXE');
  }

  /* 8c — the PDF loader is blocked in libvips too --------------------- */
  {
    const su = require(path.join(ROOT, 'src/utils/sessionUploads.js'));
    if (!su.BLOCKED_LOADERS.some(l => /Pdf/i.test(l))) {
      fail('no PDF loader is blocked — a libvips built with poppler would rasterise attacker PDFs');
    } else pass('the PDF loader is blocked in libvips, so the refusal is structural');
  }

  /* 8d — STRUCTURAL CHECKS THAT CANNOT BE EXECUTED FROM HERE -----------
     Added after mutations 2 and 4 went uncaught.

     Mutation 2 removed the sniff call from the shared re-encode. Every
     fixture above still failed, because sharp is a second line of defence
     and refuses them too — so the sniff looked redundant when it is not:
     it is the cheap early reject that keeps hostile bytes away from the
     decoders carrying the known CVEs.

     Mutation 4 switched multer back to diskStorage. This gate calls
     processTradeUploads directly and never runs the middleware, so it saw
     nothing. Exercising multer properly would mean standing up an HTTP
     request; the storage engine is a structural property, so it is
     asserted structurally. Comments are blanked first — the comment
     explaining the removal naturally contains the word. */
  {
    const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
                        .replace(/\/\/[^\n]*/g, '');
    const suSrc = strip(fs.readFileSync(path.join(ROOT, 'src/utils/sessionUploads.js'), 'utf8'));
    const tuSrc = strip(fs.readFileSync(path.join(ROOT, 'src/utils/tradeUploads.js'), 'utf8'));

    if (!/if\s*\(!sniff\(buf\)\)\s*return null;/.test(suSrc)) {
      fail('the shared re-encode no longer sniffs before decoding — hostile bytes reach libvips');
    } else pass('the shared re-encode still sniffs before handing bytes to libvips');

    if (/diskStorage/.test(tuSrc)) {
      fail('tradeUploads uses diskStorage — bytes hit disk before inspection');
    } else if (!/memoryStorage/.test(tuSrc)) {
      fail('tradeUploads does not use memoryStorage');
    } else pass('the trade intake is memoryStorage, never diskStorage');
  }

  /* 9 — nothing is written for a rejected upload ---------------------- */
  {
    const before = fs.readdirSync(TMP).length;
    await tu.processTradeUploads({ card_doc: [asFile(notAnImage)] }, TMP, ['card_doc']);
    const after = fs.readdirSync(TMP).length;
    if (after !== before) fail('a rejected upload still wrote a file');
    else pass('a rejected upload writes nothing at all');
  }

  /* 10 — both fields are handled, independently ----------------------- */
  {
    const { saved, rejected } = await tu.processTradeUploads(
      { card_doc: [asFile(realJpeg)], resale_doc: [asFile(notAnImage)] },
      TMP, ['card_doc', 'resale_doc']);
    if (!saved.card_doc)                      fail('good card rejected when resale was bad');
    else if (saved.resale_doc)                fail('bad resale accepted');
    else if (!rejected.includes('resale_doc')) fail('bad resale not reported');
    else pass('a good card and a bad resale are judged independently');
  }

  /* ------------------------------------------------------------------- */
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}

  if (failures.length) {
    console.log(`\nGATE RED — ${failures.length} failure(s)\n`);
    process.exit(1);
  }
  console.log(`\nGATE GREEN — ${passes} checks passed\n`);
  process.exit(0);
})().catch(e => {
  console.log(`  ✗ gate threw: ${e.message}`);
  console.log('\nGATE RED\n');
  process.exit(1);
});
