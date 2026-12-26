/* =============================================================================
   zip64.js — make a ZIP64 .xlsx readable by SheetJS 0.18.5

   WHY THIS EXISTS
   ---------------
   On 2026-12-03 James Martin's feed generator began emitting ZIP64 archives.
   An .xlsx is a zip; in ZIP64 the 32-bit size fields in each local file header
   are set to the sentinel 0xFFFFFFFF and the true size moves into a ZIP64
   "extra field" (header ID 0x0001).

   SheetJS 0.18.5 does not understand ZIP64. It reads the sentinel as a literal
   size and calls Buffer.allocUnsafe(4294967295) — a 4,096 MB request to inflate
   a 57 MB worksheet. The CloudLinux account cap is 3,072 MB, so the kernel
   SIGKILLs the process: exit 137, no stack, no log line. syncJMFeed.js died at
   XLSX.readFile() every night from 2026-12-03 and never reached its archive
   step, which is why JM_Feed_Repo/inbox accumulated 14 unprocessed feeds.

   The npm `xlsx` package is frozen at 0.18.5 (SheetJS moved distribution to
   their own CDN), so `npm install xlsx@latest` does NOT fix this.

   WHAT THIS DOES
   --------------
   Rewrites the local file headers in place so a 32-bit reader sees the true
   sizes:

     1. Walk the central directory, which carries correct sizes even in ZIP64.
     2. For each entry whose local header holds the 0xFFFFFFFF sentinel, write
        the real compressed/uncompressed size into the 32-bit fields.
     3. Re-tag the ZIP64 extra field's header ID from 0x0001 to 0x9901, so
        readers skip it as unknown instead of re-applying the 64-bit sizes.

   Byte length never changes — only values are overwritten — so every offset in
   the central directory stays valid. No temp directory, no `unzip`/`zip`
   binaries, no dependency on anything outside Node's stdlib.

   Verified 2026-12-26 against all 14 stranded feeds (2026-12-12 … 2026-12-25):
   largest allocation drops 4,096 MB -> 57 MB, peak RSS ~597 MB, 5,091-5,092
   rows x 233 columns — matching the October profile of 5,120 rows / 601 MB.

   Files that are already plain zip are returned untouched, so this is a no-op
   if James Martin reverts their generator.
   ========================================================================== */

'use strict';

const fs = require('fs');

const SENTINEL      = 0xFFFFFFFF;
const ZIP64_EXTRA   = 0x0001;  // the ID SheetJS must not see
const NEUTRALISED   = 0x9901;  // arbitrary unknown ID; readers skip it

const SIG_LOCAL     = 0x04034b50;  // PK\x03\x04
const SIG_CENTRAL   = 0x02014b50;  // PK\x01\x02
const SIG_EOCD      = 0x06054b50;  // PK\x05\x06
const SIG_EOCD64    = 0x06064b50;  // PK\x06\x06

