// Estalon Live · the adaptive screen (Desk #928, Hadi's design, Dec 19 2026).
// Panels never sit in a list. They are put together like a collage: one tall, one wide, uneven, and not the same twice in a row.
// The person can hold a panel and push the others away, resize it by its corner or by pinching, or just ask Estalon. What matters less shrinks to
// about a tenth of its size, barely visible, and after a while leaves the screen by itself. Nothing inside a panel is ever lost: it comes back as it was.

const GAP = 10, MIN_W = 132, MIN_H = 118, TOUCH = 44, IDLE = 40000, FAINT = 40000;   // px, px, px, px, ms until a forgotten panel shrinks, ms until it leaves
const LIKES = { brief: "tall", uploader: "wide", style_guide: "any" };
// Collages as [x, y, w, h], parts of the free area. First list: upright phones. Second: wide screens.
const UP = {
  1: [[[0, .05, .78, .8]], [[.2, 0, .8, .84]], [[0, .16, 1, .52]], [[.06, .3, .94, .5]]],
  2: [[[0, 0, .54, .76], [.54, .3, .46, .66]], [[0, 0, 1, .4], [.38, .4, .62, .6]], [[0, .12, .45, .72], [.45, 0, .55, .54]], [[.3, 0, .7, .54], [0, .54, 1, .42]], [[0, 0, .48, 1], [.48, .2, .52, .5]]],
  3: [[[0, 0, .46, .6], [.46, .08, .54, .4], [.14, .6, .86, .4]], [[0, 0, 1, .34], [0, .34, .46, .66], [.46, .42, .54, .5]]],
};
const WIDE = {
  1: [[[.31, .04, .38, .92]], [[.12, .12, .5, .74]], [[.54, .02, .3, .96]]],
  2: [[[.08, 0, .24, 1], [.33, .16, .46, .66]], [[.1, .2, .44, .68], [.56, 0, .25, .94]], [[.2, 0, .3, .8], [.51, .3, .4, .7]]],
  3: [[[.03, 0, .22, 1], [.26, 0, .42, .56], [.7, .14, .25, .82]], [[0, .1, .37, .62], [.38, 0, .21, 1], [.6, .34, .39, .62]], [[.04, .24, .26, .76], [.31, .4, .4, .6], [.72, 0, .22, .86]]],
};
const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
const hit = (a, b) => a.x < b.x + b.w + GAP - 1 && b.x < a.x + a.w + GAP - 1 && a.y < b.y + b.h + GAP - 1 && b.y < a.y + a.h + GAP - 1;

export class Space {
  /** @param o {area: () => the free area on the page in px, orb: () => {x, y}, draw: {name: (body, size) => void}, names, busy: (id) => bool, left: (id) => void, log: (what) => void, random} */
  constructor(o) {
    this.o = { random: Math.random, busy: () => false, log() {}, left() {}, ...o }; this.all = new Map(); this.off = new AbortController(); this.top = 1; this.last = [];
    this.el = document.createElement("div"); this.el.id = "space"; document.body.append(this.el);
    this.onsize = () => this.refit(); addEventListener("resize", this.onsize); this.tick = setInterval(() => this.forget(), 2000);
    this.eye = new ResizeObserver((es) => { for (const e of es) this.paint(e.target.parentNode?.dataset.id); });
  }
  get area() { return this.o.area(); }
  get open() { return [...this.all.values()]; }
  get full() { return this.open.filter((p) => !p.faint); }
  /** A phone has room for two panels that can still be read. A wide screen shows them all. */
  get room() { const a = this.area; return a.w < 700 ? 2 : 4; }

