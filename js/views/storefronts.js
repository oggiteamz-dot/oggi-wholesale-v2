// =============================================================================
// OGGI Wholesale v2 — STOREFRONTS                    Chat 6, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section B, from the Dec 10 walkthrough:
//   "One wholesaler can run several storefronts: Khalil has Square and other
//    brands — one site per brand, or one women-only and one men-only."
//   "The main domain opens the main storefront; every storefront also has its
//    own link."   "The home page hero takes any image or a video."
//   "Shop by category at the top: tap 'linen shirts' and only those show."
//
// Two screens live here:
//
//   #/shop/<slug>              THE STOREFRONT. Anyone can open it.
//       • an approved buyer of that store → their real store (prices, packs,
//         cart, offers), narrowed to this storefront, with the hero and the
//         category chips on top. That is buyer.js's dashboard, so nothing a
//         buyer can do today is lost on a storefront.
//       • anyone else → the shop window: hero, category chips, and — only if
//         the wholesaler switched it on for THIS storefront — the products with
//         photos and NO prices (the database function has no price column).
//         "Sign up to order" goes to the store's own sign-up link (Chat 2).
//
//   #/wholesaler/storefronts   THE WHOLESALER'S LIST + editor. In the menu since
//       18 Dec 2026 (Desk #937), in the place Catalogs had: "I want to scrap the
//       concept of a catalogue completely. It's a storefront. It's a website."
//       Each one shows everything or the products picked for it, and each one,
//       the main one too, is switched on or off whenever the wholesaler wants.
//
// Arabic + English through js/lib/i18n.js (Chat 2's foundation).
// =============================================================================

import { devAuth } from "../lib/dev-auth.js";
import { esc, pageHeader } from "../lib/utils.js";
import { t, applyDir, langToggle } from "../lib/i18n.js";
import "../lib/store-visitor-ar.js";   // Desk #942: its Arabic
import { toast } from "../components/toast.js";
import { emptyState } from "../components/empty-state.js";
import { renderStorefrontHero, renderCategoryChips, renderOtherShops } from "../components/storefront-hero.js";
import {
  storefrontFacts, storefrontSiblings, storefrontPreview, storefrontUrl,
  myStorefronts, saveStorefront, setStorefrontHero, storefrontGoods, setStorefrontButton, setMainStorefront,
  categoriesOf, inCategory, storefrontPicks, setStorefrontProducts, setStorefrontActive,
} from "../data/storefronts.js";
import { listProductsForAdmin } from "../data/products-admin.js";
import { createProductPicks, ensurePicksCss } from "../components/product-picks.js";
import { listBrands } from "../data/brands.js";
import { uploadCatalogBillboard } from "../data/uploads.js";
import { enterStore, marketplaceSession } from "../data/marketplace.js";
import { openStorefront } from "./buyer.js";
import { planGate } from "./plans.js";   // 150 (Chat 10)
import { viewAsBuyerButton, openAsBuyer, mountOwnerBar } from "../components/r164-switch.js";   // Desk #942: View as buyer
import { CTA_TARGETS, normaliseCta } from "../lib/store-layout.js";   // Desk #942: the banner's button
import { rawStorefrontLayout } from "../data/r829-best.js";
import { renderStoreBuilder } from "../components/store-builder.js";   // 13 Dec 2026, Desk #823: the store builder
import { mountStoreApp, storeAppWanted } from "./store-app.js";   // 12 Dec: the store as an app (Desk #778 follow-up)

// ================================================================ #/shop/:slug

