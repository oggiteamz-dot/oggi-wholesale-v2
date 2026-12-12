// OGGI Wholesale v2 — THE DESK'S REVIEW TOOLS INSIDE THE STORE (Chat 8 of 10, Desk #778, 12 Dec 2026)
//
// Brief G3 (walkthrough 163 · 27:55): "Claude, make sure everything we built for the
// Desk — approval, request a change, voice notes — is here too." And G6: edits after
// generation come straight from the client.
//
// Added ON TOP of the Product photos image card (js/views/photo-requests.js keeps
// every line it had — Gate 1). Per image:
//   * 🎤 Voice note  — record, listen back, send as a change (redone automatically,
//                      the Desk transcribes it) or as a comment only;
//   * 💬 Notes (n)   — the whole thread of that image and its earlier versions,
//                      both sides: the OGGI team's notes, your notes, voice notes
//                      you can play, and what the voice note said;
//   * Change it on an image that is already approved / on your store (it comes back
//                      as a new version and replaces it once you approve it).
// Everything is written to the Desk's own desk.file_notes through migration 148,
// so the Desk shows the same thread. The microphone is opened with the phone's call
// processing OFF (Desk CR-0032: it chopped words).
//
// Plus deskButton(): "Open my Desk" — one tap to the Desk, already signed in, for
// a store that is joined to one (G1). Nothing shows for a store that is not.
import { supabase, sbCall } from "../lib/supabase-client.js";
import { t, lang } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { toast } from "./toast.js";
import { myDeskLink, openMyDesk } from "../data/desk-link.js";

const MAX_SECONDS = 180;

function injectStyles() {
  if (document.getElementById("prx-styles")) return;
  const st = document.createElement("style");
  st.id = "prx-styles";
  st.textContent = `
  .prx-row{display:flex;gap:6px;flex-wrap:wrap;padding:0 8px 8px}
  .prx-row .btn{flex:1;min-height:44px}
  .prx-rec{margin:0 8px 8px;padding:10px;border:1px solid var(--border,#e4e4e7);border-radius:12px;background:var(--surface-2,#fafafa);display:flex;flex-direction:column;gap:8px}
  .prx-rec-top{display:flex;align-items:center;gap:10px;font-weight:600}
  .prx-dot{width:12px;height:12px;border-radius:50%;background:#dc2626;animation:prxp 1s infinite ease-in-out}
  @keyframes prxp{0%,100%{opacity:.35}50%{opacity:1}}
  .prx-rec audio{width:100%}
  .prx-rec .prx-acts{display:flex;gap:6px;flex-wrap:wrap}
  .prx-rec .prx-acts .btn{flex:1;min-height:44px}
  .prx-thread{margin:0 8px 8px;display:flex;flex-direction:column;gap:8px}
  .prx-note{border-radius:12px;padding:8px 10px;background:var(--surface-2,#f4f4f5);font-size:14px;line-height:1.4}
  .prx-note.mine{background:#ecfdf5}
  .prx-note .prx-by{font-size:12px;color:var(--muted,#71717a);margin-bottom:2px;display:flex;justify-content:space-between;gap:6px}
  .prx-note .prx-kind{font-weight:600}
  .prx-note .prx-heard{font-style:italic;color:var(--muted,#52525b);margin-top:4px}
  .prx-note audio{width:100%;margin-top:6px}
  .prx-write{display:flex;gap:6px;margin:0 8px 8px}
  .prx-write textarea{flex:1;min-height:44px}
  .prx-desk{display:inline-flex;align-items:center;gap:6px;min-height:44px}
  `;
  document.head.appendChild(st);
}

const toB64 = (blob) => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = bad;
  r.readAsDataURL(blob);
});

function friendly(msg = "") {
  if (/empty/.test(msg)) return t("Write something or record a voice note.");
  if (/too_big/.test(msg)) return t("That voice note is too long. Keep it under 3 minutes.");
  if (/not_found/.test(msg)) return t("This image is no longer here. Refresh the page.");
  if (/not_signed_in/.test(msg)) return t("Sign in as the wholesaler first.");
  return msg || t("It could not be sent. Check your connection and try again.");
}

async function sendNote(run, kind, text, blob) {
  const p = { p_run: run, p_kind: kind, p_text: text || "" };
  if (blob) { p.p_b64 = await toB64(blob); p.p_mime = (blob.type || "audio/webm").split(";")[0]; }
  const { data, error } = await sbCall(supabase.rpc("v2_photo_note", p));
  if (error || !data?.ok) { toast(friendly(error?.message), { type: "error", duration: 5000 }); return false; }
  return true;
}

