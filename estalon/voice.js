// Estalon — the microphone, and "Talk instead" (Desk #949, Dec 18 2026)
//
// The microphone: with a plain getUserMedia({audio: true}) a phone treats the recording as a phone call (echo cancelling, noise
// removal, automatic volume). On one person talking, that cuts and smears the voice, and Gemini misses half the words. Here the raw
// microphone is asked for, at 96 kb/s, the same way as the Desk's own recorder (hadis-desk public/mic.js). Every recorder in Estalon uses this.
//
// Talk instead: the person says what they want in any language, the edge function "estalon-voice" gives it to Gemini, and what they asked
// for lands in the text box as clear words, where they can read and change it.

let X = null;
export function initVoice(helpers) { X = helpers; }

const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
const TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
export const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

// one recording: {stop, since, onLevel}. `done` gets {blob, mime} (null when nothing was recorded). Throws when the microphone is refused.
let live = null;
export async function record({ done, level, max = 180000 }) {
  live?.stop();
  let ac = null;       // made before the first wait, so it still counts as part of the tap (iPhone)
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { ac = new AC(); if (ac.state === "suspended") ac.resume().catch(() => {}); } } catch { ac = null; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: RAW }); }
  catch (e) {
    if (e?.name === "NotAllowedError" || e?.name === "SecurityError") { ac?.close().catch(() => {}); throw e; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e2) { ac?.close().catch(() => {}); throw e2; }
  }
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || "", chunks = [];
  let rec;
  try { rec = new MediaRecorder(stream, { audioBitsPerSecond: 96000, ...(type ? { mimeType: type } : {}) }); } catch { rec = new MediaRecorder(stream); }
  let raf = 0, t = 0;
  const me = { since: Date.now(), stop: () => { if (rec.state !== "inactive") rec.stop(); } };
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    clearTimeout(t); cancelAnimationFrame(raf); stream.getTracks().forEach((x) => x.stop()); ac?.close().catch(() => {});
    if (live === me) live = null;
    const mime = (rec.mimeType || type || "audio/webm").split(";")[0], blob = new Blob(chunks, { type: mime });
    done(blob.size > 800 ? { blob, mime } : null);
  };
  if (ac && level) {
    try {
      const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let heard = Date.now();
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let pk = 0; for (const v of buf) if (Math.abs(v) > pk) pk = Math.abs(v);
        if (pk > .02) heard = Date.now();
        level(Math.min(1, Math.sqrt(pk) * 1.5), ac.state === "running" && Date.now() - me.since > 2500 && Date.now() - heard > 2500);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch { /* no sound bar, the recording goes on */ }
  }
  rec.start(250);
  t = setTimeout(me.stop, max);
  return (live = me);
}
export const stopRecording = () => live?.stop();
export const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });

// the live sound bar: meter() -> {el, level}
export function meter() {
  const b = X.h("i"), hint = X.h("span", { class: "v-hint" }, "Can't hear you, move closer");
  const el = X.h("span", { class: "v-meter", "aria-hidden": "true" }, X.h("span", { class: "v-bar" }, b), hint);
  return { el, level: (v, quiet) => { b.style.transform = `scaleX(${v.toFixed(3)})`; el.classList.toggle("quiet", quiet); } };
}

const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
const WHY = { too_many_today: "That's the most recordings for today. Write it instead.", too_long: "That recording is too long. Keep it under 3 minutes.", not_signed_in: "Sign in again.", no_sound: "Nothing was recorded. Try again." };

async function writeDown(kind, v) {
  const { data } = await X.sb.auth.getSession();
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 90000);
  try {
    const r = await fetch(`${X.SB_URL}/functions/v1/estalon-voice`, { method: "POST", signal: ctl.signal,
      headers: { Authorization: `Bearer ${data?.session?.access_token || ""}`, apikey: X.SB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ kind, mime: v.mime, b64: await toB64(v.blob) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "failed");
    return j;
  } finally { clearTimeout(t); }
}

// The row under a text box. kind: "product" | "board". add(text): put the words in the box. busy(on): recording or being written down.
export function talkRow({ kind, add, busy = () => {} }) {
  const { h } = X, row = h("div", { class: "v-row" });
  if (!canRecord()) return row;
  let rec = null, timer = 0, kept = null;
  const btn = (label, cls, fn) => h("button", { type: "button", class: `btn ${cls} sm`, onclick: fn }, label);
  const idle = (note) => row.replaceChildren(h("button", { type: "button", class: "btn ghost sm v-talk", onclick: start }, h("span", { html: MIC }), note ? "Talk again" : "Talk instead"),
    h("span", { class: "t-small grow" }, note || "Say it in any language"));
  const failed = (msg) => row.replaceChildren(h("span", { class: "t-small grow v-bad", role: "alert" }, msg), btn("Try again", "primary", () => send()), btn("Delete", "ghost", () => { kept = null; busy(false); idle(); }));
  async function start() {
    const m = meter(), time = h("span", { class: "rec-t" }, "0:00");
    busy(true);
    try { rec = await record({ level: m.level, done: (v) => { clearInterval(timer); rec = null; if (!v) { busy(false); return idle(WHY.no_sound); } kept = v; send(); } }); }
    catch { busy(false); X.toast("Allow the microphone, then try again"); return; }
    row.replaceChildren(h("span", { class: "rec-dot" }), time, m.el, h("span", { class: "grow" }), btn("Done", "primary", () => rec?.stop()));
    timer = setInterval(() => { if (rec) time.textContent = clock(Date.now() - rec.since); }, 250);
  }
  async function send() {
    busy(true);
    row.replaceChildren(h("span", { class: "spin" }), h("span", { class: "t-small grow" }, "Writing down what you said…"));
    try {
      const j = await writeDown(kind, kept);
      kept = null;
      if (j.text) add(j.text);
      busy(false);
      idle(j.text ? "Written above. Change anything you like." : "We couldn't hear any words. Try again, a bit closer.");
    } catch (e) {
      const w = WHY[e.message];
      if (w) { kept = null; busy(false); return idle(w); }
      busy(false); failed("It didn't go through. Your recording is kept.");
    }
  }
  idle();
  return row;
}
// add spoken words to what is already in a box
export const join = (old, more) => [String(old || "").trim(), more].filter(Boolean).join("\n");
