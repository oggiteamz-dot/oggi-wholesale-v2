// OGGI Wholesale v2 — real authentication (Batch 14)
//
// Replaces the Batch 0 dev-mode stub ("pick any role, no password") with
// real credentialed login for all four roles. The file path and the
// `devAuth` export name are UNCHANGED on purpose -- Batch 0's own comment
// said "Batch 14 can swap the implementation without rewriting every call
// site", and that is exactly what this file does. Every one of the ~15+
// call sites across the app that do `const session = devAuth.getSession();`
// keeps working untouched. Session shape is also unchanged:
// { role, wid, wholesalerName, actorId, actorLabel, ...extras }.
//
// Two tiers, mirroring v1's already-proven pattern (full rationale in
// migrations/022_v2_auth_schema.sql's header comment):
//   owner / wholesaler -> real Supabase Auth (email+password, a real JWT
//     session, persisted by the Supabase client itself -- see
//     supabase-client.js's `storageKey: "oggi-v2-auth"`).
//   sales / buyer      -> lightweight v2_portal_accounts credentials,
//     verified server-side by the throttled v2_sales_login/v2_buyer_login
//     RPCs, cached client-side in the SAME localStorage key this app has
//     used since Batch 0 -- only now the row only ever gets written after
//     a real bcrypt password check succeeds, not freely chosen.
//
// getSession() MUST stay synchronous -- every existing call site expects
// that. The one async step (resolving whichever session currently exists)
// happens exactly once, in bootstrap(), which app.js now awaits before its
// first render. After that, getSession() just returns an in-memory cache.

import { supabase } from "./supabase-client.js";
import { resumeDeskSession, clearDeskSession } from "../data/staff-auth.js";

const STORAGE_KEY = "oggi-v2-dev-session"; // unchanged since Batch 0
// Block 7 widened this by two. The store-staff tier (migrations 132/133) lives
// in its OWN table for reasons written out at length in js/data/staff-auth.js --
// but to the app shell a signed-in person has a role, and for a desk that role
// IS the desk. So the router, the nav and the topbar need no special case.
const ROLES = ["owner", "wholesaler", "sales", "buyer", "warehouse", "finance"];
/** Chat 3 (migration 143): while a salesperson orders FOR a shop, their own
 *  session waits here and the app runs as that shop's buyer session. */
const ACTING_KEY = "v2:acting-rep";
/** The two that are store STAFF rather than owner/wholesaler or buyer/sales.
 *  A separate list rather than a scattered `=== "warehouse" || === "finance"`,
 *  so a third desk is one edit. */
export const DESK_ROLES = ["warehouse", "finance"];

let cachedSession = null;
let bootstrapped = false;

function readLocalSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !ROLES.includes(parsed.role)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function writeLocalSession(session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}
function clearLocalSession() {
  localStorage.removeItem(STORAGE_KEY);
}

// ---------------------------------------------------------------------------------------------------------------------
// Desk #944 (18 Dec 2026): THE SHOP CLOSED BY ITSELF WHILE HE VIEWED IT AS A BUYER. Three causes, all here:
//   1. the "I am previewing" mark lived in sessionStorage, which the phone throws away with the tab;
//   2. coming back to the app makes the sign-in library say SIGNED_IN again, and the listener below answered by putting
//      the wholesaler's own session over the preview — so the next screen was the closed shop;
//   3. on a weak connection his own sign-in was "not ready" for a moment, and that DELETED the preview.
// Now the borrowed session is the mark. It stays until "Back to my back end" or a real sign-out, in every tab.
const OWN_SIGN_IN = "oggi-v2-auth";       // where supabase-client.js keeps the wholesaler's own sign-in
const PROFILE_KEY = "v2:own-profile";     // the last profile read, for a moment when it cannot be read again

/** The id of the wholesaler signed in on this phone, even while that sign-in cannot be refreshed. "" = signed out. */
function ownId() {
  try { return JSON.parse(localStorage.getItem(OWN_SIGN_IN) || "null")?.user?.id || ""; } catch { return ""; }
}
/** The saved "View as buyer" session, if it belongs to whoever is signed in here. */
function previewSession() {
  const l = readLocalSession();
  return l?.preview && l.role === "buyer" && ownId() && (!l.previewOf || l.previewOf === ownId()) ? l : null;
}
/** He typed or opened an address of his back end: that tab is the back end, and the preview waits where it was. */
const atBackEnd = () => /^#\/(wholesaler|owner)(\/|$)/.test(window.location.hash || "");
function keepProfile(p) { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* private mode */ } return p; }
function keptProfile(id) {
  try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null"); return p && id && p.actorId === id && ["owner", "wholesaler"].includes(p.role) ? p : null; } catch { return null; }
}

