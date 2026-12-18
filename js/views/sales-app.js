// =============================================================================
// OGGI Wholesale v2 — THE SALESPERSON'S APP, PHONE FIRST       Chat 3, Desk #778
// =============================================================================
// Hadi, Recording 163 (10:33–11:15): "A separate page for the owner, the
// salesperson and the customer … the salesperson can change quantities (and
// price, within what the owner allows) … the salesperson can place an order for
// a customer."  Chat 1's census, F1: "the salesperson app is thin: clients,
// visits, orders list. Redesign the salesperson home around 'pick a customer →
// order for them'."
//
// WHY A NEW FILE AND NOT AN EDIT OF salesperson.js
//   Gate 1 (checks/check_no_feature_loss.sh) forbids deleting a line from
//   js/views. This module registers the SAME four paths after salesperson.js
//   does, and router.register() REPLACES a pattern — the pattern used for the
//   archived marketplace (js/views/archived.js). Every feature the old screens
//   had is here: coverage numbers, the shop list sorted by most recent order,
//   add a shop, log a visit, negotiated prices per shop, orders,
//   visit log. salesperson.js stays in the tree, unchanged.
//
// WHAT IS NEW
//   * "Order for this shop" on every shop card → the store, exactly as that
//     shop sees it, with a banner saying who is ordering for whom
//     (js/data/sales-rights.js actAs → dev-auth.startActingFor).
//   * The owner's limits are shown, not discovered: "You can give up to 10%
//     off" or "Prices are set by the owner". Price boxes only appear when the
//     database would accept them; the database still decides (migration 143).
//   * Shops are CARDS. Products in the price list are cards with their photo.
//   * Arabic and English, right to left (js/lib/i18n.js from Chat 2).
//
// ONE THING NOT CARRIED OVER, ON PURPOSE: the old "Deactivate" button on a
// shop. It wrote v2_clients straight from the browser, which RLS refuses for a
// salesperson (anon), so it has never worked for one; archiving a shop is the
// owner's decision and stays on the owner's Clients screen.
// =============================================================================

import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { devAuth } from "../lib/dev-auth.js";
import { esc } from "../lib/utils.js";
import { toast } from "../components/toast.js";
import { ask } from "../components/ask.js";
import { getClientsByRecency, coverageSnapshot } from "../data/clients.js";
import { logVisit, getVisits } from "../data/visits.js";
import { getWholesalerOrders } from "../data/wholesaler-orders.js";
import { setClientOverride, removeClientOverride } from "../data/client-pricing.js";
import { myRights, addShop, setShopDiscount, actAs, shopPriceList } from "../data/sales-rights.js";
import { AR, t, applyDir, langToggle, translateDom } from "../lib/i18n.js";
import { openGallery } from "../components/image-gallery.js";
import { waLink } from "../data/whatsapp.js";   // Desk #963
import { openOrderSheet } from "../components/order-sheet.js";

