// =============================================================================
// OGGI Wholesale v2 — QUICK ADD, TYPE-A-CODE, FIRST-TIME GUIDE, GROUP PRICING
//                                                         Chat 4, Desk #778
// =============================================================================
// Hadi, Recording 162 (14:03–31:00), walking through the live app:
//   * "90% of our customers only have a phone." — everything here is one
//     column, 48px+ tap targets, works at 360px, Arabic and English.
//   * "Create the product first and give it its ID / code … before any photo
//     is uploaded or generated." — Quick add saves the product the moment the
//     basics are typed. Photos, AI photos and the long form come AFTER, on a
//     product that already exists.
//   * "Waiting 5–10 minutes for image generation before the product can be
//     saved" — disliked. Nothing here waits on photos or on AI.
//   * "Type a code: if it exists it opens, if not it is created."
//   * "Photograph the label, article number or invoice and the fields fill
//     themselves." — the 📷 button. Honest when AI reading is switched off.
//   * First-time guide: first item step by step → create catalog → "How do
//     you sell it?" (series/box, by size, by colour).
//   * "Pricing rules: everything in this group +10%, in one tap."
//
// This module only ADDS. The long product builder, the stock screens and the
// store-wide bulk price change are untouched; js/views/wholesaler.js calls in
// here with one inserted line per screen (Gate 1: no deleted lines).
// =============================================================================

import { esc, money } from "../lib/utils.js";
import { toast } from "../components/toast.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { t, applyDir } from "../lib/i18n.js";
import { storefrontLists } from "../data/storefronts.js";
import {
  SIZE_PRESETS, COMMON_COLOURS, normaliseCode, suggestCode,
  findProductByCode, quickCreate, countProducts, usedCategories, setSellingModel, readLabel,
  previewGroupPrice, applyGroupPrice, startQuickUpload,
} from "../data/quick-product.js";
import { mountColourCards, mountSellPick, ensureQuickState } from "../components/qp-colour-builder.js";   // 13 Dec 2026: colour by colour, with photos and order
import { createSearchPick } from "../components/search-pick.js";   // Desk #942
import { mountMainPhoto } from "../components/r164-main-photo.js";   // 13 Dec 2026, Desk #826: "which one is the main photo?" on Create

const GUIDE_KEY = (wid) => `oggi.qp.guide.${wid}`;
function guideState(wid) {
  try { return JSON.parse(localStorage.getItem(GUIDE_KEY(wid)) || "{}") || {}; } catch { return {}; }
}
function saveGuide(wid, patch) {
  const next = { ...guideState(wid), ...patch };
  try { localStorage.setItem(GUIDE_KEY(wid), JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

// ------------------------------------------------------------ the top bar --

/**
 * The bar at the top of Inventory → Stock and Inventory → Products:
 * a code box ("type or scan"), ⚡ Quick add, 📷 Read a label, and — for a
 * store with no products yet — the three-step first-time guide.
 *
 * @param {HTMLElement} outlet
 * @param {object} ctx  { wid, locations, openView(id), openEditor(id),
 *                        openSellingSetup(id, model), reload() }
 */
export function mountQuickBar(outlet, ctx) {
  const { wid } = ctx;
  const bar = document.createElement("section");
  bar.className = "card qp-bar";
  applyDir(bar);
  bar.innerHTML = `
    <form class="qp-find" novalidate>
      <label class="qp-find-label" for="qp-find-input">${esc(t("Type or scan a product code"))}</label>
      <div class="qp-find-row">
        <input class="input qp-find-input" id="qp-find-input" autocomplete="off" autocapitalize="characters"
               spellcheck="false" enterkeyhint="go" placeholder="${esc(t("e.g. SG3286B"))}">
        <button type="submit" class="btn btn-secondary qp-find-go">${esc(t("Open"))}</button>
      </div>
      <div class="qp-find-msg" role="status" aria-live="polite"></div>
    </form>
    <div class="qp-actions">
      <button type="button" class="btn btn-primary qp-quick">⚡ ${esc(t("Quick add"))}</button>
      <button type="button" class="btn btn-secondary qp-label">📷 ${esc(t("Read a label"))}</button>
      <input type="file" class="qp-label-file" accept="image/*" capture="environment" hidden>
    </div>`;
  outlet.appendChild(bar);

  const input = bar.querySelector(".qp-find-input");
  const msg = bar.querySelector(".qp-find-msg");

  bar.querySelector(".qp-find").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const code = input.value.trim();
    msg.innerHTML = "";
    if (!code) { input.focus(); return; }
    const go = bar.querySelector(".qp-find-go");
    go.disabled = true;
    const found = await findProductByCode(wid, code).catch(() => null);
    go.disabled = false;
    if (found) {
      input.value = "";
      ctx.openView?.(found.id);
      return;
    }
    // Not found → offer to create it, with the code already filled in.
    msg.innerHTML = `<span>${esc(t("No product has the code {code} yet.", { code: normaliseCode(code) }))}</span>`;
    const make = document.createElement("button");
    make.type = "button";
    make.className = "btn btn-primary btn-sm qp-find-create";
    make.textContent = t("Create {code}", { code: normaliseCode(code) });
    make.addEventListener("click", () => { msg.innerHTML = ""; input.value = ""; openQuickAdd(ctx, { code }); });
    msg.appendChild(make);
  });

  bar.querySelector(".qp-quick").addEventListener("click", () => openQuickAdd(ctx));
  const file = bar.querySelector(".qp-label-file");
  bar.querySelector(".qp-label").addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (f) openQuickAdd(ctx, {}, { labelFile: f });
  });

  // First-time guide, below the bar, only while the store is new.
  countProducts(wid).then((n) => {
    const g = guideState(wid);
    if (g.hidden || n > 1 || (n >= 1 && g.sold)) return;
    bar.after(renderGuide(ctx, n));
  }).catch(() => {});

  return bar;
}

