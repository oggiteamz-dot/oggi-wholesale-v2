// Estalon console (Desk #1279, Dec 30 2026): Hadi's page to make clients, set limits, manage logins and pause a client.
// He signs in with his Desk name and password. Every action goes through one database function, public.estalon_console (migration 218), which
// checks who is asking each time. Nothing here decides who may do what. A password is shown once, on the screen that made it, and never kept.

const URL_ = "https://olaipgdckbgjediddloj.supabase.co/rest/v1/rpc/", KEY = "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";
const STORE = "estalon-console", APP = `${location.origin}/estalon/`;
const $ = (s) => document.querySelector(s);
let token = null, data = null, find = "", showAll = false, toastT;
try { token = localStorage.getItem(STORE); } catch { /* private window: sign in each time */ }
const keep = (t) => { token = t; try { t ? localStorage.setItem(STORE, t) : localStorage.removeItem(STORE); } catch { /* same */ } };

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style") Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
function icon(d) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  p.setAttribute("d", d); s.append(p); return s;
}
const I = { next: "M9 6l6 6-6 6", back: "M15 5l-7 7 7 7", out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9" };
const num = (n) => Number(n || 0).toLocaleString("en-US"), usd = (n) => "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const many = (n, one) => `${num(n)} ${one}${Number(n) === 1 ? "" : "s"}`;
const day = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
const letters = (s) => { const w = String(s).trim().split(/\s+/); return (w.length > 1 ? [...w[0]][0] + [...w[1]][0] : [...w[0]].slice(0, 2).join("")).toUpperCase(); };
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3200); }

const WHY = {
  name_taken: "There is already a client or company with that name.", username_taken: "That username is taken. Try another.", bad_username: "Use 3 to 30 small letters, numbers or dashes for the username.",
  bad_password: "The password needs at least 8 characters.", bad_limit: "Type the limit as a number, from 0 to 100,000.", no_name: "Type a name first.", not_allowed: "This console is only for Hadi's own Desk login.",
  is_paused: "This client is paused. Resume it first.", last_main: "One main login has to stay. Make another one main first.", has_app: "This client already has Estalon.", no_app: "This client has no Estalon login yet.",
  no_login: "That login is not there any more.", no_client: "That client is not there any more.", not_paused: "This client is not paused.",
};
async function call(fn, body) {
  let r;
  try { r = await fetch(URL_ + fn, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("No connection. Check your internet and try again."); }
  const j = await r.json().catch(() => null);
  if (r.ok) return j;
  const m = String(j?.message || "");
  if (m === "signed_out") { keep(null); data = null; document.querySelectorAll("dialog").forEach((d) => d.remove()); signIn("You were signed out. Sign in again."); throw new Error("signed_out"); }
  throw new Error(WHY[m] || (m.startsWith("other: ") ? m.slice(7) : "That didn't work. Try again."));
}
const ask = (what, p = {}) => call("estalon_console", { p_token: token, p_do: what, p });

const mount = (...x) => { $("#app").replaceChildren(...x.flat().filter(Boolean)); };
const loading = () => mount(h("div", { class: "c-load", "aria-label": "Loading" }, h("span", { class: "spin" })));
const failed = (e, again) => { if (e.message !== "signed_out") mount(h("div", { class: "c-in" }, h("h1", { class: "t-title" }, "Couldn't load"), h("p", { class: "t-body" }, e.message), h("button", { class: "btn primary wide", onclick: again }, "Try again"))); };

// a sheet with a form. send() does the work; an error stays inside the sheet, with everything typed still there
function sheet(title, text, body, label, send, danger) {
  const err = h("div", { class: "c-err", role: "alert" }), go = h("button", { class: "btn primary wide", type: "submit" }, label);
  const d = h("dialog", { class: "c-sheet", "aria-label": title }, h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); if (go.disabled) return;
    go.disabled = true; err.textContent = ""; go.replaceChildren(h("span", { class: "spin" }));
    try { await send(d); if (d.open) d.close(); } catch (x) { if (x.message !== "signed_out") err.textContent = x.message; }
    go.disabled = false; go.textContent = label;
  } }, h("h2", { class: "t-title" }, title), text ? h("p", null, text) : null, body, err, h("div", { class: "c-acts" }, go, h("button", { class: "btn ghost wide", type: "button", onclick: () => d.close() }, "Cancel"))));
  if (danger) go.style.background = "var(--red)";
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
const field = (label, input, hint) => { const id = "f" + Math.random().toString(36).slice(2); input.id = id; return [h("label", { for: id }, label), input, hint ? h("div", { class: "c-hint" }, hint) : null]; };
const text = (p = {}) => h("input", { class: "field", autocomplete: "off", ...p });
function newPass() {      // easy to read out loud: no 0/o, no 1/l
  const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = "";
  while (s.length < 10) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += a[b % 31]; }
  return s;
}
function passField() {
  const i = text({ value: newPass(), autocapitalize: "none", spellcheck: "false", maxlength: 72 });
  i.wrap = h("div", { class: "c-pass" }, i, h("button", { class: "btn ghost", type: "button", onclick: () => { i.value = newPass(); } }, "New one"));
  const [l, , hint] = field("Password", i, "They can change it themselves later.");
  return { input: i, view: [l, i.wrap, hint] };
}
function limitField(value) {
  const i = text({ inputmode: "numeric", maxlength: 7, value: value ?? "", "aria-label": "Items a month" });
  return i;
}
const readNum = (i) => { const v = i.value.replace(/[,\s]/g, ""); if (!/^\d{1,6}$/.test(v) || +v > 100000) throw new Error(WHY.bad_limit); return +v; };
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");

