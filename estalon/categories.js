// Estalon — the store's own categories (Desk #949, Dec 18 2026, migration 182)
//
// Every store starts with Men, Women and Kids (a website store also with Clothing, Shoes and Accessories in each) and adds its own under
// them, or new ones beside them: Kids › Boys › Shorts. Picked on the product form (picker), managed on their own screen (#/categories).

let X = null;
export function initCategories(helpers) { X = helpers; }
const C = { list: null, loading: null };
// before the list is here (or offline): the three every store has. Their ids are no real ids, so the server goes by Men / Women / Kids as before
const BASIC = [["men", "Men"], ["women", "Women"], ["kids", "Kids"]].map(([id, name]) => ({ id, base: id, name }));
const all = () => C.list || BASIC;
const byId = (id) => all().find((c) => c.id === id) || null;
const kids = (id) => all().filter((c) => (c.parent || null) === (id || null));
export const path = (id) => { const p = []; for (let c = byId(id); c && p.length < 8; c = byId(c.parent)) p.unshift(c); return p; };
export const resetCats = () => { C.list = null; C.loading = null; };
export function loadCats(force) {
  if (C.loading && !force) return C.loading;
  const co = X.co();                      // an answer for a company they left is not for this one
  C.loading = X.sb.rpc("v2_estalon_cats").then(({ data, error }) => { if (error) throw error; if (co === X.co()) C.list = data; return data; }).catch((e) => { if (co === X.co()) C.loading = null; throw e; });
  return C.loading;
}
const WHY = { no_name: "Type a name first.", too_deep: "That's as deep as it goes: 5 levels.", too_many: "That's the most categories a store can have.", name_taken: "There is already one with that name.", not_yours: "This one can't be changed.", no_parent: "That category was removed." };
const why = (e) => { const m = String(e?.message || e); return WHY[Object.keys(WHY).find((k) => m.includes(k))] || (/fetch|network|Failed/i.test(m) ? "No connection. Try again." : "Couldn't save. Try again."); };

// what the rest of the app needs to know about a product's category
export function apply(p) {
  const t = path(p.cat), root = t[0]?.base;
  p.gender = ["men", "women", "kids"].includes(root) ? root : "";
  p.dept = [...t].reverse().find((c) => ["clothing", "shoes", "accessories"].includes(c.base))?.base || "";
  p.catWords = t.slice(1).map((c) => c.name).join(" ");
}
// an older draft, or one made before the list arrived, only knows Men / Women / Kids
function settle(p) {
  if (p.cat && byId(p.cat)) return;
  const root = p.gender ? kids(null).find((c) => c.base === p.gender) : null, dep = root && p.dept ? kids(root.id).find((c) => c.base === p.dept) : null;
  p.cat = (dep || root)?.id || "";
  if (!p.cat) apply(p);
}

function sheet(title, ...kidsEl) {
  const { h } = X, scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": title }, h("div", { class: "grab" }), h("div", { class: "t-title", style: { marginBottom: "6px" } }, title), ...kidsEl));
  document.body.append(scrim);
  return scrim;
}
function nameSheet({ title, sub, value = "", label, save }) {
  const { h } = X;
  const inp = h("input", { class: "field", value, maxlength: 40, placeholder: "e.g. Boys", "aria-label": "Category name", enterkeyhint: "done", onkeydown: (e) => { if (e.key === "Enter") go(); } });
  const err = h("div", { class: "err-line", role: "alert" }), btn = h("button", { class: "btn primary wide", type: "button", onclick: () => go() }, label);
  const s = sheet(title, sub ? h("div", { class: "t-small", style: { marginBottom: "12px" } }, sub) : null, inp, err, h("div", { class: "btns" }, btn, h("button", { class: "btn ghost wide", type: "button", onclick: () => s.remove() }, "Cancel")));
  async function go() {
    if (btn.disabled) return;
    if (!inp.value.trim()) { err.textContent = WHY.no_name; return; }
    btn.disabled = true; err.textContent = "";
    try { await save(inp.value.trim()); s.remove(); } catch (e) { err.textContent = why(e); btn.disabled = false; }
  }
  setTimeout(() => inp.focus(), 250);
}
const trail = (id) => path(id).map((c) => c.name).join(" › ");
export function addSheet(parent, then) {
  nameSheet({ title: "New category", label: "Add", sub: parent ? `Inside ${trail(parent)}` : "Beside Men, Women and Kids", save: async (name) => {
    const { data, error } = await X.sb.rpc("v2_estalon_cat_add", { p_parent: parent || null, p_name: name });
    if (error) throw error;
    C.list = data.cats;
    X.toast(data.new ? `${trail(data.id)} added` : `${trail(data.id)} was already there`);
    then(data.id);
  } });
}

