// Runs the walk: which panel is open, what Estalon says, and what a tap does.
{
const $ = s => document.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const by = id => SCREENS.find(s => s.id === id);
const fresh = () => ({ id: "start", back: null, b: 0, ups: [], up: 0, tst: 0, pick: 0, grid: false, done: 0, at: 0, ink: [], ed: 0, fixed: false, cmp: "real", part: "Whole bag", links: 0, vn: false, secs: "2 min", muted: false, point: "", t0: 0, set: S.set });
window.S = { set: { leb: false, ans: "English", vox: "Warm", cap: true, wa: true } }; S = fresh();
let jobs = [], making = null, talk = null, panelNow = "";
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const later = (f, ms) => jobs.push(setTimeout(f, ms));
const stopJobs = () => { jobs.forEach(clearTimeout); jobs = []; };

/* ---- the voice ---- */
const player = new Audio(); player.preload = "auto";
let ctx, ear, data;
function wire() { // the dot moves with the real sound
  if (ctx) { ctx.resume().catch(() => {}); return; }
  try { ctx = new AudioContext(); ear = ctx.createAnalyser(); ear.fftSize = 512; data = new Uint8Array(512); ctx.createMediaElementSource(player).connect(ear); ear.connect(ctx.destination); ctx.resume().catch(() => {}); } catch { ear = null; }
}
function hush() { player.pause(); if (talk) { cancelAnimationFrame(talk.raf); talk = null; } $("#stage").classList.remove("speaking"); $("#stage").style.setProperty("--v", 0); }
function speak(v, then) {
  hush(); const [text, secs] = VOICE[v];
  const parts = text.match(/[^.?!]+[.?!]+/g).map(s => s.trim()), total = text.length; let at = 0;
  const cues = parts.map(p => { const c = { p, from: at / total, to: (at + p.length) / total }; at += p.length + 1; return c; });
  const me = talk = { raf: 0 }, t0 = performance.now(); let sound = $("#snd").checked && !!ctx, shown = -1;
  $("#stage").classList.add("speaking");
  if (sound) { player.src = `./voice/${v}.mp3`; player.currentTime = 0; player.play().catch(() => { sound = false; }); }
  const tick = () => {
    if (talk !== me) return;
    const t = (sound && player.currentTime > 0 ? player.currentTime : (performance.now() - t0) / 1000) / secs, k = Math.max(0, cues.findIndex(c => t < c.to)), c = cues[t >= 1 ? cues.length - 1 : k];
    if (shown !== c) { shown = c; caption(c.p, "it"); }
    const w = $$("#dock .cap span, #big span"), f = Math.min(1, (t - c.from) / (c.to - c.from) * 1.08); w.forEach((e, i) => { const list = e.parentNode.children; e.classList.toggle("on", [...list].indexOf(e) < f * list.length); });
    let v01 = 0; if (sound && ear) { ear.getByteTimeDomainData(data); let s = 0; for (const x of data) s += (x - 128) ** 2; v01 = Math.min(1, Math.sqrt(s / 512) / 34); } else if (t < 1) v01 = .35 + .3 * Math.abs(Math.sin(t * secs * 7));
    if (!calm) $("#stage").style.setProperty("--v", v01.toFixed(3));
    if (t >= 1 || (sound && player.ended)) { w.forEach(e => e.classList.add("on")); hush(); then && then(); return; }
    me.raf = requestAnimationFrame(tick);
  }; tick();
}
function caption(text, who) {
  const html = who === "it" ? text.split(" ").map(w => `<span>${w}</span>`).join(" ") : `<em>${text}</em>`;
  const cap = $("#dock .cap p"); if (cap) cap.innerHTML = html; $("#big").innerHTML = html; $("#big").className = who;
}

/* ---- drawing the screen ---- */
function brief() {
  const el = $("#brief"), bits = BRIEF.slice(0, S.b).map(([b, k, f]) => f()), hide = !S.b || ["start", "viewer", "edit", "mic", "end", "brief", "compare"].includes(panelNow);
  el.classList.toggle("off", hide); if (!S.b) return;
  const t = [bits[0], S.b > 1 && S.b < 6 && "Website", S.b > 2 && (S.up || S.b > 3 ? (S.b > 3 ? 3 : S.up) + (S.b > 3 || S.up > 1 ? " products" : " product") : "New products"), S.b > 5 && "9 images"].filter(Boolean);
  const h = `<i class="tick">${svg("ok")}</i><span>${t.map(x => `<b>${x}</b>`).join("")}</span>`; if (el.innerHTML !== h) { el.innerHTML = h; if (!calm) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); } }
}
function dock() {
  const none = ["start", "mic", "end"].includes(panelNow), open = !!panelNow;
  $("#dock").hidden = none;
  $("#dock").innerHTML = `<button class="${open ? "orb" : "round mic"} ${S.muted ? "mute" : ""}" data-do="mute" aria-label="${S.muted ? "Turn the microphone on" : "Turn the microphone off"}">${S.muted ? svg("off") : open ? "<i></i>" : svg("mic")}</button><div class="cap">${S.point ? `<small>You’re on ${S.point}</small>` : ""}<p></p></div><button class="round end" data-go="end" aria-label="End the call">${svg("end")}</button>`;
  $("#stage").classList.toggle("open", open); $("#stage").classList.toggle("dark", panelNow === "viewer");
}
function pill() { const on = making && S.done < 9 && panelNow !== "progress" && !["start", "mic", "end"].includes(panelNow); $("#pill").classList.toggle("off", !on); $("#pill").innerHTML = `<i></i>${S.done} of 9 ready`; $("#pill").dataset.go = "progress"; }
function paint(keepScroll) {
  const p = $("#panel .sheet:last-child"); if (!p || !panelNow) return;
  const y = $(".body", p)?.scrollTop, sw0 = p.querySelector("#swipe")?.scrollLeft, body = p.querySelector(".body"), top = body ? body.scrollTop : 0;
  p.innerHTML = PANELS[panelNow](); dress(p);
  if (keepScroll !== false) { const b = p.querySelector(".body"); if (b) b.scrollTop = top; const s = p.querySelector("#swipe"); if (s && sw0) s.scrollLeft = sw0; }
}
function dress(p) {
  $$("[data-w]", p).forEach(e => e.style.width = e.dataset.w + "%"); $$("[data-c]", p).forEach(e => e.style.background = e.dataset.c);
  $$("[data-z]", p).forEach(e => { const [z, x, y] = e.dataset.z.split(","); e.style.transform = `scale(${z})`; e.style.transformOrigin = `${x}% ${y}%`; });
  const sl = p.querySelector("#bar"); if (sl) { const f = () => p.querySelector("#ba").style.setProperty("--x", sl.value + "%"); sl.addEventListener("input", f); f(); }
  if (panelNow === "viewer") { const s = p.querySelector("#swipe"), f = () => { S.at = Math.max(0, Math.min(8, Math.round(s.scrollLeft / (s.clientWidth || 1)))); const m = MADE[S.at]; p.querySelector("#vt").textContent = m.item; p.querySelector("#vs").textContent = `${m.shot} · ${S.at + 1} of 9`; }; s.scrollLeft = S.at * s.clientWidth; s.addEventListener("scroll", f, { passive: true }); f(); }
  if (panelNow === "edit" && S.ed < 3) ink(p);
}
function show(name) {
  const box = $("#panel"), old = $$(".sheet", box); if (name === panelNow && old.length && name) { paint(false); return; }
  panelNow = name || "";
  old.forEach(o => { o.classList.add("out"); o.inert = true; setTimeout(() => o.remove(), calm ? 0 : 320); });
  if (name) { const s = document.createElement("div"); s.className = "sheet p-" + name + (PANELS[name]().startsWith('<div class="full') ? " fullscreen" : "") + (["tapTests", "brief", "weak"].includes(name) ? " short" : ""); box.append(s); s.innerHTML = PANELS[name](); dress(s); if (!calm) { s.classList.add("in"); setTimeout(() => s.classList.remove("in"), 420); } }
}

