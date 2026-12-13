// =============================================================================
// OGGI Wholesale v2 — PLANS & PRICES (screens)         Chat 10, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section I, voice note 163 (28:29–32:40): "three subscriptions — Desk only,
// website only, Desk + website", and the Desk "pay per item, price depending on
// how many images the item gets".
//
//   #/owner/plans       OGGI owner — PLANS & PRICES. Every plan's name (English +
//                       Arabic), monthly price and what it unlocks; the per-item
//                       generation price; and every store with its plan and this
//                       month's quoted items. Rows in the database, no build.
//   #/wholesaler/plan   the wholesaler — MY PLAN. What they are on, what they pay,
//                       what is included and what is not, the three plans side by
//                       side, the per-item price, and this month's items.
//
// Exported for other screens (each inserted there as a single line):
//   planPicker(wid, onChange)   the plan on each card of the owner's Wholesalers page
//   ownerPlansLink()            the way into #/owner/plans from that page
//   myPlanDashboardCard()       the way into #/wholesaler/plan from the Dashboard
//   planGate(outlet, module)    an upgrade card on a screen the plan does not include
//   quoteLine(items)            "≈ $8 for 2 items" under the photo request's send button
//
// The lock is in the database (migration 150, v2_has_module). These screens only
// SAY what the server enforces, so a person sees why, instead of an empty page.
// Light mode, cards not rows, phone first (360px), Arabic + English.
// =============================================================================

import { devAuth } from "../lib/dev-auth.js";
import { esc, pageHeader } from "../lib/utils.js";
import { t, lang, applyDir, langToggle } from "../lib/i18n.js";
import { toast } from "../components/toast.js";
import { seatsCard } from "../components/r164-tiers.js";   // 153 (Recording 164, Desk #826): seats on the plan
import {
  MODULES, getPlans, getGenerationPricing, quoteFor, quoteItems, price, getMyPlan, myPlanOnce, planHas,
  getMyCharges, getOwnerPlansOverview, ownerOverviewOnce, setWholesalerPlan, savePlan, saveGenerationPricing,
  upgradeLink,
} from "../data/plans.js";

const MODULE_TEXT = {
  desk: { icon: "📸", name: "Desk", what: "AI product photos by Estalon, approved by you, on WhatsApp" },
  website: { icon: "🏬", name: "Website", what: "Your own store website: storefronts, catalogues, buyers order from their phone" },
};

function planName(p) {
  if (!p) return "";
  return lang() === "ar" ? (p.name_ar || p.name_en) : (p.name_en || p.name_ar);
}
function planBlurb(p) {
  if (!p) return "";
  return lang() === "ar" ? (p.blurb_ar || p.blurb_en) : (p.blurb_en || p.blurb_ar);
}

