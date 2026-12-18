// =============================================================================
// OGGI Wholesale v2 — STORE ACCESS & CUSTOMER ACCOUNTS     Chat 2, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section A, from Hadi's 10 Dec walkthrough (Recording 162, 0:58–5:20):
//
//   /s/:token            the store's own sign-up page — company, owner, what
//                        they sell, phone, TRADER or REGULAR CUSTOMER, username,
//                        password. Open store: they are in. Closed store: they
//                        wait for approval. Arabic and English.
//   /s/:token/products   "show products before approval" — photos, names,
//                        colours, never a price.
//   /waiting             "waiting for approval", in Arabic and English.
//   /buyer/account       change username and password later; trader/customer;
//                        language. Also where "must change password" lands.
//   Settings + Clients   the wholesaler's open/closed switch, the store link,
//                        trader/customer on every client with a filter, and
//                        bulk invitations up to 1,000 from a CSV or Excel file.
//
// ⚠️ ADDITIVE BY DESIGN. Gate 1 (checks/check_no_feature_loss.sh) forbids
// changing a line in js/views, js/data, js/components or js/lib. So older
// screens (the share-link join page, the invitation page, sign-in, Clients,
// Settings) are extended from HERE: a few inserted calls hand them to this
// module, and their English becomes Arabic through translateDom() rather than
// through rewriting them. Nothing that worked yesterday was edited.
// =============================================================================

import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { storefrontForSignup, storefrontFacts } from "../data/storefronts.js";   // Desk #942
import { esc } from "../lib/utils.js";
import { t, lang, applyDir, langToggle, translateDom, humanWait } from "../lib/i18n.js";
import {
  storeLinkFacts, storePreview, sessionWaiting, getStoreAccess, setStoreAccess,
  storeSignupUrl, storeSignupWhatsappHref, storeSignupLink, getClientKinds, setClientBuyerKind,
  getBuyerAccount, updateBuyerAccount,
} from "../data/store-access.js";
import { redeemShareLink } from "../data/share-links.js";
import { enterStore, listStores, marketplaceLogout } from "../data/marketplace.js";
import { devAuth } from "../lib/dev-auth.js";
import { readSheetFile } from "../lib/sheet-file.js";

// ------------------------------------------------------------------ helpers

/** A store's name inside a sentence of the other script keeps its own
 *  direction (U+2068 … U+2069), so "Meridian Denim Co." never shows its full
 *  stop on the wrong side in Arabic. */
const iso = (name) => `\u2068${name || ""}\u2069`;

/** login.js reads this to know whether to show the old request form. */
export const storeSignupFlags = { oldForm: false };

/** Leave the public pages for the signed-in app. A reload, because the shell
 *  and the public outlet are two different mounts (js/app.js). */
function goTo(hash) {
  window.location.hash = hash;
  window.location.reload();
}

/** The trader / regular customer choice. Two big tap targets, never a tiny
 *  dropdown: 90% of these people are on a phone. Same markup everywhere, so
 *  join.js and the invitation page get the identical control. */
export function kindPickerHtml(selected = null) {
  const opt = (value, icon, title, sub) => `
    <label class="kind-opt${selected === value ? " is-on" : ""}">
      <input type="radio" name="buyer_kind" value="${value}"${selected === value ? " checked" : ""}>
      <span class="kind-icon" aria-hidden="true">${icon}</span>
      <span class="kind-text"><strong>${esc(t(title))}</strong><small>${esc(t(sub))}</small></span>
    </label>`;
  return `
    <fieldset class="inv-field kind-pick" data-kind-pick>
      <legend>${esc(t("You are a…"))}</legend>
      <div class="kind-opts" role="radiogroup">
        ${opt("trader", "🏬", "Trader", "A shop or business buying wholesale")}
        ${opt("customer", "🛍️", "Regular customer", "Buying for yourself")}
      </div>
    </fieldset>`;
}

/** Make the picker light up the chosen card (radio inputs do the rest). */
function wireKindPicker(root) {
  root.querySelectorAll("[data-kind-pick] input[type=radio]").forEach((input) => {
    input.addEventListener("change", () => {
      root.querySelectorAll("[data-kind-pick] .kind-opt").forEach((l) => l.classList.remove("is-on"));
      input.closest(".kind-opt")?.classList.add("is-on");
    });
  });
}

export function pickedKind(root) {
  return root?.querySelector?.('[name="buyer_kind"]:checked')?.value || null;
}