/* ---- drawing on the picture ---- */
function ink(p) {
  const c = p.querySelector("#ink"); if (!c) return; const g = c.getContext("2d"), d = devicePixelRatio || 1; let cur = null;
  const size = () => { c.width = c.clientWidth * d; c.height = c.clientHeight * d; draw(); };
  const draw = () => { g.clearRect(0, 0, c.width, c.height); for (const [w, col] of [[9, "rgba(255,255,255,.95)"], [5, "#ff3b30"]]) for (const l of S.ink) { g.beginPath(); g.lineWidth = w * d; g.strokeStyle = col; g.lineCap = g.lineJoin = "round"; l.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x * c.width, y * c.height)); g.stroke(); } };
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  c.addEventListener("pointerdown", e => { if (S.ed) return; e.preventDefault(); c.setPointerCapture(e.pointerId); cur = [at(e)]; S.ink.push(cur); draw(); });
  c.addEventListener("pointermove", e => { if (cur) { cur.push(at(e)); draw(); } });
  const up = () => { if (!cur) return; if (cur.length < 4) S.ink.pop(); cur = null; paint(); lines(); }; c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
  new ResizeObserver(size).observe(c); window.drawInk = draw;
}
function circle(then) { // if nothing is drawn yet, the walk draws the ring itself
  if (S.ink.length) return then(); const l = []; S.ink.push(l); let i = 0;
  const step = () => { for (let k = 0; k < (calm ? 60 : 2); k++) { const a = -1.9 + i / 46 * 6.7; l.push([.515 + Math.cos(a) * (.2 + i * .0004), .3 + Math.sin(a) * .165]); i++; } drawInk(); i < 47 ? requestAnimationFrame(step) : (paint(), setTimeout(then, 350)); }; step();
}