function injectStyles() {
  if (document.getElementById("plans-styles")) return;
  const st = document.createElement("style");
  st.id = "plans-styles";
  st.textContent = `
  .pl-wrap{max-width:960px}
  .pl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin:12px 0 20px}
  .pl-card{background:var(--bg-surface,#fff);border:1px solid var(--border-subtle,#e4e4e7);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:8px;position:relative;transition:transform var(--duration-fast,.15s) var(--ease-out,ease),box-shadow var(--duration-fast,.15s)}
  .pl-card.is-mine{border:2px solid var(--accent,#0f766e);box-shadow:0 6px 20px rgba(15,118,110,.12)}
  .pl-card h3{margin:0;font-size:17px}
  .pl-price{font-size:28px;font-weight:750;letter-spacing:-.02em}
  .pl-price small{font-size:13px;font-weight:500;color:var(--fg-3,#61727C)}
  .pl-mine-badge{position:absolute;top:12px;inset-inline-end:12px;background:var(--accent,#0f766e);color:#fff;font-size:12px;font-weight:650;border-radius:999px;padding:3px 10px}
  .pl-mods{list-style:none;margin:4px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
  .pl-mods li{display:flex;gap:8px;align-items:flex-start;font-size:14px;line-height:1.35}
  .pl-mods li.off{color:var(--fg-3,#61727C)}
  .pl-mods .tick{flex:0 0 22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700}
  .pl-mods li.on .tick{background:var(--accent-tint,#e6f4f1);color:var(--accent,#0f766e)}
  .pl-mods li.off .tick{background:var(--bg-sunken,#f0f1f6);color:var(--fg-3,#61727C)}
  .pl-tiers{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
  .pl-tier{background:var(--bg-sunken,#f6f7f9);border-radius:12px;padding:12px;text-align:center}
  .pl-tier b{display:block;font-size:22px}
  .pl-tier span{font-size:12px;color:var(--fg-3,#61727C)}
  .pl-stat{display:flex;gap:12px;flex-wrap:wrap}
  .pl-stat > div{flex:1;min-width:130px;background:var(--bg-sunken,#f6f7f9);border-radius:12px;padding:12px}
  .pl-stat b{display:block;font-size:20px}
  .pl-stat span{font-size:12px;color:var(--fg-3,#61727C)}
  .pl-items{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-top:8px}
  .pl-item{border:1px solid var(--border-subtle,#e4e4e7);border-radius:12px;padding:10px;font-size:13px}
  .pl-item b{display:block;font-size:15px}
  .pl-edit{display:flex;flex-direction:column;gap:10px}
  .pl-edit label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}
  .pl-edit input[type=text],.pl-edit input[type=number]{min-height:44px;font-size:16px;padding:8px 12px;border:1px solid var(--border-default,#d4d4d8);border-radius:10px;background:#fff}
  .pl-checks{display:flex;gap:10px;flex-wrap:wrap}
  .pl-checks label{flex-direction:row;align-items:center;gap:8px;min-height:44px;padding:0 12px;border:1px solid var(--border-default,#d4d4d8);border-radius:10px;font-weight:500}
  .pl-row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .pl-stores{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
  .pl-store{border:1px solid var(--border-subtle,#e4e4e7);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px;background:#fff}
  .pl-store select,.pl-picker select{min-height:44px;font-size:15px;border-radius:10px;padding:0 10px;border:1px solid var(--border-default,#d4d4d8);background:#fff}
  .pl-picker{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid var(--border-subtle,#e4e4e7)}
  .pl-picker .lbl{font-size:12px;font-weight:650;color:var(--fg-2,#3f3f46)}
  .pl-picker .note{font-size:12px;color:var(--fg-3,#61727C)}
  .pl-upgrade{border:1px solid var(--accent-300,#99d5c9);background:var(--accent-50,#f0faf8);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:10px;margin-bottom:16px}
  .pl-upgrade h3{margin:0;font-size:17px}
  .pl-upgrade p{margin:0}
  .pl-actions{display:flex;gap:8px;flex-wrap:wrap}
  .pl-actions .btn{min-height:44px;display:inline-flex;align-items:center}
  .pl-quote{font-size:14px;color:var(--fg-2,#3f3f46);margin:8px 0 0;flex-basis:100%}
  .pl-quote b{color:var(--fg,#111)}
  .pl-dash{display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:space-between;padding:16px;border-radius:16px;margin-bottom:16px}
  .pl-dash .txt{flex:1;min-width:200px}
  .pl-dash p{margin:4px 0 0}
  @media (max-width:420px){.pl-tiers{grid-template-columns:1fr 1fr 1fr}.pl-price{font-size:24px}.pl-row2{grid-template-columns:1fr}}
  `;
  document.head.appendChild(st);
}

function moduleList(unlocks) {
  return `<ul class="pl-mods">${MODULES.map((m) => {
    const on = (unlocks || []).includes(m);
    const mt = MODULE_TEXT[m];
    return `<li class="${on ? "on" : "off"}"><span class="tick">${on ? "✓" : "—"}</span><span><b>${esc(mt.icon)} ${esc(t(mt.name))}</b> · ${esc(t(mt.what))}</span></li>`;
  }).join("")}</ul>`;
}

function tiersHtml(p) {
  const c = p.currency || "$";
  return `<div class="pl-tiers">
    <div class="pl-tier"><b>${esc(price(p.small_price, c))}</b><span>${esc(t("1–{n} images", { n: p.small_max_images }))}</span></div>
    <div class="pl-tier"><b>${esc(price(p.large_price, c))}</b><span>${esc(t("{a}–{b} images", { a: p.small_max_images + 1, b: p.large_max_images }))}</span></div>
    <div class="pl-tier"><b>+${esc(price(p.extra_per_image, c))}</b><span>${esc(t("each image above {n}", { n: p.large_max_images }))}</span></div>
  </div>`;
}

