// =============================================================================
// OGGI Wholesale v2 — WHATSAPP                        Chat 9, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section H, from the 10 Dec walkthrough (Recording 163 · 19:17–28:00,
// 162 · 30:46–31:35). Three tabs, each a real route:
//
//   #/wholesaler/whatsapp            SEND PHOTOS — product cards with photos, tap
//                                    to pick, "Send on WhatsApp" (phase 1: the
//                                    wholesaler's own WhatsApp, photos attached).
//   #/wholesaler/whatsapp/broadcast  BROADCAST — one click to many customers from
//                                    the store's WhatsApp Business number (phase 2),
//                                    with Meta's price shown before sending.
//   #/wholesaler/whatsapp/business   SET UP — connect the Business number in plain
//                                    steps, the 24-hour rule and the price explained,
//                                    order messages to buyers on/off, saved messages.
//
// Not a nav entry: the wholesaler navigation is at Hadi's nine-entry cap (two
// gates assert it). Reached from a Dashboard card, from Inventory › Products,
// from Product photos, from Integrations, and from every order.
//
// Also exported for other screens (inserted there as single lines):
//   whatsappDashboardCard()   waProductsLink()   waIntegrationsLink()
//   waButtonForImages(items)  orderWhatsappCard(order)
// Arabic + English through js/lib/i18n.js.
// =============================================================================

import { devAuth } from "../lib/dev-auth.js";
import { esc, pageHeader } from "../lib/utils.js";
import { t, applyDir, langToggle } from "../lib/i18n.js";
import { renderSubTabs } from "../components/sub-tabs.js";
import { emptyState } from "../components/empty-state.js";
import { toast } from "../components/toast.js";
import { openWaSendSheet } from "../components/wa-send-sheet.js";
import { listProductsForAdmin } from "../data/products-admin.js";
import {
  getWaSettings, saveWaSettings, saveWaToken, listPresets, savePreset, deletePreset,
  waAudience, sendTestMessage, sendBroadcast, broadcastCost, orderStatusText, buyerContact,
  buyerChangedOrder,
  waLink, DEFAULT_MESSAGE_AR, DEFAULT_MESSAGE_EN,
} from "../data/whatsapp.js";

const META_GUIDE = "https://developers.facebook.com/docs/whatsapp/cloud-api/get-started";
const META_RATES = "https://developers.facebook.com/docs/whatsapp/pricing";
const META_TEMPLATES = "https://business.facebook.com/wa/manage/message-templates/";

const TABS = [
  { key: "send",      icon: "🖼", label: "Send photos", path: "/wholesaler/whatsapp",           render: (host) => sendPane(host) },
  { key: "broadcast", icon: "📣", label: "Broadcast",   path: "/wholesaler/whatsapp/broadcast", render: (host) => broadcastPane(host) },
  { key: "business",  icon: "⚙️", label: "Set up",      path: "/wholesaler/whatsapp/business",  render: (host) => businessPane(host) },
];

async function whatsappView(outlet, { tab = "send" } = {}) {
  // Its own wrapper, never dir/lang on the shared outlet (see storefronts.js):
  // an Arabic WhatsApp screen must not flip the next screen of the console.
  const page = document.createElement("div");
  page.className = "wa-page";
  applyDir(page);
  outlet.appendChild(page);
  page.appendChild(pageHeader(t("WhatsApp"), t("Send your products to your customers — from your own WhatsApp, or to hundreds at once from WhatsApp Business.")));
  page.appendChild(langToggle(() => { outlet.innerHTML = ""; whatsappView(outlet, { tab }); }));
  const tabs = renderSubTabs({ tabs: TABS.map((x) => ({ ...x, label: t(x.label) })), active: tab });
  page.appendChild(tabs.el);
  await tabs.paint();
}

const storeName = () => devAuth.getSession()?.wholesalerName || "";

// ================================================================== SEND PHOTOS

function productItem(p) {
  return {
    id: p.id,
    code: p.source_ref || "",
    name: p.name || "",
    price: Array.isArray(p.priceRange) ? p.priceRange[0] : null,
    images: Array.isArray(p.images) ? p.images : [],
    category: p.category || "",
    stock: Number(p.available ?? p.onHand ?? 0),
  };
}

