// OGGI Wholesale v2 — "some things did not load".                                       18 Dec 2026, Desk #944
//
// A read that failed three times (js/lib/net.js) used to leave a screen that looked broken or empty. Now a bar says so
// and "Try again" draws the screen again. A shop tries again by itself once, because a customer will not press anything;
// the wholesaler's own screens never do, so nothing he is typing is lost.
import { AR, t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { newScreen, readFailedHere } from "../lib/net.js";
import { router } from "../lib/router.js";

Object.assign(AR, {
  "Weak connection. Some things did not load.": "الإنترنت ضعيف. في إشيا ما فتحت.",
  "This did not load": "ما فتحت الصفحة",
  "Your connection dropped for a moment, so we could not get it. Nothing was lost.": "قطع الإنترنت لحظة وما قدرنا نجيبها. ما راح شي.",
});

let bar = null, lastAuto = 0, timer = null;
const isShop = () => /^\/(shop\/|buyer\/?$)/.test(router.currentPath());
const hide = () => { bar?.remove(); bar = null; };
const again = () => { clearTimeout(timer); hide(); newScreen(); router.again(); };

function show() {
  if (bar?.isConnected) return;
  bar = document.createElement("div");
  bar.className = "conn-bar";
  bar.setAttribute("role", "status");
  bar.setAttribute("data-testid", "conn-bar");
  applyDir(bar);
  bar.innerHTML = `<span>${esc(t("Weak connection. Some things did not load."))}</span><button type="button">${esc(t("Try again"))}</button>`;
  bar.querySelector("button").addEventListener("click", again);
  document.body.appendChild(bar);
}

export function watchConnection() {
  document.addEventListener("v2:read-failed", () => {
    show();
    if (isShop() && Date.now() - lastAuto > 20000) { lastAuto = Date.now(); clearTimeout(timer); timer = setTimeout(() => { if (isShop()) again(); }, 3000); }
  });
  document.addEventListener("v2:try-again", again);
  document.addEventListener("v2:navigated", () => { newScreen(); hide(); });
  window.addEventListener("online", () => { if (bar && readFailedHere() && isShop()) again(); });
}