// =============================================================== the owner
/** The plan of one store, on its card of the owner's Wholesalers page. */
export function planPicker(wid, onChange = () => {}) {
  injectStyles();
  const box = document.createElement("div");
  box.className = "pl-picker";
  box.setAttribute("data-testid", "plan-picker");
  box.innerHTML = `<span class="lbl">${esc(t("Plan"))}</span><span class="note">${esc(t("Loading…"))}</span>`;
  Promise.all([getPlans(), ownerOverviewOnce()]).then(([plans, byWid]) => {
    const row = byWid.get(wid);
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", t("Plan"));
    plans.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.code;
      o.textContent = `${planName(p)} · ${price(p.monthly_price, p.currency)}/${t("mo")}`;
      if (row?.plan_code === p.code) o.selected = true;
      sel.appendChild(o);
    });
    const note = document.createElement("span");
    note.className = "note";
    note.textContent = row && row.month_items > 0
      ? t("{n} items this month · {p} quoted", { n: row.month_items, p: price(row.month_quoted, "$") })
      : t("No items made this month");
    sel.addEventListener("change", async () => {
      const chosen = plans.find((p) => p.code === sel.value);
      sel.disabled = true;
      const res = await setWholesalerPlan(wid, sel.value);
      sel.disabled = false;
      if (!res.ok) { toast(res.error || t("Could not change the plan"), { type: "danger" }); sel.value = row?.plan_code || ""; return; }
      toast(t("Plan changed to {p}", { p: planName(chosen) }), { type: "success" });
      onChange();
    });
    box.innerHTML = "";
    const lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = t("Plan");
    box.append(lbl, sel, note);
  }).catch(() => { box.querySelector(".note").textContent = t("Could not load the plans"); });
  return box;
}

/** The way into Plans & prices, at the top of the owner's Wholesalers page. */
export function ownerPlansLink() {
  injectStyles();
  const card = document.createElement("div");
  card.className = "card pl-dash";
  card.setAttribute("data-testid", "owner-plans-link");
  card.innerHTML = `<div class="txt"><strong>💳 ${esc(t("Plans & prices"))}</strong>
    <p class="muted">${esc(t("Desk only, Website only, Desk + website — and the price per item for AI photos. Change any price here; no update needed."))}</p></div>
    <div class="pl-actions"><a class="btn btn-primary" href="#/owner/plans">${esc(t("Plans & prices"))}</a></div>`;
  return card;
}

