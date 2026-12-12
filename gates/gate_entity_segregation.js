'use strict';
/* THE SHOWROOM ENTITY IS NEVER NAMED, LINKED, OR IMPLIED BY BVO.
 *
 * WHAT THIS EXISTS TO PREVENT. The BVO Messaging Enhancement Plan §1.4: the
 * showroom operation is a separate division and entity, deliberately
 * segregated from BVO for pricing tiers, storytelling, strategy and
 * accounting. The line the plan draws is precise and easy to cross by
 * accident:
 *
 *     CLAIMABLE                          NOT CLAIMABLE
 *     "our founder, in the trade          naming the showroom business
 *      since 1999"
 *     "our team brings over a decade      "we operate showrooms" — that is
 *      of showroom experience"             a claim by the BVO entity
 *     the showroom-markup reframe,        cross-linking the sites, customer
 *      with the team as its subject        visits, shared reviews, shared
 *                                          Google profile, phone or email
 *
 * Credentials travel with PEOPLE. Corporate claims do not. The whole
 * repositioning leans on showroom experience as proof, which means the
 * temptation to name the thing providing the proof runs through every piece
 * of copy §1 through §7 will produce. That is exactly the shape of mistake
 * that gets made once, late, by someone being helpful.
 *
 * ⚠️ WHY THIS IS NOT IN gate_structured_data.js. It very nearly is. That gate
 * already owns the schema third of the constraint and owns it well — it
 * fails on LocalBusiness, on openingHours, and on the Store subtype, with
 * the reasoning recorded at its line ~428. Duplicating those checks here
 * would mean two places to keep in step, and the usual outcome of that is
 * one of them quietly rotting. So this gate does NOT re-assert them. It
 * asserts that the sibling gate still does, which fails loudly if someone
 * deletes that coverage, and otherwise stays out of its way.
 *
 * ⚠️ WHAT THIS GATE CANNOT SEE — read before trusting a green run.
 * It reads files. Database-stored content is invisible to it: CMS pages,
 * blog posts, inspiration guides, product descriptions, nav menu labels and
 * the editable email templates all live in MySQL. So does anything a person
 * types into the Theme Editor, unless data/theme_settings.json happens to be
 * present on this machine. And no static check can look at a video frame.
 * A green run means the templates, the code and the settings on disk are
 * clean. It does not mean the live site is. The live scan and the §0.7
 * filming protocol cover the rest.
 */

const fs   = require('fs');
const path = require('path');

/* The gate must run with no database and no secrets, same as every other
   gate here. Nothing below dials out, but requiring a module that reads the
   environment at load time should not explode. */
if (!process.env.DB_PASS) process.env.DB_PASS = 'gate-placeholder-never-dialled';

const ROOT = path.join(__dirname, '..');
let fail = 0;
const ok = (n, c, d) => {
  console.log((c ? '  ok   ' : '  FAIL ') + n + (c ? '' : '   <- ' + d));
  if (!c) fail += 1;
};

const CONFIG      = path.join(ROOT, 'config',  'segregation.json');
const EXAMPLE     = path.join(ROOT, 'gates',   'segregation.example.json');
const SIBLING     = path.join(ROOT, 'gates',   'gate_structured_data.js');
const SETTINGS    = path.join(ROOT, 'data',    'theme_settings.json');

/* ── 1. The config exists and says something definite ─────────────────── */

console.log('--- the forbidden-terms list is present and decided ---');

ok('gates/segregation.example.json is committed as the template',
   fs.existsSync(EXAMPLE),
   'the template is gone — a new clone has nothing to copy from');

if (!fs.existsSync(CONFIG)) {
  ok('config/segregation.json exists', false,
     'missing. Copy gates/segregation.example.json to config/segregation.json ' +
     'and fill it in. config/ is gitignored, so the entity name never enters git');
  console.log(`\n*** ${fail} GATE(S) FAILED ***`);
  process.exit(1);
}

let cfg = null;
try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); }
catch (e) { cfg = null; }

ok('config/segregation.json is valid JSON', !!cfg, 'it did not parse');
if (!cfg) { console.log(`\n*** ${fail} GATE(S) FAILED ***`); process.exit(1); }

