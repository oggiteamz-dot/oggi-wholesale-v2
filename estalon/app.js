// Estalon — the wholesaler image app (Desk #832, Dec 2026)
//
// One job: Create new batch → add products → images are made automatically.
// Every product goes into Estalon (Gemini plans it, Nano Banana 3 makes the images) THE MOMENT the
// wholesaler taps "+" — it never waits for the batch. Photos start uploading the moment they are picked.
// Everything not yet sent (photos and products) is kept on the phone (IndexedDB) and carries on by itself
// when the app is opened again, so nothing is ever picked or typed twice.
//
// Backend (Supabase, schema wholesale_v2 — migration estalon_app_per_product):
//   v2_estalon_add_item(batch_key, item, note)  one product → one Estalon item (the first one makes the Desk task)
//   v2_estalon_close(batch_key)                  "Save & exit" (just a note on the Desk task)
//   v2_estalon_batches(limit)                    this store's batches, products, made images, monthly cap
// Photos: storage bucket v2-product-img, <wid>/_requests/<product key>/<photo id>.jpg (same as the wholesale app).
// Lives inside the Wholesale v2 site, so a wholesaler signed in there is signed in here (same auth storage key).

import { initStyle, tile as styleTile, renderStyle, resetStyle, loadHome as loadBoards, boards, boardName, boardTags, boardArt, boardLine, boardFor, studying } from "/estalon/style.js";
import { initLinks, renderLinks, loadLinks, resetLinks, homeTile as linksTile } from "/estalon/links.js";
import { initSocial, renderSocial, renderPost, loadSocial, resetSocial, homeTile as socialTile, postBusy } from "/estalon/social.js";
import { picImg, picBg, sharp, warm } from "/estalon/pics.js";
import { initReview, renderReview, counts as reviewCounts, reviewBusy, stateOf, hideDeleted, archivedRow } from "/estalon/review.js";
import { hasCamera, openCamera } from "/estalon/camera.js";
import { initVoice, talkRow, stopRecording, join as joinWords } from "/estalon/voice.js";
import { initEdit, notFound } from "/estalon/edit.js";
import { initCategories, renderCategories, picker, loadCats, resetCats, homeTile as catsTile, path as catPath } from "/estalon/categories.js";
import { initCompanies, renderCompanies, askCompany, chip as companyChip, art as companyArt, line as companyLine } from "/estalon/companies.js";
import { initMessages, renderMessages, loadMessages, resetMessages, homeTile as messagesTile, shareBatch } from "/estalon/messages.js";
import { zipOf, save as saveFile } from "/estalon/zip.js";
import { initColours, renderColours as renderMissing, loadMissing, resetColours, homeRow, itemChip, formBlock as missingBlock } from "/estalon/colours.js";

// Dec 14 2026: Style Guide tab (the Desk's own style guide, style.js), "Add to my store" on finished batches
// (v2_estalon_approve -> the images go into this store's catalogue), and an optional wholesale price per product.
// Dec 14 2026 (later): every batch picks where it goes — My store / Social media / WhatsApp / Google Drive (DEST) — and
// the finished batch is delivered there; the Colours section is gone (Gemini reads the colours from the photos).
// Dec 14 2026 (Desk #844): per-image review (review.js) — every image approved or sent back for a change on its own;
// only approved images are delivered (store: at once; WhatsApp / Drive / Social: one "Send N approved" button, never twice).

// Dec 16 2026 (Desk #860): a store whose shop is a website that fills itself (Orca -> Orca's Shopify). v2_estalon_shop says so and
// where each product is. For that store "My store" reads "Orca website", there is no approving, no price and no picking of
// image kinds: the price, sizes and stock come from the store's own system, and every product says if it is live or why not.

// Dec 16 2026 (Desk #914): every batch has its own mood board, picked on the new-batch screen; Main is already picked. Sent as item.board
// with the first product; the server keeps a copy of the look on the batch (migration 167), so a later change never touches it.

// Dec 18 2026 (Desk #949): own categories (categories.js), "Talk instead" (voice.js), as many heroes and close-ups as the store wants (setOf),
// and small copies of every picture in lists (pics.js).

// Dec 26 2026 (Desk #1140): a company that connected its store (v2_estalon_dest_info().connected) ticks several places for one batch. d.places goes
// along with the first product; b.places comes back with the batch. Without that word from the server the screen is the one choice it always was.

// Dec 24 2026 (Desk #1079): companies (companies.js, migration 195). S.co = the company this tab works in, or "all". It goes along with every
// request, every upload and every batch still on the phone, so a batch always lands in the company it was started in.

// Dec 28 2026 (Desk #1179): a company with its own Shopify store that is described here (DESIC): v2_estalon_shop().site. The store destination has the
// website's name, price and sizes are asked for in the form, and a product says "Draft on the DESIC website", what is still missing, or that it is live.

// Dec 26 2026 (Desk #1141): "your batch is ready" on WhatsApp, Telegram and WeChat (messages.js), and a link of a batch that opens without signing in
// (batch.html at /b/<code>). Shows only for a company that is switched on (v2_estalon_prefs.connected).

const SB_URL = "https://olaipgdckbgjediddloj.supabase.co";
const SB_KEY = "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";
const BUCKET = "v2-product-img";
const MAX_PHOTOS = 14;          // Nano Banana Pro / 3 accepts up to 14 reference images per generation
const MAX_EDGE = 2048;
const QUALITY = 0.88;
const PARALLEL_UPLOADS = 3;

const sb = window.supabase.createClient(SB_URL, SB_KEY, {
  db: { schema: "wholesale_v2" },
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "oggi-v2-auth" },
});
// which company a request is about. Taken the moment it is asked, not when it leaves; send() names its own batch's company
const HEADER = "x-estalon-company";
const plainRpc = sb.rpc.bind(sb);
sb.rpc = (...a) => { const q = plainRpc(...a); return S.co && S.co !== "all" ? q.setHeader(HEADER, S.co) : q; };

