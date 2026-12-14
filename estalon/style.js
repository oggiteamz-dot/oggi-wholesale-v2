// Estalon — Style Guide tab (Dec 14 2026)
//
// This is the EXACT style guide of Hadi's Desk: the same picture sets (Mood, Poses & creative, Faces, Multicolour),
// the same picks, the same visual directions, notes and mood-board references. It calls the Desk's own functions
// (public.sg_*) with the token "estalon": the database maps the store that is signed in to its own Desk company
// (wholesale_v2._sg_identity -> _ensure_desk_link). Whatever is picked here shows on the Desk's Style Guide too,
// and Estalon's brain reads it for every new product (trigger aistudio._t_plan_style -> aistudio.live_style_text).

const DESK = "https://hadis-desk.oggi-teamz.workers.dev";
const SECTIONS = [
  { id: "mood", name: "Mood", desc: "The overall look and feeling of your photos" },
  { id: "poses", name: "Poses & creative", desc: "How models stand and move, plus bold creative set-ups" },
  { id: "faces", name: "Faces", desc: "The kind of models you like (look only)" },
  { id: "multicolour", name: "Multicolour", desc: "How several colours are shown together" },
];
const SVG = {
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};

// Visual directions have a "used for" tag; one direction can be on for each place (Dec 14 2026)
const PLACES = [["all", "Everything"], ["store", "My store"], ["social", "Social media"], ["whatsapp", "WhatsApp"], ["drive", "Google Drive"]];
const placeName = (c) => (PLACES.find((p) => p[0] === c) || PLACES[0])[1];

let X = null;                     // helpers handed over by app.js
const G = { home: null, loading: null };
let deck = null;

export function initStyle(helpers) { X = helpers; }
const pic = (u) => (!u ? "" : /^https?:/.test(u) ? u : DESK + u);
const h = (...a) => X.h(...a);
const isImg = (u) => /\.(jpe?g|png|webp|gif|avif|heic)(\?|$)/i.test(u || "") || /\/v2-product-img\//.test(u || "");

