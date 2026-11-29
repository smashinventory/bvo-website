/* ═══════════════════════════════════════════════════════════════════════════
   sessionIdentities.js — TWO IDENTITIES, ONE SESSION, NEITHER EVICTING THE
   OTHER.

   THE BUG (OPEN_ITEMS #377). Admin and customer are separate identities but
   share one express-session record, and both sign-in routes call
   session.regenerate() for fixation protection. regenerate() wipes
   everything, so each login evicted the other:

     admin login      -> customerId, customer, AND THE CART gone
     customer sign-in -> isAdmin, adminUser gone  (straight back to the
                         admin login screen, mid-task)
     either logout    -> destroy() took both identities with it

   Four collision points, all silent. Nothing errors; you simply find
   yourself logged out of the thing you were not touching.

   WHO ACTUALLY HITS IT. Only someone holding both identities in one browser
   — in practice the owner, testing a customer flow while working in admin.
   A real customer never has an admin session, so this is a working-on-the-
   site bug rather than a customer-facing one. That is why the fix is
   proportionate rather than architectural: see the note on cookie
   separation at the foot of this file.

   WHY A MODULE RATHER THAN TWO MORE INLINE LISTS. accountController already
   carried cart / checkoutDraft / offer claim / pending bundle across its
   own regenerate, with four separate ⚠️ comments recording the four times
   something was forgotten and silently lost (the cart, then the offer
   claim, then the bundle). A fifth list maintained by hand in a second
   controller is the same trap with a new name. One list, two callers, and
   a gate that counts them.

   ⚠️ ADMIN_KEYS ARE NEVER CARRIED ACROSS A CUSTOMER SIGN-IN. This was
   tried on 2026-11-28 and backed out the same afternoon, on finding that
   SESSION_HANDOFF.md §8 already forbade it in writing.

   The argument FOR carrying it is that the flag was already in this
   session, so nothing new is granted. That argument is wrong, and the way
   it is wrong is instructive: it reasons about the SESSION and not about
   the PERSON. On a shared machine the admin signs in and walks away;
   somebody else signs in as a customer an hour later. Today that sign-in
   WIPES the stale admin flag — an accidental but real protection. Carry
   it and the second person silently becomes an admin.

   THE DIRECTIONS ARE NOT SYMMETRICAL, which is why CUSTOMER_KEYS are
   carried across an admin login and ADMIN_KEYS are not carried the other
   way. Inheriting a customer identity is not a privilege over an admin
   who already holds the browser; inheriting admin plainly is.

   So the rule for this file: a key may be carried only if holding it
   grants nothing the carrier could not already do. Anonymous state always
   qualifies. An authority flag never does.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const offerClaim    = require('../services/offerClaim');
const pendingBundle = require('../services/pendingBundle');

/* The admin identity. Both keys or neither — adminUser alone is the audit
   actor with no authority, and isAdmin alone is authority with the audit
   trail recording nobody. gate_admin_actor.js holds the shape of adminUser;
   it is a STRING and 17 call sites interpolate it straight into a DB
   column. */
const ADMIN_KEYS = ['isAdmin', 'adminUser'];

/* The customer identity. */
const CUSTOMER_KEYS = ['customerId', 'customer'];

/* Anonymous, non-identifying state that must survive ANY regenerate. Every
   entry here is a bug that already shipped once:
     cart          — signing in silently emptied it (2026-09-28)
     pendingOffer  — account created, no discount granted, nothing errored
     pendingBundle — owner's report: Save a bundle, verify, land on an empty
                     dashboard (2026-10-24)
   checkoutDraft / checkoutOld are form state, lost the same way. */
const ANON_KEYS = [
  'cart',
  'checkoutDraft',
  'checkoutOld',
  offerClaim.PENDING_KEY,
  pendingBundle.PENDING_KEY,
];

/** Snapshot the named keys that are actually present. */
function snapshot(session, keys) {
  const out = {};
  for (const k of keys) {
    if (session && session[k] !== undefined) out[k] = session[k];
  }
  return out;
}

/** Write a snapshot back onto a session. */
function restore(session, saved) {
  for (const [k, v] of Object.entries(saved || {})) {
    if (v !== undefined) session[k] = v;
  }
}