// ------------------------------------------------------------------ tiny helpers
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const uid = () => crypto.randomUUID();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let toastT;
function toast(msg, ms = 2600, act = null) {      // act = { label, fn }: one button in the toast ("Undo")
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("act", !!act);
  if (act) t.append(h("button", { onclick: () => { t.classList.remove("show"); act.fn(); } }, act.label));
  t.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove("show"), ms);
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const I = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 18l5-5 3.5 3.5L16 13l4.5 4.5"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l-5-5 5-5M5 12h11"/></svg>',
  hero: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><path d="M8.5 21l1-7-2-1 1.5-5h6l1.5 5-2 1 1 7"/></svg>',
  colours: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="9" r="4.5"/><circle cx="16" cy="9" r="4.5"/><circle cx="12" cy="15.5" r="4.5"/></svg>',
  closeup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/></svg>',
  creative: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3l2.2 5.6L20 9.5l-4.5 3.8L17 19l-5-3.2L7 19l1.5-5.7L4 9.5l5.8-.9z"/></svg>',
  colour: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="5" width="5" height="14" rx="1.5"/><rect x="9.5" y="5" width="5" height="14" rx="1.5"/><rect x="16" y="5" width="5" height="14" rx="1.5"/></svg>',
};
const KINDS = [
  { id: "hero", name: "Hero", desc: "Full body or mid shot, on a model" },
  { id: "colours", name: "Multicolour", desc: "Every colour together in one image" },
  { id: "closeup", name: "Close-ups", desc: "The details: fabric, print, labels" },
  { id: "creative", name: "Creative", desc: "A bold, eye-catching shot for ads" },
  { id: "colour", name: "Each colour", desc: "One image for each colour in your photos" },
];
const KIND_LABEL = { hero: "Hero", colours: "Multicolour", closeup: "Close-up", creative: "Creative", colour: "Colour", main: "Product", worn: "Hero" };
const DEFAULT_KINDS = ["hero", "colours", "closeup"];
const DEST = {
  store: { name: "My store", desc: "Onto the products in your online wholesale store", btn: "Add to my store", done: "In store", going: "Going in…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6"/></svg>' },
  social: { name: "Social media", desc: "Made for posting — saved to Google Drive to download", btn: "Save to Drive", done: "In Drive", going: "Saving…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor"/></svg>' },
  whatsapp: { name: "WhatsApp", desc: "Sent straight to your WhatsApp", btn: "Send to my WhatsApp", done: "Sent", going: "Sending…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19l-4 1z"/><path d="M9 9.5c.3 1.8 2.7 4.2 4.5 4.5l1-1.2 2 .8c-.2 1.4-1.3 2-2.5 1.8-3-.6-5.6-3.2-6.2-6.2-.2-1.2.4-2.3 1.8-2.5l.8 2z" stroke-width="1.4"/></svg>' },
  drive: { name: "Google Drive", desc: "Saved to a Drive folder you can open and download", btn: "Save to Drive", done: "In Drive", going: "Saving…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M8.5 4h7l5.5 9.5-3.5 6h-11L3 13.5z"/><path d="M8.5 4l5.5 9.5H21M3 13.5h11L10.5 19.5"/></svg>' },
};
// messages about a finished batch: only to tick, and only when the server says this company can have them
const TELL = {
  telegram: { name: "Telegram", desc: "A message to you when the batch is ready", done: "Sent", going: "Sending…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 4L3 11.5l5.5 2L18 7l-7 8 6 5z"/><path d="M8.5 13.5V20l3-3.5"/></svg>' },
  wechat: { name: "WeChat", desc: "A message to you when the batch is ready", done: "Sent", going: "Sending…",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M9.5 4C5.4 4 2.5 6.6 2.5 9.8c0 1.8 1 3.4 2.5 4.5l-.6 2.2 2.6-1.3"/><path d="M15 9.5c3.7 0 6.5 2.3 6.5 5.2 0 1.6-.9 3-2.3 4l.5 1.8-2.2-1.100c-.8.2-1.6.3-2.5.3-3.7 0-6.5-2.3-6.5-5s2.8-5.2 6.5-5.200z"/></svg>' },
};
const ORDER = ["store", "whatsapp", "telegram", "wechat", "drive", "social"];      // the first one ticked is also the batch's `channel`
const place = (id) => DEST[id] || TELL[id];
const placesOf = (b) => (b?.places?.length ? b.places.filter(place) : [b?.dest || destOf(b)]);
const destName = (b) => placesOf(b).map((id) => place(id).name).join(" + ");
// a website that fills itself: the store destination in its own words (from v2_estalon_shop)
const STORE_WORDS = { name: DEST.store.name, desc: DEST.store.desc, btn: DEST.store.btn, done: DEST.store.done, going: DEST.store.going };
function useShop(shop) {
  S.shop = shop?.live ? shop : null;
  S.fixed = !!shop?.fixed;      // this store always gets the same set of images (auto_settings.fixed_set, migration 165)
  S.site = (!S.shop && shop?.site) || null;      // its own website, filled from what is typed here (migration 215)
  Object.assign(DEST.store, STORE_WORDS, S.site ? { name: S.site.name, desc: S.site.draft ? "Approve every image and the product is put on the website as a draft, with the price and sizes you type here"
      : "Approve every image and the product goes live, with the price and sizes you type here", btn: `Add to the ${S.site.name}`, done: "On the website", going: "On its way…" } : S.shop ? { name: S.shop.name, desc: S.shop.approve ? "Goes live once you approve the images, with the price, sizes and stock from your system"
      : "Goes live by itself, with the price, sizes and stock from your system",
    done: "On the website", going: "Going live…" } : {});
}
const handsFree = (b) => !!S.shop && destOf(b) === "store";
const shopItem = (i) => (i?.off ? { state: "hidden" } : S.shop?.items?.[String(i?.id)] || null);      // off = hidden by the client (Desk #1281)
const onSite = (b) => !!S.site && destOf(b) === "store";
const siteItem = (i) => (i?.off ? { state: "hidden" } : S.site?.items?.[String(i?.id)] || null);
// what a product with its images approved says there
function siteState(i) {
  const x = siteItem(i);
  if (x?.state === "live") return { cls: "ok", text: ["Live", x.price ? `$${x.price}` : ""].filter(Boolean).join(" · "), p: 1 };
  if (x?.state === "draft") return x.why ? { cls: "wait", text: `Draft on the website: ${x.why}`, p: 1 } : { cls: "ok", text: ["Draft on the website", x.price ? `$${x.price}` : ""].filter(Boolean).join(" · "), p: 1 };
  if (x?.state === "problem") return { cls: "bad", text: x.why || "Our team is looking at this one", p: 1 };
  return S.site.ready ? { cls: "go", text: "Going onto the website", p: .95 } : { cls: "wait", text: "Approved. Waiting for the website to be connected", p: 1 };
}
// a website store that approves first (auto_settings.approve_first, migration 166): a product goes live once ALL its images are approved
const approvesFirst = (b) => handsFree(b) && !!S.shop.approve;
const waitsApproval = (b, i) => approvesFirst(b) && (i.images || []).some((m) => ["review", "changes", "redoing"].includes(stateOf(m)));
const destOf = (b) => DEST[b?.channel] ? b.channel : "store";
const SWATCH = {
  black: "#111", white: "#fff", grey: "#9a9a9a", gray: "#9a9a9a", navy: "#1f2a44", blue: "#2f6fdf", "light blue": "#9ec5ef", "sky blue": "#9ec5ef",
  beige: "#d9c7a7", cream: "#f2e9d8", brown: "#6b4a2e", camel: "#b88a55", khaki: "#b5a56f", olive: "#6b6b2e", green: "#2e8b57",
  red: "#cc2b2b", burgundy: "#7a1f2b", maroon: "#6d1a24", pink: "#f2a7c3", purple: "#7a4fb3", yellow: "#f2cf3d", orange: "#f08a24",
  mint: "#a8e3cf", "off white": "#f4f1ea", charcoal: "#3b3b3f", denim: "#4a6a8f", mustard: "#d4a017", teal: "#1f8a8a",
};
const COLOUR_SUGGEST = ["Black", "White", "Navy", "Grey", "Beige", "Brown", "Olive", "Blue", "Red", "Pink"];
const SIZES_ADULT = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "One size"];
const SIZES_KIDS = ["2Y", "4Y", "6Y", "8Y", "10Y", "12Y", "14Y", "16Y"];

// ------------------------------------------------------------------ IndexedDB: drafts + photos survive closing the app
const idb = (() => {
  let dbp;
  const open = () => dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open("estalon-app", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("blobs"); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const tx = async (store, mode, fn) => {
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => ok(req?.result);
      t.onerror = t.onabort = () => no(t.error || new Error("storage"));
    });
  };
  return {
    get: (s, k) => tx(s, "readonly", (o) => o.get(k)),
    set: (s, k, v) => tx(s, "readwrite", (o) => o.put(v, k)),
    del: (s, k) => tx(s, "readwrite", (o) => o.delete(k)),
  };
})();

// ------------------------------------------------------------------ state
const S = {
  user: null, wid: null, store: "", cap: null,
  co: null, home: null, admin: false, companies: null, shops: {}, fromAll: false, keepAll: null,      // companies (Desk #1079)
  batches: [],            // from the server
  drafts: [],             // local batches with anything not yet sent; drafts[0] may be the open one
  blobUrls: new Map(),    // photo id -> object URL
  loaded: false,
};
const draftKey = () => `drafts:${S.user?.id}`;
let saveT;
function saveDrafts(now = false) {
  clearTimeout(saveT);
  const run = () => idb.set("kv", draftKey(), JSON.parse(JSON.stringify(S.drafts))).catch(() => {});
  if (now) return run();
  saveT = setTimeout(run, 250);
}
const openDraft = () => S.drafts.find((d) => !d.closed && d.wid === S.co) || null;      // each company has its own open batch
const activeProduct = (d) => d?.products.find((p) => p.phase === "editing") || null;

function newProduct(prev) {
  return {
    key: uid(), code: "", price: "", colours: [], missing: [], sizes: prev ? [...prev.sizes] : [], sizesFrom: prev?.sizes?.length ? (prev.code || "the last product") : "", gender: prev?.gender || "", dept: "", cat: catPath(prev?.cat)[0]?.id || "", set: prev?.set ? { ...prev.set } : null,
    note: "", styles: prev ? [...prev.styles] : [...DEFAULT_KINDS], photos: [], phase: "editing", error: "", sent: null,
  };
}
function newDraft() {
  const d = { key: uid(), wid: S.co, startedAt: Date.now(), closed: false, dest: null, wa: "", board: null, products: [newProduct()] };
  S.drafts.unshift(d);
  saveDrafts();
  return d;
}
function imageCount(p) {          // without the colour images: their number is only known once the photos are read
  const set = setOf(p);
  return set.hero + set.closeups + (oneSet() ? 0 : p.styles.filter((x) => !["hero", "closeup", "colour"].includes(x)).length);
}
// what a product asks for is settled when it is sent off: by the time it leaves, the screen can be in another company
const sendStyles = (p) => (S.shop && (openDraft()?.dest || "store") === "store" ? ["hero", "closeup", "colour"] : stylesOf(p));
const stylesOf = (p) => ["hero", "closeup"].filter((k) => setOf(p)[k === "hero" ? "hero" : "closeups"] > 0).concat(p.styles.filter((x) => !["hero", "closeup"].includes(x)));

// ------------------------------------------------------------------ photos: shrink, keep, upload (with progress)
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", QUALITY));
    return b || file;
  } catch { return file; }
}
function blobUrl(id, blob) {
  if (S.blobUrls.has(id)) return S.blobUrls.get(id);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  S.blobUrls.set(id, u);
  return u;
}
// A phone that can't store photos (iPhone private browsing, storage full) still uploads them: kept in memory until they are up.
const inMemory = new Map();
async function addPhotos(p, files) {
  const room = MAX_PHOTOS - p.photos.length;
  const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name)).slice(0, room);
  if (files.length > room) toast(`Up to ${MAX_PHOTOS} photos per product — the first ${room} were added.`);
  for (const f of list) {
    const ph = { id: uid(), path: null, state: "preparing", progress: 0, err: "" };
    p.photos.push(ph);
    renderPhotos();
    const blob = await shrink(f);
    ph.mime = blob.type || f.type || "image/jpeg";
    await idb.set("blobs", ph.id, blob).catch(() => inMemory.set(ph.id, blob));
    blobUrl(ph.id, blob);
    ph.state = "queued";
    renderPhotos();
    saveDrafts();
    pump();
  }
}
function uploadOne(ph, productKey, wid) {
  return new Promise(async (ok, no) => {
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return no(new Error("signed_out"));
    const blob = inMemory.get(ph.id) || await idb.get("blobs", ph.id).catch(() => null);
    if (!blob) return no(new Error("photo_missing"));
    const ext = /png/.test(ph.mime) ? "png" : /webp/.test(ph.mime) ? "webp" : /hei[cf]/.test(ph.mime) ? "heic" : "jpg";
    const path = `${wid}/_requests/${productKey}/${ph.id}.${ext}`;
    const x = new XMLHttpRequest();
    x.open("POST", `${SB_URL}/storage/v1/object/${BUCKET}/${path}`);
    x.setRequestHeader("Authorization", `Bearer ${token}`);
    x.setRequestHeader("apikey", SB_KEY);
    x.setRequestHeader("x-upsert", "true");
    x.setRequestHeader("cache-control", "max-age=31536000");      // a photo never changes: the phone keeps it
    x.setRequestHeader("Content-Type", ph.mime || "image/jpeg");
    x.upload.onprogress = (e) => { if (e.lengthComputable) { ph.progress = e.loaded / e.total; paintRing(ph); } };
    x.onload = () => (x.status >= 200 && x.status < 300) ? (littleCopy(blob, path, token), ok(path)) : no(new Error(`upload ${x.status}: ${x.responseText.slice(0, 120)}`));
    x.onerror = () => no(new Error("network"));
    x.ontimeout = () => no(new Error("timeout"));
    x.timeout = 120000;
    x.send(blob);
  });
}