export async function storefrontView(outlet, params) {
  const slug = params?.slug || "";
  const rerender = () => { outlet.innerHTML = ""; storefrontView(outlet, params); };
  // Its own wrapper, never a class on the shared outlet: the outlet is reused
  // by every route, and a class left on it would follow the person around.
  outlet.innerHTML = "";
  const page = document.createElement("div");
  page.className = "sf-page";
  applyDir(page);
  outlet.appendChild(page);
  page.innerHTML = `<div class="sf-loading" aria-busy="true"><div class="skeleton sf-skel-hero"></div><div class="skeleton sf-skel-row"></div></div>`;

  const facts = await storefrontFacts(slug);
  if (!facts) {
    page.innerHTML = "";
    page.appendChild(emptyState({
      icon: "🏬",
      title: t("This shop link is not available"),
      body: t("It may have been switched off or renamed. Ask whoever sent it for the current link."),
    }));
    return;
  }
  try { document.title = `${facts.name} — OGGI`; } catch { /* no document */ }

  // An approved buyer of THIS store gets their real store, narrowed.
  const session = devAuth.getSession();
  if (session?.role === "buyer") {
    let inStore = session.wid === facts.wid;
    if (!inStore && marketplaceSession()) {
      const r = await enterStore(facts.wid);
      inStore = !!r?.ok;
    }
    if (inStore) {
      outlet.innerHTML = "";
      return openStorefront(outlet, facts);
    }
  }

  // 12 Dec 2026 (Desk #778 follow-up): a visitor gets the same app as a buyer — billboard, category pages, product
  // pages — with no prices and the store's own sign-up buttons (js/views/store-app.js). The page below stays for a
  // tab that chose the classic list.
  if (storeAppWanted()) {
    const visitorItems = facts.showBeforeApproval ? await storefrontGoods(facts.slug) : [];   // Desk #942: every colour, no price
    const signupLink = facts.storeToken ? `#/s/${encodeURIComponent(facts.storeToken)}` : "#/";
    const opened = mountStoreApp(outlet, {
      wid: facts.wid, storeName: facts.name, currency: facts.currency, storefront: facts,
      products: visitorItems,
      signedOut: true, locked: !facts.showBeforeApproval, accessMode: facts.accessMode, signUpHref: signupLink,
      signIn: () => {
        try { sessionStorage.setItem("v2:after-login", `/shop/${facts.slug}`); } catch { /* private mode */ }
        window.location.hash = "#/login";
        window.location.reload();
      },
    });
    if (session?.role === "wholesaler" && session.wid === facts.wid) opened.then(() => mountOwnerBar(outlet.querySelector(".sa"), { wid: facts.wid, slug: facts.slug })).catch(() => {});   // Desk #942
    return opened;
  }
  page.innerHTML = "";
  const top = document.createElement("div");
  top.className = "sf-topbar";
  top.innerHTML = `<span class="sf-store"><bdi>${esc(facts.wholesalerName)}</bdi></span>`;
  top.appendChild(langToggle(rerender));
  page.appendChild(top);

  // A wholesaler (or OGGI) looking at their own window: say so, once.
  if (session?.role && session.role !== "buyer") {
    const note = document.createElement("p");
    note.className = "sf-owner-note";
    note.textContent = t("This is what a shop sees before signing in.");
    page.appendChild(note);
  }

  const signupHref = facts.storeToken ? `#/s/${encodeURIComponent(facts.storeToken)}` : "#/";
  const signIn = () => {
    try { sessionStorage.setItem("v2:after-login", `/shop/${facts.slug}`); } catch { /* private mode */ }
    window.location.hash = "#/login";
    window.location.reload();
  };
  const actions = session?.role ? [] : [
    { label: facts.accessMode === "open" ? t("Sign up and order") : t("Sign up to order"), href: signupHref, testId: "sf-signup" },
    { label: t("I have an account"), onClick: signIn, kind: "ghost", testId: "sf-signin" },
  ];
  page.appendChild(renderStorefrontHero({ facts, actions }));

  const items = facts.showBeforeApproval ? await storefrontPreview(facts.slug) : [];
  const body = document.createElement("div");
  body.className = "sf-body";
  page.appendChild(body);

  if (facts.showBeforeApproval) {
    const grid = document.createElement("div");
    grid.className = "preview-grid sf-grid";
    grid.setAttribute("data-testid", "storefront-grid");
    const card = (p) => `
      <article class="preview-card" data-product-id="${esc(p.id)}">
        <div class="preview-img">${p.imageUrl
          ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" loading="lazy">`
          : `<span class="preview-ph" aria-hidden="true">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</span>`}</div>
        <div class="preview-body">
          <strong>${esc(p.name)}</strong>
          <small>${esc(p.category || "")}${p.colours > 1 ? ` · ${esc(t("{n} colours", { n: p.colours }))}` : p.colours === 1 ? ` · ${esc(t("1 colour"))}` : ""}</small>
        </div>
      </article>`;
    const draw = (list) => {
      grid.innerHTML = list.length
        ? list.map(card).join("")
        : `<div class="po-empty"><p>${esc(t("No products to show yet."))}</p></div>`;
    };
    const chips = renderCategoryChips({
      categories: categoriesOf(items), total: items.length,
      onPick: (key) => draw(inCategory(items, key)),
    });
    if (chips) body.appendChild(chips);
    const lock = document.createElement("p");
    lock.className = "sf-lock";
    lock.textContent = `🔒 ${t("Prices show once {store} lets you in.", { store: facts.wholesalerName })}`;
    body.appendChild(lock);
    body.appendChild(grid);
    draw(items);
  } else {
    const locked = document.createElement("section");
    locked.className = "sf-locked";
    locked.setAttribute("data-testid", "storefront-locked");
    locked.innerHTML = `
      <div class="sf-locked-icon" aria-hidden="true">🔒</div>
      <h2 class="sf-h2">${esc(t("Sign up to see the goods"))}</h2>
      <p>${esc(facts.accessMode === "open"
        ? t("{store} is open: sign up and start ordering straight away.", { store: facts.wholesalerName })
        : t("{store} checks every new shop before letting it in. Sign up now — you will see their goods as soon as they approve you.", { store: facts.wholesalerName }))}</p>`;
    body.appendChild(locked);
  }

  if (facts.siblingCount) {
    storefrontSiblings(facts.slug).then((list) => {
      const s = renderOtherShops(list);
      if (s) body.appendChild(s);
    }).catch(() => { /* a strip that fails is a strip that is absent */ });
  }

  if (!session?.role) {
    const foot = document.createElement("div");
    foot.className = "sf-foot-cta";
    foot.innerHTML = `<a class="sf-btn is-solid" href="${esc(signupHref)}">${esc(t("Sign up to order"))}</a>`;
    body.appendChild(foot);
    // Floats in only once the hero's own button has scrolled away — never two
    // "Sign up" buttons on one screen, never one sitting on top of the text.
    const heroEl = page.querySelector(".sf-hero");
    if (heroEl && typeof IntersectionObserver === "function") {
      foot.classList.add("is-away");
      new IntersectionObserver(([e]) => foot.classList.toggle("is-away", e.isIntersecting)).observe(heroEl);
    }
  }
}

// ================================================== #/wholesaler/storefronts
const CTA_LABEL = { collection: "Every product", category: "One category", product: "One product", offer: "The offer", signup: "The sign-up page" };   // Desk #942

/** "Open my website" — the main storefront, or the first one that is on. "" when every one is off. */
function websiteHref(list) {
  const home = list.find((s) => s.isMain && s.active) || list.find((s) => s.active);
  return home ? `#/shop/${encodeURIComponent(home.slug)}` : "";
}