async function sendPane(host) {
  const wid = devAuth.getSession()?.wid;
  host.innerHTML = `<div class="wa-grid">${'<div class="skeleton wa-skel"></div>'.repeat(6)}</div>`;
  const products = (await listProductsForAdmin(wid).catch(() => [])).filter((p) => !p.archived).map(productItem);
  host.innerHTML = "";
  if (!products.length) {
    host.appendChild(emptyState({ icon: "📦", title: esc(t("No products yet")), body: esc(t("Add products in Inventory, then come back to send them on WhatsApp.")) }));
    return;
  }

  const selected = new Set();
  let query = "", cat = "", onlyPhotos = true;

  const tools = document.createElement("div");
  tools.className = "wa-tools";
  tools.innerHTML = `
    <input class="input wa-search" type="search" placeholder="${esc(t("Search a code or a name"))}" aria-label="${esc(t("Search a code or a name"))}">
    <label class="wa-check"><input type="checkbox" checked> ${esc(t("Only products with photos"))}</label>`;
  const chips = document.createElement("div");
  chips.className = "wa-chips";
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))].sort();
  chips.innerHTML = [`<button type="button" class="wa-chip" aria-pressed="true" data-c="">${esc(t("All"))}</button>`,
    ...cats.map((c) => `<button type="button" class="wa-chip" aria-pressed="false" data-c="${esc(c)}">${esc(c)}</button>`)].join("");
  const grid = document.createElement("div");
  grid.className = "wa-grid";
  const bar = document.createElement("div");
  bar.className = "wa-bar-sticky";
  bar.innerHTML = `
    <div class="wa-bar-text"><strong data-k="n">0</strong> <span>${esc(t("selected"))}</span></div>
    <button type="button" class="btn btn-ghost btn-sm" data-a="all">${esc(t("Select all shown"))}</button>
    <button type="button" class="btn btn-ghost btn-sm" data-a="clear">${esc(t("Clear"))}</button>
    <button type="button" class="btn btn-primary wa-go" data-a="send" disabled><span aria-hidden="true">💬</span> ${esc(t("Send on WhatsApp"))}</button>`;
  host.append(tools, chips, grid, bar);

  const shown = () => products.filter((p) =>
    (!onlyPhotos || p.images.length) && (!cat || p.category === cat) &&
    (!query || `${p.code} ${p.name}`.toLowerCase().includes(query)));

  function refreshBar() {
    bar.querySelector('[data-k="n"]').textContent = String(selected.size);
    bar.querySelector('[data-a="send"]').disabled = selected.size === 0;
  }

  function draw() {
    const list = shown();
    grid.innerHTML = "";
    if (!list.length) { grid.innerHTML = `<p class="muted">${esc(t("Nothing matches."))}</p>`; return; }
    for (const p of list) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "wa-card";
      card.setAttribute("aria-pressed", selected.has(p.id) ? "true" : "false");
      card.innerHTML = `
        <div class="wa-card-img">${p.images[0]
          ? `<img src="${esc(p.images[0])}" alt="" loading="lazy">`
          : `<div class="wa-noimg" aria-hidden="true">📷</div>`}
          <span class="wa-tick" aria-hidden="true">✓</span>
          ${p.images.length > 1 ? `<span class="wa-count">${p.images.length} 🖼</span>` : ""}</div>
        <div class="wa-card-body">
          ${p.code ? `<span class="wa-code">${esc(p.code)}</span>` : ""}
          <span class="wa-name">${esc(p.code && p.name.startsWith(p.code) ? p.name.slice(p.code.length).replace(/^[\s\-–—:]+/, "") || p.name : p.name)}</span>
          ${p.price ? `<span class="wa-price">$${esc(Number(p.price).toFixed(2))}</span>` : ""}
        </div>`;
      card.onclick = () => {
        if (selected.has(p.id)) selected.delete(p.id); else selected.add(p.id);
        card.setAttribute("aria-pressed", selected.has(p.id) ? "true" : "false");
        refreshBar();
      };
      grid.appendChild(card);
    }
  }

  tools.querySelector(".wa-search").oninput = (e) => { query = e.target.value.trim().toLowerCase(); draw(); };
  tools.querySelector(".wa-check input").onchange = (e) => { onlyPhotos = e.target.checked; draw(); };
  chips.onclick = (e) => {
    const b = e.target.closest(".wa-chip"); if (!b) return;
    cat = b.dataset.c || "";
    chips.querySelectorAll(".wa-chip").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    draw();
  };
  bar.querySelector('[data-a="all"]').onclick = () => { shown().forEach((p) => selected.add(p.id)); draw(); refreshBar(); };
  bar.querySelector('[data-a="clear"]').onclick = () => { selected.clear(); draw(); refreshBar(); };
  bar.querySelector('[data-a="send"]').onclick = () => {
    const items = products.filter((p) => selected.has(p.id));
    openWaSendSheet({ items, store: storeName(), source: "whatsapp page" });
  };
  draw();
  refreshBar();
}

