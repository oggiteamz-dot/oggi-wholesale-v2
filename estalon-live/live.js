// Estalon Live — the call itself (Phase 0, Desk #928). One Call = microphone + loudspeaker + one or two live sessions.
// Nothing private is here: the model's instructions, voice and tools are locked inside the short-lived key the server makes.

import { Guard } from "./guard.js";
import { SideLog } from "./sidelog.js";

const FN = "https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-live-next";   // the server copy of Dec 20. The one before, estalon-live (version 14), is untouched and goes with the page of Dec 19
const WS = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

/** Waiting that keeps its pace when the page is in the background (a plain timer there slows down to once a second). */
const clock = new Worker(new URL("./tick.js", import.meta.url)), due = new Set();
clock.onmessage = () => { const t = performance.now(); for (const d of due) if (t >= d.at) { due.delete(d); d.ok(); } };
export const sleep = (ms) => new Promise((ok) => due.add({ at: performance.now() + ms, ok }));
export const onTick = (fn) => clock.addEventListener("message", fn);

export async function server(code, body, keepalive = false) {
  const r = await fetch(FN, { method: "POST", headers: { "content-type": "application/json", "x-estalon-code": code }, body: JSON.stringify(body), keepalive });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `server ${r.status}`);
  return j;
}
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };

/** One connection to the live voice. */
class Session {
  constructor(name, on) { this.name = name; this.on = on; this.ready = false; this.usage = null; }
  async open(code, opts) {
    const t0 = performance.now();
    const { token, model, prices, log } = await server(code, { do: "token", ...opts });
    const t1 = performance.now();
    await new Promise((ok, no) => {
      const ws = this.ws = new WebSocket(`${WS}?access_token=${encodeURIComponent(token)}`);
      ws.binaryType = "arraybuffer";
      const late = setTimeout(() => no(new Error("no answer from the voice")), 15000);
      ws.onopen = () => ws.send(JSON.stringify({ setup: { model } }));
      ws.onclose = (e) => { clearTimeout(late); this.ready = false; this.on.closed(this, e.code, e.reason); no(new Error(`closed ${e.code} ${e.reason}`)); };
      ws.onmessage = (e) => {
        const m = JSON.parse(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data));
        if (m.setupComplete) { clearTimeout(late); this.ready = true; ok(); return; }
        this.on.message(this, m);
      };
    });
    return { model, prices, log, key_ms: Math.round(t1 - t0), connect_ms: Math.round(performance.now() - t1) };
  }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  /** What is still waiting to leave the phone, in bytes. */
  get stuck() { return this.ws?.bufferedAmount || 0; }
  audio(pcm) { this.send({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: b64(pcm) } } }); }
  /** A silent note: the voice knows it, and does not answer it. */
  note(text) { this.send({ clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete: false } }); }
  /** Pictures put before its eyes, each with its name. `answer`: it may say something about them now. */
  show(text, pics, answer = false) { this.seen ??= new Set(); for (const p of pics) this.seen.add(p.id); this.send({ clientContent: { turns: [{ role: "user", parts: [{ text }, ...pics.flatMap((p) => [{ text: `${p.id}:` }, { inlineData: { mimeType: "image/jpeg", data: p.data } }])] }], turnComplete: answer } }); }
  close() { this.ready = false; try { this.ws.close(1000); } catch {} }
}

export class Call {
  /**
   * @param {object} o code, lang, voice, quiet (no sound on the loudspeaker, only in the recording), swapAfter (seconds), onEvent
   */
  constructor(o) {
    this.o = { lang: "en", voice: "Kore", ...o };
    this.events = []; this.t0 = performance.now(); this.panels = []; this.brief = {};
    this.record = []; this.level = { me: 0, estalon: 0 };
    this.side = new SideLog({ code: this.o.code, name: this.o.log || `once-${crypto.randomUUID().slice(0, 8)}`, record: () => this.record, things: () => this.o.things?.() ?? [], change: () => this.o.onLog?.(), paid: (usd) => (this.extra = (this.extra || 0) + usd),
      back: (text) => { this.ev("subject_back", { text: text.slice(0, 60) }); this.active?.note(`[screen] This subject is talked about again. Its card, in full:\n${text}`); }, trouble: (why) => this.ev("log_waits", { why }) });
    this.nextAt = 0; this.sources = new Set(); this.talking = false; this.lastVoice = 0; this.lastMe = 0; this.swaps = 0;
  }
  now() { return (performance.now() - this.t0) / 1000; }
  ev(type, data = {}) { const e = { t: +this.now().toFixed(3), type, ...data }; this.events.push(e); this.o.onEvent?.(e); return e; }