// --------------------------------------------------- the first-time guide --

function renderGuide(ctx, productCount) {
  const { wid } = ctx;
  const g = guideState(wid);
  const step1 = productCount > 0 || !!g.firstProductId;
  const card = document.createElement("section");
  card.className = "card qp-guide";
  applyDir(card);
  card.innerHTML = `
    <div class="qp-guide-head">
      <strong>${esc(t("Getting started — 3 steps"))}</strong>
      <button type="button" class="btn btn-ghost btn-sm qp-guide-hide">${esc(t("Hide"))}</button>
    </div>
    <ol class="qp-steps">
      <li class="qp-step ${step1 ? "is-done" : "is-now"}">
        <span class="qp-step-n">1</span>
        <div><b>${esc(t("Add your first product"))}</b>
          <p>${esc(t("Its code, name, colours, sizes and price. Photos can come later."))}</p>
          ${step1 ? `<p class="qp-step-ok">✓ ${esc(t("Done"))}</p>` : `<button type="button" class="btn btn-primary qp-guide-add">⚡ ${esc(t("Quick add"))}</button>`}</div>
      </li>
      <li class="qp-step ${step1 ? "is-now" : ""}">
        <span class="qp-step-n">2</span>
        <div><b>${esc(t("Your website"))}</b>
          <p>${esc(t("New products show on your website by themselves. Make more storefronts for a brand, a season or an offer."))}</p>
          <a class="btn btn-secondary btn-sm" href="#/wholesaler/storefronts">${esc(t("Open storefronts"))}</a></div>
      </li>
      <li class="qp-step ${step1 && !g.sold ? "is-now" : ""}">
        <span class="qp-step-n">3</span>
        <div><b>${esc(t("How do you sell it?"))}</b>
          <p>${esc(t("By series or box, by size, by colour — or any amount."))}</p>
          <div class="qp-sell-host"></div></div>
      </li>
    </ol>`;
  card.querySelector(".qp-guide-hide").addEventListener("click", () => { saveGuide(wid, { hidden: true }); card.remove(); });
  card.querySelector(".qp-guide-add")?.addEventListener("click", () => openQuickAdd(ctx, {}, { guide: true }));
  const pid = g.firstProductId;
  if (step1 && pid && !g.sold) card.querySelector(".qp-sell-host").appendChild(sellChooser(ctx, pid, () => card.remove()));
  return card;
}

/** "How do you sell it?" — four big choices. Series/box opens the ratio
 *  builder (the size curve, e.g. khaki: 1 S, 2 M, 1 L, 1 XL, 1 XXL); by size
 *  and by colour open the pack builder, which already makes "By size" and
 *  "By colour" packs (order-setup.js). Any amount needs nothing. */
