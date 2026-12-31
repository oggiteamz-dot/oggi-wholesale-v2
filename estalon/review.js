// Estalon — per-image review (Desk #844, Dec 14 2026)
//
// The batch screen: every made image as a tile (Instagram-profile grid), each with its state:
//   review (To review) · approved (not delivered yet) · sending · delivered · changes (Change asked) · redoing
// Tap a tile -> full-screen viewer: swipe, Approve, Ask for a change (written note and/or voice note), Originals toggle
// (the store's own product photos beside the made image). Select mode approves many at once; "Approve all remaining".
// Store batches: an approved image goes into the store at once (database trigger). WhatsApp / Drive / Social: approving only
// marks it; one button delivers the approved images that were never delivered.
//
// Backend (migration 158_estalon_review.sql):
//   v2_estalon_review(p_runs)                       approve
//   v2_estalon_ask_change(p_run, p_text, p_voice, p_mime, p_draw)  ask for a change (note / voice note / drawing over the image)
//                                                  -> Desk file note -> Estalon redoes that one image (migration 159)
//   v2_estalon_deliver(p_batch)                     send / save the approved, never-delivered images
//   v2_estalon_keep_old(p_run)                      the edit came out worse: the version from before it stays (migration 216, Desk #1196)
//   v2_estalon_delete(p_runs) / v2_estalon_restore(p_runs)   delete an extra or bad image / put it back (migration 188, Desk #965)
//   v2_estalon_item_off(p_item, p_mode, p_all) / v2_estalon_item_on(p_items)   hide or archive a whole item / bring it back (migration 219, Desk #1281)
// Approving is optimistic: the tile turns green at once; the server is told right after (put back if it says no).

import { itemLinks, pageOf, copy } from "/estalon/links.js";
import { postButton } from "/estalon/social.js";
import { picImg, picBg, sharp, warm } from "/estalon/pics.js";
import { canRecord, record, meter, clock } from "/estalon/voice.js";
import { editLink, fixButton } from "/estalon/edit.js";

let X = null;                       // app context (h, sb, I, toast, sheet, refresh, batches, ...)
const pending = new Map();          // run -> { state, at }   optimistic states until the server agrees
let selecting = null;               // batch id while Select mode is on
const picked = new Set();           // runs picked in Select mode
let editing = null;                 // product id while "Edit approved images" is on (Desk #1196)
const gone = new Map();             // run -> when it was deleted here: kept out of sight until the server says the same
let openViewer = null;              // the open viewer (re-synced after each refresh)

export function initReview(ctx) { X = ctx; }

const LABEL = { review: "To review", approved: "Approved", sending: "Sending…", delivered: "Delivered", changes: "Change asked", redoing: "Redoing…" };
const ICON = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg>',
  photos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="6" width="13" height="14" rx="2.5"/><path d="M8 3.5h10.5A2.5 2.5 0 0121 6v11"/><path d="M3.5 17l4-4 3 3 2-2 3 3"/></svg>',
  select: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M8 12.2l2.8 2.8L16.5 9"/></svg>',
  brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17c3-1 4 1 6 0s2-4 5-5 5 1 7 0"/><circle cx="7" cy="7" r="2.2" fill="currentColor" stroke="none"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 5.700A9 9 0 0112 5.500c6 0 9.500 6.500 9.500 6.500a16 16 0 01-2.700 3.400M6.300 7.200A15.500 15.500 0 002.500 12S6 18.500 12 18.500a9 9 0 004.300-1.100M4 4l16 16"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.500" width="18" height="4.500" rx="1.500"/><path d="M5 9v9a1.500 1.500 0 001.500 1.500h11A1.500 1.500 0 0019 18V9M10 13h4"/></svg>',
  chain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 006.4 0l3-3A4.5 4.5 0 0013 4.6l-1.2 1.2M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1.2-1.2"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 01-1 1H6a1 1 0 01-1-1V8a1 1 0 011-1h4"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>',
  drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>',
};

// ---------------------------------------------------------------- state helpers
export function stateOf(m) {
  const p = pending.get(m.run);
  if (p) {
    const server = m.state || "review";
    if (server !== "review" && server !== p.from) { pending.delete(m.run); return server; }   // the server caught up
    if (Date.now() - p.at > 45000) { pending.delete(m.run); return server; }
    return p.state;
  }
  return m.state || (m.status === "approved" ? "delivered" : m.status === "changes" ? "changes" : "review");
}
const imagesOf = (b) => (b.items || []).flatMap((it) => (it.images || []).filter((m) => m.url).map((m) => ({ ...m, it })));
export function counts(b) {
  const c = { all: 0, review: 0, approved: 0, sending: 0, delivered: 0, changes: 0, redoing: 0, hidden: 0 };
  for (const m of imagesOf(b)) { const s = stateOf(m); c.all++; c[m.it.off && (s === "sending" || s === "delivered") ? "hidden" : s]++; }
  return c;
}
export function reviewBusy(b) {
  return (b.items || []).some((it) => it.redoing > 0) || imagesOf(b).some((m) => stateOf(m) === "redoing" || (stateOf(m) === "sending" && !m.it.off && !X.waitsApproval(b, m.it)));
}