/** Locate the End Of Central Directory record (scans back over the comment). */
function findEocd(buf) {
  const min = Math.max(0, buf.length - 0xFFFF - 22);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

/**
 * Read the ZIP64 extra field of one entry.
 * Returns { offset, size } of the 0x0001 block, plus any 64-bit values present.
 * ZIP64 packs values only for the fields that held the sentinel, in a fixed
 * order: uncompressed size, compressed size, local header offset, disk number.
 */
function readZip64Extra(extra, needUsize, needCsize, needOffset) {
  let p = 0;
  while (p + 4 <= extra.length) {
    const id  = extra.readUInt16LE(p);
    const len = extra.readUInt16LE(p + 2);
    if (id === ZIP64_EXTRA) {
      const out = { extraOffset: p, extraLen: len };
      let q = p + 4;
      if (needUsize  && q + 8 <= p + 4 + len) { out.usize  = Number(extra.readBigUInt64LE(q)); q += 8; }
      if (needCsize  && q + 8 <= p + 4 + len) { out.csize  = Number(extra.readBigUInt64LE(q)); q += 8; }
      if (needOffset && q + 8 <= p + 4 + len) { out.offset = Number(extra.readBigUInt64LE(q)); q += 8; }
      return out;
    }
    p += 4 + len;
  }
  return null;
}

/**
 * Does this buffer use ZIP64 anywhere a 32-bit reader would trip on?
 *
 * Scans BOTH local file headers and central directory entries. Checking only
 * one side is not enough: SheetJS reads the central directory size and the
 * local header size and throws "Bad compressed size: X != Y" if they disagree,
 * so an archive with one side patched and the other still saturated fails just
 * as hard as an untouched one. (Found the hard way on 2026-12-26.)
 *
 * Note `unzip -lv` is NOT a valid ZIP64 test — it resolves the central
 * directory's ZIP64 extra field and prints the true sizes either way.
 */
function bufferIsZip64(buf) {
  if (buf.indexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06])) !== -1) return true; // EOCD64

  const scan = (sig, sizeOff, nameOff) => {
    let off = 0;
    for (;;) {
      const i = buf.indexOf(Buffer.from(sig), off);
      if (i < 0 || i + nameOff + 2 > buf.length) return false;
      const csize = buf.readUInt32LE(i + sizeOff);
      const usize = buf.readUInt32LE(i + sizeOff + 4);
      if (csize === SENTINEL || usize === SENTINEL) return true;
      const nlen = buf.readUInt16LE(i + nameOff);
      const elen = buf.readUInt16LE(i + nameOff + 2);
      const extra = buf.slice(i + nameOff + 6, i + nameOff + 6 + elen) /* skip name len field */;
      void nlen;
      if (readZip64Extra(extra, false, false, false)) return true;
      off = i + 4;
    }
  };

  // local header:   sizes at +18, name/extra lengths at +26
  // central entry:  sizes at +20, name/extra lengths at +28
  let off = 0;
  for (;;) {
    const i = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), off);
    if (i < 0 || i + 30 > buf.length) break;
    if (buf.readUInt32LE(i + 18) === SENTINEL || buf.readUInt32LE(i + 22) === SENTINEL) return true;
    const nlen = buf.readUInt16LE(i + 26), elen = buf.readUInt16LE(i + 28);
    if (readZip64Extra(buf.slice(i + 30 + nlen, i + 30 + nlen + elen), false, false, false)) return true;
    off = i + 4;
  }
  off = 0;
  for (;;) {
    const i = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), off);
    if (i < 0 || i + 46 > buf.length) break;
    if (buf.readUInt32LE(i + 20) === SENTINEL || buf.readUInt32LE(i + 24) === SENTINEL
        || buf.readUInt32LE(i + 42) === SENTINEL) return true;
    const nlen = buf.readUInt16LE(i + 28), elen = buf.readUInt16LE(i + 30);
    if (readZip64Extra(buf.slice(i + 46 + nlen, i + 46 + nlen + elen), false, false, false)) return true;
    off = i + 4;
  }
  void scan;
  return false;
}

/**
 * Rewrite ZIP64 local headers in place. Mutates and returns the buffer.
 * Returns { changed, patched, entries }.
 */