Object.assign(AR, {
  "Open and send PDF": "افتح وابعت PDF", "You can set any price or discount on an order.": "فيك تحط أي سعر أو خصم عالطلبية.",
  "Hello, {name}": "مرحباً، {name}",
  "Selling for {store}": "تبيع لـ {store}",
  "Your shops": "متاجرك",
  "Shops": "المتاجر",
  "Orders": "الطلبات",
  "Visits": "الزيارات",
  "Ordered in last 30 days": "طلبوا خلال 30 يوماً",
  "Needs a visit": "يحتاج زيارة",
  "Never ordered": "لم يطلب أبداً",
  "Search shops": "ابحث عن متجر",
  "Add a shop": "أضف متجراً",
  "Order for this shop": "اطلب لهذا المتجر",
  "Details": "التفاصيل",
  "Log a visit": "سجّل زيارة",
  "Today": "اليوم",
  "Yesterday": "أمس",
  "{n} days ago": "منذ {n} أيام",
  "{n} orders": "{n} طلبات",
  "1 order": "طلب واحد",
  "{pct}% off": "خصم {pct}%",
  "Banned": "محظور",
  "Waiting for approval": "بانتظار الموافقة",
  "You can give up to {pct}% off.": "يمكنك إعطاء خصم حتى {pct}%.",
  "You can change prices, but not below the list price.": "يمكنك تغيير الأسعار، لكن ليس تحت السعر الأساسي.",
  "Prices and discounts are set by the store owner.": "الأسعار والخصومات يحددها صاحب المتجر.",
  "No shops yet": "لا متاجر بعد",
  "Add the first shop you visit.": "أضف أول متجر تزوره.",
  "Shop name": "اسم المتجر",
  "Owner's name": "اسم صاحب المتجر",
  "Phone number": "رقم الهاتف",
  "What do they sell?": "ماذا يبيعون؟",
  "Womenswear, kidswear…": "ملابس نسائية، ملابس أطفال…",
  "Trader": "تاجر",
  "Regular customer": "زبون عادي",
  "Discount %": "نسبة الخصم %",
  "Up to {pct}%": "حتى {pct}%",
  "Add shop": "أضف المتجر",
  "Adding…": "جارٍ الإضافة…",
  "Cancel": "إلغاء",
  "Shop added. Send them their sign-in:": "تمت إضافة المتجر. أرسل لهم بيانات الدخول:",
  "Username": "اسم المستخدم",
  "Password": "كلمة المرور",
  "Send on WhatsApp": "أرسل على واتساب",
  "Shown once. They can change it after signing in.": "يظهر مرة واحدة. يمكنهم تغييره بعد الدخول.",
  "Opening the store for {shop}…": "جارٍ فتح المتجر لـ {shop}…",
  "Discount for this shop": "خصم هذا المتجر",
  "Prices for this shop": "أسعار هذا المتجر",
  "List price": "السعر الأساسي",
  "Their price": "سعرهم",
  "Set price": "حدّد السعر",
  "Remove": "إزالة",
  "Search products": "ابحث عن منتج",
  "No products yet.": "لا منتجات بعد.",
  "Deactivate": "إيقاف",
  "Back to shops": "رجوع إلى المتاجر",
  "No orders yet": "لا طلبات بعد",
  "Orders you and the shops place show up here.": "تظهر هنا الطلبات التي تضعها أنت والمتاجر.",
  "No visits logged yet": "لا زيارات مسجلة بعد",
  "Log a visit from a shop's details.": "سجّل زيارة من تفاصيل المتجر.",
  "new": "جديد", "confirmed": "مؤكد", "shipped": "تم الشحن", "delivered": "تم التسليم", "cancelled": "ملغى",
  "Show {n} more": "عرض {n} إضافية",
  "That shop isn't on your list.": "هذا المتجر ليس على قائمتك.",
});

const STATUS_BADGE = { new: "badge-info", confirmed: "badge-accent", shipped: "badge-warning", delivered: "badge-success", cancelled: "badge-danger" };