// a 400 px copy beside the photo, for lists and cards (pics.js). Only a help: if it fails, the photo itself is shown.
async function littleCopy(blob, path, token) {
  try {
    const bmp = await createImageBitmap(blob), k = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", .8));
    if (b) await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}.s.jpg`, { method: "POST", body: b,
      headers: { Authorization: `Bearer ${token}`, apikey: SB_KEY, "x-upsert": "true", "cache-control": "max-age=31536000", "Content-Type": "image/jpeg" } });
  } catch { /* the full photo is used */ }
}

// ------------------------------------------------------------------ the engine: uploads, then sends products in order
let running = 0, sending = false;
function pump() {
  if (!S.user || !S.companies) return;
  for (const d of S.drafts) for (const p of d.products) {
    if (p.phase === "sent") continue;
    for (const ph of p.photos) {
      if (running >= PARALLEL_UPLOADS) break;
      if (ph.state !== "queued") continue;
      ph.state = "uploading"; ph.progress = 0; running++;
      renderPhotos(); renderDockInfo();
      uploadOne(ph, p.key, d.wid).then((path) => {
        ph.path = path; ph.state = "done"; ph.progress = 1; inMemory.delete(ph.id);
      }).catch((e) => {
        ph.tries = (ph.tries || 0) + 1;
        if (String(e.message).includes("photo_missing")) { ph.state = "error"; ph.err = "Photo lost — add it again"; }
        else if (ph.tries < 6) { ph.state = "queued"; setTimeout(pump, 1500 * ph.tries); }
        else { ph.state = "error"; ph.err = "Tap to retry"; }
      }).finally(() => {
        running--; saveDrafts(); renderPhotos(); renderDockInfo(); renderSent(); pump(); send();
      });
    }
  }
  send();
}
async function send() {
  if (sending || !S.user || !S.companies) return;
  sending = true;
  try {
    for (const d of [...S.drafts].reverse()) {           // oldest batch first
     try {                                               // one broken batch must never stop the batches after it
      for (const p of d.products) {
        if (p.phase !== "queued") continue;
        const live = p.photos.filter((x) => x.state !== "error");
        if (!live.length) { p.phase = "error"; p.error = "No photo uploaded — open the batch and add one."; continue; }
        if (live.some((x) => x.state !== "done")) continue;             // still uploading: comes back here when they land
        if (p.talking) continue;                                         // what they said is still being written down
        p.phase = "sending"; renderSent();
        const item = { key: p.key, code: p.code.trim(), price: String(p.price || "").trim(), colours: p.colours, sizes: p.sizes, gender: p.gender, dept: p.dept || "", cat: /^[0-9a-f-]{36}$/.test(p.cat || "") ? p.cat : "", set: p.set || undefined, note: p.note.trim(), missing: p.missing || [],
          styles: p.asks || stylesOf(p), photos: live.map((x) => x.path), dest: d.dest || "store", places: d.places?.length ? d.places : undefined, wa: d.wa || "", board: d.board ? String(d.board) : "" };
        const { data, error } = await sb.rpc("v2_estalon_add_item", { p_batch_key: d.key, p_item: item, p_note: "" }).setHeader(HEADER, d.wid);
        if (error) {
          const m = String(error.message || error);
          if (/fetch|network|Failed|timeout/i.test(m)) { p.phase = "queued"; setTimeout(send, 4000); }
          else { p.phase = "error"; p.error = friendly(m); }
        } else {
          p.phase = "sent"; p.sent = data;
          if (data?.waiting > 0) toast(`${item.code} is waiting — your monthly limit is reached.`);
          else toast(`${item.code} sent — Estalon is making the images`);
          refresh();
        }
        saveDrafts(); renderSent(); renderDockInfo();
      }
      // a closed batch with nothing left to send: tell the Desk, forget it locally
      if (d.closed && d.products.every((p) => p.phase === "sent" || p.phase === "error")) {
        // (a Supabase call has .then but no .catch: calling .catch on it threw here, which stopped every newer batch on "Sending…")
        if (d.products.some((p) => p.phase === "sent")) { try { await sb.rpc("v2_estalon_close", { p_batch_key: d.key }).setHeader(HEADER, d.wid); } catch { /* the Desk closes it later */ } }
        for (const p of d.products) for (const ph of p.photos) idb.del("blobs", ph.id).catch(() => {});
        S.drafts = S.drafts.filter((x) => x !== d);
        saveDrafts();
      }
     } catch (e) { console.warn("Estalon send: batch skipped this round", e); }
    }
  } finally { sending = false; }
}
function friendly(m) {
  if (/not_your_company/.test(m)) return "You no longer have this company. Ask your main client.";
  if (/bad_board/.test(m)) return "That mood board isn't in your store. Start a new batch and pick another one.";
  if (/no_code/.test(m)) return "Add the item code.";
  if (/no_whatsapp_number/.test(m)) return "Add your WhatsApp number first.";
  if (/no_photos/.test(m)) return "Add at least one photo.";
  if (/bad_photo_path/.test(m)) return "A photo didn't upload properly — remove it and add it again.";
  if (/plan_no_desk/.test(m)) return "Your plan doesn't include Estalon images yet — contact OGGI.";
  if (/too_many_requests_today/.test(m)) return "That's the most batches for today. Add more products to today's batch instead.";
  if (/not_signed_in/.test(m)) return "Sign in again.";
  return "Couldn't send — " + m.slice(0, 80);
}

// ------------------------------------------------------------------ server data
// Dec 29 2026: every open phone asked for the whole list every 5 s, and kept asking every 8 s while the database was already choking,
// so it never recovered and the queue of images froze. Now: one question at a time, calmer when waiting, and slower and slower while it fails.
let pollT, fails = 0, going = null, again = false, shopAt = 0, shopCo = null;
const failWait = () => Math.min(120000, 10000 * 2 ** Math.min(fails, 4)) * (0.8 + Math.random() * 0.4);   // 10 s, 20, 40, 80, 120; spread so phones don't knock together
function later(ms) { clearTimeout(pollT); pollT = setTimeout(() => { if (!document.hidden) refresh(true); else pollT = null; }, ms); }
// poll = the clock asks; otherwise a person did something. A person's question during a running one is asked once more after it.
function refresh(poll = false) {
  if (going) { if (poll !== true) again = true; return going; }
  clearTimeout(pollT);
  going = refreshNow(poll === true).catch(() => { fails++; later(failWait()); })
    .finally(() => { going = null; if (again) { again = false; return refresh(); } });
  return going;
}
async function refreshNow(poll) {
  if (/^#\/(join\/|password)/.test(location.hash)) return;     // never draw over someone joining or changing a password
  const co = S.co;
  if (!co) return;
  if (co === "all") return refreshAll();
  const askShop = !poll || shopCo !== co || Date.now() - shopAt > 45000 || S.batches.some((b) => goingLive(b));      // what the website says changes rarely
  const [{ data, error }, { data: shop }] = await Promise.all([sb.rpc("v2_estalon_batches", { p_limit: 40 }), askShop ? sb.rpc("v2_estalon_shop") : { data: null }]);
  if (co !== S.co) { again = true; return; }                   // they moved to another company while this was on its way
  if (shop) { shopAt = Date.now(); shopCo = co; }
  if (error) {
    if (/not_signed_in/.test(error.message)) { S.notWholesaler = true; route(); }
    else if (/not_your_company/.test(error.message)) { S.co = null; await loadCompanies(); location.hash = "#/companies"; }
    else { fails++; later(failWait()); }
    return;
  }
  fails = 0;
  if (shop) { S.shops[co] = shop; useShop(shop); }
  S.wid = data.wid; S.store = data.store || ""; S.cap = data.cap; S.batches = data.batches || []; S.archived = data.archived || []; hideDeleted(S.batches);
  if (!S.destInfo) loadDest();
  S.loaded = true;
  loadMissing().then((l) => { if (co !== S.co) return; const k = JSON.stringify(l); if (k !== S.missKey) { S.missKey = k; rerender(); } }).catch(() => {});
  loadLinks().then((l) => { if (co !== S.co) return; const k = JSON.stringify(l); if (k !== S.linkKey) { S.linkKey = k; rerender(); } }).catch(() => {});      // published links (Desk #1106)
  loadSocial().then((d) => { if (co !== S.co) return; const k = JSON.stringify(d); if (k !== S.socKey) { S.socKey = k; rerender(); } }).catch(() => {});      // social media (Desk #1142)
  if (location.hash.startsWith("#/post/") && !postBusy()) renderPost(location.hash);
  loadMessages().then((p) => { if (co !== S.co) return; const k = JSON.stringify([co, p?.on, p?.apps, p?.receivers?.length]); if (k !== S.msgKey) { S.msgKey = k; rerender(); } }).catch(() => {});      // Desk #1141
  if (location.hash.startsWith("#/b/")) renderDetail(); else if (!location.hash.startsWith("#/batch")) renderHome(); else { renderSent(); if (!S.sawShop) { S.sawShop = true; if (formEl?.isConnected) renderKinds(); } }
  pump();
  const busy = S.batches.some((b) => (b.items || []).some((i) => ["queued", "photos", "planning"].includes(i.status) || i.making > 0) || reviewBusy(b) || goingLive(b));
  later(busy ? 12000 : 45000);
}
function loadDest() {
  const co = S.co;
  return sb.rpc("v2_estalon_dest_info").then(({ data }) => { if (data && co === S.co) S.destInfo = data; }, () => {});
}
// every company together: the same two questions, asked once per company
async function refreshAll() {
  await loadCompanies();
  const list = S.companies || [];
  const got = await Promise.all(list.map((c) => Promise.all([plainRpc("v2_estalon_batches", { p_limit: 15 }).setHeader(HEADER, c.wid), plainRpc("v2_estalon_shop").setHeader(HEADER, c.wid)])));
  if (S.co !== "all") { again = true; return; }
  if (list.length && got.every(([{ error }]) => error)) { fails++; later(failWait()); return; }
  fails = 0;
  const old = S.batches;
  S.batches = got.flatMap(([{ data, error }, { data: shop }], i) => {
    const c = list[i];
    if (error || !data) return old.filter((b) => b.co === c.wid);      // one that didn't answer keeps what it had
    S.shops[c.wid] = shop || null;
    return (data.batches || []).map((b) => ({ ...b, co: c.wid, cap: data.cap }));
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  hideDeleted(S.batches);
  const caps = got.map(([{ data }]) => data?.cap).filter(Boolean);
  S.cap = caps.length && caps.every((x) => x.company === caps[0].company) ? caps[0] : null;       // one limit for all of them, or none is shown
  if (got.some(([{ data }]) => data)) S.loaded = true;
  renderHome();
  pump();
  const busy = S.batches.some((b) => (b.items || []).some((i) => ["queued", "photos", "planning"].includes(i.status) || i.making > 0));
  later(busy ? 20000 : 60000);
}

// ------------------------------------------------------------------ companies
const companyName = (wid) => S.companies?.find((c) => c.wid === wid)?.name || "";
const coKey = () => `estalon-co:${S.user?.id}`;
async function loadCompanies() {
  const who = S.user?.id;
  let { data, error } = await plainRpc("v2_estalon_companies").then((r) => r, (e) => ({ error: e }));
  if (who !== S.user?.id) return false;
  if (error) {
    if (/not_signed_in/.test(error.message)) { S.notWholesaler = true; return true; }
    data = await idb.get("kv", `companies:${who}`).catch(() => null);      // no connection: the list of last time
    if (!data) return false;
  } else idb.set("kv", `companies:${who}`, data).catch(() => {});
  S.companies = data.companies || []; S.home = data.home; S.admin = !!data.admin;
  for (const d of S.drafts) d.wid ||= S.home;                              // a batch from before companies belongs to the login's own store
  return true;
}
// go and work in a company ("all" = every company together)
function pick(co, hash = "#/") {
  if (co !== S.co) {
    S.co = co; S.wid = co === "all" ? null : co; S.store = co === "all" ? "" : companyName(co);
    const kept = co === "all" ? S.keepAll : null;                          // back from a batch: what was there shows while it is asked again
    S.batches = kept || []; S.loaded = !!kept; S.keepAll = null; S.cap = null; S.destInfo = null; S.missKey = null; S.sawShop = false; S.fromAll = false;
    useShop(S.shops[co] || null); resetStyle(); resetColours(); resetCats(); resetLinks(); resetSocial(); resetMessages(); S.linkKey = S.socKey = S.msgKey = null; clearTimeout(pollT); detailId = null;
    $("#toast").classList.remove("show");                                  // an "Undo" of the other company
    try { sessionStorage.setItem(coKey(), co); } catch { /* private mode: asked again next time */ }
  }
  if (location.hash === hash || (hash === "#/" && !location.hash)) route(); else location.hash = hash;
  refresh();
}
// a batch opened from "All companies": its company opens around it, and Back returns to all
function openFromAll(b) {
  const every = S.batches;
  pick(b.co, `#/b/${b.id}`);
  S.batches = every.filter((x) => x.co === b.co).map(({ co, ...x }) => x); S.loaded = true; S.cap = b.cap; S.fromAll = true; S.keepAll = every;
}
const inShopOf = (b, fn) => { if (!b.co) return fn(); useShop(S.shops[b.co]); try { return fn(); } finally { useShop(null); } };