function sellChooser(ctx, productId, onDone = () => {}) {
  const box = document.createElement("div");
  box.className = "qp-sell";
  const choices = [
    ["ratio", t("By series / box"), t("A set size mix per colour, e.g. 1 S, 2 M, 1 L")],
    ["prepack-size", t("By size"), t("One size in every colour")],
    ["prepack-colour", t("By colour"), t("One colour in every size")],
    ["open", t("Any amount"), t("Buyers pick any number of each")],
  ];
  choices.forEach(([key, title, sub]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "qp-sell-btn";
    b.innerHTML = `<b>${esc(title)}</b><span>${esc(sub)}</span>`;
    b.addEventListener("click", async () => {
      const model = key.startsWith("prepack") ? "prepack" : key;
      box.querySelectorAll("button").forEach((x) => { x.disabled = true; });
      const res = await setSellingModel(productId, model);
      if (!res.ok) {
        toast(res.error || t("That could not be saved."), { type: "danger" });
        box.querySelectorAll("button").forEach((x) => { x.disabled = false; });
        return;
      }
      saveGuide(ctx.wid, { sold: model });
      toast(t("Saved."), { type: "success" });
      if (model !== "open") ctx.openSellingSetup?.(productId, model);
      onDone();
    });
    box.appendChild(b);
  });
  return box;
}

// ------------------------------------------------------------- quick add --

/**
 * The Quick add sheet.
 * @param {object} ctx      see mountQuickBar
 * @param {object} preset   { code, name, ... } to start from
 * @param {object} opts     { labelFile, guide }
 */
