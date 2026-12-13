// OGGI Wholesale v2 — customer tiers on the Clients screen, seats on the plan, and the salesperson's discount on one
// item (Recording 164, 22:35–26:28 and 00:56–02:01; migration 153; Desk #826).
//
// Tiers: Default (no discount) + Bronze, Silver, Gold, Platinum, Diamond. The wholesaler sets the % of each tier and
// puts each customer in one by hand; a customer he forgot stays Default. The customer gets the BIGGER of his own
// discount and his tier's — never both (v2_client_customer_pct).
import { AR, t, lang } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { toast } from "./toast.js";
import { myTiers, saveTier, myClientTiers, setClientTier, seats, setSeats, repRights, tierPrice } from "../data/r164-tiers.js";

Object.assign(AR, {
  "Customer tiers": "فئات الزبائن",
  "Put each customer in a tier on his row below. A customer you leave on Default gets no tier discount. If he also has his own discount, he gets the bigger one — never both.":
    "ضع كل زبون في فئة من سطره بالأسفل. الزبون الذي يبقى على الافتراضي لا يحصل على خصم فئة. وإذا كان له خصم خاص، يأخذ الأكبر — وليس الاثنين.",
  "Default": "افتراضي",
  "{n} customers": "{n} زبائن",
  "Tier": "الفئة",
  "Saved": "تم الحفظ",
  "Seats on your plan": "المقاعد في اشتراكك",
  "Your plan includes the owner and one salesperson. Extra seats are added by OGGI.": "اشتراكك يشمل المالك ومندوب مبيعات واحد. المقاعد الإضافية تضيفها OGGI.",
  "Seats this month": "المقاعد هذا الشهر",
  "per month": "بالشهر",
  "Discount on this item": "خصم على هذه القطعة",
  "For {shop} only. You can give up to {max}% off.": "لـ{shop} فقط. يمكنك إعطاء حتى {max}% خصم.",
  "Apply": "طبّق",
  "Done — the new price is saved for this shop.": "تم — السعر الجديد محفوظ لهذا المحل.",
  "Your store owner has not allowed you to change prices.": "صاحب المتجر لم يسمح لك بتغيير الأسعار.",
});

const TIER_COLOURS = ["", "#b45309", "#64748b", "#ca8a04", "#0e7490", "#7c3aed"];
const tierName = (x) => (lang() === "ar" ? x.nameAr : x.nameEn);

/** The "Customer tiers" card at the top of the Clients screen. */
export function tiersCard() {
  const card = document.createElement("div");
  card.className = "card r164-tiers";
  card.setAttribute("data-testid", "r164-tiers");
  card.style.cssText = "padding:14px 16px;margin-bottom:12px;";
  card.innerHTML = `<strong>${esc(t("Customer tiers"))}</strong><p class="muted" style="font-size:12.5px;margin:4px 0 10px">${esc(t("Put each customer in a tier on his row below. A customer you leave on Default gets no tier discount. If he also has his own discount, he gets the bigger one — never both."))}</p><div class="r164-tier-rows">…</div>`;
  myTiers().then((list) => {
    const rows = card.querySelector(".r164-tier-rows");
    rows.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px";
    rows.innerHTML = list.map((x) => `<label style="border:1px solid var(--border,#e5e5e5);border-radius:12px;padding:8px 10px;display:flex;flex-direction:column;gap:4px">
      <span style="font-weight:700;color:${TIER_COLOURS[x.tier]}">● ${esc(tierName(x))}</span>
      <span style="display:flex;align-items:center;gap:4px"><input class="input" type="number" min="0" max="90" step="0.5" value="${x.pct}" data-tier="${x.tier}" style="width:80px"> %</span>
      <small class="muted">${esc(t("{n} customers", { n: x.customers }))}</small></label>`).join("");
    rows.querySelectorAll("input[data-tier]").forEach((inp) => inp.addEventListener("change", async () => {
      const r = await saveTier(Number(inp.dataset.tier), inp.value);
      toast(r.ok ? t("Saved") : (r.msg || "Could not save"), { type: r.ok ? "success" : "danger" });
    }));
  }).catch(() => { card.querySelector(".r164-tier-rows").textContent = ""; });
  return card;
}

/** A tier picker on every client row (rows carry data-client-id). */
export async function decorateClientTiers(root) {
  if (!root) return;
  const [list, byClient] = await Promise.all([myTiers(), myClientTiers()]).catch(() => [[], new Map()]);
  if (!list.length) return;
  root.querySelectorAll("[data-client-id]").forEach((row) => {
    if (row.querySelector(".r164-tier-pick")) return;
    const id = row.getAttribute("data-client-id");
    const sel = document.createElement("select");
    sel.className = "input r164-tier-pick";
    sel.setAttribute("aria-label", t("Tier"));
    sel.style.cssText = "width:auto;min-width:110px;font-size:12px;padding:4px 8px;height:34px";
    sel.innerHTML = `<option value="">${esc(t("Default"))}</option>` + list.map((x) => `<option value="${x.tier}">${esc(tierName(x))}${x.pct ? ` · ${x.pct}%` : ""}</option>`).join("");
    sel.value = byClient.get(id) == null ? "" : String(byClient.get(id));
    sel.addEventListener("change", async () => {
      const r = await setClientTier(id, sel.value ? Number(sel.value) : null);
      toast(r.ok ? t("Saved") : (r.msg || "Could not save"), { type: r.ok ? "success" : "danger" });
    });
    const btn = row.querySelector("button");
    if (btn) btn.before(sel); else row.appendChild(sel);
  });
}

