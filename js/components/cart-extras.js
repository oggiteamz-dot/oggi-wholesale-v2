// =============================================================================
// OGGI Wholesale v2 — THE CART AS PRODUCT CARDS, ORDERS YOU CAN STILL CHANGE,
// AND THE ORDER DETAILS SHEET                         Chat 7, Desk #778, 12 Dec 2026
// =============================================================================
// Hadi, voice note 163 (Dec 10 2026):
//   07:10  "On the cart I see all my orders and I can edit them right here."
//   07:18  "In the order you see the pictures of every item."
// The brief's locked look: products are CARDS, never rows, and every screen
// that shows a product shows its image. Phone first, 360px wide.
// References (Mobbin, top apps): Thrive Market, Shipt, foodpanda, Taco Bell —
// one card per item, photo on the left, − qty + under the name, line total on
// the right, a small remove at the corner.
//
// HOW THIS STAYS ZERO-LOSS
// The cart screen (js/views/buyer.js cartView) is not rewritten. Its rows, its
// quantity box, its change handler, its notes, its price nudges, its summary
// and its submit are all exactly what they were. These helpers are called
// from ADDED lines and only:
//   decorateCartRow()  give a drawn row its photo and the classes the card
//                      layout hangs on;
//   addCartStepper()   wrap the existing number box in − / + buttons that set
//                      its value and fire its OWN change event — so every
//                      quantity still goes through the one existing handler,
//                      stock reservation and all;
//   groupCartLines()   gather the rows of one product (and the note and nudge
//                      drawn under each) into one card per product;
//   changingBanner(), waitingOrdersSection(), openOrderDetails() — new parts.
// =============================================================================

import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { AR, t, applyDir } from "../lib/i18n.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { openPhotoViewer } from "../lib/photo-viewer.js";
import { confirmAction } from "./ask.js";
import { toast } from "./toast.js";
import { productThumbRow } from "./product-thumb.js";
import { voicePlayer } from "./voice-note.js";   // Desk #963
import { openOrderSheet } from "./order-sheet.js";
import { getBuyerOrders } from "../data/orders.js";
import { getBuyerStore } from "../data/catalog.js";
import { reopenOrderIntoCart, changingOrder } from "../data/order-change.js";

// ---------------------------------------------------------------- photos ----

/** Every photo a cart line could want, from the buyer's own store read (the
 *  same gated read the catalogue uses — nothing new is exposed). One call per
 *  cart screen. Never fatal: no lookup means the honest placeholder. */
export async function cartPhotoLookup(accountId) {
  const byVariant = new Map();
  const byColour = new Map();
  const byProduct = new Map();
  const names = new Map();
  const colours = new Map();   // Desk #944: productId -> [{ colour, urls }], for the big photos
  try {
    const products = accountId ? await getBuyerStore(accountId) : [];
    for (const p of products || []) {
      if (p.name) names.set(p.id, p.name);
      colours.set(p.id, [...(p.imagesByColor?.entries?.() || [])].map(([colour, urls]) => ({ colour, urls })).concat({ colour: null, urls: (p.gallery || []).map((g) => g.url) }));
      for (const v of p.variants || []) {
        const img = v.imageUrl || (Array.isArray(v.images) && v.images[0]) || null;
        if (!img) continue;
        if (!byVariant.has(v.id)) byVariant.set(v.id, img);
        const ck = `${p.id}::${v.color || ""}`;
        if (!byColour.has(ck)) byColour.set(ck, img);
        if (!byProduct.has(p.id)) byProduct.set(p.id, img);
      }
      if (p.primaryImage && !byProduct.has(p.id)) byProduct.set(p.id, p.primaryImage);
    }
  } catch { /* placeholders it is */ }
  return {
    /** The product's own name — a pack line only carries the PACK's name. */
    nameFor(productId) { return productId ? names.get(productId) || null : null; },
    /** Desk #944: every photo of a line's product, the line's own colour first. */
    allFor(line) {
      const colour = line?.isPack ? line.packColor : line?.color, list = colours.get(line?.productId) || [];
      const own = this.forLine(line);
      return [...new Set([own, ...list.filter((c) => c.colour === colour).flatMap((c) => c.urls), ...list.flatMap((c) => c.urls)].filter(Boolean))];
    },
    forLine(line) {
      if (!line) return null;
      if (!line.isPack && line.variantId && byVariant.has(line.variantId)) return byVariant.get(line.variantId);
      const colour = line.isPack ? (line.packColor || "") : (line.color || "");
      if (line.productId && byColour.has(`${line.productId}::${colour}`)) return byColour.get(`${line.productId}::${colour}`);
      if (line.isPack) {
        for (const c of line.components || []) if (byVariant.has(c.variantId)) return byVariant.get(c.variantId);
      }
      return line.productId ? byProduct.get(line.productId) || null : null;
    },
  };
}

