// OGGI Wholesale v2 — "Your store": the one tidy area under the Dashboard's numbers.     18 Dec 2026, Desk #944
//
// Hadi: the Dashboard "looks extremely ugly", "too much clutter … around Open my website". Six cards had piled up above
// the numbers, each with its own colours, paragraph and buttons: photos by Estalon, the store checklist, your website,
// WhatsApp, see my store as a buyer, plus two loose links and the plan card at the bottom.
//
// The numbers come first now, and this replaces the pile: the website on top with its three actions, then one small tile
// per place, then the checklist. The menu is full at nine entries, so several of these tiles are the ONLY way into their
// screen: checks/check_dec18b.mjs fails if one of them goes missing.
import { AR, t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { toast } from "./toast.js";
import { deskButton } from "./photo-review-extras.js";
import { renderStoreChecklist } from "./store-checklist.js";
import { viewAsBuyerButton } from "./r164-switch.js";
import { myStorefronts, storefrontUrl } from "../data/storefronts.js";
import { myPlanLine } from "../views/plans.js";

Object.assign(AR, {
  "Your store": "متجرك",
  "Your website is off": "موقعك مسكّر",
  "{n} of {m} storefronts on": "{n} من {m} مفتوحين",
  "Ask Estalon for new ones": "اطلب صور جديدة من استالون",
  "My photo requests": "طلبات الصور",
  "Review and approve": "شوف ووافق",
  "What your website shows": "شو بيبيّن بموقعك",
  "To customers on WhatsApp": "للزبائن عالواتساب",
  "To all of them at once": "لكلن سوا",
  "How often buyers see you": "أدّيش بيشوفوك الزبائن",
  "How ranking works": "كيف بيمشي الترتيب",
  "What decides your place": "شو بيحدّد مكانك",
  "What it includes": "شو فيها",
});

const svg = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  camera: svg('<path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>'),
  check: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12.5 2.5 2.5 4.5-5.5"/>'),
  shop: svg('<path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9"/><path d="M3 10 5 4h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z"/>'),
  send: svg('<path d="M21 4 10 15M21 4l-7 17-4-6-6-4 17-7Z"/>'),
  horn: svg('<path d="M4 10v4h3l8 4V6l-8 4H4Z"/><path d="M18.5 9a4 4 0 0 1 0 6"/>'),
  card: svg('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10.5h18"/>'),
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>'),
  rank: svg('<path d="M5 20v-6M12 20V5M19 20v-9"/>'),
};

/** Every place this area opens. [icon, title, what it is, address, test id] */
export const PLACES = [
  ["camera", "Product photos", "Ask Estalon for new ones", "#/wholesaler/photos", "to-photos"],
  ["check", "My photo requests", "Review and approve", "#/wholesaler/photos/mine", "to-requests"],
  ["shop", "Storefronts", "What your website shows", "#/wholesaler/storefronts", "to-storefronts"],
  ["send", "Send photos", "To customers on WhatsApp", "#/wholesaler/whatsapp", "to-whatsapp"],
  ["horn", "Broadcast", "To all of them at once", "#/wholesaler/whatsapp/broadcast", "to-broadcast"],
  ["card", "My plan", "What it includes", "#/wholesaler/plan", "to-plan"],
  ["eye", "Search visibility", "How often buyers see you", "#/wholesaler/visibility", "to-visibility"],
  ["rank", "How ranking works", "What decides your place", "#/wholesaler/ranking-policy", "to-ranking"],
];

/** @param {{ wid: string }} o  @returns {HTMLElement} at once; the facts fill themselves in. */
export function dashboardTools({ wid }) {
  const el = document.createElement("section");
  el.className = "card dt";
  el.setAttribute("data-testid", "dashboard-tools");
  applyDir(el);
  el.innerHTML = `
    <div class="dt-site"><div class="dt-site-text"><h2>${esc(t("Your store"))}</h2><p data-site>&nbsp;</p></div><div class="dt-acts"></div></div>
    <div class="dt-grid">${PLACES.map(([ico, title, sub, href, id]) => `<a class="dt-tile" href="${href}" data-testid="${id}">
      <span class="dt-ic">${ICON[ico]}</span><span class="dt-tx"><b>${esc(t(title))}</b><small>${esc(t(sub))}</small></span></a>`).join("")}</div>
    <div class="dt-foot"></div>`;
  const acts = el.querySelector(".dt-acts"), site = el.querySelector("[data-site]"), foot = el.querySelector(".dt-foot");

  myStorefronts().catch(() => []).then((list) => {
    const home = list.find((s) => s.isMain && s.active) || list.find((s) => s.active);
    const on = list.filter((s) => s.active).length;
    if (!home) { site.textContent = t("Your website is off"); return; }
    site.textContent = list.length > 1 ? `${home.name} · ${t("{n} of {m} storefronts on", { n: on, m: list.length })}` : home.name;
    const open = document.createElement("a");
    open.className = "btn btn-primary"; open.target = "_blank"; open.rel = "noopener";
    open.href = `#/shop/${encodeURIComponent(home.slug)}`;
    open.setAttribute("data-testid", "open-website");
    open.textContent = t("Open my website");
    const copy = document.createElement("button");
    copy.type = "button"; copy.className = "btn btn-secondary"; copy.textContent = t("Copy link");
    copy.addEventListener("click", async () => {
      const url = storefrontUrl(home.slug);
      try {
        if (navigator.share) await navigator.share({ title: home.name, url });
        else { await navigator.clipboard.writeText(url); toast(t("Link copied"), { type: "success" }); }
      } catch { /* cancelled */ }
    });
    acts.append(open, viewAsBuyerButton({ wid, className: "btn btn-secondary" }), copy);
  });

  // the plan's name and this month's photos, on its own tile
  myPlanLine().then((line) => { const s = el.querySelector('[data-testid="to-plan"] small'); if (line && s) s.textContent = line; }).catch(() => {});
  // "Open my Desk" shows itself only for a store that has one
  foot.appendChild(deskButton());
  renderStoreChecklist({ compact: true }).then((c) => { if (c) foot.prepend(c); }).catch(() => {});
  return el;
}

