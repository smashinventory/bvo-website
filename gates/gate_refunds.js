#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_refunds.js — the refund path, and the returns columns that were
   never created.

   WHAT WENT WRONG, SO THE GATE KNOWS WHAT TO WATCH

   Reported from production 2026-12-14. Two separate failures, found
   together on order 33 (RET-20261214-6513, $1,060 captured):

   1. MARK RECEIVED RETURNED "Server error". returnsController.receive
      writes condition_on_receipt; the column does not exist. Resolve was
      broken the same way on vendor_claim_filed / vendor_claim_number —
      one step later, at exactly the point a full refund gets recorded.

   2. THERE WAS NO WAY TO REFUND ANYTHING. stripeService.refund existed,
      complete, with an idempotency key and partial-amount support, and
      NOTHING IN THE CODEBASE CALLED IT. Meanwhile returnsController.resolve
      wrote a refund_amount and emailed the customer "Full Refund of
      $1,060.00" without Stripe ever being contacted. The record said
      refunded, the customer was told refunded, the money was still here.

   So this gate holds three things above all: every column the returns code
   writes exists in a migration; the refund service has a live caller; and
   resolving a return as a refund cannot record or email before the money
   has actually moved.

   ⚠️ NO DATABASE. File reads and pure checks only, so it runs without
   DB_PASS (OPEN_ITEMS #407).
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = src => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

let pass = 0; const fails = [];
const ok = (d, c) => { if (c) pass += 1; else { fails.push(d); console.log(`  \x1b[31mFAIL\x1b[0m  ${d}`); } };

/* Every migration, concatenated. A column counts as created if ANY
   migration adds it — which is the real question, since they are applied
   cumulatively by hand. */
const MIG_DIR = path.join(ROOT, 'migrations');
const migrations = fs.readdirSync(MIG_DIR)
  .filter(f => f.endsWith('.sql'))
  .map(f => read(path.join('migrations', f)))
  .join('\n');

const retSrc   = strip(read('src/controllers/returnsController.js'));
const ordSrc   = strip(read('src/controllers/ordersController.js'));
const stripeSrc= strip(read('src/services/stripeService.js'));
const routes   = strip(read('src/routes/admin.js'));
const detail   = read('views/pages/admin/orders/detail.ejs');

/* ══ 1. Every column the returns code writes actually exists ═══════════ */
console.log('\n── 1. the columns that caused the 500 ──');

/* ⚠️ DERIVED FROM THE SOURCE, NOT A TYPED LIST. A hand-written list of
   columns to check is a list that stops matching the code the moment
   someone adds a field — which is precisely how three columns came to be
   written by a controller and never created in a table. This pulls the
   column names out of the UPDATE/INSERT statements themselves, so a new
   one is checked the day it is added. */
function columnsAssignedIn(src, table) {
  const out = new Set();
  const re = new RegExp(`(UPDATE|INSERT INTO)\\s+${table}\\b([\\s\\S]*?)(?:WHERE|VALUES|$)`, 'gi');
  let m;
  while ((m = re.exec(src)) !== null) {
    const body = m[2];
    /* `col=?` and `col = ?` and `col=NOW()` */
    for (const c of body.matchAll(/(\w+)\s*=\s*[^,\s]/g)) out.add(c[1]);
    /* INSERT column lists */
    const cols = body.match(/\(([^)]*)\)/);
    if (cols) cols[1].split(',').map(s => s.trim()).filter(s => /^\w+$/.test(s)).forEach(s => out.add(s));
  }
  return out;
}

const SQL_KEYWORDS = new Set(['SET','NOW','CONCAT','COALESCE','VALUES','AND','OR','NULL']);
const retCols = [...columnsAssignedIn(retSrc, 'order_returns')]
  .filter(c => !SQL_KEYWORDS.has(c.toUpperCase()));
ok('returnsController writes to order_returns at all', retCols.length > 0);

/* The live schema dump is the record of what exists TODAY; the migrations
   folder is what will exist after they are run. A column must be in one or
   the other, and for the three that broke, it has to be a migration. */
const dumpPath = path.join(ROOT, '..');
let liveDump = '';
for (const f of (fs.existsSync(dumpPath) ? fs.readdirSync(dumpPath) : [])) {
  if (/BVO_website.*\.sql$/i.test(f)) liveDump += read(path.join('..', f));
}
const known = liveDump + '\n' + migrations;

retCols.forEach((c) => {
  ok(`order_returns.${c} exists (live schema or a migration)`,
     new RegExp(`\`${c}\``).test(known) || new RegExp(`\\b${c}\\b`).test(migrations));
});

/* Named explicitly as well as derived, because these three are the
   regression. If the derivation above ever stops finding them, these still
   fire. */
