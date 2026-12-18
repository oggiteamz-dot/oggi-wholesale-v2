// OGGI Wholesale v2 — the wholesaler ticks his best sellers (migration 154)                 Desk #829 (fix D), 13 Dec 2026
//
// The store app opens with Best sellers (Recording 164, 03:34 / 12:44). A store with little order history has nothing
// to rank, so the wholesaler ticks them himself:
//   mountBestTick(host, productId)       one switch in the product editor ("★ Best seller")
//   bestSellersPart(products)            a part of the store builder: every product as a small tile with a tick
// Each tick saves straight away (v2_set_best_seller), only for the wholesaler's own products.
import { pic as sized } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t, AR } from "../lib/i18n.js";
import { toast } from "./toast.js";
// The data module is loaded on first use (like r164-main-photo.js does): the editor's own module graph stays free of
// the database client until something is actually read or saved.
const data = () => import("../data/r829-best.js");
const myBestSellerIds = async () => (await data()).myBestSellerIds();
const setBestSeller = async (id, on) => (await data()).setBestSeller(id, on);
function ensureR829Styles() {
  if (document.getElementById("r829-css")) return;
  const l = document.createElement("link");
  l.id = "r829-css"; l.rel = "stylesheet"; l.href = "css/r829.css";
  document.head.appendChild(l);
}

Object.assign(AR, {
  "Best seller": "الأكثر مبيعاً",
  "Show it on your store's Best sellers shelf, with the amber flag.": "اعرضها على رف الأكثر مبيعاً في متجرك، مع العلامة الكهرمانية.",
  "4 · Best sellers": "4 · الأكثر مبيعاً",
  "Tick the styles that sell best. They open your store's home page. Real orders are added on top as they come in.": "اختر الموديلات الأكثر مبيعاً. تظهر أول صفحة متجرك. تُضاف الطلبات الحقيقية فوقها عندما تأتي.",
  "{n} ticked": "{n} محددة",
  "Ticked as a best seller.": "تم تحديدها كأكثر مبيعاً.",
  "No longer a best seller.": "لم تعد من الأكثر مبيعاً.",
  "Off unless you switch it on. Offers always show in the On sale shelf.": "مطفأ إلا إذا شغّلته. العروض تظهر دائماً في رف التخفيضات.",
});

let mineCache = null;
function mine(fresh = false) {
  if (!mineCache || fresh) mineCache = myBestSellerIds().then((ids) => new Set(ids)).catch(() => new Set());
  return mineCache;
}

/** One switch under the product editor (made once per editor). */
export function bestTickHost(root, before) {
  let host = root.querySelector(".r829-besttick");
  if (host) return host;
  host = document.createElement("div");
  host.className = "r829-besttick";
  host.setAttribute("data-testid", "r829-besttick");
  if (before?.parentElement) before.parentElement.before(host); else root.appendChild(host);
  return host;
}

export async function mountBestTick(host, productId) {
  if (!host || !productId) return;
  ensureR829Styles();
  const ids = await mine(true);
  host.innerHTML = `<label class="r829-switch"><input type="checkbox" data-best ${ids.has(productId) ? "checked" : ""}>
    <span><b>★ ${esc(t("Best seller"))}</b><small>${esc(t("Show it on your store's Best sellers shelf, with the amber flag."))}</small></span></label>`;
  const cb = host.querySelector("[data-best]");
  cb.addEventListener("change", async () => {
    cb.disabled = true;
    const r = await setBestSeller(productId, cb.checked);
    cb.disabled = false;
    if (!r.ok) { cb.checked = !cb.checked; toast(t(r.msg || "Could not save that just now"), { type: "danger" }); return; }
    toast(t(r.msg), { type: "success" });
    mineCache = null;
  });
}

/**
 * The store builder's "Best sellers" part. products: the builder's own list ({ id, name, photos[], cuts[] }).
 * @returns {HTMLElement}
 */
export function bestSellersPart(products) {
  ensureR829Styles();
  const part = document.createElement("div");
  part.className = "sb-part r829-bestpart";
  part.dataset.part = "best";
  part.setAttribute("data-testid", "r829-bestpart");
  part.innerHTML = `<h3>${esc(t("4 · Best sellers"))}</h3>
    <p class="sf-help">${esc(t("Tick the styles that sell best. They open your store's home page. Real orders are added on top as they come in."))}</p>
    <p class="r829-count" aria-live="polite"></p><div class="r829-bestgrid"></div>`;
  const grid = part.querySelector(".r829-bestgrid");
  const count = part.querySelector(".r829-count");
  mine(true).then((ids) => {
    const paintCount = () => { count.textContent = t("{n} ticked", { n: ids.size }); };
    (products || []).forEach((p) => {
      const pic = (p.photos || [])[0] || (p.cuts || [])[0] || "";
      const b = document.createElement("button");
      b.type = "button";
      b.className = `r829-besttile${ids.has(p.id) ? " is-on" : ""}`;
      b.setAttribute("aria-pressed", String(ids.has(p.id)));
      b.innerHTML = `${pic ? `<img src="${esc(sized(pic, "thumb"))}" alt="" loading="lazy">` : `<span class="r829-noimg">${esc((p.name || "?").charAt(0))}</span>`}
        <span class="r829-tick" aria-hidden="true">✓</span><small>${esc(p.name || "")}</small>`;
      b.addEventListener("click", async () => {
        const on = !ids.has(p.id);
        b.disabled = true;
        const r = await setBestSeller(p.id, on);
        b.disabled = false;
        if (!r.ok) { toast(t(r.msg || "Could not save that just now"), { type: "danger" }); return; }
        if (on) ids.add(p.id); else ids.delete(p.id);
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-pressed", String(on));
        paintCount();
        mineCache = null;
      });
      grid.appendChild(b);
    });
    paintCount();
  });
  return part;
}