// ---------------------------------------------------------------- on the product form
// One row per level. Picking one opens the next row; "+ New" adds one right there and picks it.
export function picker(p, { changed, site }) {
  const { h, I } = X, box = h("div", { class: "cat-pick", id: "seg" });
  const set = (id) => { p.cat = id; apply(p); changed(); paint(); };
  const paint = () => {
    settle(p);
    const t = path(p.cat), rows = [];
    for (let k = 0; k <= t.length && k < 5; k++) {
      const parent = k ? t[k - 1].id : null, here = kids(parent), on = t[k]?.id;
      if (k && !C.list) break;
      rows.push(h("div", { class: "cat-row" },
        k ? h("div", { class: "t-small cat-in" }, `In ${t[k - 1].name}`, h("span", {}, "optional")) : null,
        h("div", { class: "chips" }, here.map((c) => h("button", { type: "button", class: `chip ${c.id === on ? "on" : ""}`, "aria-pressed": c.id === on ? "true" : "false", onclick: () => set(c.id === on ? parent || "" : c.id) }, c.name)),
          C.list ? h("button", { type: "button", class: "chip new", onclick: () => addSheet(parent, set) }, h("span", { class: "pl", html: I.plus }), "New") : null)));
    }
    box.replaceChildren(...rows, h("div", { class: "goes-in" }, ...(t.length ? ["Goes into ", h("b", {}, trail(p.cat))] : [site ? "Pick where it goes on the website." : "Pick who it is for."])));
  };
  paint();
  if (!C.list) loadCats().then(() => { settle(p); apply(p); changed(); paint(); }).catch(() => {});
  return box;
}

// ---------------------------------------------------------------- the screen: #/categories
export function homeTile() {
  return X.h("button", { class: "c-home", onclick: () => location.hash = "#/categories" },
    X.h("span", { class: "cat-ico", html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h7M4 6v12h7M4 12h7"/><rect x="11" y="3.5" width="9" height="5" rx="1.5"/><rect x="11" y="9.5" width="9" height="5" rx="1.5"/><rect x="11" y="15.5" width="9" height="5" rx="1.5"/></svg>' }),
    X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Categories"), X.h("div", { class: "t-small" }, "Add your own, as many levels as you need")),
    X.h("span", { class: "c-go", html: X.I.back }));
}
export async function renderCategories() {
  const { h, I } = X, here = () => location.hash.startsWith("#/categories"), list = h("div", { class: "cat-tree" }, h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  X.mount(h("div", { class: "bar lined" }, h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => location.hash = "#/" }),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, "Categories"), h("div", { class: "t-small" }, X.store()))),
    h("div", { class: "page" }, list, h("button", { class: "btn ghost wide", style: { marginTop: "14px" }, onclick: () => addSheet(null, paint) }, h("span", { html: I.plus, style: { display: "grid" } }), "New main category")));
  function paint() {
    if (!here()) return;
    const line = (c, d) => [h("div", { class: "cat-line", style: { paddingLeft: `${d * 22}px` } },
      c.base ? h("span", { class: "name grow" }, c.name) : h("button", { class: "name grow", "aria-label": `Change ${c.name}`, onclick: () => edit(c) }, c.name, h("span", { class: "t-small" }, "Change")),
      d < 4 ? h("button", { class: "icon-btn", "aria-label": `Add a category inside ${c.name}`, html: I.plus, onclick: () => addSheet(c.id, paint) }) : null), ...kids(c.id).flatMap((k) => line(k, d + 1))];
    list.replaceChildren(...kids(null).map((c) => h("div", { class: "cat-card" }, ...line(c, 0))));
  }
  function edit(c) {
    const n = (function count(id) { return kids(id).reduce((a, k) => a + 1 + count(k.id), 0); })(c.id);
    const s = sheet(trail(c.id), h("div", { class: "btns" },
      h("button", { class: "btn primary wide", onclick: () => { s.remove(); nameSheet({ title: "Change the name", value: c.name, label: "Save", save: async (name) => {
        const { data, error } = await X.sb.rpc("v2_estalon_cat_rename", { p_id: c.id, p_name: name }); if (error) throw error; C.list = data; paint(); } }); } }, "Change the name"),
      h("button", { class: "btn ghost wide", onclick: () => { s.remove(); X.sheet(`Remove ${c.name}?`, `${n ? `The ${n} inside it ${n === 1 ? "goes" : "go"} too. ` : ""}Products you already made keep their category.`, [["Remove", "primary", async () => {
        const { data, error } = await X.sb.rpc("v2_estalon_cat_remove", { p_id: c.id }); if (error) return X.toast(why(error)); C.list = data; paint(); X.toast("Removed"); }], ["Keep it", "ghost", null]]); } }, "Remove")));
  }
  try { await loadCats(true); paint(); } catch (e) { if (here()) list.replaceChildren(h("div", { class: "empty t-body" }, why(e))); }
}
