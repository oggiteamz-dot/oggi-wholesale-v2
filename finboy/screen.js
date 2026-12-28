// Finboy: what is on the screen, in words, and the hands that work it (Desk #1200, Dec 28 2026)
//
// read() turns the real screen into numbered lines, so the brain can answer "where am I" and say "tap 12".
// act() does one thing on the real screen: go, tap, type, show, scroll. It works on every screen, because it uses the same buttons people use.
//
// NEVER DONE BY FINBOY, whatever the brain says: anything that spends money, sends, publishes, deletes, saves a setting or signs in or out.
// Those buttons are lit up and the person taps them. The rule is here, in the app, not only in the brain's instructions.

export const PLACES = {
  "#/": "Home: create a batch, the list of batches, all other places",
  "#/batch": "New batch: where it goes, mood board, then photos, code, category, sizes, notes and image kinds of each product",
  "#/style": "Style Guide: the mood boards, the look the images follow",
  "#/videos": "Videos: make a short video from product pictures, see the videos already made",
  "#/categories": "Categories: the store's own categories",
  "#/colours": "Missing colours: add colours to products that already have images",
  "#/social": "Social media: posts from finished images",
  "#/links": "Published links",
  "#/messages": "Messages: who is told when a batch is ready",
};
const nice = (s, n = 90) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const CAN = "button, a[href], input, textarea, select, [role=button]";
const NEVER = /\b(send|approve|delete|remove|sign (out|in)|log ?out|post|publish|pay|buy|top ?up|redo|make (it|new|the|this)|ask for|add to|save|connect|disconnect|try again|write it for me|download|share|create link|study|start|undo|clear|password)\b/i;
const FINE = /^(save & exit|back|close|cancel|next|continue|use it|create new batch|social media|change)$/i;

let map = new Map();
const deep = (q) => { const t = top(), v = t.querySelector(".video-host")?.shadowRoot; return [...t.querySelectorAll(q), ...(v ? v.querySelectorAll(q) : [])]; };
const seen = (el) => { if (!el.isConnected || el.closest("[hidden], .fl")) return false; const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width > 1 && r.height > 1 && c.visibility !== "hidden" && c.display !== "none"; };
export function nameOf(el) {
  if (el.matches("input, textarea, select")) return nice(el.getAttribute("aria-label") || el.closest(".block")?.querySelector(".t-label")?.firstChild?.textContent || el.placeholder || el.name || el.type, 60);
  return nice(el.getAttribute("aria-label") || el.innerText || el.textContent || el.title, 110);
}
// may only a person tap this?
export function forPerson(el) {
  const n = nice(el.getAttribute("aria-label") || (el.innerText || "").split("\n").find((x) => x.trim()) || nameOf(el));      // the button's own words, not the explanation under them
  if (el.matches("input[type=password], input[type=file]") || el.closest(".signin")) return true;
  if (/\$\s?\d/.test(nameOf(el)) || /^(add product \d|camera|gallery|add photos|add pictures|upload a video|hold and say)/i.test(n)) return true;           // sends a product off, or opens the phone's camera
  if (FINE.test(n)) return false;
  if (el.closest(".scrim, .rvw, .rvd") && el.matches(".btn.primary")) return true;     // the "yes" of a question
  if (el.matches(".batch-card, .kind, .chip, .co-row, .resume, .b-tile, .b-row")) return false;      // their text holds names and counts, not orders
  return NEVER.test(n) || el.matches(".btn.primary");
}
const top = () => [...document.querySelectorAll(".scrim, .rvw, .rvd, .viewer, .cam")].filter((x) => x.isConnected).at(-1) || document.querySelector("#app");

/** Waits while a list is still arriving, so the brain never answers about a half-empty screen. */
export async function settled() { for (let i = 0; i < 25 && deep("[data-loading]").length; i++) await nap(200); }
export function read() {
  map = new Map();
  const root = top(), lines = []; let n = 0, last = "";
  const add = (t) => { if (t && t !== last) { lines.push(t); last = t; } };
  const walk = (el) => {
    if (lines.length > 150) return;
    if (el.nodeType === 3) { const t = nice(el.nodeValue, 160); if (t.length > 1) add(t); return; }
    if (el.nodeType !== 1 || el.matches("svg, script, style, link, .fl")) return;
    if (!seen(el) && !el.shadowRoot) { if (el.children.length && getComputedStyle(el).display !== "none") [...el.childNodes].forEach(walk); return; }
    if (el.matches(CAN)) {
      const id = String(++n), r = el.getBoundingClientRect(); map.set(id, { el, name: nameOf(el), tag: el.tagName });
      const kind = el.matches("input, textarea, select") ? "field" : "button", on = el.getAttribute("aria-pressed") === "true" || el.classList.contains("on");
      const value = kind === "field" && el.type !== "password" && el.type !== "file" ? ` = "${nice(el.value, 120)}"` : "";
      add(`[${id}] ${kind} "${nameOf(el) || "picture"}"${value}${on ? " (picked)" : ""}${el.disabled ? " (off)" : ""}${forPerson(el) ? " (only the person)" : ""}${r.top > innerHeight ? " (further down)" : r.bottom < 0 ? " (further up)" : ""}`);
      return;
    }
    [...(el.shadowRoot || el).childNodes].forEach(walk);
  };
  walk(root);
  return { hash: location.hash || "#/", over: root.id !== "app", text: lines.join("\n").slice(0, 9000) };
}