/** Seats card on "My plan" (the wholesaler's own) — read only; OGGI sets them. */
export function seatsCard(wid = null) {
  const card = document.createElement("div");
  card.className = "card r164-seats";
  card.setAttribute("data-testid", "r164-seats");
  card.style.cssText = "padding:14px 16px;margin:12px 0;";
  card.innerHTML = `<strong>${esc(t("Seats on your plan"))}</strong><p class="muted" style="font-size:12.5px;margin:4px 0 8px">${esc(t("Your plan includes the owner and one salesperson. Extra seats are added by OGGI."))}</p><div class="r164-seat-rows"></div>`;
  seats(wid).then((list) => {
    const total = list.reduce((n, s) => n + s.total, 0);
    card.querySelector(".r164-seat-rows").innerHTML = list.map((s) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-subtle,#eee)">
      <span>${esc(lang() === "ar" ? s.nameAr : s.nameEn)} <small class="muted">$${s.price} ${esc(t("per month"))}</small></span><b>× ${s.qty}</b></div>`).join("")
      + `<div style="display:flex;justify-content:space-between;padding-top:8px"><span>${esc(t("Seats this month"))}</span><b>$${total.toFixed(2)}</b></div>`;
  }).catch(() => {});
  return card;
}

/** OGGI's owner: the seat counts of one store, editable (record only — money is collected by hand). */
export function ownerSeatsEditor(wid) {
  const box = document.createElement("div");
  box.className = "r164-seat-edit";
  box.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;margin-top:6px";
  seats(wid).then((list) => {
    box.innerHTML = list.map((s) => `<label style="display:flex;align-items:center;gap:4px">${esc(s.nameEn.split(" (")[0])} ($${s.price})
      <input class="input" type="number" min="0" max="500" value="${s.qty}" data-code="${esc(s.code)}" style="width:64px"></label>`).join("");
    box.querySelectorAll("input[data-code]").forEach((inp) => inp.addEventListener("change", async () => {
      const r = await setSeats(wid, inp.dataset.code, inp.value);
      toast(r.ok ? t("Saved") : (r.msg || "Could not save"), { type: r.ok ? "success" : "danger" });
    }));
  }).catch(() => {});
  return box;
}

/**
 * The salesperson's discount on ONE item, on the product page while he orders for a shop (00:56–02:01):
 * a % or an amount off each piece, capped by what the owner allows. Saved as this shop's negotiated price for each
 * piece of the item (v2_set_client_override, which checks the cap again on the server), so it reaches the invoice.
 * @param {HTMLElement} card  the product page's order card
 * @param {object} p          the product (variants with id and price)
 * @param {{rep:{accountId:string}, clientId:string, shopName:string, setOverride:Function, currency?:string}} o
 */
export async function mountRepItemDiscount(card, p, { rep, clientId, shopName = "", setOverride, currency = "$" } = {}) {
  if (!card || !rep?.accountId || !clientId || card.querySelector(".r164-repdisc")) return false;
  const rights = await repRights(rep.accountId).catch(() => null);
  const box = document.createElement("div");
  box.className = "r164-repdisc";
  box.setAttribute("data-testid", "r164-repdisc");
  box.style.cssText = "border:2px dashed #2563eb;border-radius:14px;padding:10px 12px;margin:8px 0;background:#eff6ff";
  if (!rights?.allow || !(rights.maxPct > 0)) {
    box.innerHTML = `<b>${esc(t("Discount on this item"))}</b><p style="margin:4px 0 0;font-size:12.5px">${esc(t("Your store owner has not allowed you to change prices."))}</p>`;
  } else {
    box.innerHTML = `<b>${esc(t("Discount on this item"))}</b>
      <p style="margin:2px 0 8px;font-size:12.5px">${esc(t("For {shop} only. You can give up to {max}% off.", { shop: shopName, max: rights.maxPct }))}</p>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <input class="input" type="number" min="0" step="0.5" inputmode="decimal" style="width:90px" data-r164="amt">
        <select class="input" style="width:auto" data-r164="kind"><option value="pct">%</option><option value="amt">${esc(currency)} / ${esc(t("per piece"))}</option></select>
        <button type="button" class="btn btn-primary btn-sm" data-r164="go">${esc(t("Apply"))}</button></div>`;
    box.querySelector('[data-r164="go"]').addEventListener("click", async (e) => {
      const n = Number(box.querySelector('[data-r164="amt"]').value) || 0;
      const kind = box.querySelector('[data-r164="kind"]').value;
      if (n <= 0) return;
      e.target.disabled = true;
      let bad = null;
      for (const v of p.variants || []) {
        if (!(v.price > 0)) continue;
        const price = kind === "pct" ? tierPrice(v.price, n) : Math.max(0, Math.round((v.price - n) * 100) / 100);
        const r = await setOverride(rep.accountId, clientId, v.id, price, `Item discount ${kind === "pct" ? n + "%" : currency + n}`, null);
        if (!r.ok) { bad = r.error || "Could not save"; break; }
      }
      e.target.disabled = false;
      if (bad) { toast(bad, { type: "danger" }); return; }
      toast(t("Done — the new price is saved for this shop."), { type: "success" });
      setTimeout(() => window.location.reload(), 900);
    });
  }
  const price = card.querySelector(".r164-price");
  if (price) price.after(box); else card.prepend(box);
  return true;
}
