// Estalon — Missing colours (Desk #929, Dec 17 2026)
//
// A product often has more colours in the store's system than photos. This screen shows which colours have no image yet. Pick them (or type
// another one) and Estalon makes them from the product's own image: each request is a batch of its own, reviewed like every other batch.
//   #/colours            every product that still misses a colour
//   #/colours/<code>     one product. Also opened from the product's page in Shopify's admin and from the wholesale product page (?from=shop)
// A colour is made from its name, or (better) from a photo of it: one the store already sent, or a new one. An image that was made but that nobody
// tied to a colour can be named here too, which costs nothing.
// Backend (migration 170): v2_estalon_colours · v2_estalon_request_colours · v2_estalon_set_colour

let X = null;
export function initColours(ctx) { X = ctx; }

const PUB = (path) => `${X.SB_URL}/storage/v1/object/public/${X.BUCKET}/${path}`;
const CSS = {
  black: "#141414", white: "#fff", offwhite: "#f4f1ea", "off white": "#f4f1ea", "off-white": "#f4f1ea", cream: "#f2e9d8", beige: "#d9c7a7", camel: "#b88a55", havan: "#9a5b2c", brown: "#6b4a2e", coffee: "#3f2a1f",
  gray: "#9a9a9a", grey: "#9a9a9a", charcoal: "#3b3b3f", navy: "#1f2a44", blue: "#2f5fc4", petrole: "#1d5a6c", "petrol blue": "#1d5a6c", teal: "#1f8a8a", mint: "#a8e3cf", green: "#2e7d55", olive: "#6b6b2e", army: "#4b5335", khaki: "#a89b6a",
  red: "#c42a2a", bordo: "#6d1a2c", bordeaux: "#6d1a2c", burgundy: "#6d1a2c", pink: "#f0a9c2", rose: "#d98f9c", somo: "#f4a18a", orange: "#ef8327", yellow: "#f2cf3d", motard: "#c9971c", mustard: "#c9971c", purple: "#7a4fb3", lilac: "#c3aee3", jeans: "#4a6a8f", denim: "#4a6a8f", gold: "#c9a24b", silver: "#c4c7cc",
};
const mix = (hex, to, k) => { const p = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)), full = hex.length === 4 ? "#" + [...hex.slice(1)].map((c) => c + c).join("") : hex, a = p(full), b = p(to); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`; };
function one(s) {
  s = s.trim().toLowerCase().replace(/\.[nl]$/, "").replace(/^n\./, "");
  if (s === "w") return CSS.white; if (s === "b") return CSS.black;
  const m = s.match(/^(d|l|dark|light)[. ]\s*(.+)$/), base = CSS[m ? m[2] : s];
  if (!base) return null;
  return !m ? base : m[1][0] === "d" ? mix(base, "#000000", .35) : mix(base, "#ffffff", .5);
}
// "BORDO" -> a burgundy dot; "W.NAVY" / "W/L.GRAY" -> half white, half navy; a name we don't know -> a soft striped dot
export function swatch(name) {
  const s = String(name || "").toLowerCase(), two = s.match(/^([wb])[./](.+)$/);
  if (two && one(two[2])) return `linear-gradient(135deg, ${one(two[1])} 50%, ${one(two[2])} 50%)`;
  return one(s) || "repeating-linear-gradient(45deg, #ececef 0 4px, #d5d5db 4px 8px)";
}
const dot = (name, big) => X.h("span", { class: `c-dot ${big ? "big" : ""}`, style: { background: swatch(name) } });
const s1 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- which products miss a colour (home row, product cards, the list)
let list = null, listAt = 0, asking = null;
export const missingOf = (code) => list?.find((p) => p.code === code)?.missing || [];
export function loadMissing(force) {
  if (!force && list && Date.now() - listAt < 60000) return Promise.resolve(list);
  return asking ||= X.sb.rpc("v2_estalon_colours", { p_code: null }).then(({ data, error }) => {
    if (error) throw new Error(error.message);
    list = data?.products || []; listAt = Date.now();
    return list;
  }).finally(() => { asking = null; });
}
export function resetColours() { list = null; listAt = 0; V = null; }
export function homeRow() {
  if (!list?.length) return null;
  const n = list.reduce((a, p) => a + p.missing.length, 0), names = [...new Set(list.flatMap((p) => p.missing))].slice(0, 4);
  return X.h("button", { class: "c-home", onclick: () => location.hash = "#/colours" },
    X.h("span", { class: "c-stack" }, names.map((x) => dot(x))),
    X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Missing colours"), X.h("div", { class: "t-small" }, `${s1(n, "colour")} without an image, in ${s1(list.length, "product")}`)),
    X.h("span", { class: "c-go", html: X.I.back }));
}
// on a finished product card: "3 colours missing"
export function itemChip(code) {
  const m = missingOf(code);
  return m.length ? X.h("button", { class: "c-chip", onclick: () => location.hash = `#/colours/${encodeURIComponent(code)}` },
    X.h("span", { class: "c-stack sm" }, m.slice(0, 3).map((x) => dot(x))), `${s1(m.length, "colour")} missing`) : null;
}