// ---------------------------------------------------------------- deleted images (Desk #965)
// A deleted image leaves the batch at once and is never sent anywhere. It waits under "Deleted images" at the end of the batch.
function canDelete(b, m) {
  const s = stateOf(m);
  if (m.old) return false;                                                     // an edit of an approved image: "Keep the old one" is there for that
  if (s === "review") return !X.handsFree(b) || X.approvesFirst(b);
  if (s === "changes") return true;                                            // a change nobody finished
  if (s === "approved") return X.destOf(b) !== "store";                        // approved, not sent yet
  return s === "sending" && X.approvesFirst(b) && X.waitsApproval(b, m.it);    // approved, the product waits for its other images
}
export function hideDeleted(batches) {       // a refresh that left before the delete arrived must not bring the image back
  if (!gone.size) return;
  const now = Date.now();
  for (const b of batches) for (const it of b.items || []) {
    for (const d of it.deleted || []) gone.delete(d.run);
    const out = (it.images || []).filter((m) => now - (gone.get(m.run) || 0) < 45000);
    if (!out.length) continue;
    it.images = it.images.filter((m) => !out.includes(m));
    it.deleted = [...out, ...(it.deleted || [])];
  }
}
async function remove(b, runs) {
  runs = imagesOf(b).filter((m) => runs.includes(m.run) && canDelete(b, m)).map((m) => m.run);
  const n = runs.length;
  if (!n) return;
  for (const r of runs) { gone.set(r, Date.now()); pending.delete(r); }
  const out = [];                                        // [product, image] pairs, to put back if the server says no
  for (const it of b.items || []) {
    const mine = (it.images || []).filter((m) => runs.includes(m.run));
    if (!mine.length) continue;
    out.push(...mine.map((m) => [it, m]));
    it.images = it.images.filter((m) => !mine.includes(m));
    it.deleted = [...mine, ...(it.deleted || [])];
  }
  X.rerender();
  const undo = { label: "Undo", fn: async () => { const r = await sent; if (!r.error) putBack(r.data?.runs || runs); } };
  const sent = X.sb.rpc("v2_estalon_delete", { p_runs: runs }).then((r) => r, (e) => ({ error: e }));
  X.toast(n === 1 ? "Image deleted" : `${n} images deleted`, 6000, undo);
  const { data, error } = await sent;
  const kept = error ? runs : runs.filter((r) => !(data?.runs || []).includes(r));
  if (kept.length) {
    for (const r of kept) gone.delete(r);
    for (const [it, m] of out) if (kept.includes(m.run)) {
      it.deleted = (it.deleted || []).filter((x) => x.run !== m.run);
      it.images = [...(it.images || []), m].sort((p, q) => p.pos - q.pos || p.run - q.run);
    }
    X.rerender();
    X.toast(error ? "Couldn't delete — " + friendly(error.message)
      : data?.redoing ? "A new version is being made. Delete it once it's here."
      : data?.delivered ? "Already sent, so it can't be deleted here."
      : "Couldn't delete — refresh and try again");
  } else if (data?.going_live) X.toast(`${n === 1 ? "Image" : `${n} images`} deleted. The rest is going live.`, 6000, undo);
  X.refresh();
}
async function putBack(runs) {
  const { data, error } = await X.sb.rpc("v2_estalon_restore", { p_runs: runs });
  if (error) { X.toast("Couldn't put it back — " + friendly(error.message)); return false; }
  for (const r of runs) { gone.delete(r); pending.delete(r); }
  const n = data?.restored ?? runs.length;
  X.toast(n === 1 ? "Back in the batch, to review" : `${n} images back in the batch, to review`);
  await X.refresh();
  return true;
}
const deletedOf = (b) => (b.items || []).flatMap((it) => (it.deleted || []).filter((m) => m.url).map((m) => ({ ...m, it })));
function trashRow(b) {
  const { h } = X;
  const n = deletedOf(b).length;
  return n ? h("button", { class: "rv-trash", onclick: () => trashSheet(b) }, h("span", { html: ICON.trash }), `Deleted images · ${n}`) : null;
}
function trashSheet(b) {
  const { h } = X;
  document.querySelector("#toast")?.classList.remove("show");       // "Undo" would lie over the "Put back" buttons
  const grid = h("div", { class: "rv-trash-grid" });
  const scrim = h("div", { class: "scrim rv-scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Deleted images" },
      h("div", { class: "grab" }),
      h("div", { class: "t-title" }, "Deleted images"),
      h("div", { class: "t-small", style: { margin: "4px 0 14px" } }, "These are never sent anywhere. Deleted one by mistake? Put it back."),
      grid,
      h("div", { class: "btns" }, h("button", { class: "btn ghost", onclick: () => scrim.remove() }, "Close"))));
  for (const m of deletedOf(b)) {
    const name = `${m.it.code} · ${X.KIND_LABEL[m.slot] || m.slot}`;
    const btn = h("button", { class: "btn ghost sm", "aria-label": `Put back ${name}` }, "Put back");
    const cell = h("div", { class: "rv-trash-cell" }, picImg(h, m.url, 400), h("div", { class: "t-small" }, name), btn);
    btn.onclick = async () => {
      btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
      if (await putBack([m.run])) { cell.remove(); if (!grid.children.length) scrim.remove(); }
      else { btn.disabled = false; btn.replaceChildren("Put back"); }
    };
    grid.append(cell);
  }
  document.body.append(scrim);
}

// ---------------------------------------------------------------- hiding or archiving a whole item (Desk #1281, migration 219)
// Hide: off the website, stays in the batch, "Show again". Archive: out of the batch too, "Put back" from Archived items on the home page.
const codeOf = (it) => String(it.code || "").trim().toUpperCase();
const sameCode = (it) => X.batches().flatMap((b) => (b.items || []).filter((x) => codeOf(x) === codeOf(it)));
const siteWord = (b) => (X.handsFree(b) || X.onSite(b) ? "the website" : "your store");
async function bringBack(ids, said) {
  const { data, error } = await X.sb.rpc("v2_estalon_item_on", { p_items: ids.map(Number) });
  X.toast(error ? "Couldn't do that. " + friendly(error.message) : `${said}${data?.site === "on" ? ". It goes back onto the website" : ""}`);
  return !error;
}
function removeSheet(b, it) {
  const { h } = X;
  document.querySelector("#toast")?.classList.remove("show");
  const store = X.placesOf(b).includes("store"), n = sameCode(it).length, where = siteWord(b);
  const sent = (it.images || []).some((m) => stateOf(m) === "delivered") && X.placesOf(b).some((p) => p !== "store");
  const err = h("div", { class: "err-line", role: "alert" });
  let busy = false;
  async function go(mode, all, btn) {
    if (busy) return;
    busy = true; err.textContent = "";
    const icon = btn.firstChild, spin = h("span", { class: "spin" });
    icon.replaceWith(spin);
    const { data, error } = await X.sb.rpc("v2_estalon_item_off", { p_item: Number(it.id), p_mode: mode, p_all: !!all }).then((r) => r, (e) => ({ error: e }));
    busy = false;
    if (error) { spin.replaceWith(icon); err.textContent = friendly(error.message); return; }
    scrim.remove();
    await X.refresh();
    X.leaveIfGone(b.id);
    const kept = mode === "archived" && data?.site === "kept";
    X.toast(mode === "hidden" ? `${it.code} is hidden` : kept ? `${it.code} archived here. It stays on ${where}, it's in another batch too` : `${it.code} archived`, 7000,
      { label: "Undo", fn: async () => { await bringBack(data?.items || [it.id], `${it.code} is back`); X.refresh(); } });
  }
  const pick = (icon, title, text, mode, all) => h("button", { class: "rm-pick", type: "button", onclick: (e) => go(mode, all, e.currentTarget) }, h("span", { class: "ico", html: icon }),
    h("span", { class: "grow" }, h("span", { class: "t-head" }, title), h("span", { class: "t-small" }, text)));
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim && !busy) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": `Remove ${it.code}` }, h("div", { class: "grab" }), h("div", { class: "t-title" }, `Remove ${it.code}?`),
      h("div", { class: "rm-list" },
        store && !it.off ? pick(ICON.eyeOff, "Hide", `Off ${where}, but it stays in this batch. Show it again any time.`, "hidden") : null,
        n > 1 ? pick(ICON.box, `Archive from all ${n} batches`, `${store ? `Off ${where} and out` : "Out"} of your batches. You can put it back later.`, "archived", true) : null,
        pick(ICON.box, n > 1 ? "Archive from this batch only" : "Archive", n > 1 ? "The other batches keep it." : `${store ? `Off ${where} and out` : "Out"} of this batch. You can put it back later.`, "archived", false)),
      sent ? h("div", { class: "t-small" }, "What was already sent or saved to Drive stays there.") : null, err,
      h("div", { class: "btns" }, h("button", { class: "btn ghost wide", type: "button", onclick: () => { if (!busy) scrim.remove(); } }, "Cancel"))));
  document.body.append(scrim);
}
export function archivedRow(list) {          // the home page: "Archived items · 3"
  const { h } = X;
  return list?.length ? h("button", { class: "rv-trash", onclick: () => archivedSheet(list) }, h("span", { html: ICON.box }), `Archived items · ${list.length}`) : null;
}
function archivedSheet(list) {
  const { h } = X;
  document.querySelector("#toast")?.classList.remove("show");
  const grid = h("div", { class: "rv-trash-grid" });
  const scrim = h("div", { class: "scrim rv-scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Archived items" }, h("div", { class: "grab" }), h("div", { class: "t-title" }, "Archived items"),
      h("div", { class: "t-small", style: { margin: "4px 0 14px" } }, "Put one back and it returns to its batch, and to the website if it was there."), grid,
      h("div", { class: "btns" }, h("button", { class: "btn ghost", onclick: () => scrim.remove() }, "Close"))));
  for (const g of list) {
    const btn = h("button", { class: "btn ghost sm", "aria-label": `Put back ${g.code}` }, "Put back"), pic = g.url || g.photo;
    const cell = h("div", { class: "rv-trash-cell" }, pic ? picImg(h, pic, 400) : h("div", { class: "rv-trash-none" }), h("div", { class: "t-small" }, g.code), btn);
    btn.onclick = async () => {
      btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
      if (await bringBack([g.id], `${g.code} is back`)) { cell.remove(); if (!grid.children.length) scrim.remove(); X.refresh(); }
      else { btn.disabled = false; btn.replaceChildren("Put back"); }
    };
    grid.append(cell);
  }
  document.body.append(scrim);
}