// ---------------------------------------------------------------- the recorder
function recorder(run, onDone) {
  const box = document.createElement("div");
  box.className = "prx-rec";
  let rec = null, chunks = [], stream = null, timer = null, secs = 0, blob = null;
  const stopAll = () => { clearInterval(timer); stream?.getTracks().forEach((x) => x.stop()); };
  const drawRecording = () => {
    box.innerHTML = `<div class="prx-rec-top"><span class="prx-dot"></span><span class="prx-time">0:00</span><span>${esc(t("Recording"))}</span></div>`;
    const acts = document.createElement("div");
    acts.className = "prx-acts";
    const stop = document.createElement("button");
    stop.className = "btn btn-primary";
    stop.textContent = t("Stop");
    stop.onclick = () => rec && rec.state !== "inactive" && rec.stop();
    const cancel = document.createElement("button");
    cancel.className = "btn";
    cancel.textContent = t("Cancel");
    cancel.onclick = () => { if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); } stopAll(); box.remove(); };
    acts.append(stop, cancel);
    box.appendChild(acts);
  };
  const drawReady = () => {
    box.innerHTML = "";
    const a = document.createElement("audio");
    a.controls = true;
    a.src = URL.createObjectURL(blob);
    const acts = document.createElement("div");
    acts.className = "prx-acts";
    const asChange = document.createElement("button");
    asChange.className = "btn btn-primary";
    asChange.textContent = t("Send as a change");
    const asNote = document.createElement("button");
    asNote.className = "btn";
    asNote.textContent = t("Send as a comment");
    const del = document.createElement("button");
    del.className = "btn btn-ghost";
    del.textContent = t("Delete");
    const go = async (kind, btn) => {
      asChange.disabled = asNote.disabled = true;
      btn.textContent = t("Sending…");
      if (await sendNote(run, kind, "", blob)) {
        toast(kind === "changes" ? t("Sent. The new version will appear here.") : t("Sent to the OGGI team."), { type: "success" });
        box.remove();
        onDone();
      } else { asChange.disabled = asNote.disabled = false; drawReady(); }
    };
    asChange.onclick = () => go("changes", asChange);
    asNote.onclick = () => go("note", asNote);
    del.onclick = () => box.remove();
    acts.append(asChange, asNote, del);
    box.append(a, acts);
  };
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch {
      box.innerHTML = `<p class="muted" style="margin:0">${esc(t("The microphone is blocked. Allow it in your phone settings, or write instead."))}</p>`;
      return;
    }
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || "";
    rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    rec.onstop = () => { stopAll(); blob = new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }); drawReady(); };
    rec.start(1000);
    drawRecording();
    timer = setInterval(() => {
      secs += 1;
      const el = box.querySelector(".prx-time");
      if (el) el.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
      if (secs >= MAX_SECONDS && rec.state !== "inactive") rec.stop();
    }, 1000);
  })();
  box.innerHTML = `<p class="muted" style="margin:0">${esc(t("Opening the microphone…"))}</p>`;
  return box;
}

// ---------------------------------------------------------------- the thread
async function playVoice(run, media, holder) {
  const { data, error } = await sbCall(supabase.rpc("v2_photo_voice", { p_run: run, p_media: media }));
  if (error || !data?.b64) { toast(friendly(error?.message), { type: "error" }); return; }
  const bin = Uint8Array.from(atob(data.b64), (ch) => ch.charCodeAt(0));
  const a = document.createElement("audio");
  a.controls = true;
  a.src = URL.createObjectURL(new Blob([bin], { type: data.mime || "audio/mp4" }));
  holder.replaceWith(a);
  a.play().catch(() => { /* the person taps play */ });
}

