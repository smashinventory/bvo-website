'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * sessionUploads.js — the photo upload path for the design session form.
 *
 * ⚠️ THIS IS A PUBLIC, UNAUTHENTICATED UPLOAD. Anyone on the internet can
 * post to it. Everything below exists because of that, and the ordering of
 * the steps matters as much as the steps themselves.
 *
 * THE RISK IS EXECUTION, NOT PRIVACY
 * ──────────────────────────────────
 * PHP is present on this host — bvo_cloudinary_push.php and
 * bvo_manuals_push.php sit in the repo root. A POLYGLOT file (valid image
 * header followed by PHP, e.g. "GIF89a;<?php system($_GET['c']); ?>") passes
 * any check based on extension or MIME type, because the attacker controls
 * both of those. If such a file is ever written somewhere PHP executes, that
 * is remote code execution against .env, the database credentials and the
 * WWEX keys. It is not an image problem.
 *
 * THE DEFENCE THAT ACTUALLY WORKS: RE-ENCODE
 * ──────────────────────────────────────────
 * sharp decodes the input to a pixel buffer and writes new bytes. Whatever
 * was appended to, prepended to, or hidden inside the original container does
 * not survive, because the output is bytes sharp produced rather than bytes
 * the attacker supplied. This beats every filter, because it does not try to
 * detect malice — it destroys structure. Magic-byte validation below is a
 * cheap early reject, not the real defence.
 *
 * DESTINATION IS OUTSIDE public/
 * ──────────────────────────────
 * public/images/uploads is served by express.static (server.js:567). Writing
 * there would make every uploaded file publicly fetchable and — on a host
 * with PHP — potentially executable. These go to a sibling directory that
 * nothing serves, read back only through an authenticated admin route.
 *
 * NOT DOING, DELIBERATELY: virus scanning (nobody downloads and runs these),
 * and any kind of content moderation. Both are cost without benefit here.
 * ─────────────────────────────────────────────────────────────────────────── */

const path   = require('path');
const fs     = require('fs');
const crypto = require('crypto');
const multer = require('multer');

/* ⚠️ SHARP IS REQUIRED LAZILY, AND ITS ABSENCE MUST NEVER BOOT-LOOP THE SITE.
 * This was shipped once with a bare top-level `require('sharp')` and sharp was
 * not in package.json at all. It resolved in the authoring environment from a
 * global tool directory, so every local test passed. On the server that require
 * throws at startup, and because sessionUploads <- sessionsController <-
 * routes/designSession <- server.js, the throw takes down THE WHOLE STOREFRONT,
 * not just the booking form. A photo upload is a nice-to-have; the storefront
 * is not.
 *
 * The fallback is REFUSE, never pass through. sharp is the only thing standing
 * between a polyglot and the disk, so with sharp unavailable there is no safe
 * way to accept a photo — the files are dropped, the booking still completes
 * without them, and the condition is logged loudly. Accepting un-re-encoded
 * bytes "just this once" is the exact failure this whole file exists to
 * prevent. */
/** ⚠️ THE SNIFF IS OUR GATE; THIS IS LIBVIPS'. sharp 0.33.5 carries seven known
 *  advisories, and every one of them lives in a DECODER. Five of the seven are
 *  in loaders this form never accepts:
 *
 *    GIF / TIFF / VIPS  CVE-2026-33327, -33328, -35590, -35591 (fixed 0.35.0)
 *    SVG (librsvg)      CVE-2026-96889                         (fixed 0.35.5)
 *
 *  sniff() already refuses all four formats, so in principle libvips never sees
 *  them. This blocks the loaders anyway, because "in principle" is doing a lot
 *  of work in that sentence: sharp detects format from content, not from our
 *  verdict, and a sniff bug or a container that reads as JPEG and decodes as
 *  something else would hand attacker bytes straight to the vulnerable code.
 *  Two independent refusals, and this one is enforced by the library.
 *
 *  ⚠️ STILL REACHABLE: the two libheif advisories (GHSA-g89c-p67h-r497,
 *  GHSA-2jg2-4ch7-h545, fixed in sharp 0.35.4). HEIC is deliberately NOT
 *  blocked here because it is what an iPhone produces. The real fix is sharp
 *  0.35.6, which needs Node >= 20.9.0 — this server is on 20.3.0. See task
 *  #467. Until then this is a known, accepted, written-down exposure, not an
 *  oversight. */
