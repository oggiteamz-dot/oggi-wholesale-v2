// =============================================================================
// OGGI Wholesale v2 — THE BIG PHOTO VIEWER                  Chat 7, Desk #778, 12 Dec 2026
// =============================================================================
// Hadi, voice note 163 (05:01): tap the small photo of a colour again "and it
// opens big". The 360° viewer (lib/animations/product-hologram.js) is a
// different thing — a drag-to-rotate stage — and it renders a dead storage
// link as a torn image with its alt text (seen on a 360px phone 12 Dec, a
// Meridian jean whose third photo 404s). This is the plain thing a buyer
// expects from every shop app: black, full screen, the photo as big as it
// fits, swipe sideways for the next one, ✕ or tap outside to close.
//
// A photo that fails to load is REMOVED from the strip rather than shown torn;
// if none load, the viewer closes itself. Pinch-zoom is the browser's own; a double tap zooms too (Desk #944).
// =============================================================================

import { openModal, closeModal } from "./modal-stack.js";
import { pic, fullPic } from "./pics.js";

/**
 * Desk #944 (18 Dec 2026): "full high-res only when he specifically asks for it." A big photo opens at 1400 px, at once.
 * Zooming in is asking: a double tap (zooms and pans) or a pinch brings the original file, which replaces the picture
 * once it has arrived. Used by this viewer and by js/components/image-gallery.js.
 * @param {HTMLElement} strip  the sideways strip; each picture sits in an element with data-zoom
 * @param {() => HTMLImageElement|undefined} imgNow  the picture on screen
 */
export function zoomable(strip, imgNow) {
  const sharpen = (im) => {
    if (!im || im.dataset.full) return;
    const full = fullPic(im.src);
    if (full === im.src) return;
    im.dataset.full = "1";
    const big = new Image();
    big.onload = () => { if (im.isConnected) im.src = full; };
    big.onerror = () => { delete im.dataset.full; };
    big.src = full;
  };
  const close = () => { const z = strip.querySelector(".is-zoomed"); if (z) { z.querySelector("img").style.width = ""; z.classList.remove("is-zoomed"); strip.classList.remove("has-zoom"); } };
  let last = 0, lx = 0, ly = 0;
  strip.addEventListener("click", (e) => {
    const im = e.target.closest?.("img"); if (!im) return;
    const now = Date.now(), twice = now - last < 350 && Math.hypot(e.clientX - lx, e.clientY - ly) < 40;
    last = twice ? 0 : now; lx = e.clientX; ly = e.clientY;
    if (!twice) return;
    const box = im.closest("[data-zoom]"); if (!box) return;
    if (box.classList.contains("is-zoomed")) return close();
    sharpen(im);
    const r = im.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    im.style.width = `${Math.round(r.width * 2.5)}px`;
    box.classList.add("is-zoomed"); strip.classList.add("has-zoom");
    box.scrollLeft = fx * im.offsetWidth - box.clientWidth / 2; box.scrollTop = fy * im.offsetHeight - box.clientHeight / 2;
  });
  const pinch = () => { if ((window.visualViewport?.scale || 1) > 1.15) sharpen(imgNow()); };
  window.visualViewport?.addEventListener("resize", pinch);
  return { close, stop: () => window.visualViewport?.removeEventListener("resize", pinch) };
}

export function openPhotoViewer(urls, { label = "", start = 0, action = null } = {}) {
  const list = (Array.isArray(urls) ? urls : [urls]).filter((u) => typeof u === "string" && u);
  if (!list.length) return null;

  const back = document.createElement("div");
  back.className = "pv-backdrop";
  back.setAttribute("role", "dialog");
  back.setAttribute("aria-modal", "true");

  const strip = document.createElement("div");
  strip.className = "pv-strip";
  back.appendChild(strip);

  const dots = document.createElement("div");
  dots.className = "pv-dots";
  back.appendChild(dots);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "pv-close";
  close.setAttribute("aria-label", "Close");
  close.textContent = "✕";
  back.appendChild(close);

  if (action) {   // Desk #944: one button under the photo ("Open this item", from the cart)
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pv-action";
    b.textContent = action.label;
    b.addEventListener("click", () => { closeModal(back); action.onClick(); });
    back.appendChild(b);
    back.classList.add("has-action");
  }

  const paintDots = () => {
    const slides = strip.querySelectorAll(".pv-slide");
    dots.innerHTML = "";
    if (slides.length < 2) return;
    const i = Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1));
    slides.forEach((_, k) => {
      const d = document.createElement("span");
      if (Math.abs(k - Math.abs(i)) === 0) d.className = "on";
      dots.appendChild(d);
    });
  };

  list.forEach((u) => {
    const slide = document.createElement("div");
    slide.className = "pv-slide";
    slide.setAttribute("data-zoom", "");
    const img = document.createElement("img");
    img.alt = label;
    img.setAttribute("decoding", "async");
    img.addEventListener("error", () => {
      slide.remove();
      if (!strip.querySelector(".pv-slide")) closeModal(back);
      else paintDots();
    }, { once: true });
    img.setAttribute("loading", "lazy");   // only the photo on screen and its neighbours
    img.src = pic(u, "page");
    slide.appendChild(img);
    // Tapping the dark space around the photo closes, tapping the photo does not.
    slide.addEventListener("click", (e) => { if (e.target === slide) closeModal(back); });
    strip.appendChild(slide);
  });

  strip.addEventListener("scroll", () => requestAnimationFrame(paintDots), { passive: true });
  close.addEventListener("click", () => closeModal(back));
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });

  const zoom = zoomable(strip, () => strip.querySelectorAll(".pv-slide img")[Math.round(Math.abs(strip.scrollLeft) / Math.max(strip.clientWidth, 1))]);
  openModal(back, { label: label || "photo", onClose: () => zoom.stop() });
  requestAnimationFrame(() => {
    if (start > 0) strip.scrollLeft = strip.clientWidth * start;
    paintDots();
  });
  return back;
}
