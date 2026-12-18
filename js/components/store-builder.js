// OGGI Wholesale v2 — the store builder: the wholesaler sets what the buyer's store app shows.   13 Dec 2026, Desk #823
//
// Hadi, 14:54: "prep everything for me, the different views, and make sure the views are able to build this."
// The store app (js/views/store-app.js) already had a banner, category tiles and home shelves — but they picked
// themselves. This is where the wholesaler decides, per storefront:
//   1. Banner   which products, in which order, each with its own headline; whether the storefront's own
//               picture or video opens it. Nothing chosen = the store picks (starred first, one per category).
//   2. Categories  the name shops see, the cover picture (one of its own photos or an upload), the order, shown or not.
//   3. Home shelves  Offer, New this week, Full collection, How ordering works, Other shops — on or off.
// One Save for all three. "See it as a buyer" opens the storefront itself.
//
// Saved through v2_set_storefront_layout (migration 152), read by the store app through v2_storefront_layout.
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import "../lib/store-visitor-ar.js";   // Desk #942
import { toast } from "./toast.js";
import { normaliseLayout, MAX_SLIDES, SECTIONS } from "../lib/store-layout.js";
import { storefrontLayout, saveStorefrontLayout, builderProducts } from "../data/store-layout.js";
import { uploadCatalogBillboard } from "../data/uploads.js";
import { renderStoreChecklist } from "./store-checklist.js";
import "../lib/store-builder-ar.js";
import { viewAsBuyerButton } from "./r164-switch.js";   // Desk #942
import { offersPart } from "./store-offers-part.js";   // Desk #942: create and run an offer from here
import { bestSellersPart } from "./r829-best-tick.js";   // Desk #829 (fix D): tick the best sellers
import { rawStorefrontLayout } from "../data/r829-best.js";   // Desk #829: the offer_banner switch

const key = (s) => String(s ?? "").trim().toLowerCase();

function ensureStyles() {
  if (document.getElementById("store-builder-css")) return;
  const l = document.createElement("link");
  l.id = "store-builder-css";
  l.rel = "stylesheet";
  l.href = "css/store-builder.css";
  document.head.appendChild(l);
}

const SECTION_LABEL = {
  offer: ["The offer banner", "Shown while an offer is running."],
  fresh: ["New this week", "Your newest styles in a row."],
  collection: ["Full collection", "Every style, with filters."],
  howto: ["How ordering works", "The ways your items are sold (series, packs, by colour…)."],
  others: ["Our other shops", "Your other storefronts, at the bottom."],
};