  // ---------- open, close, shrink, grow ----------
  show(id) {
    let p = this.all.get(id); if (p) return p.faint ? this.grow(id) : this.touch(id);
    const el = document.createElement("section"); el.className = `pan p-${id}`; el.dataset.id = id; el.tabIndex = 0; el.setAttribute("aria-label", `${this.o.names[id]}. Arrow keys move it.`);
    el.innerHTML = `<h2></h2><div class="in"></div><button class="grip" aria-label="Resize ${this.o.names[id]}. Arrow keys."></button>`; el.firstChild.textContent = this.o.names[id];
    p = { id, el, body: el.children[1], x: 0, y: 0, w: 0, h: 0, faint: false, held: false, at: performance.now() }; this.all.set(id, p); this.hold(p);
    this.make(id); el.classList.add("new"); this.el.append(el); this.put(); el.offsetWidth; el.classList.remove("new"); this.eye.observe(p.body); this.o.log("open " + id);
  }
  hide(id) {
    const p = this.all.get(id); if (!p) return; this.all.delete(id); this.eye.unobserve(p.body); p.el.classList.add("gone"); p.el.inert = true; setTimeout(() => p.el.remove(), 420);
    if (this.grab?.p === p) this.grab = null; this.o.log("close " + id);
    if (!p.faint && this.full.length && !this.full.some((q) => q.mine)) this.compose(this.full); this.put();
  }
  touch(id) { const p = this.all.get(id); if (p) { p.at = performance.now(); p.el.style.zIndex = ++this.top; } }
  shrink(id) { const p = this.all.get(id); if (!p || p.faint) return; this.dim(p); this.o.log("shrink " + id); if (this.full.length && !this.full.some((q) => q.mine)) this.compose(this.full); this.put(); }
  grow(id) { const p = this.all.get(id); if (!p) return; p.faint = false; this.make(id); this.o.log("grow " + id); this.put(); }
  /** Makes place for this one: the least important one shrinks, then a new collage, or a free spot if the person placed things by hand. */
  make(id) {
    const me = this.all.get(id); this.touch(id);
    while (this.full.length > this.room) this.dim(this.weakest(id));
    const mine = this.full.filter((p) => p.mine && p !== me);
    if (!mine.length) this.compose(this.full); else { const t = this.slots(this.full); Object.assign(me, t.get(me)); this.settle(mine); if (me.faint) { me.faint = false; this.settle([me]); } }
  }
  dim(p) { p.faint = true; p.mine = false; p.at = performance.now(); }
  weakest(but) { return this.full.filter((p) => p.id !== but).sort((a, b) => this.o.busy(a.id) - this.o.busy(b.id) || a.at - b.at)[0]; }
  /** Forgotten panels: first barely visible, then gone. Never one that is working, held, placed by hand, or alone. */
  forget(now = performance.now()) {
    if (this.grab) return; for (const p of this.open) if (this.o.busy(p.id)) p.at = now;
    const old = this.full.filter((p) => !p.mine && now - p.at > IDLE).sort((a, b) => a.at - b.at)[0]; if (old && this.full.length > 1) { this.shrink(old.id); this.all.get(old.id).at = now; }
    for (const p of this.open) if (p.faint && now - p.at > FAINT) { this.hide(p.id); this.o.left(p.id); }
  }

  // ---------- the collage ----------
  /** One slot for each panel, tall things in tall places. Not the collage that was just used. */
  slots(list) {
    const a = this.area, set = (a.w < a.h * 1.25 ? UP : WIDE)[Math.min(3, list.length)] ?? [], rnd = this.o.random; let best = null;
    set.forEach((t, i) => { for (const flip of [0, 1]) {
      const key = `${list.length}-${i}-${flip}`; if (this.last.includes(key)) continue;
      const s = t.map(([x, y, w, h]) => ({ x: a.x + (flip ? 1 - x - w : x) * a.w + GAP / 2, y: a.y + y * a.h + GAP / 2, w: w * a.w - GAP, h: h * a.h - GAP }));
      for (const o of orders(s.length)) {
        const cost = list.reduce((c, p, n) => { const r = s[o[n]], ratio = r.w / r.h, like = LIKES[p.id]; return c + (like === "tall" ? Math.max(0, ratio - .85) : like === "wide" ? Math.max(0, 1.15 - ratio) : .1) + (r.w < MIN_W || r.h < MIN_H ? 5 : 0); }, 0) + rnd() * .55;
        if (!best || cost < best.cost) best = { cost, key, at: o.map((n) => s[n]) };
      }
    } });
    if (best) this.last = [best.key, ...this.last].slice(0, 3); return new Map(list.map((p, n) => [p, best?.at[n] ?? { x: a.x, y: a.y, w: a.w * .6, h: a.h * .6 }]));
  }
  compose(list) { for (const [p, r] of this.slots(list)) { Object.assign(p, r); p.mine = false; } }
  fit(p) { const a = this.area; p.w = clamp(p.w, MIN_W, a.w); p.h = clamp(p.h, MIN_H, a.h); p.x = clamp(p.x, a.x, a.x + a.w - p.w); p.y = clamp(p.y, a.y, a.y + a.h - p.h); return p; }
  /** The panels in `firm` stay. Every other one gets out of the way: the nearest free spot, a bit smaller or another shape if it must, else it shrinks. */
  settle(firm) {
    const a = this.area, down = firm.map((p) => this.fit(p));
    for (const p of this.full.filter((q) => !firm.includes(q)).sort((x, y) => (y.mine || 0) - (x.mine || 0) || y.at - x.at)) {
      this.fit(p); if (!down.some((d) => hit(p, d))) { down.push(p); continue; }
      let best = null;
      for (const [fw, fh] of [[1, 1], [.85, .85], [.7, 1.2], [1.25, .65], [.7, .7], [.55, 1.1], [1.1, .5], [.5, .5], [.4, .9], [1.5, .35]]) {
        const w = Math.min(a.w, p.w * fw), h = Math.min(a.h, p.h * fh); if (w < MIN_W || h < MIN_H) continue;
        const xs = [p.x, a.x, a.x + a.w - w], ys = [p.y, a.y, a.y + a.h - h]; for (const d of down) xs.push(d.x - w - GAP, d.x + d.w + GAP, d.x), ys.push(d.y - h - GAP, d.y + d.h + GAP, d.y);
        for (const x of xs) for (const y of ys) { if (x < a.x - 1 || y < a.y - 1 || x + w > a.x + a.w + 1 || y + h > a.y + a.h + 1) continue; const r = { x, y, w, h }; if (down.some((d) => hit(r, d))) continue;
          const cost = Math.hypot(x + w / 2 - p.x - p.w / 2, y + h / 2 - p.y - p.h / 2) + (1 - Math.min(1, (w * h) / (p.w * p.h))) * 420; if (!best || cost < best.cost) best = { cost, r }; }
      }
      if (best) { Object.assign(p, best.r); down.push(p); } else this.dim(p);
    }
  }
  /** Writes every place to the page. The faint ones float near the voice, each a bit different. */
  put() {
    const orb = this.o.orb(); let n = 0;
    for (const p of this.open) {
      let t = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
      if (p.faint) { const s = Math.max(.1, TOUCH / p.w, TOUCH / p.h), side = n % 2 ? 1 : -1, far = 92 + Math.floor(n / 2) * 62 + (n % 3) * 9; t = `translate(${(orb.x + side * far - p.w * s / 2).toFixed(1)}px,${(orb.y - 8 - (n % 2) * 14 - p.h * s / 2).toFixed(1)}px) rotate(${side * -4}deg) scale(${s.toFixed(3)})`; n++; }
      Object.assign(p.el.style, { transform: t, width: `${p.w}px`, height: `${p.h}px` }); p.el.classList.toggle("faint", p.faint); p.el.children[2].tabIndex = p.faint ? -1 : 0;
      p.el.setAttribute("aria-label", p.faint ? `${this.o.names[p.id]}, small. Press Enter to open it.` : `${this.o.names[p.id]}. Arrow keys move it.`);
    }
    this.o.log("layout");
  }
  refit() { while (this.full.length > this.room) this.dim(this.weakest()); const mine = this.full.filter((p) => p.mine); if (mine.length) this.settle(mine.slice(0, 1)); else this.compose(this.full); this.put(); }
  paint(id) { const p = this.all.get(id); if (p) this.o.draw[id]?.(p.body, { w: p.body.clientWidth, h: p.body.clientHeight }); }