/** A bar with the language switch, put at the top of a public page. */
function langBar(onChange) {
  const bar = document.createElement("div");
  bar.className = "lang-bar";
  bar.appendChild(langToggle(onChange));
  return bar;
}

/** Make an OLDER public page bilingual without editing it: flip its direction,
 *  add the language switch, wire any picker, and translate every redraw. */
export function bilingualise(outlet, rerender) {
  applyDir(outlet);
  const paint = () => {
    if (!outlet.querySelector(":scope > .lang-bar")) outlet.prepend(langBar(rerender));
    wireKindPicker(outlet);
    translateDom(outlet);
  };
  paint();
  if (typeof MutationObserver !== "undefined") {
    let busy = false;
    const mo = new MutationObserver(() => {
      if (busy) return;
      busy = true;
      try { paint(); } finally { busy = false; }
    });
    mo.observe(outlet, { childList: true, subtree: true });
  }
}

// ============================================================ /s/:token
export async function storeSignupView(outlet, params) {
  const token = params?.token;
  outlet.className = "po-page";
  applyDir(outlet);
  outlet.innerHTML = `<div class="po-loading">${esc(t("Loading…"))}</div>`;

  const facts = await storeLinkFacts(token);
  const rerender = () => storeSignupView(outlet, params);

  if (!facts) {
    outlet.innerHTML = `
      <div class="po-empty">
        <div class="po-empty-icon">📡</div>
        <h1>${esc(t("We couldn't reach OGGI"))}</h1>
        <button class="btn btn-primary" data-a="retry" style="margin-top:14px;min-height:44px;">${esc(t("Try again"))}</button>
      </div>`;
    outlet.querySelector('[data-a="retry"]').addEventListener("click", rerender);
    outlet.prepend(langBar(rerender));
    return;
  }
  if (!facts.isStoreLink) {
    outlet.innerHTML = `
      <div class="po-empty">
        <div class="po-empty-icon">🔗</div>
        <h1>${esc(t("This store's sign-up page isn't available."))}</h1>
        <p>${esc(t("Ask the store for a new link."))}</p>
      </div>`;
    outlet.prepend(langBar(rerender));
    return;
  }

  const store = iso(facts.wholesalerName || "OGGI");
  const intro = facts.accessMode === "open"
    ? t("{store} is open: sign up and start ordering straight away.", { store })
    : t("{store} checks every new shop before letting it in. Sign up now — you will see their goods as soon as they approve you.", { store });

  outlet.innerHTML = `
    <article class="po-sheet inv-card store-signup">
      <header class="po-head">
        <div>
          <div class="po-eyebrow">${esc(t("Sign up"))}</div>
          <h1>${esc(store)}</h1>
          <p class="po-sub">${esc(intro)}</p>
        </div>
      </header>
      ${facts.showBeforeApproval ? `
        <a class="btn btn-secondary store-peek" href="#/s/${esc(token)}/products">👀 ${esc(t("See their products first"))}</a>` : ""}
      <form class="inv-form" novalidate>
        <label class="inv-field">
          <span>${esc(t("Company / shop name"))}</span>
          <input class="input" name="shop" type="text" autocomplete="organization" required>
        </label>
        <label class="inv-field">
          <span>${esc(t("Owner's name"))}</span>
          <input class="input" name="person" type="text" autocomplete="name">
        </label>
        <label class="inv-field">
          <span>${esc(t("What do you sell?"))}</span>
          <input class="input" name="sells" type="text" placeholder="${esc(t("Womenswear, kidswear…"))}">
        </label>
        <label class="inv-field">
          <span>${esc(t("Phone number"))}</span>
          <input class="input" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="03 456 789" required dir="ltr">
          <small>${esc(t("This is how they reach you about your orders."))}</small>
        </label>
        ${kindPickerHtml()}
        <label class="inv-field">
          <span>${esc(t("Choose a username"))}</span>
          <input class="input" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required dir="ltr">
        </label>
        <label class="inv-field">
          <span>${esc(t("Choose a password"))}</span>
          <input class="input" name="password" type="password" autocomplete="new-password" required dir="ltr">
          <small>${esc(t("At least 6 characters. You can change it later."))}</small>
        </label>
        <div class="inv-msg" data-slot="msg" role="alert"></div>
        <button type="submit" class="btn btn-primary inv-go">${esc(t("Sign up"))}</button>
        <p class="po-terms">${esc(t("Nothing is paid here. {store} invoices you the way they always do.", { store }))}</p>
        <a class="po-terms" href="#/" data-a="signin">${esc(t("Already have an account? Sign in"))}</a>
      </form>
    </article>`;
  outlet.prepend(langBar(rerender));
  wireKindPicker(outlet);
  outlet.querySelector('[data-a="signin"]').addEventListener("click", (e) => { e.preventDefault(); goTo("#/"); });

  const form = outlet.querySelector("form");
  const msg = outlet.querySelector('[data-slot="msg"]');
  const go = outlet.querySelector(".inv-go");
  const f = (n) => form.querySelector(`[name="${n}"]`);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const shop = f("shop").value.trim();
    const person = f("person").value.trim();
    const sells = f("sells").value.trim();
    const phone = f("phone").value.trim();
    const kind = pickedKind(form);
    const username = f("username").value.trim();
    const password = f("password").value;

    if (!shop) { msg.textContent = t("Please give your company or shop name."); f("shop").focus(); return; }
    if (!phone) { msg.textContent = t("Please give a phone number we can reach you on."); f("phone").focus(); return; }
    if (!kind) { msg.textContent = t("Please choose trader or regular customer."); form.querySelector("[data-kind-pick] input")?.focus(); return; }
    if (username.length < 3) { msg.textContent = t("Your username needs at least 3 characters."); f("username").focus(); return; }
    if (password.length < 6) { msg.textContent = t("Your password needs at least 6 characters."); f("password").focus(); return; }

    go.disabled = true;
    go.textContent = t("Signing you up…");
    msg.textContent = "";

    const res = await redeemShareLink(token, {
      phone, name: person, shopName: shop, username, password,
      answers: { ...(sells ? { sells } : {}), buyer_kind: kind },
    });
    if (!res.ok) {
      // The server's own words — it knows a taken username, a used link.
      msg.textContent = res.error;
      go.disabled = false;
      go.textContent = t("Sign up");
      return;
    }
    if (res.outcome === "requested") { goTo("#/waiting"); return; }
    renderInside(outlet, res, store);
  });
}