// ================================================================== BROADCAST

async function broadcastPane(host) {
  host.innerHTML = `<div class="skeleton wa-skel-wide"></div>`;
  let s;
  try { s = await getWaSettings(); } catch (e) {
    host.innerHTML = "";
    host.appendChild(emptyState({ icon: "⚠️", title: esc(t("Could not load")), body: esc(e.message) }));
    return;
  }
  host.innerHTML = "";
  const connected = s.enabled && s.phone_number_id && s.has_token;

  host.appendChild(rulesCard(s));
  if (!connected) {
    const c = document.createElement("div");
    c.className = "card wa-card-pad";
    c.innerHTML = `<h4>📣 ${esc(t("Broadcast to hundreds of customers in one click"))}</h4>
      <p class="muted">${esc(t("This needs your own WhatsApp Business number, connected once. Your personal WhatsApp is never used for this, so it cannot be banned for it."))}</p>
      <a class="btn btn-primary" href="#/wholesaler/whatsapp/business">${esc(t("Connect WhatsApp Business"))} →</a>`;
    host.appendChild(c);
    return;
  }

  const wid = devAuth.getSession()?.wid;
  const products = (await listProductsForAdmin(wid).catch(() => [])).filter((p) => !p.archived && (p.images || []).length).map(productItem);

  const form = document.createElement("div");
  form.className = "card wa-card-pad wa-bform";
  form.innerHTML = `
    <h4>1 · ${esc(t("Who gets it"))}</h4>
    <fieldset class="wa-seg">
      <legend class="sr-only">${esc(t("Who gets it"))}</legend>
      <label><input type="radio" name="wa-aud" value="all" checked><span>${esc(t("All customers"))}</span></label>
      <label><input type="radio" name="wa-aud" value="trader"><span>${esc(t("Traders"))}</span></label>
      <label><input type="radio" name="wa-aud" value="customer"><span>${esc(t("Regular customers"))}</span></label>
    </fieldset>
    <div class="wa-people"></div>

    <h4>2 · ${esc(t("The message"))}</h4>
    <label class="wa-label" for="wa-tpl">${esc(t("Template name (approved by Meta)"))}</label>
    <input id="wa-tpl" class="input" value="${esc(s.broadcast_template || "")}" placeholder="new_arrivals" autocapitalize="off" spellcheck="false">
    <label class="wa-label" for="wa-lang">${esc(t("Template language"))}</label>
    <select id="wa-lang" class="input">
      ${["ar", "en", "en_US", "fr"].map((l) => `<option value="${l}" ${l === (s.broadcast_template_lang || "ar") ? "selected" : ""}>${l}</option>`).join("")}
    </select>
    <label class="wa-check"><input type="checkbox" data-k="name" ${s.broadcast_name_param ? "checked" : ""}> ${esc(t("My template says {{1}} for the customer's name"))}</label>
    <label class="wa-check"><input type="checkbox" data-k="img" ${s.broadcast_has_image ? "checked" : ""}> ${esc(t("My template has a photo at the top"))}</label>
    <div class="wa-imgpick"></div>

    <h4>3 · ${esc(t("Check and send"))}</h4>
    <p class="wa-cost"></p>
    <button type="button" class="btn btn-primary wa-go" data-a="send"></button>
    <div class="wa-result" role="status"></div>`;
  host.appendChild(form);

  let people = [];
  const chosen = new Set();
  let imageUrl = products[0]?.images?.[0] || "";

  const peopleBox = form.querySelector(".wa-people");
  async function loadPeople(kind) {
    peopleBox.innerHTML = `<p class="muted">${esc(t("Loading…"))}</p>`;
    people = await waAudience(kind).catch(() => []);
    chosen.clear(); people.forEach((p) => chosen.add(p.id));
    peopleBox.innerHTML = `
      <details class="wa-details"><summary>${esc(t("{n} customers with a phone number — tap to choose", { n: people.length }))}</summary>
        <div class="wa-plist">${people.map((p) => `
          <label class="wa-check"><input type="checkbox" data-id="${esc(p.id)}" checked>
            <span>${esc(p.shop_name)}${p.buyer_kind === "trader" ? ` · ${esc(t("Trader"))}` : ""}</span></label>`).join("")}</div>
      </details>`;
    peopleBox.querySelectorAll("input[data-id]").forEach((b) => {
      b.onchange = () => { if (b.checked) chosen.add(b.dataset.id); else chosen.delete(b.dataset.id); refresh(); };
    });
    refresh();
  }
  form.querySelectorAll('input[name="wa-aud"]').forEach((r) => { r.onchange = () => loadPeople(r.value); });

  const pick = form.querySelector(".wa-imgpick");
  function drawPick() {
    const on = form.querySelector('[data-k="img"]').checked;
    pick.hidden = !on;
    if (!on) return;
    pick.innerHTML = `<p class="wa-label">${esc(t("Photo at the top"))}</p>
      <div class="wa-pickrow">${products.slice(0, 40).map((p) => `
        <button type="button" class="wa-pickimg" aria-pressed="${p.images[0] === imageUrl}" data-u="${esc(p.images[0])}" title="${esc(p.code || p.name)}">
          <img src="${esc(p.images[0])}" alt="${esc(p.code || p.name)}" loading="lazy"></button>`).join("")}</div>`;
    pick.querySelectorAll(".wa-pickimg").forEach((b) => {
      b.onclick = () => { imageUrl = b.dataset.u; pick.querySelectorAll(".wa-pickimg").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); };
    });
  }
  form.querySelector('[data-k="img"]').onchange = drawPick;

  const sendBtn = form.querySelector('[data-a="send"]');
  let armed = false;
  function refresh() {
    const n = chosen.size;
    const cost = broadcastCost(n, s.cost_marketing);
    form.querySelector(".wa-cost").textContent = t("{n} customers × ${rate} (Meta's price per marketing message) ≈ ${cost}. Meta bills your Business account, not OGGI.", { n, rate: Number(s.cost_marketing).toFixed(4), cost: cost.toFixed(2) });
    armed = false;
    sendBtn.disabled = n === 0;
    sendBtn.textContent = t("Send to {n} customers", { n });
  }
  sendBtn.onclick = async () => {
    const tpl = form.querySelector("#wa-tpl").value.trim();
    if (!/^[a-z0-9_]+$/.test(tpl)) { toast(t("Type the exact template name from Meta (small letters, numbers and _)."), { type: "error" }); return; }
    if (!armed) {   // two taps: the first shows exactly what will happen
      armed = true;
      sendBtn.textContent = t("Tap again to send to {n} customers (≈ ${cost})", { n: chosen.size, cost: broadcastCost(chosen.size, s.cost_marketing).toFixed(2) });
      return;
    }
    sendBtn.disabled = true;
    sendBtn.textContent = t("Sending…");
    const lang = form.querySelector("#wa-lang").value;
    const useImg = form.querySelector('[data-k="img"]').checked;
    const useName = form.querySelector('[data-k="name"]').checked;
    saveWaSettings({ broadcast_template: tpl, broadcast_template_lang: lang, broadcast_has_image: useImg, broadcast_name_param: useName }).catch(() => {});
    const r = await sendBroadcast({ recipients: [...chosen], template: tpl, lang, imageUrl: useImg ? imageUrl : "", nameParam: useName });
    const box = form.querySelector(".wa-result");
    if (r.sent != null) {
      box.className = `wa-result ${r.failed ? "warn" : "ok"}`;
      box.textContent = t("Sent to {s}. Not sent: {f}.", { s: r.sent, f: r.failed }) + (r.firstError ? ` ${t("Meta said")}: ${r.firstError}` : "");
    } else {
      box.className = "wa-result warn";
      box.textContent = r.reason || t("Nothing was sent.");
    }
    refresh();
  };

  drawPick();
  await loadPeople("all");
}