async function ownerPlansView(outlet) {
  injectStyles();
  const page = document.createElement("div");
  page.className = "pl-wrap";
  applyDir(page);
  outlet.appendChild(page);
  const head = pageHeader(t("Plans & prices"), t("What each plan costs and includes, the price per item for AI photos, and every store's plan. Saved straight to the database — the app reads the new numbers at once."));
  head.querySelector(".page-actions")?.appendChild(langToggle(() => { outlet.innerHTML = ""; ownerPlansView(outlet); }));
  page.appendChild(head);
  const body = document.createElement("div");
  body.textContent = t("Loading…");
  page.appendChild(body);

  let plans, pricing, byWid;
  try {
    [plans, pricing, byWid] = await Promise.all([getPlans({ fresh: true }), getGenerationPricing({ fresh: true }), getOwnerPlansOverview()]);
  } catch (e) {
    body.innerHTML = `<div class="card" style="padding:16px">${esc(t("Could not load"))}: ${esc(e.message)}</div>`;
    return;
  }
  body.innerHTML = "";
  const rerender = () => { outlet.innerHTML = ""; ownerPlansView(outlet); };

  // ---- the three plans, each editable in place
  const h1 = document.createElement("h2");
  h1.textContent = t("Plans");
  h1.style.cssText = "font-size:18px;margin:8px 0 0";
  body.appendChild(h1);
  const grid = document.createElement("div");
  grid.className = "pl-grid";
  plans.forEach((p) => grid.appendChild(planEditor(p, byWid, rerender)));
  body.appendChild(grid);

  // ---- per-item generation price
  const h2 = document.createElement("h2");
  h2.textContent = t("Price per item for AI photos");
  h2.style.cssText = "font-size:18px;margin:8px 0 0";
  body.appendChild(h2);
  body.appendChild(pricingEditor(pricing, rerender));

  // ---- every store, its plan, this month
  const h3 = document.createElement("h2");
  h3.textContent = t("Stores");
  h3.style.cssText = "font-size:18px;margin:20px 0 8px";
  body.appendChild(h3);
  const stores = document.createElement("div");
  stores.className = "pl-stores";
  [...byWid.values()].forEach((r) => {
    const card = document.createElement("div");
    card.className = "pl-store";
    card.innerHTML = `<div><b>${esc(r.brand || r.wid)}</b> <span class="muted" style="font-size:12px">${esc(r.wid)}</span></div>
      <div class="muted" style="font-size:13px">${esc(t("This month: {n} items · {p}", { n: r.month_items, p: price(r.month_quoted, pricing.currency) }))}</div>`;
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", t("Plan for {s}", { s: r.brand || r.wid }));
    plans.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.code;
      o.textContent = `${planName(p)} · ${price(p.monthly_price, p.currency)}/${t("mo")}`;
      if (p.code === r.plan_code) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener("change", async () => {
      sel.disabled = true;
      const res = await setWholesalerPlan(r.wid, sel.value);
      if (!res.ok) { toast(res.error || t("Could not change the plan"), { type: "danger" }); sel.value = r.plan_code; sel.disabled = false; return; }
      toast(t("Plan changed to {p}", { p: planName(plans.find((x) => x.code === sel.value)) }), { type: "success" });
      rerender();
    });
    card.appendChild(sel);
    stores.appendChild(card);
  });
  body.appendChild(stores);
}

function planEditor(p, byWid, rerender) {
  const on = [...byWid.values()].filter((r) => r.plan_code === p.code).length;
  const card = document.createElement("div");
  card.className = "pl-card";
  card.setAttribute("data-plan", p.code);
  card.innerHTML = `
    <h3>${esc(planName(p))}</h3>
    <div class="pl-price">${esc(price(p.monthly_price, p.currency))}<small> / ${esc(t("month"))}</small></div>
    ${moduleList(p.unlocks)}
    <div class="muted" style="font-size:12px">${esc(on === 1 ? t("1 store on this plan") : t("{n} stores on this plan", { n: on }))}</div>`;
  const form = document.createElement("form");
  form.className = "pl-edit";
  form.innerHTML = `
    <label>${esc(t("Name (English)"))}<input type="text" name="name_en" maxlength="60" value="${esc(p.name_en)}"></label>
    <label>${esc(t("Name (Arabic)"))}<input type="text" name="name_ar" maxlength="60" dir="rtl" value="${esc(p.name_ar)}"></label>
    <label>${esc(t("Monthly price"))}<input type="number" name="monthly_price" min="0" step="0.01" inputmode="decimal" value="${esc(p.monthly_price)}"></label>
    <div class="pl-checks">${MODULES.map((m) => `<label><input type="checkbox" name="m_${m}" ${p.unlocks.includes(m) ? "checked" : ""}> ${esc(MODULE_TEXT[m].icon)} ${esc(t(MODULE_TEXT[m].name))}</label>`).join("")}</div>
    <button class="btn btn-primary" type="submit" style="min-height:44px">${esc(t("Save"))}</button>`;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const unlocks = MODULES.filter((m) => fd.get(`m_${m}`));
    if (!unlocks.length) return toast(t("A plan must include the Desk, the website, or both."), { type: "warning" });
    const btn = form.querySelector("button");
    btn.disabled = true; btn.textContent = t("Saving…");
    const res = await savePlan({ code: p.code, name_en: fd.get("name_en"), name_ar: fd.get("name_ar"),
                                 monthly_price: Number(fd.get("monthly_price")), unlocks });
    if (!res.ok) { btn.disabled = false; btn.textContent = t("Save"); return toast(t(res.error) || t("Could not save"), { type: "danger" }); }
    toast(t("Saved."), { type: "success" });
    rerender();
  });
  card.appendChild(form);
  return card;
}