/* ---- moving through the call ---- */
function make() { if (making || S.done >= 9) return; making = setInterval(() => { S.done++; if (S.done >= 9) { clearInterval(making); making = null; } if (panelNow === "progress") paint(); pill(); }, 1500); }
function stopMake() { clearInterval(making); making = null; }
function go(id, o = {}) {
  const s = by(id); if (!s) return; stopJobs(); hush();
  if (o.jump) { stopMake(); const keep = S.id; S = fresh(); S.back = keep; S.t0 = performance.now(); const b = s.b ?? (id === "brief" ? 5 : 2); S.b = b; if (b >= 4) { S.up = 3; S.ups = [100, 100, 100]; } if (b >= 5) S.tst = 10; if (b >= 7) S.done = id === "progress" ? 0 : 9; }
  if (id === "start") { stopMake(); S = fresh(); } if (id === "greet") { S.t0 = performance.now(); }
  if (!s.g || s.g === "The walk") S.last = id;
  if (SCREENS.indexOf(s) >= SCREENS.findIndex(x => x.id === "brief") && S.id !== id) S.back = by(S.id).g === "Opens when needed" ? S.back : S.id;
  const bb = s.b; if (bb != null && !(["clients", "links", "brand", "weak"].includes(id) && !o.jump)) S.b = Math.max(S.b, bb); if (!S.b && s.panel === "brief") S.b = 2;
  S.id = id; S.point = "";
  if (id === "style" && !o.jump && S.b > 4) { /* a chosen look stays chosen */ }
  if (id === "upload" && S.b < 4 && !S.up) S.ups = [];
  if (id === "tests") { S.grid = false; if (S.b < 5 && S.tst < 10) grow(); }
  if (id === "progress") make(); if (id === "viewer" && o.at != null) S.at = o.at;
  if (id === "edit") { S.ed = 0; S.ink = []; S.at = 0; } if (id === "links") S.links = 0;
  if (id === "compare") S.cmp = "real"; if (id === "end") { const n = Math.max(1, Math.round((performance.now() - S.t0) / 1000)); S.secs = o.jump ? "2 minutes" : n < 90 ? n + " seconds" : Math.round(n / 60) + " minutes"; S.done = 9; stopMake(); }
  show(s.panel); brief(); dock(); pill(); rail(s); lines(); map();
  if (o.heard && !["start", "mic"].includes(id)) { caption("“" + o.heard + "”", "you"); later(() => s.v && speak(s.v), calm ? 300 : 850); } else if (s.v) later(() => speak(s.v), 250); else caption("", "it");
}
function grow() { later(() => { S.tst++; if (panelNow === "tests") paint(); if (S.tst < 10) grow(); }, 420); }
function rail(s) { $("#rail").innerHTML = s.rail ? ["b5", "b9", "b3", "b8", "b4", "b7", "b10"].map(k => pic(im(k))).join("") : ""; }
function lines() {
  const s = by(S.id); let say = s.say;
  if (S.id === "upload") say = S.up < 3 ? [["Add the next photos", "!add"], ["What do you have so far?", "brief"]] : s.say;
  if (S.id === "edit") say = S.ed === 1 ? [["Yes, do it.", "!voice"]] : S.ed === 2 ? [] : S.ed === 3 ? [["Keep it.", "!keep"]] : s.say;
  if (S.id === "links") say = S.links === 1 ? [["Yes, go.", "!voice"]] : S.links === 2 ? [["Great. I have three new products.", "upload"]] : s.say;
  if (S.id === "settings" && S.set.leb) say = [["Go back.", "!back"]];
  if (S.id === "picked" && S.b > 6) say = [["Show me the images.", "progress"]];
  const must = { "tests-ok": 1, approve: 1 }[S.id] || S.ed === 1 && S.id === "edit" || S.links === 1 && S.id === "links";
  $("#lines").innerHTML = (must ? `<span class="must">Tap the price on the phone</span>` : "") + say.map(([t, to, tapOnly], i) => `<button class="${i || must ? "" : "main"}" data-say="${to}" ${tapOnly ? "data-quiet" : ""}>${tapOnly ? t : `“${t}”`}</button>`).join("");
  $("#lines").scrollLeft = 0; $("#note").textContent = s.note;
}
function map() { $("#list").innerHTML = SCREENS.map(s => `${s.g ? `<h3>${s.g}</h3>` : ""}<button data-jump="${s.id}" ${s.id === S.id ? 'aria-current="true"' : ""}>${s.n}</button>`).join(""); if (innerWidth >= 900) $("#list [aria-current]")?.scrollIntoView({ block: "nearest" }); }
let tm; const toast = t => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(tm); tm = setTimeout(() => e.classList.remove("on"), 2800); };