// ---------------------------------------------------------------- editing an approved image (Desk #1196)
// Approved, in the store or sent: it can still be edited. The old one stays where it is until the new one is approved, then the new one takes
// its place. m.old = { run, url, live } while an edit is open.
function canEdit(b, m) {
  const s = stateOf(m);
  if (s === "approved" || s === "delivered") return true;
  return s === "sending" && (X.waitsApproval(b, m.it) || m.store === "failed");      // approved, waits for the product's other images
}
function editLine(b, m) {
  const ch = outOf(b), s = stateOf(m);
  if (s !== "delivered") return "Estalon makes a new version of this one image. Nothing goes out until you approve it.";
  return ch === "store" ? `The image ${X.handsFree(b) || X.onSite(b) ? "on the website" : "in your store"} stays until you approve the new one. Then the new one replaces it.`
    : ch === "whatsapp" ? "WhatsApp can't swap a photo that was already sent, so the new one is sent as a new photo after you approve it."
    : "The new one is saved to Google Drive as a new file after you approve it.";
}
// one row under the code: Copy link · Open · Edit images (Desk #1196)
function itemButtons(b, it, imgs, shop) {
  const { h } = X;
  const page = pageOf(it.code) || (shop?.state === "live" ? shop.url : null), open = page || shop?.url;
  const list = imgs.map((m) => ({ ...m, it })).filter((m) => canEdit(b, m)), on = editing === it.id;
  const btn = (name, icon, more) => h(more.href ? "a" : "button", { class: "it-btn", ...more }, h("span", { class: "ico", html: icon }), name);
  const all = [
    it.off ? btn("Show again", ICON.eye, { onclick: (e) => { e.currentTarget.disabled = true; bringBack([it.id], `${it.code} is shown again`).then(X.refresh); } }) : null,
    page && !it.off ? btn("Copy link", ICON.chain, { onclick: () => copy(page) }) : null,
    open && !it.off ? btn("Open", ICON.out, { href: open, target: "_blank", rel: "noopener" }) : null,
    on ? btn("Done", ICON.check, { class: "it-btn on", onclick: () => { editing = null; X.rerender(); } })
      : list.length ? btn("Edit images", ICON.pen, { onclick: () => {
        if (list.length === 1) return changeSheet(b, list[0]);
        editing = it.id; X.rerender();
      } }) : null].filter(Boolean);
  return all.length ? h("div", { class: "it-btns" }, all, on ? h("div", { class: "it-hint t-small", role: "status" }, list.length ? "Tap the image to edit" : "Nothing left to edit here") : null) : null;
}
async function keepOld(b, m, btn) {
  btn.disabled = true;
  const { error } = await X.sb.rpc("v2_estalon_keep_old", { p_run: m.run });
  if (error) { btn.disabled = false; X.toast("Couldn't do that — " + friendly(error.message)); return; }
  X.toast("Kept the old one");
  X.refresh();
}

