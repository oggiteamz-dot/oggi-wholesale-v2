// =============================================================================
// OGGI Wholesale v2 — PICK PRODUCTS            Desk #937, 18 Dec 2026
// =============================================================================
// One picker for every place a wholesaler chooses products: what a storefront
// shows, and what an offer covers. Pictures, not a list of names: tap to add,
// tap again to take off. The choice is kept in a Set, never read off the
// screen, so searching cannot lose it.
// =============================================================================
import { pic as sized } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";

/** css/product-picks.css, once. Also dresses the on/off switch and "Show in". */
export function ensurePicksCss() {
  if (document.getElementById("product-picks-css")) return;
  const l = document.createElement("link");
  l.id = "product-picks-css"; l.rel = "stylesheet"; l.href = "css/product-picks.css";
  document.head.appendChild(l);
}

/**
 * @param {{ products: Array<{id,name,images?,category?,source_ref?}>, picked?: string[], pinned?: string[],
 *           canPin?: boolean, extra?: (product) => HTMLElement|null, onChange?: (ids:string[]) => void }} o
 */
export function createProductPicks({ products, picked = [], pinned = [], canPin = false, extra = null, onChange = null }) {
  ensurePicksCss();
  const chosen = new Set(picked);        // insertion order = the order they were picked
  const pins = new Set(pinned);
  const el = document.createElement("div");
  el.className = "ppk";
  el.innerHTML = `
    <div class="ppk-bar">
      <input class="input ppk-search" type="search" placeholder="${esc(t("Search by name or code"))}" aria-label="${esc(t("Search by name or code"))}">
      <button type="button" class="btn btn-sm" data-all>${esc(t("Pick all"))}</button>
      <button type="button" class="btn btn-sm" data-none>${esc(t("Clear"))}</button>
    </div>
    <p class="ppk-count" aria-live="polite"></p>
    <div class="ppk-grid" data-testid="product-picks"></div>
    <p class="sf-help ppk-empty" hidden>${esc(t("Nothing matches that search."))}</p>`;
  const grid = el.querySelector(".ppk-grid");
  const count = el.querySelector(".ppk-count");
  const cards = new Map();

  // What is already picked comes first, in its own order, so opening the screen shows the choice, not a hunt for it.
  const rank = new Map([...chosen].map((id, i) => [id, i]));
  const ordered = [...products].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));

  function paint(id) {
    const c = cards.get(id);
    if (!c) return;
    const on = chosen.has(id);
    c.box.classList.toggle("is-on", on);
    c.btn.setAttribute("aria-pressed", String(on));
    if (c.pin) {
      c.pin.hidden = !on;
      c.pin.setAttribute("aria-pressed", String(pins.has(id)));
      c.pin.textContent = pins.has(id) ? "★" : "☆";
    }
    if (c.extra) c.extra.hidden = !on;
  }
  function tally() {
    count.textContent = t("{n} of {m} picked", { n: chosen.size, m: products.length });
    onChange?.([...chosen]);
  }

  for (const p of ordered) {
    const box = document.createElement("div");
    box.className = "ppk-card";
    box.dataset.productId = p.id;
    box.dataset.find = `${p.name || ""} ${p.source_ref || ""} ${p.category || ""}`.toLowerCase();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ppk-tap";
    const pic = (p.images || [])[0];
    btn.innerHTML = `<span class="ppk-pic">${pic ? `<img src="${esc(sized(pic, "thumb"))}" alt="" loading="lazy">` : `<span class="ppk-ph" aria-hidden="true">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</span>`}<span class="ppk-tick" aria-hidden="true">✓</span></span>
      <span class="ppk-name"><bdi>${esc(p.name)}</bdi></span>${p.source_ref ? `<span class="ppk-code" dir="ltr">${esc(p.source_ref)}</span>` : ""}`;
    btn.addEventListener("click", () => {
      if (chosen.has(p.id)) { chosen.delete(p.id); pins.delete(p.id); } else chosen.add(p.id);
      paint(p.id); tally();
    });
    box.appendChild(btn);
    const entry = { box, btn };
    if (canPin) {
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "ppk-pin";
      pin.title = t("Show first");
      pin.setAttribute("aria-label", `${t("Show first")} — ${p.name}`);
      pin.addEventListener("click", () => { if (pins.has(p.id)) pins.delete(p.id); else pins.add(p.id); paint(p.id); });
      box.appendChild(pin);
      entry.pin = pin;
    }
    const x = extra?.(p);
    if (x) { box.appendChild(x); entry.extra = x; }
    cards.set(p.id, entry);
    grid.appendChild(box);
    paint(p.id);
  }

  const visible = () => ordered.filter((p) => !cards.get(p.id).box.hidden);
  el.querySelector(".ppk-search").addEventListener("input", (e) => {
    const words = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    ordered.forEach((p) => { const b = cards.get(p.id).box; b.hidden = !words.every((w) => b.dataset.find.includes(w)); });
    el.querySelector(".ppk-empty").hidden = visible().length > 0;
  });
  // "Pick all" and "Clear" act on what the search shows, so "linen" + Pick all is one storefront in two taps.
  el.querySelector("[data-all]").addEventListener("click", () => { visible().forEach((p) => { chosen.add(p.id); paint(p.id); }); tally(); });
  el.querySelector("[data-none]").addEventListener("click", () => { visible().forEach((p) => { chosen.delete(p.id); pins.delete(p.id); paint(p.id); }); tally(); });
  tally();
  return { el, ids: () => [...chosen], pinned: () => [...pins].filter((id) => chosen.has(id)) };
}