/** Builds the app session object for an owner/wholesaler from their
 * v2_user_profiles row. Returns null if there's a real Supabase Auth
 * user but no profile yet (signed up but hasn't redeemed an invite, or
 * mid-signup with email confirmation pending) -- the login screen
 * handles that case by offering the "redeem an invite" step next,
 * rather than treating it as a usable app session. */
async function loadOwnerWholesalerProfile(authUser) {
  const { data, error } = await supabase
    .from("v2_user_profiles")
    .select("role, wid, wholesaler_name, actor_label")
    .eq("id", authUser.id)
    .maybeSingle();
  if (error) return keptProfile(authUser.id);   // Desk #944: could not be read is not "has no profile"
  if (!data) return null;
  return keepProfile({
    role: data.role,
    wid: data.wid || null,
    wholesalerName: data.wholesaler_name || null,
    actorId: authUser.id,
    actorLabel: data.actor_label || (data.role === "owner" ? "Owner" : "Wholesaler"),
    authUserId: authUser.id,
  });
}

async function resolveSession() {
  const { data } = await supabase.auth.getSession();
  const authUser = data?.session?.user;
  if (authUser) {
    // Desk #828: a wholesaler looking at his own store as a buyer ("See my store") stays in it, in this tab, until he
    // taps "Back to my back end" (js/components/r164-switch.js). His own sign-in is untouched underneath.
    // Desk #944: and in every other tab, after a reload and after the phone closed the app.
    if (!atBackEnd()) { const l0 = previewSession(); if (l0) return l0; }
    const profile = await loadOwnerWholesalerProfile(authUser);
    if (profile) return profile;
    // Signed in (real Supabase Auth identity exists) but no role yet --
    // not a usable app session. login.js checks for this shape
    // (role === null && pendingAuthUser) to jump straight to the
    // "redeem your invite code" step instead of the sign-in form.
    return { role: null, pendingAuthUser: authUser };
  }
  // Desk #944: no session, but a sign-in is still saved on the phone: it could not be refreshed just now (weak
  // connection). That is not signed out. The library removes the saved sign-in itself when it is really over.
  if (ownId()) {
    const waiting = (!atBackEnd() && previewSession()) || keptProfile(ownId());
    if (waiting) return waiting;
  }
  let local = readLocalSession();
  // Desk #942: "View as buyer" borrows a buyer session inside the wholesaler's own sign-in. Without that sign-in it is
  // nothing: signing out must never leave a store open on the phone.
  if (local?.preview) { clearLocalSession(); local = null; }
  if (local && (local.role === "buyer" || local.role === "sales")) return local;

  // A desk keeps its session under its own key, and is RE-VALIDATED against the
  // server on every load rather than trusted from localStorage -- a suspended
  // picker must stop working at the next page load, not whenever a cached
  // session happens to lapse. resumeDeskSession returns null for suspended,
  // deleted, closed-store and hand-edited values, and returns what it had on a
  // network error (a dropped wifi is not a revocation).
  const desk = await resumeDeskSession();
  if (desk && DESK_ROLES.includes(desk.role)) return desk;

  return null;
}