['condition_on_receipt', 'vendor_claim_filed', 'vendor_claim_number'].forEach((c) => {
  ok(`${c} is created by a migration (the 2026-12-14 fix)`,
     new RegExp(`ADD COLUMN\\s+${c}\\b`, 'i').test(migrations));
});
['refunded_total', 'last_refund_id'].forEach((c) => {
  ok(`orders.${c} is created by a migration`,
     new RegExp(`ADD COLUMN\\s+${c}\\b`, 'i').test(migrations));
});

/* ══ 2. The refund service has a caller ═══════════════════════════════ */
console.log('\n── 2. stripeService.refund is no longer an orphan ──');

ok('stripeService still exports refund', /exports\.refund\s*=/.test(stripeSrc));
ok('ordersController calls stripe refund',
   /stripePay\.refund\s*\(/.test(ordSrc));
ok('returnsController calls stripe refund',
   /stripePay\.refund\s*\(/.test(retSrc));
ok('returnsController requires the stripe service',
   /require\(['"]\.\.\/services\/stripeService['"]\)/.test(retSrc));

/* ⚠️ THE IDEMPOTENCY SCOPE. Without a caller-supplied scope, two genuine
   refunds of the same amount on one order collide on Stripe's key and the
   second silently returns the first one's record — the admin sees success
   and the customer is short. Both callers must pass one. */
ok('refund() accepts a scope argument',
   /exports\.refund\s*=\s*async\s*\(\s*paymentIntentId\s*,\s*amount\s*,\s*scope\s*\)/.test(stripeSrc));
ok('the idempotency key uses the scope', /idempotencyKey:\s*key/.test(stripeSrc) && /scope\s*\?/.test(stripeSrc));
ok('ordersController passes a scope',  /stripePay\.refund\([^)]*,\s*scope\s*\)/.test(ordSrc));
ok('returnsController passes a scope', /`ret\$\{id\}`/.test(retSrc));

/* ══ 3. Money moves BEFORE the record and the email ═══════════════════ */
console.log('\n── 3. resolve cannot claim a refund that did not happen ──');

/* The ordering is the whole fix. Positions in the source, so a future
   edit that moves the refund below the UPDATE fails here. */
const iRefund = retSrc.indexOf('stripePay.refund(');
const iUpdate = retSrc.indexOf("UPDATE order_returns\n       SET status='resolved'");
const iEmail  = retSrc.indexOf("sendTemplate('return_resolved'");
ok('the Stripe call is found', iRefund > 0);
ok('the resolve UPDATE is found', iUpdate > 0);
ok('the resolved email is found', iEmail > 0);
ok('refund happens BEFORE the return is marked resolved', iRefund > 0 && iUpdate > iRefund);
ok('refund happens BEFORE the customer is emailed',       iRefund > 0 && iEmail  > iRefund);

/* A Stripe failure must stop the handler, not be logged and stepped over. */
ok('a failed refund returns early with 502',
   /if\s*\(!refundResult\.ok\)[\s\S]{0,200}return res\.status\(502\)/.test(retSrc));

/* The amount written to the row is what Stripe paid, not what was typed. */
ok('the recorded amount comes from the Stripe result',
   /refund_amount\s*=\s*paidBack/.test(retSrc));

/* ══ 4. The order-page refund handler ═════════════════════════════════ */
console.log('\n── 4. the refund route and handler ──');

ok('ordersController exports refundPayment', /exports\.refundPayment\s*=/.test(ordSrc));
ok('the route is mounted', /router\.post\(\s*'\/orders\/:id\/refund'\s*,\s*ordersCtrl\.refundPayment\s*\)/.test(routes));

/* ⚠️ BOUNDED BY WHAT IS LEFT, NOT BY THE TOTAL. Checking against `total`
   would let two $600 refunds out of a $1,060 order — Stripe would reject
   the second, but only after BVO had reported success. */
ok('the handler computes a remaining balance', /const remaining\s*=/.test(ordSrc));
ok('the amount is checked against remaining, not total',
   /amount\s*>\s*remaining/.test(ordSrc));
ok('an already-fully-refunded order is refused', /remaining\s*<=\s*0/.test(ordSrc));

/* Only captured money can be refunded, and partially_refunded still has
   some left. An auth_only order must be sent to Release instead. */
ok("REFUNDABLE includes 'captured'", /REFUNDABLE\s*=\s*\[[^\]]*'captured'/.test(ordSrc));
ok("REFUNDABLE includes 'partially_refunded'", /REFUNDABLE\s*=\s*\[[^\]]*'partially_refunded'/.test(ordSrc));
/* ⚠️ THE EXCLUSIONS MATTER MORE THAN THE INCLUSIONS, AND THE MUTATION
   HARNESS HAD TO TELL ME SO. This block originally asserted only what IS
   refundable, so adding 'auth_only' to the list passed every check — a
   mutation that would have had BVO call Stripe to refund a charge that
   does not exist, on an order where the money is merely on hold. Asserted
   as a SET now: exactly the two states, nothing else. */
const refundableList = (ordSrc.match(/REFUNDABLE\s*=\s*\[([^\]]*)\]/) || [,''])[1];
const refundableSet  = (refundableList.match(/'([a-z_]+)'/g) || []).map(s => s.replace(/'/g, ''));
ok('REFUNDABLE is EXACTLY captured + partially_refunded, nothing else',
   refundableSet.length === 2
   && refundableSet.includes('captured')
   && refundableSet.includes('partially_refunded'));
["auth_only", "canceled", "pending", "refunded"].forEach((s) => {
  ok(`'${s}' is NOT refundable`, !refundableSet.includes(s));
});
ok('auth_only gets a message pointing at Release', /auth_only[\s\S]{0,300}Release/.test(ordSrc));

/* ⚠️ A PARTIAL REFUND MUST NOT FLIP orders.status. A delivered order with
   one item back is still delivered; marking it 'refunded' hides it from
   the delivered figures and overstates the refund. */
ok('orders.status only changes on a FULL refund',
   /if\s*\(fullyBack\)\s*\{[\s\S]{0,400}status\s*=\s*'refunded'/.test(ordSrc));
ok('refunded_total is accumulated, not replaced',
   /already\s*\+\s*refunded/.test(ordSrc));
ok('the refund is written to the order timeline', /'payment_refunded'/.test(ordSrc));

/* ══ 5. The buttons exist and are reachable ═══════════════════════════ */
console.log('\n── 5. the admin controls ──');

/* ⚠️ data-act, NEVER inline onclick=. Seventeen controls on this page were
   inline handlers and therefore DEAD under CSP from 2026-09-21 to
   2026-10-19 — Release Hold among them, on live authorizations. */
ok('the Refund button uses data-act', /data-act="refundPayment"/.test(detail));
ok('refundPayment is in the action registry', /refundPayment:\s*\(el,\s*a1\)/.test(detail));
ok('doRefund is defined', /async function doRefund\s*\(/.test(detail));
ok('no inline onclick on the refund button',
   !/onclick\s*=\s*["'][^"']*doRefund/.test(detail));

ok('the button posts to the refund route', /\/admin\/orders\/\$\{ORDER_ID\}\/refund/.test(detail));
/* The button is offered on a partially-refunded order too — there is
   money left to return. */
ok('shown for captured AND partially_refunded',
   /isCaptured\s*\|\|\s*order\.payment_status === 'partially_refunded'/.test(detail));
/* The amount offered is the remainder, not the order total. */
ok('the button carries the REMAINING balance, not the total',
   /_refRemaining\s*=\s*Math\.round\(\(_refTotal - _refAlready\)/.test(detail));
ok('the page shows what has already been refunded',
   /order\.refunded_total/.test(detail));

/* Resolving a return as a refund now moves money, so it must confirm.
   ⚠️ THE FIRST VERSION OF THIS CHECK WAS SATISFIED BY THE WORD `confirm(`
   APPEARING ANYWHERE, so `if (false && !confirm(...))` passed it — the
   mutation harness caught that. It now requires the real shape: a confirm
   whose FALSE branch returns, guarding nothing else. */
const resolveFn = (detail.match(/async function resolveReturn[\s\S]*?\n\}/) || [''])[0];
ok('resolveReturn is found', resolveFn.length > 0);
ok('resolveReturn confirms and RETURNS when the operator declines',
   /if\s*\(\s*!confirm\([\s\S]{0,400}?\)\s*\)\s*return;/.test(resolveFn));
ok('the confirm is not disabled by a constant',
   !/if\s*\(\s*(false|0)\s*&&/.test(resolveFn));
/* ⚠️ MATCHED ON THE WORDS, NOT ON A PHRASE. The warning is assembled from
   several string literals and the line break falls mid-sentence
   ('...cannot be\\n' + 'undone...'), so a contiguous-phrase regex fails on
   text that reads perfectly on screen. Checking that both halves are
   present says what matters — the operator is told it is irreversible —
   without pinning the line wrapping. */
ok('the confirm warns the refund is irreversible',
   /cannot be/i.test(resolveFn) && /undone/i.test(resolveFn));
ok('the confirm says the money moves now',
   /refund/i.test(resolveFn) && /(card|customer)/i.test(resolveFn));

/* ══ Result ═══════════════════════════════════════════════════════════ */
console.log(`\n${pass} checks passed, ${fails.length} failed.`);
if (fails.length) {
  console.log('\x1b[31mRED.\x1b[0m The refund path is not what it claims to be.');
  process.exit(1);
}
console.log('\x1b[32mGREEN.\x1b[0m Columns exist, refund has callers, money moves before the record.');