document.addEventListener("visibilitychange", () => { if (!document.hidden && S.user) refresh(); });
const serverItem = (key) => {
  for (const b of S.batches) for (const i of b.items || []) if (i.key === key) return i;
  return null;
};
// hands-free products: made (and approved, where the store approves first) but not on the website yet (nobody has to do anything)
const goingLive = (b) => onSite(b) && S.site.ready ? (b.items || []).some((i) => !i.off && (i.images || []).length && i.images.every((m) => stateOf(m) === "sending")) : handsFree(b) && (b.items || []).some((i) => (i.images || []).length && !waitsApproval(b, i) && !["live", "hidden"].includes(shopItem(i)?.state));
function itemState(i, b) {
  const made = (i.images || []).length, binned = (i.deleted || []).length, planned = Math.max((i.planned || 0) - binned, made);
  if (binned && !made && !(i.making > 0) && !(i.redoing > 0)) return { cls: "off", text: "All images deleted", p: 1 };      // Desk #965
  if (i.off && !(i.making > 0) && !["held", "queued", "photos", "planning"].includes(i.status)) {      // hidden by the client (Desk #1281)
    const n = (i.images || []).filter((m) => stateOf(m) === "review").length;
    return { cls: "off", text: `Hidden${n ? ` · ${n} to review` : ""}`, p: 1 };
  }
  if (notFound(i)) return { cls: "bad", text: "No images made: this code is not in your system", p: 0 };
  if (i.details?.recode) return { cls: "go", text: "Printing the new code on the images", p: .9 };
  const sh = b && handsFree(b) && i.status !== "held" ? shopItem(i) : null;
  if (made && b && !(i.making > 0) && waitsApproval(b, i)) {
    const n = i.images.filter((m) => stateOf(m) === "review").length;
    return n ? { cls: "wait", text: `${n} to review${sh?.why ? ` · check the code: ${sh.why}` : ""}`, p: 1 } : { cls: "go", text: "Change on its way", p: 1 };
  }
  if (sh && sh.why) return { cls: "bad", text: `${sh.state === "hidden" ? "Hidden" : "Check the code"}: ${sh.why}`, p: 1 };
  if (sh?.state === "live" && made && !(i.making > 0))
    return { cls: "ok", text: ["Live", sh.price != null ? `$${sh.price}` : "", sh.stock != null ? `${sh.stock} in stock` : ""].filter(Boolean).join(" · "), p: 1 };
  if (i.status === "held") return { cls: "wait", text: "Waiting — monthly limit reached", p: 0 };
  if (i.status === "failed" && !made) return { cls: "bad", text: "Our team will finish this one", p: 0 };
  if (["queued", "photos"].includes(i.status)) return { cls: "go", text: b?.board?.pending && i.status === "queued" ? "Waiting for the mood board study" : "Reading the photos", p: .08 };
  if (i.status === "planning") return { cls: "go", text: "Planning the shots", p: .18 };
  if (i.making > 0) return { cls: "go", text: `Making images · ${made} of ${planned}`, p: .2 + .8 * (made / Math.max(planned, 1)) };
  if (made && b && handsFree(b)) return { cls: "go", text: "Going live on the website", p: .95 };
  if (made && b && onSite(b) && i.images.every((m) => ["sending", "delivered"].includes(stateOf(m)))) return siteState(i);
  if (made) return { cls: "ok", text: `${made} image${made === 1 ? "" : "s"} ready`, p: 1 };
  return { cls: "go", text: "Starting", p: .05 };
}
function batchState(b) {
  const items = b.items || [];
  if (!items.length) return { cls: "making", text: "Starting" };
  if (items.every((i) => i.off)) return { cls: "wait", text: "Hidden" };
  if (items.some((i) => i.status === "held")) return { cls: "wait", text: "Waiting" };
  if (items.some((i) => ["queued", "photos", "planning"].includes(i.status) || i.making > 0)) return { cls: "making", text: "Making" };
  if (items.some((i) => i.status === "failed" && !(i.images || []).length)) return { cls: "bad", text: "Needs a look" };
  if (handsFree(b) && !items.some((i) => waitsApproval(b, i))) {
    const bad = items.filter((i) => shopItem(i)?.why).length;
    return bad ? { cls: "wait", text: `${bad} hidden` } : goingLive(b) ? { cls: "making", text: "Going live" } : { cls: "ready", text: "Live" };
  }
  const c = reviewCounts(b);
  if (c.review) return { cls: "ready", text: `${c.review} to review` };
  if (c.sending && destOf(b) !== "store") return { cls: "making", text: "Sending" };
  if (c.redoing) return { cls: "making", text: "Redoing" };
  if (c.approved) return { cls: "wait", text: `${c.approved} not sent` };
  if (c.changes) return { cls: "wait", text: "Change asked" };
  return { cls: "ready", text: c.all ? "Done" : "Ready" };
}

// ------------------------------------------------------------------ views
function route() {
  const hash = location.hash || "#/";
  if (hash.startsWith("#/join/")) return renderJoin(hash.slice(7));
  if (hash.startsWith("#/password")) return renderPassword(hash.slice(11));
  if (!S.user) return renderSignIn();
  if (S.notWholesaler) return renderNotWholesaler();
  if (!S.companies) return renderWaiting();
  if (!S.co || hash.startsWith("#/companies")) {                               // before anything else: which company
    renderCompanies();
    if (S.co) loadCompanies().then(() => { if (location.hash.startsWith("#/companies") && !$(".scrim")) renderCompanies(); });      // the counts of right now
    return;
  }
  const home = hash === "#/" || hash === "#";
  if (S.co === "all" && !home) { location.hash = "#/"; return; }
  if (home && S.fromAll) return pick("all");
  if (hash.startsWith("#/style")) return renderStyle(hash);
  if (hash.startsWith("#/colours")) return renderMissing(hash);      // Missing colours (Desk #929)
  if (hash.startsWith("#/categories")) return renderCategories();
  if (hash.startsWith("#/social")) return renderSocial(hash);        // social media (Desk #1142)
  if (hash.startsWith("#/post/")) return renderPost(hash);
  if (hash.startsWith("#/links")) return renderLinks();              // published links (Desk #1106)
  if (hash.startsWith("#/messages")) return renderMessages();        // "your batch is ready" (Desk #1141)
  if (hash.startsWith("#/batch")) return renderBatch();
  if (hash.startsWith("#/b/")) return renderDetail();
  return renderHome();
}
window.addEventListener("hashchange", route);

function mount(...nodes) { const app = $("#app"); app.replaceChildren(...nodes); window.scrollTo(0, 0); }
function remount(...nodes) { const y = window.scrollY; $("#app").replaceChildren(...nodes); window.scrollTo(0, y); }   // same screen again: keep the place

// ---- sign in
function renderSignIn(msg = "") {
  const email = h("input", { class: "field", type: "text", placeholder: "Store login (e.g. square)", autocomplete: "username", required: true,
    autocapitalize: "none", autocorrect: "off", spellcheck: "false" });
  const pass = h("input", { class: "field", type: "password", placeholder: "Password", autocomplete: "current-password", required: true });
  const err = h("div", { class: "err-line" }, msg);
  const btn = h("button", { class: "btn primary wide", type: "submit" }, "Sign in");
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
    let login = email.value.trim().toLowerCase();
    if (login && !login.includes("@")) login += "@oggiwholesale.app";     // store logins are short names (square → square@oggiwholesale.app)
    const { error } = await sb.auth.signInWithPassword({ email: login, password: pass.value });
    btn.disabled = false; btn.textContent = "Sign in";
    if (error) err.textContent = /invalid/i.test(error.message) ? "Wrong login or password." : error.message;
  } }, email, pass, err, btn);
  mount(h("div", { class: "signin" },
    h("div", { class: "logo" }),
    h("div", { class: "t-display" }, "Estalon"),
    h("div", { class: "t-body", style: { color: "var(--muted)", marginTop: "6px" } }, "Product photos in. Studio images out."),
    form,
    h("div", { class: "t-small", style: { marginTop: "18px", textAlign: "center" } }, "Use the same login as your OGGI wholesale store."),
    h("button", { class: "btn ghost wide", style: { marginTop: "8px" }, onclick: () => { location.hash = "#/password"; } }, "Change password"),
  ));
}
// ---- change your own password (Desk #901): /estalon/#/password or #/password/<username>. Needs the current password.
// Uses its own in-memory client, so whoever is signed in on this phone stays signed in.
function renderPassword(name = "") {
  const field = (type, label, autocomplete, value = "") => h("input", { class: "field", type, placeholder: label, "aria-label": label, autocomplete, value, required: true,
    autocapitalize: "none", autocorrect: "off", spellcheck: "false" });
  const user = field("text", "Username", "username", /^[a-z0-9-]{2,30}$/.test(name) ? name : "");
  const old = field("password", "Current password", "current-password");
  const a = field("password", "New password (8 or more characters)", "new-password");
  const b = field("password", "Type the new password again", "new-password");
  const err = h("div", { class: "err-line", role: "alert" });
  const label = "Change password";
  const btn = h("button", { class: "btn primary wide", type: "submit" }, label);
  const page = (title, sub, ...rest) => mount(h("div", { class: "signin" }, h("div", { class: "logo" }), h("div", { class: "t-title" }, title),
    h("div", { class: "t-body", style: { color: "var(--muted)", marginTop: "8px" } }, sub), ...rest));
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (a.value.length < 8 || new TextEncoder().encode(a.value).length > 72) { err.textContent = "Use 8 to 72 characters for the new password."; return; }
    if (a.value !== b.value) { err.textContent = "The two new passwords are not the same."; return; }
    err.textContent = ""; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
    const stop = (msg) => { btn.disabled = false; btn.textContent = label; err.textContent = msg; };
    let login = user.value.trim().toLowerCase();
    if (!login.includes("@")) login += "@oggiwholesale.app";
    const one = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "estalon-password" } });
    const s = await one.auth.signInWithPassword({ email: login, password: old.value });
    if (s.error) return stop(/invalid/i.test(s.error.message) ? "Wrong username or current password." : "Couldn't check it. Check your internet and try again.");
    const r = await one.auth.updateUser({ password: a.value });
    await one.auth.signOut({ scope: "local" }).catch(() => {});
    if (r.error) return stop(/different/i.test(r.error.message) ? "The new password is the same as the old one." : r.error.message);
    page("Password changed", "Use the new password in Estalon and in the wholesale app.",
      h("button", { class: "btn primary wide", style: { marginTop: "24px" }, onclick: () => { location.hash = "#/"; if (S.user) refresh(); } }, "Open Estalon"));
  } }, user, old, a, b, err, btn);
  page("Change your password", "It changes for both Estalon and your wholesale store.", form);
}
// ---- a join link: a new wholesaler picks a username + password and gets their store + Estalon (migration 164, Desk #901)
async function renderJoin(code) {
  const frame = (title, sub, ...rest) => mount(h("div", { class: "signin" }, h("div", { class: "logo" }), h("div", { class: "t-title" }, title),
    h("div", { class: "t-body", style: { color: "var(--muted)", marginTop: "8px" } }, sub), ...rest));
  const one = (label, onclick) => h("button", { class: "btn primary wide", style: { marginTop: "24px" }, onclick }, label);
  const dead = () => frame("This link no longer works", "It was already used, or it has expired. Ask OGGI for a new one.", one("Go to sign in", () => { location.hash = "#/"; }));
  frame("One moment", "Opening your link.");
  const { data, error } = await sb.rpc("v2_store_link_peek", { p_code: code });
  if (error) return frame("Couldn't open the link", "Check your internet, then try again.", one("Try again", () => renderJoin(code)));
  if (!data?.ok) return dead();
  const user = h("input", { class: "field", type: "text", placeholder: "Username (e.g. speedx)", "aria-label": "Username", autocomplete: "username", autocapitalize: "none", autocorrect: "off",
    spellcheck: "false", maxlength: 30, required: true, oninput: () => { user.value = user.value.toLowerCase().replace(/\s+/g, "-"); } });
  const a = h("input", { class: "field", type: "password", placeholder: "Password (8 or more characters)", "aria-label": "Password", autocomplete: "new-password", required: true });
  const b = h("input", { class: "field", type: "password", placeholder: "Type the password again", "aria-label": "Type the password again", autocomplete: "new-password", required: true });
  const err = h("div", { class: "err-line", role: "alert" });
  const label = "Create my account";
  const btn = h("button", { class: "btn primary wide", type: "submit" }, label);
  const WHY = { username: "Use 3 to 30 letters, numbers or dashes for the username.", length: "Use 8 to 72 characters for the password.",
    taken: "That username is taken. Try another one.", too_many: "Too many tries. Wait 15 minutes." };
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(user.value)) { err.textContent = WHY.username; return; }
    if (a.value.length < 8) { err.textContent = "Use at least 8 characters for the password."; return; }
    if (a.value !== b.value) { err.textContent = "The two passwords are not the same."; return; }
    err.textContent = ""; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
    const r = await sb.rpc("v2_store_link_join", { p_code: code, p_username: user.value, p_password: a.value });
    if (r.error || !r.data?.ok) {
      if (r.data?.error === "dead") return dead();
      btn.disabled = false; btn.textContent = label;
      err.textContent = WHY[r.data?.error] || "Couldn't create it. Check your internet and try again.";
      return;
    }
    history.replaceState(null, "", "#/");
    const s = await sb.auth.signInWithPassword({ email: r.data.login, password: a.value });
    route();
    if (s.error) toast("Account created. Sign in with it now.");
  } }, user, a, b, err, btn);
  frame(`Welcome, ${data.brand}`, "Choose your username and password. They open both Estalon and your wholesale store.", form);
}
function renderWaiting() {
  mount(h("div", { class: "signin", style: { textAlign: "center" } }, S.noNet
    ? [h("div", { class: "t-title" }, "No connection"), h("button", { class: "btn primary wide", style: { marginTop: "18px" }, onclick: () => { S.noNet = false; renderWaiting(); start(); } }, "Try again")]
    : h("span", { class: "spin", style: { margin: "0 auto" } })));
}
function renderNotWholesaler() {
  mount(h("div", { class: "signin" },
    h("div", { class: "logo" }),
    h("div", { class: "t-title" }, "This account can't make images"),
    h("div", { class: "t-body", style: { color: "var(--muted)", margin: "8px 0 24px" } }, "Estalon is for wholesaler accounts. Sign in with your store's owner account."),
    h("button", { class: "btn ghost wide", onclick: async () => { await sb.auth.signOut(); S.notWholesaler = false; } }, "Sign out"),
  ));
}

