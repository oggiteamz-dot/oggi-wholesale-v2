// OGGI Wholesale v2 — Quick add: each colour's see-through cut-out.          13 Dec 2026, 00:40, Desk #778
//
// Hadi's video of the Moow app shows every colour as the item itself on a see-through background. When the wholesaler
// gives a colour its photo in Quick add, this makes that cut-out straight away in the browser (js/lib/auto-cutout.js)
// and shows it under the colour, so he sees what buyers will see. Where the photo's background is not plain, it says
// so and offers "Add your own cut-out" (a PNG/WebP he already has). On Create, the cut-outs go up with the product
// and each colour's variants get extra_attrs.cutoutUrl (js/data/quick-product.js applyQuickCutouts).
//
// State: state.colourCuts — Map colour(lower-case) → { status: "working"|"ok"|"own"|"busy"|"empty"|"off", blob, url, from }
//   from = the photo File it was made from, so a new photo makes a new cut-out.
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { makeCutout } from "../lib/auto-cutout.js";
import "../lib/sa-packing-units-ar.js";

const key = (c) => String(c || "").trim().toLowerCase();

export function ensureCutState(state) {
  if (!(state.colourCuts instanceof Map)) state.colourCuts = new Map();
  return state;
}

/** The cut-outs ready to upload: [{ colour, blob }] in the colour order. */
export function readyCutouts(state) {
  ensureCutState(state);
  return (state.colours || []).map((c) => {
    const e = state.colourCuts.get(key(c));
    return e && (e.status === "ok" || e.status === "own") && e.blob ? { colour: String(c).trim(), blob: e.blob } : null;
  }).filter(Boolean);
}

/**
 * Adds the cut-out line under every colour row of the colour cards (qp-colour-builder.js), and starts the automatic
 * cut-out for any colour whose photo is new. Called after each paint of the cards.
 */
export function decorateCuts(host, state, repaint) {
  if (!host) return;
  ensureCutState(state);
  const list = state.colours || [];
  const photos = state.colourPhotos instanceof Map ? state.colourPhotos : new Map();

  // start the automatic cut-out for a photo that has none yet
  list.forEach((c) => {
    const k = key(c);
    const f = photos.get(k);
    const e = state.colourCuts.get(k);
    if (!f) { if (e && e.status !== "own") state.colourCuts.delete(k); return; }
    if (e && (e.from === f || e.status === "own")) return;
    state.colourCuts.set(k, { status: "working", from: f });
    makeCutout(f).then((r) => {
      const now = state.colourCuts.get(k);
      if (!now || now.from !== f) return;           // the photo changed meanwhile
      state.colourCuts.set(k, r.ok ? { status: "ok", from: f, blob: r.blob, url: r.url } : { status: r.reason === "busy" ? "busy" : "empty", from: f });
      if (host.isConnected) repaint();
    }).catch(() => { state.colourCuts.set(k, { status: "empty", from: f }); if (host.isConnected) repaint(); });
  });

  let target = null;
  const own = document.createElement("input");
  own.type = "file"; own.accept = "image/png,image/webp"; own.hidden = true; own.className = "qpc-cutfile";
  host.appendChild(own);
  own.addEventListener("change", () => {
    const f = own.files && own.files[0];
    own.value = "";
    if (!f || !target) return;
    state.colourCuts.set(key(target), { status: "own", from: photos.get(key(target)) || null, blob: f, url: URL.createObjectURL(f) });
    repaint();
  });

  host.querySelectorAll(".qpc-row").forEach((row) => {
    const c = list[Number(row.dataset.i)];
    if (c == null) return;
    const k = key(c);
    const e = state.colourCuts.get(k);
    const line = document.createElement("div");
    line.className = "qpc-cut";
    line.setAttribute("data-testid", "qpc-cut");
    if (e && (e.status === "ok" || e.status === "own")) {
      line.classList.add("is-ok");
      line.innerHTML = `<img src="${esc(pic(e.url, "thumb"))}" alt="${esc(t("Cut-out for {colour}", { colour: c }))}">
        <span><b>${esc(t("Cut-out"))}</b><small>${esc(e.status === "ok" ? t("Made from the photo — check it looks clean.") : t("Cut-out"))}</small></span>
        <button type="button" class="qpc-mv is-x" data-cutx aria-label="${esc(t("Remove cut-out"))}">✕</button>`;
    } else if (e && e.status === "working") {
      line.innerHTML = `<span class="qpc-cut-wait" aria-hidden="true"></span><small>${esc(t("Cut-out"))}…</small>`;
    } else if (e && (e.status === "busy" || e.status === "empty" || e.status === "off")) {
      const why = e.status === "empty" ? t("The item could not be told apart from its background. Add your own cut-out, or leave the photo.")
        : e.status === "off" ? t("No cut-out: buyers see the photo.")
        : t("Plain background needed for an automatic cut-out. Add your own, or leave the photo.");
      line.innerHTML = `<small>${esc(why)}</small>
        <button type="button" class="qpc-cut-own" data-cutown>${esc(t("Add your own cut-out"))}</button>`;
    } else {
      return;                                          // no photo yet: nothing to say
    }
    row.appendChild(line);
    line.querySelector("[data-cutx]")?.addEventListener("click", () => {
      state.colourCuts.set(k, { status: "off", from: photos.get(k) || null });
      repaint();
    });
    line.querySelector("[data-cutown]")?.addEventListener("click", () => { target = c; own.click(); });
  });
}