// what the client needs to get in: shown once
function handOver(title, who, username, password) {
  const msg = `Your Estalon account${who ? ` for ${who}` : ""} is ready.\n\nOpen: ${APP}\nUsername: ${username}\nPassword: ${password}`;
  const d = h("dialog", { class: "c-sheet", "aria-label": title }, h("h2", { class: "t-title" }, title), h("p", null, "Send this now. The password is not shown again."), h("div", { class: "c-card" }, msg),
    h("div", { class: "c-acts" },
      h("button", { class: "btn primary wide", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(msg); toast("Copied"); } catch { toast("Couldn't copy. Press and hold the text."); } } }, "Copy message"),
      navigator.share ? h("button", { class: "btn ghost wide", type: "button", onclick: () => navigator.share({ text: msg }).catch(() => {}) }, "Share") : null,
      h("button", { class: "btn ghost wide", type: "button", onclick: () => d.close() }, "Done")));
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
}

// ---------------------------------------------------------------- sign in
function signIn(note) {
  const n = text({ placeholder: "Name", "aria-label": "Name", autocomplete: "username" }), p = text({ type: "password", placeholder: "Password", "aria-label": "Password", autocomplete: "current-password" });
  const err = h("div", { class: "c-err", role: "alert" }, note || ""), b = h("button", { class: "btn primary wide", type: "submit" }, "Sign in");
  mount(h("form", { class: "c-in", onsubmit: async (e) => {
    e.preventDefault(); if (b.disabled) return; b.disabled = true; err.textContent = "";
    try {
      const r = await call("desk_login", { p_name: n.value, p_pass: p.value });
      if (r?.error || !r?.token) throw new Error(r?.error || "That didn't work. Try again.");
      token = r.token;
      try { data = await ask("list"); } catch (x) { call("desk_logout", { p_token: r.token }).catch(() => {}); token = null; throw x; }
      keep(r.token); route();
    } catch (x) { if (x.message !== "signed_out") err.textContent = x.message; }
    b.disabled = false;
  } }, h("div", { class: "wordmark" }, h("i"), "Estalon"), h("h1", { class: "t-display" }, "Console"), h("p", { class: "t-body", style: { color: "var(--ink-2)" } }, "Sign in with your Desk name and password."), n, p, err, b));
}
function signOut() { const t = token; keep(null); data = null; if (t) call("desk_logout", { p_token: t }).catch(() => {}); location.hash = ""; signIn(); }

// ---------------------------------------------------------------- all clients
const share = (c) => (c.cap ? Math.min(100, Math.round((c.used / c.cap) * 100)) : c.used ? 100 : 0);
const level = (c) => (c.held || (c.cap && c.used >= c.cap) ? "full" : c.cap && c.used / c.cap >= 0.9 ? "near" : "");
const bar = (c) => h("div", { class: `c-bar ${level(c)}`, role: "img", "aria-label": `${share(c)}% of the limit used` }, h("i", { style: { width: share(c) + "%" } }));
const go = (c) => { location.hash = "#/" + encodeURIComponent(c.client); };
const started = (r) => (r.started ? `. ${many(r.started, "waiting item")} started` : "");