const BLOCKED_LOADERS = Object.freeze([
  'VipsForeignLoadNsgif',   // GIF
  'VipsForeignLoadTiff',    // TIFF
  'VipsForeignLoadVips',    // native .v
  'VipsForeignLoadSvg',     // SVG via librsvg
  /* ⚠️ PDF ADDED 2026-12-27, TASK #464, AND IT CLOSES A REAL LATENT GAP.
     Found by a mutation test: widening the sniff to admit %PDF- did NOT
     make PDFs accepted here, because this libvips build has no PDF loader —
     so the refusal was accidental rather than enforced. On a host whose
     libvips IS built with poppler or pdfium, the same sniff change would
     start rasterising attacker PDFs. Blocking the loader makes the refusal
     structural instead of a property of how this server happens to be
     compiled. Neither upload path accepts PDF by policy. */
  'VipsForeignLoadPdfFile',
  'VipsForeignLoadPdfBuffer',
  'VipsForeignLoadPdf',
]);

function blockUnusedLoaders(s) {
  /* Never allowed to throw: a failure here must not stop the module loading.
     block() exists from sharp 0.32.4; older or patched builds may not have it. */
  try {
    if (s && typeof s.block === 'function') s.block({ operation: BLOCKED_LOADERS.slice() });
  } catch (err) {
    console.error('[sessionUploads] could not block unused libvips loaders: ' + err.message);
  }
}

let _sharp = null, _sharpTried = false;
function getSharp() {
  if (_sharpTried) return _sharp;
  _sharpTried = true;
  try {
    _sharp = require('sharp');
    blockUnusedLoaders(_sharp);
  }
  catch (err) {
    _sharp = null;
    console.error('[sessionUploads] sharp is unavailable — PHOTO UPLOADS ARE '
      + 'BEING REFUSED. Bookings still work. Fix with: npm install sharp. '
      + 'Reason: ' + err.message);
  }
  return _sharp;
}

/* ── Limits ─────────────────────────────────────────────────────────────── */
const MAX_FILES       = 6;
const MAX_BYTES       = 10 * 1024 * 1024;    // per file
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;    // across the request
const OUT_WIDTH       = 1600;                 // plenty for judging a bathroom
const OUT_QUALITY     = 82;

/** ⚠️ Decompression-bomb ceiling. A 10 KB PNG can declare dimensions that
 *  expand to tens of gigabytes of pixels and take the process down with it.
 *  sharp refuses anything above this before allocating. 1600x1600 output
 *  needs nothing like 40 megapixels, so this is generous. */
const MAX_INPUT_PIXELS = 40 * 1000 * 1000;

/** Where the re-encoded files land. NOT under public/. */
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'private-uploads', 'sessions');

/* ── Magic bytes ────────────────────────────────────────────────────────────
 * An early reject so an obvious non-image never reaches sharp. NOT the real
 * defence — see the header. Extension and MIME type are deliberately NOT
 * consulted anywhere in this file: both are attacker-supplied.
 *
 * SVG IS ABSENT ON PURPOSE. It is XML, it can carry <script>, and there is no
 * raster re-encode that makes an arbitrary SVG safe to keep as SVG. */
function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' &&
      buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  // HEIC/HEIF: 'ftyp' at offset 4, brand at 8
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.slice(8, 12).toString('ascii');
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'hevm', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return null;
}

/* ── multer: memory only ────────────────────────────────────────────────────
 * ⚠️ memoryStorage, NEVER diskStorage. diskStorage writes the attacker's
 * bytes to the filesystem before anything has looked at them; if the process
 * then crashes or a later check throws, those bytes stay there. Nothing
 * untrusted touches the disk in this module — only sharp's output does. */
const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { files: MAX_FILES, fileSize: MAX_BYTES, fields: 30, parts: MAX_FILES + 30 },
}).array('photos', MAX_FILES);