/** Categories found in the products, biggest first (the store's own default order). */
function categoriesIn(products) {
  const m = new Map();
  for (const p of products) {
    if (!p.category) continue;
    const k = key(p.category);
    const e = m.get(k) || { key: k, label: p.category, count: 0, photos: [] };
    e.count += 1;
    for (const u of [...p.cuts.slice(0, 1), ...p.photos.slice(0, 2)]) if (!e.photos.includes(u)) e.photos.push(u);
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/**
 * @param {{ sf: {id, slug, name, heroUrl}, wid: string }} opts
 * @returns {HTMLElement} filled in as the products and the saved layout arrive
 */
export function renderStoreBuilder({ sf, wid }) {
  ensureStyles();
  const root = document.createElement("section");
  root.className = "sf-sec sb";
  root.setAttribute("data-testid", "store-builder");
  root.innerHTML = `<h2 class="sf-h3">${esc(t("Build your store app"))}</h2>
    <p class="sf-help">${esc(t("Choose what shops see when they open this storefront: the banner, the categories and the shelves on the home page. Leave anything as it is and the store picks for you."))}</p>
    <div class="sb-check"></div>
    <div class="sb-body"><p class="sf-help">${esc(t("Loading your products…"))}</p></div>`;
  const body = root.querySelector(".sb-body");

  renderStoreChecklist({ compact: true }).then((c) => { if (c) root.querySelector(".sb-check").appendChild(c); }).catch(() => {});

  Promise.all([builderProducts(wid, sf.catalogIds || []), storefrontLayout(sf.slug)]).then(([products, saved]) => {
    paint(products, normaliseLayout(saved));
  }).catch(() => { body.innerHTML = `<p class="sf-help">${esc(t("Could not load your products. Check the connection and open this page again."))}</p>`; });

  function paint(products, layout) {
    const byId = new Map(products.map((p) => [p.id, p]));
    const thumb = (p) => p?.photos?.[0] || p?.cuts?.[0] || "";
    const picsOf = (p) => (p?.photos || []).slice(0, 6);   // Desk #942: what the banner shows for this product, in turn
    // working copy
    const state = {
      media: layout.media !== false,
      slides: layout.slides.filter((s) => byId.has(s.p)).map((s) => ({ ...s })),
      cats: categoriesIn(products).map((c) => ({ ...c, ...(layout.cats[c.key] || {}), label0: c.label })),
      sections: { ...layout.sections },
    };
    // the saved order first, the rest after in the store's own order
    state.cats.forEach((c, i) => { c.i = i; });
    state.cats.sort((a, b) => {
      const ra = a.rank, rb = b.rank;
      if (ra != null && rb != null) return ra - rb || a.i - b.i;
      if (ra != null) return -1;
      if (rb != null) return 1;
      return a.i - b.i;
    });
    state.cats.forEach((c) => { c.label = c.label && c.label !== c.label0 ? c.label : ""; c.hidden = !!c.hidden; c.cover = c.cover || ""; });
    let dirty = false;
    const touch = () => { dirty = true; saveBtn.classList.add("is-dirty"); saveNote.textContent = t("Not saved yet"); };

    body.innerHTML = `
      <div class="sb-part" data-part="banner">
        <h3>${esc(t("1 · Banner"))}</h3>
        <label class="sb-switch"><input type="checkbox" data-media ${state.media ? "checked" : ""} ${sf.heroUrl ? "" : "disabled"}>
          <span><b>${esc(t("Start with your picture or video"))}</b><small>${esc(sf.heroUrl ? t("The one you uploaded above.") : t("Upload one above to use it."))}</small></span></label>
        <div class="sb-slides"></div>
        <button type="button" class="btn btn-sm" data-add-slide>＋ ${esc(t("Add a product to the banner"))}</button>
        <div class="sb-picker" hidden>
          <input class="input" type="search" placeholder="${esc(t("Search your products"))}" aria-label="${esc(t("Search your products"))}">
          <div class="sb-picks"></div>
        </div>
      </div>
      <div class="sb-part" data-part="cats">
        <h3>${esc(t("2 · Categories"))}</h3>
        <p class="sf-help">${esc(t("The name shops see, the picture on its tile, and the order. A hidden category's items still show in the full collection."))}</p>
        <div class="sb-cats"></div>
      </div>
      <div class="sb-part" data-part="shelves">
        <h3>${esc(t("3 · Home page shelves"))}</h3>
        <div class="sb-secs">${SECTIONS.map((s) => `<label class="sb-switch"><input type="checkbox" data-sec="${s}" ${state.sections[s] !== false ? "checked" : ""}>
          <span><b>${esc(t(SECTION_LABEL[s][0]))}</b><small>${esc(t(SECTION_LABEL[s][1]))}</small></span></label>`).join("")}</div>
      </div>
      <div class="sb-foot">
        <span class="sb-note" aria-live="polite"></span>
        <span data-as-buyer></span>
        <button type="button" class="btn btn-primary" data-save data-testid="sb-save">${esc(t("Save store layout"))}</button>
      </div>`;
    const saveBtn = body.querySelector("[data-save]");
    const saveNote = body.querySelector(".sb-note");
    body.querySelector("[data-as-buyer]").replaceWith(viewAsBuyerButton({ wid, slug: sf.slug, className: "btn" }));   // Desk #942: with prices, not the locked page

    // ---- banner
    const slidesHost = body.querySelector(".sb-slides");
    const paintSlides = () => {
      slidesHost.innerHTML = state.slides.length ? "" : `<p class="sb-empty">${esc(t("No products chosen — the store picks: your starred products first, then one from each category."))}</p>`;
      state.slides.forEach((s, i) => {
        const p = byId.get(s.p);
        const row = document.createElement("div");
        row.className = "sb-slide";
        row.innerHTML = `<span class="sb-thumb">${thumb(p) ? `<img src="${esc(pic(thumb(p), "thumb"))}" alt="">` : ""}</span>
          <div class="sb-slide-text">${picsOf(p).length > 1 ? `<span class="sb-rot" aria-label="${esc(t("{n} pictures, one after another", { n: picsOf(p).length }))}">${picsOf(p).map((u) => `<img src="${esc(pic(u, "thumb"))}" alt="" loading="lazy">`).join("")}<em>${esc(t("{n} pictures, one after another", { n: picsOf(p).length }))}</em></span>` : ""}<small>${esc(t("Slide {n}", { n: i + 1 + (state.media && sf.heroUrl ? 1 : 0) }))} · <bdi>${esc(p?.name || "")}</bdi></small>
            <input class="input" maxlength="60" data-k="title" value="${esc(s.title || "")}" placeholder="${esc(p?.name || t("Headline"))}" aria-label="${esc(t("Headline"))}">
            <input class="input" maxlength="90" data-k="sub" value="${esc(s.sub || "")}" placeholder="${esc(t("A line under it (optional)"))}" aria-label="${esc(t("A line under it (optional)"))}"></div>
          <div class="sb-move">
            <button type="button" class="sb-ic" data-a="up" aria-label="${esc(t("Move up"))}" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="sb-ic" data-a="down" aria-label="${esc(t("Move down"))}" ${i === state.slides.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="sb-ic is-x" data-a="x" aria-label="${esc(t("Remove"))}">✕</button></div>`;
        row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", () => { s[inp.dataset.k] = inp.value; touch(); }));
        row.querySelector('[data-a="up"]').addEventListener("click", () => { state.slides.splice(i - 1, 0, state.slides.splice(i, 1)[0]); touch(); paintSlides(); });
        row.querySelector('[data-a="down"]').addEventListener("click", () => { state.slides.splice(i + 1, 0, state.slides.splice(i, 1)[0]); touch(); paintSlides(); });
        row.querySelector('[data-a="x"]').addEventListener("click", () => { state.slides.splice(i, 1); touch(); paintSlides(); paintPicks(); });
        slidesHost.appendChild(row);
      });
      body.querySelector("[data-add-slide]").disabled = state.slides.length >= MAX_SLIDES;
    };
    const picker = body.querySelector(".sb-picker");
    const picks = body.querySelector(".sb-picks");
    const search = picker.querySelector("input");
    const paintPicks = () => {
      const q = key(search.value);
      const list = products.filter((p) => thumb(p) && !state.slides.some((s) => s.p === p.id)
        && (!q || key(p.name).includes(q) || key(p.category).includes(q))).slice(0, 40);
      picks.innerHTML = list.length ? list.map((p) => `<button type="button" class="sb-pick" data-id="${esc(p.id)}">
          <span class="sb-thumb"><img src="${esc(pic(thumb(p), "thumb"))}" alt="" loading="lazy"></span><span><bdi>${esc(p.name)}</bdi><small>${esc(p.category || "")}</small></span></button>`).join("")
        : `<p class="sb-empty">${esc(t("No product with a photo matches."))}</p>`;
      picks.querySelectorAll(".sb-pick").forEach((b) => b.addEventListener("click", () => {
        if (state.slides.length >= MAX_SLIDES) return;
        state.slides.push({ p: b.dataset.id, title: "", sub: "" });
        touch(); paintSlides(); paintPicks();
        if (state.slides.length >= MAX_SLIDES) picker.hidden = true;
      }));
    };
    body.querySelector("[data-add-slide]").addEventListener("click", () => { picker.hidden = !picker.hidden; if (!picker.hidden) { paintPicks(); search.focus(); } });
    search.addEventListener("input", paintPicks);
    body.querySelector("[data-media]").addEventListener("change", (ev) => { state.media = ev.target.checked; touch(); paintSlides(); });
    paintSlides();

    // ---- categories
    const catsHost = body.querySelector(".sb-cats");
    const paintCats = () => {
      catsHost.innerHTML = state.cats.length ? "" : `<p class="sb-empty">${esc(t("No categories yet. Give your products a category (Tops, Trousers, Kids…) and they appear here."))}</p>`;
      state.cats.forEach((c, i) => {
        const shown = c.cover || c.photos[0] || "";
        const row = document.createElement("div");
        row.className = `sb-cat${c.hidden ? " is-hidden" : ""}`;
        row.dataset.cat = c.key;
        row.innerHTML = `
          <button type="button" class="sb-cover" data-a="cover" aria-label="${esc(t("Change the picture"))}">${shown ? `<img src="${esc(pic(shown, "tile"))}" alt="">` : `<span>${esc(c.label0.charAt(0))}</span>`}
            <em>${esc(c.cover ? t("Your picture") : t("Automatic"))}</em></button>
          <div class="sb-cat-text">
            <input class="input" maxlength="40" value="${esc(c.label)}" placeholder="${esc(c.label0)}" aria-label="${esc(t("Name shops see"))}">
            <small>${esc(t("{n} styles", { n: c.count }))}${c.label ? ` · ${esc(t("was “{name}”", { name: c.label0 }))}` : ""}</small>
            <label class="sb-mini"><input type="checkbox" data-a="shown" ${c.hidden ? "" : "checked"}> ${esc(t("Show its tile"))}</label>
          </div>
          <div class="sb-move">
            <button type="button" class="sb-ic" data-a="up" aria-label="${esc(t("Move up"))}" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="sb-ic" data-a="down" aria-label="${esc(t("Move down"))}" ${i === state.cats.length - 1 ? "disabled" : ""}>↓</button></div>
          <div class="sb-coverpick" hidden></div>`;
        row.querySelector(".sb-cat-text input.input").addEventListener("input", (ev) => { c.label = ev.target.value.trim() === c.label0 ? "" : ev.target.value; touch(); });
        row.querySelector('[data-a="shown"]').addEventListener("change", (ev) => { c.hidden = !ev.target.checked; row.classList.toggle("is-hidden", c.hidden); touch(); });
        row.querySelector('[data-a="up"]').addEventListener("click", () => { state.cats.splice(i - 1, 0, state.cats.splice(i, 1)[0]); touch(); paintCats(); });
        row.querySelector('[data-a="down"]').addEventListener("click", () => { state.cats.splice(i + 1, 0, state.cats.splice(i, 1)[0]); touch(); paintCats(); });
        const pick = row.querySelector(".sb-coverpick");
        row.querySelector('[data-a="cover"]').addEventListener("click", () => {
          if (!pick.hidden) { pick.hidden = true; return; }
          const pool = [];
          products.filter((p) => key(p.category) === c.key).forEach((p) => [...p.photos, ...p.cuts].forEach((u) => { if (!pool.includes(u)) pool.push(u); }));
          pick.innerHTML = `<p>${esc(t("Pick one of its photos, or upload a picture."))}</p>
            <div class="sb-pool">${pool.slice(0, 24).map((u) => `<button type="button" class="sb-poolimg${u === c.cover ? " is-on" : ""}" data-u="${esc(u)}"><img src="${esc(pic(u, "thumb"))}" alt="" loading="lazy"></button>`).join("")}</div>
            <div class="sb-pool-btns">
              <label class="btn btn-sm"><input type="file" accept="image/*" hidden><span>${esc(t("Upload a picture"))}</span></label>
              ${c.cover ? `<button type="button" class="btn btn-sm" data-a="auto">${esc(t("Back to automatic"))}</button>` : ""}
              <span class="sb-prog"></span></div>`;
          pick.querySelectorAll(".sb-poolimg").forEach((b) => b.addEventListener("click", () => { c.cover = b.dataset.u; touch(); paintCats(); }));
          pick.querySelector('[data-a="auto"]')?.addEventListener("click", () => { c.cover = ""; touch(); paintCats(); });
          pick.querySelector('input[type="file"]').addEventListener("change", async (ev) => {
            const file = ev.target.files?.[0];
            if (!file) return;
            const prog = pick.querySelector(".sb-prog");
            prog.textContent = t("Uploading…");
            const up = await uploadCatalogBillboard({ file, wid, catalogId: sf.id, onProgress: (m) => { prog.textContent = t(m); } });
            if (!up?.ok || up.mediaType === "video") { prog.textContent = t(up?.error || "Use a picture, not a video."); return; }
            c.cover = up.url; touch(); paintCats();
          });
          pick.hidden = false;
        });
        catsHost.appendChild(row);
      });
    };
    paintCats();

    // ---- shelves
    body.querySelectorAll("[data-sec]").forEach((cb) => cb.addEventListener("change", () => { state.sections[cb.dataset.sec] = cb.checked; touch(); }));
    // Desk #829 (fix D): the big offer banner is OFF unless the wholesaler switches it on (sections.offer_banner, 154).
    // Its switch here now means exactly that; offers still show in the store's On sale shelf either way.
    { const cb = body.querySelector('[data-sec="offer"]');
      if (cb) {
        cb.checked = state.sections.offer_banner === true;
        rawStorefrontLayout(sf.slug).then((raw) => { state.sections.offer_banner = raw?.sections?.offer_banner === true; cb.checked = state.sections.offer_banner; }).catch(() => {});
        cb.closest("label")?.querySelector("small")?.replaceChildren(document.createTextNode(t("Off unless you switch it on. Offers always show in the On sale shelf.")));
        cb.addEventListener("change", (ev) => { ev.stopImmediatePropagation(); state.sections.offer = true; state.sections.offer_banner = cb.checked; touch(); }, true);
        // Desk #942. "There's no way to create an offer inside the storefront — tapping The offer banner must open a place
        // where he can create and run an offer." The row opens it; its tick is still only the tick.
        const row = cb.closest("label");
        const part = offersPart({ wid, onLive: () => { state.sections.offer = true; state.sections.offer_banner = true; cb.checked = true; touch(); saveBtn.click(); } });
        row.after(part.el);
        row.querySelector("span").addEventListener("click", (ev) => { ev.preventDefault(); part.open(); });
        row.querySelector("span").style.cursor = "pointer";
      } }
    body.querySelector(".sb-foot")?.before(bestSellersPart(products));   // Desk #829: 4 · Best sellers

    // ---- save
    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      saveNote.textContent = t("Saving…");
      const cats = {};
      state.cats.forEach((c, i) => {
        cats[c.key] = { rank: i, ...(c.label ? { label: c.label } : {}), ...(c.cover ? { cover: c.cover } : {}), ...(c.hidden ? { hidden: true } : {}) };
      });
      const r = await saveStorefrontLayout(sf.id, {
        media: state.media,
        slides: state.slides.map((s) => ({ p: s.p, title: s.title, sub: s.sub })),
        cats, sections: state.sections,
      });
      saveBtn.disabled = false;
      if (r.ok) {
        dirty = false;
        saveBtn.classList.remove("is-dirty");
        saveNote.textContent = t("Saved — shops see it the next time they open the store.");
        toast(t("Saved."), { type: "success" });
      } else {
        saveNote.textContent = t(r.msg);
        toast(t(r.msg), { type: "error" });
      }
    });
    window.addEventListener("beforeunload", (ev) => { if (dirty && root.isConnected) { ev.preventDefault(); ev.returnValue = ""; } });
  }

  return root;
}
