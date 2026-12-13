// =============================================================================
// OGGI Wholesale v2 — every + flies the colour into the cart, every − flies it back      Desk #829, 13 Dec 2026
// =============================================================================
// Hadi, Recording 164 (07:38–07:51): "every time they press plus they see it went to the add-to-cart, and every
// time they press minus they see it was taken out of the cart and went back to its place."
// Plan: "[C] FIX PLAN + BUILD PROMPT — R164 corrections (Dec 13 2026).md", fix A.
//
//   flyIn(fromEl)   a copy of the colour's picture lifts off the row, curves up to the cart icon in the store app's
//                   top bar, shrinks to ~20% and fades at the very end; the cart icon bumps when it lands.
//   flyOut(toEl)    the reverse: a small copy leaves the cart icon, curves back and grows into the row's picture.
//
// Only transform and opacity move (GPU layers), one short keyframe path per flight, so a cheap Android phone keeps
// 60 fps. At most MAX_IN_AIR copies fly at once; past that a tap still counts and the icon still bumps.
// prefers-reduced-motion: no flight at all — only the small bump of the cart icon.
// This module never touches the cart: the cart is changed by js/data/cart.js, exactly as before.
// =============================================================================

import { prefersReducedMotion } from "./motion-prefs.js";

export const MAX_IN_AIR = 4;
export const FLIGHT_MS = 500;
let inAir = 0;

// ---- the badge follows the taps ------------------------------------------------------------------------------------
// The cart itself catches up with the server a moment later (every change is checked there). So the badge does not
// lag behind the flights, each + / − list registers how many pieces it has tapped but the cart does not hold yet; the
// badge shows what the cart holds plus that. When the cart catches up the extra is 0 again, so it can never drift.
const pendingFns = new Set();
/** fn() → pieces tapped but not yet in the cart (negative for −). Returns an "untrack" function. */
export function trackPending(fn) { pendingFns.add(fn); return () => pendingFns.delete(fn); }
export function pendingPieces() {
  let n = 0;
  pendingFns.forEach((fn) => { try { n += Number(fn()) || 0; } catch { /* a list that is gone counts 0 */ } });
  return n;
}
/** Repaints the store app's cart badges: what the cart holds (set by the store app) + what is still on its way. */
export function refreshBadges(doc = document) {
  doc.querySelectorAll(".sa .sa-badge").forEach((el) => {
    if (el.dataset.r829Truth === undefined) return;
    const n = Math.max(0, (Number(el.dataset.r829Truth) || 0) + pendingPieces());
    el.hidden = !n;
    el.textContent = n > 99 ? "99+" : String(n);
  });
}

/** The cart icon a flight lands on: the store app's top-bar bag, else the classic topbar's cart icon. */
export function cartTarget(doc = document) {
  return doc.querySelector(".sa .sa-top .sa-bag") || doc.getElementById("v2-cart-icon") || doc.querySelector(".sa .sa-tabs .sa-tab[data-tab='bag']");
}

/** The picture a row flies: its cut-out / photo, else the row itself. */
export function pictureOf(el) {
  if (!el) return null;
  return el.matches?.("img") ? el : el.querySelector?.("img.r164-cut, .pc-pack-pic img, .sa-unit img, img") || el;
}

/** The small bump of the cart icon (also the whole effect when motion is reduced). */
export function bumpCart(doc = document) {
  const el = cartTarget(doc);
  if (!el) return;
  el.classList.remove("r829-bump");
  void el.offsetWidth;   // restart the bump on rapid taps
  el.classList.add("r829-bump");
  clearTimeout(el._r829);
  el._r829 = setTimeout(() => el.classList.remove("r829-bump"), 420);
}

/** The flight says it went into the cart; the old green "added" toast would only repeat it over the tab bar. Errors
 *  (red toasts) still show. Store app only (body.sa-on), for a few seconds after a + / −. */
function quietSuccess(doc) {
  const body = doc.body;
  if (!body) return;
  body.classList.add("r829-flying");
  clearTimeout(body._r829q);
  clearTimeout(body._r829q2);
  body._r829q2 = setTimeout(() => {   // a success toast that arrived during the quiet window stays quiet until it goes
    doc.querySelectorAll(".toast-stack .toast-success").forEach((el) => el.classList.add("r829-q"));
  }, 3400);
  body._r829q = setTimeout(() => body.classList.remove("r829-flying"), 3500);
}