/**
 * THE LOAD-BEARING DEFENCE, AS ONE FUNCTION.
 *
 * Extracted 2026-12-27 so the trade-document upload (task #464) re-encodes
 * through exactly this code rather than growing a second copy. Two
 * implementations of a security control is two things to keep in step, and
 * the one nobody is looking at is the one that rots.
 *
 * Decode to pixels, write new bytes. Whatever was appended to, prepended to
 * or hidden inside the original container does not survive, because the
 * output is bytes sharp produced rather than bytes the attacker supplied.
 *
 * Returns a webp Buffer, or null if the input is not a recognised image, is
 * hostile, or sharp is unavailable. NEVER throws, and never returns the
 * input: a null result must be treated as "reject", never as "pass through".
 */
async function reencodeToWebp(buf, { width = OUT_WIDTH, quality = OUT_QUALITY } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return null;
  if (!sniff(buf)) return null;                       // cheap early reject
  const sharp = getSharp();
  if (!sharp) return null;                            // no sharp, no images
  try {
    return await sharp(buf, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
      .rotate()                                       // honour EXIF, then drop it
      .resize({ width, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
  } catch (_err) {
    /* Malformed, hostile, or a format sharp will not decode. Swallowed on
       purpose: the error text can echo attacker-controlled bytes. */
    return null;
  }
}

/**
 * Re-encode every supplied buffer and write the results.
 * Returns { saved: [filename], rejected: n }. Never throws on a bad file —
 * a corrupt or hostile upload is a user-visible nuisance, not a 500.
 *
 * ⚠️ FILENAMES ARE GENERATED, NEVER DERIVED FROM THE UPLOAD. Even sanitised,
 * an attacker-influenced name is a path-traversal surface, and the extension
 * must describe what sharp actually wrote rather than what was claimed.
 */
async function processUploads(files) {
  const saved = [];
  let rejected = 0;
  if (!Array.isArray(files) || files.length === 0) return { saved, rejected };

  /* ⚠️ NO SHARP, NO PHOTOS. The re-encode is the only thing that destroys an
     embedded payload, so without it the safe behaviour is to drop every file
     and let the booking through. Writing the original bytes instead would be
     the exact remote-code-execution path this file was written to close. */
  const sharp = getSharp();
  if (!sharp) return { saved, rejected: files.length };

  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });

  let total = 0;
  for (const f of files.slice(0, MAX_FILES)) {
    const buf = f && f.buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) { rejected++; continue; }

    total += buf.length;
    if (total > MAX_TOTAL_BYTES) { rejected++; continue; }

    /* The load-bearing line. Decode -> re-encode, via the shared helper so
       this path and the trade-document path cannot drift. EXIF (including
       the GPS coordinates of the customer's home) is dropped, and any
       payload riding in the container is gone, because the output is
       freshly written bytes. null means reject — never write the input. */
    const out = await reencodeToWebp(buf);
    if (!out) { rejected++; continue; }

    try {
      const name = `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}.webp`;
      await fs.promises.writeFile(path.join(UPLOAD_DIR, name), out, { mode: 0o600 });
      saved.push(name);
    } catch (_err) {
      /* Disk-side failure only; the booking must still succeed without it. */
      rejected++;
    }
  }
  return { saved, rejected };
}

/** Resolve a stored filename to its path, refusing anything that is not a
 *  plain generated name. Used by the authenticated admin view route.
 *
 *  ⚠️ The allow-list regex IS the traversal defence. A name arriving from the
 *  database should be safe, but reading it back is the one place a bad row —
 *  or a future code path that writes one — becomes a file read anywhere on
 *  disk. Validate at the boundary, not at the source. */
function resolveStored(name) {
  if (typeof name !== 'string' || !/^[a-z0-9]+-[a-f0-9]{24}\.webp$/.test(name)) return null;
  const full = path.join(UPLOAD_DIR, name);
  if (!full.startsWith(UPLOAD_DIR + path.sep)) return null;   // belt and braces
  return full;
}

module.exports = {
  uploadMiddleware, processUploads, resolveStored, sniff,
  /* Shared with src/utils/tradeUploads.js (task #464). One implementation of
     the re-encode, exercised by two gates. */
  reencodeToWebp, getSharp,
  UPLOAD_DIR, MAX_FILES, MAX_BYTES, MAX_TOTAL_BYTES, MAX_INPUT_PIXELS,
  BLOCKED_LOADERS,
};
