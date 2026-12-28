// Watch and talk. The video plays, the microphone listens. A sentence sticks to the second at which it began; when paused, the finger draws.
import { Ear } from "./ear.js";
import { svg, esc } from "./video.js";
const INK = "#19ff8c", SHOT = 480;

export class Watch {
  constructor(root, v, o) {
    Object.assign(this, { v, o, notes: [], past: [], line: [], mark: null, stroke: null });
    root.innerHTML = `<div class="stage"><video playsinline loop crossorigin="anonymous" preload="auto"></video><canvas></canvas>
<div class="top"><button class="close" aria-label="Close">${svg("x")}</button><button class="lis off"><u><i></i><i></i><i></i></u><span>Tap to start</span></button><div class="count" aria-live="polite"></div></div>
<div class="low"><div class="cap" dir="auto" aria-live="polite"><span>Watch, and say what you don't like.</span></div><form class="type" hidden><input dir="auto" enterkeyhint="send" autocomplete="off" placeholder="Or type it here" aria-label="Type a note"><button aria-label="Send">${svg("send")}</button></form>
<div class="line" role="slider" aria-label="Position in the video" tabindex="0"><b></b></div><div class="two"><button class="pp">Play</button><button class="main dn">I'm done</button></div></div></div>`;
    const q = (s) => root.querySelector(s); this.q = q; this.stage = q(".stage"); this.vid = q("video"); this.ink = q("canvas"); this.vid.src = v.url;
    q(".close").onclick = () => o.close(); q(".dn").onclick = () => this.done(); q(".pp").onclick = () => (this.vid.paused ? this.play() : this.pause()); q(".lis").onclick = () => this.listenTap();
    q(".type").onsubmit = (e) => { e.preventDefault(); const i = q(".type input"), t = i.value.trim(); if (!t) return; i.value = ""; const at = this.vid.currentTime; this.push({ words: t, sec: at, began: at, frames: this.frames(at) }); };
    this.vid.onplay = () => { q(".pp").textContent = "Pause"; q(".type").hidden = true; this.stage.classList.remove("draw"); this.wipe(); }; this.vid.onpause = () => { q(".pp").textContent = "Play"; q(".type").hidden = false; this.stage.classList.add("draw"); };
    this.vid.onerror = () => o.toast("This video can't be played here."); this.scrub(q(".line")); this.pen();
    this.loop = setInterval(() => this.tick(), 100); o.server({ do: "notes", video: v.id }).then((r) => { this.notes = r.notes; this.paint(); }).catch(() => {});
  }
  close() { this.gone = true; clearInterval(this.loop); this.ear?.close(); this.voice?.pause(); this.vid.pause(); this.vid.removeAttribute("src"); this.vid.load(); }

  // ---------- playing ----------
  async listenTap() { if (!this.ear) return this.play(); this.ear.mute(!this.ear.muted); this.sign(); }
  async play() { this.vid.volume = 1; const p = this.vid.play().catch(() => {}); if (!this.ear && !this.noMic) await this.open(); await p; }
  pause() { this.vid.pause(); }
  async open() {
    const e = new Ear({ loud: () => !this.vid.paused && !this.vid.muted && this.vid.volume > 0.05, level: (l) => { this.level = l; },
      began: () => { this.start = { sec: this.vid.currentTime, frames: this.frames(this.vid.currentTime) }; this.vid.volume = 0.12; this.cap("…"); }, nothing: () => { this.vid.volume = 1; this.cap(""); },
      said: (audio) => { this.vid.volume = 1; const s = this.start ?? { sec: this.vid.currentTime, frames: [] }; this.push({ audio, sec: this.vid.currentTime, began: s.sec, frames: s.frames }); } });
    this.ear = e; try { await e.open(); } catch { this.ear = null; this.noMic = true; this.o.toast("The microphone is off. Pause to type a note, or allow it in your browser.", 6000); } if (this.gone) e.close(); this.sign();
  }
  sign() { if (this.gone) return; const l = this.q(".lis"), on = this.ear && !this.ear.muted; l.classList.toggle("off", !on); l.querySelector("span").textContent = on ? (this.busy ? "Looking" : "Listening") : this.ear ? "Muted" : this.noMic ? "Mic is off" : "Tap to start"; }
  tick() {
    const t = this.vid.currentTime, L = this.vid.duration || this.v.seconds || 1; this.q(".line b").style.width = `${(t / L) * 100}%`; this.q(".line").setAttribute("aria-valuetext", `${Math.floor(t)} seconds`);
    if (this.ear && !this.ear.muted) this.q(".lis").querySelectorAll("i").forEach((b, i) => (b.style.height = `${5 + Math.min(13, (this.level || 0) * [11, 16, 9][i])}px`));
    if (!this.vid.paused && performance.now() - (this.lastPic || 0) > 400) { this.lastPic = performance.now(); const p = this.photo(t); if (p) { this.past.push(p); if (this.past.length > 8) this.past.shift(); } }
  }