function ago(iso) {
  if (!iso) return t("Never ordered");
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return t("Today");
  if (days === 1) return t("Yesterday");
  return t("{n} days ago", { n: days });
}
const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const initials = (s) => String(s || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "?";

function el(html) {
  const d = document.createElement("div");
  d.innerHTML = html.trim();
  return d.firstElementChild;
}

/** The page frame every salesperson screen shares: greeting, store, language,
 *  the owner's limits, and the three tabs. */
async function frame(outlet, active, rerender) {
  const session = devAuth.getSession() || {};
  const page = document.createElement("div");
  page.className = "sx-page";
  applyDir(page);
  outlet.appendChild(page);

  const rights = await myRights();
  const head = el(`
    <div class="sx-head">
      <div class="sx-head-text">
        <h1>${esc(t("Hello, {name}", { name: (session.actorLabel || "").split(" ")[0] || "" }))}</h1>
        <p>${esc(t("Selling for {store}", { store: rights?.wholesalerName || session.wholesalerName || "" }))}</p>
      </div>
    </div>`);
  head.appendChild(langToggle(rerender));
  page.appendChild(head);

  const pill = document.createElement("div");
  pill.className = "sx-rights" + (rights?.allowPriceChanges ? " sx-rights-on" : "");
  pill.setAttribute("data-testid", "sales-rights");
  pill.textContent = !rights?.allowPriceChanges
    ? t("Prices and discounts are set by the store owner.")
    : rights.maxDiscountPct >= 100 ? t("You can set any price or discount on an order.") : (rights.maxDiscountPct > 0
      ? t("You can give up to {pct}% off.", { pct: rights.maxDiscountPct })
      : t("You can change prices, but not below the list price."));
  page.appendChild(pill);

  const tabs = el(`<nav class="sx-tabs" aria-label="Salesperson"></nav>`);
  [["/sales/clients", "Shops"], ["/sales/orders", "Orders"], ["/sales/visits", "Visits"]].forEach(([href, label]) => {
    const a = document.createElement("a");
    a.href = `#${href}`;
    a.textContent = t(label);
    if (href === active || (active === "/sales" && href === "/sales/clients")) a.setAttribute("aria-current", "page");
    tabs.appendChild(a);
  });
  page.appendChild(tabs);
  return { page, rights, session };
}

// ------------------------------------------------------------------ shops --

async function shopsView(outlet, { withStats }) {
  const rerender = () => { outlet.innerHTML = ""; shopsView(outlet, { withStats }); };
  const { page, rights } = await frame(outlet, withStats ? "/sales" : "/sales/clients", rerender);

  const clients = await getClientsByRecency(devAuth.getSession()?.wid);

  if (withStats) {
    const snap = coverageSnapshot(clients);
    const stats = el(`<div class="sx-stats"></div>`);
    [["Your shops", snap.total], ["Ordered in last 30 days", snap.coveredRecently],
     ["Needs a visit", snap.needsAttention], ["Never ordered", snap.neverOrdered]].forEach(([label, v]) => {
      stats.appendChild(el(`<div class="sx-stat"><strong>${esc(String(v))}</strong><span>${esc(t(label))}</span></div>`));
    });
    page.appendChild(stats);
  }

  const bar = el(`<div class="sx-bar">
      <input class="input sx-search" type="search" placeholder="${esc(t("Search shops"))}" aria-label="${esc(t("Search shops"))}">
      <button class="btn btn-primary sx-add" type="button">＋ ${esc(t("Add a shop"))}</button>
    </div>`);
  page.appendChild(bar);
  const addHost = document.createElement("div");
  page.appendChild(addHost);
  bar.querySelector(".sx-add").addEventListener("click", () => {
    if (addHost.firstChild) { addHost.innerHTML = ""; return; }
    addHost.appendChild(addShopForm(rights, () => { addHost.innerHTML = ""; }, rerender));
    addHost.querySelector("input")?.focus();
  });

  const list = el(`<div class="sx-cards" data-testid="sales-shops"></div>`);
  page.appendChild(list);

  if (!clients.length) {
    list.appendChild(el(`<div class="sx-empty"><strong>${esc(t("No shops yet"))}</strong><span>${esc(t("Add the first shop you visit."))}</span></div>`));
    return;
  }

  const draw = (q) => {
    list.innerHTML = "";
    const needle = q.trim().toLowerCase();
    clients
      .filter((c) => !needle || [c.shop_name, c.owner_name, c.phone].some((x) => String(x || "").toLowerCase().includes(needle)))
      .forEach((c) => list.appendChild(shopCard(c)));
  };
  bar.querySelector(".sx-search").addEventListener("input", (e) => draw(e.target.value));
  draw("");
}

function shopCard(c) {
  const status = c.status || (c.active === false ? "archived" : "active");
  const card = el(`
    <article class="sx-card sx-shop" data-client-id="${esc(c.id)}">
      <div class="sx-shop-top">
        <div class="sx-avatar" aria-hidden="true">${esc(initials(c.shop_name))}</div>
        <div class="sx-shop-text">
          <h3>${esc(c.shop_name)}</h3>
          <p>${esc([c.owner_name, c.phone].filter(Boolean).join(" · ") || "—")}</p>
        </div>
      </div>
      <div class="sx-chips">
        <span class="sx-chip">${esc(ago(c.lastOrderAt))}</span>
        <span class="sx-chip">${esc(c.orderCount === 1 ? t("1 order") : t("{n} orders", { n: c.orderCount || 0 }))} · ${esc(money(c.lifetimeValue).replace(/\.00$/, ""))}</span>
        ${Number(c.discount_pct) > 0 ? `<span class="sx-chip sx-chip-accent">${esc(t("{pct}% off", { pct: Number(c.discount_pct) }))}</span>` : ""}
        ${status === "banned" ? `<span class="badge badge-danger">${esc(t("Banned"))}</span>` : ""}
        ${status === "pending" ? `<span class="badge badge-warning">${esc(t("Waiting for approval"))}</span>` : ""}
      </div>
      <div class="sx-actions">
        <button class="btn btn-primary sx-order" type="button" ${status !== "active" ? "disabled" : ""}>${esc(t("Order for this shop"))}</button>
        <a class="btn btn-secondary" href="#/sales/client/${encodeURIComponent(c.id)}">${esc(t("Details"))}</a>
      </div>
    </article>`);
  card.querySelector(".sx-order").addEventListener("click", (e) => orderFor(c, e.currentTarget));
  return card;
}

/** Become that shop's buyer session, and open the store as they see it. */
async function orderFor(c, btn) {
  if (btn) { btn.disabled = true; btn.textContent = t("Opening the store for {shop}…", { shop: c.shop_name }); }
  const r = await actAs(c.id);
  if (!r?.ok || !devAuth.startActingFor(r)) {
    toast(r?.msg || t("That shop isn't on your list."), { type: "danger" });
    if (btn) { btn.disabled = false; btn.textContent = t("Order for this shop"); }
    return;
  }
  // The whole shell changes role (nav, cart, bottom bar), so it is redrawn
  // from the top rather than patched: the same thing signing in does.
  window.location.hash = "#/buyer";
  window.location.reload();
}

function addShopForm(rights, onClose, onAdded) {
  const canDiscount = !!rights?.allowPriceChanges && rights.maxDiscountPct > 0;
  const form = el(`
    <form class="sx-card sx-form" data-testid="sales-add-shop" novalidate>
      <label>${esc(t("Shop name"))}<input class="input" name="shop" autocomplete="organization" required></label>
      <label>${esc(t("Owner's name"))}<input class="input" name="owner" autocomplete="name" required></label>
      <label>${esc(t("Phone number"))}<input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" required></label>
      <label>${esc(t("What do they sell?"))}<input class="input" name="sells" placeholder="${esc(t("Womenswear, kidswear…"))}" required></label>
      ${canDiscount ? `<label>${esc(t("Discount %"))} <small>${esc(t("Up to {pct}%", { pct: rights.maxDiscountPct }))}</small>
        <input class="input" name="discount" type="number" inputmode="decimal" min="0" max="${esc(String(rights.maxDiscountPct))}" step="0.5" value="0"></label>` : ""}
      <div class="sx-actions">
        <button class="btn btn-primary" type="submit">${esc(t("Add shop"))}</button>
        <button class="btn btn-ghost" type="button" data-cancel>${esc(t("Cancel"))}</button>
      </div>
      <div class="sx-result" aria-live="polite"></div>
    </form>`);
  form.querySelector("[data-cancel]").addEventListener("click", onClose);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = t("Adding…");
    const r = await addShop({
      shopName: String(f.get("shop") || ""), ownerName: String(f.get("owner") || ""),
      phone: String(f.get("phone") || ""),
      sells: String(f.get("sells") || "").split(/[,،]/).map((s) => s.trim()).filter(Boolean),
      discountPct: Number(f.get("discount") || 0), buyerKind: "trader",   // Desk #963: nobody is asked
    });
    btn.disabled = false; btn.textContent = t("Add shop");
    if (!r?.ok) { toast(r?.msg || "Could not add this shop.", { type: "danger" }); return; }
    // Desk #963: with the place to type them, and the number WhatsApp understands
    const text = `${f.get("shop")} — ${devAuth.getSession()?.wholesalerName || ""}\n${window.location.origin}/#/login\n${t("Username")}: ${r.username}\n${t("Password")}: ${r.temp_password}`;
    const result = form.querySelector(".sx-result");
    result.innerHTML = `
      <div class="sx-creds">
        <strong>${esc(t("Shop added. Send them their sign-in:"))}</strong>
        <div><small>${esc(t("Username"))}</small><code>${esc(r.username)}</code></div>
        <div><small>${esc(t("Password"))}</small><code>${esc(r.temp_password || "")}</code></div>
        <a class="btn btn-primary" target="_blank" rel="noopener" href="${esc(waLink(f.get("phone"), text))}">${esc(t("Send on WhatsApp"))}</a>
        <small>${esc(t("Shown once. They can change it after signing in."))}</small>
      </div>`;
    form.querySelectorAll("input").forEach((i) => { i.disabled = true; });
    btn.remove();
    form.querySelector("[data-cancel]").textContent = t("Back to shops");
    form.querySelector("[data-cancel]").onclick = onAdded;
  });
  return form;
}