/** Joined, or already a customer: say so, then open the store. */
function renderInside(outlet, res, store) {
  const already = res.outcome === "already";
  outlet.innerHTML = `
    <div class="po-empty">
      <div class="po-empty-icon">${already ? "👋" : "🎉"}</div>
      <h1>${esc(t(already ? "You already shop here" : "You're in"))}</h1>
      <p>${esc(t(already ? "{store} is already in your account." : "{store} is in your account. Open it and start ordering.", { store: res.wholesalerName ? iso(res.wholesalerName) : store }))}</p>
      <button class="btn btn-primary" data-a="open" style="margin-top:14px;min-height:44px;">${esc(t("Open the store"))}</button>
    </div>`;
  outlet.querySelector('[data-a="open"]').addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    const r = res.wid ? await enterStore(res.wid) : { ok: false };
    goTo(r.ok ? "#/buyer" : "#/");
  });
}

// ===================================================== /s/:token/products
export async function storePreviewView(outlet, params) {
  const token = params?.token;
  outlet.className = "po-page";
  applyDir(outlet);
  outlet.innerHTML = `<div class="po-loading">${esc(t("Loading…"))}</div>`;
  const rerender = () => storePreviewView(outlet, params);
  // Desk #942: their products are their storefront — every colour to swipe through. The bare list below stays for a store
  // whose storefronts are all switched off or private.
  const slug = await storefrontForSignup(token).catch(() => null);
  if (slug && (await storefrontFacts(slug).catch(() => null))?.showBeforeApproval) {
    window.location.replace(`#/shop/${encodeURIComponent(slug)}`);
    return;
  }
  const [facts, items] = await Promise.all([storeLinkFacts(token), storePreview(token)]);
  const store = iso(facts?.wholesalerName || "OGGI");

  const card = (p) => `
    <article class="preview-card">
      <div class="preview-img">${p.imageUrl
        ? `<img src="${esc(pic(p.imageUrl, "tile"))}" alt="${esc(p.name)}" loading="lazy">`
        : `<span class="preview-ph" aria-hidden="true">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</span>`}</div>
      <div class="preview-body">
        <strong>${esc(p.name)}</strong>
        <small>${esc(p.category || "")}${p.colours > 1 ? ` · ${esc(t("{n} colours", { n: p.colours }))}` : p.colours === 1 ? ` · ${esc(t("1 colour"))}` : ""}</small>
      </div>
    </article>`;

  outlet.innerHTML = `
    <header class="preview-head">
      <h1>${esc(t("{store} — products", { store }))}</h1>
      <p class="po-sub">🔒 ${esc(t("Prices show once {store} lets you in.", { store }))}</p>
    </header>
    ${items.length
      ? `<div class="preview-grid">${items.map(card).join("")}</div>`
      : `<div class="po-empty"><p>${esc(t("No products to show yet."))}</p></div>`}
    <div class="preview-cta">
      <a class="btn btn-primary" href="#/s/${esc(token)}">${esc(t("Sign up to order"))}</a>
    </div>`;
  outlet.prepend(langBar(rerender));
}