function clientRow(c) {
  const sub = c.companies.length > 1 ? c.companies.join(", ") : c.companies.length ? many(c.logins, "login") : "No Estalon login yet";
  return h("button", { class: "c-row", onclick: () => go(c) }, h("span", { class: "c-mark", "aria-hidden": "true" }, letters(c.name)),
    h("span", { class: "grow" }, h("span", { class: "t-head", style: { display: "block" } }, c.name, c.paused ? h("span", { class: "c-tag red" }, "Paused") : null), h("span", { class: "t-small", style: { display: "block" } }, sub), c.cap ? bar(c) : null),
    h("span", { class: "c-num" }, c.set ? [num(c.used), h("span", null, ` / ${num(c.cap)}`)] : h("span", null, "No limit set")), icon(I.next));
}
function listView() {
  const all = data.clients, q = find.trim().toLowerCase(), hit = (c) => !q || [c.name, ...c.companies].some((x) => x.toLowerCase().includes(q));
  const live = all.filter((c) => c.set && hit(c)), idle = all.filter((c) => !c.set && hit(c)), need = q ? [] : all.filter((c) => c.set && !c.paused && level(c));
  const sum = (k) => all.reduce((a, c) => a + Number(c[k]), 0), open = showAll || !!q;
  const box = h("div", null,
    need.map((c) => h("div", { class: `c-need ${level(c)}` }, h("div", { class: "grow" }, h("div", { class: "t-head" }, c.name), h("div", { class: "t-small" }, c.held ? `${many(c.held, "item")} waiting, limit reached` : c.used >= c.cap ? `Limit reached: ${num(c.used)} of ${num(c.cap)}` : `${num(c.cap - c.used)} left of ${num(c.cap)}`)),
      h("button", { class: "btn primary", onclick: () => limitSheet(c) }, "Raise limit"))),
    live.length ? h("div", { class: "c-list", style: { marginTop: need.length ? "16px" : "0" } }, live.map(clientRow)) : null,
    idle.length ? [h("div", { class: "c-h" }, h("h2", { class: "t-head" }, "No limit set"), q ? null : h("button", { "aria-expanded": String(open), onclick: () => { showAll = !showAll; listView(); } }, open ? "Hide" : `Show ${idle.length}`)),
      open ? h("div", { class: "c-list" }, idle.map(clientRow)) : h("div", { class: "t-small" }, "Stores that can sign in but can't make images until you give them a limit.")] : null,
    !live.length && !idle.length ? h("div", { class: "t-body", style: { color: "var(--muted)", padding: "24px 0" } }, `No client called "${find.trim()}".`) : null);
  const old = $("#c-box");
  if (old && $("#c-find")) { box.id = "c-box"; old.replaceWith(box); return; }
  box.id = "c-box";
  mount(h("div", { class: "bar" }, h("div", { class: "wordmark grow" }, h("i"), "Estalon"), h("button", { class: "icon-btn", "aria-label": "Sign out", onclick: signOut }, icon(I.out))),
    h("div", { class: "page" },
      h("div", { class: "c-top" }, h("div", null, h("h1", { class: "t-display" }, "Clients"), h("div", { class: "t-small", style: { marginTop: "4px" } }, `${data.month}. Limits start again on ${data.renews}.`)), h("button", { class: "btn primary", onclick: () => newClient() }, "New client")),
      h("div", { class: "c-sum" }, h("div", null, h("b", null, num(sum("used"))), h("span", { class: "t-small" }, "Made")), h("div", null, h("b", null, num(sum("held"))), h("span", { class: "t-small" }, "Waiting")), h("div", null, h("b", null, "$" + num(Math.round(sum("usd")))), h("span", { class: "t-small" }, "Cost to you"))),
      h("input", { id: "c-find", class: "field c-find", type: "search", placeholder: "Find a client", "aria-label": "Find a client", value: find, oninput: (e) => { find = e.target.value; listView(); } }), box));
}

// ---------------------------------------------------------------- limit
function limitSheet(c) {
  const i = limitField(c.cap || ""), base = c.cap || 0;
  const chips = h("div", { class: "c-chips" }, (base ? [50, 100, 250, 500] : [20, 50, 100, 250, 500]).map((n) => h("button", { type: "button", onclick: () => { i.value = base ? (+i.value.replace(/\D/g, "") || 0) + n : n; } }, base ? `+${n}` : num(n))));
  const d = sheet(c.set ? "Change the limit" : "Set the limit", `${c.name} has used ${many(c.used, "item")} this month.${c.held ? ` ${many(c.held, "waiting item")} will start when there is room.` : ""}`,
    [field("Items a month", i, "0 stops new images."), chips], "Save limit", async () => {
      const n = readNum(i), r = await ask("limit", { client: c.client, items: n });
      toast(`${c.name}: ${many(n, "item")} a month${started(r)}`); fresh(r);
    });
  i.select(); return d;
}