function bar(title, sub, back) {
  const { h, I } = X;
  return h("div", { class: "bar lined" }, h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => location.hash = back }),
    h("div", { class: "grow" }, h("div", { class: "t-head" }, title), sub ? h("div", { class: "t-small" }, sub) : null));
}
const wait = () => X.h("div", { class: "empty" }, X.h("span", { class: "spin", style: { margin: "0 auto" } }));

async function renderList() {
  const { h } = X, body = h("div", { class: "page" }, wait());
  X.mount(bar("Missing colours", "Products with a colour that has no image", "#/"), body);
  try { await loadMissing(true); } catch { return body.replaceChildren(h("div", { class: "empty t-body" }, "Couldn't load. Check the connection and try again.")); }
  if (location.hash !== "#/colours") return;
  body.replaceChildren(...(list.length ? list.map((p, i) => h("button", { class: "c-prod", style: { animationDelay: `${Math.min(i, 8) * 30}ms` }, onclick: () => location.hash = `#/colours/${encodeURIComponent(p.code)}` },
    h("span", { class: "th", style: p.image ? { backgroundImage: `url("${p.image}")` } : {} }),
    h("span", { class: "grow" }, h("div", { class: "t-head" }, p.code), h("div", { class: "t-small" }, `${p.missing.length} of ${p.total} missing`),
      h("div", { class: "c-stack" }, p.missing.slice(0, 8).map((x) => dot(x)))),
    h("span", { class: "c-go", html: X.I.back }))) : [h("div", { class: "empty t-body" }, "Every colour has an image.")]));
}

