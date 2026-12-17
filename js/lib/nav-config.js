import { ARCHIVED_PATHS } from "./archived.js";
// OGGI Wholesale v2 — per-role side navigation config
// Single source of truth for what nav items each role sees. Views read
// their own routes from here too, so nav + routing never drift apart.

export const NAV_BY_ROLE = {
  owner: [
    { icon: "◆", label: "Dashboard", path: "/owner" },
    { icon: "🔍", label: "Universal Search", path: "/owner/search" },
    { icon: "🏢", label: "Wholesalers", path: "/owner/wholesalers" },
    { icon: "✅", label: "Onboarding Queue", path: "/owner/onboarding" },
    { icon: "✉️", label: "Invites", path: "/owner/invites" },
    { icon: "📄", label: "Exports", path: "/owner/exports" },
    { icon: "🕓", label: "Audit Log", path: "/owner/audit" },
    // SR-07. Separate from the Audit Log above on purpose: that one is a list of
    // actions, this one is a settings screen that happens to keep a record.
    { icon: "⚖️", label: "Ranking", path: "/owner/ranking" },
  ],
  wholesaler: [
    { icon: "◆", label: "Dashboard", path: "/wholesaler" },
    // "Products" removed 21 Aug 2026 (Batch 6). Hadi asked for it to become a
    // sub-tab of Inventory, and the two screens were already listing the same
    // products from the same component -- they differed only in which figures
    // were shown and which buttons each card offered. Two doors into one room.
    //
    // The /wholesaler/products ROUTE still exists and lands on the Products
    // pane (see js/views/wholesaler.js), so an installed PWA holding the old
    // navigation in its cache, or anyone's bookmark, still arrives somewhere
    // real rather than at nothing. It simply has no entry in the navigation.
    { icon: "📥", label: "Orders", path: "/wholesaler/orders" },
    { icon: "👥", label: "Clients", path: "/wholesaler/clients" },
    // AC-01, 28 Aug 2026 — "Access requests" deliberately has NO nav entry.
    //
    // It had one for about ten minutes, and check_inventory_module.mjs caught
    // it: the wholesaler sidebar is capped at NINE entries, because Hadi said
    // fifteen was two screens of scrolling before you reached Settings. That
    // cap is his requirement; a tenth entry for my own new screen is not a
    // reason to raise it, and raising it would be the 25 Aug mistake again --
    // writing the gate to match my design instead of his requirement.
    //
    // The screen is reached from CLIENTS instead, which is where it belongs
    // anyway: an approved request IS a new client. The Clients screen shows a
    // live count of who is waiting, so a request cannot sit unseen. The route
    // /wholesaler/requests still exists and is asserted by
    // checks/check_wholesaler_onboarding.mjs.
    // 18 Dec 2026 (Desk #937). Catalogs stood here. Hadi: "I want to scrap the concept of a catalogue completely. It's a
    // storefront. It's a website." Same slot, so the menu is still nine.
    { icon: "🏬", label: "Storefronts", path: "/wholesaler/storefronts" },
    { icon: "🔑", label: "Team & Buyers", path: "/wholesaler/team" },
    { icon: "📊", label: "Inventory", path: "/wholesaler/inventory" },
    //
    // SIX ITEMS REMOVED HERE — 23 Aug 2026, Batch 8B.
    //
    //   Stock Movements   /wholesaler/movements
    //   Barcode Labels    /wholesaler/labels
    //   Locations         /wholesaler/locations
    //   Suppliers         /wholesaler/suppliers
    //   Intelligence      /wholesaler/intelligence
    //   Scan to Receive   /wholesaler/receive-scan
    //
    // They are sub-tabs of Inventory now. Seven of the fifteen entries in this
    // list were inventory, which is not a navigation -- it is one screen that
    // had been taken apart and spread down a sidebar. Batch 6 folded Products
    // in and stopped, which was fairly criticised as moving one item and
    // calling it a system.
    //
    // ⚠️ EVERY ONE OF THOSE ROUTES STILL EXISTS AND STILL RESOLVES, and each
    // lands on its own sub-tab with that tab already selected. They keep their
    // ORIGINAL paths rather than getting new /wholesaler/inventory/* ones, so
    // a bookmark and an installed phone's cached navigation keep working by
    // construction instead of through a redirect layer somebody has to
    // maintain. See INVENTORY_TABS in js/views/wholesaler.js, and
    // checks/check_inventory_module.mjs, which fails if any of the six stops
    // resolving.
    //
    // The same precedent, set by Batch 6 for /wholesaler/products, is why this
    // is safe to do at all.
    { icon: "⬆️", label: "Import products", path: "/wholesaler/import" },
    { icon: "🔌", label: "Integrations", path: "/wholesaler/integrations" },
    { icon: "⚙️", label: "Settings", path: "/wholesaler/settings" },
  ],
  // ------------------------------------------------------------ Block 7 ----
  // The two desks. Deliberately TINY: a warehouse manager has one job and a
  // picker on a tablet should not be choosing between eight destinations.
  // Both stay well under MAX_BAR_ITEMS so neither needs a "More" hub at all.
  //
  // Note these are their OWN keys rather than entries added to `wholesaler`
  // below -- that list is capped at nine by Hadi's own instruction and
  // checks/check_inventory_module.mjs asserts the number.
  warehouse: [
    { icon: "📦", label: "Picking", path: "/warehouse" },
  ],
  finance: [
    { icon: "🧾", label: "Orders", path: "/finance" },
    { icon: "⏳", label: "Who owes what", path: "/finance/aging" },
  ],
  sales: [
    { icon: "◆", label: "Dashboard", path: "/sales" },
    { icon: "👥", label: "My Clients", path: "/sales/clients" },
    { icon: "🧾", label: "Orders", path: "/sales/orders" },
    { icon: "📍", label: "Visit Log", path: "/sales/visits" },
  ],
  buyer: [
    // MK-01, 1 Sep 2026 — the marketplace home, and the buyer's first screen.
    // Hadi: "I wanted one marketplace, full-scale marketplace, imagine Amazon,
    // with different stores inside that marketplace." Products from every
    // catalogue their owners made public, all at once, with the store as a
    // label on the card rather than a gate in front of it.
    //
    // "Catalog" below is NOT replaced and must not be: it is the store you are
    // INSIDE, which is where the order sheet, the packs and that shop's own
    // tiers live. Marketplace is how you find a product; Catalog is where you
    // buy it. Two screens, two jobs.
    { icon: "🏪", label: "Marketplace", path: "/buyer/market" },
    { icon: "◆", label: "Shop", path: "/buyer" },
    { icon: "🧺", label: "Cart", path: "/buyer/cart" },
    { icon: "📦", label: "My Orders", path: "/buyer/orders" },
    { icon: "★", label: "Favourites", path: "/buyer/favourites" },
    { icon: "🔍", label: "Search", path: "/buyer/search" },
    // Cross-store search (SR-01). Its own entry rather than a box on the
    // Catalog, because it deliberately reaches ACROSS stores and the Catalog
    // is one store — putting it there would imply a scope it does not have.
    { icon: "🏬", label: "Wholesalers", path: "/buyer/wholesalers" },
    // ⚠️ READ THIS BEFORE CHANGING THE LINE ABOVE.
    //
    // "Suppliers" was removed from here on 18 Aug 2026, and the note that stood
    // in its place said the replacement would be "the Marketplace: products
    // from many wholesalers, NO WHOLESALER NAMES ANYWHERE, all of it presented
    // as OGGI." That is no longer the product.
    //
    // Hadi reversed it on 28 Aug 2026: buyers see wholesalers BY NAME, can
    // search for one, and can ask for access. It is the decision that makes a
    // marketplace possible -- an anonymous grid of products cannot answer "who
    // am I buying this from", which is the first question a shop asks.
    //
    // The original objection was real and is ANSWERED rather than dismissed.
    // The worry was "OGGI's entire client list, shown to every buyer". What is
    // shown now is a name and the categories they sell. Products, prices and
    // even a product COUNT are absent from the answer, and migration 091
    // asserts there is nowhere in its return type to put one (DR-05).
    //
    // The old /buyer/suppliers route still resolves, so an installed PWA with
    // the stale tab cached lands on the real directory instead of a placeholder
    // that says the feature is coming.
  ],
};