const DO = {
  close: () => ({ viewer: () => go("progress"), edit: () => go("viewer", { at: 0 }), compare: () => go("viewer", { at: 0 }) }[S.id] || (() => { const b = by(S.id).g || SCREENS.indexOf(by(S.id)) > SCREENS.findIndex(x => x.id === "brief"); if (b && S.back && S.back !== "start") return DO.back(); show(""); brief(); dock(); pill(); $("#big").innerHTML = ""; caption("I’m listening.", "it"); $$(".cap span, #big span").forEach(e => e.classList.add("on")); }))(),
  back: () => { const b = S.back && by(S.back) && S.back !== "start" ? S.back : "ask"; S.back = null; go(b); },
  mute: () => { S.muted = !S.muted; hush(); dock(); caption(S.muted ? "Your microphone is off. Tap the dot to talk." : "I’m listening.", "it"); $$(".cap span").forEach(e => e.classList.add("on")); },
  add: () => { const i = S.ups.length; if (i > 2 || S.ups.some(x => x < 100)) return; S.ups.push(0); S.up = i + 1; paint(); brief(); lines(); const f = () => { S.ups[i] = Math.min(100, S.ups[i] + 9 + Math.round(Math.random() * 14)); if (panelNow === "upload") paint(); S.ups[i] < 100 ? later(f, 110) : lines(); }; later(f, 200); },
  paste: () => { S.links = 1; paint(); lines(); }, study: () => { S.links = 2; paint(); lines(); speak("v22"); },
  mkTests: () => { S.tst = 0; S.b = 4; go("tests"); }, view: () => { S.grid = !S.grid; paint(false); },
  pick: () => { const s = $("#swipe"); choose(s ? Math.round(s.scrollLeft / (s.firstElementChild.offsetWidth + 12)) : 0); },
  notNow: () => { show(""); brief(); dock(); pill(); caption("No problem. Nothing was spent.", "it"); $$(".cap span, #big span").forEach(e => e.classList.add("on")); $("#lines").innerHTML = `<button class="main" data-say="${S.id}">“OK, show me the price again.”</button>`; },
  start: () => { S.done = 0; S.b = 7; go("progress"); },
  undo: () => { S.ink.pop(); paint(); lines(); },
  edit: () => circle(() => { S.ed = 1; caption("“Make the handles darker.”", "you"); paint(); lines(); later(() => { caption("Got it. Tap the price and I’ll change only that part.", "it"); $$(".cap span").forEach(e => e.classList.add("on")); }, 900); }),
  fix: () => { S.ed = 2; paint(); lines(); speak("v10"); later(() => { S.ed = 3; paint(); lines(); }, 4400); },
  keep: () => { S.fixed = true; go("viewer", { at: 0 }); stopJobs(); speak("v18"); }, drop: () => { S.fixed = false; S.ed = 0; S.ink = []; paint(); lines(); },
  voice: () => { caption("“Yes, I approve.”", "you"); later(() => speak("v19"), 700); const t = $("#panel .sheet:last-child .tap"); t?.classList.add("nudge"); setTimeout(() => t?.classList.remove("nudge"), 5200); },
  leb: () => { S.set.leb = true; paint(); lines(); caption("Lebanese is on. Tell me if a word sounds wrong.", "it"); $$(".cap span").forEach(e => e.classList.add("on")); },
  note: () => { S.vn = !S.vn; if (!S.vn) toast("Voice note kept. I’ll answer when the line is back."); paint(); },
};
const choose = i => { S.pick = i; S.b = 5; S.grid = false; go("picked"); paint(false); };