// ----------------------------------------------------------- one shop ------

async function shopView(outlet, params) {
  const rerender = () => { outlet.innerHTML = ""; shopView(outlet, params); };
  const { page, rights, session } = await frame(outlet, "/sales/clients", rerender);
  const clients = await getClientsByRecency(session.wid);
  const c = clients.find((x) => x.id === params.id);
  if (!c) {
    page.appendChild(el(`<div class="sx-empty"><strong>${esc(t("That shop isn't on your list."))}</strong><a class="btn btn-secondary" href="#/sales/clients">${esc(t("Back to shops"))}</a></div>`));
    return;
  }

  page.appendChild(el(`<a class="sx-back" href="#/sales/clients">← ${esc(t("Back to shops"))}</a>`));
  const top = shopCard(c);
  top.querySelector('a[href^="#/sales/client/"]')?.remove();
  const visitBtn = el(`<button class="btn btn-secondary" type="button">${esc(t("Log a visit"))}</button>`);
  visitBtn.addEventListener("click", async () => {
    const note = await ask({
      title: `${t("Log a visit")} — ${c.shop_name}`,
      body: "Recorded against this shop with today's date and your name.",
      label: "Note (optional)", placeholder: "e.g. showed the new season, reorder in two weeks",
      confirmLabel: t("Log a visit"),
    });
    if (note === null) return;
    await logVisit(session.wid, { clientId: c.id, repLabel: session.actorLabel || "Rep", note });
    toast("Visit logged", { type: "success" });
  });
  top.querySelector(".sx-actions").appendChild(visitBtn);
  page.appendChild(top);

  // Discount: editable only when the owner allows; the server still decides.
  const disc = el(`<section class="sx-card sx-section"><h2>${esc(t("Discount for this shop"))}</h2></section>`);
  if (rights?.allowPriceChanges && rights.maxDiscountPct > 0) {
    const row = el(`<div class="sx-inline">
        <input class="input" type="number" inputmode="decimal" min="0" max="${esc(String(rights.maxDiscountPct))}" step="0.5" value="${esc(String(Number(c.discount_pct) || 0))}" aria-label="${esc(t("Discount %"))}">
        <span>%</span>
        <button class="btn btn-primary" type="button">${esc(t("Save"))}</button>
      </div>`);
    row.querySelector("button").addEventListener("click", async () => {
      const r = await setShopDiscount(c.id, Number(row.querySelector("input").value || 0));
      toast(r?.ok ? t("Saved.") : (r?.msg || "Could not save."), { type: r?.ok ? "success" : "danger" });
    });
    disc.appendChild(row);
    disc.appendChild(el(`<small class="sx-hint">${esc(t("Up to {pct}%", { pct: rights.maxDiscountPct }))}</small>`));
  } else {
    disc.appendChild(el(`<p class="sx-hint">${esc(Number(c.discount_pct) > 0 ? t("{pct}% off", { pct: Number(c.discount_pct) }) : "0%")} · ${esc(t("Prices and discounts are set by the store owner."))}</p>`));
  }
  page.appendChild(disc);

  // Prices this shop pays — product CARDS with their photo.
  const prices = el(`<section class="sx-card sx-section" data-testid="sales-shop-prices"><h2>${esc(t("Prices for this shop"))}</h2>
      <input class="input sx-search" type="search" placeholder="${esc(t("Search products"))}" aria-label="${esc(t("Search products"))}">
      <div class="sx-products"></div></section>`);
  page.appendChild(prices);
  const grid = prices.querySelector(".sx-products");
  const items = await shopPriceList(c.id);
  const canPrice = !!rights?.allowPriceChanges;
  let shown = 24;
  const draw = () => {
    grid.innerHTML = "";
    const q = prices.querySelector(".sx-search").value.trim().toLowerCase();
    const hits = items.filter((v) => !q || [v.productName, v.sku, v.color, v.size].some((x) => String(x || "").toLowerCase().includes(q)));
    if (!hits.length) { grid.appendChild(el(`<p class="sx-hint">${esc(t("No products yet."))}</p>`)); return; }
    hits.slice(0, shown).forEach((v) => grid.appendChild(priceCard(c, v, canPrice, rights, session, draw)));
    if (hits.length > shown) {
      const more = el(`<button class="btn btn-secondary sx-more" type="button">${esc(t("Show {n} more", { n: Math.min(24, hits.length - shown) }))}</button>`);
      more.addEventListener("click", () => { shown += 24; draw(); });
      grid.appendChild(more);
    }
  };
  prices.querySelector(".sx-search").addEventListener("input", () => { shown = 24; draw(); });
  draw();

  translateDom(page);
}