async function rpc(fn, args = {}) {
  const { data } = await X.sb.auth.getSession();
  const tok = data?.session?.access_token;
  if (!tok) throw new Error("signed_out");
  const r = await fetch(`${X.SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: X.SB_KEY, Authorization: `Bearer ${tok}`, "Content-Type": "application/json",
      "Content-Profile": "public", "Accept-Profile": "public" },
    body: JSON.stringify({ p_token: "estalon", p_company: null, ...args }),
  });
  const t = await r.json().catch(() => null);
  if (!r.ok) throw new Error(t?.message || `error ${r.status}`);
  return t;
}
function friendly(e) {
  const m = String(e?.message || e);
  if (/signed_out|not_allowed/.test(m)) return "Sign in again with your store account.";
  if (/need_name/.test(m)) return "Give it a name first.";
  if (/empty/.test(m)) return "Write something, record a voice note or add a link first.";
  if (/too_big/.test(m)) return "That voice note is too long.";
  if (/fetch|network|Failed/i.test(m)) return "No connection — try again.";
  return "Something went wrong — " + m.slice(0, 80);
}
function spinner() { return h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })); }
function bar(title, sub, back = "#/") {
  return h("div", { class: "bar lined" },
    h("button", { class: "icon-btn", "aria-label": "Back", html: X.I.back, onclick: () => (location.hash = back) }),
    h("div", { class: "grow" }, h("div", { class: "t-head" }, title), sub ? h("div", { class: "t-small" }, sub) : null));
}
function ic(name) { return h("span", { "data-i": "", html: SVG[name] }); }

export function loadHome(force = false) {
  if (G.loading && !force) return G.loading;
  G.loading = rpc("sg_home").then((d) => { G.home = d; return d; }).catch((e) => { G.loading = null; throw e; });
  return G.loading;
}
export function resetStyle() { G.home = null; G.loading = null; deck = null; }
function setCounts(sec, counts) {
  if (sec && G.home?.sections && counts) G.home.sections[sec] = { ...(G.home.sections[sec] || {}), ...counts };
}
function dirName(d) { return d.is_default ? "Main look" : d.name; }

// ------------------------------------------------------------------ the tile on Estalon's home (tabs row)
export function tile() {
  const el = h("button", { class: "tab-tile", onclick: () => (location.hash = "#/style") });
  const paint = () => {
    const d = G.home, secs = d?.sections || {};
    const covers = SECTIONS.map((s) => secs[s.id]?.cover).filter(Boolean).slice(0, 3);
    const seen = Object.values(secs).reduce((n, s) => n + Number(s.seen || 0), 0);
    const act = (d?.directions || []).find((x) => x.active);
    el.replaceChildren(
      h("div", { class: "tt-art" }, [0, 1, 2].map((k) => h("span", { style: covers[k] ? { backgroundImage: `url("${pic(covers[k])}")` } : {} }))),
      h("div", { class: "tt-text" },
        h("div", { class: "tt-name" }, "Style Guide"),
        h("div", { class: "tt-sub" }, d && seen ? `${seen} picks · ${act ? dirName(act) : "Main look"} on` : "Pick the look Estalon follows")),
      h("span", { class: "tt-go", html: SVG.chev }));
  };
  paint();
  loadHome().then(paint).catch(() => {});
  return el;
}

// ------------------------------------------------------------------ router (#/style, #/style/swipe/<s>, #/style/picks/<s>, #/style/dir/<id>)
export function renderStyle(hash) {
  const parts = hash.replace(/^#\/style\/?/, "").split("/").filter(Boolean);
  if (parts[0] !== "swipe") deck = null;
  if (parts[0] === "swipe") return swipe(parts[1]);
  if (parts[0] === "picks") return picks(parts[1]);
  if (parts[0] === "dir") return direction(Number(parts[1]));
  return styleHome();
}

// ------------------------------------------------------------------ home of the Style Guide
async function styleHome() {
  const body = h("div", { class: "page" });
  X.mount(bar("Style Guide", X.store()), body);
  const draw = () => {
    const d = G.home;
    if (!d) { body.replaceChildren(spinner()); return; }
    const secs = d.sections || {}, dirs = d.directions || [];
    const act = dirs.find((x) => x.active) || dirs[0];
    body.replaceChildren(
      h("p", { class: "sg-intro" }, "Swipe right on what you like and left on what you don't. Estalon follows your picks for every new product."),
      h("p", { class: "t-small", style: { margin: "0 2px" } }, "Give a direction a place (like Social media) and batches going there follow it. Everything else follows the look that's on for Everything."),
      h("div", { class: "t-label sg-h" }, "Your look"),
      h("div", { class: "sg-dirs" }, dirs.map(dirRow)),
      h("div", { class: "sg-dir-actions" },
        h("button", { class: "btn ghost", onclick: newDirection }, ic("plus"), "New visual direction"),
        act ? h("button", { class: "btn ghost", onclick: () => (location.hash = `#/style/dir/${act.id}`) }, ic("photo"), "Add to mood board") : null),
      h("div", { class: "t-label sg-h" }, "Pick what you like"),
      ...SECTIONS.map((s, i) => sectionCard(s, secs[s.id] || {}, i)));
  };
  draw();
  try { await loadHome(true); } catch (e) { X.toast(friendly(e)); return; }
  if (/^#\/style\/?$/.test(location.hash)) draw();
}
function dirRow(dir) {
  return h("div", { class: `sg-dir ${dir.active ? "on" : ""}` },
    h("button", { class: "sg-radio", "aria-label": dir.active ? "This look is on" : "Switch this look on", onclick: () => toggleDir(dir, !dir.active) }, h("span")),
    h("button", { class: "grow sg-dir-main", onclick: () => (location.hash = `#/style/dir/${dir.id}`) },
      h("div", { class: "name" }, dirName(dir), h("span", { class: `place-tag ${dir.channel === "all" ? "all" : ""}` }, placeName(dir.channel))),
      h("div", { class: "t-small" }, dir.is_default ? "The style OGGI uses for you today" :
        (dir.note || `${dir.notes || 0} reference${dir.notes === 1 ? "" : "s"}`))),
    dir.active ? h("span", { class: "pill ready" }, dir.channel === "all" ? "On" : "On here") : null);
}
async function toggleDir(dir, on) {
  if (dir.is_default && !on) return X.toast("The main look is used whenever nothing else is on.");
  try {
    const r = await rpc("sg_direction_toggle", { p_id: dir.id, p_on: on });
    if (G.home) G.home.directions = r.directions;
    X.toast(on ? `${dirName(dir)} is on${dir.channel === "all" ? "" : " for " + placeName(dir.channel)} — new batches follow it` : "Switched off");
    if (/^#\/style\/?$/.test(location.hash)) styleHome(); else direction(dir.id);
  } catch (e) { X.toast(friendly(e)); }
}
function sectionCard(s, c, i) {
  const total = Number(c.total || 0), seen = Number(c.seen || 0), all = total && seen >= total;
  return h("div", { class: "sg-sec", style: { animationDelay: `${i * 40}ms` } },
    h("button", { class: "sg-sec-art", "aria-label": s.name, style: c.cover ? { backgroundImage: `url("${pic(c.cover)}")` } : {},
      onclick: () => (location.hash = all ? `#/style/picks/${s.id}` : `#/style/swipe/${s.id}`) }),
    h("div", { class: "sg-sec-body" },
      h("div", { class: "t-head" }, s.name),
      h("div", { class: "t-small" }, s.desc),
      h("div", { class: "sg-meter" }, h("b", { style: { width: `${total ? Math.round(100 * seen / total) : 0}%` } })),
      h("div", { class: "t-small" }, `${seen} of ${total} answered · ${c.yes || 0} liked`),
      h("div", { class: "sg-sec-btns" },
        all ? null : h("button", { class: "btn primary sm", onclick: () => (location.hash = `#/style/swipe/${s.id}`) }, seen ? "Keep swiping" : "Start swiping"),
        h("button", { class: "btn ghost sm", onclick: () => (location.hash = `#/style/picks/${s.id}`) }, "My picks"))));
}

// ------------------------------------------------------------------ swipe deck
async function swipe(secId) {
  const s = SECTIONS.find((x) => x.id === secId);
  if (!s) { location.hash = "#/style"; return; }
  deck = { sec: secId, cards: [], done: new Set(), hist: [], loading: false, end: false, busy: false };
  const stage = h("div", { class: "sg-stage" });
  const count = h("div", { class: "t-small sg-count", id: "sgCount" });
  X.mount(bar(s.name, "Style Guide", "#/style"),
    h("div", { class: "sg-swipe" },
      h("div", { class: "sg-hint t-small" }, secId === "faces" ? "Look only — we never copy a real person's face." : "Swipe right = like · left = not for us"),
      stage,
      h("div", { class: "sg-btns" },
        h("button", { class: "sg-b no", "aria-label": "Not for us", html: SVG.x, onclick: () => vote(-1) }),
        h("button", { class: "sg-b small", "aria-label": "Undo", html: SVG.undo, onclick: undo }),
        h("button", { class: "sg-b small", "aria-label": "Add a note", html: SVG.note, onclick: () => deck?.cards[0] && noteSheet(deck.cards[0]) }),
        h("button", { class: "sg-b yes", "aria-label": "Like", html: SVG.heart, onclick: () => vote(1) })),
      count));
  deck.stage = stage;
  paintCount(G.home?.sections?.[secId]);
  paint();
  await more();
  paint();
}
async function more() {
  if (!deck || deck.loading || deck.end) return;
  const d = deck;
  d.loading = true;
  try {
    const got = (await rpc("sg_cards", { p_section: d.sec, p_limit: 30 })) || [];
    const have = new Set(d.cards.map((c) => c.id));
    const fresh = got.filter((c) => !have.has(c.id) && !d.done.has(c.id));
    d.cards.push(...fresh);
    if (!fresh.length) d.end = true;
  } catch (e) { X.toast(friendly(e)); d.end = true; }
  finally { d.loading = false; }
}
function paintCount(c) {
  const el = document.getElementById("sgCount");
  if (el && c) el.textContent = `${c.seen || 0} of ${c.total || 0} answered · ${c.yes || 0} liked`;
}
function paint() {
  if (!deck) return;
  const st = deck.stage;
  st.replaceChildren();
  if (!deck.cards.length) {
    if (deck.loading || !deck.end) { st.append(h("div", { class: "sg-empty" }, h("span", { class: "spin" }))); return; }
    st.append(h("div", { class: "sg-empty" },
      h("div", { class: "t-title" }, "All done here"),
      h("div", { class: "t-body", style: { color: "var(--muted)" } }, "You've answered every picture in this section."),
      h("button", { class: "btn primary", onclick: () => (location.hash = `#/style/picks/${deck.sec}`) }, "See my picks")));
    return;
  }
  const show = deck.cards.slice(0, 3);
  for (let k = show.length - 1; k >= 0; k--) {
    const c = show[k];
    const card = h("div", { class: `sg-card ${k === 0 ? "top" : "b" + k}` },
      h("img", { src: pic(c.img), alt: c.label || c.grp || "", draggable: "false" }),
      h("span", { class: "sg-stamp lk" }, "LIKE"),
      h("span", { class: "sg-stamp nx" }, "NOPE"),
      (c.label || c.grp) ? h("div", { class: "sg-cap" }, h("b", {}, c.label || c.grp), c.label && c.grp ? h("span", {}, c.grp) : null) : null);
    if (k === 0) drag(card);
    st.append(card);
  }
  for (const c of deck.cards.slice(3, 7)) { const im = new Image(); im.src = pic(c.img); }
}
function drag(el) {
  let x0 = null, y0 = 0, dx = 0, dy = 0;
  const lk = () => el.querySelector(".lk"), nx = () => el.querySelector(".nx");
  el.addEventListener("pointerdown", (e) => { x0 = e.clientX; y0 = e.clientY; dx = 0; dy = 0; el.setPointerCapture?.(e.pointerId); el.style.transition = "none"; });
  el.addEventListener("pointermove", (e) => {
    if (x0 == null) return;
    dx = e.clientX - x0; dy = e.clientY - y0;
    el.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 18}deg)`;
    lk().style.opacity = String(Math.max(0, Math.min(1, dx / 90)));
    nx().style.opacity = String(Math.max(0, Math.min(1, -dx / 90)));
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null;
    el.style.transition = "";
    if (Math.abs(dx) > 90) vote(dx > 0 ? 1 : -1);
    else { el.style.transform = ""; lk().style.opacity = "0"; nx().style.opacity = "0"; }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}
async function vote(v) {
  if (!deck || deck.busy) return;
  const c = deck.cards[0];
  if (!c) return;
  const d = deck;
  d.busy = true;
  const top = d.stage.querySelector(".sg-card.top");
  if (top) {
    top.style.transition = "transform .3s ease, opacity .3s";
    top.style.transform = `translate(${v > 0 ? 560 : -560}px, 40px) rotate(${v > 0 ? 26 : -26}deg)`;
    top.style.opacity = "0";
    top.querySelector(v > 0 ? ".lk" : ".nx").style.opacity = "1";
  }
  d.cards.shift(); d.done.add(c.id); d.hist.push(c);
  setTimeout(() => { d.busy = false; if (deck === d) paint(); }, 230);
  try {
    const r = await rpc("sg_vote", { p_item: c.id, p_vote: v });
    setCounts(d.sec, r?.counts);
    if (deck === d) paintCount(r?.counts);
  } catch (e) {
    X.toast(friendly(e));
    d.done.delete(c.id); d.hist = d.hist.filter((x) => x !== c); d.cards.unshift(c);
    if (deck === d) paint();
    return;
  }
  // the next page only after the vote is saved, so the server never hands back a card already answered
  if (d.cards.length < 8 && !d.end) more().then(() => { if (deck === d && d.cards.length <= 3) paint(); });
}
async function undo() {
  if (!deck) return;
  const c = deck.hist.pop();
  if (!c) return X.toast("Nothing to undo");
  try {
    const r = await rpc("sg_vote", { p_item: c.id, p_vote: 0 });
    setCounts(deck.sec, r?.counts); paintCount(r?.counts);
    deck.done.delete(c.id); deck.cards.unshift(c); deck.end = false; paint();
  } catch (e) { deck.hist.push(c); X.toast(friendly(e)); }
}
document.addEventListener("keydown", (e) => {
  if (!deck || !location.hash.startsWith("#/style/swipe") || /INPUT|TEXTAREA/.test(e.target?.tagName || "") || document.querySelector(".scrim")) return;
  if (e.key === "ArrowRight") vote(1);
  else if (e.key === "ArrowLeft") vote(-1);
  else if (e.key === "Backspace") undo();
});

// ------------------------------------------------------------------ my picks
async function picks(secId, tab = "yes") {
  const s = SECTIONS.find((x) => x.id === secId);
  if (!s) { location.hash = "#/style"; return; }
  const body = h("div", { class: "page" }, spinner());
  X.mount(bar(`${s.name} · my picks`, "Style Guide", "#/style"), body);
  let list;
  try { list = (await rpc("sg_picks", { p_section: secId })) || []; } catch (e) { body.replaceChildren(h("div", { class: "empty t-body" }, friendly(e))); return; }
  const draw = (t) => {
    tab = t;
    const yes = list.filter((x) => x.vote === 1), no = list.filter((x) => x.vote === -1);
    const cur = t === "yes" ? yes : no;
    body.replaceChildren(
      h("div", { class: "seg sg-seg" },
        h("button", { type: "button", class: t === "yes" ? "on" : "", onclick: () => draw("yes") }, `Liked (${yes.length})`),
        h("button", { type: "button", class: t === "no" ? "on" : "", onclick: () => draw("no") }, `Not for us (${no.length})`)),
      cur.length ? h("div", { class: "sg-grid" }, cur.map((it) =>
        h("button", { class: "sg-tile", onclick: () => pickSheet(it, () => draw(tab), (gone) => { list = list.filter((x) => x !== gone); draw(tab); }) },
          h("img", { src: pic(it.img), loading: "lazy", alt: "" }),
          it.notes ? h("span", { class: "sg-nb", html: SVG.note }) : null)))
        : h("div", { class: "empty t-body" }, t === "yes" ? "Nothing liked here yet." : "Nothing marked here yet."),
      h("div", { class: "sg-foot" },
        h("button", { class: "btn primary wide", onclick: () => (location.hash = `#/style/swipe/${secId}`) }, "Keep swiping"),
        list.length ? h("button", { class: "btn ghost wide", onclick: () => X.sheet(`Clear your answers in ${s.name}?`,
          "Every picture in this section comes back to swipe again. Your notes on them are removed too.", [
            ["Clear them", "primary", async () => {
              try { const r = await rpc("sg_reset", { p_section: secId }); if (G.home && r?.sections) G.home.sections = r.sections; list = []; draw("yes"); X.toast("Cleared"); }
              catch (e) { X.toast(friendly(e)); }
            }],
            ["Cancel", "ghost", null]]) }, "Clear my answers here") : null));
  };
  draw(tab);
}
function pickSheet(it, redraw, removed) {
  const setVote = async (v) => {
    try {
      const r = await rpc("sg_vote", { p_item: it.id, p_vote: v });
      setCounts(r?.section, r?.counts);
      if (v === 0) { removed(it); X.toast("It will come back when you swipe"); }
      else { it.vote = v; redraw(); X.toast(v > 0 ? "Moved to liked" : "Moved to not for us"); }
    } catch (e) { X.toast(friendly(e)); }
  };
  openSheet((close) => [
    h("img", { class: "sg-sheet-img", src: pic(it.img), alt: "" }),
    (it.label || it.grp) ? h("div", { class: "t-head" }, it.label || it.grp) : null,
    it.label && it.grp ? h("div", { class: "t-small" }, it.grp) : null,
    h("div", { class: "btns" },
      h("button", { class: "btn primary wide", onclick: () => { close(); setVote(it.vote === 1 ? -1 : 1); } }, it.vote === 1 ? "Move to not for us" : "Move to liked"),
      h("button", { class: "btn ghost wide", onclick: () => { close(); noteSheet(it); } }, "Notes on this picture"),
      h("button", { class: "btn ghost wide", onclick: () => { close(); setVote(0); } }, "Remove my answer"))]);
}

