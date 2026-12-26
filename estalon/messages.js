// Estalon — Messages: "your batch is ready" on WhatsApp, Telegram and WeChat (Desk #1141; database and sender: V3 repo, db/e2 and supabase/functions/estalon-messages)
//   v2_estalon_messages()             { on: false } until OGGI switches the company on; then the switches, who gets it, when, and the last 20 messages
//   v2_estalon_messages_do(do, data)  switch · when · quiet · add_number · connect · change · remove · test · again · link
// The same page stands in V3 behind Connections. Nothing of this shows for a company that is not switched on.
import { initPhone, addNumber, pretty } from "/estalon/phone.js";
let X = null, page = null, pageCo = null, asking = null, box = null, busy = false, allLines = false;
export function initMessages(helpers) { X = helpers; initPhone(helpers); }
export function resetMessages() { page = null; pageCo = null; asking = null; allLines = false; }
const APP = { whatsapp: "WhatsApp", telegram: "Telegram", wechat: "WeChat" };
const ICON = {
  whatsapp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19l-4 1z"/></svg>',
  telegram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M21 4L3 11l6 2.5L11.5 20 21 4zM9 13.5L21 4"/></svg>',
  wechat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M9.5 4C5.9 4 3 6.4 3 9.4c0 1.7.9 3.2 2.4 4.2L5 16l2.4-1.3c.7.2 1.4.3 2.1.3"/><path d="M21 14.2c0-2.6-2.5-4.7-5.6-4.7s-5.6 2.1-5.6 4.7 2.5 4.7 5.6 4.7c.7 0 1.4-.1 2-.3l2.1 1.1-.5-2c1.3-.9 2-2.1 2-3.5z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8 8 0 01-11.8 7L4 20l1.5-4.7A8 8 0 1121 11.5z"/><path d="M8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01"/></svg>',
};
const WHY = { phone: "That number doesn't look right. Check it and try again.", many: "That's the most for one company. Remove one first.", soon: "This one is coming soon.", slow: "That was a lot at once. Try again in a few minutes.", blocked: "Messages were stopped from the other side. Connect it again to go on.", no_batch: "Make a batch first, then test it.", time: "Check the hours.", gone: "It isn't there any more.", off: "Messages are not switched on for this company." };
const s1 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function loadMessages(force) {
  const co = X.co();
  if (!force && page && pageCo === co) return Promise.resolve(page);
  if (asking && asking.co === co) return asking;
  const mine = X.sb.rpc("v2_estalon_messages").then(({ data, error }) => {
    if (error) throw new Error(error.message);
    if (co === X.co()) { page = data; pageCo = co; }          // else they moved to another company meanwhile
    return data;
  }).finally(() => { if (asking === mine) asking = null; });
  mine.co = co; asking = mine;
  return mine;
}
const isOn = () => !!page?.on && pageCo === X.co();
async function act(what, data = {}) {
  const co = X.co(); let r = null, error = null;
  try { ({ data: r, error } = await X.sb.rpc("v2_estalon_messages_do", { p_do: what, p_data: data })); } catch (e) { error = e; }
  if (error) return { bad: /fetch|network|Failed/i.test(String(error.message || error)) ? "No connection. Try again." : "It didn't work. Try again." };
  if (!r.ok) return { bad: WHY[r.why] || "It didn't work. Try again." };
  if (r.page && co === X.co()) { page = r.page; pageCo = co; paint(); }
  return r;
}
const tell = async (what, data, said) => { if (busy) return; busy = true; const r = await act(what, data); busy = false; if (r.bad) { X.toast(r.bad); paint(); } else if (said) X.toast(said); return r; };