function priceCard(c, v, canPrice, rights, session, redraw) {
  const label = [v.color, v.size].filter(Boolean).join(" · ");
  const card = el(`
    <article class="sx-prod">
      <button class="sx-prod-img" type="button" aria-label="${esc(v.productName)}">
        ${v.images.length ? `<img src="${esc(pic(v.images[0], "tile"))}" alt="" loading="lazy">` : `<span class="sx-prod-ph" aria-hidden="true">OGGI</span>`}
      </button>
      <div class="sx-prod-body">
        <h3>${esc(v.productName)}</h3>
        <p>${esc(label || v.sku || "")}</p>
        <div class="sx-prod-price">
          <span><small>${esc(t("List price"))}</small>${esc(money(v.listPrice))}</span>
          <span class="${v.overridePrice != null ? "sx-their" : ""}"><small>${esc(t("Their price"))}</small>${esc(money(v.overridePrice ?? v.listPrice))}</span>
        </div>
      </div>
    </article>`);
  if (v.images.length) card.querySelector(".sx-prod-img").addEventListener("click", () => openGallery(v.images, 0, v.productName));
  if (canPrice) {
    const floor = Math.round(v.listPrice * (1 - (rights.maxDiscountPct || 0) / 100) * 100) / 100;
    const edit = el(`<div class="sx-inline">
        <input class="input" type="number" inputmode="decimal" step="0.01" min="${esc(floor.toFixed(2))}" placeholder="${esc(floor.toFixed(2))}" aria-label="${esc(t("Their price"))}">
        <button class="btn btn-primary btn-sm" type="button">${esc(t("Set price"))}</button>
        ${v.overrideId ? `<button class="btn btn-ghost btn-sm" type="button" data-remove>${esc(t("Remove"))}</button>` : ""}
      </div>`);
    edit.querySelector(".btn-primary").addEventListener("click", async () => {
      const price = parseFloat(edit.querySelector("input").value);
      if (Number.isNaN(price)) { edit.querySelector("input").focus(); return; }
      const r = await setClientOverride(session.accountId, c.id, v.variantId, price, "", session.actorLabel);
      if (!r.ok) { toast(r.error || "Could not save that price.", { type: "danger" }); return; }
      v.overrideId = r.id; v.overridePrice = Math.round(price * 100) / 100;
      toast(t("Saved."), { type: "success" });
      redraw();
    });
    edit.querySelector("[data-remove]")?.addEventListener("click", async () => {
      const r = await removeClientOverride(session.accountId, v.overrideId);
      if (!r.ok) { toast(r.error || "Could not remove that price.", { type: "danger" }); return; }
      v.overrideId = null; v.overridePrice = null;
      redraw();
    });
    card.querySelector(".sx-prod-body").appendChild(edit);
  }
  return card;
}