// ------------------------------------------------------------------ notes (text, voice, links) on a picture or a direction
function openSheet(build) {
  const sheetEl = h("div", { class: "sheet tall", role: "dialog" });
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } }, sheetEl);
  const close = () => scrim.remove();
  sheetEl.append(h("div", { class: "grab" }), ...[].concat(build(close)).filter(Boolean));
  document.body.append(scrim);
  return { close, el: sheetEl };
}
function noteSheet(it) {
  const list = h("div", { class: "sg-notes" }, spinner());
  const load = () => rpc("sg_notes", { p_item: it.id, p_direction: null }).then((n) => renderNotes(list, n || [], load)).catch((e) => list.replaceChildren(h("div", { class: "t-small" }, friendly(e))));
  openSheet(() => [
    h("div", { class: "t-title" }, "Notes on this picture"),
    h("div", { class: "t-small" }, "Tell us what you like or don't like about it — write or record a voice note."),
    list,
    composer({ item: it.id, onSaved: () => { it.notes = (it.notes || 0) + 1; load(); } })]);
  load();
}
function renderNotes(box, notes, reload) {
  if (!notes.length) { box.replaceChildren(h("div", { class: "t-small" }, "No notes yet.")); return; }
  box.replaceChildren(...notes.map((n) => h("div", { class: "sg-note" },
    h("div", { class: "by" }, h("span", {}, `${n.by || ""} · ${new Date(n.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`),
      n.mine ? h("button", { class: "rm", "aria-label": "Delete note", html: SVG.trash, onclick: async () => {
        try { await rpc("sg_note_delete", { p_id: n.id }); reload(); } catch (e) { X.toast(friendly(e)); }
      } }) : null),
    n.text ? h("div", {}, n.text) : null,
    n.link ? (isImg(n.link) ? h("img", { src: n.link, alt: "", loading: "lazy", style: { width: "100%", maxHeight: "260px", objectFit: "cover", borderRadius: "10px", marginTop: "6px" } })
      : h("a", { href: n.link, target: "_blank", rel: "noopener" }, n.link)) : null,
    n.voice ? h("button", { class: "play", onclick: () => playVoice(n.id) }, h("span", { html: SVG.play }), "Play voice note") : null,
    n.transcript ? h("div", { class: "t-small", style: { marginTop: "4px" } }, n.transcript) : null)));
}
async function playVoice(id) {
  try {
    const r = await rpc("sg_note_audio", { p_id: id });
    await new Audio(`data:${r.mime || "audio/webm"};base64,${r.b64}`).play();
  } catch (e) { X.toast(friendly(e)); }
}
const toB64 = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(blob); });

