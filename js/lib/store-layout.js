// OGGI Wholesale v2 — the storefront's layout, applied to the store app.        13 Dec 2026, Desk #823
//
// Hadi, 14:54: "make sure the views are able to build this." The wholesaler now sets, per storefront (migration 152):
//   slides    which products make the banner, in which order, each with its own headline
//   media     whether the storefront's own picture/video opens the banner
//   cats      each category's shop name, cover picture, place in the order, and whether its tile is shown
//   sections  which home shelves are on (offer, fresh, collection, howto, others)
// An empty layout changes nothing: every function here hands back exactly what the store showed before.
//
// Pure: no DOM, no network. checks/check_store_layout.mjs runs it.

const key = (s) => String(s ?? "").trim().toLowerCase();
export const MAX_SLIDES = 6;
export const SECTIONS = ["offer", "fresh", "collection", "howto", "others"];

export const CTA_TARGETS = ["collection", "category", "product", "offer", "signup"];

/** { to, key } for the banner's button, or null when nothing (or nonsense) was chosen. */
export function normaliseCta(raw) {
  const to = String(raw?.to || "");
  if (!CTA_TARGETS.includes(to)) return null;
  const k = String(raw?.key || "").trim();
  if ((to === "category" || to === "product") && !k) return null;
  return to === "category" ? { to, key: key(k) } : to === "product" ? { to, key: k } : { to };
}

/** A layout of the right shape, whatever came in (null, {}, an old row). */
export function normaliseLayout(raw) {
  const l = raw && typeof raw === "object" ? raw : {};
  const slides = Array.isArray(l.slides) ? l.slides.filter((s) => s && s.p).slice(0, MAX_SLIDES)
    .map((s) => ({ p: String(s.p), title: String(s.title || "").trim(), sub: String(s.sub || "").trim() })) : [];
  const cats = {};
  if (l.cats && typeof l.cats === "object") {
    for (const [k, v] of Object.entries(l.cats)) {
      if (!v || typeof v !== "object" || !key(k)) continue;
      const rank = Number(v.rank);
      cats[key(k)] = {
        label: String(v.label || "").trim(),
        cover: /^https:\/\//.test(String(v.cover || "")) ? String(v.cover) : "",
        rank: Number.isInteger(rank) && rank >= 0 ? rank : null,
        hidden: v.hidden === true,
      };
    }
  }
  const sections = {};
  for (const s of SECTIONS) sections[s] = !(l.sections && l.sections[s] === false);
  const out = { v: 1, slides, cats, sections, media: l.media !== false };
  const cta = normaliseCta(l.cta);   // Desk #942: what the banner's button opens; absent until the wholesaler chooses
  if (cta) out.cta = cta;
  return out;
}

/** True when the wholesaler switched a home shelf off. */
export function sectionOff(layout, name) {
  if (!layout) return false;
  return normaliseLayout(layout).sections[name] === false;
}

/**
 * The banner slides. `auto` is the store's own picker (store-app.js heroSlides) — used when no product is chosen,
 * so a store nobody set up looks exactly as it did. Chosen products that are not in this storefront (archived,
 * another catalogue) are skipped rather than shown as holes.
 */
export function layoutHeroSlides(products, facts, auto, coverOf) {
  const l = facts?.layout ? normaliseLayout(facts.layout) : null;
  if (!l) return auto(products, facts);
  const noMedia = l.media === false ? { ...facts, heroUrl: "" } : facts;
  if (!l.slides.length) return auto(products, noMedia);
  const byId = new Map((products || []).map((p) => [String(p.id), p]));
  const out = [];
  if (noMedia?.heroUrl) out.push({ kind: "media", url: noMedia.heroUrl, mediaType: noMedia.heroMediaType || "image" });
  for (const s of l.slides) {
    const p = byId.get(s.p);
    const url = p ? coverOf(p) : null;
    if (!p || !url) continue;
    out.push({ kind: "product", product: p, url, title: s.title, sub: s.sub });
  }
  return out.some((x) => x.kind === "product") ? out : auto(products, noMedia);
}

