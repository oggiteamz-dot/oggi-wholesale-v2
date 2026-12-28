// Finboy video (Desk #1200), from Estalon video (Desk #1054). One place inside the app, at #/videos: make a video from product pictures, watch it, say what you don't like, hand over a clean job.
// This repo is public: no keys, no instructions and no test codes here. They live in the server function "finboy-video", which opens with the same sign-in as the app.
// The screens are drawn in a shadow root: their styles and the app's styles never meet.
import { Watch } from "./watch.js";
import { cuts } from "./cuts.js";
import { hold } from "./ear.js";

let X = null, app = null, root = null;
export function initVideos(helpers) { X = helpers; }
const $ = (q, e = root) => e?.querySelector(q);
export const icon = { back: '<path d="M15 5l-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>', send: '<path d="M5 12h14M13 6l6 6-6 6"/>' };
export const svg = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[n]}</svg>`;
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const money = (x) => `$${(Math.ceil(x * 100) / 100).toFixed(2)}`;
export const toast = (t, ms = 3600) => X.toast(t, ms);

const plain = { not_signed_in: "Sign in again.", test_store_only: "Finboy only makes videos in the test store.", too_many_today: "Today's test limit is reached. It opens again tomorrow.", failed: "That didn't work. Try again in a moment.", too_long_to_change_by_words: "This video is too long for that kind of change." };
export async function server(body) {
  const { data } = await X.sb.auth.getSession(), r = await fetch(`${X.SB_URL}/functions/v1/finboy-video`, { method: "POST", headers: { "content-type": "application/json", apikey: X.SB_KEY, authorization: `Bearer ${data?.session?.access_token || ""}` }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(plain[j.error] || "That didn't work. Try again in a moment."); return j;
}
const send = async (file, ext) => { const u = await server({ do: "upload", ext }), r = await fetch(u.url, { method: "PUT", headers: { "content-type": file.type || "application/octet-stream" }, body: file }); if (!r.ok) throw new Error("The file didn't arrive. Check the internet and try again."); return u.name; };
let prices = { "360p": 0.023, "720p": 0.07, "1080p": 0.104 }, screen = null;
const priceOf = (sec, res) => sec * prices[res] + 0.05;                 // the shot plan is about 4 cents
const show = (html) => { screen?.close?.(); screen = null; if (app) app.innerHTML = html; };
const bar = (t, back) => `<div class="bar">${back ? `<button class="back" data-back aria-label="Back">${svg("back")}</button>` : "<i></i>"}<span>${t}</span></div>`;
const onBack = (fn) => ($("[data-back]").onclick = fn);

// ---------- home ----------
async function home() {
  show(bar("Videos", 1) + `<div class="scroll"><button class="hero" id="mk"><b>${svg("plus")}</b><div class="t">Create a video</div><div class="sm">From your product pictures</div></button><button class="second" id="op">Upload a video</button><input id="fl" type="file" accept="video/*" hidden><div class="h" id="yw" hidden>Your work</div><div class="work" id="wk"></div><div class="sm" id="ld" data-loading>Loading your videos</div></div>`);
  onBack(() => (location.hash = "#/")); $("#mk").onclick = make; $("#op").onclick = () => $("#fl").click(); $("#fl").onchange = (e) => e.target.files[0] && openFile(e.target.files[0]);
  try {
    const h = await server({ do: "hello" }); prices = h.prices; const l = h.videos.filter((v) => v.url || v.status !== "failed"); if (!$("#wk")) return; $("#ld").remove(); $("#yw").hidden = !l.length;
    for (const v of l) { const b = document.createElement("button"); b.className = "card"; b.innerHTML = `${v.url ? `<video muted playsinline preload="metadata" src="${esc(v.url)}#t=0.6"></video>` : ""}<div class="lab">${esc(v.title || "Video")}<small>${v.url ? `${v.seconds} seconds${v.res === "1080p" ? " · full quality" : v.parent ? " · new version" : v.res === "360p" ? " · draft" : ""}` : "Being made"}</small></div>`; b.onclick = () => (v.url ? watch(v) : waiting(v.id)); $("#wk").append(b); }
  } catch (e) { $("#ld")?.remove(); toast(e.message, 6000); }
}
async function openFile(f) {
  if (f.size > 300e6) return toast("This file is over 300 MB. Pick a smaller copy.");
  show(`<div class="wait"><div class="ring"></div><div class="h">Bringing your video in</div><div class="sm">${Math.max(1, Math.round(f.size / 1e6))} MB</div></div>`);
  try { const ext = (/\.(mp4|mov|webm)$/i.exec(f.name)?.[1] || "mp4").toLowerCase(), length = await lengthOf(f), name = await send(f, ext), { video } = await server({ do: "add", name, length, title: f.name.replace(/\.\w+$/, "").slice(0, 50) }); watch(video); }
  catch (e) { toast(e.message, 6000); home(); }
}
const lengthOf = (f) => new Promise((ok, no) => { const v = document.createElement("video"), u = URL.createObjectURL(f); v.preload = "metadata"; v.onloadedmetadata = () => { ok(v.duration); URL.revokeObjectURL(u); }; v.onerror = () => no(new Error("This video can't be opened here. Try an MP4.")); v.src = u; });

// ---------- make ----------
const draft = { pics: [], idea: "", seconds: 8 }; let sent = null;      // what was sent last: it comes back if the video could not be made
function make() {
  show(bar("New video", 1) + `<div class="scroll"><div class="h">Your product pictures</div><div class="sm" id="pn"></div><div class="pics" id="pc"></div><input id="fi" type="file" accept="image/*" multiple hidden>