// ---------------------------------------------------------------- new client (or the app for a client that is only on the Desk)
function newClient(desk) {
  const name = text({ maxlength: 40, placeholder: "e.g. Milano Kids" }), person = text({ maxlength: 80, placeholder: "e.g. Karim" }), user = text({ maxlength: 30, autocapitalize: "none", spellcheck: "false" }), pw = passField(), i = limitField(desk?.cap || 50);
  let typed = false, shop = false;
  user.addEventListener("input", () => { typed = true; });
  name.addEventListener("input", () => { if (!typed) user.value = slug(name.value); });
  if (desk) user.value = slug(desk.name);
  const chips = h("div", { class: "c-chips" }, [20, 50, 100, 250, 500].map((n) => h("button", { type: "button", onclick: () => { i.value = n; } }, num(n))));
  const kind = h("div", { class: "c-chips", role: "group", "aria-label": "What they get" }, [["Estalon only", false], ["Estalon + online store", true]].map(([l, v]) => h("button", { type: "button", "aria-pressed": String(v === shop), onclick: (e) => { shop = v; for (const b of kind.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); } }, l)));
  sheet(desk ? `Give ${desk.name} Estalon` : "New client", desk ? "They keep their style guide and their limit." : null,
    [desk ? null : field("Client or brand name", name), field("Who will use it", person, "Optional."), field("Username", user, "Small letters, numbers and dashes."), pw.view, field("Items a month", i), chips, h("label", null, "What they get"), kind],
    "Create account", async (d) => {
      const nm = desk ? desk.name : name.value.trim();
      if (nm.length < 2) { name.focus(); throw new Error(WHY.no_name); }
      const u = user.value.trim().toLowerCase(), p = pw.input.value;
      const r = await ask("create", { ...(desk ? { client: desk.client } : { name: nm }), person: person.value.trim(), username: u, password: p, items: readNum(i), shop });
      d.close(); handOver(`${nm} is ready`, nm, r.username, p);
      data = null; find = "";
      if (location.hash === "#/" + encodeURIComponent(r.client)) route(); else go(r);
    });
}

// ---------------------------------------------------------------- one client
const DID = { created: (d) => `Account made with ${many(d.items, "item")} a month`, limit: (d) => `Limit ${num(d.from)} to ${num(d.to)}${d.started ? `, ${many(d.started, "waiting item")} started` : ""}`, login_added: (d) => `Login ${d.username} added`, login_password: (d) => `New password for ${d.username}`,
  login_off: (d) => `Login ${d.username} turned off`, login_on: (d) => `Login ${d.username} turned on`, login_main: (d) => `${d.username} ${d.on ? "made" : "no longer"} a main login`, company_added: (d) => `Company ${d.name} added`, renamed: (d) => `Name changed from ${d.from} to ${d.to}`,
  code: (d) => `Item code on images ${d.on ? "on" : "off"} for ${d.company}`, paused: () => "Paused", resumed: () => "Resumed",
  item_hidden: (d) => `${d.by} hid item ${d.code}`, item_shown: (d) => `${d.by} showed item ${d.code} again`, item_archived: (d) => `${d.by} archived item ${d.code}`, item_back: (d) => `${d.by} put item ${d.code} back`, item_edited: (d) => `${d.by} changed item ${d.code}` };
let shown = null;
const fresh = (r) => { data = null; if (shown && r.client === shown) clientView(r); else route(); };

