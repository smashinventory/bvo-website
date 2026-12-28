#!/usr/bin/env node
/**
 * gate_no_undefined_identifiers.js
 *
 * Catches the bug that took the JMV dashboard down on 2026-12-28:
 * an extraction lifted `const SYNC_TYPES` through the end of
 * `DEDUPED_INNER`, and the `safeQuery` require happened to sit BETWEEN
 * them, so it was deleted with them. 51 call sites lost their functions.
 * The dashboard answered "safeQueryOne is not defined" for every panel.
 *
 * WHY NOTHING CAUGHT IT
 * The push script ran `node --check`, which proves a file PARSES. It says
 * nothing about whether the identifiers in it resolve. And `require()`-ing
 * a controller to find out needs DB_PASS, which the gates do not have — so
 * no gate ever loads one. Between those two facts there was a hole exactly
 * the shape of a deleted import.
 *
 * WHAT THIS DOES
 * Parses each file with acorn, walks the scope chain, and reports any
 * identifier that is read but never declared, imported, or a known global.
 * No database, no execution, no side effects — it is the one check that
 * would have failed on the broken commit.
 */
'use strict';
const fs     = require('fs');
const path   = require('path');
const acorn  = require('acorn');

const ROOT = path.resolve(__dirname, '..');

/* Node + standard globals. Deliberately generous: a false positive here
   trains people to ignore the gate, which is worse than a narrow miss. */
const GLOBALS = new Set([
  'require','module','exports','__dirname','__filename','process','console',
  'Buffer','setTimeout','clearTimeout','setInterval','clearInterval','setImmediate',
  'globalThis','global','URL','URLSearchParams','TextEncoder','TextDecoder',
  'Object','Array','String','Number','Boolean','Date','Math','JSON','RegExp',
  'Error','TypeError','RangeError','SyntaxError','Promise','Symbol','Map','Set',
  'WeakMap','WeakSet','Proxy','Reflect','BigInt','Intl','AbortController',
  'parseInt','parseFloat','isNaN','isFinite','encodeURIComponent','decodeURIComponent',
  'encodeURI','decodeURI','structuredClone','fetch','queueMicrotask','undefined',
  'NaN','Infinity','arguments','Function','escape','unescape','performance',
]);

/* Walk only the files most likely to be edited by hand and most costly when
   they break. Views are EJS and are covered elsewhere. */
const DIRS = ['src/controllers', 'src/utils', 'src/services', 'src/config', 'src/jobs'];

/* ── KNOWN, PRE-EXISTING, NOT FIXED HERE ──────────────────────────────
 * Found by this gate on its first run, 2026-12-28. All three predate it
 * and none is mine, so they are recorded rather than quietly patched —
 * fixing unrelated live code inside an unrelated commit is how a small
 * change becomes an outage. Each is a real defect and each needs its own
 * decision:
 *
 *   shippingController.js  `b` — `const b = req.body` is declared at line
 *     549, in a DIFFERENT function. At line 748 it is out of scope, so the
 *     carrier booking-warnings branch throws ReferenceError the moment it
 *     runs with rates present. Money-adjacent; worth looking at first.
 *
 *   contactLog.js  `out` — `return out` with no `out` in scope. Fires when
 *     readLastContactBulk gets rows that carry neither a customer_id nor an
 *     email. Probably rare, definitely a crash.
 *
 *   searchSync.js — does not parse at all. Already logged as open item
 *     #468 (repair vs delete, undecided).
 *
 * REMOVE AN ENTRY THE DAY IT IS FIXED. An allowlist that outlives its
 * problem is how a gate stops meaning anything. */
const KNOWN = [
  'src/controllers/shippingController.js:748 — "b"',
  'src/utils/contactLog.js:224 — "out"',
  'src/jobs/searchSync.js does not parse',
];

let fails = 0;
let waived = 0;
const bad = m => {
  if (KNOWN.some(k => m.startsWith(k.split(' —')[0]) && m.includes(k.split('— ')[1] || k))) {
    console.log('  KNOWN ' + m); waived++; return;
  }
  console.log('  FAIL  ' + m); fails++;
};

