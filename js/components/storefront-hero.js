// =============================================================================
// OGGI Wholesale v2 — storefront hero, shop by category, other shops
//                                                   Chat 6, Desk #778, 12 Dec 2026
// =============================================================================
// B3: "the home page hero takes any image or a video, chosen by the wholesaler."
// B4: "shop by category at the top: tap 'linen shirts' and only those show."
//
// The hero follows the catalogue billboard's rules (js/components/billboard.js)
// because they were learned the hard way: a video autoplays ONLY muted and
// inline (playsinline, or iOS hijacks the whole screen), and someone who asked
// their phone for less motion gets a still frame with a play button instead.
//
// Look: the Square storefront preview (design/previews/square-storefront) —
// white ground, ink type, a full-bleed picture with the name over it, pill
// chips. Phone first: everything here is one column at 360px.
// =============================================================================

import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";

/**
 * @param {object} o
 * @param {object} o.facts     storefrontFacts()
 * @param {Array<{label:string,href?:string,onClick?:Function,kind?:string}>} [o.actions]
 * @returns {HTMLElement}
 */
export function renderStorefrontHero({ facts, actions = [] }) {
  const el = document.createElement("section");
  el.className = `sf-hero${facts.heroUrl ? "" : " is-plain"}`;
  el.setAttribute("data-testid", "storefront-hero");
  el.setAttribute("aria-label", facts.name || "");

  if (facts.heroUrl) {
    const media = document.createElement("div");
    media.className = "sf-hero-media";
    if (facts.heroMediaType === "video") {
      const reduced = typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const v = document.createElement("video");
      v.src = facts.heroUrl;
      v.muted = true;
      v.defaultMuted = true;
      v.setAttribute("muted", "");
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.setAttribute("webkit-playsinline", "");
      v.loop = true;
      v.preload = reduced ? "metadata" : "auto";
      v.autoplay = !reduced;
      v.controls = reduced;
      v.setAttribute("aria-label", facts.name || "");
      if (!reduced) {
        // Some phones only start a muted video after it is in the page.
        const kick = () => { const p = v.play(); if (p && p.catch) p.catch(() => { v.controls = true; }); };
        v.addEventListener("loadeddata", kick, { once: true });
      }
      media.appendChild(v);
    } else {
      const img = document.createElement("img");
      img.src = facts.heroUrl;
      img.alt = facts.name || "";
      img.decoding = "async";
      img.fetchPriority = "high";
      media.appendChild(img);
    }
    el.appendChild(media);
  }

  const text = document.createElement("div");
  text.className = "sf-hero-text";
  const kicker = facts.brandName && facts.brandName !== facts.name ? facts.brandName : facts.wholesalerName;
  text.innerHTML = `
    ${kicker && kicker !== facts.name ? `<p class="sf-kicker"><bdi>${esc(kicker)}</bdi></p>` : ""}
    <h1 class="sf-title"><bdi>${esc(facts.name || "")}</bdi></h1>
    ${facts.tagline ? `<p class="sf-tagline">${esc(facts.tagline)}</p>` : ""}
    <div class="sf-ctas"></div>`;
  const ctas = text.querySelector(".sf-ctas");
  for (const a of actions) {
    const b = document.createElement(a.href ? "a" : "button");
    if (a.href) b.href = a.href; else b.type = "button";
    b.className = `sf-btn ${a.kind === "ghost" ? "is-ghost" : "is-solid"}`;
    b.textContent = a.label;
    if (a.testId) b.setAttribute("data-testid", a.testId);
    if (a.onClick) b.addEventListener("click", a.onClick);
    ctas.appendChild(b);
  }
  if (!actions.length) ctas.remove();
  el.appendChild(text);
  return el;
}

/**
 * Shop by category. A horizontal row of big pills: "All" + one per category.
 * Returns null when there are fewer than two categories — a single chip
 * that filters to everything is a control that does nothing.
 *
 * @param {object} o
 * @param {Array<{key:string,label:string,count:number}>} o.categories
 * @param {number} o.total
 * @param {string|null} [o.active]
 * @param {Function} o.onPick   called with the key, or null for All
 */
export function renderCategoryChips({ categories, total, active = null, onPick }) {
  if (!categories || categories.length < 2) return null;
  const nav = document.createElement("nav");
  nav.className = "sf-cats";
  nav.setAttribute("aria-label", t("Shop by category"));
  nav.setAttribute("data-testid", "shop-by-category");

  const head = document.createElement("p");
  head.className = "sf-cats-title";
  head.textContent = t("Shop by category");
  nav.appendChild(head);

  const row = document.createElement("div");
  row.className = "sf-cats-row";
  nav.appendChild(row);

  const make = (key, label, count) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sf-cat";
    b.dataset.key = key || "";
    b.setAttribute("aria-pressed", String((active || "") === (key || "")));
    b.innerHTML = `<span>${esc(label)}</span><small>${esc(String(count))}</small>`;
    b.addEventListener("click", () => {
      row.querySelectorAll(".sf-cat").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      b.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
      onPick(key || null);
    });
    row.appendChild(b);
  };
  make(null, t("All"), total);
  for (const c of categories) make(c.key, c.label, c.count);
  return nav;
}

/** "Our other shops": the same wholesaler's other storefronts. null if none. */
export function renderOtherShops(siblings) {
  if (!siblings || !siblings.length) return null;
  const sec = document.createElement("section");
  sec.className = "sf-others";
  sec.setAttribute("data-testid", "other-storefronts");
  sec.innerHTML = `<h2 class="sf-h2">${esc(t("Our other shops"))}</h2>
    <div class="sf-others-row">${siblings.map((s) => `
      <a class="sf-other" href="#/shop/${encodeURIComponent(s.slug)}">
        <span class="sf-other-media">${!s.heroUrl
          ? `<span class="sf-other-ph" aria-hidden="true">${esc((s.name || "?").trim().charAt(0).toUpperCase())}</span>`
          : s.heroMediaType === "video"
            ? `<video src="${esc(s.heroUrl)}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>`
            : `<img src="${esc(s.heroUrl)}" alt="" loading="lazy">`}</span>
        <span class="sf-other-name"><bdi>${esc(s.name)}</bdi></span>
      </a>`).join("")}
    </div>`;
  return sec;
}