// 10 Dec 2026 (Desk #754): the marketplace is ARCHIVED -- see js/lib/archived.js. Its entries leave every menu
// (desktop sidebar and phone bar alike, since both read this object) without a single line above being deleted.
for (const role of Object.keys(NAV_BY_ROLE)) {
  NAV_BY_ROLE[role] = NAV_BY_ROLE[role].filter((item) => !ARCHIVED_PATHS.has(item.path));
}

// 142 (Chat 2, Desk #778, 12 Dec 2026): the buyer's own account — change username and password later,
// trader or regular customer, language. In the menu rather than the top bar: the top bar is already
// full at 360px (store name + "Switch role"), and an extra button there pushed the page sideways.
NAV_BY_ROLE.buyer.push({ icon: "👤", label: "My account", path: "/buyer/account" });

export const ROLE_LABEL = {
  owner: "Owner / Admin",
  wholesaler: "Wholesaler",
  sales: "Salesperson",
  buyer: "Buyer",
  // Block 7. The person, not the department: whoever reads the topbar is
  // standing in the warehouse, and "Warehouse" tells them nothing they do not
  // already know. "Warehouse desk" says which set of screens they are in.
  warehouse: "Warehouse desk",
  finance: "Finance desk",
};

// =============================================================================
// MOBILE NAVIGATION SUPPORT  (added 17 Aug 2026, mobile-first pass)
// =============================================================================
//
// WHY THIS LIVES HERE AND NOT IN THE COMPONENT
// --------------------------------------------
// Below 880px the sidebar is hidden, so a phone needs its own navigation.
// The obvious way to build one is to hand-pick "the important five" screens
// for a bottom bar. That is exactly how screens go missing: the wholesaler
// role has twelve destinations, a bar holds five, and the other seven end up
// with no way in -- without deleting a single line of code.
//
// So the split is computed HERE, from the same array the desktop sidebar
// reads, and it is a pure function with no DOM in it so it can be tested
// directly. checks/check_nav_completeness.mjs asserts that bar + more equals
// the full list, exactly, for every role. A screen can only vanish from
// mobile by being deleted from this array -- at which point it vanishes from
// the desktop sidebar too, loudly, instead of quietly on one device class.