  // ---------- by voice ----------
  arrange({ panel, place = "", size = "", shape = "" }) {
    if (panel === "everything") { if (size === "tiny") this.full.forEach((p) => this.dim(p)); else { for (const p of this.open) p.mine = false; this.compose(this.full); } return this.put(); }
    if (!this.all.has(panel)) this.show(panel); const p = this.all.get(panel), a = this.area, up = a.w < a.h * 1.25; if (size === "tiny") return this.shrink(panel);
    if (p.faint) { p.faint = false; this.make(panel); } this.touch(panel); const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const to = { small: up ? [.42, .36] : [.2, .5], medium: up ? [.6, .5] : [.32, .7], large: up ? [.96, .68] : [.52, .96], full: [1, 1] }[size], k = { bigger: 1.4, smaller: .7 }[size];
    if (to) p.w = to[0] * a.w, p.h = to[1] * a.h;
    if (k) { if (k < 1 && (p.w * k < MIN_W * .8 || p.h * k < MIN_H * .8)) return this.shrink(panel); p.w = Math.min(a.w, p.w * k); p.h = Math.min(a.h, p.h * k); }
    if (shape) { const ratio = { tall: .6, wide: 1.8, square: 1 }[shape] || p.w / p.h, area = p.w * p.h; p.w = Math.min(a.w, Math.sqrt(area * ratio)); p.h = Math.min(a.h, p.w / ratio); p.w = Math.min(p.w, p.h * ratio); }
    p.x = /left/.test(place) ? a.x : /right/.test(place) ? a.x + a.w - p.w : /center|middle/.test(place) ? a.x + (a.w - p.w) / 2 : cx - p.w / 2;
    p.y = /top/.test(place) ? a.y : /bottom/.test(place) ? a.y + a.h - p.h : /^(center|middle)$/.test(place) ? a.y + (a.h - p.h) / 2 : cy - p.h / 2;
    p.mine = true; this.settle([p]); this.put();
  }