/** Categories with the shop's names, in the shop's order, hidden ones taken out. */
export function arrangeCategories(cats, layout) {
  const list = Array.isArray(cats) ? cats : [];
  if (!layout) return list;
  const l = normaliseLayout(layout).cats;
  const withIdx = list.map((c, i) => ({ c, i, m: l[key(c.key)] || null }));
  return withIdx
    .filter((x) => !x.m?.hidden)
    .sort((a, b) => {
      const ra = a.m?.rank, rb = b.m?.rank;
      if (ra != null && rb != null) return ra - rb || a.i - b.i;
      if (ra != null) return -1;
      if (rb != null) return 1;
      return a.i - b.i;
    })
    .map((x) => (x.m?.label ? { ...x.c, label: x.m.label } : x.c));
}

/** Category tiles: as arrangeCategories, plus the shop's own cover picture where it set one. */
export function arrangeTiles(tiles, layout) {
  if (!layout) return tiles;
  const l = normaliseLayout(layout).cats;
  return arrangeCategories(tiles, layout).map((t) => {
    const cover = l[key(t.key)]?.cover;
    return cover ? { ...t, image: cover } : t;
  });
}

/** The layout the builder will send: drops empty values so a cleared field really clears. */
export function layoutForSave(l) {
  const n = normaliseLayout(l);
  const cats = {};
  for (const [k, v] of Object.entries(n.cats)) {
    const e = {};
    if (v.label) e.label = v.label;
    if (v.cover) e.cover = v.cover;
    if (v.rank != null) e.rank = v.rank;
    if (v.hidden) e.hidden = true;
    if (Object.keys(e).length) cats[k] = e;
  }
  return {
    slides: n.slides.map((s) => ({ p: s.p, ...(s.title ? { title: s.title } : {}), ...(s.sub ? { sub: s.sub } : {}) })),
    cats, sections: n.sections, media: n.media,
  };
}

/**
 * The store checklist (v2_store_readiness counts → lines). Each line: { key, done, label, detail, fix }.
 * `fix` is where the wholesaler goes to fix it: "products", "storefronts" or "packs".
 */
export function readinessLines(r) {
  if (!r) return [];
  const n = (x) => Number(x) || 0;
  const lines = [];
  const add = (k, done, label, detail, fix) => lines.push({ key: k, done, label, detail, fix });
  add("photos", n(r.products) > 0 && n(r.with_photo) >= n(r.products), "Every product has a photo",
    { have: n(r.with_photo), of: n(r.products) }, "products");
  add("cats", n(r.products) > 0 && n(r.with_category) >= n(r.products), "Every product is in a category",
    { have: n(r.with_category), of: n(r.products) }, "products");
  add("colourphotos", n(r.colours) === 0 || n(r.colours_with_photo) >= n(r.colours), "Every colour has its own photo",
    { have: n(r.colours_with_photo), of: n(r.colours) }, "products");
  add("cutouts", n(r.colours) === 0 || n(r.colours_with_cutout) >= n(r.colours), "Every colour has a see-through picture",
    { have: n(r.colours_with_cutout), of: n(r.colours) }, "products");
  add("order", n(r.colour_products_unordered) === 0, "Colours are in your order",
    { have: n(r.colour_products_unordered), of: 0, todo: n(r.colour_products_unordered) }, "products");
  add("packs", n(r.pack_products_without_packs) === 0, "Every pack or series item has its packs",
    { have: n(r.pack_products) - n(r.pack_products_without_packs), of: n(r.pack_products) }, "packs");
  add("store", n(r.storefronts) > 0, "You have a storefront", { have: n(r.storefronts), of: 1 }, "storefronts");
  add("banner", n(r.storefronts_with_hero) + n(r.storefronts_with_slides) > 0, "The banner is set",
    { have: n(r.storefronts_with_hero) + n(r.storefronts_with_slides), of: 1 }, "storefronts");
  add("covers", n(r.categories) === 0 || n(r.category_covers) >= Math.min(n(r.categories), 4), "Categories have cover pictures",
    { have: n(r.category_covers), of: n(r.categories) }, "storefronts");
  return lines;
}

/** 0–100: share of checklist lines done. */
export function readinessScore(lines) {
  if (!lines?.length) return 0;
  return Math.round((lines.filter((l) => l.done).length / lines.length) * 100);
}
