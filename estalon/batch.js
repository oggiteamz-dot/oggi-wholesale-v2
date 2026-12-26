// Estalon — the page behind the link in "Your batch is ready" (Desk #1141, V3 repo db/e2).
//   /b/<code>  opens without signing in: the photos of this one batch by product, look large, download one or all, share.
//   Somebody of this company who is signed in on this phone also sees "Approve all" and "Close this link". The server decides both.
// Small copies first (pics.js), the full photo only when it is opened or downloaded. Nothing else of the app is loaded.
import { picImg, sharp, warm } from "/estalon/pics.js";
import { zipOf, save } from "/estalon/zip.js";

const SB_URL = "https://olaipgdckbgjediddloj.supabase.co", SB_KEY = "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";
const code = location.pathname.split("/")[2] || "", box = document.getElementById("batch");
const AR = (navigator.languages?.[0] || navigator.language || "en").toLowerCase().startsWith("ar");
document.documentElement.lang = AR ? "ar" : "en"; document.documentElement.dir = AR ? "rtl" : "ltr";
const count = (n, en, ar) => (AR ? (n === 1 ? ar[0] : n === 2 ? ar[1] : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? ar[2] : ar[3]}`) : `${n} ${en}${n === 1 ? "" : "s"}`);
const nPhotos = (n) => count(n, "photo", ["صورة واحدة", "صورتان", "صور", "صورة"]), nProducts = (n) => count(n, "product", ["منتج واحد", "منتجان", "منتجات", "منتجًا"]);
const T = AR ? { all: "نزّل كل الصور", share: "شارك", one: "نزّل", approve: "وافق على الكل", ask: "الموافقة على {p}؟", askText: "ثم تذهب إلى الأماكن التي اخترتها.", yes: "نعم، وافق", no: "إلغاء", approved: "تمت الموافقة: {p}", close: "أغلق هذا الرابط", closeAsk: "إغلاق كل روابط هذه الدفعة؟", closeText: "لن يفتحها أحد بعد الآن. الصور تبقى في Estalon.", closeYes: "أغلق", gone: "هذا الرابط مغلق", goneText: "انتهت مدته أو أُغلق. اطلب رابطًا جديدًا.", net: "لا اتصال", netText: "تحقق من الاتصال وحاول مرة أخرى.", again: "حاول مرة أخرى", busy: "{a} من {b}", lost: "لم تصل {p}. حاول مرة أخرى.", saved: "الملف في التنزيلات", copied: "تم نسخ الرابط", fail: "لم ينجح. حاول مرة أخرى.", back: "إغلاق", until: "يعمل هذا الرابط حتى {d}", none: "لا صور هنا بعد", next: "التالية", prev: "السابقة" }
  : { all: "Download all", share: "Share", one: "Download", approve: "Approve all", ask: "Approve {p}?", askText: "They then go to the places you picked.", yes: "Yes, approve", no: "Cancel", approved: "Approved: {p}", close: "Close this link", closeAsk: "Close every link of this batch?", closeText: "Nobody can open them any more. The photos stay in Estalon.", closeYes: "Close", gone: "This link is closed", goneText: "Its time is over, or it was closed. Ask for a new one.", net: "No connection", netText: "Check the connection and try again.", again: "Try again", busy: "{a} of {b}", lost: "{p} did not arrive. Try again.", saved: "The file is in your downloads", copied: "Link copied", fail: "It did not work. Try again.", back: "Close", until: "This link works until {d}", none: "No photos here yet", next: "Next", prev: "Previous" };
const fill = (s, g) => s.replace(/\{(\w)\}/g, (_, k) => g[k]);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === "class") el.className = v; else if (k === "svg") el.innerHTML = v; else if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>', NEXT = '<svg class="bp-flip" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>', PREV = NEXT.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6");
let toastT; const toast = (m) => { const t = document.getElementById("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2800); };

// a phone that is signed in to Estalon asks as that person; everybody else with the public key. The app's own library is only loaded for the first.
let who = null;
async function session() {
  try { if (!localStorage.getItem("oggi-v2-auth")) return null; } catch { return null; }
  try {
    if (!who) { await new Promise((ok, no) => { const s = h("script", { src: "/js/lib/vendor/supabase-js.umd.js" }); s.onload = ok; s.onerror = no; document.head.append(s); }); who = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "oggi-v2-auth" } }); }
    return (await who.auth.getSession()).data?.session?.access_token || null;
  } catch { return null; }
}
async function ask(fn, args) {
  const token = await session();
  const go = (t) => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json", "Content-Profile": "wholesale_v2", ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(args) });
  let r = await go(token); if (r.status === 401 && token) r = await go(null);      // an old sign-in must not lock anybody out of an open page
  if (!r.ok) throw new Error(String(r.status)); return r.json();
}

let d = null, list = [];
const day = (at) => new Date(at).toLocaleDateString(AR ? "ar-LB-u-nu-latn" : "en-GB", { day: "numeric", month: "long" });
const ext = (u) => (/\.(png|webp|jpe?g)(?:$|\?)/i.exec(u) || [, "jpg"])[1];
const nameOf = (p) => `${p.code} ${p.i}.${ext(p.url)}`;
const wordmark = () => h("div", { class: "wordmark" }, h("i"), "Estalon");
function message(title, text, btn) { box.replaceChildren(h("div", { class: "bp-top" }, wordmark()), h("div", { class: "bp-gone" }, h("h1", { class: "t-title" }, title), h("p", { class: "t-body", style: "margin:0;color:var(--ink-2)" }, text), btn || null)); }
async function load() {
  if (!/^[0-9a-f]{64}$/.test(code)) return message(T.gone, T.goneText);
  if (!d) box.replaceChildren(h("div", { class: "bp-gone" }, h("span", { class: "spin" })));
  let r; try { r = await ask("v2_estalon_batch_page", { p_code: code }); } catch { if (!d) message(T.net, T.netText, h("button", { class: "btn primary", onclick: load }, T.again)); return; }
  if (!r.ok) { d = null; return message(T.gone, T.goneText); }
  d = r; list = r.products.flatMap((p) => p.photos.map((url, i) => ({ url, code: p.code, i: i + 1 }))); paint();
}
function paint() {
  let at = 0; const yes = d.mine && d.waiting > 0;
  box.replaceChildren(
    h("div", { class: "bp-top" }, wordmark()),
    h("div", { class: "bp-head" }, h("h1", { class: "t-title", style: "margin:0" }, h("bdi", {}, d.company)), h("div", { class: "t-body", style: "color:var(--ink-2)" }, [nPhotos(list.length), nProducts(d.products.length), day(d.made)].join(" · "))),
    list.length ? h("div", { class: "bp-do" },
      yes ? h("button", { class: "btn primary main", onclick: approve }, `${T.approve} (${d.waiting})`) : null,
      h("button", { class: `btn ${yes ? "ghost" : "primary"}`, onclick: (e) => all(e.currentTarget) }, T.all),
      h("button", { class: "btn ghost", onclick: () => share({ title: d.company, url: location.href }) }, T.share)) : h("p", { class: "empty" }, T.none),
    ...d.products.map((p) => h("section", { class: "bp-prod", "aria-label": p.code },
      h("h2", {}, h("bdi", { class: "t-head" }, p.code), h("span", { class: "t-small" }, nPhotos(p.photos.length))),
      h("div", { class: "bp-grid" }, p.photos.map((url, i) => { const n = at++, im = picImg(h, url, 240, { alt: `${p.code} ${i + 1}` }); im.addEventListener("load", () => im.classList.add("in")); return h("button", { class: "bp-tile", onclick: () => view(n) }, im); })))),
    h("div", { class: "bp-foot" }, h("span", { class: "t-small" }, fill(T.until, { d: day(d.until) })), d.mine ? h("button", { onclick: close }, T.close) : null));
}
async function share(what) {
  if (navigator.share) { try { await navigator.share(what); return; } catch (e) { if (e?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(location.href); toast(T.copied); } catch { toast(T.fail); }
}
async function all(btn) {
  const label = btn.textContent; btn.disabled = true;
  const say = (a, b) => btn.replaceChildren(h("span", { class: "spin" }), fill(T.busy, { a, b })); say(0, list.length);
  try { const r = await zipOf(list.map((p) => ({ url: p.url, name: nameOf(p) })), say); if (r.lost === list.length) throw new Error("none"); save(r.blob, `${d.company} ${new Date(d.made).toLocaleDateString("en-CA")}.zip`.replace(/[\\/:*?"<>|]+/g, "-")); toast(r.lost ? fill(T.lost, { p: nPhotos(r.lost) }) : T.saved); }
  catch { toast(T.fail); } finally { btn.disabled = false; btn.textContent = label; }
}
function sure(title, text, yes, go) {
  const s = h("div", { class: "scrim", onclick: (e) => { if (e.target === s) s.remove(); } }), btn = h("button", { class: "btn primary wide", onclick: async () => { btn.disabled = true; try { await go(); s.remove(); } catch { btn.disabled = false; toast(T.fail); } } }, yes);
  s.append(h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": title }, h("div", { class: "grab" }), h("div", { class: "t-title" }, title), h("div", { class: "t-body", style: "color:var(--ink-2);margin:6px 0 16px" }, text), h("div", { class: "btns" }, btn, h("button", { class: "btn ghost wide", onclick: () => s.remove() }, T.no))));
  document.body.append(s); btn.focus();
}
const approve = () => sure(fill(T.ask, { p: nPhotos(d.waiting) }), T.askText, T.yes, async () => { const r = await ask("v2_estalon_batch_page_do", { p_code: code, p_do: "approve" }); if (!r.ok) throw new Error(r.why); toast(fill(T.approved, { p: nPhotos(r.n) })); await load(); });
const close = () => sure(T.closeAsk, T.closeText, T.closeYes, async () => { const r = await ask("v2_estalon_batch_page_do", { p_code: code, p_do: "close" }); if (!r.ok) throw new Error(r.why); await load(); });

function view(n) {
  const before = document.activeElement, img = h("img", {}), title = h("bdi", { class: "t-head" }), of = h("div", { class: "t-small" }); let x0 = null;
  const blob = async () => { const r = await fetch(list[n].url); if (!r.ok) throw new Error("photo"); return r.blob(); };
  const show = () => { const p = list[n]; sharp(img, p.url); img.alt = `${p.code} ${p.i}`; title.textContent = p.code; of.textContent = fill(T.busy, { a: n + 1, b: list.length }); warm([list[n + 1]?.url, list[n - 1]?.url]); };
  const go = (by) => { n = (n + by + list.length) % list.length; show(); };
  const end = () => { v.remove(); document.removeEventListener("keydown", key); document.body.style.overflow = ""; before?.focus?.(); }, key = (e) => { if (e.key === "Escape") end(); if (e.key === "ArrowRight") go(AR ? -1 : 1); if (e.key === "ArrowLeft") go(AR ? 1 : -1); };
  const busy = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch { toast(T.fail); } finally { b.disabled = false; } };
  const v = h("div", { class: "bp-view", role: "dialog", "aria-modal": "true", "aria-label": T.all },
    h("div", { class: "top" }, h("button", { class: "icon-btn", "aria-label": T.back, svg: X, onclick: end }), h("div", { class: "grow" }, title, of), h("button", { class: "icon-btn", "aria-label": T.prev, svg: PREV, onclick: () => go(-1) }), h("button", { class: "icon-btn", "aria-label": T.next, svg: NEXT, onclick: () => go(1) })),
    h("div", { class: "stage", ontouchstart: (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, ontouchend: (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 45) go((dx < 0) === !AR ? 1 : -1); } }, img),
    h("div", { class: "foot" }, h("button", { class: "btn primary", onclick: busy(async () => save(await blob(), nameOf(list[n]))) }, T.one),
      h("button", { class: "btn ghost", onclick: busy(async () => { const p = list[n], f = new File([await blob()], nameOf(p), { type: "image/jpeg" }); if (navigator.canShare?.({ files: [f] })) await share({ files: [f] }); else await share({ title: p.code, url: location.href }); }) }, T.share)));
  document.body.append(v); document.body.style.overflow = "hidden"; document.addEventListener("keydown", key); show(); v.querySelector("button").focus();
}
load();