// ================================================================ /waiting
export async function waitingView(outlet) {
  outlet.className = "po-page";
  applyDir(outlet);
  outlet.innerHTML = `<div class="po-loading">${esc(t("Loading…"))}</div>`;
  const rerender = () => waitingView(outlet);

  // Let in since they last looked? Then the waiting is over.
  const stores = await listStores();
  if (stores.length === 1) {
    outlet.innerHTML = `<div class="po-empty"><div class="po-empty-icon">✅</div><h1>${esc(t("Approved — opening the store…"))}</h1></div>`;
    const r = await enterStore(stores[0].wid);
    goTo(r.ok ? "#/buyer" : "#/");
    return;
  }
  if (stores.length > 1) { goTo("#/"); return; }   // the sign-in screen asks which store

  const w = await sessionWaiting();
  if (!w.signedIn) {
    outlet.innerHTML = `
      <div class="po-empty">
        <div class="po-empty-icon">📱</div>
        <h1>${esc(t("Waiting for approval"))}</h1>
        <p>${esc(t("Sign in with your phone number to see where your request stands."))}</p>
        <button class="btn btn-primary" data-a="signin" style="margin-top:14px;min-height:44px;">${esc(t("Go to sign in"))}</button>
      </div>`;
    outlet.querySelector('[data-a="signin"]').addEventListener("click", () => goTo("#/"));
    outlet.prepend(langBar(rerender));
    return;
  }

  const row = (r) => {
    if (r.status === "rejected") {
      return `
        <section class="wait-card is-no">
          <div class="wait-icon">✋</div>
          <h2>${esc(t("Not approved"))}</h2>
          <p>${esc(t("{store} did not approve this request.", { store: iso(r.wholesalerName) }))}</p>
          ${r.reason ? `<p class="wait-small">${esc(t("Reason: {reason}", { reason: r.reason }))}</p>` : ""}
        </section>`;
    }
    const late = r.slaHours && r.hoursWaiting > r.slaHours;
    return `
      <section class="wait-card">
        <div class="wait-icon wait-pulse">⏳</div>
        <h2>${esc(t("Waiting for approval"))}</h2>
        <p><strong><bdi>${esc(r.wholesalerName)}</bdi></strong></p>
        <p>${esc(t("You're signed up. {store} will check your details and let you in.", { store: iso(r.wholesalerName) }))}</p>
        ${r.slaHours ? `<p class="wait-small">${esc(late
          ? t("It has been longer than usual. Send them a message on WhatsApp.")
          : t("They usually answer within {time}.", { time: humanWait(r.slaHours) }))}</p>` : ""}
        <p class="wait-small">${esc(t("You will see their goods and prices here as soon as they say yes."))}</p>
        ${r.showBeforeApproval && r.storeToken
          ? `<a class="btn btn-secondary" href="#/s/${esc(r.storeToken)}/products" style="min-height:44px;">👀 ${esc(t("See their products first"))}</a>` : ""}
      </section>`;
  };

  outlet.innerHTML = `
    <div class="wait-wrap">
      ${w.rows.length ? w.rows.map(row).join("") : `
        <section class="wait-card">
          <div class="wait-icon">⏳</div>
          <h2>${esc(t("Waiting for approval"))}</h2>
          <p>${esc(t("You will see their goods and prices here as soon as they say yes."))}</p>
        </section>`}
      <div class="wait-actions">
        <button class="btn btn-primary" data-a="again" style="min-height:44px;">${esc(t("Check again"))}</button>
        <button class="btn btn-ghost" data-a="out" style="min-height:44px;">${esc(t("Sign out"))}</button>
      </div>
    </div>`;
  outlet.querySelector('[data-a="again"]').addEventListener("click", rerender);
  outlet.querySelector('[data-a="out"]').addEventListener("click", async () => {
    try { await marketplaceLogout(); } catch { /* signed out locally anyway */ }
    goTo("#/");
  });
  outlet.prepend(langBar(rerender));
}