// ---------------------------------------------------------------- actions
async function approve(b, runs, { quiet = false } = {}) {
  runs = runs.filter((r) => { const m = imagesOf(b).find((x) => x.run === r); return m && stateOf(m) === "review"; });
  if (!runs.length) return;
  const ch = X.destOf(b);
  for (const r of runs) pending.set(r, { state: ch === "store" ? "sending" : "approved", from: "review", at: Date.now() });
  X.rerender();
  const { data, error } = await X.sb.rpc("v2_estalon_review", { p_runs: runs });
  if (error) {
    for (const r of runs) pending.delete(r);
    X.rerender();
    X.toast("Couldn't approve — " + friendly(error.message));
    return;
  }
  if (!quiet) {
    const n = data?.approved ?? runs.length;
    X.toast(X.handsFree(b) ? `${n} approved` : X.onSite(b) ? `${n} approved` : ch === "store" ? `${n} approved — going into your store` : `${n} approved`);
  }
  X.refresh();
}
async function deliver(b, btn) {
  const ch = X.destOf(b), n = counts(b).approved;
  if (!n) return;
  const runs = imagesOf(b).filter((m) => stateOf(m) === "approved").map((m) => m.run);
  for (const r of runs) pending.set(r, { state: ch === "whatsapp" ? "sending" : "delivered", from: "approved", at: Date.now() });
  X.rerender();
  const { data, error } = await X.sb.rpc("v2_estalon_deliver", { p_batch: Number(b.id) });
  if (error) {
    for (const r of runs) pending.delete(r);
    X.rerender();
    X.toast(/no_whatsapp_number/.test(error.message) ? "Add your WhatsApp number first" : "Couldn't send — " + friendly(error.message));
    return;
  }
  const d = data?.delivered ?? 0;
  X.toast(d ? (ch === "whatsapp" ? `Sending ${d} image${d === 1 ? "" : "s"} to your WhatsApp` : `${d} image${d === 1 ? "" : "s"} saved to Google Drive`) : "Already delivered");
  X.refresh();
  setTimeout(X.refresh, 8000);
}
async function askChange(b, m, text, voice, draw) {
  const was = stateOf(m);
  pending.set(m.run, { state: "redoing", from: was, at: Date.now() });
  X.rerender(); openViewer?.paint();
  let b64 = null, mime = null;
  if (voice) { b64 = await toB64(voice.blob); mime = voice.mime; }
  const { error } = await X.sb.rpc("v2_estalon_ask_change", { p_run: m.run, p_text: text || "", p_voice: b64, p_mime: mime, p_draw: draw?.b64 || null });
  if (error) {
    pending.delete(m.run);
    X.rerender(); openViewer?.paint();
    X.toast(friendly(error.message));
    return false;
  }
  X.toast(was === "delivered" && outOf(b) === "store" ? "Making the new version. The old one stays live." : "Got it — Estalon is making a new version");
  X.refresh();
  return true;
}
function friendly(m) {
  m = String(m || "");
  if (/change_already_asked/.test(m)) return "A change is already on its way for this image.";
  if (/sending_now/.test(m)) return "It's going onto the website right now. Try again in a minute.";
  if (/still_making/.test(m)) return "Estalon is still making its images. Try again when they're ready.";
  if (/no_item/.test(m)) return "This item isn't here anymore.";
  if (/on_its_way/.test(m)) return "It's being sent right now. Try again in a minute.";
  if (/redoing/.test(m)) return "The new version is still being made. Wait for it, then choose.";
  if (/nothing_to_keep/.test(m)) return "There is no older version to keep.";
  if (/already_delivered/.test(m)) return "This image was already delivered — it can't be changed now.";
  if (/too_many_changes/.test(m)) return "This image reached its 10 changes. Ask OGGI for help with it.";
  if (/old_version/.test(m)) return "There's a newer version of this image — refresh.";
  if (/voice_too_long/.test(m)) return "The voice note is too long — keep it under 2 minutes.";
  if (/drawing_too_big/.test(m)) return "The drawing is too big — try again.";
  if (/empty/.test(m)) return "Draw on the image, write what to change, or record a voice note.";
  if (/fetch|network|Failed/i.test(m)) return "No connection — try again.";
  return m.slice(0, 90);
}
const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = no; r.readAsDataURL(blob); });

// ---------------------------------------------------------------- the batch screen
export function renderReview(b) {
  const { h } = X;
  const nodes = [];
  if (selecting && selecting !== b.id) { selecting = null; picked.clear(); }
  const head = reviewBox(b);
  if (head) nodes.push(head);
  for (const it of b.items || []) nodes.push(itemCard(b, it));
  const trash = trashRow(b);
  if (trash) nodes.push(trash);
  if (selecting === b.id) nodes.push(selectDock(b));
  openViewer?.sync(b);
  return nodes;
}