export function openQuickAdd(ctx, preset = {}, opts = {}) {
  const { wid } = ctx;
  const state = {
    code: normaliseCode(preset.code || ""),
    name: preset.name || "",
    category: preset.category || "",
    colours: [...(preset.colours || [])],
    sizes: [...(preset.sizes || [])],
    price: preset.price || "",
    material: preset.material || "",
    qtyEach: "",
  };

  const back = document.createElement("div");
  back.className = "modal-backdrop qp-backdrop";
  back.setAttribute("role", "dialog");
  back.setAttribute("aria-modal", "true");
  const sheet = document.createElement("div");
  sheet.className = "card qp-sheet";
  applyDir(sheet);
  back.appendChild(sheet);

  const close = () => closeModal(back);
  back.addEventListener("click", (e) => { if (e.target === back) close(); });

  let categories = [];
  usedCategories(wid).then((c) => { categories = c; paint(); }).catch(() => {});

  function paint() {
    sheet.innerHTML = `
      <div class="qp-sheet-head">
        <strong>⚡ ${esc(t("Quick add"))}</strong>
        <button type="button" class="btn btn-ghost btn-sm qp-x" aria-label="${esc(t("Close"))}">✕</button>
      </div>
      <button type="button" class="btn btn-secondary qp-read">📷 ${esc(t("Read the label, box or invoice"))}</button>
      <input type="file" class="qp-read-file" accept="image/*" capture="environment" hidden>
      <div class="qp-read-msg" role="status" aria-live="polite"></div>

      <label class="pf-label" for="qp-code">${esc(t("Product code"))} <span class="qp-req">*</span></label>
      <div class="qp-row">
        <input class="input" id="qp-code" value="${esc(state.code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(t("e.g. SG3286B"))}">
        <button type="button" class="btn btn-ghost btn-sm qp-make-code">${esc(t("No code? Make one"))}</button>
      </div>
      <p class="qp-err" data-for="code" hidden></p>

      <label class="pf-label" for="qp-name">${esc(t("Name"))} <span class="qp-req">*</span></label>
      <input class="input" id="qp-name" value="${esc(state.name)}" autocomplete="off" placeholder="${esc(t("e.g. Linen shirt"))}">
      <p class="qp-err" data-for="name" hidden></p>

      <label class="pf-label" for="qp-cat">${esc(t("Category"))}</label>
      <input class="input" id="qp-cat" value="${esc(state.category)}" autocomplete="off" placeholder="${esc(t("Choose or type a category"))}">

      <div class="pf-label">${esc(t("Colours"))} <span class="qp-req">*</span></div>
      <div class="qp-chips qp-chosen-colours">${state.colours.map((c, i) => `
        <button type="button" class="qp-chip is-on" data-rm-colour="${i}">${esc(c)} <span aria-hidden="true">✕</span></button>`).join("")}</div>
      <div class="qp-row">
        <input class="input" id="qp-colour-in" autocomplete="off" placeholder="${esc(t("Type a colour, then Add"))}">
        <button type="button" class="btn btn-secondary btn-sm qp-colour-add">${esc(t("Add"))}</button>
      </div>
      <div class="qp-chips qp-palette">${COMMON_COLOURS.map(([n, hex]) => `
        <button type="button" class="qp-chip ${state.colours.some((c) => c.toLowerCase() === n.toLowerCase()) ? "is-on" : ""}" data-colour="${esc(n)}">
          <i style="background:${hex}"></i>${esc(t(n))}</button>`).join("")}</div>
      <p class="qp-err" data-for="colours" hidden></p>
      <div class="qp-colour-cards"></div>

      <div class="pf-label">${esc(t("Sizes"))} <span class="qp-req">*</span></div>
      <div class="qp-chips qp-presets">${Object.keys(SIZE_PRESETS).map((k) => `
        <button type="button" class="qp-chip ${SIZE_PRESETS[k].join("|") === state.sizes.join("|") ? "is-on" : ""}" data-preset="${esc(k)}">${esc(t(k))}</button>`).join("")}</div>
      <div class="qp-chips qp-chosen-sizes">${state.sizes.map((s, i) => `
        <button type="button" class="qp-chip is-on" data-rm-size="${i}">${esc(s)} <span aria-hidden="true">✕</span></button>`).join("")}</div>
      <div class="qp-row">
        <input class="input" id="qp-size-in" autocomplete="off" placeholder="${esc(t("Another size, then Add"))}">
        <button type="button" class="btn btn-secondary btn-sm qp-size-add">${esc(t("Add"))}</button>
      </div>
      <p class="qp-err" data-for="sizes" hidden></p>
      <div class="qp-sell-pick"></div>

      <div class="qp-two">
        <div>
          <label class="pf-label" for="qp-price">${esc(t("Wholesale price"))} <span class="qp-req">*</span></label>
          <input class="input" id="qp-price" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(state.price)}" placeholder="0.00">
          <p class="pf-hint">${esc(t("Per piece, every colour and size."))}</p>
        </div>
        <div>
          <label class="pf-label" for="qp-qty">${esc(t("In stock, each"))}</label>
          <input class="input" id="qp-qty" type="number" min="0" step="1" inputmode="numeric" value="${esc(state.qtyEach)}" placeholder="0">
          <p class="pf-hint">${esc(t("Optional. Pieces of every colour and size."))}</p>
        </div>
      </div>
      <p class="qp-err" data-for="price" hidden></p>
      <p class="qp-count" role="status"></p>
      <p class="qp-err qp-err-main" data-for="main" hidden></p>

      <div class="qp-foot">
        <button type="button" class="btn btn-primary qp-create">${esc(t("Create product"))}</button>
        <button type="button" class="btn btn-secondary qp-create-more">${esc(t("Create, then add photos & details"))}</button>
      </div>`;
    wire();
    count();
  }

  // Keep typed values when the sheet repaints (adding a chip repaints it).
  function readInputs() {
    const v = (id) => sheet.querySelector(`#${id}`)?.value ?? "";
    state.code = v("qp-code"); state.name = v("qp-name"); state.category = v("qp-cat");
    state.price = v("qp-price"); state.qtyEach = v("qp-qty");
  }
  function count() {
    const n = state.colours.length * state.sizes.length;
    const p = sheet.querySelector(".qp-count");
    if (p) p.textContent = n ? t("{n} items: {c} colours × {s} sizes", { n, c: state.colours.length, s: state.sizes.length }) : "";
  }
  function showErr(field, text) {
    sheet.querySelectorAll(".qp-err").forEach((e) => { e.hidden = true; e.textContent = ""; });
    const e = sheet.querySelector(`.qp-err[data-for="${field}"]`) || sheet.querySelector('.qp-err[data-for="main"]');
    if (e) { e.textContent = t(text); e.hidden = false; e.scrollIntoView({ block: "nearest" }); }
  }

  state.onPhoto = (f) => startQuickUpload(wid, state, f);   // Desk #942: photos go up while the sheet is being filled
  function wire() {
    sheet.querySelector(".qp-x").addEventListener("click", close);
    {   // Desk #942: the same searchable category list as the full form
      const input = sheet.querySelector("#qp-cat");
      const pick = createSearchPick({ input, value: state.category, freeText: true, createLabel: t("Create new category"),
        options: categories.map((c) => ({ value: c, label: c })),
        onCreate: (typed) => { if (!typed) { pick.set(""); input.focus(); pick.close(); } } });
    }
    // 13 Dec 2026 (Desk #778): each colour its own photo, in the order buyers will see; and how it sells, right here.
    ensureQuickState(state);
    const repaintKeepingTyped = () => { readInputs(); paint(); };
    mountColourCards(sheet.querySelector(".qp-colour-cards"), state, repaintKeepingTyped);
    mountSellPick(sheet.querySelector(".qp-sell-pick"), state, repaintKeepingTyped);
    const addColour = (name) => {
      const n = String(name || "").trim();
      if (!n) return;
      readInputs();
      if (!state.colours.some((c) => c.toLowerCase() === n.toLowerCase())) state.colours.push(n);
      paint();
      sheet.querySelector("#qp-colour-in")?.focus();
    };
    sheet.querySelector(".qp-colour-add").addEventListener("click", () => addColour(sheet.querySelector("#qp-colour-in").value));
    sheet.querySelector("#qp-colour-in").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addColour(e.target.value); } });
    sheet.querySelectorAll("[data-colour]").forEach((b) => b.addEventListener("click", () => {
      readInputs();
      const n = b.getAttribute("data-colour");
      const i = state.colours.findIndex((c) => c.toLowerCase() === n.toLowerCase());
      if (i >= 0) state.colours.splice(i, 1); else state.colours.push(n);
      paint();
    }));
    sheet.querySelectorAll("[data-rm-colour]").forEach((b) => b.addEventListener("click", () => {
      readInputs(); state.colours.splice(Number(b.getAttribute("data-rm-colour")), 1); paint();
    }));
    const addSize = (s) => {
      const n = String(s || "").trim();
      if (!n) return;
      readInputs();
      if (!state.sizes.some((x) => x.toLowerCase() === n.toLowerCase())) state.sizes.push(n);
      paint();
      sheet.querySelector("#qp-size-in")?.focus();
    };
    sheet.querySelector(".qp-size-add").addEventListener("click", () => addSize(sheet.querySelector("#qp-size-in").value));
    sheet.querySelector("#qp-size-in").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addSize(e.target.value); } });
    sheet.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
      readInputs(); state.sizes = [...SIZE_PRESETS[b.getAttribute("data-preset")]]; paint();
    }));
    sheet.querySelectorAll("[data-rm-size]").forEach((b) => b.addEventListener("click", () => {
      readInputs(); state.sizes.splice(Number(b.getAttribute("data-rm-size")), 1); paint();
    }));
    sheet.querySelector(".qp-make-code").addEventListener("click", async () => {
      readInputs();
      const n = await countProducts(wid).catch(() => 0);
      state.code = suggestCode(state.name || state.category, n);
      paint();
    });
    const file = sheet.querySelector(".qp-read-file");
    sheet.querySelector(".qp-read").addEventListener("click", () => file.click());
    file.addEventListener("change", () => { const f = file.files && file.files[0]; file.value = ""; if (f) runLabel(f); });
    sheet.querySelector(".qp-create").addEventListener("click", () => submit(false));
    sheet.querySelector(".qp-create-more").addEventListener("click", () => submit(true));
  }

  async function runLabel(f) {
    readInputs();
    const msg = sheet.querySelector(".qp-read-msg");
    if (msg) msg.textContent = t("Reading the photo…");
    const res = await readLabel(f).catch(() => ({ ok: false, message: t("The label could not be read.") }));
    if (!res.ok) {
      paint();
      const m = sheet.querySelector(".qp-read-msg");
      if (m) { m.textContent = t(res.message || "The label could not be read."); m.classList.add("is-warn"); }
      return;
    }
    const f2 = res.form;
    // Only fill what the reader actually saw; never overwrite what was typed.
    state.code = state.code || f2.code;
    state.name = state.name || f2.name;
    state.category = state.category || f2.category;
    state.price = state.price || f2.price;
    state.material = state.material || f2.material;
    if (!state.colours.length) state.colours = f2.colours;
    if (!state.sizes.length) state.sizes = f2.sizes;
    paint();
    const m = sheet.querySelector(".qp-read-msg");
    if (m) m.textContent = t("Filled from the photo — check it, then create.");
  }

  async function submit(thenDetails) {
    readInputs();
    const btns = sheet.querySelectorAll(".qp-foot button");
    btns.forEach((b) => { b.disabled = true; });
    const loc = (ctx.locations || [])[0];
    const res = await quickCreate(wid, { ...state, locationId: loc?.id || null });
    btns.forEach((b) => { b.disabled = false; });
    if (!res.ok) { showErr(res.field || "main", res.error || "That product could not be created."); return; }
    if (res.variantsFailed?.length) toast(res.message || t("Created, with a problem on some items."), { type: "warning" });
    const g = guideState(wid);
    if (!g.firstProductId && res.productId) saveGuide(wid, { firstProductId: res.productId });
    if (thenDetails && res.productId) {
      close();
      ctx.reload?.();
      ctx.openEditor?.(res.productId);
      return;
    }
    done(res, opts.guide || !g.firstProductId);
  }

  function done(res, askHowSold) {
    if (res.sold) askHowSold = false;   // 13 Dec 2026: already chosen in the sheet, and its packs are made
    sheet.innerHTML = `
      <div class="qp-sheet-head">
        <strong>✓ ${esc(t("Created"))}</strong>
        <button type="button" class="btn btn-ghost btn-sm qp-x" aria-label="${esc(t("Close"))}">✕</button>
      </div>
      <div class="qp-done">
        <div class="qp-done-code">${esc(res.code)}</div>
        <div class="qp-done-name">${esc(state.name)}</div>
        <p>${esc(t("{n} items, ready to sell. Photos can be added any time.", { n: state.colours.length * state.sizes.length }))}</p>
      </div>
      <div class="qp-sell-host"></div>
      <div class="qp-foot">
        <button type="button" class="btn btn-primary qp-again">⚡ ${esc(t("Add another"))}</button>
        <button type="button" class="btn btn-secondary qp-photos">📸 ${esc(t("Add photos & details"))}</button>
        <button type="button" class="btn btn-ghost qp-close">${esc(t("Done"))}</button>
      </div>`;
    sheet.querySelector(".qp-x").addEventListener("click", () => { close(); ctx.reload?.(); });
    sheet.querySelector(".qp-close").addEventListener("click", () => { close(); ctx.reload?.(); });
    sheet.querySelector(".qp-photos").addEventListener("click", () => { close(); ctx.reload?.(); if (res.productId) ctx.openEditor?.(res.productId); });
    sheet.querySelector(".qp-again").addEventListener("click", () => {
      // Same category and sizes: a delivery is usually many styles of one kind.
      Object.assign(state, { code: "", name: "", colours: [], price: state.price, qtyEach: state.qtyEach, material: "" });
      delete state.draftId;             // Desk #942: the next one is another product
      state.colourPhotos = new Map();   // 13 Dec 2026: a new style has its own photos; the way of selling is kept
      paint();
      sheet.querySelector("#qp-code")?.focus();
    });
    if (askHowSold && res.productId) {
    if (res.productId) { const mp = document.createElement("div"); mp.className = "r164-mainphoto"; sheet.querySelector(".qp-done")?.after(mp); mountMainPhoto(mp, res.productId, { ask: true, upsell360: false }).catch(() => {}); }   // Desk #826
      const host = sheet.querySelector(".qp-sell-host");
      host.innerHTML = `<div class="pf-label">${esc(t("How do you sell it?"))}</div>`;
      host.appendChild(sellChooser(ctx, res.productId, () => { host.innerHTML = `<p class="qp-step-ok">✓ ${esc(t("Saved."))}</p>`; }));
    }
  }

  paint();
  openModal(back, { label: t("Quick add") });
  setTimeout(() => sheet.querySelector(state.code ? "#qp-name" : "#qp-code")?.focus(), 50);
  if (opts.labelFile) runLabel(opts.labelFile);
  return back;
}

