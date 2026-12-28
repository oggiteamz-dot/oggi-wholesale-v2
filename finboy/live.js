// Finboy: the conversation (Desk #1200, Dec 28 2026)
//
// Tap the circle once and talk. Each time the person stops talking, their words and the screen as it is go to the server function "finboy".
// The brain (Claude Sonnet when its key is in the Vault, Gemini until then) answers with one or two sentences and what to do on the screen.
// The acts run here (screen.js); then the brain sees the new screen and goes on, at most 5 times for one request.

import { read, settled, act, unring, PLACES } from "/finboy/screen.js";

let X = null, ui = null, on = false, busy = false, mic = null, ac = null, playing = null, turns = [], round = 0;
const QUIET = 950, LOUD = .035, STEPS = 5;
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
const SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';

export function initLive(helpers) {
  X = helpers;
  const { h, I } = X;
  const say = h("div", { class: "fl-say", "aria-live": "polite" }), you = h("div", { class: "fl-you" }), state = h("div", { class: "fl-state" });
  const box = h("input", { class: "fl-in", placeholder: "Or type it", "aria-label": "Type to Finboy", enterkeyhint: "send" });
  const orb = h("button", { class: "fl-orb", type: "button", "aria-label": "Talk to Finboy", html: MIC, onclick: tapOrb });
  const form = h("form", { class: "fl-form", onsubmit: (e) => { e.preventDefault(); const t = box.value.trim(); if (t && !busy) { box.value = ""; box.blur(); hush(); turn({ text: t }); } } }, orb, box, h("button", { type: "submit", "aria-label": "Send to Finboy", html: SEND }));
  const card = h("div", { class: "fl-card" }, h("button", { class: "fl-x", type: "button", "aria-label": "Close Finboy", html: I.x, onclick: close }), state, you, say, form);
  const start = h("button", { class: "fl-orb fl-start", type: "button", "aria-label": "Talk to Finboy", html: MIC, onclick: tapOrb });
  const root = h("div", { class: "fl fl-root", hidden: true }, card, start);
  ui = { root, say, you, state, orb, card };
  document.body.append(root);
  new ResizeObserver(() => document.body.style.setProperty("--fl-h", `${card.offsetHeight + 24}px`)).observe(card);      // the Videos place ends above the card, so its big button is never behind it
  setInterval(() => { const f = document.querySelector(".video-host")?.shadowRoot.querySelector(".foot"); root.classList.toggle("over-foot", !!f); if (f) root.style.setProperty("--foot", `${f.offsetHeight + 14}px`); }, 400);      // the closed circle never sits on a button of the Videos place
  setInterval(() => { root.classList.toggle("dock-below", !!document.querySelector("#app .dock")); root.hidden = !X.ready(); if (root.hidden && on) close(); }, 400);
  addEventListener("visibilitychange", () => { if (document.hidden && on) close(); });      // never listens from the background
}
const show = (yes) => { ui.root.classList.toggle("open", yes); document.body.classList.toggle("fl-open", yes); };
const mood = (m, text) => { ui.orb.dataset.mood = m; ui.state.textContent = text; };

async function tapOrb() {
  if (!on) return open();
  if (playing) { hush(); return listen(); }                 // interrupt
  if (!busy) close();
}
async function open() {
  on = true; show(true);
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume?.(); } catch { ac = null; }
  if (!turns.length) ui.say.textContent = "Tell me what you want, or say “I'm lost”.";
  try { mic = await openMic(); listen(); }
  catch { mic = null; mood("idle", "No microphone. You can type."); }
}
function close() {
  on = false; round++; busy = false; hush(); unring();
  mic?.stop(); mic = null;
  show(false); mood("idle", "");
}
function hush() { try { playing?.stop(); } catch { /* already over */ } playing = null; }

// ---- the microphone: one stream for the whole talk, one recording for each thing they say
async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize), type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
  let rec = null, raf = 0;
  const loud = () => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; return Math.sqrt(s / buf.length); };
  const drop = () => { cancelAnimationFrame(raf); if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); } rec = null; };
  return {
    hear(done) {
      drop();
      const chunks = []; let spoke = 0, last = 0, began = Date.now(), floor = .01;
      rec = new MediaRecorder(stream, { audioBitsPerSecond: 64000, ...(type ? { mimeType: type } : {}) });
      const mine = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => done(new Blob(chunks, { type: (mine.mimeType || type || "audio/webm").split(";")[0] }));
      rec.start(250);
      const tick = () => {
        if (rec !== mine) return;
        const v = loud(), now = Date.now();
        if (!spoke) floor = floor * .97 + v * .03;
        ui.orb.style.setProperty("--v", Math.min(1, v * 7).toFixed(2));
        if (v > Math.max(LOUD, floor * 2.6)) { spoke += 1; last = now; }
        if (spoke > 6 && (now - last > QUIET || now - began > 60000)) { cancelAnimationFrame(raf); rec = null; return mine.stop(); }
        if (spoke <= 6 && now - began > 12000) { mine.onstop = null; mine.stop(); rec = null; return on && !busy && this.hear(done); }      // silence is never sent
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    rest: drop,
    stop() { drop(); stream.getTracks().forEach((t) => t.stop()); },
  };
}
function listen() {
  if (!on || !mic) return;
  mood("listen", "Listening");
  mic.hear(async (blob) => { if (on && blob.size > 1500) turn({ audio: await b64(blob), mime: blob.type }); else listen(); });
}
const arabic = () => /[\u0600-\u06ff]/.test(turns.filter((x) => x.who === "person").at(-1)?.text || "");
const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });

