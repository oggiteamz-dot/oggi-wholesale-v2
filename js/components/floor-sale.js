// OGGI Wholesale v2 — selling on the shop floor (Desk #963, 18 Dec 2026)
// A salesperson ordering FOR a shop sets, on this order only: the price of a line, what is inside a pack, and a discount on
// everything. The database checks the limits the owner set (migration 187). Customers never see these controls.
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { cart } from "../data/cart.js";
import { devAuth } from "../lib/dev-auth.js";
import { getClientsByRecency } from "../data/clients.js";
import { confirmAction } from "./ask.js";
import { toast } from "./toast.js";

Object.assign(AR, {
  "Price per piece": "سعر القطعة", "was {price}": "كان {price}", "Back to {price}": "رجّعو {price}", "Change what is inside": "غيّر شو بقلبو",
  "Open this pack?": "منفتح هالعلبة؟", "Its sizes become separate lines, so you can change each quantity.": "كل قياس بيصير سطر لحالو، وفيك تغيّر كل كمية.", "Open the pack": "افتح العلبة",
  "Discount on this order": "خصم على هالطلبية", "Taken off every item.": "بينزل على كل القطع.", "Who is this order for?": "لمين هالطلبية؟", "Search customers": "فتّش عن زبون",
  "You are looking at your own store, so pick the customer and the order is really placed for them.": "إنت عم تشوف متجرك، فاختار الزبون وبتنحط الطلبية عن جد باسمو.", "No customers yet. Add one in Clients first.": "ما في زباين بعد. ضيف واحد من الزباين أول.",
  "Close": "سكّر",
});

export const onTheFloor = () => !!devAuth.actingRep?.();

/** Under a cart line: its price on this order, and a way into a pack. */
export function floorLineControls({ wid, line, priced, currency = "$", productName = "", onChange }) {
  const el = document.createElement("div");
  el.className = "fs-line"; el.setAttribute("data-testid", "floor-line"); applyDir(el);
  const was = priced.wasUnit ?? priced.unitPrice, money = (n) => `${currency}${Number(n).toFixed(2)}`;
  el.innerHTML = `<label>${esc(t("Price per piece"))}<input class="input" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(String(line.salePrice ?? was))}" data-testid="floor-price"></label>
    ${line.salePrice != null ? `<button type="button" class="btn btn-ghost btn-sm" data-undo>${esc(t("Back to {price}", { price: money(was) }))}</button>` : ""}
    ${line.isPack ? `<button type="button" class="btn btn-secondary btn-sm" data-open data-testid="floor-open-pack">${esc(t("Change what is inside"))}</button>` : ""}`;
  const input = el.querySelector("input");
  input.addEventListener("change", () => {
    const n = input.value === "" ? null : Number(input.value);
    cart.setLineExtra(wid, line, { salePrice: n == null || !(n >= 0) || n === was ? null : Math.round(n * 100) / 100 });
    onChange();
  });
  el.querySelector("[data-undo]")?.addEventListener("click", () => { cart.setLineExtra(wid, line, { salePrice: null }); onChange(); });
  el.querySelector("[data-open]")?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    if (!(await confirmAction({ title: t("Open this pack?"), body: t("Its sizes become separate lines, so you can change each quantity."), confirmLabel: t("Open the pack") }))) return;
    b.disabled = true;
    const r = await cart.openPack(wid, line.packLineId, productName);
    if (r.missed) toast(`${r.missed} size${r.missed === 1 ? "" : "s"} ran out of stock`, { type: "danger" });
    document.dispatchEvent(new CustomEvent("v2:cart-changed"));
    onChange();
  });
  return el;
}

/** In the summary: a % off the whole order. */
export function floorDiscount({ wid, onChange }) {
  const el = document.createElement("div");
  el.className = "fs-disc"; applyDir(el);
  el.innerHTML = `<p><b>${esc(t("Discount on this order"))}</b><br>${esc(t("Taken off every item."))}</p><label>%<input class="input" type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${esc(String(cart.getOrderExtra(wid).discountPct || ""))}" placeholder="0" data-testid="floor-discount"></label>`;
  el.querySelector("input").addEventListener("change", (e) => {
    const n = Math.min(Math.max(Number(e.target.value) || 0, 0), 100);
    cart.setOrderExtra(wid, { discountPct: n }); onChange();
  });
  return el;
}

/** The owner pressed Submit while viewing his store as a buyer. Resolves to a client id, or null. */
export async function pickCustomer(wid) {
  const clients = (await getClientsByRecency(wid).catch(() => [])).filter((c) => (c.status || "active") === "active" && c.active !== false);
  return new Promise((done) => {
    let chosen = null;
    const back = document.createElement("div");
    back.className = "x9-back"; back.setAttribute("data-testid", "pick-customer");
    const box = document.createElement("section");
    box.className = "x9-sheet"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); applyDir(box); back.appendChild(box);
    box.innerHTML = `<header><div><h2>${esc(t("Who is this order for?"))}</h2><p>${esc(t("You are looking at your own store, so pick the customer and the order is really placed for them."))}</p></div><button type="button" class="x9-close" aria-label="${esc(t("Close"))}">✕</button></header>
      ${clients.length > 6 ? `<input class="input" type="search" style="width:100%;min-height:46px;font-size:16px;margin-bottom:10px" placeholder="${esc(t("Search customers"))}">` : ""}<div class="x9-pick"></div>`;
    const list = box.querySelector(".x9-pick");
    const draw = (q = "") => {
      const hits = clients.filter((c) => [c.shop_name, c.owner_name, c.phone].some((x) => String(x || "").toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 40);
      list.innerHTML = hits.length ? "" : `<p class="x9-sub">${esc(t("No customers yet. Add one in Clients first."))}</p>`;
      hits.forEach((c) => {
        const b = document.createElement("button");
        b.type = "button"; b.dataset.clientId = c.id;
        b.innerHTML = `<span class="x9-ini">${esc((c.shop_name || "?").charAt(0).toUpperCase())}</span><span><b>${esc(c.shop_name)}</b><small>${esc([c.owner_name, c.phone].filter(Boolean).join(" · "))}</small></span>`;
        b.addEventListener("click", () => { chosen = c.id; closeModal(back); });
        list.appendChild(b);
      });
    };
    box.querySelector("input")?.addEventListener("input", (e) => draw(e.target.value));
    box.querySelector(".x9-close").addEventListener("click", () => closeModal(back));
    back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });
    draw();
    openModal(back, { label: t("Who is this order for?"), onClose: () => done(chosen) });
  });
}