// what an image's state is called for where the batch goes
// several places for one batch: the store and Drive need only the yes, WhatsApp keeps its button. `out` = where the button sends
const many = (b) => X.placesOf(b).length > 1 || !X.DEST[X.placesOf(b)[0]];
const outOf = (b) => { const p = X.placesOf(b); return p.length < 2 ? X.destOf(b) : p.includes("whatsapp") ? "whatsapp" : "store"; };
function labelOf(b, it, s) {
  const ch = X.destOf(b), free = X.handsFree(b);
  if (it.off && (s === "sending" || s === "delivered")) return "Hidden";
  if (many(b)) return s === "delivered" ? "Delivered" : s === "sending" ? "On its way" : LABEL[s];
  if (X.approvesFirst(b) && s === "review") return LABEL.review;
  if (s === "sending" && X.waitsApproval(b, it)) return LABEL.approved;          // approved; the product waits for its other images
  if (free && s === "delivered" && X.shopItem(it)?.state !== "live") return X.shopItem(it)?.why ? "Hidden" : X.DEST.store.going;
  if (X.onSite(b) && s === "sending" && (it.images || []).some((m) => ["review", "changes", "redoing"].includes(stateOf(m)))) return LABEL.approved;      // the product waits for its other images
  if (s === "delivered") return X.DEST[ch]?.done;
  return ch === "store" && (s === "sending" || (free && s === "review")) ? X.DEST.store.going : LABEL[s];
}
function reviewBox(b) {
  const { h } = X;
  const c = counts(b), ch = outOf(b), D = X.DEST[ch] || X.DEST.store, all = many(b), files = X.placesOf(b).some((p) => p === "drive" || p === "social");
  if (!c.all) return null;
  if (X.handsFree(b) && !(b.items || []).some((i) => X.waitsApproval(b, i))) {   // a website that fills itself: nothing (left) to approve, only where things are
    const off = (b.items || []).filter((i) => i.off).length, its = (b.items || []).filter((i) => !i.off && (i.images || []).length), sh = its.map((i) => X.shopItem(i));
    const live = sh.filter((x) => x?.state === "live").length, bad = sh.filter((x) => x?.why).length, go = its.length - live - bad;
    return h("div", { class: `rv-box ${its.length && live === its.length ? "done" : ""}` },
      h("div", { class: "dest-line" }, h("span", { html: D.icon }), D.name),
      h("div", { class: "t-head" }, !its.length ? "Hidden from the website" : live === its.length ? (live === 1 ? "Live on the website" : `All ${live} live on the website`) : `${live} of ${its.length} live`),
      h("div", { class: "rv-chips" }, [live ? [live, "live", "ok"] : null, go ? [go, "going live", "redo"] : null, bad ? [bad, "hidden", "warn"] : null, off ? [off, "hidden by you", ""] : null].filter(Boolean)
        .map(([n, t, cls]) => h("span", { class: `rv-chip ${cls}` }, h("b", {}, n), " ", t))),
      bad ? h("div", { class: "t-small" }, "Wrong code? Fix it here. If your system is what's wrong, fix it there: they're checked again by themselves.") : null);
  }
  const doneN = c.delivered + (ch === "store" ? c.sending : 0);
  const seg = (n, cls) => n ? h("i", { class: cls, style: { flexGrow: String(n) } }) : null;
  const chips = [
    c.review ? [c.review, "to review", ""] : null,
    c.approved ? [c.approved, ch === "store" ? "approved" : "approved, not sent", "ok"] : null,
    c.redoing ? [c.redoing, "redoing", "redo"] : null,
    c.changes ? [c.changes, "change asked", "warn"] : null,
    c.sending && ch !== "store" ? [c.sending, "sending", "warn"] : null,
    doneN ? [doneN, X.handsFree(b) ? "approved" : all ? "delivered" : X.onSite(b) ? "approved" : ch === "store" ? "in your store" : D.done.toLowerCase(), "ok"] : null,
    c.hidden ? [c.hidden, "hidden", ""] : null,
  ].filter(Boolean);

  const actions = h("div", { class: "rv-actions" });
  if (c.review) {
    actions.append(h("button", { class: "btn primary", onclick: () => confirmAll(b) }, `Approve all ${c.review}`));
    actions.append(h("button", { class: `btn ghost ${selecting === b.id ? "on" : ""}`, "aria-pressed": selecting === b.id ? "true" : "false",
      onclick: () => { selecting = selecting === b.id ? null : b.id; editing = null; picked.clear(); X.rerender(); } },
      h("span", { html: ICON.select }), selecting === b.id ? "Done" : "Select"));
  }
  if (ch !== "store" && c.approved) {
    const btn = h("button", { class: "btn accent wide", onclick: () => deliver(b, btn) },
      ch === "whatsapp" ? `Send ${c.approved} approved to WhatsApp` : `Save ${c.approved} approved to Drive`);
    actions.append(btn);
  }
  if (files && c.delivered) {
    const list = imagesOf(b).filter((m) => stateOf(m) === "delivered");
    const dl = h("button", { class: "btn ghost wide", onclick: () => X.downloadAll(b, dl, list) }, `Download ${c.delivered} delivered`);
    actions.append(dl);
  }
  const line = all ? `Approve an image and it goes to ${X.destName(b)}${ch === "whatsapp" ? ". For WhatsApp, tap Send when you have approved them" : ""}. Each place gets it once.` : {
    store: X.handsFree(b) ? imagesOf(b).filter((m) => stateOf(m) === "review").every((m) => m.old?.live) && c.review ? "New versions of images that are live. Approve one and it replaces the old one." : "Approve, ask for a change, or delete the ones you don't want. A product goes live once none of its images are waiting."
      : X.onSite(b) ? `Approve, ask for a change, or delete the ones you don't want. A product goes onto the ${X.DEST.store.name}${X.siteOf().draft ? " as a draft" : ""} once none of its images are waiting.`
      : "Approve an image and it goes into your store right away. Ask for a change, or delete the ones you don't want.",
    whatsapp: `Approve the images you like, then send them all at once to ${b.wa ? "+" + b.wa : "your WhatsApp"}. Only approved images are sent, never twice.`,
    drive: "Approve the images you like, then save them to Google Drive. Only approved images are saved.",
    social: "Approve the images you like, then save them to Google Drive for your posts. Only approved images are saved.",
  }[ch];
  const allDone = !c.review && !c.approved && !c.changes && !c.redoing && !(ch !== "store" && c.sending);
  return h("div", { class: `rv-box ${allDone ? "done" : ""}` },
    h("div", { class: "dest-line" }, h("span", { html: D.icon }), `Going to ${X.destName(b)}`),
    h("div", { class: "t-head" }, allDone ? (c.hidden && !doneN ? "Hidden from the website" : all ? "All delivered" : X.onSite(b) ? "All approved" : ch === "store" ? "All in your store" : ch === "whatsapp" ? "All sent to your WhatsApp" : "All saved to Google Drive")
      : `${c.all} image${c.all === 1 ? "" : "s"}`),
    h("div", { class: "rv-meter", "aria-hidden": "true" }, seg(doneN, "ok"), seg(c.approved, "ap"), seg(c.redoing + c.changes + (ch !== "store" ? c.sending : 0), "warn"), seg(c.review, "rv")),
    h("div", { class: "rv-chips" }, chips.map(([n, t, cls]) => h("span", { class: `rv-chip ${cls}` }, h("b", {}, n), " ", t))),
    allDone ? null : h("div", { class: "t-small" }, line),
    actions.childNodes.length ? actions : null);
}
function confirmAll(b) {
  const c = counts(b), ch = outOf(b);
  const runs = imagesOf(b).filter((m) => stateOf(m) === "review").map((m) => m.run);
  if (runs.length === 1) return approve(b, runs);
  X.sheet(`Approve all ${runs.length} images?`,
    X.handsFree(b) ? `The products go live on the ${X.DEST.store.name}.` : many(b) ? `They go to ${X.destName(b)}.${ch === "whatsapp" ? " WhatsApp waits until you tap Send." : ""}` : X.onSite(b) ? `The products go onto the ${X.DEST.store.name}${X.siteOf().draft ? " as drafts" : ""}.` : ch === "store" ? "They go into your wholesale store right away." : `They're marked approved. Nothing is sent until you tap "${ch === "whatsapp" ? "Send to WhatsApp" : "Save to Drive"}".`,
    [[`Approve ${runs.length}`, "primary", () => approve(b, runs)], ["Cancel", "ghost", null]]);
  void c;
}

function itemCard(b, it) {
  const { h } = X;
  const st = X.itemState(it, b), shop = X.handsFree(b) ? X.shopItem(it) : X.onSite(b) ? X.siteItem(it) : null;
  const imgs = (it.images || []).filter((m) => m.url);
  const ghosts = Math.max(0, (it.making > 0 || ["queued", "photos", "planning"].includes(it.status)) ? Math.max((it.planned || 0) - imgs.length - (it.deleted || []).length, 1) : 0);
  const sel = selecting === b.id;
  const ready = imgs.filter((m) => stateOf(m) === "review").length;
  return h("div", { class: `detail-item ${it.off ? "is-off" : ""}` },
    h("div", { class: "row" },
      picBg(h("div", { class: "th" }), it.photo || it.photos?.[0] || it.images?.[0]?.url, 240),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, `${it.n}. ${it.code}`),
        h("div", { class: "st t-small", style: { display: "flex", alignItems: "center", gap: "6px" } }, h("span", { class: `dot-s ${st.cls}` }),
          ready && st.cls === "ok" && !shop ? `${ready} to review` : st.text)),
      sel ? null : editLink(b, it),
      sel ? null : h("button", { class: "it-remove", "aria-label": `Remove ${it.code}`, onclick: () => removeSheet(b, it) }, "Remove")),
    sel ? null : fixButton(b, it, shop),
    sel ? null : itemButtons(b, it, imgs, shop),
    imgs.length || ghosts ? h("div", { class: `grid-imgs rv-grid ${sel ? "selecting" : ""}` },
      imgs.map((m) => tile(b, it, m, sel)),
      Array.from({ length: ghosts }, () => h("button", { class: "ghost", disabled: true }))) : null,
    imgs.length && !ghosts && !sel ? X.colourChip(it.code) : null,       // "3 colours missing" (Desk #929)
    !sel ? postButton(b, it) : null,       // "Post to social media" (Desk #1142)
    imgs.length && !sel ? itemLinks(it.code, X.destOf(b) === "social" && imgs.some((m) => ["approved", "delivered"].includes(stateOf(m)))) : null);      // its published links (Desk #1106)
}
function tile(b, it, m, sel) {
  const { h } = X;
  const s = stateOf(m), ch = X.destOf(b);
  const lbl = labelOf(b, it, s);
  const look = s === "sending" && X.waitsApproval(b, it) ? "approved" : s;
  const can = s === "review";
  const on = picked.has(m.run);
  const ed = !sel && editing === it.id, edit = ed && canEdit(b, { ...m, it });
  return h("button", { class: `rv-tile s-${s} ${(sel && !can) || (ed && !edit) ? "dim" : ""} ${on ? "picked" : ""}`, "data-run": m.run,
    "aria-label": `${edit ? "Edit " : ""}${it.code} · ${X.KIND_LABEL[m.slot] || m.slot} · ${lbl}`,
    onclick: () => {
      if (edit) return changeSheet(b, { ...m, it });
      if (sel) { if (!can) return; on ? picked.delete(m.run) : picked.add(m.run); X.rerender(); return; }
      openReviewer(b, m.run);
    } },
    picImg(h, m.url, 800),
    s === "redoing" ? h("span", { class: "rv-shimmer" }) : null,
    h("span", { class: `rv-tag t-${look}` }, s === "redoing" || (s === "sending" && ch !== "store") ? h("span", { class: "mini-spin" }) : null,
      look === "approved" || s === "delivered" ? h("span", { class: "tick", html: ICON.check }) : null, lbl),
    m.v > 1 && !edit ? h("span", { class: "rv-v" }, `v${m.v}`) : null,
    edit ? h("span", { class: "rv-pen", html: ICON.pen }) : null,
    sel && can ? h("span", { class: "rv-pick", html: ICON.check }) : null);
}
function selectDock(b) {
  const { h } = X;
  const n = picked.size;
  return h("div", { class: "dock rv-dock" }, h("div", { class: "inner rv-dock-in" },
    h("button", { class: "btn ghost", onclick: () => { selecting = null; picked.clear(); X.rerender(); } }, "Cancel"),
    n ? h("button", { class: "btn ghost danger", onclick: () => { const runs = [...picked]; selecting = null; picked.clear(); remove(b, runs); } },
      h("span", { html: ICON.trash }), `Delete ${n}`) : null,
    h("button", { class: "btn primary grow", disabled: !n, onclick: () => { const runs = [...picked]; selecting = null; picked.clear(); approve(b, runs); } },
      n ? `Approve ${n}` : "Tap images to pick")));
}