function clientView(c) {
  shown = c.client;
  const act = async (what, p, done) => { const r = await ask(what, { client: c.client, ...p }); toast(done); fresh(r); };
  const head = (t, label, fn) => h("div", { class: "c-h" }, h("h2", { class: "t-head" }, t), label ? h("button", { onclick: fn }, label) : null);
  const top = Math.max(1, ...c.months.map((m) => m.n)), from = c.months.findIndex((m) => m.n), months = from < 0 ? [] : c.months.slice(from);

  const pauseSheet = () => sheet(`Pause ${c.name}?`, `${many(c.people.filter((p) => !p.off).length, "login")} will be signed out and can't sign in again until you resume. An app that is open right now can keep working for up to an hour. Nothing is deleted.`, null, "Pause client", () => act("pause", {}, `${c.name} is paused`), true);
  const loginSheet = (p) => {
    const d = h("dialog", { class: "c-sheet", "aria-label": p.name }, h("h2", { class: "t-title" }, p.name), h("p", null, `${p.username} · ${p.company} · ${p.last_in ? `last signed in ${day(p.last_in)}` : "never signed in"}`), h("div", { class: "c-acts" },
      h("button", { class: "btn primary wide", type: "button", onclick: () => { d.close(); passSheet(p); } }, "Give a new password"),
      p.group ? h("button", { class: "btn ghost wide", type: "button", onclick: () => { d.close(); act("login_main", { login: p.id, on: !p.main }, p.main ? `${p.name} is no longer a main login` : `${p.name} is now a main login`).catch((e) => toast(e.message)); } }, p.main ? "Remove as main login" : "Make a main login") : null,
      c.paused ? null : h("button", { class: `btn ghost wide ${p.off ? "" : "c-danger"}`, type: "button", onclick: () => { d.close(); p.off ? act("login_on", { login: p.id }, `${p.name} can sign in again`).catch((e) => toast(e.message)) : sheet(`Turn off ${p.name}?`, `${p.username} will be signed out and can't sign in again until you turn it back on.`, null, "Turn off login", () => act("login_off", { login: p.id }, `${p.name} is turned off`), true); } }, p.off ? "Turn login on" : "Turn login off"),
      h("button", { class: "btn ghost wide", type: "button", onclick: () => d.close() }, "Close")));
    d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal();
  };
  const passSheet = (p) => { const pw = passField(); sheet(`New password for ${p.name}`, "The old one stops working right away.", pw.view, "Save password", async (d) => { const v = pw.input.value; await act("login_password", { login: p.id, password: v }, "Password changed"); d.close(); handOver("Password changed", null, p.username, v); }); };
  const addLogin = () => {
    const n = text({ maxlength: 80, placeholder: "e.g. Karim" }), u = text({ maxlength: 30, autocapitalize: "none", spellcheck: "false" }), pw = passField(), s = h("select", { class: "field" }, c.stores.map((x) => h("option", { value: x.wid }, x.name)));
    let typed = false; u.addEventListener("input", () => { typed = true; }); n.addEventListener("input", () => { if (!typed) u.value = slug(n.value); });
    sheet("Add a login", null, [field("Name", n), field("Username", u, "Small letters, numbers and dashes."), pw.view, c.stores.length > 1 ? field("Their own company", s, "They can still switch between this client's companies.") : null], "Add login", async (d) => {
      const nm = n.value.trim(), us = u.value.trim().toLowerCase(), v = pw.input.value; if (!nm) throw new Error(WHY.no_name);
      await act("login_add", { wid: s.value, name: nm, username: us, password: v }, "Login added"); d.close(); handOver("Login added", c.name, us, v);
    });
  };
  const addCompany = () => { const n = text({ maxlength: 40 }); sheet("Add a company", `It gets its own mood boards and batches, and shares ${c.name}'s limit.`, field("Company name", n), "Add company", () => act("company_add", { name: n.value.trim() }, `${n.value.trim()} added`)); };
  const rename = () => { const n = text({ maxlength: 40, value: c.name }); sheet("Change the name", "Usernames stay the same.", field("Client name", n), "Save name", () => act("rename", { name: n.value.trim() }, "Name changed")); };

  mount(h("div", { class: "bar" }, h("button", { class: "icon-btn", "aria-label": "Back to all clients", onclick: () => { location.hash = "#/"; } }, icon(I.back)), h("div", { class: "grow t-head" }, "Clients")),
    h("div", { class: "page" },
      h("h1", { class: "t-display", style: { marginTop: "12px" } }, c.name, c.paused ? h("span", { class: "c-tag red", style: { fontSize: "13px", letterSpacing: 0 } }, "Paused") : null),
      h("section", { class: "c-limit" }, h("div", { class: "big" }, num(c.used), h("span", null, ` of ${num(c.cap)} items`)), bar(c),
        h("div", { class: "t-small" }, [c.held ? `${many(c.held, "item")} waiting` : null, `${num(Math.max(0, c.cap - c.used))} left this month`, `${usd(c.usd)} cost to you`].filter(Boolean).join(" · ")),
        c.limit_at ? h("div", { class: "t-small" }, `Limit last changed ${day(c.limit_at)}`) : null, h("button", { class: "btn primary wide", onclick: () => limitSheet(c) }, c.set ? "Change limit" : "Set a limit")),
      c.stores.length ? [
        head("Logins", c.paused ? null : "Add login", addLogin),
        c.people.length ? h("div", { class: "c-list" }, c.people.map((p) => h("button", { class: "c-row", onclick: () => loginSheet(p) }, h("span", { class: "grow" }, h("span", { class: "t-head", style: { display: "block" } }, p.name, p.main ? h("span", { class: "c-tag" }, "Main") : null, p.off ? h("span", { class: "c-tag red" }, "Off") : null),
          h("span", { class: "t-small", style: { display: "block" } }, [p.username, c.stores.length > 1 ? p.company : null, p.last_in ? `signed in ${day(p.last_in)}` : "never signed in"].filter(Boolean).join(" · "))), icon(I.next)))) : h("div", { class: "t-small" }, "Nobody can sign in yet."),
        c.people.some((p) => p.group) ? h("div", { class: "c-hint" }, "A main login can add companies in the app.") : null,
        head("Companies", "Add company", addCompany),
        h("div", { class: "c-list" }, c.stores.map((s) => h("div", { class: "c-row" }, h("div", { class: "grow" }, h("div", { class: "t-head" }, s.name), h("div", { class: "t-small" }, s.on ? `${s.shop ? "Estalon + online store" : "Estalon only"} · item code on images` : "Estalon is not in this store's plan")),
          s.on ? h("button", { class: "c-switch", role: "switch", "aria-checked": String(s.code), "aria-label": `Print the item code on ${s.name}'s images`, onclick: (e) => { const b = e.currentTarget; b.disabled = true; act("code", { wid: s.wid, on: !s.code }, `Item code ${s.code ? "off" : "on"} for ${s.name}`).catch((x) => { b.disabled = false; toast(x.message); }); } }) : null)))]
        : h("div", { class: "c-limit" }, h("div", { class: "t-head" }, `${c.name} has no Estalon login`), h("div", { class: "t-small" }, "Their work is made through the Desk. Give them the app and they can add products themselves."), h("button", { class: "btn ghost wide", onclick: () => newClient(c) }, "Give them Estalon")),
      months.length > 1 ? [head("Items per month"), h("div", { class: "c-months" }, months.map((m) => h("div", null, num(m.n), h("i", { style: { height: Math.round((m.n / top) * 76) + "px" } }), m.month)))] : null,
      c.log.length ? [head("History"), h("div", { class: "c-list" }, c.log.map((l) => h("div", { class: "c-log" }, h("span", { class: "t-body" }, (DID[l.do] || (() => l.do))(l.d)), h("span", { class: "t-small" }, day(l.at)))))] : null,
      c.can_rename || c.stores.length ? [head("Manage"), h("div", { class: "c-acts" }, c.can_rename ? h("button", { class: "btn ghost wide", onclick: rename }, "Change name") : null,
        !c.stores.length ? null : c.paused ? h("button", { class: "btn primary wide", onclick: (e) => { const b = e.currentTarget; b.disabled = true; act("resume", {}, `${c.name} can sign in again`).catch((x) => { b.disabled = false; toast(x.message); }); } }, "Resume client") : c.people.some((p) => !p.off) ? h("button", { class: "btn ghost wide c-danger", onclick: pauseSheet }, "Pause client") : null)] : null));
}

// ---------------------------------------------------------------- where we are
let turn = 0;
async function route() {
  if (!token) return signIn();
  const me = ++turn, id = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  shown = id || null;
  if (id || !data) loading();
  try {
    if (id) { const c = await ask("client", { client: id }); if (me === turn) { clientView(c); scrollTo(0, 0); } }
    else { if (!data) data = await ask("list"); if (me === turn) listView(); }
  } catch (e) { if (me === turn) failed(e, route); }
}
addEventListener("hashchange", route);
document.addEventListener("visibilitychange", async () => {      // back on the page after a while: new numbers, unless a sheet is open
  if (document.hidden || !token || shown || document.querySelector("dialog")) return;
  try { const d = await ask("list"); if (!shown && token && !document.querySelector("dialog")) { data = d; $("#c-box")?.remove(); listView(); } } catch { /* the old numbers stay */ }
});
route();