// ---------------------------------------------------------------- one product
let V = null;                  // { code, from, data, on:Set, extra:[], photo:{name:path} }
export function renderColours(hash) {
  const m = hash.match(/^#\/colours\/([^?]+)(?:\?from=(\w+))?/);
  if (!m) return renderList();
  const code = decodeURIComponent(m[1]);
  if (V?.code !== code) V = { code, from: m[2] === "shop" ? "back end" : "estalon", data: null, on: null, extra: [], photo: {}, busy: false };
  paint(); load();
}
const here = () => V && location.hash.startsWith(`#/colours/${encodeURIComponent(V.code)}`);
let pollT;
async function load() {
  const v = V;
  const { data, error } = await X.sb.rpc("v2_estalon_colours", { p_code: v.code });
  if (V !== v || !here()) return;
  if (error) { v.err = "Couldn't load this product. Check the connection and try again."; return paint(); }
  v.err = ""; v.data = data;
  const miss = data.colours.filter((c) => c.state === "missing").map((c) => c.name);
  v.on = v.on ? new Set([...v.on].filter((n) => miss.includes(n) || v.extra.includes(n))) : new Set(miss);      // first time: all missing ones are ticked
  paint();
  clearTimeout(pollT);
  if (data.colours.some((c) => c.state === "making")) pollT = setTimeout(() => { if (here() && !document.hidden) load(); }, 6000);
}
function paint() {
  const { h, I } = X, d = V.data, y = window.scrollY;
  const back = history.length > 1 && V.from === "estalon" ? "#/colours" : "#/";
  if (!d) return X.mount(bar("Missing colours", V.code, back), h("div", { class: "page" }, V.err ? h("div", { class: "empty t-body" }, V.err) : wait()));
  const by = (s) => d.colours.filter((c) => c.state === s), miss = by("missing"), have = by("have"), busy = [...by("review"), ...by("making")];
  const rows = [...miss, ...V.extra.map((name) => ({ name, extra: true }))];
  const n = rows.filter((c) => V.on.has(c.name)).length;
  const inp = h("input", { class: "field", placeholder: "Another colour", maxlength: "40", enterkeyhint: "done", "aria-label": "Type another colour",
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } } });
  const add = () => {
    for (const raw of inp.value.split(",")) {
      const name = raw.trim().replace(/\s+/g, " ");
      if (!name) continue;
      const known = d.colours.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (known && known.state !== "missing") { X.toast(known.state === "have" ? `${known.name} already has an image` : `${known.name} is already being made`); continue; }
      const nm = known?.name || name;
      if (!known && !V.extra.some((x) => x.toLowerCase() === nm.toLowerCase())) V.extra.push(nm);
      V.on.add(nm);
    }
    paint(); document.querySelector(".c-add .field")?.focus();
  };
  const row = (c) => {
    const on = V.on.has(c.name), ph = V.photo[c.name];
    return h("div", { class: `c-row ${on ? "on" : ""}` },
      h("button", { class: "c-pick", "aria-pressed": on ? "true" : "false", "aria-label": `${c.name}${on ? ", picked" : ""}`, onclick: () => { on ? V.on.delete(c.name) : V.on.add(c.name); paint(); } },
        ph ? h("span", { class: "c-ph", style: { backgroundImage: `url("${ph.url}")` } }) : dot(c.name, true),
        h("span", { class: "grow" }, h("div", { class: "name" }, c.name), h("div", { class: "desc" }, [ph ? "From your photo" : "", c.extra ? "Not in your system" : c.stock ? `${c.stock} in stock` : ""].filter(Boolean).join(" · ") || "From its name")),
        h("span", { class: "box", html: I.check })),
      on ? h("button", { class: "c-src", onclick: () => source(c.name) }, h("span", { html: I.camera }), ph ? "Change" : "Photo") : null);
  };
  X.remount(
    bar("Missing colours", V.code, back),
    h("div", { class: "page c-page" },
      h("div", { class: "c-top" }, h("div", { class: "th", style: d.image ? { backgroundImage: `url("${d.image}")` } : {} }),
        h("div", { class: "grow" }, h("div", { class: "t-head" }, d.name || V.code),
          h("div", { class: "t-small" }, d.colours.length ? `${have.length} of ${d.colours.length} colours have an image` : "No colours in your system for this code"),
          h("div", { class: "c-meter", "aria-hidden": "true" }, d.colours.map((c) => h("i", { class: c.state, style: { background: swatch(c.name) } }))))),
      !d.can ? h("div", { class: "shop-note" }, h("div", { class: "grow" }, h("div", { class: "t-head" }, "This product has no Estalon image yet"), h("div", { class: "t-small" }, "Add it in a new batch with its photos first. You can name the missing colours there too."),
          X.store() ? h("div", { class: "t-small", style: { marginTop: "6px" } }, `You are signed in to ${X.store()}. If this product is from another store, sign in with that one.`) : null))
        : [
          busy.length ? h("div", { class: "block" }, h("div", { class: "t-label" }, "On the way"), busy.map((c) => h("button", { class: "c-busy", onclick: () => c.batch && (location.hash = `#/b/${c.batch}`), disabled: !c.batch },
            c.url ? h("span", { class: "c-ph", style: { backgroundImage: `url("${c.url}")` } }) : dot(c.name, true), h("span", { class: "grow name" }, c.name),
            h("span", { class: `pill ${c.state === "making" ? "making" : "ready"}` }, c.state === "making" ? "Making" : "To review")))) : null,
          h("div", { class: "block" }, h("div", { class: "t-label" }, rows.length ? "Make these" : "All colours have an image"),
            rows.map(row),
            h("div", { class: "chip-input c-add" }, inp, h("button", { class: "btn ghost", type: "button", onclick: add }, "Add"))),
          have.length ? h("div", { class: "block" }, h("div", { class: "t-label" }, "Have an image", h("span", {}, "tap to fix a name")),
            h("div", { class: "c-have" }, have.map((c) => h("button", { onclick: () => c.run ? rename(c) : X.toast("This image was added another way") },
              h("span", { class: "im", style: c.url ? { backgroundImage: `url("${c.url}")` } : { background: swatch(c.name) } }), h("span", {}, c.name))))) : null,
        ].filter(Boolean)),
    d.can ? h("div", { class: "dock" }, h("div", { class: "inner" },
      h("button", { class: "btn primary wide", disabled: !n || V.busy, onclick: send }, V.busy ? h("span", { class: "spin" }) : null, V.busy ? "Sending…" : n ? `Make ${s1(n, "image")}` : "Pick a colour"),
      h("div", { class: "t-small c-foot" }, "You review them before they go out"))) : "");
  window.scrollTo(0, y);
}
function friendly(m) {
  if (/no_image_yet/.test(m)) return "This product has no Estalon image yet.";
  if (/no_colours/.test(m)) return "These colours are already being made.";
  if (/too_many_colours/.test(m)) return "Up to 12 colours at a time.";
  if (/no_monthly_limit/.test(m)) return "OGGI still has to set your monthly limit.";
  if (/too_many_requests/.test(m)) return "That's the most requests for today.";
  if (/plan_no_desk/.test(m)) return "Your plan doesn't include Estalon images yet. Contact OGGI.";
  if (/fetch|network|Failed/i.test(m)) return "No connection. Try again.";
  return "Couldn't send. Try again.";
}
async function send() {
  const v = V, names = [...v.on];
  if (!names.length || v.busy) return;
  v.busy = true; paint();
  const { data, error } = await X.sb.rpc("v2_estalon_request_colours", { p_code: v.code, p_colours: names.map((name) => ({ name, ...(v.photo[name] ? { photo: v.photo[name].path } : {}) })), p_from: v.from });
  v.busy = false;
  if (error) { X.toast(friendly(error.message)); return here() ? paint() : null; }
  V = null; listAt = 0;
  X.toast(`Making ${s1(data.images, "image")}`);
  X.refresh();
  location.hash = `#/b/${data.batch}`;
}