  // ---------- by hand ----------
  hold(p) {
    const el = p.el, pts = new Map();
    el.addEventListener("pointerdown", (e) => {
      if (e.button) return; if (e.isPrimary) { pts.clear(); if (this.grab) this.grab.p.el.classList.remove("held", "going"); this.grab = null; }   // a new first finger: nothing old can be left over
      pts.set(e.pointerId, e); this.touch(p.id); const grip = !!e.target.closest(".grip");
      if (pts.size === 1 && !this.grab) this.grab = { p, grip, x: e.clientX, y: e.clientY, from: { ...p }, base: this.open.map((q) => [q, { x: q.x, y: q.y, w: q.w, h: q.h, faint: q.faint }]), moved: false };
      else if (pts.size === 2 && this.grab?.p === p && !p.faint) { const [a, b] = [...pts.values()]; Object.assign(this.grab, { pinch: [Math.abs(a.clientX - b.clientX), Math.abs(a.clientY - b.clientY)], from: { ...p }, moved: true }); this.lift(el, pts); }
    });
    el.addEventListener("pointermove", (e) => {
      const g = this.grab; if (!pts.has(e.pointerId) || g?.p !== p) return; pts.set(e.pointerId, e); if (p.faint && !g.moved) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!g.moved) { if (Math.hypot(dx, dy) < 7) return; g.moved = true; this.lift(el, pts); }
      const f = g.from; for (const [q, b] of g.base) if (q !== p && this.all.has(q.id)) Object.assign(q, b);                 // the others start from where they were, so they come back when there is room again
      if (g.pinch && pts.size > 1) { const [a, b] = [...pts.values()], w = f.w + Math.abs(a.clientX - b.clientX) - g.pinch[0], h = f.h + Math.abs(a.clientY - b.clientY) - g.pinch[1]; Object.assign(p, { w, h, x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2 }); g.tiny = w < MIN_W * .75 || h < MIN_H * .75; }
      else if (g.grip) { p.w = Math.min(f.w + dx, this.area.x + this.area.w - f.x); p.h = Math.min(f.h + dy, this.area.y + this.area.h - f.y); g.tiny = f.w + dx < MIN_W * .75 || f.h + dy < MIN_H * .75; }
      else if (!g.pinch) { p.x = f.x + dx; p.y = f.y + dy; }
      el.classList.toggle("going", !!g.tiny); p.mine = true; this.settle([p]); this.put();
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return; const g = this.grab; if (g?.p !== p || pts.size) return; this.grab = null; el.classList.remove("held", "going");
      if (g.moved) { this.block = performance.now() + 350; if (g.tiny) this.shrink(p.id); this.o.log(`by hand ${p.id}`); this.put(); } else if (p.faint && e.type === "pointerup") this.grow(p.id);
    };
    // heard on the whole page: what is under the finger may be rewritten while it is held
    for (const t of ["pointerup", "pointercancel"]) addEventListener(t, end, { signal: this.off.signal });
    el.addEventListener("click", (e) => { if (performance.now() < (this.block || 0) || p.faint) { e.preventDefault(); e.stopPropagation(); } }, true);   // letting go after a drag is not a tap
    el.addEventListener("dragstart", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if (p.faint) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.grow(p.id); } return; }
      const d = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key]; if (!d) return; e.preventDefault(); this.touch(p.id);
      if (e.target.closest(".grip")) p.w += d[0], p.h += d[1]; else if (e.target === el) p.x += d[0], p.y += d[1]; else return; p.mine = true; this.settle([p]); this.put();
    });
  }
  lift(el, pts) { el.classList.add("held"); for (const id of pts.keys()) try { el.setPointerCapture(id); } catch {} }
  remove() { this.off.abort(); clearInterval(this.tick); removeEventListener("resize", this.onsize); this.eye.disconnect(); this.el.remove(); }
}
function orders(n) { const out = [], go = (a, b) => b.length ? b.forEach((x, i) => go([...a, x], b.filter((_, j) => j !== i))) : out.push(a); go([], [...Array(n).keys()]); return out; }

/** Tiles that fill a box completely: one long row in a wide panel, a column in a narrow one. The last tile takes what is left of its row.
 *  Returns how many tiles have room. */
export function tiles(box, n, { w, h }, gap = 8, least = 46) {
  const most = Math.max(1, Math.floor((w + gap) / (least + gap))) * Math.max(1, Math.floor((h + gap) / (least + gap))), m = Math.min(n, most); let best = null;
  for (let c = 1; c <= m; c++) { const r = Math.ceil(m / c), tw = (w - gap * (c - 1)) / c, th = (h - gap * (r - 1)) / r, spare = c * r - m, cost = Math.abs(Math.log(tw / th)) + (Math.min(tw, th) < least - 1 ? 9 : 0) + spare * .3; if (!best || cost < best.cost) best = { cost, c, th, spare }; }
  box.style.gridTemplateColumns = `repeat(${best.c}, minmax(0, 1fr))`; box.style.gridAutoRows = `${Math.max(0, best.th)}px`; box.style.setProperty("--last", best.spare + 1); return m;
}
