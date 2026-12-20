// Estalon Live · the screen as a grid of squares (Desk #928, Hadi's design, Dec 19 2026).
// The free area is cut into squares, 6 across on a phone. A panel can be one square, the whole screen, or any block in between, and as many panels
// as there are squares fit together without overlapping. Estalon lays them out by itself, uneven on purpose, and never the same as the last times.
// The person moves and resizes them by hand (they snap to the squares) or by voice. Who moves has priority: the others make room, they do not vanish.
// Only when one panel takes the whole screen, or when asked, others shrink to a tenth, barely visible, next to the voice.

const GAP = 8, TOUCH = 44, QUIET = 40000, FAINT = 60000, KINDS = { brief: ["tall", 1.1], uploader: ["wide", 1.15], style_guide: ["any", .95], photo: ["photo", .8], talk: ["tall", .9], cost: ["small", .3], search: ["any", 1.35], subjects: ["tall", 1], picture: ["photo", 1.7], approve: ["card", 1.6], links: ["any", 1.1] };
const kind = (id) => KINDS[id.split(" ")[0]] ?? ["any", 1], clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
const hit = (a, b) => a.c < b.c + b.w && b.c < a.c + a.w && a.r < b.r + b.h && b.r < a.r + a.h, cells = (p) => p.w * p.h, spot = ({ c, r, w, h }) => ({ c, r, w, h });

export class Space {
  /** @param o {area: () => free area in px, orb: () => {x, y}, draw: (id, body, size) => void, name: (id) => text, busy: (id) => bool, left: (id) => void, hand: () => void, log: (what) => void, random} */
  constructor(o) {
    this.o = { random: Math.random, busy: () => false, log() {}, left() {}, hand() {}, ...o }; this.all = new Map(); this.off = new AbortController(); this.top = 1; this.last = []; this.past = [];
    this.el = document.createElement("div"); this.el.id = "space"; this.mark = document.createElement("i"); this.mark.className = "mark"; this.el.append(this.mark); document.body.append(this.el); this.measure();
    addEventListener("resize", () => this.refit(), { signal: this.off.signal }); this.tick = setInterval(() => this.forget(), 2000);
    this.eye = new ResizeObserver((es) => { for (const e of es) this.paint(e.target.dataset.id); });
  }
  measure() { const a = this.a = this.o.area(), cols = a.w < 700 ? 6 : clamp(Math.round(a.w / 92), 8, 18); this.cols = cols; this.cw = a.w / cols; this.rows = Math.max(3, Math.round(a.h / this.cw)); this.ch = a.h / this.rows; }
  get open() { return [...this.all.values()]; }
  get full() { return this.open.filter((p) => !p.faint); }
  px(p) { return { x: this.a.x + p.c * this.cw + GAP / 2, y: this.a.y + p.r * this.ch + GAP / 2, w: p.w * this.cw - GAP, h: p.h * this.ch - GAP }; }
  fit(p) { p.w = clamp(Math.round(p.w), 1, this.cols); p.h = clamp(Math.round(p.h), 1, this.rows); p.c = clamp(Math.round(p.c), 0, this.cols - p.w); p.r = clamp(Math.round(p.r), 0, this.rows - p.h); return p; }
  /** What is really on the screen, in words, for the voice. */
  tell() {
    const w = this.whole; if (w) return `${w.id} covers the whole page now. Nothing bigger is possible in a browser${this.o.bare?.() ? "" : "; only the browser's own bars stay"}.${this.full.length > 1 ? ` Behind it, out of sight: ${this.full.filter((p) => p !== w).map((p) => p.id).join(", ")}.` : ""}`;
    const s = (a, n) => (n > 1 ? `${a + 1}-${a + n}` : `${a + 1}`), f = this.full, q = this.open.filter((p) => p.faint);
    return `The screen is ${this.cols} squares across and ${this.rows} down. ` + (f.length ? `Visible now (${f.length}): ` + f.map((p) => `${p.id} at columns ${s(p.c, p.w)}, rows ${s(p.r, p.h)} (${p.w} x ${p.h})`).join("; ") : "Nothing is visible") + "." + (q.length ? ` Barely visible: ${q.map((p) => p.id).join(", ")}.` : "");
  }

