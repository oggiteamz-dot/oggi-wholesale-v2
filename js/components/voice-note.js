// OGGI Wholesale v2 — speak a note instead of typing it (Desk #963, 18 Dec 2026)
// On every item's note and on the order's "anything else". The recording is kept in the order and the store plays it.
import { esc } from "../lib/utils.js";
import { t, AR } from "../lib/i18n.js";
import { toast } from "./toast.js";
import { supabase, sbCall } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";

Object.assign(AR, {
  "Speak": "احكي", "Stop": "وقّف", "Saving…": "عم يحفظ…", "Remove this voice note": "شيل التسجيل", "Voice note": "تسجيل صوتي",
  "Allow the microphone for this page, then try again.": "اسمح للمايكروفون لهالصفحة، وجرّب مرة تانية.", "This phone cannot record here. Type the note instead.": "هالتلفون ما فيه يسجّل هون. اكتب الملاحظة.",
  "This voice note could not be opened. Sign in again.": "ما انفتح التسجيل. فوت على حسابك مرة تانية.",
  "The voice note did not save. Try again.": "ما انحفظ التسجيل. جرّب مرة تانية.",
});

const BUCKET = "v2-order-voice", MAX_SECONDS = 120;
const busy = new Set();        // every recording not saved yet

/** The folder is private (migration 193). The server gives an address that lives an hour, to the store's people, to the shop that
 *  spoke, and to whoever holds the order's own link (`token`). Answers "" when this person may not hear it. */
const heard = new Map();
export async function voiceUrl(path, token = "") {
  const kept = heard.get(path);
  if (kept && kept.until > Date.now()) return kept.url;
  const s = devAuth.getSession() || {};
  try {
    const { data } = await supabase.functions.invoke("voice-note", { body: { path, account_id: s.accountId || null, staff_id: s.staffId || null, token: token || null } });
    if (!data?.url) return "";
    heard.set(path, { url: data.url, until: Date.now() + 50 * 60_000 });
    return data.url;
  } catch { return ""; }
}
/** Stop whatever is recording and wait until it is saved. Submit calls this, so nobody loses a note by being quick. */
export async function finishVoice() { await Promise.all([...busy].map((b) => b.finish())); }

const TYPES = [["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "mp4"], ["audio/mp4", "audio/mp4", "mp4"], ["audio/webm;codecs=opus", "audio/webm", "webm"], ["audio/webm", "audio/webm", "webm"], ["audio/ogg", "audio/ogg", "ogg"]];
const pickType = () => TYPES.find(([m]) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });

export function voicePlayer(path, label = "", { token = "" } = {}) {
  const w = document.createElement("div");
  w.className = "vn-play"; w.setAttribute("data-testid", "voice-player");
  w.innerHTML = `<small>${esc(label || t("Voice note"))}</small><audio controls preload="metadata"></audio>`;
  voiceUrl(path, token).then((url) => {
    if (url) w.querySelector("audio").src = url;
    else w.querySelector("small").textContent = t("This voice note could not be opened. Sign in again.");
  });
  return w;
}

/** @param {{ accountId: string|null, path?: string, onChange: (path: string|null) => void }} o */
export function voiceNote({ accountId, path = "", onChange }) {
  const el = document.createElement("div");
  el.className = "vn"; el.setAttribute("data-testid", "voice-note");
  const idle = () => {
    el.innerHTML = "";
    if (path) {
      el.appendChild(voicePlayer(path));
      const x = document.createElement("button");
      x.type = "button"; x.className = "vn-x"; x.textContent = "✕"; x.setAttribute("aria-label", t("Remove this voice note"));
      x.addEventListener("click", () => { path = ""; onChange(null); idle(); });
      el.appendChild(x);
      return;
    }
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-secondary btn-sm vn-mic";
    b.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><span>${esc(t("Speak"))}</span>`;
    b.addEventListener("click", record);
    el.appendChild(b);
  };
  async function record() {
    const type = typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia ? pickType() : null;
    if (!type) { toast(t("This phone cannot record here. Type the note instead."), { type: "danger" }); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { toast(t("Allow the microphone for this page, then try again."), { type: "danger", duration: 5000 }); return; }
    const rec = new MediaRecorder(stream, { mimeType: type[0], audioBitsPerSecond: 48000 }), chunks = [];
    let seconds = 0, resolveDone; const done = new Promise((r) => { resolveDone = r; });
    el.innerHTML = `<button type="button" class="btn btn-sm vn-stop"><i></i><span>0:00</span> ${esc(t("Stop"))}</button>`;
    const tick = setInterval(() => { seconds += 1; const s = el.querySelector("span"); if (s) s.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; if (seconds >= MAX_SECONDS) stop(); }, 1000);
    const stop = () => { if (rec.state !== "inactive") rec.stop(); };
    const job = { finish: () => { stop(); return done; } };
    busy.add(job);
    el.querySelector("button").addEventListener("click", stop);
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = async () => {
      clearInterval(tick); stream.getTracks().forEach((x) => x.stop());
      el.innerHTML = `<span class="vn-wait">${esc(t("Saving…"))}</span>`;
      const blob = new Blob(chunks, { type: type[1] });
      let saved = "";
      if (blob.size > 200) {
        const { data: ticket } = await sbCall(supabase.rpc("v2_voice_ticket", { p_account_id: accountId || null, p_ext: type[2] }));
        if (ticket) { const { error } = await supabase.storage.from(BUCKET).upload(ticket, blob, { contentType: type[1], upsert: false }); if (!error) saved = ticket; }
        if (!saved) toast(t("The voice note did not save. Try again."), { type: "danger" });
      }
      if (saved) { path = saved; onChange(saved); }
      busy.delete(job); idle(); resolveDone();
    };
    rec.start(1000);
  }
  idle();
  return el;
}
