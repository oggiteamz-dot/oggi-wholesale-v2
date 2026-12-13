// OGGI Wholesale v2 — the store checklist: what is still missing before the store app looks right.   13 Dec 2026, Desk #823
//
// One card, three places: the wholesaler's Dashboard, the top of the store builder, and the owner's page for each
// wholesaler (where it has no "fix it" links — the owner can see, the wholesaler fixes). Counts come from
// v2_store_readiness (migration 152); the lines and the score from js/lib/store-layout.js.
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { readinessLines, readinessScore } from "../lib/store-layout.js";
import { storeReadiness } from "../data/store-layout.js";
import "../lib/store-builder-ar.js";

const FIX = {
  products: ["#/wholesaler/products", "Fix in Products"],
  packs: ["#/wholesaler/products", "Set packs in Products"],
  storefronts: ["#/wholesaler/storefronts", "Fix in Storefronts"],
};

function ensureStyles() {
  if (document.getElementById("store-builder-css")) return;
  const l = document.createElement("link");
  l.id = "store-builder-css";
  l.rel = "stylesheet";
  l.href = "css/store-builder.css";
  document.head.appendChild(l);
}

function detailText(line) {
  const d = line.detail || {};
  if (line.key === "order") return d.todo === 1 ? t("1 product still needs its colour order") : d.todo ? t("{n} products still need their colour order", { n: d.todo }) : t("All set");
  if (line.key === "store") return d.have ? t("{n} storefronts", { n: d.have }) : t("None yet");
  if (line.key === "banner") return line.done ? t("Set") : t("Not set yet");
  return t("{have} of {of}", { have: d.have ?? 0, of: d.of ?? 0 });
}

/**
 * @param {{ wid?: string|null, compact?: boolean, owner?: boolean }} opts
 *   wid null = the signed-in wholesaler's own store. owner = no fix links.
 * @returns {Promise<HTMLElement|null>} null when there is nothing to show (not allowed, or no products at all)
 */
export async function renderStoreChecklist({ wid = null, compact = false, owner = false } = {}) {
  ensureStyles();
  const r = await storeReadiness(wid);
  if (!r || !Number(r.products)) return null;
  const lines = readinessLines(r);
  const score = readinessScore(lines);
  const todo = lines.filter((l) => !l.done);
  const el = document.createElement(compact ? "details" : "div");
  el.className = `card sc${compact ? " is-compact" : ""}`;
  el.setAttribute("data-testid", "store-checklist");
  const head = `<span class="sc-ring" style="background: conic-gradient(var(--accent) ${score}%, var(--bg-sunken) 0)"><b>${score}%</b></span>
    <span class="sc-head-text"><strong>${esc(owner ? t("Store app readiness") : t("Your store app checklist"))}</strong>
      <small>${esc(todo.length ? t("{n} things left before the store looks its best", { n: todo.length }) : t("Everything is in place."))}</small></span>`;
  const list = `<ul class="sc-list">${lines.map((l) => `<li class="${l.done ? "is-done" : ""}" data-k="${esc(l.key)}">
      <span class="sc-tick" aria-hidden="true">${l.done ? "✓" : "•"}</span>
      <span class="sc-line"><b>${esc(t(l.label))}</b><small>${esc(detailText(l))}</small></span>
      ${!l.done && !owner && FIX[l.fix] ? `<a class="btn btn-sm" href="${FIX[l.fix][0]}">${esc(t(FIX[l.fix][1]))}</a>` : ""}</li>`).join("")}</ul>`;
  el.innerHTML = compact ? `<summary class="sc-head">${head}</summary>${list}` : `<div class="sc-head">${head}</div>${list}`;
  if (compact && todo.length) el.open = false;
  return el;
}