document.addEventListener("click", e => {
  const t = e.target.closest("button, [data-point]"); if (!t) return; const d = t.dataset; wire();
  if (t.id === "all") return document.body.classList.toggle("maps");
  if (t.id === "brief") return go("brief");
  if (d.jump) { document.body.classList.remove("maps"); return go(d.jump, { jump: 1 }); }
  if (d.say) { const quiet = "quiet" in d; const w = t.textContent.replace(/[“”]/g, ""); if (d.say[0] === "!") { if (d.say === "!pick") return choose(0); if (d.say === "!back") return DO.back(); return DO[d.say.slice(1)](); } return go(d.say, quiet ? { jump: d.say === "greet" ? 0 : 1 } : { heard: w }); }
  if (d.go) return go(d.go); if (d.do) return DO[d.do]();
  if (d.pick) return choose(+d.pick); if (d.open) return go("viewer", { at: +d.open });
  if (d.cmp) { S.cmp = d.cmp; return paint(false); } if (d.part) { S.part = d.part; return paint(); }
  if (d.set) { S.set[d.set] = !S.set[d.set]; document.body.classList.toggle("nocap", !S.set.cap); paint(); return lines(); }
  if (d.opt) { const [k, v] = d.opt.split("|"); S.set[k] = v; return paint(); }
  if (d.toast) return toast(d.toast);
  if (d.point) { S.point = d.point; $$("#panel .at").forEach(x => x.classList.remove("at")); t.classList.add("at"); const txt = $("#dock .cap p")?.innerHTML; dock(); $("#dock .cap p").innerHTML = txt || ""; }
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") document.body.classList.remove("maps");
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-point]:not(button)")) { e.preventDefault(); e.target.click(); }
  const s = $("#swipe"); if (s && /Arrow(Left|Right)/.test(e.key) && e.target.type !== "range") s.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * s.clientWidth, behavior: calm ? "auto" : "smooth" });
});
$("#snd").addEventListener("change", e => { if (!e.target.checked) player.pause(); });
const first = location.hash.slice(1); by(first) ? go(first, { jump: 1 }) : go("start");
addEventListener("hashchange", () => { const h = location.hash.slice(1); if (by(h)) go(h, { jump: 1 }); });
}