/** How many slots the bottom bar has, including the "More" button.
 *  Five is the practical ceiling: on a 360px screen (the narrow end of the
 *  Tecno/Infinix devices that are ~13% of Lebanese mobile traffic) five
 *  44px targets plus gaps is already the full width. */
export const MAX_BAR_ITEMS = 5;

/** Bar labels have roughly 9 characters before they truncate. These are the
 *  short forms for the labels that don't fit.
 *
 *  Kept as a separate map rather than a `short:` key on each nav item on
 *  purpose: editing those existing lines would register as deletions in
 *  Gate 1 (checks/check_no_feature_loss.sh), and the whole point of this
 *  pass is that it never deletes protected code. Additive by construction.
 *  Anything not listed here already fits and falls through to `label`. */
export const SHORT_LABEL = {
  "/owner/search": "Search",
  "/owner/wholesalers": "Sellers",
  "/owner/onboarding": "Queue",
  "/wholesaler/intelligence": "Insights",
  "/wholesaler/receive-scan": "Scan",
  "/wholesaler/integrations": "Apps",
  "/wholesaler/import": "Import",
  "/sales/clients": "Clients",
  "/sales/visits": "Visits",
  "/wholesaler/locations": "Places",
  "/buyer/favourites": "Saved",
  // "Wholesalers" is 11 characters and ellipsises in a 5-slot bar at 375px.
  "/buyer/wholesalers": "Stores",
  // 11 characters, and it ellipsises in a 5-slot bar at 375px like the others.
  "/buyer/market": "Market",
  "/buyer/search": "Search",
  "/buyer": "Shop",
  "/wholesaler/storefronts": "Website",   // "Storefronts" ellipsises in a 5-slot bar at 375px
  // "Dashboard" ellipsises in a 5-slot bar at 375px once the active tab
  // takes its heavier weight. Measured, not guessed.
  "/owner": "Home",
  "/wholesaler": "Home",
  "/sales": "Home",
  // Block 7. "Who owes what" is 13 characters and will not survive a 5-slot bar
  // at 375px -- measured the same way as the three above it.
  "/finance/aging": "Owed",
  "/finance": "Orders",
  "/warehouse": "Picking",
};

/** The label to show in the bottom bar. Full labels are always used in the
 *  "More" hub, where there is room for them. */
export function shortLabel(item) {
  return SHORT_LABEL[item.path] || item.label;
}

/** The "More" button. Not a real destination -- it opens the hub sheet --
 *  so it carries `path: null` and `isMore: true`. Gate 2 looks for exactly
 *  this flag to confirm that an overflow actually has a door. */
export const MORE_ITEM = { icon: "☰", label: "More", path: null, isMore: true };

/**
 * Splits a role's nav items into what fits in the bottom bar and what goes
 * into the "More" hub. Pure -- no DOM, no globals -- so the gate can call it
 * directly in Node.
 *
 * Everything fits          -> all of it goes in the bar, no More button.
 * More items than slots    -> the first (MAX_BAR_ITEMS - 1) go in the bar,
 *                             a More button takes the last slot, and the
 *                             remainder go to the hub.
 *
 * Order is taken from NAV_BY_ROLE as-is. The arrays were already written
 * most-used-first, so no reordering was needed -- which matters, because
 * reordering lines would read as deletions to Gate 1.
 *
 * @param {Array<{icon:string,label:string,path:string}>} items
 * @returns {{bar:Array, more:Array}}
 */
export function splitNav(items) {
  const list = Array.isArray(items) ? items : [];
  if (list.length <= MAX_BAR_ITEMS) {
    return { bar: [...list], more: [] };
  }
  return {
    bar: [...list.slice(0, MAX_BAR_ITEMS - 1), MORE_ITEM],
    more: [...list.slice(MAX_BAR_ITEMS - 1)],
  };
}

/** A screen that has no menu entry of its own lights the entry it is reached from.
 *  Desk #937: Offers is opened from Storefronts, and the menu was lighting Dashboard. */
export const menuPathOf = (path) => (/^\/wholesaler\/offers(\/|$)/.test(path) ? "/wholesaler/storefronts" : path);
