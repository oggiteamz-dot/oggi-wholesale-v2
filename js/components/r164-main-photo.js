// OGGI Wholesale v2 — "Which one is the main photo?" + the 360° add-on card, in the product editor and after
// Quick add (Recording 164; Desk #826). The main photo is what every tile, rail and billboard shows first.
//
// 360° (03:58–04:29, 10:09–10:27): "each one costs about $6 … it shouldn't exist if he didn't buy it … leave it, don't
// remove it completely" — buyers only see the 360° button when the store has the add-on (js/lib/r164-store.js);
// the wholesaler sees what it is here, as an add-on, so it still sells itself.
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { AR, t } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
// the data module is loaded when the strip is drawn, so the editor loads without the database client (gates run it bare)
import { toast } from "./toast.js";

Object.assign(AR, {
  "Main photo": "الصورة الرئيسية",
  "Which one is the main photo?": "أي صورة هي الرئيسية؟",
  "Buyers see it first, on every tile and banner.": "يراها الزبون أولاً، على كل بطاقة وكل بانر.",
  "Tap a photo to make it the main one.": "اضغط على صورة لتجعلها الرئيسية.",
  "Main photo saved": "تم حفظ الصورة الرئيسية",
  "360° view — add-on": "عرض 360° — إضافة",
  "A turning 3D view of this item for your buyers. About $6 per item. Ask OGGI to switch it on.": "عرض ثلاثي الأبعاد يدور لهذه القطعة لزبائنك. حوالي 6 دولار للقطعة. اطلب من OGGI تفعيله.",
});

/** The host under the editor's form (made once). */
export function mainPhotoHost(root, before) {
  let host = root.querySelector(".r164-mainphoto");
  if (host) return host;
  host = document.createElement("div");
  host.className = "r164-mainphoto";
  host.setAttribute("data-testid", "r164-mainphoto");
  if (before?.parentElement) before.parentElement.before(host); else root.appendChild(host);
  return host;
}

/**
 * Draws the photo strip with a star on the main one.
 * @param {HTMLElement} host
 * @param {string} productId
 * @param {{ask?: boolean, upsell360?: boolean}} o  ask = it was just created and nothing is picked yet: say so loudly
 */
export async function mountMainPhoto(host, productId, { ask = false, upsell360 = true, strip = true } = {}) {
  if (!host || !productId) return;
  ensureCss();
  const heroData = await import("../data/r164-hero.js");
  const { photos, hero } = await heroData.productPhotos(productId);
  let current = hero;
  if (photos.length === 1 && !hero) { await heroData.setMainPhoto(productId, photos[0].url); current = photos[0].url; }
  const loud = ask && !current && photos.length > 1;
  function paint() {
    host.innerHTML = photos.length && strip ? `   
      <div class="r164-mp${loud && !current ? " is-ask" : ""}">
        <b>${esc(loud && !current ? t("Which one is the main photo?") : t("Main photo"))}</b>
        <p>${esc(current ? t("Buyers see it first, on every tile and banner.") : t("Tap a photo to make it the main one."))}</p>
        <div class="r164-mp-row">${photos.map((ph, i) => `<button type="button" class="r164-mp-ph${ph.url === current ? " is-main" : ""}" data-i="${i}" aria-pressed="${ph.url === current}">
          <img src="${esc(pic(ph.url, "thumb"))}" alt="${esc(ph.colour)}" loading="lazy">${ph.url === current ? "<span>★</span>" : ""}</button>`).join("")}</div>
      </div>` : "";
    if (upsell360) host.insertAdjacentHTML("beforeend", `<div class="r164-360" data-testid="r164-360"><b>${esc(t("360° view — add-on"))}</b>
      <p>${esc(t("A turning 3D view of this item for your buyers. About $6 per item. Ask OGGI to switch it on."))}</p></div>`);
    host.querySelectorAll(".r164-mp-ph").forEach((b) => b.addEventListener("click", async () => {
      const ph = photos[Number(b.dataset.i)];
      const r = await heroData.setMainPhoto(productId, ph.url);
      if (!r.ok) { toast(r.error || "Could not save", { type: "danger" }); return; }
      current = ph.url;
      toast(t("Main photo saved"), { type: "success" });
      paint();
    }));
  }
  paint();
  if (loud) host.scrollIntoView({ block: "center", behavior: "smooth" });
}

function ensureCss() {
  if (document.getElementById("r164-mp-css")) return;
  const s = document.createElement("style");
  s.id = "r164-mp-css";
  s.textContent = `.r164-mainphoto{display:flex;flex-direction:column;gap:10px;margin:12px 0}
.r164-mp{border:1px solid var(--border,#e5e5e5);border-radius:14px;padding:12px}
.r164-mp.is-ask{border:2px solid #f59e0b;background:#fffbeb}
.r164-mp p{margin:2px 0 8px;font-size:12.5px;color:var(--text-secondary,#666)}
.r164-mp-row{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px}
.r164-mp-ph{position:relative;flex:0 0 auto;width:72px;height:90px;border-radius:10px;overflow:hidden;border:2px solid transparent;padding:0;background:#f4f4f4;cursor:pointer}
.r164-mp-ph img{width:100%;height:100%;object-fit:cover}
.r164-mp-ph.is-main{border-color:#f59e0b}
.r164-mp-ph span{position:absolute;top:4px;inset-inline-end:4px;background:#f59e0b;color:#fff;border-radius:99px;width:22px;height:22px;display:grid;place-items:center;font-size:13px}
.r164-360{border:1px dashed #c7c7c7;border-radius:14px;padding:10px 12px;background:#fafafa}
.r164-360 p{margin:2px 0 0;font-size:12.5px;color:var(--text-secondary,#666)}`;
  document.head.appendChild(s);
}