function thumbEl(url, hex, label) {
  const box = document.createElement("div");
  box.className = "cart-thumb";
  const safeHex = hex && /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : "#c9d3cd";
  const ph = () => {
    box.innerHTML = "";
    box.classList.add("cart-thumb-empty");
    box.style.background = `linear-gradient(155deg, ${safeHex}33, ${safeHex}0d)`;
    box.innerHTML = `<span aria-hidden="true">🧵</span>`;
  };
  if (!url) { ph(); return box; }
  const img = document.createElement("img");
  img.alt = label || "";
  img.setAttribute("loading", "lazy");
  img.setAttribute("decoding", "async");
  img.addEventListener("error", ph, { once: true });
  img.src = pic(url, "thumb");
  box.appendChild(img);
  return box;
}

// ------------------------------------------------------------ cart rows -----

Object.assign(AR, { "Open this item": "افتح هالقطعة", "See {name} big": "شوف {name} كبيرة" });

/**
 * Desk #944, 18 Dec 2026. Hadi: "in the cart, the images are not clickable." A tap shows the item's photos big, the
 * colour he is ordering first, with a button to the item itself.
 */
export function makeCartPhotoOpen(el, line, photos, name = "") {
  const urls = photos?.allFor?.(line) || [];
  if (!el || !urls.length || el.dataset.opens) return;
  el.dataset.opens = "1";
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", t("See {name} big", { name }));
  el.style.cursor = "zoom-in";
  const open = (e) => {
    e.preventDefault(); e.stopPropagation();   // on a closed card the photo sits inside the button that opens the card
    openPhotoViewer(urls, { label: name, action: line.productId ? { label: t("Open this item"), onClick: () => {
      try { sessionStorage.setItem("v2:store-open", `pdp:${line.productId}`); } catch { /* private mode: the shop opens at its first page */ }
      window.location.hash = "#/buyer";
    } } : null });
  };
  el.addEventListener("click", open);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") open(e); });
}

/** Give one drawn cart row its photo and its card classes. */
export function decorateCartRow(row, line, photos) {
  row.classList.add("cart-line");
  row.dataset.productId = line.productId || (line.isPack ? `pack:${line.packId || ""}` : `v:${line.variantId || ""}`);
  row.dataset.productName = (photos && typeof photos.nameFor === "function" && photos.nameFor(line.productId))
    || line.productName || line.packName || "";
  // The layout moves to css/components.css (.cart-line); the inline flex row
  // would fight it. The row element, its children and its handlers stay.
  row.style.cssText = "";
  const info = [...row.children].find((c) => c.tagName === "DIV");
  if (info) {
    info.classList.add("cart-info");
    const name = info.firstElementChild;
    if (name) name.classList.add("cart-name");
    // A loose line's first line is the product name, repeated in its card's
    // header (colour and size are on the next line). A PACK's first line is the
    // pack's own name, which carries its colour — that one always stays.
    if (name && !line.isPack) name.classList.add("cart-name-repeat");
  }
  const dot = row.querySelector(":scope > .dot");
  const url = photos ? photos.forLine(line) : null;
  const thumb = thumbEl(url, line.colorHex, line.isPack ? line.packName : line.productName);
  if (dot) dot.replaceWith(thumb);
  else row.insertBefore(thumb, row.firstChild);
  makeCartPhotoOpen(thumb, line, photos, row.dataset.productName || "");
  // The "Pack" badge moves inside the text, where it reads as a label.
  const badge = row.querySelector(":scope > .badge");
  if (badge && info) info.insertBefore(badge, info.firstChild);
}