// ========================================================== /buyer/account
export async function myAccountView(outlet) {
  const session = devAuth.getSession();
  outlet.innerHTML = "";
  const page = document.createElement("div");
  page.className = "acct-page";
  applyDir(page);
  outlet.appendChild(page);
  const rerender = () => myAccountView(outlet);

  page.innerHTML = `<div style="padding:16px;">${esc(t("Loading…"))}</div>`;
  const acc = await getBuyerAccount(session?.accountId);
  if (!acc) {
    page.innerHTML = `<div class="empty-state card"><h4>${esc(t("My account"))}</h4><p>${esc(t("Try again"))}</p></div>`;
    return;
  }

  page.innerHTML = `
    <header class="acct-head">
      <div>
        <h1>${esc(t("My account"))}</h1>
        <p>${esc(t("Your username, password and how {store} knows you.", { store: iso(acc.wholesalerName) }))}</p>
      </div>
    </header>
    ${acc.mustChangePassword ? `
      <div class="acct-alert" role="alert">
        <strong>${esc(t("Please choose your own password"))}</strong>
        <span>${esc(t("You are using a password someone else set for you. Choose your own now."))}</span>
      </div>` : ""}
    <form class="card acct-form" novalidate>
      <div class="acct-facts">
        <div><small>${esc(t("Shop"))}</small><strong>${esc(acc.shopName)}</strong></div>
        <div><small>${esc(t("Username"))}</small><strong dir="ltr">${esc(acc.username)}</strong></div>
      </div>
      ${kindPickerHtml(acc.buyerKind)}
      <label class="inv-field">
        <span>${esc(t("New username"))}</span>
        <input class="input" name="new_username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="${esc(t("Leave empty to keep it"))}" dir="ltr">
      </label>
      <label class="inv-field">
        <span>${esc(t("New password"))}</span>
        <input class="input" name="new_password" type="password" autocomplete="new-password" placeholder="${esc(t("Leave empty to keep it"))}" dir="ltr">
        <small>${esc(t("At least 6 characters. You can change it later."))}</small>
      </label>
      <label class="inv-field">
        <span>${esc(t("Current password"))}</span>
        <input class="input" name="current_password" type="password" autocomplete="current-password" required dir="ltr">
        <small>${esc(t("Needed to save any change."))}</small>
      </label>
      <div class="inv-msg" data-slot="msg" role="alert"></div>
      <button type="submit" class="btn btn-primary" style="min-height:48px;">${esc(t("Save"))}</button>
      <div class="acct-lang"><span>${esc(t("Language"))}</span></div>
    </form>`;
  page.querySelector(".acct-lang").appendChild(langToggle(rerender));
  wireKindPicker(page);

  const form = page.querySelector("form");
  const msg = page.querySelector('[data-slot="msg"]');
  const btn = form.querySelector('button[type="submit"]');
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const current = form.querySelector('[name="current_password"]').value;
    const newUsername = form.querySelector('[name="new_username"]').value.trim();
    const newPassword = form.querySelector('[name="new_password"]').value;
    const kind = pickedKind(form);
    if (!current) { msg.textContent = t("Enter your current password."); return; }
    if (newPassword && newPassword.length < 6) { msg.textContent = t("Your password needs at least 6 characters."); return; }
    btn.disabled = true; btn.textContent = t("Saving…");
    const r = await updateBuyerAccount(session.accountId, {
      currentPassword: current, newUsername, newPassword,
      buyerKind: kind && kind !== acc.buyerKind ? kind : null,
    });
    btn.disabled = false; btn.textContent = t("Save");
    if (!r.ok) { msg.textContent = t(r.error || "Try again"); return; }
    msg.textContent = t(r.msg || "Saved.");
    msg.classList.add("is-ok");
    setTimeout(rerender, 900);
  });
}

/** After a buyer signs in: a password someone else set must be replaced first.
 *  must_change_password was written since migration 060 and read by nothing. */
export async function enforcePasswordChoice(session) {
  if (!session || session.role !== "buyer" || !session.accountId) return;
  const acc = await getBuyerAccount(session.accountId);
  if (acc?.mustChangePassword && !/^#\/buyer\/account/.test(window.location.hash)) {
    window.location.hash = "#/buyer/account";
  }
}

// ===================================================== the wholesaler's side

