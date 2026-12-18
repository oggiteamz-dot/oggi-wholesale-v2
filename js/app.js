// OGGI Wholesale v2 — app entry point
// Wires dev-auth -> router -> role-scoped views -> shell chrome (topbar/nav).
// No build step: this is loaded directly as <script type="module"> from
// index.html. Keep this file thin — it should only ever compose the pieces
// in js/lib, js/components, js/views, never contain view logic itself.

import { devAuth } from "./lib/dev-auth.js";
import { router } from "./lib/router.js";
import { renderTopbar } from "./components/topbar.js";
import { renderSidenav } from "./components/sidenav.js";
import { renderBottomNav } from "./components/bottomnav.js";
import { renderLogin } from "./views/login.js";
import { registerOwnerRoutes } from "./views/owner.js";
import { registerWholesalerRoutes } from "./views/wholesaler.js";
import { registerSalespersonRoutes } from "./views/salesperson.js";
import { registerSalesAppRoutes, renderActingBanner } from "./views/sales-app.js";   // 143
import { redirectFor } from "./lib/role-guard.js";   // 143
import { registerBuyerRoutes } from "./views/buyer.js";
import { registerMobileOpsRoutes } from "./views/mobile-ops.js";
import { registerImportRoutes } from "./views/import-catalog.js";
import { registerIntegrationsRoutes } from "./views/integrations.js";
import { registerWarehouseRoutes } from "./views/warehouse.js";
import { registerFinanceRoutes } from "./views/finance.js";

import { registerPublicRoutes, isPublicPath } from "./views/public-order.js";
import { registerArchivedRoutes } from "./views/archived.js";
import { registerPhotoRequestRoutes } from "./views/photo-requests.js";
import { deskInView } from "./views/desk-in.js";   // 148 (Chat 8): Desk -> store, already signed in
import { tryDemoView } from "./views/try-demo.js"; // 151: #/try/<wid> — a demo store as its buyer, no password
// 142 (Chat 2, Desk #778): store access & customer accounts, in Arabic and English.
import {
  isStoreAccessPublicPath, registerStoreAccessPublicRoutes, registerStoreAccessRoutes,
  bilingualise, enforcePasswordChoice,
} from "./views/store-access.js";
import { joinView } from "./views/join.js";
import { inviteView } from "./views/public-order.js";
// 146 (Chat 6, Desk #778): storefronts — #/shop/<slug>, and the wholesaler's Storefronts screen.
import { isStorefrontPath, registerStorefrontPublicRoutes, registerStorefrontRoutes } from "./views/storefronts.js";
// 149 (Chat 9, Desk #778): WhatsApp — send photos, broadcast, set up (#/wholesaler/whatsapp…).
import { registerWhatsappRoutes } from "./views/whatsapp.js";
import { registerPlanRoutes } from "./views/plans.js";   // 150 (Chat 10): #/owner/plans, #/wholesaler/plan
import { bilingualShell } from "./lib/shell-i18n.js";   // Chat 10: Arabic for the older screens
import { storefrontByHost } from "./data/storefronts.js";
import { isAccessLinkPath, registerAccessLinkRoutes } from "./views/access-links.js";   // Desk #963: a link per role, a personal sign-in link
import "./lib/pics.js";   // Desk #944: a small picture that is not made yet shows the original
import { watchConnection } from "./components/connection-bar.js";   // Desk #944: a dropped read says so

const root = document.getElementById("app-root");
watchConnection();

// Desk #937 (18 Dec): a public page (a shop, an order link) opens bare, with only its own addresses known. Press Back
// from it to one of your own screens in the same tab and that screen was "Page not found" until a refresh. So refresh.
// Only when the new address is not itself public: that one would come straight back here, for ever.
// Desk #942 (18 Dec, "the client sign-up link isn't available"): and a public page only knows its OWN kind of address.
// "Sign up" on a shop goes to /s/…, which is public too but belongs to the sign-up pages — so it said "Page not found"
// until a refresh. Going from one kind to another refreshes as well; the new page then knows that address.
const publicKind = (p) => (isAccessLinkPath(p) ? "person" : isStoreAccessPublicPath(p) ? "access" : isStorefrontPath(p) ? "shop" : isPublicPath(p) ? "link" : "");
let mountedPublicKind = "";
function leftThePublicPage(o) {
  const p = router.currentPath();
  if (publicKind(p) !== mountedPublicKind) { window.location.reload(); return; }
  if (!isAccessLinkPath(p) && !isStoreAccessPublicPath(p) && !isStorefrontPath(p) && !isPublicPath(p)) { window.location.reload(); return; }
  o.innerHTML = `<div class="empty-state card"><h4>Page not found</h4><p>That link doesn't exist.</p></div>`;
}