<label class="h" for="id">What should happen?</label><textarea id="id" dir="auto" placeholder="She walks by the sea, then we see the buttons up close." style="margin-top:10px">${esc(draft.idea)}</textarea><button class="talk" id="tk">${svg("mic")}<span>Hold and say it</span></button>
<div class="h">Length</div><div class="seg" id="sg">${[5, 8, 10].map((s) => `<button aria-pressed="${s === draft.seconds}" data-s="${s}">${s} seconds</button>`).join("")}</div></div>
<div class="foot"><button class="btn" id="go"></button><div class="sm" style="text-align:center">A quick draft first. Full quality only when you like it.</div></div>`);
  onBack(home); const paint = () => {
    $("#pn").textContent = draft.pics.length ? `${draft.pics.length === 1 ? "1 picture" : `${draft.pics.length} pictures`} added. You can add up to 6.` : "Up to 6. Add the front, someone wearing it, and any detail that matters.";
    $("#pc").innerHTML = draft.pics.map((p, i) => `<div style="background-image:url(${p.url})"><button class="x" data-x="${i}" aria-label="Remove picture ${i + 1}"><span>${svg("x")}</span></button></div>`).join("") + (draft.pics.length < 6 ? `<button class="add" aria-label="Add pictures">${svg("plus")}</button>` : "");
    $("#pc").querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => { draft.pics.splice(+b.dataset.x, 1); paint(); })); const a = $("#pc .add"); if (a) a.onclick = () => $("#fi").click(); $("#go").textContent = `Make the draft · ${money(priceOf(draft.seconds, "360p"))}`; $("#go").disabled = !draft.pics.length || draft.idea.trim().length < 6;
  }; paint();
  $("#fi").onchange = async (e) => { const inp = e.target; for (const f of [...inp.files].slice(0, 6 - draft.pics.length)) try { draft.pics.push(await small(f)); } catch { toast("One picture couldn't be opened."); } inp.value = ""; paint(); };
  const grow = () => { const t = $("#id"); t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; }; grow(); $("#id").oninput = (e) => { draft.idea = e.target.value; grow(); paint(); }; $("#sg").onclick = (e) => { const s = +e.target.dataset?.s; if (!s) return; draft.seconds = s; $("#sg").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.s === s)); paint(); };
  const tk = $("#tk"); let rec = null, down = false;
  tk.onpointerdown = async (e) => { e.preventDefault(); if (down) return; down = true; tk.setPointerCapture?.(e.pointerId); tk.classList.add("on"); $("span", tk).textContent = "Listening"; try { rec = await hold(); if (!down) lift(); } catch { down = false; tk.classList.remove("on"); $("span", tk).textContent = "Hold and say it"; toast("Allow the microphone to talk, or type it."); } };
  const lift = async () => { down = false; tk.classList.remove("on"); if (!rec) return; const r = rec; rec = null; $("span", tk).textContent = "One moment"; const audio = await r.stop(); try { if (audio) { const { words } = await server({ do: "hear", audio }); if (words && $("#id")) { draft.idea = `${draft.idea.trim()} ${words}`.trim(); $("#id").value = draft.idea; grow(); paint(); } else if (!words) toast("I didn't hear anything. Hold the button while you talk."); } } catch (e) { toast(e.message); } if ($("span", tk)) $("span", tk).textContent = "Hold and say it"; };
  tk.onpointerup = tk.onpointercancel = lift; tk.oncontextmenu = (e) => e.preventDefault();
  let tap = crypto.randomUUID();
  $("#go").onclick = async () => {
    $("#go").disabled = true; $("#go").textContent = "Sending your pictures";
    try { for (const p of draft.pics) p.name ??= await send(p.blob, "jpg"); const { id } = await server({ do: "make", tap, photos: draft.pics.map((p) => ({ name: p.name })), idea: draft.idea, seconds: draft.seconds, res: "360p", quoted: priceOf(draft.seconds, "360p"), title: "" }); sent = { id, pics: draft.pics, idea: draft.idea }; draft.pics = []; draft.idea = ""; waiting(id); }
    catch (e) { toast(e.message, 6000); paint(); }
  };
}
/** A picture as the engine needs it: at most 2000 pixels, JPEG, turned the right way. */
async function small(f) { const b = await createImageBitmap(f, { imageOrientation: "from-image" }), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = b.width * k; c.height = b.height * k; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92)); return { blob, url: URL.createObjectURL(blob) }; }

function waiting(id, words = "Making your video", then = watch) {
  show(bar("Video", 1) + `<div class="wait"><div class="ring"></div><div class="h">${words}</div><div class="sm" id="un">Usually about a minute. You can leave this page, it carries on.</div></div>`); onBack(home); let alive = true; screen = { close: () => (alive = false) };
  (async () => { while (alive) { await new Promise((ok) => setTimeout(ok, 4000)); let v; try { [v] = (await server({ do: "state", ids: [id] })).videos; } catch { continue; } if (!alive) return; if (v.understood && $("#un")) $("#un").textContent = v.understood; if (v.status === "done") return then(v); if (v.status === "failed") { toast(whyNot(v.why || ""), 9000); if (sent?.id !== id || draft.pics.length) return home(); draft.pics = sent.pics; draft.idea = sent.idea; sent = null; return make(); } } })();
}

const whyNot = (w) => /^not possible: /.test(w) ? w.slice(14) : /prohibited_content|safety/i.test(w) ? "Google's video maker refused this one. Tight close-ups on the body often cause it. Change the idea or a picture and try again." : "This one didn't work. Your pictures and idea are still here, so you can try again.";

// ---------- watch and talk ----------
function watch(v) {
  show(""); screen = new Watch(app, v, { server, close: home, done: () => back(v), toast });
  if (!v.shots) (async () => { try { const c = await cuts(v.url), { shots } = await server({ do: "shots", video: v.id, cuts: c.cuts, length: c.length }); v.shots = shots; } catch (e) { console.warn("shots", e); } })();
}

// ---------- read back ----------
async function back(v) {
  show(bar("What I heard", 1) + `<div class="scroll"><div id="ls"></div><div id="pl"></div></div><div class="foot" id="ft"><button class="btn soft" id="mo">Add another note</button></div>`); onBack(() => watch(v)); $("#mo").onclick = () => watch(v); let gone = false; screen = { close: () => (gone = true) };
  let notes; try { ({ notes } = await server({ do: "notes", video: v.id })); } catch (e) { return toast(e.message); } if (gone) return;
  if (!notes.length) { $("#ls").innerHTML = `<div class="t">No notes yet</div><div class="sm">Play the video and say what you'd change.</div>`; if (v.res === "360p") full(v); return; }
  const list = (plan) => { $("#ls").innerHTML = notes.map((n) => { const f = fixOf(plan, n, v); return `<div class="note" data-n="${n.n}">${n.frame ? `<img src="${esc(n.frame)}" alt="">` : '<div class="none"></div>'}<div class="b">${LABEL[n.kind] ? `<div class="sm">${LABEL[n.kind]}</div>` : ""}<div class="h">${esc(n.meaning)}</div><div class="sm" dir="auto">${clock(n.sec)} · “${esc(n.words)}”</div>${f ? `<div class="res ${f.way === "cannot" ? "no" : ""}">${esc(way(f, v))}</div>${f.result ? `<div class="sm">After the fix: ${esc(f.result)}</div>` : ""}${f.risk ? `<div class="sm">${esc(f.risk)}</div>` : ""}${f.way === "words" && v.changeable ? `<button class="do" data-do="${n.n}">Change it · ${money(priceOf(v.seconds, v.res || "720p"))}</button>` : ""}${f.way === "fresh" ? `<button class="do" data-do="${n.n}">Make a new version · ${money(priceOf(v.seconds, "360p"))}</button>` : ""}` : ""}</div><button class="x" data-x="${n.n}" aria-label="Remove this note">${svg("x")}</button></div>`; }).join("");
    $("#ls").querySelectorAll("[data-x]").forEach((b) => (b.onclick = async () => { b.disabled = true; try { await server({ do: "drop", video: v.id, n: +b.dataset.x }); back(v); } catch (e) { toast(e.message); b.disabled = false; } }));
    $("#ls").querySelectorAll("[data-do]").forEach((b) => { const tap = crypto.randomUUID(); b.onclick = async () => { b.disabled = true; const f = fixOf(plan, notes.find((n) => n.n === +b.dataset.do), v); try { const fresh = f.way === "fresh", res = fresh ? "360p" : v.res || "720p", { id } = await server({ do: "change", video: v.id, tap, order: f.order, fresh, res, quoted: priceOf(v.seconds, res) }); waiting(id, fresh ? "Making a new version" : "Changing your video"); } catch (e) { toast(e.message); b.disabled = false; } }; });
  }; list();
  $("#pl").innerHTML = `<div class="said">Thinking about the best way to fix ${notes.filter((n) => n.kind === "change").length === 1 ? "it" : "them"}…</div>`;
  try { const p = await server({ do: "pack", video: v.id }); if (gone) return; list(p.plan); const q = v.changeable ? "" : p.plan?.question; $("#pl").innerHTML = `<div class="said">${v.changeable ? "Your notes are ready. Tap a change to make it. Nothing has changed yet." : "Your notes are ready for the edit. Nothing has changed yet."}${q ? `<div class="h" style="margin-top:8px">${esc(q)}</div>` : ""}</div>`; if (v.res === "360p") full(v); }
  catch (e) { if (!gone) $("#pl").innerHTML = `<div class="said">Your notes are saved. The plan didn't come through, so open this again in a minute.</div>`; }
}
/** Finboy has no cutting table. A look can be changed in the clip itself; speed, movement and shots need a new version from the same pictures (the clip keeps its movement, tested Dec 28). */
const fixOf = (plan, n, v) => { const f = plan?.fixes?.find((x) => Number(x.note) === n.n); return f && v.changeable && n.kind === "change" && !["words", "cannot"].includes(f.way) ? { note: n.n, way: "fresh", order: n.meaning, risk: "The rest of the video can look a little different too." } : f; };
const LABEL = { keep: "Don't touch", rule: "For all your videos", fact: "Good to know" };
const way = (f, v) => ({ fresh: "Needs a new version", cut: "Ready for the edit", words: v.changeable ? "Can be changed right here" : "Needs this shot redrawn", remake: "Needs this shot filmed again", all: "Needs a new version", cannot: "Not possible as asked" })[f.way] || "Ready for the edit";
function full(v) { if ($("#fu")) return; const cost = v.seconds * prices["1080p"] + 0.03, b = document.createElement("button"), tap = crypto.randomUUID(); b.className = "btn"; b.id = "fu"; b.textContent = `I like it, make it full quality · ${money(cost)}`; b.onclick = async () => { b.disabled = true; try { const { id } = await server({ do: "change", video: v.id, tap, res: "1080p", quoted: cost, order: "Render this same video again in full quality: the same people, clothes, movements, cuts and timing. Keep everything else the same." }); waiting(id, "Making it full quality"); } catch (e) { toast(e.message); b.disabled = false; } }; $("#ft").prepend(b); if ($("#ls [data-do]")) b.insertAdjacentHTML("afterend", '<div class="sm" style="text-align:center">Full quality keeps the video as it is now. It does not make the changes above.</div>'); }

// ---------- a place in the app ----------
export const watching = () => screen instanceof Watch;                // that screen has its own microphone: Finboy's own talk rests
export function renderVideos() {
  if (root?.host?.isConnected) return;
  const host = document.createElement("div"); host.className = "video-host"; root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<link rel="stylesheet" href="/finboy/video/video.css"><main id="app"></main>'; app = $("#app"); X.mount(host); home();
}
addEventListener("hashchange", () => { if (root && !location.hash.startsWith("#/videos")) { screen?.close?.(); screen = null; app?.replaceChildren(); root = app = null; } });
const ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="13" height="13" rx="3"/><path d="M16 10.5l5-3v9l-5-3"/></svg>';
export const homeTile = () => X.h("button", { class: "c-home", onclick: () => (location.hash = "#/videos") }, X.h("span", { class: "cat-ico", html: ICO }),
  X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Videos"), X.h("div", { class: "t-small" }, "Short videos from your product pictures")), X.h("span", { class: "c-go", html: X.I.back }));