/** "Who can sign up to your store" — Settings (full) and Clients (compact). */
export function renderStoreAccessCard({ compact = false } = {}) {
  const card = document.createElement("section");
  card.className = "card store-access-card no-print";
  card.setAttribute("data-store-access", "");
  card.innerHTML = `<div style="padding:4px 0;color:var(--text-tertiary);font-size:13px;">Loading…</div>`;

  const paint = (s) => {
    if (!s) {
      card.innerHTML = `<div style="font-size:13px;color:var(--text-secondary);">Could not load who can sign up. <button type="button" class="btn btn-ghost btn-sm" data-a="retry">Try again</button></div>`;
      card.querySelector('[data-a="retry"]').addEventListener("click", async () => paint(await getStoreAccess()));
      return;
    }
    const url = s.token ? storeSignupUrl(s.token) : "";
    const session = devAuth.getSession();
    card.innerHTML = `
      <div class="sa-head">
        <strong>Who can sign up to your store</strong>
        <span class="badge ${s.accessMode === "open" ? "badge-success" : "badge-info"}">${s.accessMode === "open" ? "Open" : "Closed"}</span>
      </div>
      <div class="sa-modes" role="radiogroup" aria-label="Store access">
        <button type="button" role="radio" class="sa-mode${s.accessMode === "closed" ? " is-on" : ""}" aria-checked="${s.accessMode === "closed"}" data-mode="closed">
          <span class="sa-icon">🔒</span>
          <span><strong>Closed</strong><small>Invite and approval only. New shops sign up, then wait until you approve them.</small></span>
        </button>
        <button type="button" role="radio" class="sa-mode${s.accessMode === "open" ? " is-on" : ""}" aria-checked="${s.accessMode === "open"}" data-mode="open">
          <span class="sa-icon">🔓</span>
          <span><strong>Open</strong><small>Anyone with your store link signs up and orders straight away.</small></span>
        </button>
      </div>
      ${compact ? "" : `
      <label class="sa-switch">
        <input type="checkbox" data-a="show"${s.showBeforeApproval ? " checked" : ""}>
        <span><strong>Show products before approval</strong>
          <small>People waiting for approval can see your products and photos — never your prices.</small></span>
      </label>`}
      <div class="sa-link">
        <small>Your store sign-up link</small>
        <input class="input" readonly value="${esc(url)}" data-a="url" dir="ltr">
        <div class="sa-link-actions">
          <button type="button" class="btn btn-primary btn-sm" data-a="copy">Copy link</button>
          <a class="btn btn-secondary btn-sm" href="${esc(url)}" target="_blank" rel="noopener" data-a="open">Open it</a>
          <a class="btn btn-secondary btn-sm" href="${esc(storeSignupWhatsappHref(s.token, session?.wholesalerName || ""))}" target="_blank" rel="noopener">WhatsApp</a>
        </div>
      </div>
      <div class="sa-counts">
        <span>${s.joinedCount} joined through this link</span>
        ${s.waitingCount ? `<a href="#/wholesaler/requests">${s.waitingCount} waiting for you → Review</a>` : `<span>Nobody waiting</span>`}
      </div>`;
    // Recording 164 (21:45–22:06, Desk #826): in Hadi's words — the wholesaler decides between a members-only WEBSITE
    // (nothing shows until approved) and members-only PRICES (everyone sees the goods, prices only for members).
    { const sw = card.querySelector('[data-a="show"]')?.closest("label"); if (sw) { sw.querySelector("strong").textContent = "Members-only prices"; sw.querySelector("small").textContent = "On: everyone with your link sees your goods and photos, only approved members see prices. Off: members-only website — nothing shows until you approve them."; } }

    card.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", async () => {
      const mode = b.getAttribute("data-mode");
      if (mode === s.accessMode) return;
      b.disabled = true;
      const r = await setStoreAccess({ accessMode: mode });
      if (!r.ok) { b.disabled = false; alertLine(card, r.error); return; }
      paint(await getStoreAccess());
      alertLine(card, r.msg, true);
    }));
    card.querySelector('[data-a="show"]')?.addEventListener("change", async (e) => {
      const r = await setStoreAccess({ showBeforeApproval: e.target.checked });
      if (!r.ok) { e.target.checked = !e.target.checked; alertLine(card, r.error); return; }
      alertLine(card, e.target.checked
        ? "On: people waiting can browse your products, without prices."
        : "Off: nobody sees your products until you approve them.", true);
    });
    card.querySelector('[data-a="copy"]').addEventListener("click", async (e) => {
      const input = card.querySelector('[data-a="url"]');
      try { await navigator.clipboard.writeText(input.value); }
      catch { input.select(); try { document.execCommand("copy"); } catch { /* shown selected */ } }
      e.currentTarget.textContent = "Copied ✓";
    });
  };

  (async () => paint(await getStoreAccess()))();
  return card;
}

