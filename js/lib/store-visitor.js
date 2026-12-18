// OGGI Wholesale v2 — the shop with no prices still shows the goods.        18 Dec 2026, Desk #942
//
// Hadi, looking at a closed shop: "None of the items can show the other colors or anything … you see nothing but the
// first hero image of every single one. I don't want that … you don't see the prices, you still can swipe between the
// different colors."
//
//   shapeGoods()        what v2_storefront_goods sends → the same product shape the store app draws for a buyer, with
//                       one "item" per colour and no price, stock or code anywhere
//   colourPictures()    the pictures a tile swipes through: the main one, then one per colour
//   allPictures()       every picture of the item, each with the colour it shows
//   swipePhotos()       the strip on a tile; visitorPage() the item page
//
// Both the visitor and the buyer use the tile's strip, so what the wholesaler checks is what everyone gets.
import { pic as sized } from "./pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "./utils.js";
import { t } from "./i18n.js";
import { sortSizes } from "./size-order.js";
import { hexForName } from "./colour-names.js";
import { colourPicture, orderColours, photoOfColour } from "./colour-order.js";
import { openPhotoViewer } from "./photo-viewer.js";
import "./store-visitor-ar.js";

const NEW_DAYS = 30;   // the same as catalog.js
const key = (s) => String(s ?? "").trim().toLowerCase();

export function shapeGoods(rows, now = Date.now()) {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const colours = (r.colours || []).filter((c) => c?.name);
    const imagesByColor = new Map(colours.map((c) => [c.name, (c.images || []).filter(Boolean)]));
    return {
      id: r.id, name: r.name || "", category: r.category || "", description: r.description || "", material: r.material || "",
      createdAt: r.created_at, isNew: now - new Date(r.created_at).getTime() < NEW_DAYS * 86400000,
      sellingModel: r.selling_model || "open", gallery: Array.isArray(r.gallery) ? r.gallery : [], hideCloseups: !!r.hide_closeups,
      imageUrl: r.hero || r.image || (r.gallery || [])[0]?.url || "", primaryImage: r.image || null,
      colours: colours.length, colors: colours.map((c) => ({ name: c.name, hex: c.hex || hexForName(c.name) || "#999" })),
      sizes: sortSizes((r.sizes || []).filter(Boolean)), imagesByColor, minPrice: 0, maxPrice: 0, outOfStock: false,
      variants: colours.map((c, i) => ({ id: `${r.id}:${i}`, sku: "", price: 0, color: c.name, colorHex: c.hex || hexForName(c.name) || "#999", colorRank: i,
        size: null, cutoutUrl: c.cutout || null, heroImage: r.hero || null, imageUrl: (c.images || [])[0] || null, images: c.images || [] })),
    };
  });
}

/** [{ url, colour }] for a tile: the main picture first, then one per colour. Never the same picture twice. */
export function colourPictures(p, cover = null, max = 8) {
  const out = [];
  const add = (url, colour) => { if (url && !out.some((x) => x.url === url)) out.push({ url, colour }); };
  const cs = orderColours(p)?.colors || [];
  const ownerOf = (url) => cs.find((c) => [...(p.imagesByColor?.get?.(c.name) || [])].includes(url))?.name || "";
  add(cover, cover ? ownerOf(cover) : "");
  cs.forEach((c) => add(photoOfColour(p, c.name), c.name));
  if (out.length < 2) allPictures(p, true).forEach((x) => add(x.url, x.colour));   // one colour: its other pictures
  return out.slice(0, max);
}

/** [{ url, colour }] for the item page: colour by colour, then the pictures that belong to the whole item. */
export function allPictures(p, small = false) {
  const out = [];
  const add = (url, colour) => { if (url && !out.some((x) => x.url === url)) out.push({ url, colour }); };
  const cs = orderColours(p)?.colors || [];
  cs.forEach((c) => (p.imagesByColor?.get?.(c.name) || []).forEach((u) => add(u, c.name)));
  add(p.primaryImage, ""); add(p.imageUrl, "");
  (p.gallery || []).forEach((g) => { if (!(small && p.hideCloseups && g.kind === "closeup")) add(g.url, ""); });
  return out;
}

/** Makes a sideways strip out of `host`; returns { show(i) }. Dots follow the finger.
 *  Desk #944: only the picture on screen and the next one are asked for; the rest wait until somebody swipes. */