// ---- home
function batchCard(b, i) {
  const items = b.items || [];
  const imgs = items.flatMap((x) => (x.images || []).map((m) => m.url)).filter(Boolean);
  const tiles = (imgs.length ? imgs : items.map((x) => x.photo || x.photos?.[0]).filter(Boolean)).slice(0, 4);
  const st = batchState(b);
  const nImg = items.reduce((n, x) => n + (x.images || []).length, 0);
  const when = new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return h("button", { class: "batch-card", style: { animationDelay: `${Math.min(i, 6) * 40}ms` }, onclick: () => (b.co ? openFromAll(b) : (location.hash = `#/b/${b.id}`)) },
    h("div", { class: "mosaic" }, [0, 1, 2, 3].map((k) => picBg(h("div"), tiles[k], 240))),
    h("div", { class: "meta" },
      h("div", { class: "grow" },
        b.co ? h("div", { class: "co-tag" }, companyName(b.co)) : null,
        h("div", { class: "t-head" }, `${items.length} product${items.length === 1 ? "" : "s"} · ${nImg} image${nImg === 1 ? "" : "s"}`),
        h("div", { class: "t-small" }, `${when} · ${destName(b)} · ${items.slice(0, 3).map((x) => x.code).join(", ")}${items.length > 3 ? "…" : ""}`)),
      h("span", { class: `pill ${st.cls}` }, st.text)));
}
function renderHome() {
  if (location.hash && location.hash !== "#/" && location.hash !== "#") return;
  if (!S.co) return;
  const every = S.co === "all";
  const started = (d) => d.products.some((p) => p.phase !== "editing" || p.photos.length || p.code);
  const going = S.drafts.filter((d) => !d.closed && (every || d.wid === S.co) && started(d));
  const cap = S.cap;
  const capLine = cap ? (() => {
    const c = Number(cap.cap || 0), u = Number(cap.used || 0);
    if (!c) return h("div", { class: "cap-line" }, h("span", { class: "pill wait" }, "Monthly limit not set"),
      h("span", { class: "t-small" }, "Products wait until OGGI sets your limit."));
    return h("div", { class: "cap-line" },
      h("span", { class: "t-small", style: { color: "var(--ink-2)", fontWeight: 600 } }, `${Math.max(c - u, 0)} items left`),
      h("div", { class: "meter" }, h("b", { style: { width: `${Math.min(100, 100 * u / c)}%` } })),
      h("span", { class: "t-small" }, `${u} / ${c} · ${cap.month || ""}`));
  })() : h("div", { style: { height: "22px" } });

  const list = h("div");
  if (!S.loaded) list.append(h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  else if (!S.batches.length) list.append(h("div", { class: "empty t-body" }, "Your batches will show up here."));
  S.batches.forEach((b, i) => list.append(inShopOf(b, () => batchCard(b, i))));

  const pending = S.drafts.filter((x) => x.closed).flatMap((x) => x.products).filter((p) => p.phase !== "sent" && p.phase !== "error").length;
  mount(
    h("div", { class: "bar" },
      h("div", { class: "wordmark grow" }, h("i"), "Estalon"),
      companyChip(),
      h("button", { class: "icon-btn", "aria-label": "Sign out", html: I.out, onclick: signOutSheet })),
    h("div", { class: "page" },
      going.map((d) => h("button", { class: "resume", onclick: () => pick(d.wid, "#/batch") },
        h("span", { class: "dot" }),
        h("div", { class: "grow" }, h("div", { class: "t-head" }, every ? `Continue your ${companyName(d.wid)} batch` : "Continue your batch"),
          h("div", { class: "t-small" }, `${d.products.filter((p) => p.phase !== "editing").length} product(s) added so far`)),
        h("span", { html: I.back, style: { transform: "rotate(180deg)", width: "20px", display: "grid" } }))),
      every ? h("div", { class: "co-strip", role: "navigation", "aria-label": "Companies" }, S.companies.map((c) => h("button", { class: "co-tile", onclick: () => pick(c.wid) }, companyArt(c),
        h("span", { class: "t-body" }, c.name), h("span", { class: "t-small" }, c.review ? `${c.review} to review` : companyLine(c))))) : null,
      every ? null : h("div", { class: "tabs-row", role: "navigation", "aria-label": "Tabs" }, styleTile()),
      every ? null : homeRow(),
      S.loaded && !every ? catsTile() : null,
      S.loaded && !every ? socialTile() : null,
      S.loaded && !every ? linksTile() : null,
      S.loaded && !every ? messagesTile() : null,
      h("button", { class: "hero-create", onclick: createBatch },
        h("span", { class: "blob b1" }), h("span", { class: "blob b2" }),
        h("div", { class: "plus", html: I.plus }),
        h("div", { class: "t-title" }, "Create new batch"),
        h("div", { class: "sub" }, "Add your products — the images start right away")),
      capLine,
      pending ? h("div", { class: "upbar" }, h("span", { class: "spin" }), `Sending ${pending} product${pending === 1 ? "" : "s"} in the background…`) : null,
      h("div", { class: "section-h" }, h("div", { class: "t-label" }, every ? "Batches of all companies" : "Your batches")),
      list, S.loaded && !every ? archivedRow(S.archived) : null));
}
function createBatch() {
  if (S.co === "all") return askCompany("Which company is this batch for?", (wid) => { pick(wid); createBatch(); });
  const d = openDraft();
  if (d && !d.products.some((p) => p.phase !== "editing" || p.photos.length || p.code)) { location.hash = "#/batch"; return; }
  if (d) closeDraft(d);
  newDraft();
  location.hash = "#/batch";
}
function closeDraft(d) {
  const a = activeProduct(d);
  if (a && !a.photos.length && !a.code.trim()) d.products = d.products.filter((p) => p !== a);
  d.closed = true;
  if (!d.products.length) S.drafts = S.drafts.filter((x) => x !== d);
  saveDrafts(true);
  send();
}
function signOutSheet() {
  sheet("Sign out?", "Products that are still sending will continue the next time you sign in.", [
    ["Sign out", "primary", async () => { await sb.auth.signOut(); }],
    ["Cancel", "ghost", null],
  ]);
}
function sheet(title, body, buttons) {
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog" },
      h("div", { class: "grab" }),
      h("div", { class: "t-title" }, title),
      body ? h("div", { class: "t-body", style: { color: "var(--ink-2)", marginTop: "6px" } }, body) : null,
      h("div", { class: "btns" }, buttons.map(([label, kind, fn]) =>
        h("button", { class: `btn wide ${kind}`, onclick: () => { scrim.remove(); fn?.(); } }, label)))));
  document.body.append(scrim);
}