function composer({ item = null, direction = null, photos = false, onSaved }) {
  let voice = null, rec = null, timer = null, t0 = 0;
  const ta = h("textarea", { class: "field", placeholder: item ? "e.g. love the light, but the background is too busy" : "Describe the look you want, or paste where you saw it" });
  const linkIn = direction ? h("input", { class: "field", type: "url", placeholder: "Link (Instagram, TikTok, Pinterest…) — optional", inputmode: "url" }) : null;
  const vInfo = h("div", { class: "t-small" });
  const mic = h("button", { class: "btn ghost", type: "button", onclick: () => toggleRec() }, ic("mic"), "Voice note");
  const save = h("button", { class: "btn primary", type: "button", onclick: () => doSave() }, "Save");
  const paintV = () => {
    vInfo.replaceChildren();
    if (voice) vInfo.append("Voice note ready ✓ ", h("button", { type: "button", style: { textDecoration: "underline" }, onclick: () => { voice = null; paintV(); } }, "remove"));
  };
  async function toggleRec() {
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return X.toast("Voice notes don't work on this browser");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
      const chunks = [];
      rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer);
        voice = new Blob(chunks, { type: (rec.mimeType || mime || "audio/webm").split(";")[0] });
        rec = null; mic.classList.remove("rec"); mic.replaceChildren(ic("mic"), "Voice note"); paintV();
      };
      rec.start(); t0 = Date.now(); mic.classList.add("rec");
      const tick = () => { const s = Math.round((Date.now() - t0) / 1000); mic.replaceChildren(ic("mic"), `Stop · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`); };
      tick(); timer = setInterval(tick, 500);
    } catch { X.toast("Allow the microphone to record a voice note"); }
  }
  async function doSave() {
    const text = ta.value.trim(), link = linkIn?.value.trim() || "";
    if (!text && !voice && !link) return X.toast(friendly("empty"));
    save.disabled = true; save.replaceChildren(h("span", { class: "spin" }));
    try {
      await rpc("sg_note", { p_item: item, p_direction: direction, p_text: text, p_b64: voice ? await toB64(voice) : null, p_mime: voice ? voice.type : null, p_link: link || null });
      ta.value = ""; if (linkIn) linkIn.value = ""; voice = null; paintV();
      X.toast("Saved"); onSaved?.();
    } catch (e) { X.toast(friendly(e)); }
    finally { save.disabled = false; save.textContent = "Save"; }
  }
  let photoBtn = null;
  if (photos) {
    const inp = h("input", { type: "file", accept: "image/*", multiple: true, "aria-label": "Add photos", onchange: (e) => { addPhotos(direction, e.target.files, onSaved); e.target.value = ""; } });
    photoBtn = h("label", { class: "btn ghost" }, ic("photo"), "Photos", inp);
  }
  return h("div", { class: "sg-comp" }, ta, linkIn, h("div", { class: "sg-comp-row" }, photoBtn, mic, h("div", { style: { flex: "1" } }), save), vInfo);
}
// mood-board photos: into the store's own folder (<wid>/_style/...), saved as references on the direction
async function addPhotos(dirId, files, done) {
  const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name)).slice(0, 20);
  if (!list.length) return;
  X.toast(`Adding ${list.length} photo${list.length === 1 ? "" : "s"}…`, 4000);
  const { data } = await X.sb.auth.getSession();
  const tok = data?.session?.access_token;
  let ok = 0;
  for (const f of list) {
    try {
      const blob = await X.shrink(f);
      const path = `${X.wid()}/_style/d${dirId}/${X.uid()}.jpg`;
      const r = await fetch(`${X.SB_URL}/storage/v1/object/${X.BUCKET}/${path}`, {
        method: "POST", headers: { Authorization: `Bearer ${tok}`, apikey: X.SB_KEY, "Content-Type": blob.type || "image/jpeg", "x-upsert": "true" }, body: blob });
      if (!r.ok) throw new Error(`upload ${r.status}`);
      await rpc("sg_note", { p_item: null, p_direction: dirId, p_text: "Mood board photo", p_link: `${X.SB_URL}/storage/v1/object/public/${X.BUCKET}/${path}` });
      ok++;
    } catch (e) { console.warn("mood photo", e); }
  }
  X.toast(ok === list.length ? `${ok} photo${ok === 1 ? "" : "s"} added to your mood board` : `${ok} of ${list.length} photos added — try the rest again`);
  done?.();
}