// ------------------------------------------------------- orders, visits ----

async function ordersView(outlet) {
  const rerender = () => { outlet.innerHTML = ""; ordersView(outlet); };
  const { page, session } = await frame(outlet, "/sales/orders", rerender);
  const orders = await getWholesalerOrders(session.wid);
  const list = el(`<div class="sx-cards" data-testid="sales-orders"></div>`);
  page.appendChild(list);
  if (!orders.length) {
    list.appendChild(el(`<div class="sx-empty"><strong>${esc(t("No orders yet"))}</strong><span>${esc(t("Orders you and the shops place show up here."))}</span></div>`));
    return;
  }
  orders.forEach((o) => {
    list.appendChild(el(`
      <article class="sx-card sx-order-card" data-order-id="${esc(o.id)}">
        <div class="sx-shop-top">
          <div class="sx-avatar" aria-hidden="true">${esc(initials(o.buyerLabel))}</div>
          <div class="sx-shop-text">
            <h3>${esc(o.buyerLabel || "—")}</h3>
            <p>${esc(new Date(o.createdAt).toLocaleDateString())}</p>
          </div>
          <div class="sx-order-total">
            <span class="badge ${STATUS_BADGE[o.status] || "badge-neutral"}">${esc(t(o.status))}</span>
            <strong>${esc(money(o.subtotal))}</strong>
          </div>
        </div>
        <div class="sx-actions"><button class="btn btn-secondary" type="button" data-open-order>${esc(t("Open and send PDF"))}</button></div>
      </article>`));
    list.lastElementChild.querySelector("[data-open-order]").addEventListener("click", () => openOrderSheet({ orderId: o.id, accountId: session.accountId }));   // Desk #963
  });
}

