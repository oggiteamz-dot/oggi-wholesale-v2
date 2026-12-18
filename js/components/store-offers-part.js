// OGGI Wholesale v2 — create and run an offer from inside the storefront builder.        18 Dec 2026, Desk #942
//
// Hadi: "There's no way to create an offer inside the storefront — tapping The offer banner must open a place where he can
// create and run an offer." The offers themselves, their screen and their prices are js/views/offers.js (Desk #937). This
// is the door to it from the builder: the offers he has, each with where it stands, and "Create an offer". It opens OVER
// the builder, so nothing typed in the builder is lost, and a live offer switches its banner on.
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import "../lib/store-visitor-ar.js";   // Desk #942
import { listCatalogs, offerStatus } from "../data/catalogs.js";
import { openModal, closeModal } from "../lib/modal-stack.js";

export function offersPart({ wid, onLive = () => {} }) {
  const el = document.createElement("div");
  el.className = "sb-offers";
  el.setAttribute("data-testid", "sb-offers");
  let offers = [];

  async function paint() {
    const { rows } = await listCatalogs(wid).catch(() => ({ rows: [] }));
    const { sayOffer } = await import("../views/offers.js");
    offers = (rows || []).filter((c) => c.kind === "offer");
    const live = offers.filter((o) => ["live", "upcoming"].includes(offerStatus(o).state));
    const shown = live.length ? live : offers.slice(0, 2);
    el.innerHTML = shown.map((o) => `<button type="button" class="sb-offer${offerStatus(o).state === "live" ? "" : " is-off"}" data-id="${esc(o.id)}">
        <b dir="ltr">${o.offerPct > 0 ? `−${esc(o.offerPct)}%` : "%"}</b><span><bdi>${esc(o.name)}</bdi><small>${esc(sayOffer(offerStatus(o)))}</small></span></button>`).join("")
      + `<button type="button" class="btn btn-primary" data-new data-testid="sb-offer-new">🏷️ ${esc(t("Create an offer"))}</button>`;
    el.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => openOne(b.dataset.id)));
    el.querySelector("[data-new]").addEventListener("click", () => openOne("new"));
  }

  async function openOne(id) {
    const { offerEditView } = await import("../views/offers.js");
    const back = document.createElement("div");
    back.className = "ofr-sheet";
    back.setAttribute("role", "dialog"); back.setAttribute("aria-modal", "true");
    const box = document.createElement("div");
    box.className = "ofr-sheet-box";
    box.innerHTML = `<button type="button" class="ofr-sheet-x" aria-label="${esc(t("Close"))}">✕</button>`;
    const host = document.createElement("div");
    box.appendChild(host); back.appendChild(box);
    const close = () => closeModal(back);
    box.querySelector(".ofr-sheet-x").addEventListener("click", close);
    openModal(back, { label: t("Create an offer") });
    await offerEditView(host, { id }, { onDone: async (status) => { close(); await paint(); if (status === "live") onLive(); } });
  }

  paint();
  return { el, /** The row was tapped: his running offer, or a new one. */ open: () => { const live = offers.find((o) => offerStatus(o).state === "live"); openOne(live ? live.id : "new"); } };
}