// ------------------------------------------------------------------ one visual direction (its mood board)
async function direction(id) {
  const body = h("div", { class: "page" }, spinner());
  X.mount(bar("Mood board", "Style Guide", "#/style"), body);
  try { if (!G.home) await loadHome(); } catch (e) { body.replaceChildren(h("div", { class: "empty t-body" }, friendly(e))); return; }
  const dir = (G.home.directions || []).find((x) => Number(x.id) === id);
  if (!dir) { body.replaceChildren(h("div", { class: "empty t-body" }, "This direction isn't here anymore.")); return; }
  const grid = h("div", { class: "sg-grid" });
  const notes = h("div", { class: "sg-notes" }, spinner());
  const load = async () => {
    try {
      const all = (await rpc("sg_notes", { p_item: null, p_direction: id })) || [];
      const pics = all.filter((n) => n.link && isImg(n.link));
      grid.replaceChildren(...pics.map((n, k) => h("button", { class: "sg-tile", onclick: () => X.viewer(pics.map((p) => ({ url: p.link, label: p.by })), k) },
        h("img", { src: n.link, alt: "", loading: "lazy" }))));
      renderNotes(notes, all.filter((n) => !(n.link && isImg(n.link))), load);
      if (!all.length) notes.replaceChildren(h("div", { class: "t-small" }, "Nothing on this mood board yet. Add photos you love, links, notes or a voice note."));
    } catch (e) { notes.replaceChildren(h("div", { class: "t-small" }, friendly(e))); }
  };
  body.replaceChildren(
    h("div", { class: "sg-dir " + (dir.active ? "on" : ""), style: { marginTop: "6px" } },
      h("div", { class: "grow" }, h("div", { class: "name" }, dirName(dir), h("span", { class: `place-tag ${dir.channel === "all" ? "all" : ""}` }, placeName(dir.channel))),
        h("div", { class: "t-small", style: { whiteSpace: "normal" } }, dir.is_default ? "The style OGGI uses for you today. Anything you add here sharpens it." : (dir.note || "Your own direction."))),
      dir.active ? h("span", { class: "pill ready" }, "On") : h("button", { class: "btn primary sm", onclick: () => toggleDir(dir, true) }, "Switch on")),
    !dir.is_default ? h("div", { class: "sg-dir-actions" },
      h("button", { class: "btn ghost", onclick: () => editDirection(dir) }, "Edit"),
      dir.active ? h("button", { class: "btn ghost", onclick: () => toggleDir(dir, false) }, "Switch off") : null) : null,
    h("div", { class: "t-label sg-h" }, "Add to this mood board"),
    composer({ direction: id, photos: true, onSaved: load }),
    h("div", { class: "t-label sg-h" }, "Photos"),
    grid,
    h("div", { class: "t-label sg-h" }, "Notes, links and voice notes"),
    notes);
  load();
}
function placePicker(cur) {
  const st = { v: cur || "all" };
  const box = h("div", { class: "chips", style: { margin: "6px 0 4px" } });
  const paint = () => box.replaceChildren(...PLACES.map(([id, nm]) => h("button", { type: "button", class: `chip ${st.v === id ? "on" : ""}`, onclick: () => { st.v = id; paint(); } }, nm)));
  paint();
  st.el = h("div", {}, h("div", { class: "t-label", style: { margin: "14px 0 4px" } }, "Used for"), box);
  return st;
}
function newDirection() {
  const name = h("input", { class: "field", placeholder: "Name it, e.g. Summer 2027 — beach and linen" });
  const note = h("textarea", { class: "field", placeholder: "What should it look like? (optional)" });
  const place = placePicker("all");
  openSheet((c) => [
    h("div", { class: "t-title" }, "New visual direction"),
    h("div", { class: "t-small", style: { margin: "4px 0 14px" } }, "A whole new look of your own. It switches on straight away for the place you pick, until you switch it off."),
    name, note, place.el,
    h("div", { class: "btns" },
      h("button", { class: "btn primary wide", onclick: async () => {
        if (!name.value.trim()) return X.toast(friendly("need_name"));
        try {
          const r = await rpc("sg_direction_new", { p_name: name.value.trim(), p_note: note.value.trim(), p_activate: true, p_channel: place.v });
          if (G.home) G.home.directions = r.directions;
          c(); location.hash = `#/style/dir/${r.id}`;
          X.toast("Made and switched on — now add photos to its mood board");
        } catch (e) { X.toast(friendly(e)); }
      } }, "Create and switch on"),
      h("button", { class: "btn ghost wide", onclick: () => c() }, "Cancel"))]);
  setTimeout(() => name.focus(), 250);
}
function editDirection(dir) {
  const name = h("input", { class: "field", value: dir.name });
  const note = h("textarea", { class: "field" });
  note.value = dir.note || "";
  const place = placePicker(dir.channel);
  openSheet((c) => [
    h("div", { class: "t-title", style: { marginBottom: "12px" } }, "Edit this direction"),
    name, note, place.el,
    h("div", { class: "btns" },
      h("button", { class: "btn primary wide", onclick: async () => {
        try {
          const r = await rpc("sg_direction_edit", { p_id: dir.id, p_name: name.value.trim(), p_note: note.value.trim(), p_channel: place.v });
          if (G.home) G.home.directions = r.directions;
          c(); direction(dir.id);
        } catch (e) { X.toast(friendly(e)); }
      } }, "Save"),
      h("button", { class: "btn ghost wide", onclick: () => c() }, "Cancel"))]);
}