// ---- the server
async function ask(body) {
  const { data } = await X.sb.auth.getSession(), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(`${X.SB_URL}/functions/v1/finboy`, { method: "POST", signal: ctl.signal, headers: { Authorization: `Bearer ${data?.session?.access_token || ""}`, apikey: X.SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `error ${r.status}`);
    return j;
  } finally { clearTimeout(t); }
}
const WHY = { not_signed_in: "Sign in again, then tap me.", test_store_only: "I only work in the test store.", limit_today: "Today's test money is used up. It starts again tomorrow." };

async function turn(first) {
  if (busy) return;
  busy = true; const me = ++round; mic?.rest(); unring();
  if (!on) { on = true; show(true); }
  let input = first, did = [], voice = null;
  try {
    for (let i = 0; i < STEPS; i++) {
      mood("think", i ? "Working" : "Thinking");
      await settled(); if (me !== round) return;
      const j = await ask({ do: "turn", ...input, screen: read(), places: PLACES, turns: turns.slice(-16), did, step: i });
      if (me !== round) return;
      if (i === 0) {
        if (!j.heard) { ui.say.textContent = "I didn't catch that. Say it again?"; break; }
        ui.you.textContent = j.heard; turns.push({ who: "person", text: j.heard });
      }
      if (j.say) { ui.say.textContent = j.say; turns.push({ who: "finboy", text: j.say }); if (!i || !j.more) { await voice; if (me !== round) return; voice = speak(j.say, me); } }      // the steps in between are only shown
      if (j.think) {                                            // the big brain takes over, then its answer is spoken
        mood("think", "Thinking it through");
        const k = await ask({ do: "think", question: `${arabic() ? 'LANGUAGE RULE FOR THIS ANSWER: the person speaks LEBANESE. Write "say" in Lebanese as spoken in Beirut, in Arabic letters.' : 'LANGUAGE RULE FOR THIS ANSWER: the person speaks ENGLISH. Write every word of "say" in English, no Arabic letters at all.'} Always recommend something first, with its reason; a missing fact comes last, in one sentence. QUESTION: ${j.think}`, turns: turns.slice(-24) });
        if (me !== round) return;
        if (k.say) { await voice; if (me !== round) return; ui.say.textContent = k.say; turns.push({ who: "finboy", text: k.say }); voice = speak(k.say, me); }
        break;
      }
      const results = [];
      for (const a of (j.acts || []).slice(0, 12)) { mood("work", "Working"); results.push(await act(a)); if (me !== round) return; }
      if (results.length) { did.push(...results); turns.push({ who: "screen", text: results.join("; ") }); }
      if (!results.length || !j.more) break;
      input = {};
    }
    await voice;
  } catch (e) {
    if (me === round) ui.say.textContent = WHY[e.message] || (/abort|fetch|network|Failed/i.test(String(e)) ? "The connection dropped. Say it again?" : "Something went wrong on my side. Say it again?");
    console.warn("finboy", e);
  } finally {
    if (me === round) { busy = false; if (mic) listen(); else mood("idle", ""); }
  }
}

// ---- the voice: 24 kHz sound from the server. No sound is never an error: the words are on the screen
async function speak(text, me) {
  if (!ac) return;
  try {
    const j = await ask({ do: "say", text });
    if (me !== round || !on || !j.audio) return;
    const raw = atob(j.audio), n = raw.length >> 1, buf = ac.createBuffer(1, n, j.rate || 24000), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) { const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); ch[i] = (v > 32767 ? v - 65536 : v) / 32768; }
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination);
    mood("speak", "Tap to interrupt");
    await new Promise((ok) => { src.onended = ok; playing = src; src.start(); });
    if (playing === src) playing = null;
    await nap(150);
  } catch (e) { console.warn("finboy voice", e); }
}