export const devAuth = {
  ROLES,

  /** Must be awaited exactly once, before the app's first render (see
   * app.js). Resolves whichever session -- if any -- is currently valid,
   * and also registers a background listener that keeps the cache
   * accurate across token refreshes. Deliberately does NOT trigger a
   * re-render on every auth event (a silent hourly token refresh
   * shouldn't blow away whatever the wholesaler is in the middle of
   * doing) -- callers that change the session (signIn/redeemInvite/
   * loginBuyer/loginSales/logout) are responsible for their own explicit
   * navigation afterward, exactly like the pre-Batch-14 login flow. */
  async bootstrap() {
    cachedSession = await resolveSession();
    bootstrapped = true;
    supabase.auth.onAuthStateChange(async (event, authSession) => {
      if (event === "TOKEN_REFRESHED") return; // cache is still correct, nothing to redo
      const authUser = authSession?.user;
      if (cachedSession?.preview) {   // Desk #944: looking as a buyer. Only a real sign-out ends it.
        if (event === "SIGNED_OUT") { clearLocalSession(); cachedSession = null; }
        return;
      }
      // Desk #944: SIGNED_IN is said again every time the app comes back to the front. Same person: nothing to redo —
      // and asking the database from inside this listener while the library holds its lock could hang every screen.
      if (authUser && cachedSession?.authUserId === authUser.id) return;
      if (event === "SIGNED_OUT") { try { localStorage.removeItem(PROFILE_KEY); } catch { /* private mode */ } }
      if (authUser) {
        const profile = await loadOwnerWholesalerProfile(authUser);
        cachedSession = profile || { role: null, pendingAuthUser: authUser };
      } else if (!readLocalSession()) {
        cachedSession = null;
      }
    });
    return cachedSession;
  },

  isBootstrapped() {
    return bootstrapped;
  },

  /** Adopt a session that was established by another module.
   *
   * ⚠️ WHY THIS EXISTS — a shipped bug, found 18 Sep 2026.
   * The two desks (warehouse, finance) sign in through js/data/staff-auth.js,
   * which is deliberately its OWN tier with its own table and its own storage
   * key. It wrote that key and handed the session to login.js, which passed it
   * to onLoggedIn... which is `() => mountShell()` in app.js — a callback that
   * takes no argument. mountShell() then asked getSession(), which returns this
   * module's cache, which staff-auth had no way to write. It was still null.
   *
   * So: v2_staff_login returned ok, the desk session was in localStorage, and
   * the person was rendered the sign-in form again. Both desks were completely
   * unreachable in production, and nobody had noticed because v2_staff_accounts
   * had ZERO rows — the feature had never once been signed into.
   *
   * The alternative fix was to re-run bootstrap(), which would resolve the desk
   * session correctly but also register a SECOND onAuthStateChange listener
   * every time anyone logs in. One cache, one writer, no listener leak. */
  adoptSession(session) {
    if (!session || !ROLES.includes(session.role)) return false;
    cachedSession = session;
    bootstrapped = true;
    return true;
  },

  /** Synchronous, unchanged contract. Returns null until bootstrap() has
   * resolved once (app.js guarantees that happens before the first
   * mountShell() call, so no existing call site ever observes the
   * pre-bootstrap "always null" state). */
  getSession() {
    return cachedSession;
  },

  isLoggedIn() {
    return !!cachedSession && !!cachedSession.role;
  },

  // ---- Owner / wholesaler: real Supabase Auth ----

  async signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: error.message };
    const profile = await loadOwnerWholesalerProfile(data.user);
    cachedSession = profile || { role: null, pendingAuthUser: data.user };
    return { ok: true, needsInvite: !profile };
  },

  async signUp(email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { ok: false, error: error.message };
    if (!data.session) {
      // Email confirmation is required by this project's Auth settings
      // (the honest, secure default) -- no session exists yet, so there
      // is nothing to cache. The caller tells the user to check email
      // and come back to sign in once confirmed.
      return { ok: true, needsEmailConfirmation: true };
    }
    cachedSession = { role: null, pendingAuthUser: data.user };
    return { ok: true, needsInvite: true };
  },

  async redeemInvite(code, actorLabel) {
    const { data, error } = await supabase.rpc("v2_redeem_invite", { p_code: code, p_actor_label: actorLabel });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];
    if (!row?.ok) return { ok: false, error: row?.msg || "Could not redeem invite" };
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData?.session?.user) {
      cachedSession = await loadOwnerWholesalerProfile(sessData.session.user);
    }
    return { ok: true };
  },

  /** Owner only. Returns the raw invite code once -- there is nowhere
   * else to retrieve it after this call returns. */
  async createInvite(role, wid, wholesalerName) {
    const { data, error } = await supabase.rpc("v2_create_invite", {
      p_role: role, p_wid: wid || null, p_wholesaler_name: wholesalerName || null, p_expires_in_days: 14,
    });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];
    return row?.ok ? { ok: true, code: row.code } : { ok: false, error: row?.msg || "Could not create invite" };
  },

  // ---- Buyer / sales: v2_portal_accounts ----

  async loginBuyer(wid, username, password) {
    const { data, error } = await supabase.rpc("v2_buyer_login", { p_wid: wid, p_user: username, p_pass: password });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];

    // BANNED (migration 059). The server only ever returns this when the
    // password was CORRECT -- a wrong password still comes back as the
    // same generic failure below, so this cannot be used to find out
    // which usernames exist.
    //
    // The message names the wholesaler on purpose. Hadi, 20 Aug 2026:
    // "we'll just say the name of the company has banned you from all of
    // their catalogs." A blank refusal here would send the person to
    // OGGI support for something only their wholesaler can undo.
    if (row?.status === "banned") {
      return {
        ok: false,
        banned: true,
        error: `${row.banned_by_name || "This wholesaler"} has banned you from their shop. Contact them directly if you think this is a mistake.`,
      };
    }

    if (!row?.ok) return { ok: false, error: "Incorrect username or password (or this account is temporarily locked after repeated failed attempts -- try again in 15 minutes)" };
    const session = {
      role: "buyer", wid: row.wid, wholesalerName: row.wholesaler_name,
      actorId: row.account_id, actorLabel: row.actor_label,
      accountId: row.account_id, clientId: row.client_id,
      shopName: row.shop_name, discountPct: row.discount_pct,
    };
    writeLocalSession(session);
    cachedSession = session;
    return { ok: true };
  },

  /** Adopt an already-verified buyer session written by another door.
   *
   *  ADDED 30 Aug 2026 for the marketplace login (ID-03). js/data/marketplace.js
   *  signs a person in to OGGI and then resolves ONE store server-side through
   *  v2_session_account, which re-checks the membership. What comes back is the
   *  same account id and client id v2_buyer_login would have returned, so the
   *  only thing left to do is write it into the same place, in the same shape,
   *  under the same key this app has used since Batch 0.
   *
   *  ⚠️ THIS PERFORMS NO CHECK OF ITS OWN, AND MUST NOT BE CALLED WITH
   *  ANYTHING A USER SUPPLIED. It is a setter, not a login. The verification
   *  lives in the database — v2_session_person proves the session token, and
   *  v2_session_account proves the membership — and duplicating a weaker copy
   *  of that check here would create a second, softer authority that could
   *  drift out of agreement with the real one. The only two callers are
   *  enterStore() and resumeStore(), both of which pass through the RPC first.
   *
   *  Deliberately kept OUT of loginBuyer: that function still does its own
   *  bcrypt round trip and is untouched, so the per-store door works exactly as
   *  it did yesterday (GP-02). */
  adoptBuyerSession(session) {
    if (!session || session.role !== "buyer" || !session.accountId) return false;
    writeLocalSession(session);
    cachedSession = session;
    return true;
  },

  /** Desk #963: somebody signed in here as a customer or a salesperson. ONE person per phone: the wholesaler whose sign-in
   *  was still saved on it is signed out first. On 18 Dec a customer signed up on the owner's phone, the page reloaded, and
   *  the owner's saved sign-in won — so the customer stood in the wholesaler's back end. */
  async openPortalAccount(session) {
    if (!session || !["buyer", "sales"].includes(session.role) || !session.accountId) return false;
    if (ownId()) { try { await supabase.auth.signOut({ scope: "local" }); } catch { /* gone from this phone below */ } }
    try { localStorage.removeItem(OWN_SIGN_IN); localStorage.removeItem(PROFILE_KEY); localStorage.removeItem(ACTING_KEY); } catch { /* private mode */ }
    clearDeskSession();
    writeLocalSession(session);
    cachedSession = session;
    return true;
  },

  /** Desk #963: the store owner signed in here, so a customer or salesperson session left on this phone is over. */
  forgetPortal() { clearLocalSession(); try { localStorage.removeItem(ACTING_KEY); } catch { /* private mode */ } },

  /** Desk #942: the end of "View as buyer". Only ever drops the borrowed session. */
  dropPreview() { if (readLocalSession()?.preview) clearLocalSession(); },

  /** Desk #944: is this tab looking at the wholesaler's own store as a buyer? */
  isPreview() { return !!cachedSession?.preview; },

  async loginSales(username, password) {
    const { data, error } = await supabase.rpc("v2_sales_login", { p_user: username, p_pass: password });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];
    if (!row?.ok) return { ok: false, error: "Incorrect username or password (or this account is temporarily locked after repeated failed attempts -- try again in 15 minutes)" };
    const session = {
      role: "sales", wid: row.wid, wholesalerName: row.wholesaler_name,
      actorId: row.account_id, actorLabel: row.actor_label, accountId: row.account_id,
    };
    writeLocalSession(session);
    cachedSession = session;
    return { ok: true };
  },

  /** Owner or the owning wholesaler only. Returns the generated
   * temp_password once, same one-time-reveal pattern as invites. */
  async createPortalAccount({ role, wid, username, password, clientId, actorLabel }) {
    const { data, error } = await supabase.rpc("v2_create_portal_account", {
      p_role: role, p_wid: wid, p_username: username, p_password: password,
      p_client_id: clientId || null, p_actor_label: actorLabel || null,
    });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];
    return row?.ok ? { ok: true, accountId: row.account_id } : { ok: false, error: row?.msg || "Could not create account" };
  },

  /** Anyone, no session required -- the public "request buyer access"
   * form. Always lands as status='pending'; a wholesaler/owner approves
   * it later via js/data/owner.js's approveSignupRequest. */
  async requestBuyerAccess(wid, buyerName, location, volume, sells, phone) {
    const { data, error } = await supabase.rpc("v2_submit_signup_request", {
      p_wid: wid, p_buyer_name: buyerName, p_location: location, p_volume: volume, p_sells: sells,
      // Migration 108: REQUIRED, and validated server-side through the same
      // normaliser the rest of the schema uses. A request with no way to answer
      // it is not a request.
      p_phone: phone || null,
    });
    if (error) return { ok: false, error: error.message };
    const row = data?.[0];
    return row?.ok ? { ok: true } : { ok: false, error: row?.msg || "Could not submit request" };
  },

  // ---- Chat 3 (143): a salesperson ordering FOR a shop ----------------------
  //
  // Hadi, Recording 163: "the salesperson can place an order for a customer."
  // The rep walks the SAME store the customer walks — same catalogues, same
  // prices, same pack rules — because the session they carry while doing it is
  // the shop's buyer session, handed back by v2_sales_act_as after it re-checked
  // the rep. Their own session waits under ACTING_KEY, and the order goes in
  // through v2_sales_submit_order (js/data/cart.js), which re-checks the rep
  // again and stamps "placed by". Nothing here grants anything: it only decides
  // which session the screens read.
  startActingFor(shop) {
    const rep = cachedSession;
    if (!rep || rep.role !== "sales" || !shop?.account_id) return false;
    try { localStorage.setItem(ACTING_KEY, JSON.stringify(rep)); } catch { return false; }
    const session = {
      role: "buyer", wid: shop.wid, wholesalerName: shop.wholesaler_name,
      actorId: shop.account_id, actorLabel: shop.actor_label,
      accountId: shop.account_id, clientId: shop.client_id,
      shopName: shop.shop_name, discountPct: shop.discount_pct,
      actingRep: { accountId: rep.accountId, actorLabel: rep.actorLabel },
    };
    writeLocalSession(session);
    cachedSession = session;
    return true;
  },

  /** Back to the salesperson's own session. Returns it, or null. */
  stopActing() {
    let rep = null;
    try { rep = JSON.parse(localStorage.getItem(ACTING_KEY) || "null"); } catch { rep = null; }
    try { localStorage.removeItem(ACTING_KEY); } catch { /* private mode */ }
    if (!rep || rep.role !== "sales") return null;
    writeLocalSession(rep);
    cachedSession = rep;
    return rep;
  },

  /** { accountId, actorLabel } of the salesperson ordering for this shop, or null. */
  actingRep() {
    return cachedSession?.actingRep || null;
  },

  async logout() {
    // Synchronous parts first, so a fire-and-forget call (topbar.js
    // doesn't await this) still leaves getSession() correct immediately
    // -- the actual network sign-out call trails behind harmlessly.
    const wasOwnerWholesaler = cachedSession?.role === "owner" || cachedSession?.role === "wholesaler";
    // Desk #944: signing out of a preview ends the preview and lands in his own back end, as it did before.
    try { localStorage.removeItem(PROFILE_KEY); } catch { /* private mode */ }
    clearLocalSession();
    try { localStorage.removeItem(ACTING_KEY); } catch { /* private mode */ }   // 143
    // Block 7: a desk lives under a different key, so clearing the old one
    // would have left a picker signed in after pressing sign out.
    clearDeskSession();
    cachedSession = null;

    // ID-02, 30 Aug 2026. A marketplace session must be REVOKED SERVER-SIDE on
    // sign-out, not merely forgotten by this device. Clearing localStorage
    // leaves a token that is still valid for the rest of its 30 days, which is
    // exactly the thing the session table was added to stop -- "I logged out"
    // has to mean the token is dead, not that this browser stopped presenting
    // it.
    //
    // Imported lazily so dev-auth keeps no import of a module that imports it
    // back. The import is inside the try because a failure here must never stop
    // the local session from being cleared: signing out locally is the part the
    // person can see.
    try {
      const { marketplaceLogout } = await import("../data/marketplace.js");
      await marketplaceLogout();
    } catch { /* the local session is already gone, which is the visible half */ }

    if (wasOwnerWholesaler) await supabase.auth.signOut();
  },
};