/** − [qty] + around the row's own number box. Every press writes the box and
 *  fires the box's own "change" event, so the quantity still travels through
 *  the one handler that reserves stock and re-prices the cart. */
export function addCartStepper(row, qtyInput) {
  if (!row || !qtyInput || qtyInput.closest(".cart-stepper")) return;
  const wrap = document.createElement("div");
  wrap.className = "cart-stepper";
  const mk = (txt, label, delta) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cart-step";
    b.textContent = txt;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => {
      const now = parseInt(qtyInput.value, 10) || 0;
      const next = Math.max(0, now + delta);
      if (next === now) return;
      qtyInput.value = String(next);
      qtyInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return b;
  };
  qtyInput.classList.add("cart-qty");
  qtyInput.setAttribute("inputmode", "numeric");
  qtyInput.style.width = "";
  row.insertBefore(wrap, qtyInput);
  wrap.appendChild(mk("−", "One less", -1));
  wrap.appendChild(qtyInput);
  wrap.appendChild(mk("+", "One more", 1));
  // Name the two siblings the card layout places.
  const total = wrap.nextElementSibling;
  if (total && total.tagName === "DIV") { total.classList.add("cart-total"); total.style.cssText = ""; }
  const remove = [...row.querySelectorAll(":scope > button")].pop();
  if (remove) remove.classList.add("cart-remove");
}

/** One card per product: every row of a product, with the note box and price
 *  nudge drawn under each, moved into that product's card, in the order the
 *  products first appear. Nothing is re-created — the same nodes move. */
export function groupCartLines(list) {
  if (!list) return;
  list.classList.add("cart-list");
  const children = [...list.children];
  if (!children.some((c) => c.classList?.contains("cart-line"))) return;
  const groups = new Map();
  let current = null;
  for (const node of children) {
    if (node.classList.contains("cart-group")) continue;
    if (node.classList.contains("cart-line")) {
      const key = node.dataset.productId || "";
      let g = groups.get(key);
      if (!g) {
        g = document.createElement("section");
        g.className = "cart-group";
        const head = document.createElement("div");
        head.className = "cart-group-head";
        head.textContent = node.dataset.productName || "";
        g.appendChild(head);
        groups.set(key, g);
      }
      current = g;
    }
    if (current) current.appendChild(node);
  }
  for (const g of groups.values()) {
    const n = g.querySelectorAll(".cart-line").length;
    g.classList.toggle("cart-group-multi", n > 1);
    list.appendChild(g);
  }
}

// ---------------------------------------------- "you are changing an order" ---