// ---- the batch (the main screen)
let formEl = null, formProduct = null;
function renderBatch() {
  let d = openDraft();
  if (!d) d = newDraft();
  if (!d.dest) return renderDest(d);
  if (!activeProduct(d)) d.products.push(newProduct(d.products[d.products.length - 1]));
  formProduct = activeProduct(d);
  const n = d.products.indexOf(formProduct) + 1;
  mount(
    h("div", { class: "bar lined" },
      h("button", { class: "icon-btn", "aria-label": "Save and exit", html: I.back, onclick: exitBatch }),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, "New batch"),
        h("div", { class: "t-small", id: "batchSub" }, "")),
      h("button", { class: "dest-chip", "aria-label": "Where this batch goes", onclick: () => {
        if (d.products.some((p) => p.phase !== "editing")) return toast(`This batch goes to ${destName(d)} — start a new batch for somewhere else.`);
        d.dest = null; saveDrafts(); renderBatch();
      } }, h("span", { html: place(d.dest).icon }), placesOf(d).length > 1 ? `${place(d.dest).name} +${placesOf(d).length - 1}` : place(d.dest).name),
    ),
    h("div", { class: "page" },
      h("div", { id: "boardRow" }),
      h("div", { id: "sentList" }),
      formEl = buildForm(formProduct, n),
      h("div", { class: "next-wrap" },
        h("button", { class: "next-plus", "aria-label": `Add product ${n + 1}`, html: I.plus, onclick: nextProduct }),
        h("div", { class: "t-small", id: "nextLbl" }, `Send product ${n} and add product ${n + 1}`))),
    h("div", { class: "dock" }, h("div", { class: "inner" },
      h("div", { class: "upbar", id: "dockInfo" }),
      h("button", { class: "btn ghost wide", onclick: exitBatch }, "Save & exit"))),
  );
  renderSent(); renderDockInfo(); renderBoardRow();
  if (!boards().length) loadBoards().then(renderBoardRow).catch(() => {});
}
// ---- the mood board of this batch (Desk #914). It can change until the first product is sent: it belongs to the whole batch.
const mainBoard = () => boards().find((b) => b.is_main) || boards()[0] || null;
const boardOf = (d) => boards().find((b) => String(b.id) === String(d.board)) || null;
const boardLocked = (d) => d.products.some((p) => p.phase !== "editing" && p.phase !== "error");
function boardOptions(d, after) {
  return h("div", { class: "kinds b-pick" }, boards().map((b) => {
    const on = String(b.id) === String(d.board);
    return h("button", { type: "button", class: `kind ${on ? "on" : ""}`, "aria-pressed": on ? "true" : "false", onclick: () => { d.board = b.id; d.boardName = boardName(b); saveDrafts(); after(); } },
      boardArt(b, "sm"),
      h("span", { class: "grow" }, h("div", { class: "name" }, boardName(b)), h("div", { class: "b-tags" }, boardTags(b)),
        h("div", { class: "desc" }, studying(b) ? "Studying the photos. The batch waits for it." : boardLine(b))),
      h("span", { class: "box round", html: I.check }));
  }));
}
// the same choice as a row of pictures (first screen of a new batch)
function boardStrip(d, after) {
  return h("div", { class: "b-strip", role: "group", "aria-label": "Mood board" }, boards().map((b) => {
    const on = String(b.id) === String(d.board);
    return h("button", { type: "button", class: `b-tile ${on ? "on" : ""}`, "aria-pressed": on ? "true" : "false", onclick: () => { d.board = b.id; d.boardName = boardName(b); saveDrafts(); after(); } },
      h("div", { class: "b-pic" }, boardArt(b, "wide"), h("span", { class: "box round", html: I.check })),
      h("div", { class: "name" }, boardName(b)), h("div", { class: "b-tags" }, boardTags(b)),
      studying(b) ? h("div", { class: "t-small" }, "Studying…") : null);
  }));
}
function boardSheet(d) {
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet tall", role: "dialog", "aria-label": "Mood board" }, h("div", { class: "grab" }), h("div", { class: "t-title", style: { marginBottom: "14px" } }, "Mood board for this batch"),
      boardOptions(d, () => { scrim.remove(); renderBoardRow(); })));
  document.body.append(scrim);
}
let hintOff = null;             // "no thanks" to a suggestion, for that board and product
function renderBoardRow() {
  const box = $("#boardRow"), d = openDraft(), p = formProduct;
  if (!box || !d) return;
  if (!d.board) { const m = mainBoard(); if (!m) return box.replaceChildren(); d.board = m.id; d.boardName = boardName(m); saveDrafts(); }
  const b = boardOf(d), locked = boardLocked(d);
  const fit = !locked && p ? boardFor(`${p.dept === "shoes" ? "shoe" : p.dept === "accessories" ? "accessory" : ""} ${p.catWords || ""} ${p.note} ${p.code}`, d.board) : null;
  const row = h("button", { class: "b-row", "aria-label": "Mood board of this batch", onclick: () => locked ? toast("This batch already started with this board. Start a new batch for another one.") : boardSheet(d) },
    b ? boardArt(b, "sm") : null,
    h("div", { class: "grow" }, h("div", { class: "t-small" }, "Mood board"), h("div", { class: "name" }, b ? boardName(b) : d.boardName || "Picked board", b ? boardTags(b) : null)),
    locked ? null : h("span", { class: "b-chg" }, "Change"));
  const key = fit ? `${fit.id}:${p.key}` : "";
  box.replaceChildren(row);
  $("#boardHint")?.replaceChildren(...(fit && hintOff !== key ? [h("div", { class: "b-hint" }, boardArt(fit, "sm"),
    h("div", { class: "grow" }, "Use your board for ", h("b", {}, fit.use_for.toLowerCase()), "?"),
    h("button", { class: "btn primary sm", type: "button", onclick: () => { d.board = fit.id; d.boardName = boardName(fit); saveDrafts(); renderBoardRow(); toast(`This batch uses ${boardName(fit)}`); } }, "Use it"),
    h("button", { class: "icon-btn", type: "button", "aria-label": "No thanks", html: I.x, onclick: () => { hintOff = key; renderBoardRow(); } }))] : []));
}
// ---- "Where is this batch going?" (asked once per batch, before the first product)
function renderDest(d) {
  let info = S.destInfo || {}, chose = !!d.dest;
  let pick = d.dest || (DEST[info.last] ? info.last : "store");
  // several places at once: ticks instead of one choice, what was ticked last time is ticked already
  const usual = () => new Set(d.places?.length ? d.places : (info.last_places || []).filter((id) => DEST[id] || (info.messages || []).includes(id)).concat(info.last_places?.length ? [] : [pick]));
  let ticks = usual();
  const many = () => !!info.connected && !S.shop, on = (id) => (many() ? ticks.has(id) : pick === id);
  const offered = () => (many() ? ORDER.filter((id) => DEST[id] || (info.messages || []).includes(id)).map((id) => [id, place(id)]) : Object.entries(DEST));
  const wa = h("input", { class: "field", type: "tel", inputmode: "tel", placeholder: "Your WhatsApp number, e.g. 961 70 123 456", value: d.wa || info.wa || "" });
  const list = h("div", { class: "kinds dest-list" });
  const waBox = h("div", { class: "dest-wa" });
  const paint = () => {
    list.replaceChildren(...offered().map(([id, x]) => h("button", { type: "button", class: `kind ${on(id) ? "on" : ""}`, "aria-pressed": on(id) ? "true" : "false",
      onclick: () => { if (many()) { if (!ticks.delete(id)) ticks.add(id); } else pick = id; chose = true; paint(); } },
      h("span", { class: "ico", html: x.icon }),
      h("span", { class: "grow" }, h("div", { class: "name" }, x.name), h("div", { class: "desc" }, x.desc)),
      h("span", { class: "box", html: I.check }))));
    waBox.replaceChildren();
    if (on("whatsapp")) {
      if (info.wa_target) waBox.append(h("div", { class: "t-small" }, `They'll be sent to your "${info.wa_target}" chat.`));
      else waBox.append(h("div", { class: "t-label", style: { margin: "4px 0 8px" } }, "Send them to"), wa);
    }
  };
  paint();
  if (!S.destInfo) loadDest().then(() => {                 // straight in from another company: this one's usual place arrives a moment later
    if (!S.destInfo || !list.isConnected) return;
    info = S.destInfo; if (!chose && DEST[info.last]) pick = info.last;
    if (!chose) ticks = usual();
    if (many()) $("#destSub")?.replaceChildren("Tick one or more. Each place gets the images once.");
    wa.value ||= info.wa || ""; paint();
  });
  const moods = h("div", {}, h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  const paintMoods = () => {
    if (!boards().length) return;
    if (!boardOf(d)) { const m = mainBoard(); d.board = m.id; d.boardName = boardName(m); saveDrafts(); }
    const x = $(".b-strip")?.scrollLeft || 0;
    moods.replaceChildren(boardStrip(d, paintMoods));
    moods.firstChild.scrollLeft = x;
  };
  paintMoods();
  loadBoards(true).then(paintMoods).catch(() => { if (!boards().length) moods.replaceChildren(h("div", { class: "t-small" }, "Couldn't load your boards. Main is used.")); });
  const go = () => {
    if (many() && !ticks.size) return toast("Tick at least one place.");
    if (on("whatsapp") && !info.wa_target) {
      const digits = wa.value.replace(/[^0-9]/g, "").replace(/^00/, "");
      if (digits.length < 10) { toast("Add your WhatsApp number with the country code (e.g. 961…)"); wa.focus(); return; }
      d.wa = digits;
    }
    d.places = many() ? ORDER.filter((id) => ticks.has(id)) : null;
    d.dest = d.places ? d.places[0] : pick; saveDrafts(); renderBatch();
  };
  mount(
    h("div", { class: "bar lined" },
      h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => { closeDraft(d); location.hash = "#/"; } }),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, "New batch"), h("div", { class: "t-small" }, "Step 1 of 2"))),
    h("div", { class: "page" },
      h("div", { class: "t-title", style: { margin: "10px 2px 4px" } }, "Where is this batch going?"),
      h("div", { class: "t-small", id: "destSub", style: { margin: "0 2px 16px" } }, many() ? "Tick one or more. Each place gets the images once." : "Estalon makes the images, then sends them there."),
      list, waBox,
      h("div", { class: "t-title", style: { margin: "24px 2px 4px" } }, "Which mood board?"),
      h("div", { class: "t-small", style: { margin: "0 2px 12px" } }, "The look of the hero photo, for this batch only."),
      moods),
    h("div", { class: "dock" }, h("div", { class: "inner" }, h("button", { class: "btn primary wide", onclick: go }, "Continue"))));
}

function renderDockInfo() {
  const el = $("#dockInfo");
  const sub = $("#batchSub");
  const d = openDraft();
  const all = S.drafts.flatMap((x) => x.products);
  const up = all.flatMap((p) => p.photos).filter((x) => ["uploading", "queued", "preparing"].includes(x.state)).length;
  const waiting = all.filter((p) => p.phase === "queued" || p.phase === "sending").length;
  if (el) {
    el.replaceChildren();
    if (up || waiting) el.append(h("span", { class: "spin" }),
      up ? `Uploading ${up} photo${up === 1 ? "" : "s"}` : "", up && waiting ? " · " : "",
      waiting ? `${waiting} product${waiting === 1 ? "" : "s"} waiting to send` : "");
  }
  if (sub && d) {
    const sent = d.products.filter((p) => p.phase === "sent").length;
    sub.textContent = sent ? `${sent} sent to Estalon` : "Each product starts when you tap +";
  }
}
function renderSent() {
  const box = $("#sentList");
  if (!box) return;
  const d = openDraft();
  if (!d) return;
  box.replaceChildren(...d.products.filter((p) => p.phase !== "editing").map((p, i) => {
    const si = serverItem(p.key);
    let st;
    if (p.phase === "error") st = { cls: "bad", text: p.error || "Couldn't send" };
    else if (p.phase === "queued") {
      const left = p.photos.filter((x) => x.state !== "done" && x.state !== "error").length;
      st = { cls: "go", text: p.talking && !left ? "Writing down what you said…" : left ? `Uploading photos · ${p.photos.length - left} of ${p.photos.length}` : "Sending…", p: .03 };
    } else if (p.phase === "sending") st = { cls: "go", text: "Sending…", p: .05 };
    else if (si) st = itemState(si, { channel: d.dest });
    else st = { cls: "go", text: "Sent — starting", p: .06 };
    const thumbPh = p.photos.find((x) => S.blobUrls.has(x.id));
    const th = (thumbPh && S.blobUrls.get(thumbPh.id)) || si?.photo || si?.photos?.[0];
    const imgs = (si?.images || []).map((m) => m.url).filter(Boolean);
    return h("div", { class: "sent", onclick: p.phase === "error" ? () => reopen(p) : null },
      picBg(h("div", { class: `th ${st.cls === "go" ? "shine" : ""}` }), th, 240),
      h("div", { class: "grow" },
        h("div", { class: "code" }, `${d.products.indexOf(p) + 1}. ${p.code}`),
        h("div", { class: "st" }, h("span", { class: `dot-s ${st.cls}` }), st.text),
        st.cls === "go" ? h("div", { class: "bar-p" }, h("b", { style: { width: `${Math.round((st.p || 0) * 100)}%` } })) : null,
        imgs.length ? h("div", { class: "imgs" }, imgs.map((u, k) => picImg(h, u, 240, { onclick: (e) => { e.stopPropagation(); viewer(imgs.map((x) => ({ url: x })), k); } }))) : null));
  }));
}
function reopen(p) {
  sheet(`${p.code || "This product"} wasn't sent`, p.error, [
    ["Try again", "primary", () => { p.phase = "queued"; p.error = ""; p.photos.forEach((x) => { if (x.state === "error") { x.state = "queued"; x.tries = 0; } }); saveDrafts(); renderSent(); pump(); }],
    ["Remove it", "ghost", () => { const d = openDraft(); d.products = d.products.filter((x) => x !== p); saveDrafts(); renderSent(); }],
  ]);
}

