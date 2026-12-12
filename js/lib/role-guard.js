// =============================================================================
// OGGI Wholesale v2 — WHICH ROLE MAY OPEN WHICH SCREENS      Chat 3, Desk #778
// =============================================================================
// Hadi, Recording 163: "A separate page for the owner, the salesperson and the
// customer. The customer cannot change prices … the owner sees everything."
//
// Until this file, every role's routes were registered for anyone signed in
// (app.js mounts all of them on every shell), so a customer who typed
// #/wholesaler/inventory was drawn the owner's product editor. Their writes
// already failed — RLS refuses anon on every price column, checked in
// checks/check_roles.sql case 5 — but a screen full of price boxes that all
// fail is not "the customer cannot change prices", it is a broken page.
//
// This is the second wall, not the first. Keep it simple and data-only: one
// table of prefixes, one function. Paths with no prefix here (/waiting, the
// public /c /s /o /i /j links) are open to whoever reached them.
// =============================================================================

/** Path prefix → the roles that may open it. Brief "owner" = `wholesaler`;
 *  `owner` here is OGGI, which oversees every store. */
export const ROUTE_ROLES = [
  ["/owner",      ["owner"]],
  ["/wholesaler", ["wholesaler", "owner"]],
  ["/sales",      ["sales"]],
  ["/buyer",      ["buyer"]],
  ["/warehouse",  ["warehouse", "wholesaler", "owner"]],
  ["/finance",    ["finance", "wholesaler", "owner"]],
];

export const HOME_BY_ROLE = {
  owner: "/owner", wholesaler: "/wholesaler", sales: "/sales", buyer: "/buyer",
  warehouse: "/warehouse", finance: "/finance",
};

/** null = allowed; otherwise the home path to send this role to. */
export function redirectFor(role, path) {
  const p = String(path || "/");
  for (const [prefix, roles] of ROUTE_ROLES) {
    const inside = p === prefix || p.startsWith(prefix + "/");
    if (!inside) continue;
    if (roles.includes(role)) return null;
    return HOME_BY_ROLE[role] || "/";
  }
  return null;
}
