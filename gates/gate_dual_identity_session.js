#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   gate_dual_identity_session.js — admin and customer must not evict each other.

   OPEN_ITEMS #377. Two identities share one express-session record and both
   sign-in routes regenerate it. A bare regenerate() wipes everything, so each
   login used to throw the other out — and took the CART with it.

   THIS GATE EXECUTES THE BEHAVIOUR, IT DOES NOT GREP FOR IT (Rule 14).
   A text check would pass on code that imports the module and then does the
   wrong thing with it, which is exactly the failure that keeps happening on
   this project. So the rules are run against a stub session that honours the
   real express-session contract: regenerate() empties the object and changes
   the id, destroy() empties it and marks it gone.

   ⚠️ NOT gate_session_identity.js (SINGULAR), WHICH IS A DIFFERENT GATE.
   That one is about analytics: express-session minting a fresh id for every
   cookieless crawler request, which once reported 15,463 sessions in a week
   GA4 counted 389. Same two words, unrelated defect. This file was briefly
   named gate_session_identities.js and renamed on sight — one character
   between two gates is how the wrong one gets run and the wrong one gets
   edited.

   RUNS WITHOUT DB_PASS. sessionIdentities requires offerClaim and
   pendingBundle only for their PENDING_KEY constants, and both of those
   defer their database handle behind a function for this reason. If that
   ever stops being true this gate dies at require time, which is itself the
   warning (see OPEN_ITEMS #407 for the gate that already has that problem).
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const path = require('path');
const S = require(path.join(__dirname, '..', 'src', 'utils', 'sessionIdentities'));

let failures = 0;
const pass = (m) => console.log(`  PASS  ${m}`);
const fail = (m, why) => { failures++; console.error(`  FAIL  ${m}`); if (why) console.error(`          ${why}`); };
const t = (name, cond, why) => (cond ? pass(name) : fail(name, why));

/** A stub with express-session's actual semantics, not a convenient one. */
function mkSession(initial) {
  let id = 'sid-0', n = 0, destroyed = false;
  const wipe = () => {
    for (const k of Object.keys(sess)) {
      if (k !== 'regenerate' && k !== 'destroy') delete sess[k];
    }
  };
  const sess = Object.assign({}, initial, {
    regenerate(cb) { wipe(); id = `sid-${++n}`; cb(null); },
    destroy(cb)    { wipe(); destroyed = true; cb(null); },
  });
  return { sess, sid: () => id, destroyed: () => destroyed };
}

const both = () => ({
  isAdmin: true, adminUser: 'sam',
  customerId: 42, customer: { id: 42 },
  cart: [{ sku: 'X' }],
});

(async () => {
  console.log('\n1. KEY LISTS');
  t('ADMIN_KEYS carries both the flag and the audit actor',
    S.ADMIN_KEYS.includes('isAdmin') && S.ADMIN_KEYS.includes('adminUser'),
    'isAdmin alone is authority with no audit trail; adminUser alone is an ' +
    'actor with no authority. Both or neither.');
  t('CUSTOMER_KEYS carries customerId',
    S.CUSTOMER_KEYS.includes('customerId'));
  t('ANON_KEYS carries the cart',
    S.ANON_KEYS.includes('cart'),
    'Dropping the cart from this list is the original 2026-09-28 bug: ' +
    'signing in silently empties the basket.');
  t('ANON_KEYS carries the pending offer claim and bundle',
    S.ANON_KEYS.includes('pendingOfferClaim') && S.ANON_KEYS.includes('pendingBundle'),
    'Both have already shipped as silent losses once. Neither errors when ' +
    'dropped — the account is created and the thing is simply gone.');
  t('no key appears in more than one list',
    new Set([...S.ADMIN_KEYS, ...S.CUSTOMER_KEYS, ...S.ANON_KEYS]).size ===
      (S.ADMIN_KEYS.length + S.CUSTOMER_KEYS.length + S.ANON_KEYS.length),
    'An overlapping key would be dropped by one rule and kept by another, ' +
    'and which wins would depend on array order.');

  console.log('\n2. CUSTOMER SIGN-IN MUST *NOT* CARRY ADMIN');
  {
    /* The inverse of what this section first asserted. Carrying isAdmin
       here was built on 2026-11-28 and backed out on finding that
       SESSION_HANDOFF.md §8 forbade it: on a shared machine the second
       person to sign in would inherit the first person's admin. The
       regenerate that wipes it is a protection, not only a nuisance. */
    const src = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'src', 'controllers', 'accountController.js'), 'utf8');
    const call = (src.match(/regenerateKeeping\(req\.session, \[[\s\S]{0,200}?\]\)/) || [''])[0];
    t('establishSession does not carry ADMIN_KEYS',
      call.length > 0 && !/ADMIN_KEYS/.test(call),
      'Signing in as a customer must still clear a stale admin flag. See ' +
      'SESSION_HANDOFF.md \u00a78 and the header of sessionIdentities.js.');
    t('establishSession does carry the anonymous state',
      /ANON_KEYS/.test(call),
      'The cart, the offer claim and the pending bundle must survive, or ' +
      'this reintroduces three bugs that have each already shipped once.');

    const r = mkSession(both()); const before = r.sid();
    await S.regenerateKeeping(r.sess, [...S.ANON_KEYS]);
    t('admin is cleared by a customer sign-in', r.sess.isAdmin === undefined);
    t('the cart survives', JSON.stringify(r.sess.cart) === JSON.stringify([{ sku: 'X' }]));
    t('the session id STILL rotates', r.sid() !== before,
      'Carrying state must never cost the fixation defence. If the id stops ' +
      'changing this is no longer a regenerate, it is a no-op.');
  }

  console.log('\n3. ADMIN LOGIN MUST NOT EVICT THE CUSTOMER OR THE CART');
  {
    const r = mkSession(both()); const before = r.sid();
    await S.regenerateKeeping(r.sess, [...S.ANON_KEYS, ...S.CUSTOMER_KEYS]);
    r.sess.isAdmin = true;
    t('customerId survives', r.sess.customerId === 42);
    t('the cart survives',   Array.isArray(r.sess.cart));
    t('the session id STILL rotates', r.sid() !== before);
  }

  console.log('\n4. SIGNING OUT ONE IDENTITY LEAVES THE OTHER');
  {
    const r = mkSession(both()); const before = r.sid();
    await S.signOutIdentity(r.sess, 'admin');
    t('admin logout drops isAdmin',    r.sess.isAdmin === undefined);
    t('admin logout drops adminUser',  r.sess.adminUser === undefined);
    t('admin logout keeps customerId', r.sess.customerId === 42);
    t('admin logout keeps the cart',   Array.isArray(r.sess.cart));
    t('admin logout rotates the id',   r.sid() !== before,
      'The logged-out identity’s session id must not remain valid. ' +
      'Dropping keys in place would leave it reusable.');
    t('admin logout does not destroy a shared session', !r.destroyed());
  }
  {
    const r = mkSession(both());
    await S.signOutIdentity(r.sess, 'customer');
    t('customer logout drops customerId', r.sess.customerId === undefined);
    t('customer logout drops customer',   r.sess.customer === undefined);
    t('customer logout keeps isAdmin',    r.sess.isAdmin === true);
    t('customer logout does not destroy a shared session', !r.destroyed());
  }

  console.log('\n5. THE LONE CASE STAYS EXACTLY AS IT WAS');
  {
    const r = mkSession({ isAdmin: true, adminUser: 'sam', cart: [{ sku: 'X' }] });
    await S.signOutIdentity(r.sess, 'admin');
    t('admin-only logout destroys the session', r.destroyed(),
      'With nothing to preserve the old behaviour is the right one, and it ' +
      'leaves no session id behind at all.');
    t('admin-only logout leaves nothing behind',
      r.sess.isAdmin === undefined && r.sess.cart === undefined);
  }
  {
    const r = mkSession({ customerId: 42, customer: { id: 42 } });
    await S.signOutIdentity(r.sess, 'customer');
    t('customer-only logout destroys the session', r.destroyed());
  }

  console.log('\n6. A FAILING SIGN-OUT STILL SIGNS YOU OUT');
  {
    /* regenerate() throws. If signOutIdentity propagated that, the route's
       await would reject, no response would be sent, and the browser would
       sit there still holding a valid admin session. */
    let id = 'sid-0', destroyed = false;
    const sess = Object.assign(both(), {
      regenerate(cb) { cb(new Error('store unavailable')); },
      destroy(cb) {
        for (const k of Object.keys(sess)) {
          if (k !== 'regenerate' && k !== 'destroy') delete sess[k];
        }
        destroyed = true; cb(null);
      },
    });
    let threw = false;
    try { await S.signOutIdentity(sess, 'admin'); } catch (e) { threw = true; }
    t('a failing regenerate does not reject out of sign-out', !threw,
      'The route awaits this. A rejection means no response and a browser ' +
      'still holding a live admin session.');
    t('a failing regenerate falls back to destroy', destroyed,
      'Losing the other identity and the cart is collateral. Staying ' +
      'authenticated after pressing Log out is not.');
    t('nothing survives the fallback', sess.isAdmin === undefined && sess.customerId === undefined);
    void id;
  }

  console.log('\n7. NO PRIVILEGE CAN BE INVENTED');
  {
    /* THE THREAT THIS GATE FIRST GOT WRONG. The original check here asked
       whether an ANONYMOUS session could acquire admin through the carry.
       It cannot, and that is not the risk. The risk is a STALE admin
       session plus a DIFFERENT PERSON: shared machine, admin walks away,
       someone else signs in as a customer. Reasoning about the session
       rather than the person is what made carrying isAdmin look safe. */
    const r = mkSession({ isAdmin: true, adminUser: 'sam', cart: [{ sku: 'X' }] });
    await S.regenerateKeeping(r.sess, [...S.ANON_KEYS]);
    r.sess.customerId = 77;
    t('a later customer sign-in does not inherit a stale admin flag',
      r.sess.isAdmin === undefined && r.sess.adminUser === undefined,
      'Shared machine. If this passes, the second person to use the browser ' +
      'is an administrator and nothing told them or anyone else.');
  }

  console.log('');
  if (failures) {
    console.error(`gate_dual_identity_session: ${failures} failure(s)`);
    process.exit(1);
  }
  console.log('gate_dual_identity_session: all checks passed');
  process.exit(0);
})().catch((err) => {
  console.error(`\ngate_dual_identity_session: threw — ${err && err.message}`);
  process.exit(1);
});