function buildForm(p, n) {
  const auto = !!S.shop && openDraft()?.dest === "store", siteForm = !!S.site && openDraft()?.dest === "store";
  const card = h("div", { class: "prod" });
  const err = h("div", { class: "err-line", id: "formErr" });
  const code = h("input", { class: "field code-field", placeholder: "e.g. TR-2041", value: p.code, autocapitalize: "characters", autocomplete: "off", spellcheck: "false",
    oninput: (e) => { p.code = e.target.value; code.classList.remove("bad"); saveDrafts(); } });
  const note = h("textarea", { class: "field", placeholder: "What is it made of? e.g. 100% cotton, fleece inside, metal zip. Anything else we should know.",
    oninput: (e) => { p.note = e.target.value; saveDrafts(); renderBoardRow(); } });
  note.value = p.note;
  const talk = talkRow({ kind: "product", busy: (on) => { p.talking = on; saveDrafts(); if (!on) send(); },
    add: (t) => { p.note = joinWords(p.note, t); saveDrafts(); if (formProduct === p && formEl?._note) formEl._note.value = p.note; renderBoardRow(); } });
  const colourIn = h("input", { class: "field", placeholder: "Type a colour", enterkeyhint: "done",
    onkeydown: (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addColour(colourIn.value); colourIn.value = ""; } } });
  const sizeIn = h("input", { class: "field", placeholder: "Other size (e.g. 38, 40)", enterkeyhint: "done",
    onkeydown: (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addSize(sizeIn.value); sizeIn.value = ""; } } });
  function addColour(v) {
    v.split(",").map((x) => x.trim()).filter(Boolean).forEach((x) => {
      const nice = x.replace(/\b\w/g, (c) => c.toUpperCase());
      if (!p.colours.some((c) => c.toLowerCase() === nice.toLowerCase())) p.colours.push(nice);
    });
    saveDrafts(); renderColours(); renderKinds();
  }
  function addSize(v) {
    v.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean).forEach((x) => { if (!p.sizes.includes(x)) p.sizes.push(x); });
    saveDrafts(); renderSizes();
  }
  card.append(
    h("div", { class: "prod-h" }, h("div", { class: "num" }, h("b", {}, n), h("span", { class: "t-head" }, `Product ${n}`)),
      h("span", { class: "t-small", id: "imgTotalTop" })),
    h("div", { class: "block" }, h("div", { class: "t-label" }, "Photos", h("span", { id: "phCount" })), h("div", { class: "photos", id: "phGrid" })),
    missingBlock(p, saveDrafts),
    h("div", { class: "block" }, h("div", { class: "t-label" }, "Code"), code,
      auto ? h("div", { class: "t-small", style: { marginTop: "6px" } }, "The 7-digit item code, or the barcode on the tag. It has to match your system.") : null),
    auto ? "" : h("div", { class: "block" }, h("div", { class: "t-label" }, siteForm ? "Price on the website" : "Wholesale price", siteForm ? null : h("span", {}, "optional")),
      h("div", { class: "price-row" }, h("span", { class: "cur" }, "$"),
        h("input", { class: "field", type: "text", inputmode: "decimal", placeholder: siteForm ? "e.g. 84" : "e.g. 12.50 per piece", value: p.price || "",
          oninput: (e) => { p.price = e.target.value.replace(/[^0-9.]/g, ""); saveDrafts(); } })),
      h("div", { class: "t-small", style: { marginTop: "6px" } }, siteForm ? `What a customer pays on the ${S.site.name}. Without it the product waits there as a draft.` : S.destInfo?.connected ? "With a price, it goes on sale once you approve its photos. You can also add the price later in your store."
        : "With a price, the product shows in your store as soon as you add its images. Without one it is saved hidden until you add a price.")),
    h("div", { class: "block" }, h("div", { class: "t-label" }, "Category"),
      picker(p, { site: auto, changed: () => { saveDrafts(); renderSizes(); renderBoardRow(); const e = $("#formErr"); if (e) e.textContent = ""; } })),
    auto ? "" : h("div", { class: "block" }, h("div", { class: "t-label" }, "Sizes"), h("div", { class: "chips", id: "sizeChips" }),
      h("div", { class: "chip-input" }, sizeIn, h("button", { class: "btn ghost", type: "button", onclick: () => { addSize(sizeIn.value); sizeIn.value = ""; } }, "Add"))),
    h("div", { class: "block" }, h("div", { class: "t-label" }, "Additional info"), note, talk, h("div", { id: "boardHint" })),
    h("div", { class: "block" }, h("div", { class: "t-label" }, "What should we make?", h("span", {}, "as many as you want")), h("div", { class: "kinds", id: "kinds" }),
      h("div", { class: "total", id: "imgTotal" }), auto ? null : err),
    auto ? h("div", { class: "block" }, h("div", { class: "shop-note" }, h("span", { class: "ico", html: DEST.store.icon }),
        h("div", { class: "grow" }, h("div", { class: "t-head" }, S.shop.approve ? `You approve it, then it goes live on the ${S.shop.name}` : `Goes live on the ${S.shop.name} by itself`),
          h("div", { class: "t-small" }, S.shop.approve ? "The price, sizes and stock come from your system. It goes live once you approve all its images."
            : "The price, sizes and stock come from your system. Nothing to approve."))), err) : "",
  );
  // these need the card in the page to find their boxes
  queueMicrotask(() => { renderPhotos(); renderColours(); renderSizes(); renderKinds(); });
  card._code = code; card._note = note;
  return card;
}
function paintRing(ph) {
  const el = document.querySelector(`[data-ph="${ph.id}"] .fg`);
  if (el) el.style.strokeDashoffset = String(75.4 * (1 - Math.max(.04, ph.progress || 0)));
}
// Android 13+ opens its photo gallery, with no camera in it, for a plain "pick an image" button. Only an input marked
// capture opens the camera, so there is one input for each. They live outside the photo grid: the grid is redrawn while
// earlier photos upload, and a photo taken at that moment must still arrive.
const TOUCH = matchMedia("(any-pointer: coarse)").matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
const photoInputs = {};
let photoFor = null;            // the product that the open camera / gallery belongs to
function openPhotos(p, kind, own) {
  photoFor = p;
  // Camera = Estalon's own camera, which stays open for many photos; the phone's camera app only when that can't open.
  if (kind === "camera" && !own && hasCamera())
    return openCamera({ h, room: () => MAX_PHOTOS - p.photos.length, onShot: (f) => addPhotos(p, [f]), useOwn: () => openPhotos(p, "camera", true) });
  const inp = photoInputs[kind] ||= document.body.appendChild(h("input", { type: "file", accept: "image/*", hidden: true, "data-pick": kind,
    ...(kind === "camera" ? { capture: "environment" } : { multiple: true }),
    onchange: (e) => { const files = [...e.target.files]; e.target.value = ""; if (photoFor && files.length) addPhotos(photoFor, files); } }));
  inp.click();
}
function renderPhotos() {
  const p = formProduct, grid = $("#phGrid");
  if (!grid || !p) return;
  const tiles = p.photos.map((ph, i) => {
    const url = S.blobUrls.get(ph.id);
    return h("div", { class: "ph", "data-ph": ph.id },
      url ? h("img", { src: url, alt: "" }) : null,
      i === 0 ? h("span", { class: "main" }, "Main") : null,
      ph.state === "uploading" || ph.state === "queued" || ph.state === "preparing" ? h("div", { class: "veil", html:
        `<svg class="ring" viewBox="0 0 30 30"><circle class="bg" cx="15" cy="15" r="12"/><circle class="fg" cx="15" cy="15" r="12" stroke-dasharray="75.4" stroke-dashoffset="${75.4 * (1 - Math.max(.04, ph.progress || 0))}"/></svg>` }) : null,
      ph.state === "error" ? h("button", { class: "veil err", onclick: () => { ph.state = "queued"; ph.tries = 0; ph.err = ""; renderPhotos(); pump(); } }, ph.err || "Retry") : null,
      ph.state === "done" ? h("span", { class: "done", html: I.check }) : null,
      h("button", { class: "x", "aria-label": "Remove photo", html: I.x, onclick: () => {
        p.photos = p.photos.filter((x) => x !== ph);
        inMemory.delete(ph.id);
        idb.del("blobs", ph.id).catch(() => {});
        saveDrafts(); renderPhotos();
      } }));
  });
  if (p.photos.length < MAX_PHOTOS) {
    // On a phone or tablet: the camera and the gallery are two separate buttons (see photoInput).
    const tile = (kind, icon, text) => h("button", { class: "ph-add", type: "button", "data-add": kind, onclick: () => openPhotos(p, kind) }, h("div", {}, h("div", { html: icon }), text));
    if (TOUCH) tiles.push(tile("camera", I.camera, "Camera"), tile("gallery", I.image, "Gallery"));
    else tiles.push(tile("gallery", I.camera, p.photos.length ? "Add more" : "Add photos"));
  }
  grid.replaceChildren(...tiles);
  const c = $("#phCount");
  if (c) c.textContent = `${p.photos.length} / ${MAX_PHOTOS}`;
}
function renderColours() {
  const p = formProduct, box = $("#colChips"), sug = $("#colSuggest");
  if (!box) return;
  box.replaceChildren(...p.colours.map((c) => h("button", { type: "button", class: "chip on", onclick: () => { p.colours = p.colours.filter((x) => x !== c); saveDrafts(); renderColours(); renderKinds(); } },
    h("span", { class: "sw", style: { background: SWATCH[c.toLowerCase()] || "linear-gradient(135deg,#eee,#bbb)" } }), c, h("span", { class: "rm", html: I.x }))));
  sug.replaceChildren(...COLOUR_SUGGEST.filter((c) => !p.colours.includes(c)).map((c) =>
    h("button", { type: "button", class: "chip", onclick: () => { p.colours.push(c); saveDrafts(); renderColours(); renderKinds(); } },
      h("span", { class: "sw", style: { background: SWATCH[c.toLowerCase()] } }), c)));
}
function renderSizes() {
  const p = formProduct, box = $("#sizeChips");
  if (!box) return;
  const base = p.gender === "kids" ? SIZES_KIDS : SIZES_ADULT;
  const all = [...base, ...p.sizes.filter((s) => !base.includes(s))];
  box.replaceChildren(...all.map((s) => h("button", { type: "button", class: `chip ${p.sizes.includes(s) ? "on" : ""}`, onclick: () => {
    p.sizes = p.sizes.includes(s) ? p.sizes.filter((x) => x !== s) : [...p.sizes, s];
    p.sizesFrom = ""; saveDrafts(); renderSizes();
  } }, s)));
  // Desk #937 (17 Dec 2026): a 35 typed on one shoe was carried quietly onto the next two. Copying stays — it saves typing — but it says so.
  document.getElementById("sizesFrom")?.remove();
  if (p.sizesFrom && p.sizes.length) box.after(h("div", { id: "sizesFrom", class: "hint", role: "status", style: { display: "flex", gap: "10px", alignItems: "center", margin: "8px 0", padding: "10px 12px", borderRadius: "10px", background: "#fff7ed", color: "#9a3412", fontSize: "13.5px" } },
    h("span", { class: "grow" }, `Sizes copied from ${p.sizesFrom}: ${p.sizes.join(", ")}. Check them.`),
    h("button", { type: "button", class: "btn ghost", onclick: () => { p.sizes = []; p.sizesFrom = ""; saveDrafts(); renderSizes(); } }, "Clear")));
}
// how many of each (migration 181): as many heroes and close-ups as they want. The images of the colours follow from the photos and the written colours.
const oneSet = () => S.fixed || (!!S.shop && (openDraft()?.dest || "store") === "store");      // the same kinds for every product (Orca's website, SpeedX)
const MOST = 40;                // only against a slipped finger; the server has the same ceiling
function setOf(p) {
  return p.set ||= oneSet() ? { hero: 1, closeups: 3 } : { hero: p.styles.includes("hero") ? 1 : 0, closeups: p.styles.includes("closeup") ? 1 : 0 };
}
function stepper(label, n, set) {
  const put = (v) => { set(Math.min(MOST, Math.max(0, v || 0))); saveDrafts(); renderKinds(); $("#formErr").textContent = ""; };
  return h("div", { class: "step" },
    h("button", { type: "button", "aria-label": `One ${label} less`, disabled: n <= 0, html: I.minus, onclick: () => put(n - 1) }),
    h("input", { type: "text", inputmode: "numeric", maxlength: 2, value: n, "aria-label": `How many ${label} images`, onfocus: (e) => e.target.select(), onchange: (e) => put(parseInt(e.target.value, 10)) }),
    h("button", { type: "button", "aria-label": `One ${label} more`, disabled: n >= MOST, html: I.plus, onclick: () => put(n + 1) }));
}
function renderKinds() {
  const p = formProduct, box = $("#kinds");
  if (!box) return;
  const set = setOf(p), fixed = oneSet();
  const line = (ico, name, desc, on, end) => h("div", { class: `kind still ${on ? "on" : ""}` }, h("span", { class: "ico", html: I[ico] }), h("span", { class: "grow" }, h("div", { class: "name" }, name), h("div", { class: "desc" }, desc)), end);
  const each = S.shop ? "One for each colour in your photos, your system and the ones you wrote. Never twice" : "One for each colour in your photos, plus the ones you wrote. Never twice";
  box.replaceChildren(
    line("hero", "Hero", fixed ? "On a model, in a real place" : "Full body or mid shot, on a model", set.hero > 0, stepper("hero", set.hero, (v) => { set.hero = v; })),
    line("closeup", "Close-ups", "The details: fabric, print, buttons", set.closeups > 0, stepper("close-up", set.closeups, (v) => { set.closeups = v; })),
    ...(fixed ? [line("colour", "Colours", each, true, h("span", { class: "auto" }, "Automatic"))] : KINDS.filter((k) => !["hero", "closeup"].includes(k.id)).map((k) => {
      const on = p.styles.includes(k.id);
      return h("button", { type: "button", class: `kind ${on ? "on" : ""}`, "aria-pressed": on ? "true" : "false", onclick: () => {
        p.styles = on ? p.styles.filter((x) => x !== k.id) : [...p.styles, k.id];
        saveDrafts(); renderKinds(); $("#formErr").textContent = "";
      } }, h("span", { class: "ico", html: I[k.id] }), h("span", { class: "grow" }, h("div", { class: "name" }, k.name), h("div", { class: "desc" }, k.id === "colour" ? each : k.desc)), h("span", { class: "box", html: I.check }));
    })));
  const n = imageCount(p), per = fixed || p.styles.includes("colour"), label = per ? (n ? `${n} + 1 per colour` : "1 per colour") : `${n}`;
  $("#imgTotal").replaceChildren(h("span", {}, "Images for this product"), h("b", {}, label));
  const top = $("#imgTotalTop");
  if (top) top.textContent = n || per ? `${label}${per ? "" : n === 1 ? " image" : " images"}` : "";
}
function validate(p) {
  const live = p.photos.filter((x) => x.state !== "error");
  if (!live.length) return ["Add at least one photo of the product.", "#phGrid"];
  if (!p.code.trim()) { formEl?._code?.classList.add("bad"); return ["Add the item code.", ".code-field"]; }
  if (S.shop && openDraft()?.dest === "store" && !p.gender && !p.cat) return ["Pick a category.", "#seg"];
  if (!oneSet() && !stylesOf(p).length) return ["Pick at least one image to make.", "#kinds"];
  return null;
}
function nextProduct() {
  stopRecording();              // still talking: it ends here, and the product waits for the words
  const d = openDraft(), p = activeProduct(d);
  const bad = validate(p);
  if (bad) {
    $("#formErr").textContent = bad[0];
    toast(bad[0]);
    document.querySelector(bad[1])?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  p.photos = p.photos.filter((x) => x.state !== "error");
  p.asks = sendStyles(p); p.phase = "queued";
  if (d.products.filter((x) => x !== p).some((x) => x.code.trim().toLowerCase() === p.code.trim().toLowerCase()))
    toast(`Note: ${p.code} is already in this batch`);
  d.products.push(newProduct(p));
  saveDrafts(true);
  renderBatch();
  requestAnimationFrame(() => formEl.scrollIntoView({ behavior: "smooth", block: "start" }));
  pump();
}
function exitBatch() {
  stopRecording();
  const d = openDraft();
  if (!d) { location.hash = "#/"; return; }
  const p = activeProduct(d);
  const started = p && (p.photos.length || p.code.trim());
  const done = () => { closeDraft(d); location.hash = "#/"; refresh(); };
  if (!started) return done();
  if (!validate(p)) {
    p.photos = p.photos.filter((x) => x.state !== "error");
    p.asks = sendStyles(p); p.phase = "queued";
    d.products.push(newProduct(p));
    pump();
    return done();
  }
  sheet(`Product ${d.products.indexOf(p) + 1} isn't finished`, validate(p)[0] + " Everything you already added is sent.", [
    ["Keep editing", "primary", null],
    ["Discard it and exit", "ghost", () => {
      p.photos.forEach((x) => idb.del("blobs", x.id).catch(() => {}));
      d.products = d.products.filter((x) => x !== p);
      done();
    }],
  ]);
}

// ---- one batch (from the home list): per-image review (review.js)
let detailId = null;
function renderDetail() {
  const id = Number(location.hash.split("/")[2]);
  const b = S.batches.find((x) => Number(x.id) === id);
  const body = h("div", { class: "page" });
  if (!b) body.append(h("div", { class: "empty" }, S.loaded ? "This batch isn't here anymore." : h("span", { class: "spin", style: { margin: "0 auto" } })));
  else body.append(...renderReview(b), ...[shareBatch(b)].filter(Boolean).map((x) => h("div", { class: "rv-share" }, x)));
  const st = b ? batchState(b) : null;
  const same = detailId === id && $("#app .rv-page");
  detailId = id;
  body.classList.add("rv-page");
  (same ? remount : mount)(
    h("div", { class: "bar lined" },
      h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => location.hash = "#/" }),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, b ? `Batch · ${new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "Batch"),
        b ? h("div", { class: "t-small" }, `${(b.items || []).length} product${(b.items || []).length === 1 ? "" : "s"} · ${destName(b)}${b.board ? ` · ${b.board.name}` : ""}`) : null),
      st ? h("span", { class: `pill ${st.cls}` }, st.text) : null),
    body);
}
window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#/b/")) detailId = null; });
function rerender() { if (location.hash.startsWith("#/b/")) renderDetail(); else if (!location.hash || location.hash === "#/") renderHome(); }

// every image of a batch in one zip (zip.js; until Dec 26 2026 a library from another website, which the page's own safety rules never let in)
async function downloadAll(b, btn, only) {
  const list = (only || (b.items || []).flatMap((it) => (it.images || []).filter((m) => m.url).map((m) => ({ ...m, it }))))
    .map((m, k) => ({ url: m.url, name: `${m.it.code} · ${KIND_LABEL[m.slot] || m.slot} ${k + 1}.jpg` }));
  if (!list.length) return;
  const label = btn.textContent, say = (a, n) => btn.replaceChildren(h("span", { class: "spin" }), ` ${a} of ${n}`);
  btn.disabled = true; say(0, list.length);
  try {
    const r = await zipOf(list, say);
    if (r.lost === list.length) throw new Error("none");
    saveFile(r.blob, `Estalon batch ${new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}.zip`);
    if (r.lost) toast(`${r.lost} image${r.lost === 1 ? "" : "s"} did not load. Try again.`);
  } catch { toast("Couldn't download — try again"); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// ---- full-screen viewer (swipe or tap the sides)
function viewer(list, start) {
  let i = start;
  const img = h("img", { alt: "" });
  const cap = h("div", { class: "cap" });
  const count = h("div", { class: "t-small", style: { color: "rgba(255,255,255,.7)" } });
  const show = () => { sharp(img, list[i].url); warm([list[i + 1]?.url]); cap.textContent = list[i].label || ""; count.textContent = `${i + 1} / ${list.length}`; };
  let x0 = null;
  const stage = h("div", { class: "stage",
    ontouchstart: (e) => { x0 = e.touches[0].clientX; },
    ontouchend: (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { i = (i + (dx < 0 ? 1 : -1) + list.length) % list.length; show(); } },
    onclick: (e) => { const r = stage.getBoundingClientRect(); i = (i + (e.clientX > r.left + r.width / 2 ? 1 : -1) + list.length) % list.length; show(); } }, img);
  const v = h("div", { class: "viewer" },
    h("div", { class: "top" }, count, h("button", { class: "icon-btn", "aria-label": "Close", html: I.x, onclick: () => v.remove() })),
    stage, cap);
  document.body.append(v);
  show();
}

// ------------------------------------------------------------------ boot
async function deskHandoff() {
  const m = location.hash.match(/^#\/desk-in\/([0-9a-f]{48})$/);
  if (!m) return;
  history.replaceState(null, "", "/estalon/");
  try {
    const r = await fetch(`${SB_URL}/functions/v1/wholesale-desk-handoff`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SB_KEY }, body: JSON.stringify({ code: m[1] }) });
    const j = await r.json();
    if (j.token_hash) await sb.auth.verifyOtp({ type: "magiclink", token_hash: j.token_hash });
  } catch { /* falls through to the sign-in page */ }
}
let booted = false;
async function onUser(user) {
  if (booted && (S.user?.id ?? null) === (user?.id ?? null)) return;
  booted = true;
  S.user = user; S.co = null; S.wid = null; S.companies = null; S.shops = {}; S.fromAll = false; S.noNet = false; S.admin = false; S.notWholesaler = false; S.batches = []; S.loaded = false; S.drafts = []; S.destInfo = null; useShop(null);
  resetStyle(); resetColours(); resetCats(); resetLinks(); resetSocial(); resetMessages(); S.missKey = S.linkKey = S.socKey = S.msgKey = null; S.sawShop = false;
  S.keepAll = null;
  if (!user) {
    clearTimeout(pollT);
    try { Object.keys(sessionStorage).filter((k) => k.startsWith("estalon-co:")).forEach((k) => sessionStorage.removeItem(k)); } catch { /* private mode */ }      // signing in asks again
    return route();
  }
  const withTimeout = (pr, ms) => Promise.race([pr, sleep(ms).then(() => null)]);
  S.drafts = (await withTimeout(idb.get("kv", draftKey()).catch(() => null), 2500)) || [];
  // photos that were uploading when the app closed: start them again
  for (const d of S.drafts) for (const p of d.products) {
    if (p.phase === "sending") p.phase = "queued";
    p.talking = false;
    for (const ph of p.photos) {
      if (ph.state === "uploading" || ph.state === "preparing") ph.state = "queued";
      if (ph.state !== "done") ph.tries = 0;
      if (p.phase !== "sent") { const b = await withTimeout(idb.get("blobs", ph.id).catch(() => null), 2500); if (b) blobUrl(ph.id, b); }
    }
  }
  route();
  await start();
}
// the companies of this login; the one this tab was in; or the question
async function start() {
  const who = S.user?.id, ok = await loadCompanies();
  if (who !== S.user?.id) return;
  if (!ok) { S.noNet = true; return route(); }
  if (S.notWholesaler) return route();
  saveDrafts(); pump();                                                      // what was on its way carries on, whatever they pick
  let last = null;
  try { last = sessionStorage.getItem(coKey()); } catch { /* private mode */ }
  const known = (x) => S.companies.some((c) => c.wid === x);
  const co = known(last) || (last === "all" && S.companies.length > 1) ? last
    : S.companies.length === 1 || /[?&]from=shop/.test(location.hash) ? S.home : null;      // only one company, or a link from the store's own back end
  if (co) pick(co, location.hash || "#/"); else route();
}
initLinks({ h, sb, I, toast, mount, sheet, rerender, co: () => S.co, store: () => S.store });
initSocial({ h, sb, SB_URL, SB_KEY, HEADER, I, toast, mount, sheet, uid, rerender, stateOf, KIND_LABEL, wid: () => S.wid, co: () => S.co, store: () => S.store, batches: () => S.batches, loaded: () => S.loaded });
initMessages({ h, sb, I, toast, mount, sheet, co: () => S.co, store: () => S.store });
initCompanies({ h, sb, I, toast, mount, store: () => S.store, current: () => S.co, companies: () => S.companies || [], admin: () => S.admin, canSwitch: () => S.admin || (S.companies || []).length > 1,
  signOut: () => signOutSheet(), pick: (co) => pick(co, S.co || /^#\/companies/.test(location.hash) ? "#/" : location.hash || "#/"),
  reload: async (c) => { await loadCompanies(); if (!S.companies.some((x) => x.wid === c.wid)) S.companies.push({ wid: c.wid, name: c.name, batches: 0, review: 0, covers: [] }); } });
initStyle({ h, sb, SB_URL, SB_KEY, BUCKET, I, toast, mount, sheet, viewer, shrink, uid, wid: () => S.wid, co: () => S.co, HEADER, store: () => S.store });
initVoice({ h, sb, SB_URL, SB_KEY, toast });
initCategories({ h, sb, I, toast, mount, sheet, co: () => S.co, store: () => S.store });
initColours({ h, sb, SB_URL, BUCKET, I, toast, mount, remount, shrink, uid, hasCamera, openCamera, refresh: () => refresh(), wid: () => S.wid, co: () => S.co, HEADER, store: () => S.store });
initEdit({ h, sb, toast, refresh: () => refresh(), handsFree, onSite });
initReview({ onSite, siteItem, siteOf: () => S.site, h, sb, colourChip: itemChip, I, toast, sheet, refresh: () => refresh(), rerender, itemState, destOf, placesOf, destName, handsFree, approvesFirst, waitsApproval, shopItem, DEST, KIND_LABEL, downloadAll, batches: () => S.batches,
  leaveIfGone: (id) => { if (location.hash.startsWith("#/b/") && !S.batches.some((x) => Number(x.id) === Number(id))) location.hash = "#/"; } });      // its last item was archived (Desk #1281)
(async function boot() {
  await deskHandoff().catch(() => {});
  let user = null;
  try { const { data } = await sb.auth.getSession(); user = data?.session?.user || null; } catch { /* show sign-in */ }
  await onUser(user);
  sb.auth.onAuthStateChange((_e, session) => onUser(session?.user || null));
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/estalon/sw.js", { scope: "/estalon/" }).catch(() => {});
  window.addEventListener("online", pump);
})();
