// GATE — Desk #831 (13 Dec 2026, 22:51): fewer banners on the tile photo.
// Hadi: "move the series / how it's sold one outside the image, right below the code." Proves, on a bare DOM:
//   1 the "how it's sold" chip leaves the photo and sits right after the code (same element, moved)
//   2 a tile with no code: the chip goes before the name; calling it twice changes nothing
//   3 flagTiles() (run on every store page and every late shelf) does it by itself
//   4 the two flag looks for Baba exist and only apply when chosen (.sa[data-flags])
// Red-proved: see GATE-EVIDENCE.md (Desk #831).
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window; globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent; globalThis.Event = dom.window.Event; globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MutationObserver = dom.window.MutationObserver;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: dom.window.sessionStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
const noop = () => chain; const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : noop), apply: () => chain });
dom.window.supabase = { createClient: () => ({ from: () => chain, rpc: async () => ({ data: [] }),
  auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain } }) };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const T = await import("../js/lib/r831-tiles.js");
const R = await import("../js/lib/r164-store.js");
const tile = (code = "SQ33922") => `<button class="sa-tile"><span class="sa-ph"><img src="x.jpg"><span class="sa-flag is-offer">−10%</span>
  <span class="sa-rule" data-kind="series-box">Series 1-2-1-1-1</span></span><span class="sa-tmeta"><span class="sa-cuts"></span>
  ${code ? `<span class="sa-code">${code}</span>` : ""}<span class="sa-nm">Heavyweight Tee</span><span class="sa-price">$4.28</span></span></button>`;
const root = document.createElement("div");
root.innerHTML = tile() + tile("");
document.body.appendChild(root);
const chip0 = root.querySelector(".sa-rule");
const n = T.tidyTiles(root);
const [a, b] = root.querySelectorAll(".sa-tile");
ok(n === 2 && !a.querySelector(".sa-ph .sa-rule") && !b.querySelector(".sa-ph .sa-rule"), "1a no chip left on any photo");
ok(a.querySelector(".sa-code").nextElementSibling === chip0 && chip0.classList.contains("r831-rule"), "1b the chip sits right after the code — the same element, moved");
ok(a.querySelector(".sa-ph .sa-flag"), "1c the flag stays on the photo");
ok(b.querySelector(".sa-tmeta .sa-rule").nextElementSibling?.classList.contains("sa-nm"), "2a no code: the chip goes right before the name");
ok(T.tidyTiles(root) === 0 && root.querySelectorAll(".sa-rule").length === 2, "2b calling it again changes nothing");
const page = document.createElement("div");
page.innerHTML = tile();
R.flagTiles(page);
ok(!page.querySelector(".sa-ph .sa-rule") && page.querySelector(".sa-tmeta .sa-rule"), "3 flagTiles() moves the chip by itself (every page, every late shelf)");
const css = readFileSync(join(ROOT, "css/r831.css"), "utf8").replace(/\s+/g, "");
const idx = readFileSync(join(ROOT, "index.html"), "utf8");
ok(/\.sa\[data-flags="corners"\]\.sa-ph\.sa-flag\{/.test(css) && /\.sa\[data-flags="thin"\]\.sa-ph\.sa-flag\{/.test(css), "4a both flag looks are written");
ok(!/^\.sa-ph\.sa-flag\{/m.test(css) && !/(^|\})\.sa\.sa-ph\.sa-flag\{/.test(css), "4b neither look applies unless chosen (.sa[data-flags])");
ok(/href="css\/r831\.css"/.test(idx), "4c the stylesheet is loaded up front");
ok(/\.sa\.sa-tmeta\.sa-rule\.r831-rule\{position:static/.test(css), "4d the moved chip sits in the text, not on the photo");
console.log(`\n${fail ? "✗ FAIL" : "✓ PASS"} — ${pass + fail} assertions${fail ? `, ${fail} failed` : ""}.`);
process.exit(fail ? 1 : 0);
