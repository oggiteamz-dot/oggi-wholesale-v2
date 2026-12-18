// OGGI Wholesale v2 — a list you can search, with "create new" always at the bottom.        18 Dec 2026, Desk #942
//
// Hadi, on the Honor Fold with his dad: the category is "a dropdown of that client's own categories"; typing filters it
// letter by letter; "Create new category" is always the last row, even when categories exist. The supplier works the
// same way. One component for both, and for Quick add, so they cannot drift apart.
//
// The caller keeps the value. This only shows a list and says what was chosen.
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";

const key = (s) => String(s ?? "").trim().toLowerCase();
let uid = 0;

/** What the list shows for a typed text: names that start with it first, then names that contain it. Pure. */
export function filterOptions(options, typed) {
  const q = key(typed);
  const list = (options || []).filter((o) => key(o?.label));
  if (!q) return list;
  const starts = [], has = [];
  for (const o of list) {
    const l = key(o.label);
    if (l.startsWith(q) || l.split(/\s+/).some((w) => w.startsWith(q))) starts.push(o);
    else if (l.includes(q)) has.push(o);
  }
  return [...starts, ...has];
}

export function ensureSearchPickCss() {
  if (document.getElementById("search-pick-css")) return;
  const l = document.createElement("link");
  l.id = "search-pick-css"; l.rel = "stylesheet"; l.href = "css/search-pick.css";
  document.head.appendChild(l);
}

/**
 * @param {object} o
 * @param {HTMLInputElement} [o.input]  an input already on the page to turn into the list (it keeps its id)
 * @param {string}  [o.value]           what it says at the start
 * @param {Array}   o.options           [{ value, label, sub? }]
 * @param {string}  o.createLabel       the last row, e.g. "Create new category"
 * @param {boolean} [o.freeText]        true: what is typed is itself the value (a category). false: only a row counts
 *                                      (a supplier) and leaving the box puts the chosen name back
 * @param {string}  [o.clearLabel]      a first row that empties it, e.g. "No supplier"
 * @param {(opt) => void} o.onPick      opt = the option, or null when cleared
 * @param {(typed) => void} o.onCreate  the last row was tapped, with what was typed ("" when nothing was)
 */
export function createSearchPick({ input = null, value = "", options = [], createLabel, freeText = false, clearLabel = "", placeholder = "", ariaLabel = "", onPick = () => {}, onCreate = () => {} }) {
  ensureSearchPickCss();
  const listId = `sp-${++uid}`;
  const el = document.createElement("div");
  el.className = "sp";
  const box = input || document.createElement("input");
  if (!input) box.className = "input";
  if (placeholder) box.placeholder = placeholder;
  if (ariaLabel) box.setAttribute("aria-label", ariaLabel);
  box.classList.add("sp-in");
  box.type = "text"; box.autocomplete = "off"; box.spellcheck = false;
  box.setAttribute("role", "combobox"); box.setAttribute("aria-autocomplete", "list");
  box.setAttribute("aria-expanded", "false"); box.setAttribute("aria-controls", listId);
  if (input?.parentNode) input.replaceWith(el);
  el.appendChild(box);
  const arrow = document.createElement("button");
  arrow.type = "button"; arrow.className = "sp-arrow"; arrow.tabIndex = -1;
  arrow.setAttribute("aria-label", t("Show the list"));
  arrow.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  el.appendChild(arrow);
  const list = document.createElement("div");
  list.className = "sp-list"; list.id = listId; list.hidden = true; list.setAttribute("role", "listbox");
  el.appendChild(list);

  let chosen = value;          // what the box goes back to when freeText is off
  if (value) box.value = value;
  let typed = false;           // nothing typed since it opened: show everything, whatever is in the box
  let at = -1;
  const rows = () => [...list.querySelectorAll(".sp-row")];
  const mark = (i) => { at = i; rows().forEach((r, k) => r.classList.toggle("is-at", k === i)); rows()[i]?.scrollIntoView({ block: "nearest" }); };

  function paint() {
    const q = typed ? box.value.trim() : "";
    const hits = filterOptions(options, q);
    const exact = hits.some((o) => key(o.label) === key(q));
    list.innerHTML = `<div class="sp-scroll">${clearLabel && !q ? `<button type="button" class="sp-row is-clear" role="option" data-clear>${esc(clearLabel)}</button>` : ""}${hits.map((o) =>
      `<button type="button" class="sp-row${key(o.label) === key(chosen) ? " is-on" : ""}" role="option" data-i="${options.indexOf(o)}"><span dir="auto">${esc(o.label)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</button>`).join("")}${
      !hits.length ? `<p class="sp-none">${esc(q ? t("Nothing called “{q}” yet.", { q }) : t("Nothing here yet."))}</p>` : ""}</div>
      <button type="button" class="sp-row sp-new" role="option" data-new data-testid="sp-create">＋ ${esc(createLabel)}${q && !exact ? ` <b dir="auto">“${esc(q)}”</b>` : ""}</button>`;
    at = -1;
    // pointerdown, not click: the box loses its focus first, and the list would be gone before the click arrived
    list.querySelectorAll(".sp-row").forEach((r) => {
      r.addEventListener("pointerdown", (e) => e.preventDefault());
      r.addEventListener("click", () => {
        if (r.dataset.new != null) return create(typed ? box.value.trim() : "");
        if (r.dataset.clear != null) { set(""); close(); onPick(null); return; }
        pick(options[Number(r.dataset.i)]);
      });
    });
  }
  function open() {
    if (!list.hidden) return;
    typed = false; list.hidden = false; box.setAttribute("aria-expanded", "true"); el.classList.add("is-open"); paint();
    requestAnimationFrame(() => { if (!list.hidden) list.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); });
  }
  function close() { list.hidden = true; box.setAttribute("aria-expanded", "false"); el.classList.remove("is-open"); }
  function set(v) { chosen = v; box.value = v; }
  function pick(o) { if (!o) return; set(o.label); close(); onPick(o); }
  function create(text) { if (freeText && text) set(text); close(); onCreate(text); }

  box.addEventListener("focus", open);
  box.addEventListener("click", open);
  box.addEventListener("input", () => { if (list.hidden) { list.hidden = false; el.classList.add("is-open"); box.setAttribute("aria-expanded", "true"); } typed = true; paint(); });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.hidden) { open(); return; } const n = rows().length; mark((at + (e.key === "ArrowDown" ? 1 : -1) + n) % n); return; }
    if (e.key === "Enter") {
      e.preventDefault();
      if (list.hidden) return;
      if (at >= 0) { rows()[at].click(); return; }
      const q = box.value.trim(), hit = options.find((o) => key(o.label) === key(q));
      if (hit) pick(hit); else if (typed && q) create(q);
    }
  });
  box.addEventListener("blur", () => setTimeout(() => {
    if (el.contains(document.activeElement)) return;
    if (!list.hidden) close();
    const q = box.value.trim(), hit = options.find((o) => key(o.label) === key(q));
    if (hit && q) { if (key(hit.label) !== key(chosen) || box.value !== hit.label) { set(hit.label); onPick(hit); } return; }
    if (freeText) { if (q !== chosen) { set(q); if (q) onCreate(q); else onPick(null); } return; }
    box.value = chosen;      // half a supplier's name is not a supplier
  }, 120));
  arrow.addEventListener("pointerdown", (e) => e.preventDefault());
  arrow.addEventListener("click", () => { if (list.hidden) { box.focus(); open(); } else close(); });

  return { el, input: box, set, close, setOptions: (o) => { options = o || []; if (!list.hidden) paint(); } };
}