  // ---------- sound ----------
  async sound() {
    const ctx = this.ctx = new AudioContext({ latencyHint: "interactive" });
    await ctx.resume();
    await ctx.audioWorklet.addModule(new URL("./mic-worklet.js", import.meta.url));
    this.out = ctx.createGain();                           // everything Estalon says
    this.tape = ctx.createMediaStreamDestination();        // what the recording hears: both sides
    this.out.connect(this.tape);
    if (!this.o.quiet) this.out.connect(ctx.destination);
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 512; this.out.connect(this.meter);
    this.mic = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 });
    this.mic.port.onmessage = ({ data }) => this.heard(data);
    this.micIn = ctx.createGain(); this.micIn.connect(this.mic);
  }
  /** The real microphone. Echo cancelling is ON here on purpose (the voice-note recorder keeps it off; this one is separate). */
  async openMic() {
    const s = this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const n = this.ctx.createMediaStreamSource(s); n.connect(this.micIn); if (this.o.tapeMic !== false) n.connect(this.tape);
    this.ev("mic", { settings: s.getAudioTracks()[0].getSettings() });
  }
  /** A spoken line from a file, as if the person said it. Resolves when it ends. */
  async say(buffer, text = "") {
    const n = this.ctx.createBufferSource(); n.buffer = buffer; n.connect(this.micIn); n.connect(this.tape);
    this.ev("me_start", { text }); n.start();
    await new Promise((ok) => (n.onended = ok));
    this.meEnd = performance.now(); this.waitingFirst = true; this.ev("me_end", { text });
  }
  heard({ pcm, level }) {
    this.level.me = level; if (level > 0.012) this.lastMe = performance.now();
    if (!this.active?.ready || this.muted) return;
    if (this.active.stuck > 120000 && level < 0.012) return;                  // a slow line: silence is not worth sending, words are
    if (!this.stream) return this.active.audio(pcm);                         // a scripted line has no loudspeaker in it
    const g = (this.guard ??= new Guard()).pass(pcm, level, this.speaking || !!this.mediaPlaying);
    if (g.began) { this.ev("talks_over", {}); this.out.gain.setTargetAtTime(0.25, this.ctx.currentTime, 0.03); }   // get quieter at once: the person is heard better
    else if (!g.over) this.out.gain.setTargetAtTime(1, this.ctx.currentTime, 0.1);
    for (const x of g.send) this.active.audio(x);
  }
  play(i16) {
    const ctx = this.ctx, f = new Float32Array(i16.length); for (let i = 0; i < f.length; i++) f[i] = i16[i] / 32768;
    const buf = ctx.createBuffer(1, f.length, 24000); buf.copyToChannel(f, 0);
    const n = ctx.createBufferSource(); n.buffer = buf; n.connect(this.out);
    const late = this.nextAt && this.nextAt < ctx.currentTime && this.inTurn ? ctx.currentTime - this.nextAt : 0;   // a hole inside a sentence
    if (late > 0.02) this.ev("gap", { ms: Math.round(late * 1000) });
    const at = Math.max(ctx.currentTime + (this.inTurn ? 0.005 : 0.16), this.nextAt); n.start(at); this.nextAt = at + buf.duration;
    this.inTurn = true; this.sources.add(n); n.onended = () => this.sources.delete(n);
    this.lastVoice = performance.now();
  }
  hush() { for (const n of this.sources) try { n.stop(); } catch {} this.sources.clear(); this.nextAt = 0; }
  get speaking() { return !!this.ctx && this.nextAt > this.ctx.currentTime + 0.02; }

  // ---------- what the voice sends ----------
  message(s, m) {
    if (s === this.active) this.heardAt = performance.now();
    const c = m.serverContent;
    if (m.usageMetadata) s.usage = m.usageMetadata, this.count(s, m.usageMetadata);
    if (m.goAway) { this.ev("go_away", { left: m.goAway.timeLeft }); this.swap("google is closing the line"); }
    if (m.toolCall) for (const f of m.toolCall.functionCalls ?? []) this.tool(s, f);
    if (!c) return;
    if (s !== this.active) return this.ev("stray", { from: s.name });       // the old or the waiting session never reaches the ear
    if (c.interrupted) { this.ev("interrupted", {}); this.hush(); this.inTurn = false; }
    if (c.inputTranscription?.text) this.words("me", c.inputTranscription.text);
    if (c.outputTranscription?.text) this.words("estalon", c.outputTranscription.text);
    for (const p of c.modelTurn?.parts ?? []) if (p.inlineData?.data) {
      if (this.waitingFirst) { this.waitingFirst = false; this.ev("answer", { ms: Math.round(performance.now() - this.meEnd) }); }
      if (!this.talking) { this.talking = true; this.ev("estalon_start"); }
      this.play(unb64(p.inlineData.data));
    }
    if (c.interrupted || (c.turnComplete && this.talking)) { this.cues(true); this.said = ""; this.moved = false; }
    if (c.interrupted) this.did = [];
    if (c.turnComplete && !this.talking && this.waiting?.length) { const w = this.waiting.length; sleep(1200).then(() => { if (!this.talking && this.waiting?.length >= w) this.cues(true); }); }
    if (c.turnComplete) { if (this.talking && this.heardSaid) { const said = this.heardSaid, did = this.did ?? [], asked = this.record.filter((r) => r.who === "me").at(-1)?.text ?? ""; this.heardSaid = ""; this.did = []; sleep(700).then(() => { this.side.feed(); if (s === this.active) this.o.truth?.({ said, asked, did: [...did, ...(this.did ?? [])] }); }); }
      this.inTurn = false; this.talking = false; this.ev("estalon_done", { sound_left: +Math.max(0, this.nextAt - this.ctx.currentTime).toFixed(2) }); }
  }
  words(who, text) {
    text = text.replace(/<\/?[a-z]{1,8}>/gi, "");                              // the written form of its speech sometimes carries a stray tag
    const last = this.record[this.record.length - 1];
    if (last?.who === who && !last.sealed) last.text += text; else this.record.push({ who, text, t: +this.now().toFixed(2), at: Date.now() });
    this.o.onWords?.(who, this.record[this.record.length - 1].text);
    if (who === "estalon") { this.said = (this.said || "") + text; this.heardSaid = (this.heardSaid || "") + text; this.cues(); }
  }
  /** Panels that wait for a word: done at the moment that word is HEARD, not when it arrives (the sound arrives early and queues up). */
  cues(all = false) {
    const plain = (x) => x.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim(), heard = plain(this.said || "");
    while (this.waiting?.length) {
      // the exact cue, else its longest word (people and models rephrase), else the end of the answer
      const c = this.waiting[0], cue = plain(c.args.cue || ""), word = cue.split(" ").sort((a, b) => b.length - a.length)[0], from = c.after || 0;
      if (!cue) { const stop = /[.!?]\s/.exec((this.said || "").slice(c.mark ?? 0)); if (!stop && !all) return; const end = (c.mark ?? 0) + (stop ? stop.index + 2 : 0); if (this.waiting[1]) this.waiting[1].mark = end; }
      let at = cue ? heard.indexOf(cue, from) : from; if (at < 0 && word.length > 3) at = heard.indexOf(word, from); if (at < 0 && !all) return;
      this.waiting.shift(); if (this.waiting[0]) this.waiting[0].after = at < 0 ? from : at + 1;
      sleep(Math.max(0, (this.nextAt - this.ctx.currentTime) * 1000)).then(() => c.done(this.panel(c.name, c.args, at < 0 ? "end" : "word")));
    }
  }
  panel(name, a, how = "now") {
    if (this.o.screen) { const mid = this.speaking, now = this.o.screen(name, a); this.ev("panel", { what: name, panel: a.panel, how, while_talking: mid }); return now; }   // a real call: the screen answers with what is really on it
    if (name === "screen") { for (const x of a.things ?? []) if (a.do !== "undo") this.panel(a.do === "close" ? "close_panel" : "open_panel", x, how); return; }
    const open = this.panels.includes(a.panel), mid = this.speaking;
    if (name === "open_panel" && !open) this.panels.push(a.panel); if (name === "close_panel") this.panels = this.panels.filter((p) => p !== a.panel);
    this.ev("panel", { what: name, panel: a.panel, how, while_talking: mid });
  }
  /** Things with a real answer: those of the page, and reading in the log. */
  act(name) { return this.o.acts?.[name] ?? { open_subject: (a) => this.side.subject(a.subject), search_call: (a) => this.side.find(a.words) }[name]; }
  count(s, u) {
    const all = u.promptTokenCount || (u.promptTokensDetails ?? []).reduce((a, x) => a + (x.tokenCount || 0), 0), by = (list, k) => (list ?? []).filter((x) => x.modality === k).reduce((a, x) => a + (x.tokenCount || 0), 0), g = (this.used ??= { text_in: 0, audio_in: 0, image_in: 0, text_out: 0, audio_out: 0, turns: 0 });
    if (all) { this.last = all; s.pics = by(u.promptTokensDetails, "IMAGE") + by(u.promptTokensDetails, "VIDEO"); s.size = all - s.pics; s.base ??= s.size; }   // how much talk this session is carrying now; pictures are counted apart, or a few photos would force a change of session
    g.text_in += by(u.promptTokensDetails, "TEXT"); g.audio_in += by(u.promptTokensDetails, "AUDIO"); g.image_in += by(u.promptTokensDetails, "IMAGE") + by(u.promptTokensDetails, "VIDEO");
    g.text_out += by(u.responseTokensDetails, "TEXT") + (u.thoughtsTokenCount || 0); g.audio_out += by(u.responseTokensDetails, "AUDIO"); g.turns++;
  }
  tool(s, f) {
    (this.did ??= []).push(f.name);
    const a = f.args ?? {}, done = (result) => s.send({ toolResponse: { functionResponses: [{ id: f.id, name: f.name, response: { result: result || "ok", scheduling: "SILENT" } }] } });
    if (f.name === "update_brief") { Object.assign(this.brief, a); if (this.o.showBrief && !this.panels.includes("brief")) this.panel("open_panel", { panel: "brief" }, "by itself"); this.o.onBrief?.(); }
    else if (this.act(f.name)) { this.ev("tool", { name: f.name, args: a }); const reply = (r, when = "WHEN_IDLE") => s.send({ toolResponse: { functionResponses: [{ id: f.id, name: f.name, response: { result: r, scheduling: when } }] } }); Promise.resolve().then(() => this.act(f.name)(a, s)).then((r) => reply(r ?? "ok", r?.silent ? "SILENT" : "WHEN_IDLE"), (e) => { this.ev("act_failed", { name: f.name, why: String(e.message || e) }); reply(`That did not work: ${e.message || e}. Tell the person plainly.`); }); return; }   // things the app really does; the answer is what really happened
    else if (f.name === "screen" || (this.o.screen && !/^(open|close)_panel$/.test(f.name))) { done(this.panel(f.name, a)); return this.ev("tool", { name: f.name, args: a }); }                 // moving and resizing: at once
    else if (a.cue || this.moved) { (this.waiting ??= []).push({ name: f.name, args: a, done }); return this.ev("tool", { name: f.name, args: a }); }   // the second and third move of one answer wait for their words
    else { this.moved = true; done(this.panel(f.name, a)); return this.ev("tool", { name: f.name, args: a }); }
    this.ev("tool", { name: f.name, args: a });
    done();
  }
  note(text) { this.ev("note", { text }); this.record.push({ who: "screen", text, t: +this.now().toFixed(2), at: Date.now() }); this.active?.note(`[screen] ${text}`); }

  /** Photos the voice should see. `say`: wait for a real pause, then it says one sentence about them. */
  async see(text, pics, say = false) {
    this.ev("see", { text, what: pics.map((p) => p.id) }); this.record.push({ who: "screen", text, t: +this.now().toFixed(2), at: Date.now() });
    if (say) await this.pause(4000); const s = this.active, free = !say || !(this.talking || this.speaking || this.waitingFirst); s?.show(`[screen${say && free ? `, say it in ${this.tongue()}` : ""}] ${text}`, pics, say && free);
  }
  /** The language the person used last, so that a message from the app never makes the voice change language by itself. */
  tongue() { const l = this.record.findLast((r) => r.who === "me" && r.text.trim()); return l && /[\u0600-\u06ff]/.test(l.text) ? "their Arabic" : "English"; }
  /** Something happened that the person is waiting for: said in a pause, never over somebody. */
  async tell(text) { this.ev("tell", { text }); this.record.push({ who: "screen", text, t: +this.now().toFixed(2), at: Date.now() }); const free = await this.pause(12000); this.active?.show(`[screen${free ? `, say it in ${this.tongue()}` : ""}] ${text}`, [], free); }
  async pause(max) { const t = performance.now(); while (performance.now() - t < max) { if (!this.talking && !this.speaking && !this.waitingFirst && performance.now() - this.lastMe > 900 && performance.now() - this.lastVoice > 700) return true; await sleep(50); } return false; }

  // ---------- sessions ----------
  make(name) { return new Session(name, { message: (s, m) => this.message(s, m), closed: (s, code, why) => this.ev("closed", { from: s.name, code, why }) }); }
  async start() {
    await this.sound();
    const s = this.make("A"); const r = await s.open(this.o.code, { lang: this.o.lang, voice: this.o.voice, model: this.o.model, blocking: this.o.blocking, ...this.side.who });
    this.side.fresh(r.log); this.active = s; this.began = performance.now(); this.prices = r.prices; this.ev("connected", r);
    // the cost is written down while the call runs, so a page that is closed or killed in the middle never hides what it cost
    this.saving = setInterval(() => this.bill("part").catch(() => {}), 20000);
    this.watching = setInterval(() => this.watch(), 1000);
    addEventListener("pagehide", this.left = () => this.bill("part", true).catch(() => {}));
  }
  /** The line to the voice can hang without closing (weak internet). Seen here, told to the person, and replaced by a fresh one. */
  watch() {
    const s = this.active, dead = s && s.ws?.readyState > 1, full = (s?.stuck || 0) > 200000 || (this.talking && !this.speaking && performance.now() - this.heardAt > 4000);   // nothing leaves, or it stopped in the middle of a sentence
    const was = this.bad || 0; this.bad = dead || full ? was + 1 : 0; if (was >= 3 && !this.bad && !this.swapping) this.o.onLine?.(true);          // it recovered by itself
    const t = performance.now(); this.hangs = (this.hangs ?? []).filter((x) => t - x < 180000);                                   // how often in the last three minutes
    if (this.bad === 3) { this.ev("line_bad", { waiting: s.stuck, dead }); this.o.onLine?.(false, this.hangs.length > 1); }
    // the third time, it waits half a minute between two tries: each new line costs money, and an internet this weak cannot carry a call
    if (this.bad >= (dead ? 3 : 6) && !this.swapping && t > (this.notBefore || 0) && (this.hangs.length < 2 || t - this.hangs.at(-1) > 30000)) { this.hangs.push(t); this.lost = true; this.hush(); this.inTurn = this.talking = this.waitingFirst = false; this.swap("the line hung"); }
  }
  /** Writes only what is new since the last time, so nothing is counted twice. Returns what the whole call has cost so far. */
  async bill(kind, last = false) {
    const now = { ...this.used }, was = this.billed ?? {}, part = {}; for (const k in now) if (now[k] > (was[k] || 0)) part[k] = now[k] - (was[k] || 0);
    if (Object.keys(part).length) {
      this.billed = now;
      try { const { usd } = await server(this.o.code, { do: "usage", kind, data: { ...part, seconds: Math.round(this.now()) } }, last); this.spent = (this.spent || 0) + usd; }
      catch (e) { this.billed = was; throw e; }
    }
    return { usd: this.spent || 0 };
  }
  /** Phones pause the sound while the photo picker is open. */
  wake() { if (this.ctx?.state !== "running" && this.ctx?.state !== "closed") this.ctx?.resume(); }
  text(from = 0) { return this.record.slice(from).map((r) => `${{ me: "PERSON", estalon: "ESTALON", screen: "SCREEN" }[r.who]}: ${r.text.trim()}`).join("\n"); }
  turn() { const l = this.record.filter((r) => r.who !== "screen").pop(); return l?.who === "estalon" ? "It is the PERSON's turn to speak." : "The person spoke last."; }

  /** Time for a fresh session? By how much an answer reads, never by the clock: silence weighs nothing (measured on Dec 20). Every session starts with the
   *  same small pack (rules, log, last words), so an answer stays under `tokens` in hour 15 as in minute 5. 12 minutes is only the safety limit,
   *  because the voice service ends a session at 15. */
  heavy(tokens = 6800, seconds = 720) { const now = performance.now(), s = this.active; return now > (this.notBefore || 0) && ((s?.size || 0) >= Math.max(tokens, (s?.base || 0) + 1500) || (s?.pics || 0) > 12000 || now - this.began > seconds * 1000); }
  /** The last words, exactly as they were said. */
  recent() { const r = this.record.map((x, i) => ({ ...x, i })).filter((x) => x.who !== "screen" && x.text.trim()), from = Math.min(this.side.sent, r.at(-7)?.i ?? 0); return r.filter((x) => x.i >= from).slice(-24).map((x) => `${x.who === "me" ? "PERSON" : "ESTALON"}: ${x.text.trim().slice(0, 500)}`).join("\n").slice(-3000); }
  /** Seamless change of session: the log is already there, so the new one opens at once behind the curtain, waits for a real pause, and takes over. */
  async swap(why = "time") {
    if (this.swapping) return; this.swapping = true; this.ev("swap_begin", { why, tokens: this.active?.size, seconds: Math.round((performance.now() - this.began) / 1000) });
    try {
      const t = performance.now(); this.side.feed(); await this.side.idle(4000); const upto = this.record.length, recent = this.recent();
      const s = this.make(String.fromCharCode(66 + (this.swaps % 25)));
      const r = await s.open(this.o.code, { lang: this.o.lang, voice: this.o.voice, model: this.o.model, blocking: this.o.blocking, swap: true, recent, panels: this.o.screenNow?.() ?? this.panels, ...this.side.who });
      this.ev("swap_ready", { ...r, log: r.log?.tokens, ms: Math.round(performance.now() - t), waiting_lines: this.side.want != null });
      // a real pause: Estalon has finished, its sound has played out, and the person has been quiet for a moment
      const since = performance.now();
      while (!this.lost && !(!this.talking && !this.speaking && performance.now() - this.lastMe > 600 && performance.now() - this.lastVoice > 600 && !this.waitingFirst)) {
        if (performance.now() - since > 60000) break; await sleep(30);
      }
      const about = this.o.about?.(); if (about) s.note(`[screen] What is here in this call:\n${about}`);
      const eyes = this.o.eyes?.() ?? []; if (eyes.length) s.show("[screen] This is open in front of the person right now.", eyes);
      const more = this.text(upto); // what was said while the new session was opening
      s.note(more ? `[screen] Said since then, word for word:\n${more}\n${this.turn()}` : `[screen] ${this.turn()}`);
      const old = this.active; this.active = s; this.side.fresh(r.log); this.swaps++; this.began = performance.now();
      this.ev("swapped", { to: s.name, waited_ms: Math.round(performance.now() - since) });
      setTimeout(() => old.close(), 1500);
      if (this.lost) { this.lost = false; this.bad = 0; this.o.onLine?.(true, this.hangs.length > 1); if (this.hangs.length > 1) this.note("the line dropped again and is back. The person reads that on the screen, so do not mention it. Wait for them to speak, then go on from where you both were"); else this.tell("the internet was weak and the line dropped for a moment. It is back. Something the person said may not have reached you: say that in a few words and ask them to say the last thing again"); }
    } catch (e) { this.notBefore = performance.now() + 20000; this.ev("swap_failed", { why: String(e.message || e) }); }
    this.swapping = false;
  }

  // ---------- recording ----------
  tapeStart(canvas) {
    const st = canvas.captureStream(30); for (const t of this.tape.stream.getAudioTracks()) st.addTrack(t);
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    this.rec = new MediaRecorder(st, { mimeType: mime, videoBitsPerSecond: 2500000, audioBitsPerSecond: 128000 }); this.bits = [];
    this.rec.ondataavailable = (e) => e.data.size && this.bits.push(e.data); this.rec.start(1000); this.ev("tape");
  }
  async end(kind = "call") {
    const left = Math.max(0, this.nextAt - this.ctx.currentTime); await sleep(left * 1000 + 500); this.side.feed(true); await this.side.idle(8000);
    let name = null;
    if (this.rec) {
      await new Promise((ok) => { this.rec.onstop = ok; this.rec.stop(); });
      const blob = new Blob(this.bits, { type: this.rec.mimeType.split(";")[0] }); this.blob = blob;
      const put = async (n, body, type) => { const { url } = await server(this.o.code, { do: "keep", name: n }); const r = await fetch(url, { method: "PUT", headers: { "content-type": type }, body }); if (!r.ok) throw new Error("upload " + r.status); return new URL(url).pathname.split("/").pop(); };
      name = await put(`${kind}.${blob.type.includes("mp4") ? "mp4" : "webm"}`, blob, blob.type);
      this.ev("end", { name });
      await put(`${kind}.json`, new Blob([JSON.stringify({ kind, ua: navigator.userAgent, events: this.events, record: this.record, log: { name: this.o.log, tokens: this.side.tokens, rules: this.side.rules, cards: this.side.cards }, brief: this.brief, used: this.used, side: this.extra || 0, made: this.o.made?.() })], { type: "application/json" }), "application/json");
    }
    clearInterval(this.saving); clearInterval(this.watching); removeEventListener("pagehide", this.left); const bill = await this.bill(kind);
    this.active?.close(); this.stream?.getTracks().forEach((t) => t.stop()); this.ctx.close();
    return { name, usd: bill.usd, used: this.used };
  }
}