function alertLine(card, text, ok = false) {
  let line = card.querySelector(".sa-msg");
  if (!line) { line = document.createElement("div"); line.className = "sa-msg"; card.appendChild(line); }
  line.textContent = text || "";
  line.classList.toggle("is-ok", ok);
}

/** Trader / regular customer on every client row, plus a filter. Rows are
 *  found by data-client-id (one inserted line in clientsView). */
export async function decorateClientKinds(outlet, list, wid) {
  if (!list || !wid) return;
  const kinds = await getClientKinds(wid);
  const label = { trader: "Trader", customer: "Regular customer" };

  const rows = [...list.querySelectorAll("[data-client-id]")];
  rows.forEach((row) => {
    const id = row.getAttribute("data-client-id");
    const kind = kinds.get(id) || "";
    row.setAttribute("data-kind", kind || "none");
    const sel = document.createElement("select");
    sel.className = "input kind-select";
    sel.setAttribute("aria-label", "Trader or regular customer");
    sel.innerHTML = `
      <option value=""${!kind ? " selected" : ""}>Kind: not set</option>
      <option value="trader"${kind === "trader" ? " selected" : ""}>🏬 Trader</option>
      <option value="customer"${kind === "customer" ? " selected" : ""}>🛍️ Regular customer</option>`;
    sel.addEventListener("change", async () => {
      sel.disabled = true;
      const ok = await setClientBuyerKind(id, sel.value || null);
      sel.disabled = false;
      if (ok) row.setAttribute("data-kind", sel.value || "none");
      else sel.value = row.getAttribute("data-kind") === "none" ? "" : row.getAttribute("data-kind");
    });
    const host = row.firstElementChild || row;
    host.appendChild(sel);
  });

  const count = (k) => rows.filter((r) => r.getAttribute("data-kind") === k).length;
  const bar = document.createElement("div");
  bar.className = "kind-filter no-print";
  bar.setAttribute("role", "tablist");
  const tabs = [
    ["all", `All (${rows.length})`],
    ["trader", `Traders (${count("trader")})`],
    ["customer", `Regular customers (${count("customer")})`],
    ["none", `Not set (${count("none")})`],
  ];
  bar.innerHTML = tabs.map(([k, l], i) =>
    `<button type="button" role="tab" class="kind-tab${i === 0 ? " is-on" : ""}" data-k="${k}" aria-selected="${i === 0}">${esc(l)}</button>`).join("");
  bar.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => {
    const k = b.getAttribute("data-k");
    bar.querySelectorAll("[data-k]").forEach((x) => { x.classList.toggle("is-on", x === b); x.setAttribute("aria-selected", String(x === b)); });
    rows.forEach((r) => { r.style.display = k === "all" || r.getAttribute("data-kind") === k ? "" : "none"; });
  }));
  list.parentNode.insertBefore(bar, list);
  void label;
}

/** Bulk invitations: "Upload a CSV or Excel file" next to the paste box.
 *  The file's rows become lines in the SAME box, so everything after that —
 *  the live count, the dedupe, the results list, the CSV of links — is the
 *  code that already works. */
