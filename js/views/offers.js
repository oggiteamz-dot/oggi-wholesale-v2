// =============================================================================
// OGGI Wholesale v2 — OFFERS                    Desk #937, 18 Dec 2026
// =============================================================================
//   #/wholesaler/offers        every offer, where it stands, + New offer
//   #/wholesaler/offers/:id    its %, its days, the combine switch, its items
//
// An offer used to be "a catalog switched to Offer" (145, Chat 5 of #778).
// Catalogues are gone (174), so the offer has a screen of its own. The rules
// and the price are exactly the ones of 145 — the server's
// v2_effective_unit_price. Nothing here works a price out.
//
// Not a menu entry: the wholesaler menu is at Hadi's nine. Reached from
// Storefronts, where the goods on offer are shown.
// =============================================================================
import { devAuth } from "../lib/dev-auth.js";
import { router } from "../lib/router.js";
import { esc, pageHeader } from "../lib/utils.js";
import { t, applyDir } from "../lib/i18n.js";
import { toast } from "../components/toast.js";
import { emptyState } from "../components/empty-state.js";
import { createProductPicks, ensurePicksCss } from "../components/product-picks.js";
import { listProductsForAdmin } from "../data/products-admin.js";
import {
  listCatalogs, getCatalogProducts, createCatalog, renameCatalog, addProductsToCatalog, removeProductFromCatalog,
  updateCatalogOffer, setProductOfferPct, offerStatus, beirutToday,
} from "../data/catalogs.js";

/** offerStatus() in the person's language: the two lines that carry a number are put together here. */
export function sayOffer(st) { return say(st); }
function say(st) {
  const n = /(\d+) day/.exec(st.text)?.[1];
  if (n && st.state === "upcoming") return t("Starts in {n} days.", { n });
  if (n && st.state === "live") return n === "1" ? t("Live now — ends tomorrow.") : t("Live now — ends in {n} days.", { n });
  return t(st.text);
}
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

async function offersListView(outlet) {
  applyDir(outlet);
  ensurePicksCss();
  outlet.appendChild(pageHeader(t("Offers"), t("A discount on the items you pick, between two dates. Every buyer who can see those items gets it."),
    `<a class="btn" href="#/wholesaler/storefronts">${esc(t("Storefronts"))}</a>`));
  const host = document.createElement("div");
  host.className = "sf-admin-list";
  host.innerHTML = `<div class="skeleton" style="height:120px;border-radius:16px"></div>`;
  outlet.appendChild(host);

  const { ok, rows, error } = await listCatalogs(devAuth.getSession()?.wid);
  host.innerHTML = "";
  if (!ok) { host.appendChild(emptyState({ icon: "⚠️", title: t("Could not load your offers"), body: error })); return; }
  const add = document.createElement("a");
  add.className = "sf-new";
  add.href = "#/wholesaler/offers/new";
  add.setAttribute("data-testid", "offer-new");
  add.innerHTML = `<span aria-hidden="true">＋</span> ${esc(t("New offer"))}`;
  host.appendChild(add);
  for (const o of rows.filter((c) => c.kind === "offer")) {
    const st = offerStatus(o);
    const a = document.createElement("a");
    a.className = "sf-admin-card";
    a.href = `#/wholesaler/offers/${encodeURIComponent(o.id)}`;
    a.style.cssText = "text-decoration:none;color:inherit;";
    a.setAttribute("data-testid", "offer-card");
    a.innerHTML = `<div class="sf-admin-body"><div class="sf-admin-title"><strong><bdi>${esc(o.name)}</bdi></strong>${o.offerPct > 0 ? `<span class="sf-badge is-main" dir="ltr">−${esc(o.offerPct)}%</span>` : ""}</div>
      <p class="sf-admin-meta">${esc(say(st))}</p></div>`;
    host.appendChild(a);
  }
}