// ---------------------------------------------------------------- sheets
function open(title, sub, ...kids) {
  const { h } = X, scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet tall", role: "dialog", "aria-label": title }, h("div", { class: "grab" }), h("div", { class: "t-title" }, title), sub ? h("div", { class: "t-body c-sub" }, sub) : null, ...kids));
  document.body.append(scrim);
  return scrim;
}
// where the colour comes from: an image already made, a photo already sent, a new photo, or only its name
function source(name) {
  const { h, I } = X, v = V, d = v.data;
  const known = d.colours.some((c) => c.name === name);
  const pic = (url, label, fn) => h("button", { class: "c-pic", "aria-label": label, style: { backgroundImage: `url("${url}")` }, onclick: fn });
  const take = (photo) => { if (photo) v.photo[name] = photo; else delete v.photo[name]; v.on.add(name); s.remove(); if (V === v) paint(); };
  const upload = async (file) => {
    s.remove(); X.toast("Uploading the photo…");
    try {
      const blob = await X.shrink(file), path = `${X.wid()}/_requests/colour-${X.uid()}/${X.uid()}.jpg`;
      const { error } = await X.sb.storage.from(X.BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg" });
      if (error) throw error;
      v.photo[name] = { path, url: URL.createObjectURL(blob) }; v.on.add(name); X.toast(`${name} will be made from your photo`);
    } catch { X.toast("The photo didn't upload. Try again."); }
    if (V === v && here()) paint();
  };
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => e.target.files[0] && upload(e.target.files[0]) });
  const camera = () => { let shot = null; s.remove(); X.openCamera({ h, room: () => shot ? 0 : 1, onShot: (f) => { shot = f; upload(f); }, useOwn: () => file.click() }); };
  const s = open(name, "A photo gives the real shade. The name alone is a best guess.",
    known && d.unnamed.length ? h("div", { class: "block" }, h("div", { class: "t-label" }, "Already made. Is it one of these?"), h("div", { class: "c-pics" }, d.unnamed.map((u) => pic(u.url, `This image is ${name}`, async () => { s.remove(); await setColour(u.run, name); })))) : null,
    d.photos.length ? h("div", { class: "block" }, h("div", { class: "t-label" }, "Your photos. Does one show it?"), h("div", { class: "c-pics" }, d.photos.map((p) => pic(PUB(p), `Use this photo for ${name}`, () => take({ path: p, url: PUB(p) }))))) : null,
    h("div", { class: "btns c-two" }, X.hasCamera() ? h("button", { class: "btn ghost", onclick: camera }, h("span", { html: I.camera }), "Camera") : null, h("button", { class: "btn ghost", onclick: () => file.click() }, h("span", { html: I.image }), "Gallery"), file),
    h("div", { class: "btns" }, h("button", { class: "btn primary wide", onclick: () => take(null) }, "Use only the name")));
}
async function setColour(run, name) {
  const v = V;
  const { error } = await X.sb.rpc("v2_estalon_set_colour", { p_run: run, p_colour: name });
  if (error) return X.toast("Couldn't save. Try again.");
  X.toast(`Saved as ${name}`); listAt = 0;
  if (V === v) { v.on.delete(name); load(); }
}
function rename(c) {
  const { h } = X, others = V.data.colours.filter((x) => x.name !== c.name && x.state === "missing");
  const s = open(c.name, others.length ? "Is this image really another colour? Pick the right one." : "Every other colour already has its own image.",
    c.url ? h("div", { class: "c-big", style: { backgroundImage: `url("${c.url}")` } }) : null,
    h("div", { class: "chips" }, others.map((o) => h("button", { class: "chip", onclick: () => { s.remove(); setColour(c.run, o.name); } }, dot(o.name), o.name))),
    h("div", { class: "btns" }, h("button", { class: "btn ghost wide", onclick: () => s.remove() }, others.length ? `It is ${c.name}` : "Close")));
}