function mountShell(established) {
  // `established` is a session handed over by a login flow that has just
  // succeeded. It wins over the cache for exactly one render, because a tier
  // that keeps its own session (the two desks) may have established one that
  // devAuth's cache does not yet know about. Everything after this render
  // reads devAuth.getSession() as before — adoptSession() has made them agree.
  const session = established || devAuth.getSession();
  root.innerHTML = "";

  // ---------------------------------------------------------------------
  // PUBLIC LINKS, BEFORE THE LOGIN GATE.            Batch N step 4, 28 Aug
  // ---------------------------------------------------------------------
  // This block also fixes a bug that had been live since share links
  // shipped on 19 August, and that nothing had caught.
  //
  // The early return below renders the login screen and RETURNS -- before a
  // single route is registered. registerBuyerRoutes(), which owns
  // /c/:token, is called further down and was therefore never reached for
  // anyone without a session. So the catalogue share link -- the ENTIRE
  // delivery mechanism for a catalogue, and the reason 056 exists -- opened
  // to nothing for exactly the person it was built for: someone who has not
  // signed in. Every `login_required`, `not_found` and public-catalogue
  // branch inside catalogLinkView was unreachable code.
  //
  // An order link has the same requirement and a wider audience still: a
  // warehouse, a driver, an accountant. None of them have accounts and none
  // of them should be shown a sign-in form.
  //
  // So a public path renders in a BARE outlet: no topbar, no sidebar, no
  // bottom navigation, no cart badge. Whoever opened this is not a user of
  // this product and should not be handed its furniture.
  const path = router.currentPath();

  // 148 (Chat 8, Desk #778): the Desk sent this person with a one-time code. It is
  // traded for the store's own session before anything else is drawn (desk-in.js).
  if (path.startsWith("/desk-in/")) { deskInView(root, path.slice("/desk-in/".length)); return; }
  // 151 (12 Dec): a DEMO store opened as its buyer with no password (try-demo.js); real stores keep their sign-in.
  if (path.startsWith("/try/")) { tryDemoView(root, path.slice("/try/".length), (s) => mountShell(s)); return; }

  // 142 (Chat 2): the store's own sign-up page, its products before approval,
  // and "waiting for approval". No session needed, like every public page.
  router.setGuard(null);   // 143: set again below once a role is known
  if (isAccessLinkPath(path)) {   // Desk #963
    mountedPublicKind = "person";
    const outlet = document.createElement("div");
    outlet.id = "public-outlet";
    root.appendChild(outlet);
    registerAccessLinkRoutes(router);
    router.notFound(leftThePublicPage);
    router.init(outlet);
    return;
  }
  if (isStoreAccessPublicPath(path)) {
    mountedPublicKind = "access";
    const outlet = document.createElement("div");
    outlet.id = "public-outlet";
    root.appendChild(outlet);
    registerStoreAccessPublicRoutes(router);
    router.notFound(leftThePublicPage);
    router.init(outlet);
    return;
  }

  // 146 (Chat 6): a storefront is a shop window — open without a session, in a
  // bare outlet, like the store sign-up page. An approved BUYER instead gets it
  // inside the shell (below), so the cart and the navigation are there.
  if (isStorefrontPath(path) && session?.role !== "buyer") {
    mountedPublicKind = "shop";
    const outlet = document.createElement("div");
    outlet.id = "public-outlet";
    root.appendChild(outlet);
    registerStorefrontPublicRoutes(router);
    router.notFound(leftThePublicPage);
    router.init(outlet);
    return;
  }

  if (isPublicPath(path)) {
    mountedPublicKind = "link";
    const outlet = document.createElement("div");
    outlet.id = "public-outlet";
    root.appendChild(outlet);
    registerPublicRoutes(router);
    // Buyer routes come too, because /c/:token lives there. Registering is
    // just adding handlers; the ones needing a session still ask for one.
    registerBuyerRoutes(router);
    registerArchivedRoutes(router);   // Desk #754: marketplace archived (js/lib/archived.js)
    // 142 (Chat 2): the join and invitation pages become Arabic + English
    // without their files being edited (translateDom swaps known English).
    router.register("/j/:token", (o, params) => { bilingualise(o, () => window.location.reload()); return joinView(o, params); });
    router.register("/i/:token", (o, params) => { bilingualise(o, () => window.location.reload()); return inviteView(o, params); });
    router.notFound(leftThePublicPage);
    router.init(outlet);
    return;
  }

  // A session with role === null means bootstrap() found a real,
  // signed-in Supabase Auth identity that hasn't redeemed an invite yet
  // (see dev-auth.js) -- not a usable app session, so this still goes to
  // the login screen (which recognizes that shape and jumps straight to
  // the "enter your invite code" step instead of the sign-in form).
  if (!session || !session.role) {
    const outlet = document.createElement("div");
    root.appendChild(outlet);
    // The argument is forwarded, not dropped. It used to be `() => mountShell()`,
    // which silently discarded the session every caller took the trouble to
    // pass — harmless for the tiers that also write devAuth's cache, fatal for
    // the desks, which are their own tier and do not. Belt and braces with
    // devAuth.adoptSession(): either one alone fixes it, and a future tier that
    // forgets one of them still works.
    renderLogin(outlet, (established) => mountShell(established));
    bilingualise(outlet, () => window.location.reload());   // 142: Arabic + English sign-in
    return;
  }

  root.innerHTML = `
    <header id="topbar"></header>
    <div id="app-body">
      <nav id="sidenav" aria-label="Primary"></nav>
      <main id="view-outlet"></main>
    </div>
    <nav id="bottomnav"></nav>
  `;

  renderTopbar(document.getElementById("topbar"), { onLogout: () => mountShell() });
  renderSidenav(document.getElementById("sidenav"), session.role);
  // Mobile navigation. Rendered ALWAYS, alongside the sidebar -- CSS decides
  // which is visible, so rotating a phone or resizing a window needs no JS.
  renderBottomNav(document.getElementById("bottomnav"), session.role);
  bilingualShell(document);   // Chat 10 (Desk #778): every older screen in Arabic too, the screen area right-to-left

  // 143 (Chat 3, Desk #778). One role, one set of screens: a customer who types
  // #/wholesaler/... is sent home, not drawn the owner's editors. And while a
  // salesperson orders for a shop, every screen says so.
  router.setGuard((p) => redirectFor(session.role, p));
  const actingHost = document.createElement("div");
  root.insertBefore(actingHost, document.getElementById("app-body"));
  renderActingBanner(actingHost);

  // Register all role routes once per shell mount. Registering is cheap
  // and idempotent-enough for a hash router with a fresh `routes` array
  // per module load; app.js only mounts the shell once per session change.
  registerOwnerRoutes(router);
  registerWholesalerRoutes(router);
  registerPhotoRequestRoutes(router);   // Desk #754: Snap & request product photos (Estalon)
  registerSalespersonRoutes(router);
  registerSalesAppRoutes(router);   // 143: replaces the four /sales screens, adds /sales/client/:id
  registerBuyerRoutes(router);
  registerStoreAccessRoutes(router);   // 142: /buyer/account
  registerStorefrontRoutes(router);   // 146: #/shop/<slug> + /wholesaler/storefronts
  registerWhatsappRoutes(router);     // 149 (Chat 9): #/wholesaler/whatsapp, /broadcast, /business
  registerPlanRoutes(router);         // 150 (Chat 10): Plans & prices (owner), My plan (wholesaler)
  registerMobileOpsRoutes(router);
  registerImportRoutes(router);
  registerIntegrationsRoutes(router);
  registerWarehouseRoutes(router);
  registerFinanceRoutes(router);
  registerArchivedRoutes(router);   // Desk #754: marketplace archived -- last, so it replaces those handlers
  router.notFound((outlet) => {
    outlet.innerHTML = `<div class="empty-state card"><h4>Page not found</h4><p>That route doesn't exist in v2 yet.</p></div>`;
  });

  const outlet = document.getElementById("view-outlet");

  // If the hash doesn't resolve to a real route, send them home.
  //
  // This comment was already here and was already right. The CODE underneath
  // it was not: it only checked for an empty hash or "#/", so the commonest
  // case of all fell straight through. Signing in leaves the hash at
  // "#/login"; that is neither empty nor "#/", no route is registered for it,
  // and the router did exactly what it was told and rendered the not-found
  // page. Every user's first sight after typing their password was "Page not
  // found. That route doesn't exist in v2 yet." -- with a working navigation
  // bar underneath it, so it looked like the app had half-loaded.
  //
  // Now it asks the router whether the path resolves, rather than trying to
  // enumerate the paths that do not. Enumerating is what produced the bug:
  // "#/login" simply was not on the list, and neither is "#/owner" when a
  // BUYER lands on it from a stale bookmark, which had the same outcome.
  //
  // Decided BEFORE router.init(), not after. Redirecting afterwards works, but
  // init() resolves immediately, so the not-found page renders for one frame
  // and is then replaced -- a visible flash of "Page not found" on every
  // single sign-in. Setting the hash first means the first resolve is already
  // the right route.
  //
  // ⭐ AND THE PLACE THEY WERE TRYING TO GET TO COMES FIRST, which until now
  // it did not. js/views/buyer.js:1020 writes sessionStorage "v2:after-login"
  // when somebody clicks "Sign in" on a catalogue link that needs one:
  //
  //     // Come back here afterwards rather than dumping them on a dashboard --
  //     // they clicked a link to see a catalog, not to arrive somewhere.
  //
  // NOTHING HAS EVER READ IT. The comment described the intention and the key
  // was written on every such click since, so the promise it makes -- come
  // back here -- was never kept: signing in dumped them on the dashboard,
  // which is precisely what the comment says not to do. Found while wiring
  // LINK-05, which needs the same return path.
  //
  // Read once and REMOVED whether or not it is used. A stale destination that
  // survives a session is a link that reopens itself days later, and the
  // person who set it has long since forgotten clicking anything.
  const homeByRole = { owner: "/owner", wholesaler: "/wholesaler", sales: "/sales", buyer: "/buyer",
                       warehouse: "/warehouse", finance: "/finance" };
  if (!router.matches(router.currentPath())) {
    let back = null;
    try {
      back = sessionStorage.getItem("v2:after-login");
      sessionStorage.removeItem("v2:after-login");
    } catch { /* private mode: no destination, and no crash */ }

    // It must still resolve. A destination stored by an older build of this
    // app, or a route that has since been removed, would put them on the
    // not-found page -- worse than the dashboard this exists to improve on.
    const home = (back && router.matches(back)) ? back : (homeByRole[session.role] || "/");

    // Assign the hash directly rather than via router.go(): nothing is
    // listening for hashchange yet (init() attaches that listener), so go()
    // would set the hash and no resolve would follow. init() below does it.
    window.location.hash = home;
  }

  router.init(outlet);
  enforcePasswordChoice(session);   // 142: a password someone else set is replaced first
}