function strip(host, pics, { label = "", size = "tile" } = {}) {
  const track = document.createElement("span");
  track.className = "sv-track";
  const altOf = (x) => (x.colour ? `${label} — ${x.colour}` : label);
  track.innerHTML = pics.map((x, i) => `<img ${i ? "data-src" : "src"}="${esc(sized(x.url, size))}" alt="${i ? "" : esc(altOf(x))}" ${size === "tile" ? 'loading="lazy"' : ""} decoding="async" data-i="${i}">`).join("");
  const load = (i) => { const im = track.children[i]; if (im?.dataset.src) { im.alt = altOf(pics[Number(im.dataset.i)]); im.removeAttribute("loading"); im.src = im.dataset.src; delete im.dataset.src; } };
  host.appendChild(track);
  const dots = document.createElement("span");
  dots.className = "sv-dots"; dots.setAttribute("aria-hidden", "true");
  if (pics.length > 1) { dots.innerHTML = pics.map((_, i) => `<i${i ? "" : ' class="on"'}></i>`).join(""); host.appendChild(dots); }
  const at = () => Math.round(Math.abs(track.scrollLeft) / Math.max(track.clientWidth, 1));
  const api = { track, dots, at, onChange: null, show(i, smooth = true) { load(i); load(i + 1); track.scrollTo({ left: (getComputedStyle(track).direction === "rtl" ? -1 : 1) * i * track.clientWidth, behavior: smooth ? "smooth" : "auto" }); } };
  // the next picture is fetched once this one is here, so it never slows down the one being looked at
  if (pics.length > 1) track.firstElementChild.addEventListener("load", () => load(1), { once: true });
  track.addEventListener("scroll", () => { const i = at(); load(i); load(i + 1); [...dots.children].forEach((d, k) => d.classList.toggle("on", k === i)); api.onChange?.(i); }, { passive: true });
  // a picture that does not load leaves the strip instead of a torn square
  track.querySelectorAll("img").forEach((im) => im.addEventListener("error", () => { im.remove(); dots.lastElementChild?.remove(); if (dots.children.length < 2) dots.remove(); if (!track.querySelector("img")) host.dispatchEvent(new CustomEvent("sv-empty")); }, { once: true }));
  return api;
}

/** The tile's pictures. `tile` is the tile, with its `.sa-ph`; colour marks under it jump to their picture. */
export function swipePhotos(tile, pics, { label = "" } = {}) {
  const ph = tile.querySelector(".sa-ph");
  if (!ph || pics.length < 2) return null;
  ph.querySelector("img")?.remove();
  ph.classList.add("sv-ph");
  const s = strip(ph, pics, { label });
  tile.querySelectorAll("[data-colour]").forEach((m) => {
    const i = pics.findIndex((x) => key(x.colour) === key(m.dataset.colour));
    if (i < 0) return;
    m.classList.add("sv-jump");
    m.addEventListener("click", (e) => { e.stopPropagation(); s.show(i); });
  });
  return s;
}

