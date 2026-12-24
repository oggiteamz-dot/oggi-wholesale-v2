// Estalon — companies (Desk #1079, Dec 24 2026, migration 195)
//
// Before anything else, everyone picks the company they work in. Each company has its own mood boards, categories and batches; "All companies"
// shows every batch together. The main client (Khalil, Haj Zahed) adds as many companies as he wants; the people under him only pick.
// The choice lives in this tab and goes along with every request (app.js: HEADER). It is never stored on the login, so two phones on one login
// can work in two companies at the same time.

import { picBg } from "/estalon/pics.js";

let X = null;
export function initCompanies(helpers) { X = helpers; }
const ICON = {
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  updown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10l4-4 4 4M8 14l4 4 4-4"/></svg>',
};
const letters = (name) => { const w = String(name || "?").trim().split(/\s+/); return (w.length > 1 ? [...w[0]][0] + [...w[1]][0] : [...w[0]].slice(0, 2).join("")).toUpperCase(); };

// the picture of a company: its last images, or its letters while it has none
export function art(c, cls = "") {
  const { h } = X, pics = (c.covers || []).slice(0, 4);
  return pics.length ? h("span", { class: `co-art n${pics.length} ${cls}` }, pics.map((u) => picBg(h("i"), u, 240))) : h("span", { class: `co-art txt ${cls}` }, letters(c.name));
}
export const line = (c) => [c.review ? `${c.review} to review` : "", c.batches ? `${c.batches} batch${c.batches === 1 ? "" : "es"}` : "No batches yet"].filter(Boolean).join(" · ");

// the name at the top of the home screen; tap it to change company
export function chip() {
  const { h } = X, name = X.current() === "all" ? "All companies" : X.store();
  if (!X.canSwitch()) return h("span", { class: "t-small co-name" }, name);
  return h("button", { class: "co-chip", "aria-label": `Company: ${name}. Change company`, onclick: () => (location.hash = "#/companies") }, h("span", { class: "co-name" }, name), h("i", { html: ICON.updown }));
}

function row(c, on, go) {
  const { h } = X;
  return h("button", { class: `co-row ${on ? "on" : ""}`, "aria-current": on ? "true" : null, onclick: go }, art(c),
    h("span", { class: "grow" }, h("span", { class: "t-head" }, c.name), h("span", { class: `t-small ${c.review ? "hot" : ""}` }, line(c))), h("i", { class: "co-go", html: ICON.chev }));
}

// ---- "Which company?": the first screen after signing in, and the page behind the name at the top
export function renderCompanies() {
  const { h, I } = X, list = X.companies(), now = X.current(), all = list.reduce((a, c) => ({ review: a.review + c.review, batches: a.batches + c.batches }), { review: 0, batches: 0 });
  X.mount(
    h("div", { class: "bar" }, now ? h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => (location.hash = "#/") }) : null,
      h("div", { class: "wordmark grow" }, h("i"), "Estalon"), h("button", { class: "icon-btn", "aria-label": "Sign out", html: I.out, onclick: X.signOut })),
    h("div", { class: "page co-page" },
      h("h1", { class: "t-display" }, "Which company?"),
      h("div", { class: "co-list" }, list.map((c) => row(c, now === c.wid, () => X.pick(c.wid)))),
      list.length > 1 ? h("div", { class: "co-list" }, row({ name: "All companies", covers: list.map((c) => c.covers?.[0]).filter(Boolean), ...all }, now === "all", () => X.pick("all"))) : null,
      X.admin() ? h("button", { class: "co-add", onclick: addSheet }, h("span", { class: "co-art txt plus", html: I.plus }), h("span", { class: "t-head" }, "Add a company")) : null));
}

// ---- which company is this new batch for? (from "All companies")
export function askCompany(title, then) {
  const { h } = X;
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet tall", role: "dialog", "aria-label": title }, h("div", { class: "grab" }), h("div", { class: "t-title", style: { marginBottom: "14px" } }, title),
      h("div", { class: "co-list" }, X.companies().map((c) => row(c, false, () => { scrim.remove(); then(c.wid); })))));
  document.body.append(scrim);
}

// ---- a new company (main client only; the server checks it too)
const WHY = { no_name: "Type the company's name.", name_taken: "You already have a company with that name.", not_admin: "Only the main client can add a company.", too_many_today: "That's the most new companies for one day." };
function addSheet() {
  const { h } = X;
  const inp = h("input", { class: "field", maxlength: 40, placeholder: "Company name", "aria-label": "Company name", autocomplete: "off", enterkeyhint: "done", oninput: () => { err.textContent = ""; }, onkeydown: (e) => { if (e.key === "Enter") go(); } });
  const err = h("div", { class: "err-line", role: "alert" }), btn = h("button", { class: "btn primary wide", type: "button", onclick: () => go() }, "Add company");
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Add a company" }, h("div", { class: "grab" }), h("div", { class: "t-title" }, "Add a company"),
      h("div", { class: "t-body", style: { color: "var(--ink-2)", margin: "6px 0 14px" } }, "It gets its own mood boards and batches. Everyone in your team can pick it."),
      inp, err, h("div", { class: "btns" }, btn, h("button", { class: "btn ghost wide", type: "button", onclick: () => scrim.remove() }, "Cancel"))));
  let busy = false;
  async function go() {
    if (busy) return;
    const name = inp.value.trim();
    if (name.length < 2) { err.textContent = WHY.no_name; inp.focus(); return; }
    busy = true; err.textContent = ""; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
    let bad = null, data = null;
    try { ({ data, error: bad } = await X.sb.rpc("v2_estalon_company_add", { p_name: name })); } catch (e) { bad = e; }
    if (bad) {
      const m = String(bad.message || bad), k = Object.keys(WHY).find((x) => m.includes(x));
      busy = false; btn.disabled = false; btn.textContent = "Add company";
      err.textContent = k ? WHY[k] : /fetch|network|Failed/i.test(m) ? "No connection. Try again." : "Couldn't add it. Try again.";
      return;
    }
    await X.reload(data).catch(() => {});
    scrim.remove();
    X.pick(data.wid);
    X.toast(`${data.name} is ready`);
  }
  document.body.append(scrim);
  setTimeout(() => inp.focus(), 60);
}