  // ---------- what it sees ----------
  box() { const w = this.stage.clientWidth, h = this.stage.clientHeight, k = Math.min(w / (this.vid.videoWidth || 9), h / (this.vid.videoHeight || 16)), W = (this.vid.videoWidth || 9) * k, H = (this.vid.videoHeight || 16) * k; return { x: (w - W) / 2, y: (h - H) / 2, w: W, h: H }; }
  /** The picture that is on the screen now, small, with the drawing on it when there is one. */
  photo(sec, mark) {
    if (!this.vid.videoWidth) return null; const c = (this.cam ??= document.createElement("canvas")), k = Math.min(1, SHOT / this.vid.videoWidth); c.width = this.vid.videoWidth * k; c.height = this.vid.videoHeight * k; const g = c.getContext("2d"); g.drawImage(this.vid, 0, 0, c.width, c.height);
    if (mark) this.lines(g, mark.lines, 0, 0, c.width, c.height, 5); try { return { sec: +sec.toFixed(2), data: c.toDataURL("image/jpeg", 0.8).split(",")[1] }; } catch { return null; }
  }
  /** Three moments: just before they spoke (people react late), the moment itself, and the marked one. */
  frames(sec) { const now = this.photo(sec, this.mark), before = this.past.filter((p) => p.sec < sec - 0.9 && p.sec > sec - 2.6).at(-1); return [before && { ...before, what: "a moment before" }, now && { ...now, what: this.mark ? "with their drawing" : "when they spoke" }].filter(Boolean); }

  // ---------- the pen ----------
  pen() {
    const at = (e) => { const r = this.ink.getBoundingClientRect(), b = this.box(); return [Math.min(1, Math.max(0, (e.clientX - r.left - b.x) / b.w)), Math.min(1, Math.max(0, (e.clientY - r.top - b.y) / b.h))]; };
    this.ink.onpointerdown = (e) => { if (!this.vid.paused) return; this.ink.setPointerCapture(e.pointerId); this.stroke = [at(e)]; this.lanes = [...(this.mark?.lines ?? []), this.stroke]; };
    this.ink.onpointermove = (e) => { if (this.stroke) { this.stroke.push(at(e)); this.draw(this.lanes); } };
    this.ink.onpointerup = this.ink.onpointercancel = () => { if (!this.stroke) return; const s = this.stroke; this.stroke = null; if (s.length < 5) return this.draw(this.mark?.lines ?? []); const p = this.lanes.flat(), xs = p.map((a) => a[0]), ys = p.map((a) => a[1]); this.mark = { sec: +this.vid.currentTime.toFixed(2), x: Math.min(...xs), x2: Math.max(...xs), y: Math.min(...ys), y2: Math.max(...ys), lines: this.lanes.map((l) => l.filter((_, i) => i % 2 === 0).map((a) => a.map((n) => +n.toFixed(3)))) }; this.cap("What should happen here?"); };
  }
  lines(g, l, x, y, w, h, width) { g.strokeStyle = INK; g.lineWidth = width; g.lineCap = g.lineJoin = "round"; for (const s of l) { g.beginPath(); s.forEach((p, i) => g[i ? "lineTo" : "moveTo"](x + p[0] * w, y + p[1] * h)); g.stroke(); } }
  draw(l) { const r = devicePixelRatio || 1, w = this.stage.clientWidth, h = this.stage.clientHeight; this.ink.width = w * r; this.ink.height = h * r; const g = this.ink.getContext("2d"), b = this.box(); g.scale(r, r); this.lines(g, l, b.x, b.y, b.w, b.h, 5); }
  wipe() { this.mark = null; this.lanes = null; this.draw([]); }