export function mountBulkFileUpload(invitesEl) {
  const box = invitesEl?.querySelector?.('[data-f="bulk"]');
  if (!box || invitesEl.querySelector("[data-bulk-file]")) return;
  const wrap = document.createElement("div");
  wrap.className = "bulk-file";
  wrap.setAttribute("data-bulk-file", "");
  wrap.innerHTML = `
    <label class="btn btn-secondary btn-sm" style="min-height:40px;cursor:pointer;">
      📄 Upload a CSV or Excel file
      <input type="file" accept=".csv,.txt,.tsv,.xlsx,text/csv" hidden>
    </label>
    <span class="bulk-file-msg" style="font-size:12px;color:var(--text-secondary);">Up to 1,000 shops at once — name and phone in the first columns.</span>`;
  box.insertAdjacentElement("afterend", wrap);
  const input = wrap.querySelector("input[type=file]");
  const note = wrap.querySelector(".bulk-file-msg");
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    note.textContent = `Reading ${file.name}…`;
    try {
      const rows = await readSheetFile(file);
      const lines = rows
        .map((cells) => cells.map((c) => String(c ?? "").trim()).filter(Boolean))
        .filter((cells) => cells.length && !/^(shop|name|shop name|company)$/i.test(cells[0]))
        .map((cells) => cells.slice(0, 2).join(", "));
      if (!lines.length) { note.textContent = "No shops found in that file."; return; }
      if (lines.length > 1000) {
        note.textContent = `That file has ${lines.length} shops. Do at most 1,000 at a time — the first 1,000 were added.`;
        lines.length = 1000;
      } else {
        note.textContent = `${lines.length} shops added from ${file.name}. Check them, then press "Invite them all".`;
      }
      box.value = (box.value.trim() ? box.value.trim() + "\n" : "") + lines.join("\n");
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.closest("details")?.setAttribute("open", "");
    } catch (err) {
      note.textContent = err?.message || "Could not read that file. Save it as CSV and try again.";
    } finally {
      input.value = "";
    }
  });
}

/** Sign-in screen, "Don't have an account?": find the store, open its sign-up
 *  page. The old request form stays one tap away (onOld) — nothing removed. */
export function renderStoreSignupFinder(panel, { onOld, onBack } = {}) {
  applyDir(panel);
  panel.innerHTML = `
    <p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px;">${esc(t("Sign up"))} — ${esc(lang() === "ar" ? "أدخل رمز التاجر" : "enter the wholesaler code they gave you")}</p>
    <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">${esc(lang() === "ar" ? "رمز التاجر" : "Wholesaler code")}</label>
    <input class="input" id="su-wid" style="width:100%;margin-bottom:12px;" autocapitalize="none" dir="ltr">
    <button class="btn btn-primary" id="su-go" style="width:100%;margin-bottom:8px;min-height:44px;">${esc(lang() === "ar" ? "متابعة" : "Continue")}</button>
    <button class="btn btn-ghost btn-sm" id="su-old" style="width:100%;margin-bottom:6px;">${esc(lang() === "ar" ? "أرسل طلباً بدون حساب" : "Send a request without making an account")}</button>
    <button class="btn btn-ghost btn-sm" id="su-back" style="width:100%;">${esc(t("Back"))}</button>
    <div id="buyer-status" role="alert" style="font-size:12.5px;margin-top:8px;color:var(--danger,#b42318);"></div>`;
  const statusEl = panel.querySelector("#buyer-status");
  panel.querySelector("#su-old").addEventListener("click", () => onOld && onOld());
  panel.querySelector("#su-back").addEventListener("click", () => onBack && onBack());
  panel.querySelector("#su-go").addEventListener("click", async () => {
    const wid = panel.querySelector("#su-wid").value.trim();
    if (!wid) { statusEl.textContent = lang() === "ar" ? "أدخل رمز التاجر" : "Enter the wholesaler code"; return; }
    const btn = panel.querySelector("#su-go"); btn.disabled = true;
    const r = await storeSignupLink(wid);
    btn.disabled = false;
    if (!r.ok) {
      statusEl.textContent = r.error === "network"
        ? t("We couldn't reach OGGI")
        : (lang() === "ar" ? "لم نجد متجراً بهذا الرمز. تأكد منه مع التاجر." : "No store has that code. Check it with the wholesaler.");
      return;
    }
    goTo(`#/s/${r.token}`);
  });
}

/** Phone sign-in found no store: if they are waiting on one, show where. */
export async function goToWaitingIfPending() {
  const w = await sessionWaiting();
  if (w.signedIn && w.rows.length) { goTo("#/waiting"); return true; }
  return false;
}

// ================================================================== routes

/** Pages that need no session. Asked by js/app.js before the login gate. */
export function isStoreAccessPublicPath(path) {
  return /^\/s\/[^/]+$/.test(path || "")
      || /^\/s\/[^/]+\/products$/.test(path || "")
      || path === "/waiting";
}

export function registerStoreAccessPublicRoutes(router) {
  router.register("/s/:token", (outlet, params) => storeSignupView(outlet, params));
  router.register("/s/:token/products", (outlet, params) => storePreviewView(outlet, params));
  router.register("/waiting", (outlet) => waitingView(outlet));
}

/** Signed-in routes (the buyer's own account page). */
export function registerStoreAccessRoutes(router) {
  router.register("/buyer/account", (outlet) => myAccountView(outlet));
}