/** The three things everyone asks before using WhatsApp Business. */
function rulesCard(s) {
  const c = document.createElement("div");
  c.className = "card wa-card-pad wa-rules";
  c.innerHTML = `
    <div class="wa-rule"><span aria-hidden="true">💵</span><div><strong>${esc(t("Meta charges per message"))}</strong>
      <p class="muted">${esc(t("About ${m} for each marketing message (new products, offers) and ${u} for an order update, in Lebanon. Meta bills your own Business account.", { m: Number(s?.cost_marketing ?? 0.0392).toFixed(4), u: Number(s?.cost_utility ?? 0.0091).toFixed(4) }))}
      <a href="${META_RATES}" target="_blank" rel="noopener">${esc(t("Meta's price list"))}</a></p></div></div>
    <div class="wa-rule"><span aria-hidden="true">⏱</span><div><strong>${esc(t("The 24-hour rule"))}</strong>
      <p class="muted">${esc(t("You can write freely to a customer only within 24 hours of their last message to you. Outside that, WhatsApp only lets you send a template Meta approved in advance."))}</p></div></div>
    <div class="wa-rule"><span aria-hidden="true">✅</span><div><strong>${esc(t("Templates"))}</strong>
      <p class="muted">${esc(t("Write your template once in Meta's WhatsApp Manager (for example “New arrivals” with a photo). Meta approves it, usually within minutes. Then type its name here."))}
      <a href="${META_TEMPLATES}" target="_blank" rel="noopener">${esc(t("Open WhatsApp Manager"))}</a></p></div></div>`;
  return c;
}