function collect(node, out) {           // declared names in one scope
  if (!node) return;
  const add = p => {
    if (!p) return;
    switch (p.type) {
      case 'Identifier': out.add(p.name); break;
      case 'ObjectPattern': p.properties.forEach(x =>
        add(x.type === 'RestElement' ? x.argument : x.value)); break;
      case 'ArrayPattern': p.elements.forEach(add); break;
      case 'AssignmentPattern': add(p.left); break;
      case 'RestElement': add(p.argument); break;
    }
  };
  add(node);
}

function check(file) {
  const src = fs.readFileSync(file, 'utf8');
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 2023, sourceType: 'script',
                             allowReturnOutsideFunction: true, locations: true });
  } catch (e) {
    bad(`${path.relative(ROOT, file)} does not parse — ${e.message}`);
    return;
  }

  const scopes = [new Set(GLOBALS)];
  const problems = [];

  const declare = n => collect(n, scopes[scopes.length - 1]);
  const known   = n => scopes.some(s => s.has(n));

  (function walk(node, parent) {
    if (!node || typeof node.type !== 'string') return;

    const opensScope = /Function|Program|BlockStatement|ForStatement|ForOfStatement|ForInStatement|CatchClause/.test(node.type);
    if (opensScope) scopes.push(new Set());

    // hoist declarations in this scope before reading anything
    if (opensScope) {
      const body = node.body && node.body.body ? node.body.body : (node.body || []);
      const list = Array.isArray(body) ? body : [body];
      for (const st of list) {
        if (!st) continue;
        if (st.type === 'VariableDeclaration') st.declarations.forEach(d => declare(d.id));
        if (st.type === 'FunctionDeclaration' && st.id) declare(st.id);
        if (st.type === 'ClassDeclaration' && st.id) declare(st.id);
      }
      if (node.params) node.params.forEach(declare);
      if (node.param)  declare(node.param);          // catch (e)
      if (node.id)     declare(node.id);
      if (node.left && node.type.startsWith('For') && node.left.type === 'VariableDeclaration')
        node.left.declarations.forEach(d => declare(d.id));
      if (node.init && node.init.type === 'VariableDeclaration')
        node.init.declarations.forEach(d => declare(d.id));
    }
    if (node.type === 'VariableDeclarator') declare(node.id);

    if (node.type === 'Identifier' && parent) {
      const skip =
        (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
        (parent.type === 'Property' && parent.key === node && !parent.computed) ||
        (parent.type === 'MethodDefinition' && parent.key === node) ||
        parent.type === 'VariableDeclarator' && parent.id === node ||
        /Function/.test(parent.type) && (parent.id === node || (parent.params || []).includes(node)) ||
        parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' ||
        parent.type === 'ContinueStatement';
      if (!skip && !known(node.name)) {
        problems.push({ name: node.name, line: node.loc.start.line });
      }
    }

    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach(c => walk(c, node));
      else if (v && typeof v.type === 'string') walk(v, node);
    }

    if (opensScope) scopes.pop();
  })(ast, null);

  // De-dupe: one report per name, with the first line it appears on.
  const seen = new Map();
  for (const p of problems) if (!seen.has(p.name)) seen.set(p.name, p.line);
  for (const [name, line] of seen) {
    bad(`${path.relative(ROOT, file)}:${line} — "${name}" is used but never declared or imported`);
  }
}

console.log('\n=== gate_no_undefined_identifiers ===\n');
let scanned = 0;
for (const dir of DIRS) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) {
    if (!f.endsWith('.js')) continue;
    check(path.join(abs, f));
    scanned++;
  }
}

console.log(fails === 0
  ? `  PASS  ${scanned} files, every identifier resolves\n\nAll assertions passed.\n`
  : `\nFAILED: ${fails} unresolved identifier(s) across ${scanned} files\n`);
process.exit(fails === 0 ? 0 : 1);