function pricingEditor(pr, rerender) {
  const card = document.createElement("div");
  card.className = "pl-card";
  card.setAttribute("data-testid", "pricing-editor");
  const examples = () => [3, 6, 8, 12].map((n) => `${t("{n} images", { n })} → <b>${esc(price(quoteFor(n, pr), pr.currency))}</b>`).join(" · ");
  card.innerHTML = `${tiersHtml(pr)}<p class="muted" style="margin:4px 0 0;font-size:13px" data-examples>${examples()}</p>`;
  const form = document.createElement("form");
  form.className = "pl-edit";
  form.innerHTML = `
    <div class="pl-row2">
      <label>${esc(t("First tier: up to … images"))}<input type="number" name="small_max_images" min="1" step="1" inputmode="numeric" value="${esc(pr.small_max_images)}"></label>
      <label>${esc(t("Price per item"))}<input type="number" name="small_price" min="0" step="0.01" inputmode="decimal" value="${esc(pr.small_price)}"></label>
      <label>${esc(t("Second tier: up to … images"))}<input type="number" name="large_max_images" min="2" step="1" inputmode="numeric" value="${esc(pr.large_max_images)}"></label>
      <label>${esc(t("Price per item"))}<input type="number" name="large_price" min="0" step="0.01" inputmode="decimal" value="${esc(pr.large_price)}"></label>
    </div>
    <label>${esc(t("Each image above the second tier"))}<input type="number" name="extra_per_image" min="0" step="0.01" inputmode="decimal" value="${esc(pr.extra_per_image)}"></label>
    <button class="btn btn-primary" type="submit" style="min-height:44px">${esc(t("Save prices"))}</button>`;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const p = {};
    for (const k of ["small_max_images", "small_price", "large_max_images", "large_price", "extra_per_image"]) p[k] = Number(fd.get(k));
    if (p.large_max_images <= p.small_max_images) return toast(t("The second tier must hold more images than the first."), { type: "warning" });
    const btn = form.querySelector("button");
    btn.disabled = true; btn.textContent = t("Saving…");
    const res = await saveGenerationPricing(p);
    if (!res.ok) { btn.disabled = false; btn.textContent = t("Save prices"); return toast(t(res.error) || t("Could not save"), { type: "danger" }); }
    toast(t("Saved."), { type: "success" });
    rerender();
  });
  card.appendChild(form);
  return card;
}