// ================================================================== SET UP

async function businessPane(host) {
  const wid = devAuth.getSession()?.wid;
  host.innerHTML = `<div class="skeleton wa-skel-wide"></div>`;
  let s;
  try { s = await getWaSettings(); } catch (e) {
    host.innerHTML = "";
    host.appendChild(emptyState({ icon: "⚠️", title: esc(t("Could not load")), body: esc(e.message) }));
    return;
  }
  host.innerHTML = "";
  const connected = s.enabled && s.phone_number_id && s.has_token;

  // ---- status
  const status = document.createElement("div");
  status.className = `card wa-card-pad wa-status ${connected ? "ok" : ""}`;
  status.innerHTML = connected
    ? `<strong>🟢 ${esc(t("WhatsApp Business is connected"))}</strong><p class="muted">${esc(t("Broadcasts and order messages go from your Business number."))}</p>`
    : `<strong>⚪ ${esc(t("Not connected yet"))}</strong><p class="muted">${esc(t("Until then you can still send photos from your own WhatsApp (Send photos tab)."))}</p>`;
  host.appendChild(status);

  // ---- step 1: connect
  const conn = document.createElement("div");
  conn.className = "card wa-card-pad wa-bform";
  conn.innerHTML = `
    <h4>1 · ${esc(t("Connect your WhatsApp Business number"))}</h4>
    <ol class="wa-steps">
      <li>${esc(t("Use a phone number that is NOT on normal WhatsApp (a new SIM or a landline is fine)."))}</li>
      <li>${esc(t("In Meta for Developers, create an app, add WhatsApp, and add your number."))} <a href="${META_GUIDE}" target="_blank" rel="noopener">${esc(t("Meta's guide"))}</a></li>
      <li>${esc(t("Copy the “Phone number ID” and a permanent access token, and paste them below."))}</li>
    </ol>
    <label class="wa-label" for="wa-pnid">${esc(t("Phone number ID"))}</label>
    <input id="wa-pnid" class="input" inputmode="numeric" value="${esc(s.phone_number_id || "")}" placeholder="123456789012345">
    <label class="wa-label" for="wa-tok">${esc(t("Access token"))} ${s.has_token ? `<span class="wa-ok">✓ ${esc(t("saved"))}</span>` : ""}</label>
    <input id="wa-tok" class="input" type="password" autocomplete="off" placeholder="${esc(s.has_token ? t("Saved — paste a new one to replace it") : "EAAG…")}">
    <label class="wa-label" for="wa-notify">${esc(t("Your own number, for a note when a new order arrives (optional)"))}</label>
    <input id="wa-notify" class="input" inputmode="tel" value="${esc(s.notify_phone || "")}" placeholder="961 70 123 456">
    <label class="wa-check"><input type="checkbox" data-k="on" ${s.enabled ? "checked" : ""}> ${esc(t("Switch WhatsApp Business on"))}</label>
    <button type="button" class="btn btn-primary" data-a="save">${esc(t("Save"))}</button>
    <hr>
    <label class="wa-label" for="wa-test">${esc(t("Send a test message to"))}</label>
    <div class="wa-row"><input id="wa-test" class="input" inputmode="tel" placeholder="961 70 123 456">
      <button type="button" class="btn" data-a="test">${esc(t("Send test"))}</button></div>
    <p class="muted wa-test-out" role="status"></p>`;
  host.appendChild(conn);
  conn.querySelector('[data-a="save"]').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const tok = conn.querySelector("#wa-tok").value.trim();
      if (tok) {
        const { error } = await saveWaToken(wid, tok);
        if (error) throw new Error(error.message);
      }
      s = await saveWaSettings({
        phone_number_id: conn.querySelector("#wa-pnid").value,
        notify_phone: conn.querySelector("#wa-notify").value,
        enabled: conn.querySelector('[data-k="on"]').checked,
      });
      toast(t("Saved."), { type: "success" });
      host.innerHTML = ""; businessPane(host);
    } catch (err) { toast(err.message, { type: "error" }); e.target.disabled = false; }
  };
  conn.querySelector('[data-a="test"]').onclick = async (e) => {
    const out = conn.querySelector(".wa-test-out");
    e.target.disabled = true; out.textContent = t("Sending…");
    const r = await sendTestMessage(conn.querySelector("#wa-test").value);
    out.textContent = r.ok ? `✅ ${t("Sent. Check that phone.")}` : `⚠️ ${r.reason || r.meta || t("Nothing was sent.")}`;
    e.target.disabled = false;
  };

  // ---- step 2: order messages to buyers
  const ord = document.createElement("div");
  ord.className = "card wa-card-pad wa-bform";
  ord.innerHTML = `
    <h4>2 · ${esc(t("Order messages to your customers"))}</h4>
    <p class="muted">${esc(t("Like a tracker: your customer gets a WhatsApp when their order arrives, is confirmed, ships, is delivered or is cancelled — in Arabic, or English if that is their language."))}</p>
    <label class="wa-check"><input type="checkbox" data-k="buyer" ${s.buyer_messages ? "checked" : ""}> ${esc(t("Send order messages automatically"))}</label>
    <details class="wa-details"><summary>${esc(t("What they receive"))}</summary>
      <div class="wa-bubble" dir="rtl">${esc(orderStatusText("shipped", "ar", { ref: "A1B2C3D4", store: s.store_name || storeName(), link: "…" }))}</div>
      <div class="wa-bubble" dir="ltr">${esc(orderStatusText("shipped", "en", { ref: "A1B2C3D4", store: s.store_name || storeName(), link: "…" }))}</div>
    </details>
    <label class="wa-label" for="wa-otpl">${esc(t("Order-update template (optional, recommended)"))}</label>
    <input id="wa-otpl" class="input" value="${esc(s.order_template || "")}" placeholder="order_update" autocapitalize="off" spellcheck="false">
    <p class="muted">${esc(t("Without a template, an order message only reaches a customer who wrote to you in the last 24 hours. With an approved “utility” template it always does. Its text must have {{1}} order number, {{2}} status and {{3}} your store name."))}</p>
    <label class="wa-label" for="wa-olang">${esc(t("Template language"))}</label>
    <select id="wa-olang" class="input">${["ar", "en", "en_US"].map((l) => `<option ${l === (s.order_template_lang || "ar") ? "selected" : ""}>${l}</option>`).join("")}</select>
    <button type="button" class="btn btn-primary" data-a="save-ord">${esc(t("Save"))}</button>`;
  host.appendChild(ord);
  ord.querySelector('[data-a="save-ord"]').onclick = async (e) => {
    e.target.disabled = true;
    try {
      s = await saveWaSettings({
        buyer_messages: ord.querySelector('[data-k="buyer"]').checked,
        order_template: ord.querySelector("#wa-otpl").value,
        order_template_lang: ord.querySelector("#wa-olang").value,
      });
      toast(t("Saved."), { type: "success" });
      if (s.buyer_messages && !(s.enabled && s.phone_number_id && s.has_token)) {
        toast(t("Order messages start once WhatsApp Business is connected (step 1)."), { duration: 7000 });
      }
    } catch (err) { toast(err.message, { type: "error" }); }
    e.target.disabled = false;
  };

  // ---- step 3: prices
  const price = document.createElement("div");
  price.className = "card wa-card-pad wa-bform";
  price.innerHTML = `
    <h4>3 · ${esc(t("Meta's prices (used for the estimate before a broadcast)"))}</h4>
    <div class="wa-row">
      <label class="wa-label">${esc(t("Marketing message"))} $<input class="input wa-num" data-k="m" type="number" step="0.0001" min="0" value="${esc(s.cost_marketing)}"></label>
      <label class="wa-label">${esc(t("Order update"))} $<input class="input wa-num" data-k="u" type="number" step="0.0001" min="0" value="${esc(s.cost_utility)}"></label>
    </div>
    <p class="muted">${esc(t("Filled in with Meta's rate for Lebanon from 1 October 2026. Meta changes it every few months."))} <a href="${META_RATES}" target="_blank" rel="noopener">${esc(t("Meta's price list"))}</a></p>
    <button type="button" class="btn" data-a="save-price">${esc(t("Save"))}</button>`;
  host.appendChild(price);
  price.querySelector('[data-a="save-price"]').onclick = async () => {
    try {
      s = await saveWaSettings({ cost_marketing: price.querySelector('[data-k="m"]').value, cost_utility: price.querySelector('[data-k="u"]').value });
      toast(t("Saved."), { type: "success" });
    } catch (err) { toast(err.message, { type: "error" }); }
  };

  // ---- step 4: saved messages (used by Send photos)
  const pre = document.createElement("div");
  pre.className = "card wa-card-pad wa-bform";
  host.appendChild(pre);
  async function drawPresets() {
    const list = await listPresets().catch(() => []);
    pre.innerHTML = `
      <h4>4 · ${esc(t("Saved messages"))}</h4>
      <p class="muted">${esc(t("Used when you send photos. {store}, {items} and {link} are filled in for you."))}</p>
      <ul class="wa-presets">${list.map((p) => `<li><div><strong>${esc(p.title)}</strong><pre>${esc(p.body)}</pre></div>
        <button type="button" class="btn btn-ghost btn-sm" data-del="${esc(p.id)}" aria-label="${esc(t("Delete"))}">🗑</button></li>`).join("")}</ul>
      <textarea class="input" rows="4" aria-label="${esc(t("New message"))}">${esc(list.length ? "" : DEFAULT_MESSAGE_AR)}</textarea>
      <button type="button" class="btn" data-a="add">${esc(t("Save this message"))}</button>`;
    pre.querySelectorAll("[data-del]").forEach((b) => { b.onclick = async () => { await deletePreset(b.dataset.del); drawPresets(); }; });
    pre.querySelector('[data-a="add"]').onclick = async () => {
      const body = pre.querySelector("textarea").value.trim();
      if (!body) return;
      try { await savePreset({ body, title: body.split("\n")[0].slice(0, 40) }); drawPresets(); }
      catch (err) { toast(err.message, { type: "error" }); }
    };
  }
  drawPresets();
  host.appendChild(rulesCard(s));
  void DEFAULT_MESSAGE_EN;
}