  // ---------- talking ----------
  cap(t, ok = false) { if (this.gone) return; const c = this.q(".cap"); c.classList.toggle("ok", ok); c.innerHTML = `<span dir="auto">${esc(t)}</span>`; }
  /** One sentence at a time, in order, so a correction never arrives before the thing it corrects. */
  push(x) { this.line.push({ ...x, paused: this.vid.paused, mark: this.mark, frames: this.mark && this.vid.paused ? [this.photo(this.vid.currentTime, this.mark)].filter(Boolean) : x.frames }); if (!this.busy) this.work(); }
  async work() {
    this.busy = true; this.sign();
    while (this.line.length && !this.gone) {
      const x = this.line.shift(); try {
        const r = await this.o.server({ do: "say", video: this.v.id, talk: this.talk, ...x }); if (this.gone) return; this.talk = r.talk; if (x.mark && r.did?.length) this.wipe(); this.notes = r.notes; this.paint();
        if (!r.words) this.cap(""); else if (r.reply) { this.cap(r.reply); if (r.aloud) this.speak(r.reply); } else if (r.did?.length) { const n = r.notes.find((k) => k.n === r.did.at(-1).n); this.cap(n ? short(n.meaning) : "Removed.", true); setTimeout(() => !this.busy && this.cap(""), 5000); } else this.cap("");
        if (r.do === "pause") this.pause(); if (r.do === "play") this.play(); if (r.do === "back") { this.vid.currentTime = Math.max(0, (x.began ?? 3) - 3); this.play(); } if (r.do === "done" && !this.line.length) { this.busy = false; return this.done(true); }
      } catch (e) { this.cap(""); this.o.toast(e.message); }
    }
    this.busy = false; this.sign();
  }
  /** It speaks only when it was asked something. Its own voice never comes back through the microphone. */
  async speak(text) {
    try { const { audio, mime } = await this.o.server({ do: "voice", text }); if (this.gone) return; const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000, raw = atob(audio), n = raw.length, b = new ArrayBuffer(44 + n), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }; w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n, true); for (let i = 0; i < n; i++) v.setUint8(44 + i, raw.charCodeAt(i));
      const a = (this.voice = new Audio(URL.createObjectURL(new Blob([b], { type: "audio/wav" })))), was = this.ear?.muted; if (this.ear && !was) this.ear.mute(true); const vol = this.vid.volume; this.vid.volume = 0.1; const end = () => { this.vid.volume = vol; if (this.ear && !was && !this.gone) setTimeout(() => { this.ear?.mute(false); this.sign(); }, 250); }; a.onended = a.onerror = end; await a.play().catch(end); } catch {}
  }
  paint() { if (this.gone) return; const L = this.vid.duration || this.v.shots?.length || this.v.seconds || 1, n = this.notes.length; this.q(".count").textContent = n ? `${n} ${n === 1 ? "note" : "notes"}` : ""; this.q(".line").querySelectorAll("s").forEach((s) => s.remove()); for (const x of this.notes) { const s = document.createElement("s"); s.style.left = `${Math.min(100, (x.sec / L) * 100)}%`; if (x.kind !== "change") s.className = "keep"; this.q(".line").append(s); } }
  scrub(l) { const to = (e) => { const r = l.getBoundingClientRect(); this.wipe(); this.vid.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (this.vid.duration || 0); }; let d = false; l.onpointerdown = (e) => { d = true; l.setPointerCapture(e.pointerId); to(e); }; l.onpointermove = (e) => d && to(e); l.onpointerup = l.onpointercancel = () => (d = false); l.onkeydown = (e) => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { this.vid.currentTime = Math.max(0, this.vid.currentTime + k); e.preventDefault(); } }; }
  async done(said = false) { this.pause(); if (!said && this.busy) { this.cap("Finishing your last note…"); const t = Date.now(); while (this.busy && !this.gone && Date.now() - t < 20000) await new Promise((ok) => setTimeout(ok, 200)); } if (!this.gone) this.o.done(); }
}
const short = (s) => (s.length > 110 ? `${s.slice(0, 107).replace(/\s+\S*$/, "")}…` : s);