/** The card on the wholesaler's Dashboard (the way in; see the header). */
export async function storefrontsDashboardCard() {
  const list = await myStorefronts().catch(() => []);
  const site = websiteHref(list);
  const card = document.createElement("div");
  card.className = "card sf-dash-card";
  card.setAttribute("data-testid", "storefronts-card");
  card.innerHTML = `
    <div class="sf-dash-text">
      <strong>🏬 ${esc(t("Your website"))}</strong>
      <p class="muted">${esc(!site
        ? t("Every storefront is off, so nobody can open your shop. Switch one on.")
        : list.length > 1
          ? t("{n} storefronts, {m} switched on. Each has its own link, picture and products.", { n: list.length, m: list.filter((s) => s.active).length })
          : t("One shop per brand, or women and men apart — each with its own link and its own picture or video."))}</p>
    </div>
    <div class="sf-dash-btns">
      ${site ? `<a class="btn btn-primary" href="${site}" target="_blank" rel="noopener" data-testid="open-website">${esc(t("Open my website"))}</a>` : ""}
      <a class="btn${site ? "" : " btn-primary"}" href="#/wholesaler/storefronts">${esc(t("Storefronts"))}</a>
    </div>`;
  return card;
}

/** One line for the Products screen: straight to the real website. Fills itself in; nothing when every storefront is off. */
export function openWebsiteLink() {
  const p = document.createElement("p");
  p.className = "wv-link sf-cat-link";
  myStorefronts().then((list) => {
    const site = websiteHref(list);
    if (site) p.innerHTML = `<a href="${site}" target="_blank" rel="noopener">🏬 ${esc(t("Open my website"))} ↗</a> <span>${esc(t("See it the way your buyers do."))}</span>`;
  }).catch(() => { /* a link that fails is a link that is absent */ });
  return p;
}