// ================================================================== used by other screens

/** The Dashboard card (the way in — no nav entry, see the header). */
export function whatsappDashboardCard() {
  const card = document.createElement("div");
  card.className = "card wa-dash";
  card.setAttribute("data-testid", "whatsapp-card");
  card.innerHTML = `
    <div class="wa-dash-text"><strong>💬 ${esc(t("WhatsApp"))}</strong>
      <p class="muted">${esc(t("Pick products and send their photos to your customers, or broadcast to all of them from WhatsApp Business."))}</p></div>
    <div class="wa-dash-btns">
      <a class="btn btn-primary" href="#/wholesaler/whatsapp">${esc(t("Send photos"))}</a>
      <a class="btn" href="#/wholesaler/whatsapp/broadcast">${esc(t("Broadcast"))}</a>
    </div>`;
  return card;
}

/** The link at the top of Inventory › Products. */
export function waProductsLink() {
  const p = document.createElement("p");
  p.className = "wv-link wa-link";
  p.innerHTML = `<a href="#/wholesaler/whatsapp">💬 ${esc(t("Send products on WhatsApp"))} →</a> <span>${esc(t("Pick products, send their photos with a ready message."))}</span>`;
  return p;
}

/** The link under the old WhatsApp card on Integrations. */
export function waIntegrationsLink() {
  const p = document.createElement("p");
  p.className = "wv-link wa-link";
  p.innerHTML = `<a href="#/wholesaler/whatsapp/business">⚙️ ${esc(t("Step-by-step WhatsApp Business setup, order messages to customers and broadcasts"))} →</a>`;
  return p;
}