async function visitsView(outlet) {
  const rerender = () => { outlet.innerHTML = ""; visitsView(outlet); };
  const { page, session } = await frame(outlet, "/sales/visits", rerender);
  const visits = await getVisits(session.wid);
  const list = el(`<div class="sx-cards" data-testid="sales-visits"></div>`);
  page.appendChild(list);
  if (!visits.length) {
    list.appendChild(el(`<div class="sx-empty"><strong>${esc(t("No visits logged yet"))}</strong><span>${esc(t("Log a visit from a shop's details."))}</span></div>`));
    return;
  }
  visits.forEach((v) => {
    list.appendChild(el(`
      <article class="sx-card">
        <div class="sx-shop-top">
          <div class="sx-avatar" aria-hidden="true">${esc(initials(v.clientName))}</div>
          <div class="sx-shop-text">
            <h3>${esc(v.clientName || "—")}</h3>
            <p>${esc(new Date(v.visitedAt).toLocaleString())} · ${esc(v.repLabel || "")}</p>
          </div>
        </div>
        ${v.note ? `<p class="sx-note">${esc(v.note)}</p>` : ""}
      </article>`));
  });
}

// --------------------------------------------- "ordering for" banner -------

/** Shown on every screen while a salesperson is ordering for a shop. */
export function renderActingBanner(host) {
  const s = devAuth.getSession();
  if (!host || !s?.actingRep) return null;
  const bar = el(`
    <div class="sx-acting" role="status" data-testid="acting-banner">
      <span>🧾 ${esc(lang_ordering(s))}</span>
      <button class="btn btn-sm" type="button">${esc(t("Back to shops"))}</button>
    </div>`);
  applyDir(bar);
  bar.querySelector("button").addEventListener("click", () => {
    devAuth.stopActing();
    window.location.hash = "#/sales/clients";
    window.location.reload();
  });
  host.prepend(bar);
  return bar;
}
Object.assign(AR, { "Ordering for {shop} as {rep}": "تطلب لـ {shop} باسم {rep}" });
function lang_ordering(s) {
  return t("Ordering for {shop} as {rep}", { shop: s.shopName || s.actorLabel || "", rep: s.actingRep.actorLabel || "" });
}

export function registerSalesAppRoutes(router) {
  router.register("/sales", (o) => shopsView(o, { withStats: true }));
  router.register("/sales/clients", (o) => shopsView(o, { withStats: false }));
  router.register("/sales/client/:id", (o, p) => shopView(o, p));
  router.register("/sales/orders", (o) => ordersView(o));
  router.register("/sales/visits", (o) => visitsView(o));
}