/**
 * Regenerate the session id, carrying the named keys across.
 *
 * The id ALWAYS changes — that is the fixation defence and it is not
 * optional. What survives is only what the caller names.
 *
 * ⚠️ TAKES THE SESSION, NOT req. Deliberate: it is the only reason this
 * module would otherwise need an express request, and taking the session
 * is what lets the gate EXECUTE these rules against a stub rather than
 * grep for them (Rule 14). Callers pass req.session.
 *
 * @param {object} session  req.session
 * @param {string[]} keepKeys
 * @returns {Promise<void>}
 */
async function regenerateKeeping(session, keepKeys) {
  const saved = snapshot(session, keepKeys);
  await new Promise((resolve, reject) =>
    session.regenerate(err => (err ? reject(err) : resolve()))
  );
  restore(session, saved);
}

/**
 * Sign ONE identity out without taking the other with it.
 *
 * ⚠️ NOT session.destroy() WHEN THE OTHER IDENTITY IS PRESENT. destroy()
 * was the old behaviour and it is what made logging out of admin also log
 * you out of the storefront and empty the cart. When only one identity is
 * signed in there is nothing to preserve, so the session is destroyed
 * outright — which keeps the common case byte-identical to before and
 * leaves no reusable session id behind.
 *
 * The id is regenerated in the mixed case too. Dropping the keys in place
 * would leave the logged-out identity's session id still valid and still
 * in the browser, which is the thing destroy() existed to prevent.
 *
 * @param {object} session  req.session
 * @param {'admin'|'customer'} identity  which one is signing out
 * @returns {Promise<void>}
 */
async function signOutIdentity(session, identity) {
  const dropping = identity === 'admin' ? ADMIN_KEYS : CUSTOMER_KEYS;
  const other    = identity === 'admin' ? CUSTOMER_KEYS : ADMIN_KEYS;

  const otherPresent = other.some(k => session && session[k] !== undefined);

  if (!otherPresent) {
    await new Promise(resolve => session.destroy(() => resolve()));
    return;
  }

  /* Mixed session: keep the other identity and the anonymous state, drop
     this one, and still issue a new id. */
  const keep = other.concat(ANON_KEYS).filter(k => !dropping.includes(k));

  /* ⚠️ A LOGOUT MUST ALWAYS LOG YOU OUT. regenerate() can fail — a store
     hiccup, a dropped connection — and if this rejected, the caller's
     `await` would throw, no response would be sent, and the browser would
     sit there STILL HOLDING A VALID ADMIN SESSION. "Logout appeared to
     hang" is not an acceptable way to stay signed in.

     So a failure falls back to destroying the whole session: the other
     identity and the cart are collateral, which is the old behaviour and
     a far better outcome than remaining authenticated. Never rejects. */
  try {
    await regenerateKeeping(session, keep);
  } catch (err) {
    console.error('[sessionIdentities] regenerate failed during sign-out — ' +
                  'destroying the session instead:', err && err.message);
    await new Promise(resolve => session.destroy(() => resolve()));
  }
}

module.exports = {
  ADMIN_KEYS, CUSTOMER_KEYS, ANON_KEYS,
  snapshot, restore, regenerateKeeping, signOutIdentity,
};

/* ─────────────────────────────────────────────────────────────────────────
   THE ALTERNATIVE, AND WHY NOT YET.

   The architecturally clean fix is a SECOND COOKIE: mount a separate
   express-session instance on /admin with its own cookie name and path, so
   the two identities never share a record and none of this carry logic is
   needed. That is the right end state.

   It is not what this does, because /admin is not the only path admin
   authority is read on, the CSRF middleware and the flash plumbing both sit
   on the shared session, and the whole problem is confined to one person's
   browser while they work. A cookie split is a day's careful work and a
   deploy that can lock the owner out of their own admin if the path is
   wrong; this is an afternoon and cannot.

   If admin ever becomes multi-user, or anything customer-facing starts
   depending on admin state, do the cookie split and delete this file.
   ───────────────────────────────────────────────────────────────────────── */
