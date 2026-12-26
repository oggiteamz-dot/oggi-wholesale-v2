// Estalon — posting to Instagram, Facebook and TikTok (E3, Desk #1142, migration 210). Posting only: no comments, no messages, no numbers.
//   #/social                     accounts, what goes out, what went out
//   #/post/<batch>/<product>     1. pick photos (or a video)   2. words, how it will look, where, when
// The server decides everything that matters: whose company, approved or not, once and never twice. Photos arrive here already clean (no item
// code) and in the right shape, so what is on the screen is what goes out. Nothing shows until the company is switched on (v2_social_home().on).
//   v2_social_home() · v2_social_connect(place) · v2_social_account_off(id) · v2_social_set(auto, lang) · v2_social_post_save(p) · v2_social_post_act(id, act)
//   function estalon-social: ?do=shape · ?do=caption · ?do=go (on to the network's own page)
import { picBg, picImg } from "/estalon/pics.js";
let X = null, home = null, homeAt = 0, asking = null, D = null, timer = null;
export function initSocial(ctx) { X = ctx; }
export function resetSocial() { home = null; homeAt = 0; asking = null; D = null; clearTimeout(timer); }
export const socialOn = () => !!home?.on;
const FN = () => `${X.SB_URL}/functions/v1/estalon-social`;
const NAME = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" }, PLACES = Object.keys(NAME);
const svg = (d, w = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {      // plain signs of our own, no brand marks
  instagram: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8v.01" stroke-width="2.6"/>'),
  facebook: svg('<path d="M4 20V8a4 4 0 014-4h8a4 4 0 014 4v8a4 4 0 01-4 4h-3.5M12.5 20v-9a2.5 2.5 0 012.5-2.5h1M9.5 13H15"/>'),
  tiktok: svg('<path d="M10 11.2a4 4 0 104 4V4c.4 2.6 2 4.2 4.5 4.5"/>'),
  send: svg('<path d="M20 4L10.5 13.5M20 4l-6 16-3.5-6.5L4 10z"/>'), video: svg('<rect x="3" y="6" width="12.5" height="12" rx="2.5"/><path d="M15.5 10.5L21 7.5v9l-5.5-3"/>'), spark: svg('<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>'),
};
const s1 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const when = (d) => { const t = new Date(d), n = new Date(), day = (x) => new Date(x).setHours(0, 0, 0, 0), k = Math.round((day(t) - day(n)) / 864e5), h = t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${k === 0 ? "today" : k === 1 ? "tomorrow" : k === -1 ? "yesterday" : t.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, ${h}`; };
const WHY = { not_on: "Posting isn't open for this company yet.", not_ready: "This opens soon. OGGI is getting it ready.", no_account: "Pick at least one account.", not_approved: "One of these photos isn't approved anymore. Go back and pick again.",
  too_many_photos: "Ten photos at most.", in_the_past: "That time is already over. Pick a later one.", too_far: "Pick a day within the next six months.", bad_video: "The video didn't arrive. Add it again.", too_many_today: "That's the most for one day.",
  already_going: "It's already on its way.", connect_again: "Connect the account again first.", not_your_company: "You no longer have this company." };
const say = (e, or) => { const m = String(e?.message || e || ""), k = Object.keys(WHY).find((x) => m.includes(x)); return k ? WHY[k] : /fetch|network|Failed to/i.test(m) ? "No connection. Try again." : or; };
const rpc = async (fn, args) => { const { data, error } = await X.sb.rpc(fn, args); if (error) throw error; return data; };

export function loadSocial(force) {
  if (!force && home && Date.now() - homeAt < 30000) return Promise.resolve(home);
  if (asking) return asking;
  const co = X.co();
  const mine = asking = rpc("v2_social_home").then((d) => { if (co !== X.co()) return null; home = d; homeAt = Date.now(); return home; }).finally(() => { if (asking === mine) asking = null; });
  return mine;
}
async function ask(what, body) {
  const { data } = await X.sb.auth.getSession(), co = X.co();
  const r = await fetch(`${FN()}?do=${what}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", apikey: X.SB_KEY, Authorization: `Bearer ${data?.session?.access_token || ""}`, ...(co && co !== "all" ? { [X.HEADER]: co } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
const live = () => (home?.accounts || []).filter((a) => a.status === "on").sort((a, b) => PLACES.indexOf(a.place) - PLACES.indexOf(b.place));
const soon = (a) => a.expires && new Date(a.expires) - Date.now() < 10 * 864e5;      // says it before the connection runs out

window.addEventListener("hashchange", () => document.querySelectorAll(".scrim.so").forEach((x) => x.remove()));      // an open sheet never stays over the next screen

// ---------------------------------------------------------------- on the other screens
export function homeTile() {
  if (!home?.on) return null;
  const p = home.posts, bad = p.filter((x) => ["failed", "partly"].includes(x.status)).length, next = p.filter((x) => x.status === "ready").length, wait = p.filter((x) => x.status === "waiting").length, re = home.accounts.filter((a) => a.status !== "on" || soon(a)).length;
  const line = [bad ? `${s1(bad, "post")} didn't go out` : "", re ? `${s1(re, "account")} to connect again` : "", wait ? `${wait} waiting for approval` : "", next ? `${next} planned` : ""].filter(Boolean).slice(0, 2).join(" · ") || (live().length ? "Post your photos" : "Connect your accounts");
  return X.h("button", { class: "c-home", onclick: () => location.hash = "#/social" }, X.h("span", { class: "cat-ico", html: IC.send }),
    X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Social media"), X.h("div", { class: `t-small ${bad || re ? "so-hot" : ""}` }, line)), X.h("span", { class: "c-go", html: X.I.back }));
}
// under a product of a batch
export function postButton(b, it) {
  if (!home?.on || !(it.images || []).some((m) => okNow(m))) return null;
  const n = home.posts.filter((p) => String(p.item) === String(it.id) && p.status !== "failed").length;
  return X.h("button", { class: "so-post", onclick: () => location.hash = `#/post/${b.id}/${it.id}` }, X.h("span", { html: IC.send }), "Post to social media", n ? X.h("span", { class: "t-small" }, `${s1(n, "post")} so far`) : null);
}
const okNow = (m) => m.url && ["approved", "sending", "delivered"].includes(X.stateOf(m));

// ---------------------------------------------------------------- #/social
const LOOK = { preparing: ["go", "Getting ready"], waiting: ["wait", "Waiting for approval"], ready: ["ok", "Planned"], posting: ["go", "Posting…"], posted: ["ok", "Posted"], partly: ["bad", "Not everywhere"], failed: ["bad", "Didn't go out"] };
function stateLine(p) {
  if (p.status === "ready") return new Date(p.at) - Date.now() < 45000 ? "Going out now" : `Goes out ${when(p.at)}`;
  if (p.status === "waiting") return p.note ? `Change asked: ${p.note}` : new Date(p.at) > Date.now() ? `Waiting for approval, for ${when(p.at)}` : "Waiting for approval";
  if (p.status === "partly") return `Posted on ${p.sends.filter((s) => ["sent", "draft"].includes(s.status)).length} of ${p.sends.length}`;
  if (p.status === "posted" && p.sends.length && p.sends.every((s) => s.status === "draft")) return "In your TikTok. Open TikTok to post it";
  return LOOK[p.status][1];
}
function postCard(p) {
  const { h } = X, [cls] = LOOK[p.status], bad = ["failed", "partly"].includes(p.status);
  return h("div", { class: "so-card" }, h("button", { class: "so-open", "aria-label": `Post of ${p.code}`, onclick: () => postSheet(p.id) },
      picBg(h("span", { class: "so-th" }, p.shape === "reel" ? h("i", { html: IC.video }) : p.n > 1 ? h("i", {}, String(p.n)) : null), p.photo, 240),
      h("span", { class: "grow" }, h("span", { class: "t-head" }, p.code), h("span", { class: "so-cap", dir: "auto" }, p.caption || ""), h("span", { class: "so-st" }, h("span", { class: `dot-s ${cls}` }), h("span", {}, stateLine(p)))),
      h("span", { class: "so-pl" }, PLACES.filter((x) => p.sends.some((s) => s.place === x)).map((x) => h("i", { title: NAME[x], html: IC[x] })))),
    bad ? h("div", { class: "so-bad" }, h("span", {}, whyBad(p)), h("button", { class: "btn ghost sm", onclick: (e) => act(p.id, "retry", e.currentTarget) }, "Try again")) : null);
}
function whyBad(p) { const f = p.sends.filter((s) => s.status === "failed"); return f.length ? `${f.map((s) => NAME[s.place]).join(", ")}: ${f[0].err || "it was refused."}` : p.err || "Something went wrong."; }
async function act(id, what, btn) {
  if (btn) btn.disabled = true;
  try { await rpc("v2_social_post_act", { p_id: id, p_act: what }); X.toast({ cancel: "Post removed", retry: "Trying again", now: "On its way" }[what]); }
  catch (e) { X.toast(say(e, "Couldn't do it. Try again.")); }
  if (btn) btn.disabled = false;
  await loadSocial(true).catch(() => {}); paint();
}
function postSheet(id) {
  const { h } = X, p = home.posts.find((x) => x.id === id);
  if (!p) return;
  const close = () => scrim.remove(), before = ["waiting", "ready", "preparing"].includes(p.status);
  const scrim = h("div", { class: "scrim so", onclick: (e) => { if (e.target === scrim) close(); } }, h("div", { class: "sheet tall", role: "dialog", "aria-label": `Post of ${p.code}` }, h("div", { class: "grab" }),
    h("div", { class: "t-title" }, p.code), h("div", { class: "t-small", style: { margin: "2px 0 14px" } }, stateLine(p)),
    look(p.media.length ? p.media : [{ url: p.photo }], p.caption, p.shape),
    p.sends.map((s) => h("div", { class: "so-row" }, h("span", { class: "so-ic", html: IC[s.place] }), h("span", { class: "grow" }, h("b", {}, NAME[s.place]), h("span", { class: s.status === "failed" ? "so-hot" : "" },
      s.status === "failed" ? s.err : s.status === "sent" ? (s.practice ? "Practice, nothing was posted" : "Posted") : s.status === "draft" ? (s.practice ? "Practice, nothing was sent" : "In your TikTok as a draft") : s.name)),
      s.url ? h("a", { class: "btn ghost sm", href: s.url, target: "_blank", rel: "noopener" }, "Open") : null)),
    p.approved_by ? h("div", { class: "t-small", style: { marginTop: "12px" } }, `Approved by ${p.approved_by}`) : null,
    h("div", { class: "btns" }, p.status === "waiting" || (p.status === "ready" && new Date(p.at) > Date.now()) ? h("button", { class: "btn primary wide", onclick: () => { close(); act(p.id, "now"); } }, p.status === "waiting" ? "Approve and post now" : "Post now") : null,
      ["failed", "partly"].includes(p.status) ? h("button", { class: "btn primary wide", onclick: () => { close(); act(p.id, "retry"); } }, "Try again") : null,
      before && home.page ? h("a", { class: "btn ghost wide", href: home.page, target: "_blank", rel: "noopener" }, "See it on the page") : null,
      before || (p.status === "failed" && p.sends.every((s) => s.status === "failed")) ? h("button", { class: "btn ghost wide so-del", onclick: () => { close(); act(p.id, "cancel"); } }, "Remove this post") : null)));
  document.body.append(scrim);
}
async function connect(place, btn) {
  if (!home.can[place]) return X.toast(WHY.not_ready);
  btn.disabled = true;
  try {
    const d = await rpc("v2_social_connect", { p_place: place });
    if (d.code) { location.href = `${FN()}?do=go&c=${d.code}`; return; }
    X.toast(`Practice ${NAME[place]} connected`);
  } catch (e) { X.toast(say(e, "Couldn't connect. Try again.")); }
  btn.disabled = false; await loadSocial(true).catch(() => {}); paint();
}
function accountTile(place) {
  const { h } = X, mine = home.accounts.filter((a) => a.place === place), a = mine[0], again = a && (a.status !== "on" || soon(a));
  return h("button", { class: `so-acc ${a ? (again ? "again" : "on") : ""}`, "aria-label": `${NAME[place]}: ${a ? a.name : "connect"}`, onclick: (e) => (a && !again ? accountSheet(mine) : connect(place, e.currentTarget)) },
    h("span", { class: "so-ic", html: IC[place] }, ), h("b", {}, NAME[place]), h("span", {}, !a ? (home.can[place] ? "Connect" : "Opens soon") : a.status !== "on" ? "Reconnect" : again ? `Runs out ${new Date(a.expires).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : mine.length > 1 ? s1(mine.length, "account") : a.practice ? "Practice" : a.name));
}
function accountSheet(list) {
  const { h } = X, place = list[0].place, close = () => scrim.remove();
  const scrim = h("div", { class: "scrim so", onclick: (e) => { if (e.target === scrim) close(); } }, h("div", { class: "sheet", role: "dialog", "aria-label": NAME[place] }, h("div", { class: "grab" }), h("div", { class: "t-title", style: { marginBottom: "10px" } }, NAME[place]),
    list.map((a) => h("div", { class: "so-row" }, h("span", { class: "so-ic", html: IC[place] }), h("span", { class: "grow" }, h("b", {}, a.name), h("span", {}, a.practice ? "Nothing is really posted" : "Connected")),
      h("button", { class: "btn ghost sm", onclick: async (e) => { e.currentTarget.disabled = true; try { await rpc("v2_social_account_off", { p_id: a.id }); X.toast("Disconnected"); } catch (x) { X.toast(say(x, "Couldn't disconnect. Try again.")); } close(); await loadSocial(true).catch(() => {}); paint(); } }, "Disconnect"))),
    h("div", { class: "btns" }, home.practice ? null : h("button", { class: "btn ghost wide", onclick: (e) => connect(place, e.currentTarget) }, "Connect another one"), h("button", { class: "btn ghost wide", onclick: close }, "Close"))));
  document.body.append(scrim);
}
const LANGS = [["en", "English"], ["ar", "Lebanese"], ["both", "Lebanese and English"]];
const langPick = (value, onchange) => { const s = X.h("select", { class: "field so-sel", "aria-label": "Language of the captions", onchange: () => onchange(s.value) }, LANGS.map(([v, n]) => X.h("option", { value: v }, n))); s.value = value; return s; };
async function put(args, undo) { try { await rpc("v2_social_set", args); await loadSocial(true); } catch (e) { undo?.(); X.toast(say(e, "Couldn't save it. Try again.")); } paint(); }

let box = null;
function paint() {
  if (!box?.isConnected || !home) return;
  const { h } = X;
  if (!home.on) return box.replaceChildren(h("div", { class: "empty t-body" }, WHY.not_on));
  const bad = home.posts.filter((p) => ["failed", "partly"].includes(p.status)), open = home.posts.filter((p) => !["posted", "failed", "partly"].includes(p.status)), done = home.posts.filter((p) => p.status === "posted");
  const sw = h("button", { class: `so-sw ${home.auto ? "on" : ""}`, role: "switch", "aria-checked": String(home.auto), "aria-label": "Post everything I approve", onclick: () => {
    if (home.auto) return put({ p_auto: false });
    if (!live().length) return X.toast("Connect an account first.");
    X.sheet("Post everything I approve?", "When every photo of a product in a social media batch is approved, it's posted right away on all your accounts, with a caption by Estalon.", [["Switch it on", "primary", () => put({ p_auto: true })], ["Cancel", "ghost", null]]);
  } }, h("i"));
  box.replaceChildren(
    home.practice ? h("div", { class: "so-note" }, h("b", {}, "Practice"), " This is a test store. Try everything, nothing is really posted.") : "",
    h("div", { class: "so-accs" }, PLACES.map(accountTile)),
    ...(bad.length ? [h("div", { class: "t-label so-h" }, "Needs you"), ...bad.map(postCard)] : []),
    ...(open.length ? [h("div", { class: "t-label so-h" }, "Coming up"), ...open.map(postCard)] : []),
    ...(done.length ? [h("div", { class: "t-label so-h" }, "Posted"), ...done.slice(0, 20).map(postCard)] : []),
    home.posts.length ? "" : h("div", { class: "empty t-body" }, live().length ? "Open a batch and tap Post to social media under a product." : "Connect an account, then post your photos from any batch."),
    h("div", { class: "so-set" }, h("div", { class: "so-setr" }, h("span", { class: "grow" }, h("b", {}, "Post everything I approve"), h("span", {}, home.auto ? "On, for social media batches" : "Off. You post each one yourself")), sw),
      h("div", { class: "so-setr" }, h("span", { class: "grow" }, h("b", {}, "Captions in")), langPick(home.lang, (v) => put({ p_lang: v })))));
  clearTimeout(timer);
  if (home.posts.some((p) => ["preparing", "posting"].includes(p.status) || (p.status === "ready" && new Date(p.at) - Date.now() < 60000))) timer = setTimeout(async () => { if (box?.isConnected && !document.hidden) { await loadSocial(true).catch(() => {}); paint(); } }, 4000);
}
export async function renderSocial(hash) {
  const { h, I } = X, co = X.co(), q = new URLSearchParams(hash.split("?")[1] || "");
  if (hash.includes("?")) history.replaceState(null, "", "#/social");
  box = h("div", {}, h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  X.mount(h("div", { class: "bar lined" }, h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => location.hash = "#/" }), h("div", { class: "grow" }, h("div", { class: "t-head" }, "Social media"), h("div", { class: "t-small" }, X.store()))), h("div", { class: "page" }, box));
  if (home) paint();
  const p = NAME[q.get("p")] || "the account";
  if (q.get("done")) X.toast(`${NAME[q.get("done")] || "Account"} is connected`);
  else if (q.get("failed")) X.toast({ no: `You didn't allow ${p}. Tap Connect to try again.`, none: `No ${p} business account came back. It has to be a business or creator account.`, old: "That connection took too long. Tap Connect again." }[q.get("failed")] || "Couldn't connect right now. Try again in a minute.", 6000);
  try { await loadSocial(true); } catch (e) { if (!home && box?.isConnected) box.replaceChildren(h("div", { class: "empty t-body" }, say(e, "Couldn't load. Try again."))); return; }
  if (co === X.co()) paint();
}

// ---------------------------------------------------------------- how it will look: a plain post of our own drawing, with the real photo in the real shape
function look(media, caption, shape, extra) {
  const { h } = X, n = media.length, dots = n > 1 ? h("div", { class: "so-dots" }, media.map((_, i) => h("i", { class: i ? "" : "on" }))) : null;
  const strip = h("div", { class: `so-strip ${shape === "feed" ? "" : "tall"}`, tabindex: n > 1 ? "0" : null, "aria-label": n > 1 ? `${n} photos, swipe` : null, onscroll: () => { const k = Math.round(Math.abs(strip.scrollLeft) / strip.clientWidth); dots && [...dots.children].forEach((d, i) => d.classList.toggle("on", i === k)); } },
    media.map((m) => m.kind === "video" ? h("video", { src: m.local || m.url, poster: m.cover || null, playsinline: true, muted: true, loop: true, controls: true, preload: "metadata" }) : h("span", { class: m.busy ? "busy" : "" }, h("img", { src: m.url, alt: "", decoding: "async" }), m.busy ? h("span", { class: "spin" }) : null)));
  return h("div", { class: "so-look" }, h("div", { class: "so-who" }, h("span", {}, X.store().slice(0, 1).toUpperCase()), h("b", {}, X.store()), n > 1 ? h("em", {}, `1 of ${n}`) : null), strip, dots, shape === "story" ? null : extra || (caption ? h("div", { class: "so-text", dir: "auto" }, caption) : null));
}

// ---------------------------------------------------------------- #/post/<batch>/<product>
const shaped = new Map();        // run+shape -> promise of the clean copy's address
const clean = (item, run, shape) => { const k = `${run}/${shape}`; if (!shaped.has(k)) shaped.set(k, ask("shape", { item, run, shape }).then((r) => r.url).catch((e) => { shaped.delete(k); throw e; })); return shaped.get(k); };
export async function renderPost(hash) {
  const [, , b, i] = hash.split("/"), batch = X.batches().find((x) => String(x.id) === b), it = (batch?.items || []).find((x) => String(x.id) === i);
  const back = () => (location.hash = `#/b/${b}`);
  if (!home) await loadSocial().catch(() => {});
  if (location.hash !== hash) return;
  if (!it || !home?.on) return X.mount(top("Post", back), X.h("div", { class: "page" }, X.h("div", { class: "empty t-body" }, X.loaded() ? (home?.on ? "This product isn't here anymore." : WHY.not_on) : X.h("span", { class: "spin", style: { margin: "0 auto" } }))));
  if (D?.key !== `${X.co()}/${b}/${i}`) {
    const ok = (it.images || []).filter(okNow), first = ok.filter((m) => m.slot !== "main").length ? ok : ok;
    D = { key: `${X.co()}/${b}/${i}`, once: X.uid(), b, item: it.id, code: it.code, step: 1, shape: "feed", runs: first.slice(0, 1).map((m) => m.run), video: null, caption: "", lang: home.lang || "en", go: "now", at: "", to: null };
  }
  D.images = (it.images || []).filter(okNow);
  D.runs = D.runs.filter((r) => D.images.some((m) => m.run === r));
  (D.step === 1 ? step1 : step2)();
}
export const postBusy = () => location.hash.startsWith("#/post/") && !!D;
const top = (title, back, sub) => X.h("div", { class: "bar lined" }, X.h("button", { class: "icon-btn", "aria-label": "Back", html: X.I.back, onclick: back }), X.h("div", { class: "grow" }, X.h("div", { class: "t-head" }, title), sub ? X.h("div", { class: "t-small" }, sub) : null));
const dock = (...k) => X.h("div", { class: "dock" }, X.h("div", { class: "inner" }, k));

function step1() {
  const { h, I } = X, story = D.shape === "story", most = story ? 1 : 10, n = D.runs.length;
  const pick = (r) => { D.video = null; D.runs = D.runs.includes(r) ? D.runs.filter((x) => x !== r) : most === 1 ? [r] : D.runs.length >= most ? (X.toast(WHY.too_many_photos), D.runs) : [...D.runs, r]; again(); };
  const again = () => { const y = scrollY; step1(); scrollTo(0, y); };
  const seg = (v, name) => h("button", { type: "button", class: D.shape === v || (v === "feed" && D.shape === "reel") ? "on" : "", "aria-pressed": String(D.shape === v), onclick: () => { D.shape = v; if (v === "story") { D.runs = D.runs.slice(0, 1); D.video = null; } again(); } }, name);
  const v = D.video;
  X.mount(top(`Post ${D.code}`, () => (location.hash = `#/b/${D.b}`), "Step 1 of 2"), h("div", { class: "page" },
    h("div", { class: "t-title", style: { margin: "10px 2px 4px" } }, "What do you want to post?"), h("div", { class: "t-small", style: { margin: "0 2px 14px" } }, story ? "One photo for your story." : "Tap photos in the order people swipe through them. One, or up to ten."),
    h("div", { class: "seg so-seg" }, seg("feed", "Post"), seg("story", "Story")),
    h("div", { class: "grid-imgs so-grid" }, D.images.map((m) => { const k = D.runs.indexOf(m.run); return h("button", { type: "button", class: `rv-tile ${k >= 0 ? "picked" : ""}`, "aria-pressed": String(k >= 0), "aria-label": `${X.KIND_LABEL[m.slot] || m.slot}${k >= 0 ? `, number ${k + 1}` : ""}`, onclick: () => pick(m.run) }, picImg(h, m.url, 800), h("span", { class: `so-num ${k >= 0 ? "on" : ""}` }, k >= 0 ? (most === 1 ? h("i", { html: I.check }) : k + 1) : "")); }),
      story ? null : h("button", { type: "button", class: `so-vid ${v ? "picked" : ""}`, onclick: () => file.click() }, v?.cover ? h("img", { src: v.cover, alt: "" }) : null, h("span", {}, h("i", { html: IC.video }), v ? (v.state === "done" ? "Your video" : v.state === "error" ? "Try again" : `${Math.round((v.p || 0) * 100)}%`) : "Use a video")))),
    dock(h("button", { class: "btn primary wide", disabled: !(n || v?.state === "done"), onclick: () => { D.step = 2; step2(); } }, v ? (v.state === "done" ? "Next" : "Uploading…") : n > 1 ? `Next with ${n} photos` : "Next")));
  const file = h("input", { type: "file", accept: "video/mp4,video/quicktime", hidden: true, onchange: () => { const f = file.files[0]; if (f) addVideo(f); } });
  $app().append(file);
}
const $app = () => document.querySelector("#app");
async function addVideo(f) {
  const { h } = X, d = D, local = URL.createObjectURL(f), v = h("video", { src: local, muted: true, playsinline: true, preload: "auto" });
  if (f.size > 100 * 1048576) return X.toast("The video is too big. 100 MB at most.");
  const ok = await new Promise((y) => { v.onloadeddata = () => y(true); v.onerror = () => y(false); setTimeout(() => y(v.readyState >= 2), 8000); });
  if (!ok) return X.toast("This video can't be opened. Use an MP4.");
  if (v.duration < 3 || v.duration > 90) return X.toast("A reel is 3 to 90 seconds long.");
  await new Promise((y) => { v.onseeked = y; v.currentTime = Math.min(1, v.duration / 2); setTimeout(y, 2500); });
  const c = h("canvas", { width: 720, height: Math.round(720 * v.videoHeight / v.videoWidth) }); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  const jpg = await new Promise((y) => c.toBlob(y, "image/jpeg", .85)), id = X.uid(), ext = /quicktime|\.mov$/i.test(f.type + f.name) ? "mov" : "mp4", wid = X.wid();
  if (Math.abs(v.videoWidth / v.videoHeight - 9 / 16) > .03) X.toast("This video isn't a tall 9:16. It may show with empty bars.", 5000);
  d.runs = []; d.shape = "reel"; d.video = { state: "up", p: 0, cover: URL.createObjectURL(jpg), local, w: v.videoWidth, h: v.videoHeight, secs: Math.round(v.duration), path: `${wid}/video/${id}.${ext}`, poster: `${wid}/video/${X.uid()}.jpg` };
  const mine = d.video, redraw = () => { if (D === d && d.video === mine && d.step === 1 && location.hash.startsWith("#/post/")) step1(); };
  redraw();
  const { data } = await X.sb.auth.getSession(), put = (path, blob, mime, on) => new Promise((y, no) => { const x = new XMLHttpRequest(); x.open("POST", `${X.SB_URL}/storage/v1/object/estalon-social/${path}`); x.setRequestHeader("Authorization", `Bearer ${data?.session?.access_token}`); x.setRequestHeader("apikey", X.SB_KEY); x.setRequestHeader("Content-Type", mime);
    x.upload.onprogress = (e) => on?.(e.loaded / e.total); x.onload = () => (x.status < 300 ? y() : no(new Error("upload " + x.status))); x.onerror = () => no(new Error("network")); x.send(blob); });
  let last = 0;
  try { await put(mine.poster, jpg, "image/jpeg"); await put(mine.path, f, ext === "mov" ? "video/quicktime" : "video/mp4", (p) => { mine.p = p; if (Date.now() - last > 400) { last = Date.now(); redraw(); } }); mine.state = "done"; }
  catch (e) { mine.state = "error"; X.toast(say(e, "The video didn't upload. Try again.")); }
  redraw();
}

function step2() {
  const { h } = X, d = D, story = d.shape === "story", accs = live().filter((a) => !story || a.story), back = () => { d.step = 1; step1(); };
  if (!d.to) d.to = accs.map((a) => a.id); else d.to = d.to.filter((x) => accs.some((a) => a.id === x));
  const media = d.video ? [{ kind: "video", local: d.video.local, cover: d.video.cover }] : d.runs.map((r) => ({ run: r, url: d.ready?.[`${r}/${story ? "story" : "feed"}`] || d.images.find((m) => m.run === r)?.url, busy: !d.ready?.[`${r}/${story ? "story" : "feed"}`] }));
  const cap = h("textarea", { class: "field so-ta", dir: "auto", maxlength: 2200, rows: 5, placeholder: "Write a caption, or let Estalon write it", "aria-label": "Caption", oninput: () => { d.caption = cap.value; } }); cap.value = d.caption;
  const wr = h("button", { class: "btn ghost sm so-wr", type: "button", onclick: () => writeIt() }, h("span", { html: IC.spark }), "Write it for me");
  async function writeIt() {
    wr.disabled = true; wr.replaceChildren(h("span", { class: "spin" }), "Writing…");
    try { const r = await ask("caption", { item: d.item, runs: d.runs, lang: d.lang, shape: d.shape }); if (D === d) { const old = d.caption; d.caption = cap.value = r.caption; if (old.trim()) X.toast("New caption", 6000, { label: "Undo", fn: () => { d.caption = cap.value = old; } }); } }
    catch (e) { X.toast(say(e, "Couldn't write it now. Try again.")); }
    wr.disabled = false; wr.replaceChildren(h("span", { html: IC.spark }), "Write it for me");
  }
  const at = h("input", { class: "field", type: "datetime-local", "aria-label": "Day and time", value: d.at, min: local(new Date()), oninput: () => { d.at = at.value; label(); } });
  const err = h("div", { class: "err-line", role: "alert" }), btn = h("button", { class: "btn primary wide", onclick: send });
  const label = () => { btn.textContent = d.go === "now" ? "Post now" : d.go === "ask" ? "Send for approval" : d.at ? `Post ${when(d.at)}` : "Pick a day and time"; };
  const goes = h("div", { class: "seg so-seg3" }), atBox = h("div", {});
  const paintGo = () => { goes.replaceChildren(...[["now", "Now"], ["at", "Later"], ["ask", "Ask first"]].map(([v, n]) => h("button", { type: "button", class: d.go === v ? "on" : "", "aria-pressed": String(d.go === v), onclick: () => { d.go = v; if (v !== "now" && !d.at) { const t = new Date(Date.now() + 864e5); t.setHours(18, 0, 0, 0); d.at = at.value = local(t); } paintGo(); } }, n)));
    atBox.replaceChildren(...(d.go === "now" ? [] : [at]), ...(d.go === "ask" ? [h("div", { class: "t-small", style: { margin: "8px 2px 0" } }, "It shows on your approval page and waits. It goes out at this time once someone approves it.")] : [])); label(); };
  const to = h("div", { class: "so-to" }), note = h("div", { class: "t-small", style: { margin: "8px 2px 0" } });
  const paintTo = () => { to.replaceChildren(...accs.map((a) => { const on = d.to.includes(a.id); return h("button", { type: "button", class: `so-chip ${on ? "on" : ""}`, "aria-pressed": String(on), onclick: () => { d.to = on ? d.to.filter((x) => x !== a.id) : [...d.to, a.id]; err.textContent = ""; paintTo(); } }, h("i", { html: IC[a.place] }), a.practice || accs.filter((x) => x.place === a.place).length < 2 ? NAME[a.place] : a.name); }));
    note.textContent = accs.some((a) => a.place === "tiktok" && d.to.includes(a.id)) ? "TikTok gets it as a draft. Open TikTok to choose who sees it, and post it there." : ""; };
  X.mount(top(`Post ${d.code}`, back, "Step 2 of 2"), h("div", { class: "page" }, look(media, "", d.shape, h("div", { class: "so-capbox" }, cap, h("div", { class: "so-tools" }, wr, langPick(d.lang, (v) => { d.lang = v; })))),
    h("div", { class: "t-label so-h" }, "Where"), accs.length ? to : h("button", { class: "btn ghost wide", onclick: () => location.hash = "#/social" }, "Connect an account"), note,
    h("div", { class: "t-label so-h" }, "When"), goes, atBox, err), dock(btn));
  paintTo(); paintGo();
  if (!d.video) { const sh = story ? "story" : "feed"; d.ready ||= {}; const miss = d.runs.filter((r) => !d.ready[`${r}/${sh}`]);
    if (miss.length) Promise.allSettled(miss.map(async (r) => { const u = await clean(d.item, r, sh), im = new Image(); im.src = u; await im.decode().catch(() => {}); d.ready[`${r}/${sh}`] = u; const el = document.querySelectorAll(".so-strip > span")[d.runs.indexOf(r)]; if (D === d && d.step === 2 && el) { el.querySelector("img").src = u; el.classList.remove("busy"); el.querySelector(".spin")?.remove(); } }))
      .then((l) => { if (l.some((x) => x.status === "rejected") && D === d && d.step === 2) err.textContent = say(l.find((x) => x.status === "rejected").reason, "A photo couldn't be prepared. Go back and pick another one."); }); }
  async function send() {
    if (!d.to.length) { err.textContent = accs.length ? WHY.no_account : "Connect an account first."; return; }
    if (d.go !== "now" && (!d.at || new Date(d.at) < Date.now())) { err.textContent = WHY.in_the_past; return; }
    btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" })); err.textContent = "";
    try {
      await rpc("v2_social_post_save", { p: { once: d.once, item: d.item, shape: d.shape, runs: d.runs, video: d.video ? { path: d.video.path, cover: d.video.poster, w: d.video.w, h: d.video.h, secs: d.video.secs } : null, caption: d.caption, lang: d.lang, accounts: d.to, go: d.go, at: d.go === "now" ? null : new Date(d.at).toISOString() } });
      X.toast(d.go === "now" ? "On its way" : d.go === "ask" ? "Waiting for approval" : `Planned for ${when(d.at)}`);
      D = null; homeAt = 0; location.hash = "#/social";
    } catch (e) { btn.disabled = false; label(); err.textContent = say(e, "Couldn't send it. Try again."); }
  }
}
const local = (t) => new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