async function drawThread(box, run, refresh) {
  box.innerHTML = `<p class="muted" style="margin:0">${esc(t("Loading…"))}</p>`;
  const { data, error } = await sbCall(supabase.rpc("v2_photo_thread", { p_run: run }));
  box.innerHTML = "";
  if (error) { box.innerHTML = `<p class="muted">${esc(friendly(error.message))}</p>`; return; }
  const notes = data || [];
  if (!notes.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.style.margin = "0";
    p.textContent = t("No notes yet. Write one, or record a voice note.");
    box.appendChild(p);
  }
  const fmt = new Intl.DateTimeFormat(lang() === "ar" ? "ar" : "en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  for (const n of notes) {
    const d = document.createElement("div");
    d.className = `prx-note${n.side === "client" ? " mine" : ""}`;
    const kind = n.kind === "changes" ? t("Change asked") : n.kind === "approve" ? t("Approved") : t("Note");
    d.innerHTML = `<div class="prx-by"><span><span class="prx-kind">${esc(kind)}</span> · ${esc(n.by || "")}${n.version > 1 ? ` · v${n.version}` : ""}</span><span>${esc(fmt.format(new Date(n.at)))}</span></div>`
      + (n.text ? `<div>${esc(n.text)}</div>` : "")
      + (n.voice && n.transcript ? `<div class="prx-heard">${esc(t("Voice note:"))} “${esc(n.transcript)}”</div>` : "");
    if (n.voice) {
      const b = document.createElement("button");
      b.className = "btn btn-ghost";
      b.style.minHeight = "44px";
      b.textContent = `▶ ${t("Play the voice note")}`;
      b.onclick = () => { b.disabled = true; playVoice(run, n.voice, b); };
      d.appendChild(b);
    }
    box.appendChild(d);
  }
  const w = document.createElement("div");
  w.className = "prx-write";
  const ta = document.createElement("textarea");
  ta.className = "input";
  ta.rows = 1;
  ta.placeholder = t("Write a comment to the OGGI team…");
  const send = document.createElement("button");
  send.className = "btn";
  send.textContent = t("Send");
  send.onclick = async () => {
    if (!ta.value.trim()) return;
    send.disabled = true;
    if (await sendNote(run, "note", ta.value.trim(), null)) { toast(t("Sent to the OGGI team."), { type: "success" }); drawThread(box, run, refresh); }
    else send.disabled = false;
  };
  w.append(ta, send);
  box.appendChild(w);
}

// ---------------------------------------------------------------- per image card
/** Adds voice note, notes thread and change-after-approval to one image card. */
export function decorateImageCard(card, im, refresh) {
  if (!card || !im?.run) return card;
  injectStyles();
  const row = document.createElement("div");
  row.className = "prx-row";
  const voice = document.createElement("button");
  voice.className = "btn";
  voice.textContent = `🎤 ${t("Voice note")}`;
  voice.onclick = () => {
    if (card.querySelector(".prx-rec")) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast(t("This phone cannot record here. Write your note instead."), { type: "warning" });
    row.after(recorder(im.run, refresh));
  };
  const notes = document.createElement("button");
  notes.className = "btn";
  notes.textContent = `💬 ${t("Notes")}${im.notes ? ` (${im.notes})` : ""}`;
  let open = null;
  notes.onclick = () => {
    if (open) { open.remove(); open = null; return; }
    open = document.createElement("div");
    open.className = "prx-thread";
    row.after(open);
    drawThread(open, im.run, refresh);
  };
  row.append(voice, notes);
  // An image already approved or on the store can still be changed (G6).
  if ((im.published || im.file_status === "approved") && !im.change_open) {
    const change = document.createElement("button");
    change.className = "btn";
    change.textContent = t("Change it");
    change.onclick = () => {
      if (card.querySelector(".prx-change")) return;
      const box = document.createElement("div");
      box.className = "prx-write prx-change";
      const ta = document.createElement("textarea");
      ta.className = "input";
      ta.placeholder = t("What should change? It comes back as a new version.");
      const go = document.createElement("button");
      go.className = "btn btn-primary";
      go.textContent = t("Redo");
      go.onclick = async () => {
        if (!ta.value.trim()) return toast(t("Write what to change."), { type: "warning" });
        go.disabled = true;
        if (await sendNote(im.run, "changes", ta.value.trim(), null)) { toast(t("Sent. The new version will appear here."), { type: "success" }); refresh(); }
        else go.disabled = false;
      };
      box.append(ta, go);
      row.after(box);
      ta.focus();
    };
    row.appendChild(change);
  }
  card.appendChild(row);
  return card;
}

// ---------------------------------------------------------------- one account (G1)
/** "Open my Desk" for a store joined to a Desk; an empty span for every other store. */
export function deskButton() {
  injectStyles();
  const holder = document.createElement("span");
  myDeskLink().then((lk) => {
    if (!lk?.linked) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn prx-desk";
    b.textContent = `🗂 ${t("Open my Desk")}`;
    b.title = t("Your Desk and your store are one account. This opens your Desk, already signed in.");
    b.onclick = async () => {
      b.disabled = true;
      // open the tab first (a phone blocks a tab opened after a wait), then point it
      const tab = window.open("about:blank", "_blank");
      const r = await openMyDesk();
      b.disabled = false;
      if (!r.ok) { tab?.close(); return toast(t("Your Desk could not be opened. Try again."), { type: "error" }); }
      if (tab) tab.location.href = r.url; else window.location.href = r.url;
    };
    holder.replaceWith(b);
  });
  return holder;
}

/** Small label on a request that came from the Desk, not from this app. */
export function fromDeskBadge() {
  const s = document.createElement("span");
  s.className = "pr-badge";
  s.style.marginInlineStart = "6px";
  s.textContent = t("From your Desk");
  return s;
}