// Batch 14: session resolution is now async (a real Supabase Auth
// session needs a lookup against v2_user_profiles before we know the
// role/wid) -- bootstrap() is awaited exactly once here, before the
// first render, so every other call site's synchronous
// `devAuth.getSession()` contract stays true the moment mountShell()
// ever runs. A brief "Loading…" placeholder covers the one real network
// round trip this adds to page load.
root.innerHTML = `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;color:var(--text-tertiary);font-size:13px;">Loading…</div>`;
// 146 (Chat 6, Desk #778) — B2 "the main domain opens the main storefront".
// When this app is served on a wholesaler's own web address and nothing is in
// the address after it, open the storefront that address belongs to. On the
// app's own addresses (workers.dev, localhost) this does nothing and costs
// nothing. A failed lookup just opens the app as before.
async function openCustomDomain() {
  try {
    const h = window.location.hash;
    if (h && h !== "#" && h !== "#/") return;
    const host = (window.location.hostname || "").toLowerCase();
    if (!host || host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host)
        || host.endsWith(".workers.dev") || host.endsWith(".pages.dev")) return;
    const slug = await storefrontByHost(host);
    if (slug) window.location.hash = `#/shop/${encodeURIComponent(slug)}`;
  } catch { /* open the app as before */ }
}
openCustomDomain().then(() => devAuth.bootstrap()).then(mountShell);