// ---------------------------------------------------- pricing for a group --

/** "Everything in this group +10%, in one tap." Category or catalog, preview,
 *  apply — logged in the same price history as the store-wide change, so the
 *  Undo list below it undoes a group change too. */
export async function mountGroupPricingCard(outlet, { wid, reload } = {}) {
  const card = document.createElement("section");
  card.className = "card qp-group";
  applyDir(card);
  outlet.appendChild(card);

  const [categories, catalogs] = await Promise.all([
    usedCategories(wid).catch(() => []),
    storefrontLists(wid).catch(() => []),   // 174: a group is a category or a storefront
  ]);

  card.innerHTML = `
    <strong class="qp-group-title">${esc(t("Change prices for one group"))}</strong>
    <p class="qp-group-sub">${esc(t("One category or one storefront, by a percentage. See it first, then apply. It can be undone from the list below."))}</p>
    <div class="qp-seg" role="radiogroup">
      <button type="button" class="qp-chip is-on" data-kind="category" role="radio" aria-checked="true">${esc(t("Category"))}</button>
      <button type="button" class="qp-chip" data-kind="catalog" role="radio" aria-checked="false">${esc(t("Storefront"))}</button>
    </div>
    <select class="input qp-group-pick" aria-label="${esc(t("Which group"))}"></select>
    <div class="qp-row">
      <input class="input qp-group-pct" type="number" step="0.5" inputmode="decimal" placeholder="${esc(t("e.g. 10 or -5"))}" aria-label="${esc(t("Percentage"))}">
      <span class="qp-pct-sign">%</span>
      <button type="button" class="btn btn-secondary qp-group-preview">${esc(t("Preview"))}</button>
    </div>
    <div class="qp-group-out" role="status" aria-live="polite"></div>`;

  let kind = "category";
  const pick = card.querySelector(".qp-group-pick");
  const out = card.querySelector(".qp-group-out");
  const fillPick = () => {
    const items = kind === "category"
      ? categories.map((c) => [c, c])
      : catalogs.map((c) => [c.id, c.name]);
    pick.innerHTML = items.length
      ? items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")
      : `<option value="">${esc(kind === "category" ? t("No categories yet") : t("No storefronts yet"))}</option>`;
    out.innerHTML = "";
  };
  card.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
    kind = b.getAttribute("data-kind");
    card.querySelectorAll("[data-kind]").forEach((x) => {
      const on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", on ? "true" : "false");
    });
    fillPick();
  }));
  fillPick();

  const scope = () => (kind === "category" ? { category: pick.value || null } : { catalogId: pick.value || null });
  card.querySelector(".qp-group-preview").addEventListener("click", async () => {
    const pct = Number(card.querySelector(".qp-group-pct").value);
    if (!pick.value) { out.textContent = t("Choose a group first."); return; }
    if (!Number.isFinite(pct) || pct === 0) { out.textContent = t("Enter a percentage, e.g. 10 or -5."); return; }
    out.textContent = t("Working it out…");
    const p = await previewGroupPrice(wid, pct, scope());
    if (!p.ok) { out.textContent = p.error; return; }
    if (!p.variantCount) { out.textContent = t("Nothing in that group has a price yet."); return; }
    const label = kind === "category" ? pick.value : pick.selectedOptions[0]?.textContent || "";
    out.innerHTML = `
      <p class="qp-group-sum">${esc(t("{p} products ({v} items) in {g}", { p: p.productCount, v: p.variantCount, g: label }))}<br>
        <b>${money(p.minBefore)}–${money(p.maxBefore)}</b> → <b>${money(p.minAfter)}–${money(p.maxAfter)}</b>
        ${p.skippedArchived ? `<br><small>${esc(t("{n} archived items are left alone.", { n: p.skippedArchived }))}</small>` : ""}</p>`;
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "btn btn-primary qp-group-apply";
    apply.textContent = t("Apply {pct}% to {p} products", { pct: pct > 0 ? `+${pct}` : `${pct}`, p: p.productCount });
    apply.addEventListener("click", async () => {
      apply.disabled = true;
      const r = await applyGroupPrice(wid, pct, scope());
      if (!r.ok) { apply.disabled = false; out.insertAdjacentHTML("beforeend", `<p class="qp-err">${esc(r.error)}</p>`); return; }
      toast(t("{n} prices changed. Undo it from the list below if needed.", { n: r.variantCount }), { type: "success" });
      reload?.();
    });
    out.appendChild(apply);
  });
  return card;
}