  // ---------- the whole page (Dec 20: "is this the biggest it can go?") ----------
  get whole() { return this.open.find((p) => p.whole) ?? null; }
  /** One panel over everything, the voice too. What is behind it keeps its place. */
  cover(id) { if (!this.all.has(id)) this.show(id); else this.keep(); const p = this.all.get(id); for (const q of this.open) q.whole = false; p.whole = true; p.faint = false; this.touch(id); this.o.log("whole " + id); this.put(); }
  uncover(quiet) { const p = this.whole; if (!p) return; p.whole = false; if (!quiet) { this.o.log("not whole " + p.id); this.put(); } }

  // ---------- open, close, shrink, grow ----------
  add(id) {
    const el = document.createElement("section"); el.className = `pan p-${id.split(" ")[0]} new`; el.dataset.id = id; el.tabIndex = 0; const name = this.o.name(id);
    el.innerHTML = '<h2></h2><div class="in"></div><button class="grip"></button><div class="corner"><button type="button" class="more">⤢</button><button type="button" class="back">✕</button></div>'; el.firstChild.textContent = name; const grip = el.querySelector(".grip"), more = el.querySelector(".more"), back = el.querySelector(".back"); grip.setAttribute("aria-label", `Resize ${name}. Arrow keys.`); back.setAttribute("aria-label", `Make ${name} smaller again`); more.setAttribute("aria-label", "Hide the bars of the browser");
    back.onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); this.uncover(); this.o.hand(); }; more.hidden = !document.fullscreenEnabled; more.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
    const p = { id, el, body: el.children[1], c: 0, r: 0, w: 1, h: 1, faint: false, at: performance.now() }; this.all.set(id, p); this.hold(p); return p;
  }
  show(...ids) {
    this.keep(); if (this.whole && !ids.includes(this.whole.id)) this.uncover(true); const fresh = []; for (const id of ids) { const p = this.all.get(id); if (!p) fresh.push(this.add(id)); else if (p.faint) { p.faint = false; fresh.push(p); } this.touch(id); }
    if (fresh.length) this.welcome(fresh); this.o.log("open " + ids.join(", ")); this.put();
    for (const p of fresh) if (!p.el.isConnected) { this.el.append(p.el); p.el.offsetWidth; p.el.classList.remove("new"); this.eye.observe(p.el); }
  }
  /** New ones come in: a new layout for all, unless the person placed things by hand. Then those stay and the rest makes room. */
  welcome(fresh) {
    const mine = this.full.filter((p) => p.mine && !fresh.includes(p)); if (!mine.length) return this.layout();
    for (const p of fresh) { const [like] = kind(p.id); p.w = like === "small" ? 2 : like === "wide" ? 4 : 3; p.h = like === "small" ? 1 : like === "tall" ? 4 : 3; p.c = this.cols - p.w; p.r = this.rows - p.h; p.mine = false; p.newest = true; this.fit(p); }
    this.settle(mine); for (const p of fresh) p.newest = false;
    if (this.full.some((p) => this.thin(p))) this.layout();                                                            // squeezed into a strip: better a new layout for all
  }
  /** A long thin strip that nobody can read. */
  thin(p) { return !p.mine && kind(p.id)[0] !== "small" && Math.abs(Math.log(p.w * this.cw / (p.h * this.ch))) > 1.12 && Math.min(p.w, p.h) < 2; }
  /** The nearest place that does not leave a useless gap of one square at an edge. */
  snug(at, size, most) { let best = clamp(Math.round(at), 0, most - size), d = 99; for (let i = 0; i <= most - size; i++) { const gap = most - size - i; if (i === 1 || gap === 1) continue; if (Math.abs(i - at) < d) { d = Math.abs(i - at); best = i; } } return best; }
  /** Something that deserves the front: an approval card, or a finished picture in its own shape. The others make room. */
  feature(id, ratio = .75) {
    const C = this.cols, R = this.rows, phone = C < 8, were = this.full.filter((p) => p.id !== id); this.show(id);
    if (id === "approve") { this.arrange({ panel: id, columns: phone ? C : Math.min(C, Math.ceil(430 / this.cw)), rows: clamp(Math.ceil((phone ? 350 : 390) / this.ch), 3, R), place: phone ? "" : "center" }); this.pushed = were.filter((p) => p.faint); return; }                     // they come back when the card is gone
    const rows = Math.max(3, Math.round(R * (phone && R > 7 ? .74 : 1))); this.arrange({ panel: id, rows, columns: clamp(Math.round(rows * this.ch * ratio / this.cw), 2, phone ? C : Math.ceil(C * .62)) });
  }
  /** Before and after, side by side: half of the screen each, the rest steps back. */
  pair(id, old) {
    const C = this.cols, R = this.rows, w = Math.min(Math.floor(C / 2), Math.ceil(R * this.ch * .8 / this.cw)), h = C < 8 ? Math.min(R, Math.max(3, Math.round(w * this.cw / .68 / this.ch))) : R, r = Math.floor((R - h) / 2) + 1; this.show(id);
    this.set([{ panel: old, column: 1, row: r, columns: w, rows: h }, { panel: id, column: w + 1, row: r, columns: w, rows: h }]);
  }
  hide(...ids) {
    this.keep(); for (const id of ids) { const p = this.all.get(id); if (!p) continue; this.all.delete(id); this.eye.unobserve(p.el); p.el.classList.add("gone"); p.el.inert = true; setTimeout(() => p.el.remove(), 420); if (this.grab?.p === p) this.grab = null; }
    if (ids.includes("approve")) { for (const p of this.pushed ?? []) if (this.all.get(p.id) === p) p.faint = false; if (this.pushed?.length) for (const p of this.full) p.mine = false; this.pushed = null; }
    this.o.log("close " + ids.join(", ")); if (this.full.some((p) => p.mine)) this.grow(); else this.layout(); this.put();
  }
  touch(id) { const p = this.all.get(id); if (p) { p.at = performance.now(); p.el.style.zIndex = ++this.top; } }
  dim(p) { p.faint = true; p.mine = false; p.at = performance.now(); }
  /** A crowded screen: the one nobody used for the longest time may leave. Faint ones leave after a minute. Nothing inside is lost. */
  forget(now = performance.now()) {
    if (this.grab || this.whole) { if (this.whole) for (const p of this.open) p.at = Math.max(p.at, now - QUIET); return; } for (const p of this.open) if (this.o.busy(p.id)) p.at = now; let gone = this.open.filter((p) => p.faint && now - p.at > FAINT);
    if (!gone.length && this.full.length > this.cols * this.rows / 5) gone = this.full.filter((p) => !p.mine && now - p.at > QUIET * 2).sort((a, b) => a.at - b.at).slice(0, 1);
    for (const p of gone) { this.hide(p.id); this.o.left(p.id); }
  }
  keep() { const now = JSON.stringify(this.open.map((p) => [p.id, spot(p), p.faint, !!p.mine, !!p.whole])); if (now !== this.past.at(-1)) this.past.push(now); if (this.past.length > 20) this.past.shift(); }
  /** Everything back to how it was before the last change. */
  undo() {
    const now = JSON.stringify(this.open.map((p) => [p.id, spot(p), p.faint, !!p.mine, !!p.whole])); let was; do was = this.past.pop(); while (was === now); if (!was) return; was = JSON.parse(was);
    for (const p of this.open) if (!was.some(([id]) => id === p.id)) { this.all.delete(p.id); this.eye.unobserve(p.el); p.el.classList.add("gone"); setTimeout(() => p.el.remove(), 420); }
    for (const [id, s, faint, mine, whole] of was) { const p = this.all.get(id) ?? this.add(id); Object.assign(p, s, { faint, mine, whole, at: performance.now() }); this.fit(p); if (!p.el.isConnected) { this.el.append(p.el); this.eye.observe(p.el); requestAnimationFrame(() => p.el.classList.remove("new")); } }
    this.o.log("undo"); this.put();
  }

  // ---------- Estalon's own layouts ----------
  /** Cuts the grid again and again until every panel has its block, many times by chance, and keeps the best one. Few panels leave some air. */
  layout(list = this.full) {
    if (!list.length) return; const now = performance.now(), rnd = this.o.random, newest = Math.max(...list.map((p) => p.at)), total = this.cols * this.rows;
    const want = list.map((p) => ({ p, like: kind(p.id)[0], weight: kind(p.id)[1] * (.72 + rnd() * .56) * (p.at === newest && list.length > 1 ? 1.5 : 1) * (now - p.at > QUIET ? .6 : 1) })), air = [0, .55, .3][list.length] ?? 0, sum = want.reduce((a, x) => a + x.weight, air);
    let best = null;
    for (let i = 0; i < (list.length > 12 ? 260 : 420); i++) {
      const items = [...want, ...(air ? [{ weight: air }] : [])].sort(() => rnd() - .5), out = []; if (!this.cut({ c: 0, r: 0, w: this.cols, h: this.rows }, items, out, rnd)) continue;
      let cost = rnd() * .5; const roomy = total / list.length >= 7;
      for (const [x, b] of out) { if (!x.p) continue; const ratio = b.w * this.cw / (b.h * this.ch), l = Math.log(ratio), n = cells(b);
        cost += Math.abs(Math.log(n / (total * x.weight / sum))) * .9 + Math.max(0, Math.abs(l) - 1.1) * 3;
        cost += x.like === "tall" ? Math.max(0, l + .1) * 1.3 : x.like === "wide" ? Math.max(0, .25 - l) * 1.3 : x.like === "photo" ? Math.abs(l + .2) * .8 : x.like === "small" ? n * .02 : 0;
        if (roomy && x.like !== "small" && (b.w < 2 || b.h < 2)) cost += 4; if (b.w < 3 && x.like === "tall" && total / list.length > 11) cost += 1.2; }
      if (list.length > 1 && (out.every(([, b]) => b.w === this.cols) || out.every(([, b]) => b.h === this.rows))) cost += 3;                  // never a plain stack
      const key = out.filter(([x]) => x.p).map(([x, b]) => `${x.p.id}:${b.c},${b.r},${b.w},${b.h}`).sort().join("|"); if (this.last.includes(key)) cost += 6; for (const [x, b] of out) if (x.p && list.length > 1 && this.sizes?.get(x.p.id) === `${b.w}x${b.h}`) cost += 1.6 / list.length;
      if (!best || cost < best.cost) best = { cost, out, key };
    }
    if (best) { for (const [x, b] of best.out) if (x.p) Object.assign(x.p, b, { mine: false }); this.last = [best.key, ...this.last].slice(0, 4); this.sizes = new Map(best.out.filter(([x]) => x.p).map(([x, b]) => [x.p.id, `${b.w}x${b.h}`])); }
  }
  cut(b, items, out, rnd) {
    const n = items.length; if (n === 1) { out.push([items[0], b]); return true; } if (cells(b) < n) return false;
    const k = 1 + Math.floor(rnd() * (n - 1)), a = items.slice(0, k), z = items.slice(k), part = a.reduce((s, x) => s + x.weight, 0) / items.reduce((s, x) => s + x.weight, 0), wide = b.w * this.cw / (b.h * this.ch);
    let across = rnd() < wide / (1 + wide); if (across && b.w < 2) across = false; if (!across && b.h < 2) across = true;
    const len = across ? b.w : b.h, side = across ? b.h : b.w, lo = Math.ceil(k / side), hi = len - Math.ceil((n - k) / side); if (lo > hi) return false; const at = clamp(Math.round(len * part + (rnd() - .5) * .9), Math.max(1, lo), Math.min(len - 1, hi));
    return this.cut(across ? { ...b, w: at } : { ...b, h: at }, a, out, rnd) && this.cut(across ? { ...b, c: b.c + at, w: b.w - at } : { ...b, r: b.r + at, h: b.h - at }, z, out, rnd);
  }

  // ---------- making room ----------
  /** The panels in `firm` stay where they are. Every other one keeps its place if it can, else takes the nearest free block, a bit smaller if it must. */
  settle(firm) {
    const down = []; for (const p of firm) { this.fit(p); if (!down.some((d) => hit(p, d))) down.push(p); }
    const rest = this.full.filter((p) => !down.includes(p)).sort((x, y) => (y.mine || 0) - (x.mine || 0) || (y.newest || 0) - (x.newest || 0) || y.at - x.at), homeless = [];
    // first those who are not in the way at all, so nobody takes their place
    const stay = rest.filter((p) => { this.fit(p); if (down.some((d) => hit(p, d))) return false; down.push(p); return true; });
    for (const p of rest) { if (stay.includes(p)) continue; const b = this.near(p, down); if (b) { Object.assign(p, b); down.push(p); } else homeless.push(p); }
    for (const p of homeless) {                                                                                         // no free square left: the biggest neighbour gives half of its block
      const q = down.filter((d) => !firm.includes(d) && cells(d) > 1).sort((a, b) => cells(b) - cells(a))[0] ?? (firm.length !== 1 || cells(firm[0]) < this.cols * this.rows ? down.filter((d) => d !== firm[0] && cells(d) > 1).sort((a, b) => cells(b) - cells(a))[0] : null);
      if (!q) { this.dim(p); continue; } const b = spot(q); if (q.w * this.cw >= q.h * this.ch) { q.w = Math.ceil(b.w / 2); Object.assign(p, { c: b.c + q.w, r: b.r, w: b.w - q.w, h: b.h }); } else { q.h = Math.ceil(b.h / 2); Object.assign(p, { c: b.c, r: b.r + q.h, w: b.w, h: b.h - q.h }); } down.push(p);
    }
    this.grow(firm);
  }
  near(p, down) {
    let best = null; const n = cells(p);
    for (let w = 1; w <= this.cols; w++) for (let h = 1; h <= this.rows; h++) { if (w * h > n * 1.15) continue; const size = Math.log(n / (w * h)) * 2.6 + Math.abs(Math.log((w / h) / (p.w / p.h))) * 1.1 + (n > 3 && (w < 2 || h < 2) ? 2.4 : 0) + Math.max(0, Math.abs(Math.log(w * this.cw / (h * this.ch))) - 1.1) * 2.5; if (best && size >= best.cost) continue;
      for (let c = 0; c <= this.cols - w; c++) for (let r = 0; r <= this.rows - h; r++) { const b = { c, r, w, h }, cost = size + Math.hypot(c + w / 2 - p.c - p.w / 2, r + h / 2 - p.r - p.h / 2) * .35; if ((!best || cost < best.cost) && !down.some((d) => hit(b, d))) best = { cost, b }; } }
    return best?.b;
  }
  /** Empty squares are filled by the neighbours that Estalon placed, never by one that the person placed. */
  grow(firm = []) {
    const list = this.full, most = this.cols * this.rows / Math.max(1.6, list.length * .62); let going = true;
    while (going) { going = false; for (const p of list.filter((q) => !firm.includes(q) && !q.mine).sort((a, b) => cells(a) - cells(b))) {
      let best = null; for (const b of [{ ...spot(p), w: p.w + 1 }, { ...spot(p), h: p.h + 1 }, { ...spot(p), c: p.c - 1, w: p.w + 1 }, { ...spot(p), r: p.r - 1, h: p.h + 1 }]) {
        if (b.c < 0 || b.r < 0 || b.c + b.w > this.cols || b.r + b.h > this.rows || cells(b) > most || (kind(p.id)[0] === "small" && cells(b) > 6) || list.some((q) => q !== p && hit(b, q))) continue; const l = Math.abs(Math.log(b.w * this.cw / (b.h * this.ch))); if (l < 1.3 && (!best || l < best.l)) best = { l, b }; }
      if (best) { Object.assign(p, best.b); going = true; } } }
  }
  /** Writes every place to the page. */
  put() {
    const orb = this.o.orb(); let n = 0;
    for (const p of this.open) {
      const b = p.whole ? { x: 0, y: 0, w: innerWidth, h: innerHeight } : p.free ?? this.px(p); let t = `translate(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px)`, small = Math.min(b.w, b.h) < 84 || b.w < 100;
      if (p.faint) { const s = Math.max(.1, TOUCH / b.w, TOUCH / b.h), side = n % 2 ? 1 : -1, far = 88 + Math.floor(n / 2) * 56; t = `translate(${(orb.x + side * far - b.w * s / 2).toFixed(1)}px,${(orb.y - 8 - (n % 2) * 14 - b.h * s / 2).toFixed(1)}px) rotate(${side * -4}deg) scale(${s.toFixed(3)})`; n++; }
      Object.assign(p.el.style, { transform: t, width: `${b.w}px`, height: `${b.h}px` }); p.el.classList.toggle("faint", p.faint); p.el.classList.toggle("xs", small && !p.faint); p.el.classList.toggle("low", !small && b.h < 128); p.el.classList.toggle("whole", !!p.whole); p.el.querySelector(".grip").tabIndex = p.faint || p.whole ? -1 : 0; p.el.inert = !!this.whole && !p.whole;
      p.el.setAttribute("aria-label", p.faint ? `${this.o.name(p.id)}, small. Press Enter to open it.` : `${this.o.name(p.id)}, ${p.w} by ${p.h} squares. Arrow keys move it.`);
    }
    const g = this.grab; this.mark.className = g?.moved && !g.p.faint ? "mark on" : "mark"; if (g?.moved) { const b = this.px(g.p); Object.assign(this.mark.style, { transform: `translate(${b.x}px,${b.y}px)`, width: `${b.w}px`, height: `${b.h}px` }); }
    this.o.log("layout");
  }
  refit() { const c = this.cols, r = this.rows; this.measure(); if (c !== this.cols || Math.abs(r - this.rows) > 1) { for (const p of this.open) p.mine = false; this.layout(); } else this.settle(this.full.filter((p) => p.mine)); this.put(); }
  paint(id) { const p = this.all.get(id); if (p) this.o.draw(id, p.body, { w: p.body.clientWidth, h: p.body.clientHeight, small: p.el.classList.contains("xs"), low: p.el.classList.contains("low") }); }

  // ---------- by voice ----------
  arrange({ panel, columns, rows, column, row, size = "", shape = "", place = "", next_to = "", side = "" }) {
    if (size === "full" && panel !== "everything" && !(columns < this.cols) && !(rows < this.rows - 1) && !next_to && !/tall|wide/.test(shape)) return this.cover(panel);      // "full" together with a narrow shape means: as long as it goes
    if (this.whole) { const was = this.whole; this.uncover(true); if (was.id === panel && size === "smaller" && !columns && !rows) { this.keep(); return this.put(); } }       // "smaller" after the whole page: back to where it was
    if (panel === "everything") { this.keep(); if (size === "tiny") this.full.forEach((p) => this.dim(p)); else { for (const p of this.open) p.faint = false, p.mine = false; this.layout(); } return this.put(); }
    if (!this.all.has(panel) || this.all.get(panel).faint) this.show(panel); this.keep(); const p = this.all.get(panel), C = this.cols, R = this.rows; this.touch(panel);
    if (size === "tiny") { this.dim(p); if (!this.full.some((q) => q.mine)) this.layout(); else this.grow(); return this.put(); }
    const cx = p.c + p.w / 2, cy = p.r + p.h / 2, to = { one_square: [1, 1], small: [C / 3, R / 4], medium: [C / 2, R / 3], large: [C < 8 ? C : C * .6, R * .6], full: [C, R] }[size]; if (to) [p.w, p.h] = to.map((v) => Math.max(1, Math.round(v)));
    const k = { bigger: 1.3, smaller: .77 }[size]; if (k) { const d = Math.sign(k - 1), w = Math.round(p.w * k), h = Math.round(p.h * k); p.w = w === p.w ? p.w + d : w; p.h = h === p.h ? p.h + d : h; }
    if (shape && !(columns && rows)) { const ratio = ({ tall: .6, wide: 1.9, square: 1 }[shape] ?? 1) * this.ch / this.cw, n = cells(p); p.w = clamp(Math.round(Math.sqrt(n * ratio)), shape === "wide" ? 2 : 1, C); p.h = clamp(Math.round(n / p.w), shape === "tall" ? 2 : 1, R); if (shape === "wide" && p.w * this.cw <= p.h * this.ch) p.h = Math.max(1, Math.floor(p.w * this.cw / this.ch / 1.4)); if (shape === "tall" && p.w * this.cw >= p.h * this.ch) p.w = Math.max(1, Math.floor(p.h * this.ch / this.cw / 1.4)); }
    if (columns) p.w = columns; if (rows) p.h = rows; p.w = clamp(Math.round(p.w), 1, C); p.h = clamp(Math.round(p.h), 1, R);
    const q = next_to && next_to !== panel ? this.all.get(next_to) : null;
    if (q) { if (q.faint) this.show(next_to); this.beside(p, q, side || "right"); q.mine = p.mine = true; this.settle([q, p]); return this.put(); }
    p.c = column ? column - 1 : /left/.test(place) ? 0 : /right/.test(place) ? C - p.w : /center|middle/.test(place) ? (C - p.w) / 2 : this.snug(cx - p.w / 2, p.w, C);
    p.r = row ? row - 1 : /top/.test(place) ? 0 : /bottom/.test(place) ? R - p.h : /^(center|middle)$/.test(place) ? (R - p.h) / 2 : this.snug(cy - p.h / 2, p.h, R);
    p.mine = true; this.settle([p]); if (this.full.some((q) => this.thin(q))) this.around(p); this.put();
  }
  /** One panel keeps its block; all that Estalon placed itself are tried again in other orders until none is a strip. */
  around(p) {
    const rest = this.full.filter((q) => q !== p), was = rest.map(spot); let best = null;
    for (let i = 0; i < 24; i++) { rest.forEach((q, n) => { Object.assign(q, was[n]); if (!q.mine) { q.c = Math.floor(this.o.random() * this.cols); q.r = Math.floor(this.o.random() * this.rows); q.w = 2 + Math.floor(this.o.random() * 2); q.h = 2 + Math.floor(this.o.random() * 2); } }); this.settle([p]);
      if (rest.some((q) => q.faint)) { rest.forEach((q) => (q.faint = false)); continue; } const used = this.full.reduce((a, q) => a + cells(q), 0), cost = rest.filter((q) => this.thin(q)).length * 20 - used; if (!best || cost < best.cost) best = { cost, at: rest.map(spot) }; }
    rest.forEach((q, n) => Object.assign(q, best?.at[n] ?? was[n]));
  }
  /** Touching each other. If the two are too long together, both give a little. */
  beside(p, q, side) {
    const flat = side === "left" || side === "right", [c, w, most] = flat ? ["c", "w", this.cols] : ["r", "h", this.rows], [c2, w2, most2] = flat ? ["r", "h", this.rows] : ["c", "w", this.cols];
    if (p[w] + q[w] > most) { const s = p[w] + q[w]; q[w] = clamp(Math.round(most * q[w] / s), 1, most - 1); p[w] = most - q[w]; }
    const first = side === "left" || side === "above" ? p : q, second = first === p ? q : p; q[c] = clamp(q[c], first === q ? 0 : p[w], first === q ? most - p[w] - q[w] : most - q[w]); if (first === q) p[c] = q[c] + q[w]; else p[c] = q[c] - p[w]; void second;
    p[c2] = clamp(q[c2], 0, most2 - p[w2]);
  }
  /** A whole screen in one order: [{panel, column, row, columns, rows}]. Whatever is not named keeps out of the way. */
  set(list) {
    this.uncover(true);
    const ids = list.map((x) => x.panel); this.keep(); for (const id of ids) { const p = this.all.get(id) ?? this.add(id); p.faint = false; }
    const firm = list.map((x) => { const p = this.all.get(x.panel); Object.assign(p, { c: (x.column || 1) - 1, r: (x.row || 1) - 1, w: x.columns || 2, h: x.rows || 2, mine: true }); this.touch(x.panel); return this.fit(p); });
    this.settle(firm); this.o.log("set " + ids.join(", ")); this.put(); for (const p of firm) if (!p.el.isConnected) { this.el.append(p.el); p.el.offsetWidth; p.el.classList.remove("new"); this.eye.observe(p.el); }
  }

  // ---------- by hand ----------
  hold(p) {
    const el = p.el, pts = new Map();
    el.addEventListener("pointerdown", (e) => {
      if (e.button || p.whole) return; if (e.isPrimary) { pts.clear(); if (this.grab) this.drop(this.grab.p); }   // a new first finger: nothing old can be left over
      pts.set(e.pointerId, e); this.touch(p.id);
      if (pts.size === 1 && !this.grab) this.grab = { p, grip: !!e.target.closest(".grip"), x: e.clientX, y: e.clientY, from: this.px(p), base: this.open.map((q) => [q, { ...spot(q), faint: q.faint, mine: q.mine }]), moved: false };
      else if (pts.size === 2 && this.grab?.p === p && !p.faint) { const [a, b] = [...pts.values()]; Object.assign(this.grab, { pinch: [Math.abs(a.clientX - b.clientX), Math.abs(a.clientY - b.clientY)], from: p.free ?? this.px(p) }); this.lift(p, pts); }
    });
    // heard on the whole page: a quick hand leaves a small panel before it has moved
    addEventListener("pointermove", (e) => {
      const g = this.grab; if (!pts.has(e.pointerId) || g?.p !== p || p.faint) return; pts.set(e.pointerId, e);
      const dx = e.clientX - g.x, dy = e.clientY - g.y, f = g.from, a = this.a, least = this.cw * .8; if (!g.moved) { if (Math.hypot(dx, dy) < 7) return; this.lift(p, pts); }
      let b; if (g.pinch && pts.size > 1) { const [m, n] = [...pts.values()], w = clamp(f.w + Math.abs(m.clientX - n.clientX) - g.pinch[0], least, a.w), h = clamp(f.h + Math.abs(m.clientY - n.clientY) - g.pinch[1], least, a.h); b = { w, h, x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2 }; }
      else if (g.pinch) return; else if (g.grip) b = { x: f.x, y: f.y, w: clamp(f.w + dx, least, a.x + a.w - f.x), h: clamp(f.h + dy, least, a.y + a.h - f.y) }; else b = { ...f, x: f.x + dx, y: f.y + dy };
      p.free = b; const to = this.fit({ w: (b.w + GAP) / this.cw, h: (b.h + GAP) / this.ch, c: (b.x - a.x) / this.cw, r: (b.y - a.y) / this.ch }), key = JSON.stringify(to);
      if (key !== g.key) { g.key = key; for (const [q, s] of g.base) if (q !== p && this.all.get(q.id) === q) Object.assign(q, s); Object.assign(p, to, { mine: true }); this.settle([p]); }      // the others start from where they were, so they come back when there is room again
      this.put();
    }, { signal: this.off.signal });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return; const g = this.grab; if (g?.p !== p || pts.size) return; const moved = g.moved; this.drop(p);
      if (moved) { this.block = performance.now() + 350; this.o.log(`by hand ${p.id}`); this.put(); this.o.hand(); } else if (p.faint && e.type === "pointerup") this.show(p.id);
    };
    for (const t of ["pointerup", "pointercancel"]) addEventListener(t, end, { signal: this.off.signal });   // heard on the whole page: what is under the finger may be rewritten while it is held
    el.addEventListener("click", (e) => { if (performance.now() < (this.block || 0) || p.faint) { e.preventDefault(); e.stopPropagation(); } }, true);   // letting go after a drag is not a tap
    el.addEventListener("dragstart", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if (p.whole) { if (e.key === "Escape") { this.uncover(); this.o.hand(); } return; }
      if (p.faint) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.show(p.id); } return; }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], grip = e.target.closest(".grip"); if (!d || (!grip && e.target !== el)) return; e.preventDefault(); this.keep(); this.touch(p.id);
      if (grip) p.w += d[0], p.h += d[1]; else p.c += d[0], p.r += d[1]; p.mine = true; this.settle([p]); this.put(); this.o.hand();
    });
  }
  lift(p, pts) { if (!this.grab.moved) this.keep(); this.grab.moved = true; p.el.classList.add("held"); for (const id of pts.keys()) try { p.el.setPointerCapture(id); } catch {} }
  drop(p) { this.grab = null; p.free = null; p.el.classList.remove("held"); }
  remove() { this.off.abort(); clearInterval(this.tick); this.eye.disconnect(); this.el.remove(); }
}

/** Tiles that fill a box completely: one long row in a wide panel, a column in a narrow one. The last tile takes what is left of its row.
 *  Returns how many tiles have room. */
export function tiles(box, n, { w, h }, gap = 8, least = 46) {
  const most = Math.max(1, Math.floor((w + gap) / (least + gap))) * Math.max(1, Math.floor((h + gap) / (least + gap))), m = Math.min(n, most); let best = null;
  for (let c = 1; c <= m; c++) { const r = Math.ceil(m / c), tw = (w - gap * (c - 1)) / c, th = (h - gap * (r - 1)) / r, spare = c * r - m, cost = Math.abs(Math.log(tw / th)) + (Math.min(tw, th) < least - 1 ? 9 : 0) + spare * .3; if (!best || cost < best.cost) best = { cost, c, th, spare }; }
  box.style.gap = `${gap}px`; box.style.gridTemplateColumns = `repeat(${best.c}, minmax(0, 1fr))`; box.style.gridAutoRows = `${Math.max(0, best.th)}px`; box.style.setProperty("--last", best.spare + 1); return m;
}