// home: "Messages"
export function homeTile() {
  if (!isOn()) return null;
  const on = page.apps.filter((a) => a.on && page.receivers.some((r) => r.app === a.app && r.on)).map((a) => APP[a.app]);
  return X.h("button", { class: "c-home", onclick: () => (location.hash = "#/messages") }, X.h("span", { class: "cat-ico", html: ICON.bell }),
    X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Messages"), X.h("div", { class: "t-small" }, on.length ? `Finished batches come to ${on.join(" and ")}` : "Get finished batches on your phone")), X.h("span", { class: "c-go", html: X.I.back }));
}
// in a batch: a link that opens without signing in
export function shareBatch(b) {
  if (!isOn() || !(b.items || []).some((i) => (i.images || []).length)) return null;
  const btn = X.h("button", { class: "btn ghost sm", onclick: async () => {
    btn.disabled = true; const r = await act("link", { id: b.id }); btn.disabled = false;
    if (r.bad) return X.toast(r.bad);
    if (navigator.share) { try { await navigator.share({ url: r.url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(r.url); X.toast("Link copied. It opens without signing in, for 30 days."); } catch { X.sheet("The link of this batch", r.url, [["Close", "ghost", null]]); }
  } }, "Share this batch");
  return btn;
}

// ---------------------------------------------------------------- the page
const toggle = (label, on, go, off = false) => X.h("button", { class: `m-switch ${on ? "on" : ""}`, role: "switch", "aria-checked": String(!!on), "aria-label": label, disabled: off, onclick: go }, X.h("i"));
const nameOf = (r) => r.name || (r.address ? pretty(r.address) : r.group ? "A group" : "Telegram");
function receiver(r) {
  const { h } = X, sub = r.blocked ? "Stopped from the other side" : !r.on ? "Off" : [r.name && r.address ? pretty(r.address) : "", r.group ? "Group" : "", r.approve ? "Can approve" : ""].filter(Boolean).join(" · ") || "On";
  return h("button", { class: "m-row", "aria-label": `${nameOf(r)}, ${sub}. Change`, onclick: () => options(r) }, h("span", { class: "grow" }, h("span", { class: "t-body m-name" }, nameOf(r)), h("span", { class: `t-small ${r.blocked ? "m-bad" : ""}` }, sub)), h("span", { class: "m-more" }, "⋯"));
}
function options(r) {
  X.sheet(nameOf(r), r.blocked ? (r.app === "whatsapp" ? "This number asked to stop. Add it once more to go on." : "Open Telegram and press Start to go on.") : r.name && r.address ? pretty(r.address) : "", [
    r.on && !r.blocked ? ["Send a test", "primary", () => tell("test", { id: r.id }, "The test is on its way")] : null,
    r.blocked ? null : [r.on ? "Switch off" : "Switch on", "ghost", () => tell("change", { id: r.id, on: !r.on })],
    r.app === "telegram" && !r.group && !r.blocked ? [r.approve ? "Take away approving" : "Let this person approve", "ghost", () => tell("change", { id: r.id, approve: !r.approve })] : null,
    r.blocked ? null : [r.lang === "ar" ? "Write in English" : "Write in Arabic", "ghost", () => tell("change", { id: r.id, lang: r.lang === "ar" ? "en" : "ar" }, "Changed")],
    ["Remove", "ghost", () => tell("remove", { id: r.id }, "Removed")], ["Close", "ghost", null]].filter(Boolean));
}
async function connect(group, approve) {
  const touch = matchMedia("(pointer: coarse)").matches, tab = touch ? null : window.open("", "_blank");      // a computer opens it beside; a phone goes straight into Telegram
  const r = await act("connect", { app: "telegram", group, approve });
  if (r.bad) { tab?.close(); return X.toast(r.bad); }
  if (tab) tab.location = r.url; else location.href = r.url;
}
const addTelegram = () => X.sheet("Who else gets the photos?", "Your own chat can approve. A group only sees the photos.", [["A group", "primary", () => connect(true, false)], ["Another person", "ghost", () => person()], ["Cancel", "ghost", null]]);
async function person() {
  const r = await act("connect", { app: "telegram", group: false, approve: false }); if (r.bad) return X.toast(r.bad);
  const text = `${page.company}: press Start and the photos come to you. ${r.url}`;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(text); X.toast("Link copied. Send it to that person. It works once, for one day."); } catch { X.sheet("Send this to that person", r.url, [["Close", "ghost", null]]); }
}
function card(a) {
  const { h, I } = X, mine = page.receivers.filter((r) => r.app === a.app), add = (label, go, icon = I.plus) => h("button", { class: "m-add", onclick: go }, h("span", { html: icon }), label);
  const live = a.on && mine.find((r) => r.on && !r.blocked);
  const sub = !a.ready ? "Coming soon" : !mine.length ? { whatsapp: "We knock first, one tap brings the photos", telegram: "The photos arrive by themselves", wechat: "Scan once, then answer 1" }[a.app] : a.on ? "Every finished batch" : "Off";
  return h("section", { class: `m-card ${a.ready ? "" : "soon"}`, "aria-label": APP[a.app] },
    h("div", { class: "m-top" }, h("span", { class: "cat-ico", html: ICON[a.app] }), h("span", { class: "grow" }, h("div", { class: "t-head" }, APP[a.app]), h("div", { class: "t-small" }, sub)),
      a.ready && mine.length ? toggle(APP[a.app], a.on, () => tell("switch", { app: a.app, on: !a.on })) : null),
    mine.map(receiver),
    a.app === "whatsapp" && a.ready ? add(mine.length ? "Add another number" : "Add a number", () => addNumber(async (d) => { const r = await act("add_number", d); return r.bad || ""; })) : null,
    a.app === "telegram" && a.ready ? (mine.length ? add("Add a person or a group", addTelegram) : h("button", { class: "btn primary wide m-connect", onclick: () => connect(false, true) }, "Connect my Telegram")) : null,
    a.ready && live ? add("Send me a test", () => tell("test", { id: live.id }, `The test is on its way to ${nameOf(live)}`), ICON.telegram) : null);
}
const WHEN = [["batch", "When the whole batch is ready"], ["product", "Product by product"], ["approved", "Only what I approved"]];
function rules() {
  const { h } = X, q = page.quiet, time = (k, v) => h("input", { class: "field m-time", type: "time", value: v, "aria-label": k === "from" ? "Quiet from" : "Quiet until", onchange: (e) => { if (e.target.value) tell("quiet", { ...page.quiet, [k]: e.target.value }); } });
  return [h("div", { class: "t-label m-label" }, "When to send"),
    h("div", { class: "m-card", role: "radiogroup", "aria-label": "When to send" }, WHEN.map(([k, text]) => h("button", { class: `m-pick ${page.send_when === k ? "on" : ""}`, role: "radio", "aria-checked": String(page.send_when === k), onclick: () => page.send_when !== k && tell("when", { when: k }) }, h("span", { class: "m-dot" }), text))),
    h("div", { class: "m-card" }, h("div", { class: "m-top" }, h("span", { class: "grow" }, h("div", { class: "t-head" }, "Quiet hours"), h("div", { class: "t-small" }, q ? "Messages wait until they end" : "Off")), toggle("Quiet hours", !!q, () => tell("quiet", q ? { from: null } : { from: "22:00", to: "08:00" }))),
      q ? h("div", { class: "m-times" }, time("from", q.from), h("span", { class: "t-small" }, "to"), time("to", q.to)) : null)];
}
const WHAT = (l) => (l.what === "test" ? "Test" : l.what === "changed" ? `${s1(l.n, "changed photo")}: ${l.codes.join(", ")}` : l.what === "product_ready" ? `${l.codes.join(", ")}, ${s1(l.n, "photo")}` : l.photos_part ? s1(l.n, "photo") : `Batch, ${s1(l.n, "photo")}`);
const FAIL = { blocked: "Stopped from the other side", off: "It was switched off", no_whatsapp: "No WhatsApp on this number", closed: "The time to answer was over", photo: "The photos did not load", lost: "It did not arrive" };
const WAIT = { quiet: "Waits for the end of the quiet hours", limit: "Waits, WhatsApp's limit for today", soon: "Waits until this app is ready", house: "Waits, we are on it", slow: "Goes on in a moment" };
function log() {
  const { h } = X, all = page.log || [], ls = allLines ? all : all.slice(0, 5);
  if (!all.length) return null;
  const when = (at) => new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return [h("div", { class: "t-label m-label" }, "Last messages"), h("div", { class: "m-card" }, ls.map((l) => {
    const bad = l.state === "failed", pill = l.state === "sent" ? ["ready", l.test_only ? "Test only" : "Sent"] : bad ? ["bad", "Not sent"] : l.state === "sending" ? ["making", "Sending"] : ["wait", "Waiting"];
    return h("div", { class: "m-line" }, h("span", { class: "grow" }, h("span", { class: "t-body m-name" }, WHAT(l)), h("span", { class: "t-small" }, [APP[l.app], /^\+\d+$/.test(l.to) ? pretty(l.to) : l.to, when(l.at)].filter(Boolean).join(" · ")),
      bad || (l.why && l.state !== "sent") ? h("span", { class: `t-small ${bad ? "m-bad" : ""}` }, bad ? FAIL[l.why] || FAIL.lost : l.state === "again" && !WAIT[l.why] ? "Tried, goes again by itself" : WAIT[l.why] || "") : null),
      bad ? h("button", { class: "btn ghost sm", "aria-label": `Send again: ${WHAT(l)}`, onclick: () => tell("again", { id: l.id }, "On its way again") }, "Send again") : h("span", { class: `pill ${pill[0]}` }, pill[1])); }),
    all.length > 5 && !allLines ? h("button", { class: "m-add", onclick: () => { allLines = true; paint(); } }, "Show all") : null)];
}
function paint() {
  if (!box?.isConnected || !location.hash.startsWith("#/messages")) return;
  if (!page || pageCo !== X.co()) return;
  if (!page.on) { location.hash = "#/"; return; }
  const some = page.receivers.length > 0;
  box.replaceChildren(...[...page.apps.map(card), ...(some ? rules() : []), ...(log() || [])].filter(Boolean));
}
export async function renderMessages() {
  const { h, I } = X, co = X.co();
  box = h("div", { class: "m-page" }, h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  X.mount(h("div", { class: "bar lined" }, h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => (location.hash = "#/") }),
    h("div", { class: "grow" }, h("div", { class: "t-head" }, "Messages"), h("div", { class: "t-small" }, X.store()))), h("div", { class: "page" }, box));
  paint();
  try { await loadMessages(true); } catch { if (!page && box?.isConnected) box.replaceChildren(h("div", { class: "empty t-body" }, "Couldn't load. Check the connection and try again.")); return; }
  if (co === X.co()) paint();
}
// back from Telegram, or something is on its way: look again
const look = () => { if (!document.hidden && location.hash.startsWith("#/messages") && !document.querySelector(".scrim") && !busy && !box?.contains(document.activeElement?.closest?.("input"))) loadMessages(true).then(paint).catch(() => {}); };
document.addEventListener("visibilitychange", look);
setInterval(() => { if (page?.log?.some((l) => l.state !== "sent" && l.state !== "failed")) look(); }, 5000);