const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
let ring, follow;
export function unring() { ring?.remove(); ring = null; clearInterval(follow); }
// the button itself. The app redraws lists and pages by itself: then the same button is found again by its name
function find(m) {
  if (!m) return null;
  if (m.el.isConnected) return seen(m.el) ? m.el : null;
  const same = deep(m.tag).filter((x) => seen(x) && nameOf(x) === m.name);
  if (same.length === 1) m.el = same[0];
  return same.length === 1 ? same[0] : null;
}
function place(m) {
  const el = find(m); if (!ring || !el) return unring();
  const r = el.getBoundingClientRect();
  Object.assign(ring.style, { left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${r.height + 10}px`, borderRadius: `${Math.min(28, parseFloat(getComputedStyle(el).borderRadius) + 5 || 12)}px` });
}
async function light(m, stay) {
  unring();
  const el = find(m); if (!el) return;
  // into the middle of what Finboy's card leaves free
  const card = document.querySelector(".fl-root.open .fl-card")?.getBoundingClientRect().top || innerHeight, fixed = el.closest(".dock, .bar, .foot, .scrim, .rvw, .viewer") || el.getRootNode() instanceof ShadowRoot;
  if (fixed) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  else { const b = el.getBoundingClientRect(); if (b.top < 90 || b.bottom > card - 20) scrollBy({ top: b.top + b.height / 2 - Math.max(120, (card + 70) / 2), behavior: "smooth" }); }
  await nap(420);
  ring = document.createElement("div"); ring.className = `fl fl-ring ${stay ? "stay" : ""}`;
  document.body.append(ring); place(m);
  if (stay) { follow = setInterval(() => place(m), 120); setTimeout(() => addEventListener("pointerdown", unring, { capture: true, once: true }), 400); }
}
// one act. Answers with what really happened, so the brain never claims more than that
export async function act(a) {
  if (a.do === "go") {
    const to = String(a.to || "");
    if (!(to in PLACES) && !/^#\/b\/\d+$/.test(to)) return `there is no place ${to}`;
    document.querySelectorAll(".scrim, .viewer").forEach((x) => x.remove());
    if ((location.hash || "#/") === to) return `already at ${to}`;
    if (to === "#/batch") { const b = [...document.querySelectorAll(".hero-create")].find(seen); if (b) { await light({ el: b, name: nameOf(b), tag: b.tagName }); b.click(); unring(); await nap(700); return "opened the new batch"; } }
    location.hash = to; await nap(900); return `opened ${to}`;
  }
  if (a.do === "scroll") { scrollBy({ top: (a.dir === "up" ? -1 : 1) * innerHeight * .7, behavior: "smooth" }); await nap(500); return `scrolled ${a.dir === "up" ? "up" : "down"}`; }
  const m = map.get(String(a.id ?? "")), el = find(m);
  if (!el) return `${a.id} is not on the screen any more`;
  const n = nameOf(el);
  if (a.do === "show") { await light(m, true); return `lit up "${n}"`; }
  if (el.disabled) return `"${n}" is off right now`;
  if (forPerson(el)) { await light(m, true); return `did NOT tap "${n}": only the person may. It is lit up for them`; }
  if (a.do === "tap") { await light(m); await nap(180); (find(m) || el).click(); unring(); await nap(750); return `tapped "${n}"`; }
  if (a.do === "type") {
    if (!el.matches("input, textarea")) return `"${n}" is not a text box`;
    await light(m);
    const set = Object.getOwnPropertyDescriptor(el.matches("textarea") ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set;
    set.call(el, String(a.text ?? "").slice(0, 1500));
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
    if (a.enter) el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await nap(350); unring(); return `typed into "${n}"`;
  }
  return "unknown act";
}