export function changingBanner(wid) {
  const ch = changingOrder(wid);
  if (!ch) return null;
  const el = document.createElement("div");
  el.className = "cart-changing";
  applyDir(el);
  const date = ch.createdAt ? new Date(ch.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
  el.innerHTML = `
    <div class="cart-changing-icon" aria-hidden="true">✎</div>
    <div>
      <strong>${esc(t("You are changing your order from {date}", { date }))}</strong>
      <div>${esc(t("Send it again to place it. Until then the wholesaler sees it as changed."))}</div>
    </div>`;
  return el;
}

// ------------------------------------------- orders you can still change ----

const STATUS_WORD = {
  new: "Waiting for the wholesaler", confirmed: "Confirmed", shipped: "Shipped",
  delivered: "Delivered", cancelled: "Cancelled",
};

function piecesOf(order) {
  return (order.items || []).reduce((n, i) => n + (i.isPack
    ? (i.components || []).reduce((m, c) => m + (Number(c.qty) || 0), 0)
    : Number(i.qty) || 0), 0);
}

/** The thumbnails a pack needs: productThumbRow reads imageUrl off the line. */
function thumbLines(order) {
  return (order.items || []).map((i) => (i.isPack
    ? { ...i, imageUrl: i.imageUrl || (i.components || []).find((c) => c.imageUrl)?.imageUrl || null,
        qty: (i.components || []).reduce((m, c) => m + (Number(c.qty) || 0), 0) }
    : i));
}

/**
 * The buyer's orders the wholesaler has not confirmed yet, at the top of the
 * cart, each with "Change this order". Draws nothing when there are none.
 * onReopened() is called after an order is back in the cart, so the screen
 * can redraw itself with the new lines.
 */
export function waitingOrdersSection({ wid, accountId, currency = "$", onReopened = null }) {
  const sec = document.createElement("section");
  sec.className = "wo";
  sec.hidden = true;
  applyDir(sec);
  (async () => {
    let orders = [];
    try { orders = (await getBuyerOrders(accountId)).filter((o) => o.status === "new"); } catch { orders = []; }
    if (!orders.length) return;
    sec.hidden = false;
    sec.innerHTML = `
      <div class="wo-head">
        <h3>${esc(t("Orders waiting for the wholesaler"))} <span class="wo-count">${orders.length}</span></h3>
        <p>${esc(t("Not confirmed yet, so you can still change them."))}</p>
      </div>`;
    const rail = document.createElement("div");
    rail.className = "wo-rail";
    orders.forEach((order) => {
      const card = document.createElement("article");
      card.className = "wo-card";
      const date = new Date(order.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const top = document.createElement("button");
      top.type = "button";
      top.className = "wo-top";
      top.innerHTML = `
        <span class="wo-date">${esc(date)}</span>
        <span class="wo-sum"><strong>${esc(currency)}${Number(order.subtotal || 0).toFixed(2)}</strong> · ${esc(t("{n} pieces", { n: piecesOf(order) }))}</span>`;
      top.setAttribute("aria-label", `${t("Order details")} — ${date}`);
      top.addEventListener("click", () => openOrderDetails(order, { currency }));
      card.appendChild(top);
      card.appendChild(productThumbRow(thumbLines(order), { px: 52, max: 5, onLineClick: () => openOrderDetails(order, { currency }) }));
      const btn = changeOrderButton({ wid, accountId, order, onReopened });
      card.appendChild(btn);
      rail.appendChild(card);
    });
    sec.appendChild(rail);
  })();
  return sec;
}

/** "Change this order": explain once, then put it back in the cart. */
export function changeOrderButton({ wid, accountId, order, onReopened = null, className = "btn btn-primary btn-sm wo-change" }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.textContent = t("Change this order");
  btn.addEventListener("click", async () => {
    const yes = await confirmAction({
      title: t("Change this order"),
      body: t("Your order goes back into your cart so you can change it. Send it again when you are done."),
      confirmLabel: t("Change this order"),
      cancelLabel: t("Back"),
    });
    if (!yes) return;
    btn.disabled = true;
    btn.textContent = t("Opening your order…");
    const r = await reopenOrderIntoCart(wid, accountId, order.id);
    if (!r.ok) {
      toast(r.message, { type: "danger" });
      btn.disabled = false;
      btn.textContent = t("Change this order");
      return;
    }
    toast(r.failures
      ? t("{n} line(s) could not be held — someone else took that stock.", { n: r.failures })
      : t("Your order is back in your cart. Change it, then send it again."),
    { type: r.failures ? "danger" : "success" });
    if (typeof onReopened === "function") onReopened();
    else window.location.hash = "#/buyer/cart";
  });
  return btn;
}

// ------------------------------------------------------- order details ------

/** "Black Rinse: 28×2 · 30×4 · 32×6" -- one line per colour, sizes in order. */
function packContents(components) {
  const byColour = new Map();
  for (const c of components || []) {
    const k = c.color || "";
    if (!byColour.has(k)) byColour.set(k, []);
    byColour.get(k).push(`${c.size || "—"}×${c.qty}`);
  }
  return [...byColour.entries()].map(([col, sizes]) => `${col ? `${col}: ` : ""}${sizes.join(" · ")}`).join("\n");
}

/**
 * One order, every line with its picture, full width, on a sheet that slides
 * up. "In the order you see the pictures of every item" (07:18). Tap a picture
 * to see it big. Read-only: changing goes through "Change this order".
 */
export function openOrderDetails(order, { currency = "$", wid = null, accountId = null, onReopened = null } = {}) {
  const back = document.createElement("div");
  back.className = "modal-backdrop od-backdrop";
  back.setAttribute("role", "dialog");
  back.setAttribute("aria-modal", "true");
  const sheet = document.createElement("div");
  sheet.className = "od-sheet";
  applyDir(sheet);
  const date = new Date(order.createdAt).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  sheet.innerHTML = `
    <div class="od-grip" aria-hidden="true"></div>
    <div class="od-head">
      <div>
        <div class="od-title">${esc(t("Order details"))}</div>
        <div class="od-sub">${esc(t("Placed {date}", { date }))} · <span class="od-status od-status-${esc(order.status)}">${esc(t(STATUS_WORD[order.status] || order.status))}</span></div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm od-close" aria-label="${esc(t("Close"))}">✕</button>
    </div>
    <div class="od-hint">${esc(t("Tap a photo to see it big."))}</div>`;
  const listEl = document.createElement("div");
  listEl.className = "od-lines";
  (order.items || []).forEach((i) => {
    const pics = i.isPack ? (i.components || []).map((c) => c.imageUrl).filter(Boolean) : [i.imageUrl].filter(Boolean);
    const row = document.createElement("div");
    row.className = "od-line";
    const thumb = thumbEl(pics[0] || null, null, i.productName);
    if (pics.length) {
      thumb.setAttribute("role", "button");
      thumb.setAttribute("tabindex", "0");
      const big = () => openPhotoViewer(pics, { label: i.productName || "" });
      thumb.addEventListener("click", big);
      thumb.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); big(); } });
    }
    row.appendChild(thumb);
    const qty = i.isPack ? `${i.packQty}× ${t("pack")}` : `${i.qty}×`;
    const what = i.isPack ? packContents(i.components) : [i.color, i.size].filter(Boolean).join(" / ");
    const lineTotal = Number(i.lineTotal || 0);
    const info = document.createElement("div");
    info.className = "od-info";
    info.innerHTML = `
      <div class="od-name">${esc(i.productName || "")}</div>
      <div class="od-what">${esc(what)}</div>
      <div class="od-qty"><strong>${esc(qty)}</strong>${!i.isPack && i.unitPrice != null ? ` · ${esc(currency)}${Number(i.unitPrice).toFixed(2)}` : ""}</div>
      ${i.buyerNote ? `<div class="od-note"><span>${esc(t("Your note"))}:</span> ${esc(i.buyerNote)}</div>` : ""}`;
    if (i.buyerVoice) info.appendChild(voicePlayer(i.buyerVoice));
    row.appendChild(info);
    const tot = document.createElement("div");
    tot.className = "od-total";
    tot.textContent = `${currency}${lineTotal.toFixed(2)}`;
    row.appendChild(tot);
    listEl.appendChild(row);
  });
  sheet.appendChild(listEl);
  const foot = document.createElement("div");
  foot.className = "od-foot";
  foot.innerHTML = `<span>${esc(t("Total"))} · ${esc(t("{n} pieces", { n: piecesOf(order) }))}</span><strong>${esc(currency)}${Number(order.subtotal || 0).toFixed(2)}</strong>`;
  sheet.appendChild(foot);
  if (order.notes) {
    const n = document.createElement("div");
    n.className = "od-note od-order-note";
    n.innerHTML = `<span>${esc(t("Your note"))}:</span> ${esc(order.notes)}`;
    sheet.appendChild(n);
  }
  if (order.notesVoice) sheet.appendChild(voicePlayer(order.notesVoice));
  if (accountId) {   // Desk #963
    const pdf = document.createElement("button");
    pdf.type = "button"; pdf.className = "btn btn-secondary od-change"; pdf.textContent = "PDF"; pdf.setAttribute("data-testid", "order-pdf");
    pdf.addEventListener("click", () => { closeModal(back); openOrderSheet({ orderId: order.id, accountId }); });
    sheet.appendChild(pdf);
  }
  if (order.status === "new" && wid && accountId) {
    sheet.appendChild(changeOrderButton({
      wid, accountId, order,
      onReopened: () => { closeModal(back); if (typeof onReopened === "function") onReopened(); else window.location.hash = "#/buyer/cart"; },
      className: "btn btn-primary od-change",
    }));
  }
  back.appendChild(sheet);
  sheet.querySelector(".od-close").addEventListener("click", () => closeModal(back));
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });
  openModal(back, { label: t("Order details") });
  return back;
}
