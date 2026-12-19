// Estalon Live · drawing on a picture during the call (Desk #928). A pen on every open picture and photo: the finger draws, and half a second after it
// lifts, Estalon has the picture with the mark before its eyes. So "fix this here" needs no explaining. Marks are kept in the picture's own measure
// (0 to 1), so they stay on their place when the panel moves or changes its size.
const INK = "#19ff8c", el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
const PENCIL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 3L8 18.500 4 20z"/></svg>';

export class Pen {
  /** @param o {seen: (id, words, jpeg) => void, front: (id) => void, repaint: (id) => void, name: (id) => text} */
  constructor(o) { Object.assign(this, o); this.marks = new Map(); this.on = null; }
  has(id) { return !!this.marks.get(id)?.length; }
  clear(id) { this.marks.delete(id); this.repaint(id); }
  start(id) { const was = this.on; this.on = id; if (was && was !== id) this.repaint(was); this.front(id); this.repaint(id); }
  stop() { const was = this.on; this.on = null; if (was) this.repaint(was); }

  /** Puts the pen, the ink and the two buttons on a picture that is shown in `body`. Called at every paint. */
  dress(id, body, img, size) {
    if (!img?.naturalWidth) return; const draws = this.on === id; body.classList.toggle("drawing", draws);
    let ink = body.querySelector("canvas.ink"); if (!ink) { ink = el("canvas", { className: "ink" }); body.append(ink); this.listen(id, ink, img); }
    if (body.penFor !== `${draws}${size.small}`) {
      body.querySelector(".pens")?.remove(); body.penFor = `${draws}${size.small}`;
      if (!size.small) { const b = draws ? [el("button", { type: "button", textContent: "Clear", onclick: () => this.clear(id) }), el("button", { type: "button", className: "done", textContent: "Done", onclick: () => this.stop() })] : [el("button", { type: "button", className: "pen", innerHTML: PENCIL, onclick: () => this.start(id) })]; if (!draws) b[0].setAttribute("aria-label", `Draw on ${this.name(id)}`); body.append(el("div", { className: "pens" }, ...b)); }
    }
    this.paintInk(id, ink, img, size);
  }
  /** Where the picture really lies inside the panel: whole, centred. */
  lies(img, w, h) { const k = Math.min(w / img.naturalWidth, h / img.naturalHeight), W = img.naturalWidth * k, H = img.naturalHeight * k; return { x: (w - W) / 2, y: (h - H) / 2, w: W, h: H }; }
  paintInk(id, ink, img, { w, h }) { const r = devicePixelRatio || 1; if (ink.width !== Math.round(w * r) || ink.height !== Math.round(h * r)) { ink.width = Math.round(w * r); ink.height = Math.round(h * r); } const g = ink.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); if (this.on === id || this.has(id)) this.stroke(g, this.marks.get(id), this.lies(img, w, h)); }
  stroke(g, list, b) { g.lineCap = g.lineJoin = "round"; for (const pass of [["rgba(0,0,0,.55)", 1.7], [INK, 1]]) for (const s of list ?? []) { g.strokeStyle = pass[0]; g.lineWidth = Math.max(4, b.w * .011) * pass[1]; g.beginPath(); s.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](b.x + x * b.w, b.y + y * b.h)); if (s.length === 1) g.lineTo(b.x + s[0][0] * b.w + .1, b.y + s[0][1] * b.h); g.stroke(); } }
  listen(id, ink, img) {
    let now = null, finger = null; const at = (e) => { const q = ink.getBoundingClientRect(), b = this.lies(img, q.width, q.height), c = (v) => Math.max(0, Math.min(1, v)); return [c((e.clientX - q.left - b.x) / b.w), c((e.clientY - q.top - b.y) / b.h)]; }, show = () => { const q = ink.getBoundingClientRect(); this.paintInk(id, ink, img, { w: q.width, h: q.height }); };
    ink.addEventListener("pointerdown", (e) => { if (this.on !== id) return; e.stopPropagation(); e.preventDefault(); if (finger !== null) return; finger = e.pointerId; clearTimeout(this.soon); ink.setPointerCapture(finger); now = [at(e)]; (this.marks.get(id) ?? this.marks.set(id, []).get(id)).push(now); show(); });
    ink.addEventListener("pointermove", (e) => { if (e.pointerId !== finger || !now) return; for (const q of e.getCoalescedEvents?.() ?? [e]) { const p = at(q), l = now.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > .003) now.push(p); } show(); });
    const up = (e) => { if (e.pointerId !== finger) return; finger = null; now = null; this.soon = setTimeout(() => this.has(id) && this.seen(id, this.where(id), this.copy(id, img, 1024)), 600); };
    ink.addEventListener("pointerup", up); ink.addEventListener("pointercancel", up);
  }
  /** The marked place in words: the voice hears it, and the log keeps it. */
  where(id) {
    const all = (this.marks.get(id) ?? []).flat(); if (!all.length) return ""; const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys), pc = (v) => Math.round(v * 100), third = (v, n) => n[v < .36 ? 0 : v > .64 ? 2 : 1];
    return `${this.marks.get(id).length} mark${this.marks.get(id).length === 1 ? "" : "s"}, ${third((c + d) / 2, ["top", "middle", "bottom"])} ${third((a + b) / 2, ["left", "centre", "right"])} as seen: from ${pc(a)}% to ${pc(b)}% across and ${pc(c)}% to ${pc(d)}% down`;
  }
  /** The picture with the marks on it, as a plain base64 jpeg. */
  copy(id, img, most) { const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight)), c = el("canvas", { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height); this.stroke(g, this.marks.get(id), { x: 0, y: 0, w: c.width, h: c.height }); return c.toDataURL("image/jpeg", .9).split(",")[1]; }
}