/** The item page for somebody who is not signed in: every colour, every picture, what it is made of — and how to get prices. */
export function visitorPage(p, { storeName = "", signUpHref = "#/", signIn = null, open = false, lockIcon = "" } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "sv-page";
  const pics = allPictures(p);
  const cs = orderColours(p)?.colors || [];
  const gal = document.createElement("div");
  gal.className = "sv-gallery";
  gal.setAttribute("data-testid", "sv-gallery");
  if (!pics.length) gal.innerHTML = `<span class="sa-ph-empty">${esc((p.name || "?").charAt(0))}</span>`;
  const s = pics.length ? strip(gal, pics, { label: p.name, size: "page" }) : null;
  if (pics.length > 1) {
    const n = document.createElement("span");
    n.className = "sv-count"; n.textContent = `1 / ${pics.length}`; gal.appendChild(n);
  }
  const body = document.createElement("div");
  body.className = "sv-body";
  const about = p.description && key(p.description) !== key(p.material) ? p.description : "";
  body.innerHTML = `${p.category ? `<span class="sa-kick">${esc(p.category)}</span>` : ""}<h1>${esc(p.name)}</h1>
    ${cs.length ? `<div class="sv-sec"><p class="sv-label">${esc(cs.length === 1 ? t("1 colour") : t("{n} colours", { n: cs.length }))} <b data-colour-now></b></p>
      <div class="sv-colours" role="group" aria-label="${esc(t("Colours"))}">${cs.map((c) => { const pic = colourPicture(p, c.name);
        return `<button type="button" class="sv-colour" data-c="${esc(c.name)}" aria-pressed="false" aria-label="${esc(c.name)}" title="${esc(c.name)}">${pic.url ? `<img class="is-${pic.kind}" src="${esc(sized(pic.url, "thumb"))}" alt="" loading="lazy">` : `<i style="background:${esc(c.hex)}"></i>`}<span dir="auto">${esc(c.name)}</span></button>`; }).join("")}</div></div>` : ""}
    ${p.sizes?.length ? `<div class="sv-sec"><p class="sv-label">${esc(t("Sizes"))}</p><div class="sv-sizes">${p.sizes.map((z) => `<span>${esc(z)}</span>`).join("")}</div></div>` : ""}
    ${p.material ? `<div class="sv-sec"><p class="sv-label">${esc(t("Fabric"))}</p><p dir="auto">${esc(p.material)}</p></div>` : ""}
    ${about ? `<div class="sv-sec"><p class="sv-label">${esc(t("About it"))}</p><p dir="auto">${esc(about)}</p></div>` : ""}
    <div class="sa-lockcard" data-testid="sv-join">${lockIcon}<div><b>${esc(open ? t("Prices are for registered shops. Signing up takes a minute and you can order straight away.") : t("Prices show once {store} lets you in.", { store: storeName }))}</b>
      <span class="sv-btns"><a class="sa-btn is-solid" href="${esc(signUpHref)}">${esc(t("Sign up to order"))}</a>${signIn ? `<button type="button" class="sa-btn" data-in>${esc(t("I have an account"))}</button>` : ""}</span></div></div>`;
  body.querySelector("[data-in]")?.addEventListener("click", () => signIn());
  const now = body.querySelector("[data-colour-now]");
  const marks = [...body.querySelectorAll(".sv-colour")];
  const paint = (i) => {
    const c = pics[i]?.colour || "";
    marks.forEach((m) => m.setAttribute("aria-pressed", String(!!c && m.dataset.c === c)));
    if (now) now.textContent = c;
    const n = gal.querySelector(".sv-count"); if (n) n.textContent = `${i + 1} / ${pics.length}`;
  };
  if (s) { s.onChange = paint; paint(0); }
  marks.forEach((m) => m.addEventListener("click", () => { const i = pics.findIndex((x) => x.colour === m.dataset.c); if (i >= 0) s?.show(i); else { marks.forEach((x) => x.setAttribute("aria-pressed", String(x === m))); if (now) now.textContent = m.dataset.c; } }));
  gal.querySelectorAll("img").forEach((im) => im.addEventListener("click", () => openPhotoViewer(pics.map((x) => x.url), { label: p.name, start: Number(im.dataset.i) || 0 })));
  wrap.append(gal, body);
  return wrap;
}

// ------------------------------------------------------------------------------------------------------- the banner --

/** The pictures one banner product shows one after another. Hadi: "wants all their pictures shown one after another." */
export const bannerPictures = (p, cover) => colourPictures(p, cover, 6).map((x) => x.url);

/**
 * Plays the banner: every picture of the product on screen, one after another, then the next product, round and round.
 * A finger on it stops it; it goes on by itself a little later.
 */
export function playBanner(track, { slideCount, dir = 1, every = 2600, rest = 7000 } = {}) {
  const at = () => Math.round(Math.abs(track.scrollLeft) / Math.max(track.clientWidth, 1));
  const still = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let quiet = 0;
  const hush = () => { quiet = Date.now() + rest; };
  ["pointerdown", "touchstart", "wheel"].forEach((e) => track.addEventListener(e, hush, { passive: true }));
  const pics = (el) => [...(el?.querySelectorAll(".sv-rot") || [])];
  const load = (im) => { if (im?.dataset.src) { im.src = im.dataset.src; delete im.dataset.src; } };
  const show = (el, n) => { const l = pics(el); l.forEach((im, i) => im.classList.toggle("on", i === n)); load(l[n + 1]); };
  const many = slideCount > 1 || pics(track.querySelector(".sa-slide")).length > 1;
  if (!many) return null;
  load(pics(track.querySelector(".sa-slide"))[1]);
  return setInterval(() => {
    if (!track.isConnected || document.hidden || Date.now() < quiet) return;
    const i = at(), el = track.children[i], l = pics(el), n = l.findIndex((im) => im.classList.contains("on"));
    const next = l[n + 1];
    if (n >= 0 && next) { load(next); if (next.complete && next.naturalWidth) show(el, n + 1); else if (next.complete && !next.dataset.src && !next.naturalWidth) next.remove(); return; }
    if (slideCount < 2 || still) { if (l.length > 1) show(el, 0); return; }
    const to = (i + 1) % slideCount;
    show(track.children[to], 0);
    track.scrollTo({ left: dir * to * track.clientWidth, behavior: "smooth" });
  }, every);
}