/** onDone (Desk #942): opened over the storefront builder — it is told "live" / "upcoming" / … instead of changing the page. */
export async function offerEditView(outlet, params, { onDone = null } = {}) {
  applyDir(outlet);
  ensurePicksCss();
  const wid = devAuth.getSession()?.wid;
  const isNew = params.id === "new";
  const [{ rows }, everything, inside] = await Promise.all([
    listCatalogs(wid), listProductsForAdmin(wid), isNew ? { rows: [] } : getCatalogProducts(params.id),
  ]);
  const offer = isNew ? { id: null, name: "", kind: "offer", active: true, offerPct: 0, startsOn: null, endsOn: null, offerCombine: false }
    : rows.find((c) => c.id === params.id && c.kind === "offer");
  if (!offer) {
    outlet.appendChild(emptyState({ icon: "🏷️", title: t("Offer not found"), body: t("It may have been changed on another phone. Go back to the list.") }));
    return;
  }
  const today = beirutToday();
  outlet.appendChild(pageHeader(isNew ? t("New offer") : offer.name, t("Set the % and the days, then tap the items."),
    onDone ? "" : `<a class="btn" href="#/wholesaler/offers">${esc(t("Back"))}</a>`));

  const form = document.createElement("form");
  form.className = "sf-form";
  form.setAttribute("novalidate", "");
  form.innerHTML = `
    <section class="sf-sec offer-panel">
      <label class="sf-field"><span>${esc(t("Name"))}</span>
        <input class="input" name="name" maxlength="80" value="${esc(offer.name)}" placeholder="${esc(t("Eid offer, Winter clearance…"))}"></label>
      <label class="offer-pct-label">${esc(t("% off every item"))}
        <input class="input" id="offer-pct" type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${offer.offerPct || ""}" placeholder="6"></label>
      <div class="offer-templates" role="group" aria-label="${esc(t("Quick dates"))}">
        <button type="button" data-days="3">${esc(t("3 days"))}</button>
        <button type="button" data-days="7">${esc(t("1 week"))}</button>
        <button type="button" data-days="month">${esc(t("To month end"))}</button>
      </div>
      <div class="offer-row">
        <label>${esc(t("First day"))}<input class="input" id="offer-start" type="date" value="${offer.startsOn || ""}"></label>
        <label>${esc(t("Last day"))}<input class="input" id="offer-end" type="date" value="${offer.endsOn || ""}"></label>
      </div>
      <label class="offer-switch"><input type="checkbox" id="offer-combine"${offer.offerCombine ? " checked" : ""}>
        <div><b>${esc(t("Combine with customer discounts"))}</b><span id="offer-combine-hint"></span></div></label>
      <p class="sf-help">${esc(t("Leave the first day empty to start today, and the last day empty to run until you stop it."))}</p>
      <div class="offer-status" id="offer-status"></div>
    </section>
    <section class="sf-sec">
      <h2 class="sf-h3">${esc(t("Items on offer"))}</h2>
      <p class="sf-help">${esc(t("Tap the items. One of them can have its own %, written under its picture."))}</p>
      <div class="ofr-picks"></div>
    </section>
    <div class="sf-save-bar" style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-primary sf-save" type="submit" data-testid="offer-save" style="flex:1 1 180px">${esc(isNew ? t("Create offer") : t("Save offer"))}</button>
      ${isNew ? "" : `<button class="btn" type="button" data-a="stop">${esc(t("Stop this offer"))}</button>`}
    </div>`;
  outlet.appendChild(form);

  const before = new Map(inside.rows.map((p) => [p.id, p.offerPct ?? null]));
  const own = new Map(before);
  const products = everything.filter((p) => !p.archived || before.has(p.id));
  const picker = createProductPicks({
    products, picked: [...before.keys()],
    extra: (p) => {
      const lab = document.createElement("label");
      lab.className = "ofr-item-pct";
      lab.innerHTML = `<input class="input" type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${own.get(p.id) ?? ""}" placeholder="${esc(t("same %"))}" aria-label="${esc(t("This item's own %"))} — ${esc(p.name)}">%`;
      lab.querySelector("input").addEventListener("input", (e) => own.set(p.id, e.target.value.trim() === "" ? null : Number(e.target.value)));
      return lab;
    },
  });
  form.querySelector(".ofr-picks").appendChild(picker.el);

  const $ = (q) => form.querySelector(q);
  const draft = () => ({ kind: "offer", offerPct: Number($("#offer-pct").value) || 0, startsOn: $("#offer-start").value || null, endsOn: $("#offer-end").value || null, combine: $("#offer-combine").checked });
  const hint = () => {
    const d = draft(), o = d.offerPct || 6;
    // Haj Zahed's own example, so the choice is read, not guessed (145).
    $("#offer-combine-hint").textContent = d.combine
      ? t("On: they add up. A customer with 5% pays {n}% less.", { n: 5 + o })
      : t("Off: the bigger one wins. A customer with 5% pays {n}% less, not {m}%.", { n: Math.max(5, o), m: 5 + o });
    const st = offerStatus({ ...offer, ...d });
    $("#offer-status").textContent = say(st);
    $("#offer-status").classList.toggle("is-off", st.state !== "live");
  };
  ["#offer-pct", "#offer-start", "#offer-end", "#offer-combine"].forEach((q) => $(q).addEventListener("input", hint));
  hint();
  form.querySelectorAll(".offer-templates button").forEach((b) => b.addEventListener("click", () => {
    const from = $("#offer-start").value > today ? $("#offer-start").value : today;
    $("#offer-start").value = from;
    const [y, m] = from.split("-").map(Number);
    $("#offer-end").value = b.dataset.days === "month" ? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : addDays(from, Number(b.dataset.days) - 1);
    hint();
  }));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $('[name="name"]').value.trim(), d = draft(), ids = picker.ids();
    const bad = name.length < 2 ? t("Give it a name — buyers see it next to the price.")
      : !(d.offerPct > 0) && !ids.some((id) => Number(own.get(id)) > 0) ? t("Write the % off first.")
      : !ids.length ? t("Tap at least one item for this offer.") : null;
    if (bad) { toast(bad, { type: "error" }); return; }
    const btn = $(".sf-save");
    btn.disabled = true;
    const fail = (msg) => { btn.disabled = false; toast(msg, { type: "error" }); };
    let id = offer.id;
    if (!id) {
      const made = await createCatalog(wid, { name, kind: "offer" });
      if (!made.ok) return fail(made.error);
      id = offer.id = made.id;
    } else if (name !== offer.name) {
      const r = await renameCatalog(id, name);
      if (!r.ok) return fail(r.error);
    }
    // The items first, the discount last: an offer is never live on half its items.
    const fresh = ids.filter((x) => !before.has(x));
    if (fresh.length) { const r = await addProductsToCatalog(id, fresh); if (!r.ok) return fail(r.error); }
    for (const gone of [...before.keys()].filter((x) => !ids.includes(x))) {
      const r = await removeProductFromCatalog(id, gone); if (!r.ok) return fail(r.error);
    }
    for (const x of ids) {
      if ((own.get(x) ?? null) === (before.get(x) ?? null)) continue;
      const r = await setProductOfferPct(id, x, own.get(x)); if (!r.ok) return fail(r.error);
    }
    const r = await updateCatalogOffer(id, d);
    if (!r.ok) return fail(r.error);
    toast(`${name}: ${say(offerStatus({ ...offer, ...d }))}`, { type: "success" });
    if (onDone) { onDone(offerStatus({ ...offer, ...d }).state); return; }
    router.go("/wholesaler/offers");
  });

  $('[data-a="stop"]')?.addEventListener("click", async () => {
    // Yesterday is its last day: buyers pay normal prices from now, and the offer stays here to run again.
    const last = addDays(today, -1);
    const r = await updateCatalogOffer(offer.id, { kind: "offer", offerPct: offer.offerPct, combine: offer.offerCombine, startsOn: offer.startsOn && offer.startsOn <= last ? offer.startsOn : null, endsOn: last });
    if (!r.ok) { toast(r.error, { type: "error" }); return; }
    toast(t("Stopped. Buyers pay normal prices again."), { type: "success" });
    if (onDone) { onDone("ended"); return; }
    router.go("/wholesaler/offers");
  });
}

export function registerOfferRoutes(r) {
  r.register("/wholesaler/offers", (outlet) => offersListView(outlet));
  r.register("/wholesaler/offers/:id", (outlet, params) => offerEditView(outlet, params));
}
