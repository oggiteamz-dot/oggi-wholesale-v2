// OGGI Wholesale v2 — whose picture is it?                                   17 Dec 2026, Desk #937 (migration 173)
//
// A picture belongs to the PRODUCT (v2_products.gallery). A colour only points at some of them. So:
//   general pictures  = on the product, on no colour: close-ups, worn shots, all colours together
//   a colour's own    = the ones its variants carry
// A picture that belongs to ANOTHER colour is never offered as a general one: a buyer looking at black must not be
// shown the burgundy shoe as if it were black.
export const KIND_LABEL = { main: "Main", hero: "Hero", worn: "Worn", closeup: "Close-up", colours: "All colours", colour: "Colour", creative: "Creative", photo: "Photo" };

/** The kind of one Estalon file from its address; a wholesaler's own upload is a "photo". */
export function kindOf(url) {
  const m = /\/(main|hero|worn|closeup|colours|colour|creative)-\d+\.[a-z0-9]+(?:[?#].*)?$/i.exec(String(url || ""));
  return m ? m[1].toLowerCase() : "photo";
}

/** Pictures of the product that belong to no single colour, in the wholesaler's order. */
export function generalPictures(product, { closeups = true } = {}) {
  const owned = new Set();
  const by = product?.imagesByColor;
  if (by && typeof by.forEach === "function") by.forEach((urls) => (urls || []).forEach((u) => owned.add(u)));
  return (product?.gallery || []).filter((g) => g?.url && !owned.has(g.url) && g.kind !== "colour" && (closeups || g.kind !== "closeup")).map((g) => g.url);
}

/** What the buyer sees for one colour: its own pictures, then the general ones. `small` = the little pictures under the big one. */
export function picturesFor(product, colour, { small = false } = {}) {
  const by = product?.imagesByColor;
  const own = (by && typeof by.get === "function" ? by.get(colour) : null) || [];
  const rest = generalPictures(product, { closeups: !(small && product?.hideCloseups) });
  return [...own, ...rest.filter((u) => !own.includes(u))];
}
