// OGGI Wholesale v2 — features that are ARCHIVED, not deleted (10 Dec 2026, Desk #754).
//
// Hadi, 9 Dec 2026: "No more marketplace for the wholesale apps for now. Archive it. ... everything we've built,
// but just without the marketplace, and we keep the storefront for each wholesaler."
//
// So the cross-wholesaler screens leave every menu and their routes show a calm "not available right now" page,
// while ALL of their code, data and database functions stay exactly where they are. Bringing the marketplace back
// is one line: set MARKETPLACE_ARCHIVED to false. Nothing has to be rebuilt.
//
// What stays: each wholesaler's own store (/buyer — the catalogue a buyer is INSIDE), catalogue links (/c/:token),
// order links, invites, the phone-number sign-in and moving between the stores a buyer already has access to.
// What is archived: the Marketplace feed (/buyer/market), the wholesaler directory (/buyer/wholesalers and the old
// /buyer/suppliers), and cross-store search (/buyer/search) — the three ways a buyer could find OTHER wholesalers.
export const MARKETPLACE_ARCHIVED = true;

export const ARCHIVED_PATHS = new Set(MARKETPLACE_ARCHIVED
  ? ["/buyer/market", "/buyer/wholesalers", "/buyer/suppliers", "/buyer/search"]
  : []);

export function isArchived(path) {
  return ARCHIVED_PATHS.has(path);
}