const terms   = (cfg.terms   || []).map(s => String(s).trim()).filter(Boolean);
const domains = (cfg.domains || []).map(s => String(s).trim().toLowerCase()
                                              .replace(/^https?:\/\//, '')
                                              .replace(/^www\./, '')
                                              .replace(/\/$/, '')).filter(Boolean);
const phones  = (cfg.phones  || []).map(s => String(s).replace(/\D/g, '')).filter(Boolean);

/* A one-character term matches every file in the repository and turns the
   gate into noise, which is how a gate gets switched off. */
const tooShort = terms.filter(t => t.length < 2);
ok('no forbidden term is shorter than two characters',
   tooShort.length === 0,
   `${tooShort.join(', ')} would match almost everything`);

/* ⚠️ EMPTY AND UNDECIDED MUST NOT LOOK THE SAME. An empty list is a
   perfectly valid answer — maybe there is genuinely nothing to forbid. But
   "nobody has filled this in yet" produces the identical empty array, and a
   gate that passes on both is a gate that passes on neglect. The
   acknowledged flag is the difference between the two. */
const nothingListed = terms.length === 0 && domains.length === 0 && phones.length === 0;
ok('the list is either populated, or empty on purpose',
   !nothingListed || cfg.acknowledged === true,
   'nothing is listed and acknowledged is not true. Either add the entity ' +
   'name, domain and phone, or set acknowledged true to record that there ' +
   'is deliberately nothing to list');

/* ── 2. The sibling gate still owns the schema half ───────────────────── */

console.log('\n--- gate_structured_data.js still forbids the local-business claims ---');

const sibling = fs.existsSync(SIBLING) ? fs.readFileSync(SIBLING, 'utf8') : '';
ok('gate_structured_data.js is present', !!sibling, 'it is gone');
/* Looking for the assertion, not the prose. That file explains LocalBusiness
   at length in comments, so a bare text search for the word matches the
   explanation and passes whether or not any check survives. The loop over a
   literal array containing both names is the check itself. */
ok('it still loops over a forbidden list containing LocalBusiness and openingHours',
   /for\s*\(\s*const\s+\w+\s+of\s*\[\s*'LocalBusiness'\s*,\s*'openingHours'\s*\]/.test(sibling),
   'the forbidden-type loop is gone or was reshaped. The schema half of the ' +
   'segregation constraint is no longer enforced anywhere — restore it there, ' +
   'not here');
/* Matched on the assertion's own label rather than on the regex inside it.
   The label is the stable, meaningful part; the implementation underneath it
   is free to change. Writing this the other way round cost a false red the
   first time this gate ran — it searched for a bare 'Store' literal, which
   that file does not contain because the check reads `"@type":"Store"`. */
ok('it still rejects the Store subtype',
   /never declares @type Store/.test(sibling),
   'Store is a LocalBusiness subtype making the same false claim; that check is gone');

/* ── 3. Nothing on disk names the entity ──────────────────────────────── */

console.log('\n--- no file names, links to, or dials the other entity ---');

/* Comment handling is deliberately asymmetric, and getting it backwards
   would be the bug.
     - src/**.js  : server-side. Comments never reach a browser, so a
                    forbidden name in one is a note, not a leak. Stripped.
     - views/*.ejs: the two EJS comment forms are server-side and stripped.
                    HTML comments are NOT stripped — they ship to the client
                    in full, so a name parked in one is published.
     - public/**  : ships verbatim. Nothing stripped.
     - *.json     : data. Nothing stripped. */
const stripJs  = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripEjs = s => s.replace(/<%\/\*[\s\S]*?\*\/%>/g, '').replace(/<%#[\s\S]*?%>/g, '');

const walk = (dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

const targets = [];
for (const f of walk(path.join(ROOT, 'views')))     if (f.endsWith('.ejs')) targets.push([f, stripEjs]);
for (const f of walk(path.join(ROOT, 'src')))       if (f.endsWith('.js'))  targets.push([f, stripJs]);
for (const f of walk(path.join(ROOT, 'public')))    if (/\.(js|css|html|svg|txt|xml)$/.test(f)) targets.push([f, s => s]);
if (fs.existsSync(SETTINGS)) targets.push([SETTINGS, s => s]);

/* This gate's own files quote nothing, but the example template discusses
   the rule at length and config/segregation.json IS the list — scanning
   either would make the gate fail on itself. */
const scan = targets.filter(([f]) => !f.startsWith(path.join(ROOT, 'gates')) &&
                                     !f.startsWith(path.join(ROOT, 'config')));

const hits = [];
for (const [file, strip] of scan) {
  let text;
  try { text = strip(fs.readFileSync(file, 'utf8')); } catch (e) { continue; }
  const lower = text.toLowerCase();
  const rel   = path.relative(ROOT, file);
  for (const t of terms)   if (lower.includes(t.toLowerCase())) hits.push(`${rel} names "${t}"`);
  for (const d of domains) if (lower.includes(d))               hits.push(`${rel} links ${d}`);
  if (phones.length) {
    const digits = text.replace(/\D/g, '');
    for (const p of phones) if (digits.includes(p))             hits.push(`${rel} carries the phone ${p}`);
  }
}

ok(`no forbidden name, domain or number appears in ${scan.length} scanned files`,
   hits.length === 0,
   hits.slice(0, 8).join(' | ') + (hits.length > 8 ? ` | …and ${hits.length - 8} more` : ''));

/* Reported, never asserted: a gate that silently scanned nothing because a
   path moved would pass, and look identical to a clean repository. */
console.log(`         scanned ${scan.length} files against ` +
            `${terms.length} term(s), ${domains.length} domain(s), ${phones.length} phone(s)`);
ok('the scan actually reached the view templates',
   scan.some(([f]) => f.endsWith('.ejs')),
   'no .ejs file was scanned — the views path is wrong and this gate is checking nothing');

if (!fs.existsSync(SETTINGS)) {
  console.log('         note: data/theme_settings.json is absent on this machine, so ' +
              'admin-entered copy was NOT scanned. It exists on the server.');
}

console.log(fail ? `\n*** ${fail} GATE(S) FAILED ***` : '\nALL GATES PASS');
process.exit(fail ? 1 : 0);