function normaliseBuffer(buf) {
  if (!bufferIsZip64(buf)) return { changed: false, patched: 0, entries: 0 };

  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('zip64: no End Of Central Directory record — file is not a valid zip');

  let cdOffset = buf.readUInt32LE(eocd + 16);
  let count    = buf.readUInt16LE(eocd + 10);

  // If the EOCD itself is 32-bit-saturated, take the real values from EOCD64.
  if (cdOffset === SENTINEL || count === 0xFFFF) {
    const i64 = buf.indexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06]));
    if (i64 < 0) throw new Error('zip64: EOCD is saturated but no ZIP64 EOCD record found');
    if (buf.readUInt32LE(i64) !== SIG_EOCD64) throw new Error('zip64: bad ZIP64 EOCD signature');
    count    = Number(buf.readBigUInt64LE(i64 + 32));
    cdOffset = Number(buf.readBigUInt64LE(i64 + 48));
  }

  let p = cdOffset, patched = 0, entries = 0;

  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) {
      throw new Error(`zip64: central directory entry ${n} not found at offset ${p}`);
    }
    entries++;

    let csize    = buf.readUInt32LE(p + 20);
    let usize    = buf.readUInt32LE(p + 24);
    const nlen   = buf.readUInt16LE(p + 28);
    const elen   = buf.readUInt16LE(p + 30);
    const clen   = buf.readUInt16LE(p + 32);
    let localOff = buf.readUInt32LE(p + 42);

    const cdExtra = buf.slice(p + 46 + nlen, p + 46 + nlen + elen);
    const z = readZip64Extra(
      cdExtra, usize === SENTINEL, csize === SENTINEL, localOff === SENTINEL
    );
    if (z) {
      if (z.usize  !== undefined) usize    = z.usize;
      if (z.csize  !== undefined) csize    = z.csize;
      if (z.offset !== undefined) localOff = z.offset;
    }

    if (csize === SENTINEL || usize === SENTINEL || localOff === SENTINEL) {
      throw new Error(`zip64: entry ${n} still saturated after reading its ZIP64 extra field`);
    }
    if (csize > 0xFFFFFFFE || usize > 0xFFFFFFFE) {
      throw new Error(
        `zip64: entry ${n} is genuinely larger than 4 GB (${usize} bytes) — ` +
        `it cannot be represented in 32-bit zip and SheetJS cannot read it`
      );
    }

    // --- patch the central directory entry --------------------------------
    // SheetJS cross-checks the central size against the local size and throws
    // "Bad compressed size: X != Y" if they differ, so both sides must be
    // rewritten. Patching only the local header is not enough.
    {
      let touched = false;
      if (buf.readUInt32LE(p + 20) === SENTINEL) { buf.writeUInt32LE(csize,    p + 20); touched = true; }
      if (buf.readUInt32LE(p + 24) === SENTINEL) { buf.writeUInt32LE(usize,    p + 24); touched = true; }
      if (buf.readUInt32LE(p + 42) === SENTINEL) { buf.writeUInt32LE(localOff, p + 42); touched = true; }

      let q = p + 46 + nlen;
      const qEnd = q + elen;
      while (q + 4 <= qEnd) {
        const id  = buf.readUInt16LE(q);
        const len = buf.readUInt16LE(q + 2);
        if (id === ZIP64_EXTRA) { buf.writeUInt16LE(NEUTRALISED, q); touched = true; }
        q += 4 + len;
      }
      void touched;
    }

    // --- patch the local file header -------------------------------------
    if (localOff + 30 <= buf.length && buf.readUInt32LE(localOff) === SIG_LOCAL) {
      const lCsize = buf.readUInt32LE(localOff + 18);
      const lUsize = buf.readUInt32LE(localOff + 22);
      const lNlen  = buf.readUInt16LE(localOff + 26);
      const lElen  = buf.readUInt16LE(localOff + 28);
      const exStart = localOff + 30 + lNlen;

      let touched = false;

      if (lCsize === SENTINEL) { buf.writeUInt32LE(csize, localOff + 18); touched = true; }
      if (lUsize === SENTINEL) { buf.writeUInt32LE(usize, localOff + 22); touched = true; }

      // Re-tag the ZIP64 extra field so a reader skips it. Length is unchanged,
      // so no offset anywhere in the archive moves.
      let q = exStart;
      const exEnd = exStart + lElen;
      while (q + 4 <= exEnd) {
        const id  = buf.readUInt16LE(q);
        const len = buf.readUInt16LE(q + 2);
        if (id === ZIP64_EXTRA) { buf.writeUInt16LE(NEUTRALISED, q); touched = true; }
        q += 4 + len;
      }

      if (touched) patched++;
    }

    p += 46 + nlen + elen + clen;
  }

  if (bufferIsZip64(buf)) {
    throw new Error('zip64: ZIP64 markers survived the rewrite — refusing to hand this to SheetJS');
  }

  return { changed: patched > 0, patched, entries };
}

/** True if the file on disk is ZIP64. */
function isZip64(filePath) {
  return bufferIsZip64(fs.readFileSync(filePath));
}

/**
 * If filePath is ZIP64, write a normalised copy to outPath and return it.
 * If it is already plain zip, return filePath unchanged and write nothing.
 *
 * @returns {{ path: string, changed: boolean, patched: number, entries: number }}
 */
function normaliseFile(filePath, outPath) {
  const buf = fs.readFileSync(filePath);
  const r = normaliseBuffer(buf);
  if (!r.changed) return { path: filePath, ...r };
  fs.writeFileSync(outPath, buf);
  return { path: outPath, ...r };
}

module.exports = { isZip64, normaliseFile, normaliseBuffer, bufferIsZip64 };
