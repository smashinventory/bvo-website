'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * tradeUploads.js — the document upload path for the Platinum Trade form.
 *
 * Task #464. This is the same treatment sessionUploads.js gives the design
 * session photos, applied to the other public unauthenticated upload on the
 * site. The reasoning is in that file's header and is not repeated here; what
 * follows is only what differs.
 *
 * ⚠️ PUBLIC AND UNAUTHENTICATED. Anyone can post to /trade/apply.
 *
 * WHAT CHANGED, AND WHY EACH ONE MATTERED
 * ───────────────────────────────────────
 * The previous implementation lived inline in tradeController and had three
 * defects, in descending order of how much they mattered:
 *
 *   1. multer.diskStorage. Attacker bytes were written to disk BEFORE
 *      anything inspected them. Nothing later could un-write them.
 *
 *   2. The filter was extension + mimetype. Its comment argued that requiring
 *      BOTH meant "a forged header alone is not enough" — but the client
 *      supplies both, so an attacker simply sends .jpg and image/jpeg. It
 *      rejected honest mistakes and nothing else.
 *
 *   3. No re-encode. A polyglot — valid JPEG header followed by PHP — was
 *      stored byte-for-byte under a name ending .jpg.
 *
 * Not an open hole in production today: TRADE_DOCS_PATH puts these outside
 * the deploy folder, where PHP cannot execute them. It becomes one the moment
 * that env var is unset, the path moves, or anything ever serves that
 * directory. Defence in depth, closed on purpose while it is cheap.
 *
 * IMAGES ONLY — PDF IS NOT ACCEPTED. Owner decision, 2026-12-27.
 * sharp re-encodes images; nothing re-encodes a PDF, so accepting one means
 * storing attacker bytes verbatim and relying entirely on where they land.
 * An applicant with a PDF certificate screenshots it. Note this governs what
 * is ACCEPTED — tradeController still SERVES .pdf, because applications
 * submitted before this change have PDFs on disk and the admin must still be
 * able to read them.
 *
 * FILES ARE WRITTEN .webp WITH A GENERATED NAME, keeping the existing
 * `trade-<ms>-<hex>` convention so resolveDoc() and unlinkDoc() in the
 * controller keep working unchanged on both old and new rows.
 * ─────────────────────────────────────────────────────────────────────────── */

const path   = require('path');
const fs     = require('fs');
const crypto = require('crypto');
const multer = require('multer');

/* ⚠️ ONE IMPLEMENTATION OF THE RE-ENCODE, SHARED WITH THE DESIGN SESSION
   PATH. Deliberately imported rather than copied: a security control with
   two implementations has one that nobody is watching, and that is the one
   that rots. sessionUploads also owns the magic-byte sniff, the libvips
   loader blocking and the decompression-bomb ceiling. */
const { reencodeToWebp, sniff, getSharp } = require('./sessionUploads');

/* ── Limits ─────────────────────────────────────────────────────────────── */
const MAX_FILES = 2;                        // business card + resale cert
const MAX_BYTES = 10 * 1024 * 1024;         // per file, unchanged from before

/** Wider than the design-session 1600. A resale certificate is a page of
 *  small print that an admin has to actually read, not a photo to judge a
 *  room by. Quality is up for the same reason. */
const OUT_WIDTH   = 2200;
const OUT_QUALITY = 88;

/* ── multer: memory only ────────────────────────────────────────────────────
 * ⚠️ memoryStorage, NEVER diskStorage. This is defect 1 above. Nothing
 * untrusted touches the disk in this module — only sharp's output does.
 *
 * NO fileFilter. Deliberate. A filter here could only test the extension and
 * the mimetype, both attacker-supplied, which is defect 2. The real decision
 * is made by sniff() and the re-encode below, on the bytes themselves. */
const _upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: MAX_FILES, fields: 40, parts: MAX_FILES + 40 },
});

/** Public application form. */
const uploadMiddleware = _upload.fields([
  { name: 'card_doc',   maxCount: 1 },
  { name: 'resale_doc', maxCount: 1 },
]);

/** Admin "replace this document" on an existing application. Same storage,
 *  same limits, same processing — the admin path must not be able to accept
 *  something the applicant path would have refused. */
const replaceDocMiddleware = _upload.fields([
  { name: 'card',   maxCount: 1 },
  { name: 'resale', maxCount: 1 },
]);

/**
 * Re-encode one uploaded file and write it to destDir.
 *
 * @returns {Promise<string|null>} the generated filename, or null if the
 *          upload was not a usable image. NEVER writes the input bytes.
 */
async function processOne(file, destDir) {
  const buf = file && file.buffer;
  if (!Buffer.isBuffer(buf) || buf.length === 0) return null;

  /* The load-bearing line. null means reject — there is no fallback that
     writes the original, because that is the whole defect being closed. */
  const out = await reencodeToWebp(buf, { width: OUT_WIDTH, quality: OUT_QUALITY });
  if (!out) return null;

  await fs.promises.mkdir(destDir, { recursive: true });
  const name = `trade-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.webp`;
  await fs.promises.writeFile(path.join(destDir, name), out, { mode: 0o600 });
  return name;
}

/**
 * Process the named fields of a multer `req.files` object.
 *
 * @param {object} files    req.files, keyed by field name
 * @param {string} destDir  where to write — the controller owns this path,
 *                          because it is env-driven (TRADE_DOCS_PATH)
 * @param {string[]} fields which field names to look at, in order
 * @returns {Promise<{saved: object, rejected: string[]}>}
 *          saved is { <field>: filename }, rejected lists the fields that
 *          were supplied but could not be accepted.
 *
 * ⚠️ NEVER THROWS on a bad file. A hostile or corrupt upload is a message to
 * the applicant, not a 500 — and the error text can echo attacker-controlled
 * bytes, so it is not surfaced either.
 */
async function processTradeUploads(files, destDir, fields) {
  const saved = {};
  const rejected = [];
  if (!files || typeof files !== 'object') return { saved, rejected };

  for (const field of fields) {
    const f = (files[field] || [])[0];
    if (!f) continue;
    let name = null;
    try { name = await processOne(f, destDir); } catch (_e) { name = null; }
    if (name) saved[field] = name;
    else rejected.push(field);
  }
  return { saved, rejected };
}

/** True when the re-encode is available at all. The controller uses this to
 *  tell an applicant "try again shortly" rather than silently losing a
 *  document — unlike a session photo, the business card IS the application. */
function canAcceptUploads() {
  return Boolean(getSharp());
}

module.exports = {
  uploadMiddleware, replaceDocMiddleware,
  processTradeUploads, canAcceptUploads,
  sniff,                        // re-exported so a gate can reach it from here
  MAX_FILES, MAX_BYTES, OUT_WIDTH, OUT_QUALITY,
};