// ---------------------------------------------------------------- the full-screen reviewer
function openReviewer(b, run) {
  const { h } = X;
  let list = imagesOf(b);
  let i = Math.max(0, list.findIndex((m) => m.run === run));
  let pos = list[i]?.pos;
  let showOrig = false;
  try { showOrig = localStorage.getItem("estalon-originals") === "1"; } catch { /* private mode */ }

  const img = h("img", { alt: "", decoding: "async" });
  const count = h("div", { class: "rvw-count" });
  const title = h("div", { class: "rvw-title" });
  const pill = h("span", { class: "rv-tag" });
  const ver = h("span", { class: "rv-v" });
  const note = h("div", { class: "rvw-note" });
  const orig = h("div", { class: "rvw-orig" });
  const acts = h("div", { class: "rvw-acts" });
  const origBtn = h("button", { class: "rvw-orig-btn", "aria-pressed": "false", onclick: () => {
    showOrig = !showOrig;
    try { localStorage.setItem("estalon-originals", showOrig ? "1" : "0"); } catch { /* fine */ }
    paint();
  } }, h("span", { html: ICON.photos }), "Originals");
  const del = h("button", { class: "rvw-del", onclick: () => { const m = cur(); if (m) remove(b, [m.run]); } }, h("span", { html: ICON.trash }), "Delete");
  const frame = h("div", { class: "rvw-frame" }, img, h("div", { class: "rvw-badges" }, pill, ver), del);
  let x0 = null, y0 = null;
  const stage = h("div", { class: "rvw-stage",
    ontouchstart: (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; },
    ontouchend: (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) close();
    } }, frame, orig);
  const prev = h("button", { class: "rvw-nav l", "aria-label": "Previous image", html: X.I.back, onclick: () => go(-1) });
  const next = h("button", { class: "rvw-nav r", "aria-label": "Next image", html: X.I.back, onclick: () => go(1) });
  const v = h("div", { class: "rvw", role: "dialog", "aria-label": "Review images" },
    h("div", { class: "rvw-top" },
      h("button", { class: "icon-btn", "aria-label": "Close", html: X.I.x, onclick: () => close() }),
      h("div", { class: "rvw-mid" }, title, count),
      origBtn),
    h("div", { class: "rvw-body" }, stage, prev, next),
    note, acts);

  function cur() { return list[i]; }
  function go(d) { if (list.length < 2) return; i = (i + d + list.length) % list.length; pos = cur().pos; paint(); }
  function close() { v.remove(); openViewer = null; document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; }
  function onKey(e) {
    if (document.querySelector(".scrim")) return;
    if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") close();
  }
  function paint() {
    const m = cur();
    if (!m) return close();
    const s = stateOf(m), ch = X.destOf(b);
    sharp(img, m.url);
    warm([list[i + 1]?.url, list[i - 1]?.url]);
    title.textContent = `${m.it.code} · ${X.KIND_LABEL[m.slot] || m.slot}`;
    count.textContent = `${i + 1} of ${list.length}`;
    const lbl = labelOf(b, m.it, s);
    pill.className = `rv-tag t-${s}`; pill.textContent = lbl;
    ver.textContent = m.v > 1 ? `v${m.v}` : ""; ver.style.display = m.v > 1 ? "" : "none";
    del.style.display = canDelete(b, m) ? "" : "none";
    origBtn.classList.toggle("on", showOrig); origBtn.setAttribute("aria-pressed", showOrig ? "true" : "false");
    stage.classList.toggle("with-orig", showOrig);
    const photos = m.it.photos?.length ? m.it.photos : (m.it.photo ? [m.it.photo] : []);
    orig.replaceChildren(...(showOrig ? [h("div", { class: "t-label" }, "Your photos"),
      ...(photos.length ? photos.map((u) => h("img", { src: u, alt: "", loading: "lazy", decoding: "async" }))
        : [h("div", { class: "t-small" }, "This batch's photos were sent another way, so they can't be shown here.")])] : []));
    // what's happening with this image
    note.replaceChildren();
    note.className = "rvw-note";
    if (s === "redoing" || s === "changes") {
      note.classList.add("on");
      note.append(h("div", { class: "t-label" }, s === "redoing" ? "Making a new version" : "Change asked"),
        h("div", { class: "t-body" }, [m.note || (m.voice ? "Voice note" : "Your change is on its way."),
          m.note && m.voice ? " (+ voice note)" : "", m.drawn ? " (+ drawing)" : ""].join("")));
      if (s === "changes") note.append(h("div", { class: "t-small" }, "OGGI's team will finish this one."));
      if (m.old?.live && outOf(b) === "store") note.append(h("div", { class: "t-small" }, "The old one stays live until you approve the new one."));
      if (s === "changes" && m.old) { const k = h("button", { class: "btn ghost sm rvw-keep", onclick: () => keepOld(b, m, k) }, "Keep it as it was"); note.append(k); }
    } else if (s === "review" && m.old) {
      note.classList.add("on", "plain", "rvw-old");
      const k = h("button", { class: "btn ghost sm rvw-keep", onclick: () => keepOld(b, m, k) }, "Keep the old one");
      note.append(picImg(h, m.old.url, 240), h("div", { class: "grow" }, h("div", { class: "t-head" }, "New version"),
        h("div", { class: "t-small" }, m.old.live && outOf(b) === "store" ? "The old one is still live." : m.old.live && outOf(b) === "whatsapp" ? "The old one was already sent." : "The old one is on the left.")), k);
    } else if (s === "delivered" && m.drive) {
      note.classList.add("on", "plain");
      note.append(h("a", { class: "dest-link", href: `https://drive.google.com/file/d/${m.drive}/view`, target: "_blank", rel: "noopener" },
        h("span", { html: ICON.drive }), "Open in Google Drive"));
    }
    // the buttons
    acts.replaceChildren();
    if (s === "review" && X.handsFree(b) && !X.approvesFirst(b)) {
      acts.append(h("div", { class: "rvw-done" }, h("span", { class: "mini-spin" }), X.DEST.store.going));
    } else if (s === "review") {
      acts.append(
        h("button", { class: "btn ghost", onclick: () => changeSheet(b, m) }, h("span", { html: ICON.pen }), m.old ? "Edit again" : "Ask for a change"),
        h("button", { class: "btn primary", onclick: () => { approve(b, [m.run], { quiet: true }); flash(); setTimeout(nextToReview, 260); } },
          h("span", { html: ICON.check }), m.old?.live && outOf(b) === "store" ? "Replace it" : "Approve"));
    } else if (s === "sending" && X.waitsApproval(b, m.it)) {
      acts.append(editBtn(m), h("div", { class: "rvw-done ok" }, h("span", { html: ICON.check }), "Approved"),
        h("button", { class: "btn ghost sm-next", onclick: () => nextToReview(true) }, "Next"));
    } else if (s === "approved" && ch !== "store") {
      acts.append(
        editBtn(m),
        h("div", { class: "rvw-done ok" }, h("span", { html: ICON.check }), "Approved"));
    } else {
      const txt = { redoing: "New version on its way…", changes: "Waiting for OGGI's team", sending: X.handsFree(b) ? X.DEST.store.going : X.onSite(b) ? lbl : ch === "store" ? "Going into your store…" : "Sending…",
        delivered: X.handsFree(b) || X.onSite(b) || many(b) ? lbl : ch === "store" ? "In your store" : X.DEST[ch]?.done, approved: "Approved" }[s];
      if (canEdit(b, m)) acts.append(editBtn(m));
      acts.append(h("div", { class: `rvw-done ${s === "delivered" || s === "approved" ? "ok" : ""}` },
        s === "redoing" || s === "sending" ? h("span", { class: "mini-spin" }) : s === "delivered" ? h("span", { html: ICON.check }) : null, txt),
        h("button", { class: "btn ghost sm-next", onclick: () => nextToReview(true) }, "Next"));
    }
    prev.style.visibility = next.style.visibility = list.length > 1 && !showOrig ? "" : "hidden";
  }
  function editBtn(m) { return h("button", { class: "btn ghost rvw-edit", onclick: () => changeSheet(b, m) }, h("span", { html: ICON.pen }), "Edit"); }
  function flash() { frame.classList.remove("flash"); void frame.offsetWidth; frame.classList.add("flash"); }
  function nextToReview(any) {
    for (let k = 1; k <= list.length; k++) {
      const j = (i + k) % list.length;
      if (stateOf(list[j]) === "review") { i = j; pos = cur().pos; return paint(); }
    }
    if (any === true) return go(1);
    paint();
    X.toast("All reviewed ✓");
  }
  openViewer = {
    paint,
    sync(nb) {                          // after a refresh: same batch, same image chain (a new version replaces the old one)
      if (Number(nb.id) !== Number(b.id)) return;
      b = nb; list = imagesOf(b);
      const j = list.findIndex((m) => m.pos === pos);
      if (j >= 0) i = j; else i = Math.min(i, list.length - 1);
      paint();
    },
  };
  document.addEventListener("keydown", onKey);
  document.body.style.overflow = "hidden";
  document.body.append(v);
  paint();
}