function rectOf(el) {
  const r = el?.getBoundingClientRect?.();
  return r && (r.width || r.height) ? r : null;
}

/** The clone that flies: the same picture, fixed on top of everything, sized to its source. */
function makeGhost(src, box, doc) {
  const g = doc.createElement("div");
  g.className = "r829-ghost";
  g.setAttribute("data-testid", "r829-ghost");
  g.setAttribute("aria-hidden", "true");
  const url = src?.currentSrc || src?.src || "";
  if (url) {
    const im = doc.createElement("img");
    im.src = url; im.alt = ""; im.decoding = "async";
    g.appendChild(im);
  } else {
    g.classList.add("is-dot");
  }
  const s = Math.max(28, Math.min(72, Math.max(box.width, box.height)));
  g.style.width = `${s}px`;
  g.style.height = `${s}px`;
  g.style.left = `${box.left + box.width / 2 - s / 2}px`;
  g.style.top = `${box.top + box.height / 2 - s / 2}px`;
  (doc.querySelector(".sa") || doc.body).appendChild(g);
  return { g, s };
}

/** A curved path from a to b (screen points), as five keyframes of translate + scale + opacity. */
export function pathFrames(a, b, s0, s1, out = false) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lift = Math.max(48, Math.abs(dx) * 0.35);
  const at = (k) => {
    // quadratic bezier with the control point above the middle: an arc, not a straight line
    const cx = dx * 0.5, cy = Math.min(0, dy) - lift;
    const x = a.x + 2 * (1 - k) * k * cx + k * k * dx;
    const y = a.y + 2 * (1 - k) * k * cy + k * k * dy;
    return { x, y };
  };
  const ks = [0, 0.3, 0.6, 0.85, 1];
  return ks.map((k) => {
    const p = at(k);
    const sc = s0 + (s1 - s0) * k;
    const fade = out ? (k < 0.12 ? k / 0.12 : 1) : (k > 0.82 ? Math.max(0, 1 - (k - 0.82) / 0.18) : 1);
    return { transform: `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) scale(${sc.toFixed(3)})`, opacity: Number(fade.toFixed(2)), offset: k };
  });
}

function fly(fromEl, toEl, out, doc) {
  quietSuccess(doc);
  if (prefersReducedMotion()) { bumpCart(doc); refreshBadges(doc); return null; }
  if (inAir >= MAX_IN_AIR) { bumpCart(doc); setTimeout(() => refreshBadges(doc), out ? 0 : FLIGHT_MS); return null; }
  const pic = out ? pictureOf(toEl) : pictureOf(fromEl);
  const a = rectOf(out ? fromEl : pic);
  const b = rectOf(out ? pic : toEl);
  if (!a || !b || typeof HTMLElement.prototype.animate !== "function") { bumpCart(doc); refreshBadges(doc); return null; }
  const { g, s } = makeGhost(pic, out ? b : a, doc);
  const from = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  const to = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  // the ghost is placed over its BIG end; translate is measured from there
  const origin = out ? to : from;
  const big = 1, small = 0.2;
  // translate is measured from where the ghost sits: start and end in its own coordinates
  const frames = pathFrames({ x: from.x - origin.x, y: from.y - origin.y }, { x: to.x - origin.x, y: to.y - origin.y },
    out ? small : big, out ? big : small, out);
  inAir++;
  if (out) { bumpCart(doc); refreshBadges(doc); }
  const anim = g.animate(frames, { duration: FLIGHT_MS, easing: "cubic-bezier(.45,0,.25,1)", fill: "forwards" });
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    inAir = Math.max(0, inAir - 1);
    g.remove();
    if (!out) { bumpCart(doc); refreshBadges(doc); }
    else if (pic && pic.classList) { pic.classList.remove("r829-land"); void pic.offsetWidth; pic.classList.add("r829-land"); }
  };
  anim.onfinish = end;
  anim.oncancel = end;
  setTimeout(end, FLIGHT_MS + 250);   // never leave a copy stuck on the screen
  return g;
}

/** + : the row's picture flies into the cart. Returns the flying element (or null when it only bumped). */
export function flyIn(fromEl, doc = document) { return fly(fromEl, cartTarget(doc), false, doc); }

/** − : a copy leaves the cart and flies back into the row's picture. */
export function flyOut(toEl, doc = document) { return fly(cartTarget(doc), toEl, true, doc); }

/** How many copies are flying right now (for the gate). */
export function inAirNow() { return inAir; }