/** The on/off switch, the same on the list and inside the editor. Saves the moment it moves. */
function onOffSwitch(sf, after) {
  const lab = document.createElement("label");
  lab.className = "sf-onoff";
  lab.innerHTML = `<input type="checkbox" role="switch" data-testid="storefront-onoff"${sf.active ? " checked" : ""}><i aria-hidden="true"></i><span></span>`;
  const box = lab.querySelector("input"), word = lab.querySelector("span");
  const paint = () => { word.textContent = box.checked ? t("On") : t("Off"); box.setAttribute("aria-label", `${sf.name} — ${word.textContent}`); };
  paint();
  box.addEventListener("change", async () => {
    box.disabled = true; paint();
    const r = await setStorefrontActive(sf.id, box.checked);
    box.disabled = false;
    if (!r.ok) box.checked = !box.checked;
    sf.active = box.checked;
    paint();
    toast(t(r.msg), { type: r.ok ? "success" : "error" });
    if (r.ok) after?.(sf);
  });
  return lab;
}

async function copyLink(url, name) {
  try {
    if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent || "")) {
      await navigator.share({ title: name, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast(t("Link copied"), { type: "success" });
  } catch {
    // No clipboard (old phone, or the share sheet was closed): show the link
    // so it can be copied by hand. Never a native prompt() — see
    // checks/check_no_undeclared_identifiers.mjs.
    toast(`${t("Copy this link")}: ${url}`, { duration: 9000 });
  }
}

async function storefrontsListView(outlet) {
  applyDir(outlet);
  ensurePicksCss();
  outlet.appendChild(pageHeader(t("Storefronts"),
    t("Your websites. Make as many as you want, choose what each one shows, and switch each one on or off whenever you want.")));
  planGate(outlet, "website").catch(() => {});   // 150 (Chat 10): a plan without the website says so — the storefronts stay editable, the public cannot see them

  const listHost = document.createElement("div");
  listHost.className = "sf-admin-list";
  listHost.innerHTML = `<div class="skeleton" style="height:140px;border-radius:16px"></div>`;
  outlet.appendChild(listHost);

  const list = await myStorefronts();
  listHost.innerHTML = "";

  const top = document.createElement("div");
  top.className = "sf-top-btns";
  const closed = document.createElement("p");
  closed.className = "sf-closed-note";
  closed.setAttribute("role", "status");
  closed.textContent = t("Every storefront is off, so nobody can open your shop. Switch one on.");
  const paintTop = () => {
    const site = websiteHref(list);
    top.innerHTML = `${site ? `<a class="btn" href="${site}" target="_blank" rel="noopener" data-testid="open-website">${esc(t("Open my website"))}</a>` : ""}
      <a class="btn" href="#/wholesaler/offers">🏷️ ${esc(t("Offers"))}</a>`;
    if (site) top.prepend(viewAsBuyerButton({ wid: devAuth.getSession()?.wid }));   // Desk #942
    closed.hidden = !!site || !list.length;
  };
  paintTop();
  outlet.insertBefore(top, listHost);
  outlet.insertBefore(closed, listHost);

  const add = document.createElement("a");
  add.className = "sf-new";
  add.href = "#/wholesaler/storefronts/new";
  add.setAttribute("data-testid", "storefront-new");
  add.innerHTML = `<span aria-hidden="true">＋</span> ${esc(t("New storefront"))}`;
  listHost.appendChild(add);

  for (const s of list) {
    const url = storefrontUrl(s.slug);
    const c = document.createElement("article");
    c.className = `sf-admin-card${s.active ? "" : " is-hidden"}`;
    c.setAttribute("data-testid", "storefront-card");
    c.innerHTML = `
      <a class="sf-admin-media" href="#/wholesaler/storefronts/${esc(s.id)}" aria-label="${esc(t("Edit"))} ${esc(s.name)}">
        ${s.heroUrl
          ? (s.heroMediaType === "video"
              ? `<video src="${esc(s.heroUrl)}" muted playsinline preload="metadata"></video><span class="sf-play" aria-hidden="true">▶</span>`
              : `<img src="${esc(s.heroUrl)}" alt="" loading="lazy">`)
          : `<span class="sf-admin-ph" aria-hidden="true">${esc((s.name || "?").trim().charAt(0).toUpperCase())}</span>`}
      </a>
      <div class="sf-admin-body">
        <div class="sf-admin-title">
          <strong><bdi>${esc(s.name)}</bdi></strong>
          ${s.isMain ? `<span class="sf-badge is-main">${esc(t("Main"))}</span>` : ""}
          ${s.brandName ? `<span class="sf-badge is-soft"><bdi>${esc(s.brandName)}</bdi></span>` : ""}
        </div>
        <p class="sf-admin-meta">${esc(s.catalogIds.length
          ? s.productCount === 1 ? t("1 product you picked") : t("{n} products you picked", { n: s.productCount })
          : t("{n} products · your whole store", { n: s.productCount }))}</p>
        <p class="sf-admin-link" dir="ltr"><bdi>${esc(url.replace(/^https?:\/\//, ""))}</bdi></p>
        <div class="sf-admin-actions">
          <button type="button" class="btn btn-sm" data-a="copy">${esc(t("Copy link"))}</button>
          <a class="btn btn-sm" href="#/shop/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener">${esc(t("Open"))}</a>
          <a class="btn btn-sm btn-primary" href="#/wholesaler/storefronts/${esc(s.id)}">${esc(t("Edit"))}</a>
        </div>
      </div>`;
    const actions = c.querySelector(".sf-admin-actions");
    const openBtn = actions.querySelector('a[target="_blank"]');
    const asBuyer = viewAsBuyerButton({ wid: devAuth.getSession()?.wid, slug: s.slug, className: "btn btn-sm" });   // Desk #942
    openBtn.after(asBuyer);
    const paintCard = () => { c.classList.toggle("is-hidden", !s.active); openBtn.hidden = !s.active; asBuyer.hidden = !s.active; };
    paintCard();
    actions.before(onOffSwitch(s, () => { paintCard(); paintTop(); }));
    c.querySelector('[data-a="copy"]').addEventListener("click", () => copyLink(url, s.name));
    listHost.appendChild(c);
  }
}

async function storefrontEditView(outlet, params) {
  applyDir(outlet);
  const session = devAuth.getSession();
  const wid = session?.wid;
  const isNew = !params?.id || params.id === "new";

  ensurePicksCss();
  const [all, brands, everything, picks] = await Promise.all([
    myStorefronts(), listBrands(wid), listProductsForAdmin(wid),
    isNew ? { whole: true, products: [], pinned: [] } : storefrontPicks(params.id),
  ]);
  const sf = isNew ? null : all.find((s) => s.id === params.id);
  if (!isNew && !sf) {
    outlet.appendChild(emptyState({ icon: "🏬", title: t("Storefront not found"), body: t("It may have been changed on another phone. Go back to the list.") }));
    return;
  }
  const products = everything.filter((p) => !p.archived);

  outlet.appendChild(pageHeader(isNew ? t("New storefront") : sf.name,
    isNew ? t("Name it, pick what it shows, save — then add a picture or video.") : t("Change what this storefront shows and how it looks."),
    `<a class="btn" href="#/wholesaler/storefronts">${esc(t("Back"))}</a>`));

  const form = document.createElement("form");
  form.className = "sf-form";
  form.setAttribute("novalidate", "");
  form.innerHTML = `
    <section class="sf-sec">
      <label class="sf-field"><span>${esc(t("Name"))}</span>
        <input class="input" name="name" maxlength="80" required value="${esc(sf?.name || "")}" placeholder="${esc(t("e.g. Square Women"))}"></label>
      <label class="sf-field"><span>${esc(t("One line under the name"))} <small>${esc(t("Optional"))}</small></span>
        <input class="input" name="tagline" maxlength="140" value="${esc(sf?.tagline || "")}" placeholder="${esc(t("e.g. Linen and cotton for summer"))}"></label>
      ${brands.length ? `
      <label class="sf-field"><span>${esc(t("Brand"))} <small>${esc(t("Optional"))}</small></span>
        <select class="input" name="brand"><option value="">—</option>${brands.map((b) =>
          `<option value="${esc(b.id)}"${sf?.brandId === b.id ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>` : ""}
    </section>

    <section class="sf-sec">
      <h2 class="sf-h3">${esc(t("What it shows"))}</h2>
      <div class="sf-cat-picks" role="radiogroup" aria-label="${esc(t("What it shows"))}">
        <label class="sf-pick"><input type="radio" name="what" value="all"${picks.whole ? " checked" : ""}>
          <span class="sf-pick-box"><strong>${esc(t("Everything in my store"))}</strong><small>${esc(t("New products appear here by themselves."))}</small></span></label>
        <label class="sf-pick"><input type="radio" name="what" value="some"${picks.whole ? "" : " checked"}>
          <span class="sf-pick-box"><strong>${esc(t("Only what I pick"))}</strong><small>${esc(t("Tap the products you want on this website."))}</small></span></label>
      </div>
      <div class="sf-picks-host"></div>
    </section>

    <section class="sf-sec">
      <h2 class="sf-h3">${esc(t("Before a shop is approved"))}</h2>
      <label class="sf-switch">
        <input type="checkbox" name="sba"${sf?.showBeforeApproval ? " checked" : ""}>
        <span><strong>${esc(t("Show products before approval"))}</strong>
        <small>${esc(t("Photos and names only — prices stay hidden until you approve the shop."))}</small></span>
      </label>
    </section>

    <details class="sf-sec sf-adv"${sf?.customDomain ? " open" : ""}>
      <summary>${esc(t("Link and web address"))}</summary>
      <label class="sf-field"><span>${esc(t("Link"))}</span>
        <span class="sf-slug" dir="ltr"><small>…/#/shop/</small><input class="input" name="slug" maxlength="60" value="${esc(sf?.slug || "")}" placeholder="${esc(t("made from the name"))}"></span></label>
      <label class="sf-field"><span>${esc(t("Your own web address"))} <small>${esc(t("Optional"))}</small></span>
        <input class="input" name="domain" dir="ltr" value="${esc(sf?.customDomain || "")}" placeholder="shop.mybrand.com">
        <small class="sf-help">${esc(t("When this address is connected, it opens this storefront. OGGI connects it for you."))}</small></label>
    </details>

    <div class="sf-save-bar">
      <button class="btn btn-primary sf-save" type="submit" data-testid="storefront-save">${esc(isNew ? t("Create storefront") : t("Save"))}</button>
    </div>`;
  outlet.appendChild(form);

  // ---- which products (174). Built once, when first needed, so a store that shows everything never draws the grid.
  const picksHost = form.querySelector(".sf-picks-host");
  let picker = null;
  const wantsPicks = () => form.querySelector('[name="what"]:checked').value === "some";
  const paintPicks = () => {
    if (wantsPicks() && !picker) {
      picker = createProductPicks({ products, picked: picks.whole ? [] : picks.products, pinned: picks.pinned, canPin: true });
      picksHost.appendChild(picker.el);
      const star = document.createElement("p");
      star.className = "sf-help";
      star.textContent = t("Tap the star to show a product first.");
      picksHost.appendChild(star);
    }
    picksHost.hidden = !wantsPicks();
  };
  form.querySelectorAll('[name="what"]').forEach((r) => r.addEventListener("change", paintPicks));
  paintPicks();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (wantsPicks() && !picker.ids().length) {
      toast(t('Pick at least one product, or choose "Everything in my store".'), { type: "error" });
      picksHost.scrollIntoView?.({ block: "center", behavior: "smooth" });
      return;
    }
    const btn = form.querySelector(".sf-save");
    btn.disabled = true;
    btn.textContent = t("Saving…");
    const fd = new FormData(form);
    const r = await saveStorefront({
      id: sf?.id || null,
      name: String(fd.get("name") || ""),
      slug: String(fd.get("slug") || "").trim() || null,
      tagline: String(fd.get("tagline") || ""),
      brandId: fd.get("brand") ? String(fd.get("brand")) : null,
      catalogIds: null,   // 174: its products are saved just below, as its own list
      showBeforeApproval: !!fd.get("sba"),
      customDomain: String(fd.get("domain") || ""),
      active: null,       // the On/Off switch saves itself
    });
    const w = r.ok ? await setStorefrontProducts(r.id, { whole: !wantsPicks(), products: picker?.ids() || [], pinned: wantsPicks() ? picker.pinned() : picks.pinned }) : null;
    btn.disabled = false;
    btn.textContent = isNew ? t("Create storefront") : t("Save");
    if (!r.ok) { toast(t(r.msg || "Could not save."), { type: "error" }); return; }
    if (!w.ok) { toast(t(w.msg), { type: "error" }); return; }
    toast(t("Saved."), { type: "success" });
    if (isNew) { window.location.hash = `#/wholesaler/storefronts/${r.id}`; return; }
    outlet.innerHTML = "";
    storefrontEditView(outlet, params);
  });

  if (!sf) return;
  form.before(onOffSwitch(sf, () => { outlet.innerHTML = ""; storefrontEditView(outlet, params); }));

  // ---- the hero: its own section, its own save, so an upload never holds the form
  const hero = document.createElement("section");
  hero.className = "sf-sec sf-hero-edit";
  hero.setAttribute("data-testid", "storefront-hero-edit");
  hero.innerHTML = `
    <h2 class="sf-h3">${esc(t("Picture or video at the top"))}</h2>
    <p class="sf-help">${esc(t("A photo, a GIF or a short video (MP4, up to 25 MB). Videos play silently on loop."))}</p>
    <div class="sf-hero-preview"></div>
    <div class="sf-hero-btns">
      <label class="btn btn-primary sf-upload">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" hidden>
        <span>${esc(sf.heroUrl ? t("Replace") : t("Upload picture or video"))}</span>
      </label>
      ${sf.heroUrl ? `<button type="button" class="btn" data-a="clear">${esc(t("Remove"))}</button>` : ""}
    </div>
    <div class="sf-btn-edit" data-testid="hero-button-edit">
      <h3 class="sf-h3">${esc(t("Banner button"))}</h3>
      <label class="sf-field"><span>${esc(t("What it says"))}</span>
        <input class="input" name="cta" maxlength="40" value="${esc(sf.heroCta || "")}" placeholder="${esc(t("Shop the collection"))}"></label>
      <label class="sf-field"><span>${esc(t("What it opens"))}</span>
        <select class="input" name="ctaTo">${CTA_TARGETS.map((k) => `<option value="${k}">${esc(t(CTA_LABEL[k]))}</option>`).join("")}</select></label>
      <label class="sf-field" data-for-cat hidden><span>${esc(t("Which category"))}</span><select class="input" name="ctaCat">${categoriesOf(products).map((c) => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join("")}</select></label>
      <label class="sf-field" data-for-product hidden><span>${esc(t("Which product"))}</span><select class="input" name="ctaProduct">${products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
      <p class="sf-help" data-cta-note></p>
      <button type="button" class="btn btn-primary" data-a="cta">${esc(t("Save button"))}</button>
    </div>
    <p class="sf-progress" aria-live="polite"></p>`;
  form.after(hero);

  const preview = hero.querySelector(".sf-hero-preview");
  if (sf.heroUrl) {
    preview.appendChild(renderStorefrontHero({ facts: { ...sf, wholesalerName: session?.wholesalerName || "" },
      actions: [{ label: sf.heroCta || t("Shop the collection"), testId: "hero-preview-button", onClick: async () => { const r = await openAsBuyer({ wid, slug: sf.slug }); if (!r.ok) toast(r.msg, { type: "error" }); } }] }));   // Desk #942: the button is in the preview, and it opens the shop
  }
  // Desk #942. "The banner's button has no link and no function at all." The wholesaler picks what it opens.
  const pickTo = hero.querySelector('[name="ctaTo"]');
  const ctaRow = () => {
    hero.querySelector("[data-for-cat]").hidden = pickTo.value !== "category";
    hero.querySelector("[data-for-product]").hidden = pickTo.value !== "product";
    hero.querySelector("[data-cta-note]").textContent = pickTo.value === "offer" ? t("While an offer is running. With no offer it opens every product.")
      : pickTo.value === "signup" ? t("For a shop that is not signed in. Your buyers go to every product.")
      : !sf.heroUrl ? t("You have no picture or video on top, so the button sits on the products in your banner.") : "";
  };
  pickTo.addEventListener("change", ctaRow);
  rawStorefrontLayout(sf.slug).then((raw) => {
    const c = normaliseCta(raw?.cta);
    if (c) { pickTo.value = c.to; if (c.key) hero.querySelector(c.to === "category" ? '[name="ctaCat"]' : '[name="ctaProduct"]').value = c.key; }
    ctaRow();
  }).catch(ctaRow);
  ctaRow();
  const progress = hero.querySelector(".sf-progress");
  hero.querySelector('input[type="file"]').addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const up = await uploadCatalogBillboard({ file, wid, catalogId: sf.id, onProgress: (m) => { progress.textContent = t(m); } });
    if (!up.ok) { progress.textContent = ""; toast(up.error, { type: "error" }); return; }
    const r = await setStorefrontHero({ id: sf.id, url: up.url, mediaType: up.mediaType, cta: hero.querySelector('[name="cta"]').value });
    progress.textContent = "";
    if (!r.ok) { toast(t(r.msg), { type: "error" }); return; }
    toast(t("Saved."), { type: "success" });
    outlet.innerHTML = "";
    storefrontEditView(outlet, params);
  });
  hero.querySelector('[data-a="cta"]').addEventListener("click", async () => {
    const to = pickTo.value, text = hero.querySelector('[name="cta"]').value.trim();
    const r = await setStorefrontButton({ id: sf.id, text, to, key: to === "category" ? hero.querySelector('[name="ctaCat"]').value : to === "product" ? hero.querySelector('[name="ctaProduct"]').value : null });
    if (r.ok) { sf.heroCta = text; const b = preview.querySelector('[data-testid="hero-preview-button"]'); if (b) b.textContent = text || t("Shop the collection"); }
    toast(r.ok ? t("Saved.") : t(r.msg), { type: r.ok ? "success" : "error" });
  });
  hero.querySelector('[data-a="clear"]')?.addEventListener("click", async () => {
    const r = await setStorefrontHero({ id: sf.id, url: null, mediaType: "image", cta: "" });
    if (!r.ok) { toast(t(r.msg), { type: "error" }); return; }
    outlet.innerHTML = "";
    storefrontEditView(outlet, params);
  });

  // ---- link + main
  const share = document.createElement("section");
  share.className = "sf-sec";
  const url = storefrontUrl(sf.slug);
  share.innerHTML = `
    <h2 class="sf-h3">${esc(t("Its link"))}</h2>
    <p class="sf-admin-link" dir="ltr"><bdi>${esc(url.replace(/^https?:\/\//, ""))}</bdi></p>
    <div class="sf-admin-actions">
      <button type="button" class="btn" data-a="copy">${esc(t("Copy link"))}</button>
      <a class="btn" href="#/shop/${encodeURIComponent(sf.slug)}" target="_blank" rel="noopener">${esc(t("Open"))}</a>
      <span data-as-buyer></span>
      ${sf.isMain ? `<span class="sf-badge is-main">${esc(t("Main storefront"))}</span>`
        : `<button type="button" class="btn" data-a="main"${sf.active ? "" : " disabled"}>${esc(t("Make this the main storefront"))}</button>`}
    </div>
    <p class="sf-help">${esc(t("The main storefront is the one your store code and your own web address open."))}</p>`;
  hero.after(share);
  if (sf.active) share.querySelector("[data-as-buyer]").replaceWith(viewAsBuyerButton({ wid, slug: sf.slug, className: "btn" }));   // Desk #942
  // 13 Dec 2026, Desk #823 — Hadi: "make sure the views are able to build this." Banner, categories, home shelves.
  share.after(renderStoreBuilder({ sf, wid }));
  share.querySelector('[data-a="copy"]').addEventListener("click", () => copyLink(url, sf.name));
  share.querySelector('[data-a="main"]')?.addEventListener("click", async () => {
    const r = await setMainStorefront(sf.id);
    toast(t(r.msg || ""), { type: r.ok ? "success" : "error" });
    if (r.ok) { outlet.innerHTML = ""; storefrontEditView(outlet, params); }
  });
}

// ================================================================== routes

export function isStorefrontPath(path) {
  return /^\/shop\/[^/]+$/.test(path || "");
}

/** #/shop/:slug — public; registered both before the login gate and inside the shell. */
export function registerStorefrontPublicRoutes(router) {
  router.register("/shop/:slug", (outlet, params) => storefrontView(outlet, params));
}

/** The wholesaler's screens. */
export function registerStorefrontRoutes(router) {
  registerStorefrontPublicRoutes(router);
  router.register("/wholesaler/storefronts", (outlet) => storefrontsListView(outlet));
  router.register("/wholesaler/storefronts/new", (outlet) => storefrontEditView(outlet, { id: "new" }));
  router.register("/wholesaler/storefronts/:id", (outlet, params) => storefrontEditView(outlet, params));
}