// ---------------------------------------------------------------- the product form: "no photo of a colour? name it"
export function formBlock(p, save) {
  const { h, I } = X;
  p.missing ||= [];
  const chips = h("div", { class: "chips" });
  const inp = h("input", { class: "field", placeholder: "e.g. black, dark green", maxlength: "120", enterkeyhint: "done", "aria-label": "Colours you have no photo of", onkeydown: (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }, onblur: () => add() });
  const draw = () => chips.replaceChildren(...p.missing.map((c) => h("button", { type: "button", class: "chip on", "aria-label": `Remove ${c}`, onclick: () => { p.missing = p.missing.filter((x) => x !== c); save(); draw(); } }, dot(c), c, h("span", { class: "rm", html: I.x }))));
  const add = () => {
    for (const x of inp.value.split(",").map((s) => s.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean)) if (p.missing.length < 12 && !p.missing.some((c) => c.toLowerCase() === x.toLowerCase())) p.missing.push(x);
    inp.value = ""; save(); draw();
  };
  draw();
  return h("div", { class: "block" }, h("div", { class: "t-label" }, "Missing colours", h("span", {}, "optional")),
    h("div", { class: "t-small", style: { marginBottom: "8px" } }, "No photo of a colour? Name it and we make it from the others."),
    chips, h("div", { class: "chip-input" }, inp, h("button", { class: "btn ghost", type: "button", onclick: add }, "Add")));
}