// ========================================================= the wholesaler
async function myPlanView(outlet) {
  injectStyles();
  const session = devAuth.getSession() || {};
  const page = document.createElement("div");
  page.className = "pl-wrap";
  applyDir(page);
  outlet.appendChild(page);
  const head = pageHeader(t("My plan"), t("What your plan includes, what you pay, and the AI photo items made this month."));
  head.querySelector(".page-actions")?.appendChild(langToggle(() => { outlet.innerHTML = ""; myPlanView(outlet); }));
  page.appendChild(head);
  const body = document.createElement("div");
  body.textContent = t("Loading…");
  page.appendChild(body);
  page.appendChild(seatsCard());   // Desk #826: extra salesperson $20, extra owner $30, staff seats

  let mine, plans, pricing, charges;
  try {
    [mine, plans, pricing, charges] = await Promise.all([getMyPlan(), getPlans(), getGenerationPricing(), getMyCharges(60)]);
  } catch (e) {
    body.innerHTML = `<div class="card" style="padding:16px">${esc(t("Could not load"))}: ${esc(e.message)}</div>`;
    return;
  }
  body.innerHTML = "";
  const cur = mine.currency || "$";
  const myPlanRow = plans.find((p) => p.code === mine.plan) || { name_en: mine.name_en, name_ar: mine.name_ar, unlocks: mine.unlocks };

  // ---- where I stand
  const now = document.createElement("div");
  now.className = "card";
  now.style.cssText = "padding:16px;border-radius:16px;margin-bottom:16px";
  now.setAttribute("data-testid", "my-plan-now");
  const paid = mine.paid_until
    ? (mine.is_paid_up ? t("Paid until {d}", { d: mine.paid_until }) : t("Not paid up — ended {d}", { d: mine.paid_until }))
    : t("No payment recorded yet");
  now.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
      <div><div class="muted" style="font-size:12px;font-weight:650">${esc(t("Your plan"))}</div>
        <div style="font-size:22px;font-weight:750">${esc(planName(myPlanRow))}</div>
        <div class="muted" style="font-size:13px">${esc(paid)}</div></div>
      <div class="pl-price">${esc(price(mine.my_price, cur))}<small> / ${esc(t("month"))}</small></div>
    </div>
    ${mine.negotiated ? `<p class="muted" style="font-size:13px;margin:6px 0 0">${esc(t("Your agreed price. The list price is {p}.", { p: price(mine.list_price, cur) }))}</p>` : ""}
    ${moduleList(myPlanRow.unlocks)}
    <div class="pl-stat" style="margin-top:12px">
      <div><b>${esc(String(mine.month_items || 0))}</b><span>${esc(t("AI photo items this month"))}</span></div>
      <div><b>${esc(price(mine.month_quoted || 0, pricing.currency))}</b><span>${esc(t("for those items, at the price when sent"))}</span></div>
    </div>`;
  body.appendChild(now);

  // ---- the three plans side by side
  const hp = document.createElement("h2");
  hp.textContent = t("The plans");
  hp.style.cssText = "font-size:18px;margin:4px 0 0";
  body.appendChild(hp);
  const grid = document.createElement("div");
  grid.className = "pl-grid";
  plans.forEach((p) => {
    const isMine = p.code === mine.plan;
    const card = document.createElement("div");
    card.className = `pl-card${isMine ? " is-mine" : ""}`;
    card.setAttribute("data-plan", p.code);
    card.innerHTML = `
      ${isMine ? `<span class="pl-mine-badge">${esc(t("Your plan"))}</span>` : ""}
      <h3>${esc(planName(p))}</h3>
      <div class="pl-price">${esc(price(p.monthly_price, p.currency))}<small> / ${esc(t("month"))}</small></div>
      <p class="muted" style="margin:0;font-size:13px">${esc(planBlurb(p))}</p>
      ${moduleList(p.unlocks)}`;
    if (!isMine) {
      const a = document.createElement("a");
      a.className = "btn";
      a.style.cssText = "min-height:44px;display:inline-flex;align-items:center;justify-content:center;margin-top:auto";
      a.href = upgradeLink(session.wholesalerName || session.wid, p.name_en);
      a.target = "_blank"; a.rel = "noopener";
      a.textContent = t("Ask OGGI to switch");
      card.appendChild(a);
    }
    grid.appendChild(card);
  });
  body.appendChild(grid);

  // ---- per-item price
  const hg = document.createElement("h2");
  hg.textContent = t("Price per item for AI photos");
  hg.style.cssText = "font-size:18px;margin:4px 0 0";
  body.appendChild(hg);
  const gp = document.createElement("div");
  gp.className = "pl-card";
  gp.innerHTML = `${tiersHtml(pricing)}<p class="muted" style="margin:6px 0 0;font-size:13px">${esc(t("The price of each product depends on how many images it gets. You see it before you send."))}</p>`;
  body.appendChild(gp);

  // ---- this month's items
  if (charges.length) {
    const hi = document.createElement("h2");
    hi.textContent = t("Recent AI photo items");
    hi.style.cssText = "font-size:18px;margin:20px 0 0";
    body.appendChild(hi);
    const items = document.createElement("div");
    items.className = "pl-items";
    charges.forEach((c) => {
      const d = document.createElement("div");
      d.className = "pl-item";
      d.innerHTML = `<b>${esc(c.code || "—")}</b>${esc(t("{n} images", { n: c.images }))} · ${esc(price(c.price, c.currency))}
        <div class="muted" style="font-size:12px">${esc(new Date(c.created_at).toLocaleDateString(lang() === "ar" ? "ar-LB" : "en-GB"))}</div>`;
      items.appendChild(d);
    });
    body.appendChild(items);
  }
}

/** The way into My plan, on the wholesaler's Dashboard. */
export async function myPlanDashboardCard() {
  injectStyles();
  const mine = await myPlanOnce();
  const card = document.createElement("div");
  card.className = "card pl-dash";
  card.setAttribute("data-testid", "my-plan-card");
  applyDir(card);
  const name = mine ? (lang() === "ar" ? mine.name_ar : mine.name_en) : "";
  card.innerHTML = `<div class="txt"><strong>💳 ${esc(t("My plan"))}${name ? `: ${esc(name)}` : ""}</strong>
    <p class="muted">${esc(mine && mine.month_items > 0
      ? t("{n} AI photo items this month · {p}", { n: mine.month_items, p: price(mine.month_quoted, "$") })
      : t("What your plan includes, and the price per item for AI photos."))}</p></div>
    <div class="pl-actions"><a class="btn" href="#/wholesaler/plan">${esc(t("My plan"))}</a></div>`;
  return card;
}

// ===================================================== the upgrade prompts
/** A card that explains, in the person's language, that their plan does not
 *  include `module`, which plans do, and one tap to ask OGGI. */
export function upgradeCard(module, mine, plans) {
  injectStyles();
  const mt = MODULE_TEXT[module];
  const session = devAuth.getSession() || {};
  const withIt = (plans || []).filter((p) => p.unlocks.includes(module));
  const best = withIt.find((p) => mine && MODULES.every((m) => !mine.unlocks?.includes(m) || p.unlocks.includes(m))) || withIt[0];
  const card = document.createElement("div");
  card.className = "pl-upgrade";
  card.setAttribute("data-testid", `upgrade-${module}`);
  applyDir(card);
  card.innerHTML = `<h3>${esc(mt.icon)} ${esc(t(module === "desk" ? "AI product photos are not in your plan" : "Your store website is not in your plan"))}</h3>
    <p>${esc(t("Your plan is {p}. {m} is part of {q}.", { p: mine ? (lang() === "ar" ? mine.name_ar : mine.name_en) : "—", m: t(mt.name), q: best ? planName(best) : "—" }))}</p>
    ${best ? `<p class="muted" style="font-size:14px">${esc(planName(best))} · <b>${esc(price(best.monthly_price, best.currency))}</b> / ${esc(t("month"))}</p>` : ""}`;
  const acts = document.createElement("div");
  acts.className = "pl-actions";
  if (best) {
    const a = document.createElement("a");
    a.className = "btn btn-primary";
    a.href = upgradeLink(session.wholesalerName || session.wid, best.name_en);
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = t("Ask OGGI to upgrade");
    acts.appendChild(a);
  }
  const see = document.createElement("a");
  see.className = "btn";
  see.href = "#/wholesaler/plan";
  see.textContent = t("See the plans");
  acts.appendChild(see);
  card.appendChild(acts);
  return card;
}

/** Put the upgrade card at the top of `outlet` when the plan lacks `module`.
 *  Resolves true when it did. Never hides the screen itself: the database is
 *  the lock, and whatever the screen can still show, it shows. */
export async function planGate(outlet, module) {
  const mine = await myPlanOnce();
  if (!mine || planHas(mine, module)) return false;
  const plans = await getPlans().catch(() => []);
  const card = upgradeCard(module, mine, plans);
  const anchor = outlet.querySelector(".page-header");
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
  else outlet.insertBefore(card, outlet.firstChild);
  return true;
}

// ====================================================== the price before sending
/** "Price: $8 · 2 products × $4" under the photo request's send button. */
export function quoteLine(items) {
  injectStyles();
  const p = document.createElement("p");
  p.className = "pl-quote";
  p.setAttribute("data-testid", "photo-quote");
  applyDir(p);
  const counts = (items || []).map((it) => Math.max(1, (it.styles || []).length));
  getGenerationPricing().then((pr) => {
    const q = quoteItems(counts, pr);
    const same = q.per.every((x) => x === q.per[0]);
    p.innerHTML = `${esc(t("Price"))}: <b>${esc(price(q.total, pr.currency))}</b> · ` + esc(same
      ? t("{n} products × {p}", { n: counts.length, p: price(q.per[0] ?? 0, pr.currency) })
      : t("{n} products", { n: counts.length }));
  }).catch(() => p.remove());
  return p;
}

export function registerPlanRoutes(router) {
  router.register("/owner/plans", (outlet) => ownerPlansView(outlet));
  router.register("/wholesaler/plan", (outlet) => myPlanView(outlet));
}