/** "Send on WhatsApp" for approved AI images (Product photos). */
export function waButtonForImages(item) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-primary btn-sm wa-img-btn";
  b.innerHTML = `<span aria-hidden="true">💬</span> ${esc(t("Send on WhatsApp"))}`;
  b.onclick = () => openWaSendSheet({ items: [item], store: storeName(), source: "product photos" });
  return b;
}

/**
 * On every order: tell the buyer on WhatsApp in one tap, in their language,
 * with the order's own link. Says plainly whether the automatic message is on.
 */
export async function orderWhatsappCard(order) {
  // Chat 7's "Change this order" cancels the old order — the buyer is told it was changed, not cancelled.
  if (buyerChangedOrder(order.status, order.fulfilNote)) order = { ...order, status: "changed" };
  const card = document.createElement("div");
  card.className = "card no-print wa-order";
  card.setAttribute("data-testid", "order-whatsapp");
  const who = await buyerContact(order.clientId).catch(() => null);
  let auto = false;
  try { const s = await getWaSettings(); auto = !!(s.buyer_messages && s.enabled && s.phone_number_id && s.has_token); } catch { /* card still works */ }
  const ref = String(order.id || "").slice(0, 8).toUpperCase();
  const link = order.orderToken ? `${location.origin}/#/o/${order.orderToken}` : "";
  const lang = who?.lang || "ar";
  const text = orderStatusText(order.status, lang, { ref, store: storeName(), link });
  card.innerHTML = `
    <div class="wa-order-head"><strong>💬 ${esc(t("Tell the buyer on WhatsApp"))}</strong>
      <span class="badge ${auto ? "badge-success" : "badge-neutral"}">${esc(auto ? t("Sent automatically") : t("Automatic messages off"))}</span></div>
    <div class="wa-bubble" dir="${lang === "en" ? "ltr" : "rtl"}">${esc(text)}</div>
    ${who?.phone
      ? `<a class="btn btn-primary btn-sm" href="${esc(waLink(who.phone, text))}" target="_blank" rel="noopener">${esc(t("Send to {name}", { name: who.shop || order.buyerLabel }))}</a>`
      : `<p class="muted">${esc(t("This customer has no phone number saved. Add one in Clients to message them."))}</p>`}
    ${auto ? "" : `<a class="wa-mini" href="#/wholesaler/whatsapp/business">${esc(t("Send these automatically"))} →</a>`}`;
  return card;
}

// ================================================================== routes

export function registerWhatsappRoutes(router) {
  router.register("/wholesaler/whatsapp", (outlet) => whatsappView(outlet, { tab: "send" }));
  router.register("/wholesaler/whatsapp/broadcast", (outlet) => whatsappView(outlet, { tab: "broadcast" }));
  router.register("/wholesaler/whatsapp/business", (outlet) => whatsappView(outlet, { tab: "business" }));
}