// ---------------------------------------------------------------- "Ask for a change" (drawing and/or note and/or voice note)
function changeSheet(b, m) {
  const { h } = X;
  let rec = null, voice = null, tick = null, bar = null, draw = null;
  const again = canEdit(b, m), name = again ? "Edit this image" : "Ask for a change";
  const drawRow = h("div", { class: "rv-drawrow" });
  const paintDraw = () => {
    drawRow.replaceChildren();
    if (draw) {
      drawRow.append(h("button", { class: "rv-drawthumb", "aria-label": "Edit the drawing", onclick: openDraw }, h("img", { src: draw.url, alt: "Your drawing" })),
        h("div", { class: "grow" }, h("div", { class: "t-head" }, "Your drawing"), h("div", { class: "t-small" }, "Estalon fixes the area you marked.")),
        h("button", { class: "btn ghost sm", onclick: openDraw }, "Edit"),
        h("button", { class: "icon-btn", "aria-label": "Delete the drawing", html: ICON.trash, onclick: () => { URL.revokeObjectURL(draw.url); draw = null; paintDraw(); } }));
    } else {
      drawRow.append(h("button", { class: "btn ghost wide rec-btn", onclick: openDraw }, h("span", { html: ICON.brush }), "Draw on the image"));
    }
  };
  async function openDraw() {
    const out = await drawOver(m, draw?.strokes);
    if (!out) return;
    if (draw) URL.revokeObjectURL(draw.url);
    draw = out.strokes.length ? out : null;
    paintDraw();
  }
  const text = h("textarea", { class: "field", rows: "3", maxlength: "2000",
    placeholder: "What should change? e.g. the sleeve is longer in our photo, make the light warmer, show the logo clearly" });
  const voiceRow = h("div", { class: "rv-voice" });
  const left = Number.isFinite(m.changes_left) ? m.changes_left : 10;
  const send = h("button", { class: "btn primary wide" }, "Send change");
  const canRec = canRecord();

  const paintVoice = () => {
    voiceRow.replaceChildren();
    if (rec) {
      voiceRow.append(h("span", { class: "rec-dot" }), h("span", { class: "rec-t" }, clock(Date.now() - rec.since)), bar, h("span", { class: "grow" }),
        h("button", { class: "btn ghost sm", "aria-label": "Stop recording", onclick: stop }, h("span", { html: ICON.stop }), "Stop"));
    } else if (voice) {
      voiceRow.append(h("audio", { src: voice.url, controls: true, preload: "metadata" }),
        h("button", { class: "icon-btn", "aria-label": "Delete voice note", html: ICON.trash, onclick: () => { URL.revokeObjectURL(voice.url); voice = null; paintVoice(); } }));
    } else if (canRec) {
      voiceRow.append(h("button", { class: "btn ghost wide rec-btn", onclick: start }, h("span", { html: ICON.mic }), "Record a voice note"));
    }
  };
  async function start() {
    const m = meter();
    try { rec = await record({ level: m.level, max: 120000, done: (v) => { rec = null; clearInterval(tick); if (v) voice = { ...v, url: URL.createObjectURL(v.blob) }; paintVoice(); } }); }
    catch { X.toast("Allow the microphone to record a voice note"); return; }
    bar = m.el; tick = setInterval(paintVoice, 500); paintVoice();
  }
  function stop() { rec?.stop(); }

  const scrim = h("div", { class: "scrim rv-scrim", onclick: (e) => { if (e.target === scrim) closeSheet(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": name },
      h("div", { class: "grab" }),
      h("div", { class: "rv-sheet-h" },
        picImg(h, m.url, 240),
        h("div", { class: "grow" }, h("div", { class: "t-title" }, name),
          h("div", { class: "t-small" }, `${m.it.code} · ${X.KIND_LABEL[m.slot] || m.slot} · ${left} change${left === 1 ? "" : "s"} left`))),
      drawRow, text, voiceRow,
      h("div", { class: "t-small", style: { margin: "10px 2px 0" } }, "Draw over the spot, write, or record — any one is enough. " + (again ? editLine(b, m) : "Estalon makes a new version of this one image; it replaces this one when it's ready.")),
      h("div", { class: "btns" }, send)));
  function closeSheet() { stop(); clearInterval(tick); scrim.remove(); }
  send.onclick = async () => {
    if (rec) stop();
    await new Promise((ok) => setTimeout(ok, rec ? 300 : 0));
    const t = text.value.trim();
    if (!t && !voice && !draw) { X.toast("Draw on the image, write what to change, or record a voice note"); return; }
    if (!left) { X.toast(friendly("too_many_changes")); return; }
    send.disabled = true; send.replaceChildren(h("span", { class: "spin" }));
    const v = voice, d = draw;
    closeSheet();
    await askChange(b, m, t, v, d);
  };
  paintVoice(); paintDraw();
  document.body.append(scrim);
}

// ---------------------------------------------------------------- drawing over the image
// Full screen: the image, a finger draws red marks on it, Undo / Clear / Done. Strokes are kept in 0–1 image coordinates, so the
// result is drawn again at full size: the made image with the red marks on it, JPEG, long side up to 1280 px — the same kind of
// drawing the Desk's review screen makes, which aistudio-lab gives Gemini as the last reference image.
const INK = "#ff2d2d";
async function drawOver(m, startStrokes) {
  const { h } = X;
  let bmp;
  try {
    const r = await fetch(m.url, { cache: "force-cache" });
    if (!r.ok) throw new Error(String(r.status));
    bmp = await createImageBitmap(await r.blob());
  } catch { X.toast("Couldn't open the image to draw on — try again"); return null; }
  const strokes = (startStrokes || []).map((s) => s.slice());
  return new Promise((done) => {
    const cv = h("canvas", { class: "rvd-canvas" });
    const ctx = cv.getContext("2d");
    const undo = h("button", { class: "btn ghost", onclick: () => { strokes.pop(); paint(); } }, h("span", { html: ICON.undo }), "Undo");
    const clear = h("button", { class: "btn ghost", onclick: () => { strokes.length = 0; paint(); } }, "Clear");
    const hint = h("div", { class: "rvd-hint" }, "Draw around the part to change");
    const stage = h("div", { class: "rvd-stage" }, cv, hint);
    const v = h("div", { class: "rvd", role: "dialog", "aria-label": "Draw on the image" },
      h("div", { class: "rvw-top" },
        h("button", { class: "btn ghost sm", onclick: () => finish(false) }, "Cancel"),
        h("div", { class: "rvw-mid" }, h("div", { class: "rvw-title" }, "Mark what to change")),
        h("button", { class: "btn primary sm", onclick: () => finish(true) }, "Done")),
      stage,
      h("div", { class: "rvd-tools" }, undo, clear));
    let box = { x: 0, y: 0, w: 1, h: 1 }, dpr = 1, cur = null;
    function layout() {
      const r = stage.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const s = Math.min(r.width / bmp.width, r.height / bmp.height);
      box = { w: bmp.width * s, h: bmp.height * s }; box.x = (r.width - box.w) / 2; box.y = (r.height - box.h) / 2;
      cv.style.left = box.x + "px"; cv.style.top = box.y + "px"; cv.style.width = box.w + "px"; cv.style.height = box.h + "px";
      cv.width = Math.round(box.w * dpr); cv.height = Math.round(box.h * dpr);
      paint();
    }
    function line(c, W, H, s) {                  // red with a thin white edge: the marks stand out on red, dark or light clothes
      const w = Math.max(W, H) * 0.012;
      c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath();
      s.forEach(([x, y], k) => (k ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H)));
      if (s.length === 1) c.lineTo(s[0][0] * W + 0.1, s[0][1] * H);
      c.strokeStyle = "rgba(255,255,255,.95)"; c.lineWidth = w * 1.7; c.stroke();
      c.strokeStyle = INK; c.lineWidth = w; c.stroke();
    }
    function paint() {
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      for (const s of strokes) line(ctx, cv.width, cv.height, s);
      undo.disabled = clear.disabled = !strokes.length;
      hint.style.opacity = strokes.length ? "0" : "1";
    }
    const pt = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
    cv.addEventListener("pointerdown", (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); paint(); });
    cv.addEventListener("pointermove", (e) => { if (!cur) return; const p = pt(e), q = cur[cur.length - 1];
      if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.002) { cur.push(p); paint(); } });
    const end = () => { cur = null; };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    const onResize = () => layout();
    window.addEventListener("resize", onResize);
    async function finish(ok) {
      window.removeEventListener("resize", onResize);
      if (!ok || !strokes.length) { v.remove(); return done(ok ? { strokes: [] } : null); }
      const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
      const out = document.createElement("canvas");
      out.width = Math.round(bmp.width * k); out.height = Math.round(bmp.height * k);
      const c = out.getContext("2d");
      c.drawImage(bmp, 0, 0, out.width, out.height);
      for (const s of strokes) line(c, out.width, out.height, s);
      const blob = await new Promise((r) => out.toBlob(r, "image/jpeg", 0.86));
      v.remove();
      done({ strokes, b64: await toB64(blob), url: URL.createObjectURL(blob) });
    }
    document.body.append(v);
    requestAnimationFrame(layout);
  });
}
