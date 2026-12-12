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
// if none load, the viewer closes itself. Pinch-zoom is the browser's own.
// =============================================================================

import { openModal, closeModal } from "./modal-stack.js";

export function openPhotoViewer(urls, { label = "", start = 0 } = {}) {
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
    const img = document.createElement("img");
    img.alt = label;
    img.setAttribute("decoding", "async");
    img.addEventListener("error", () => {
      slide.remove();
      if (!strip.querySelector(".pv-slide")) closeModal(back);
      else paintDots();
    }, { once: true });
    img.src = u;
    slide.appendChild(img);
    // Tapping the dark space around the photo closes, tapping the photo does not.
    slide.addEventListener("click", (e) => { if (e.target === slide) closeModal(back); });
    strip.appendChild(slide);
  });

  strip.addEventListener("scroll", () => requestAnimationFrame(paintDots), { passive: true });
  close.addEventListener("click", () => closeModal(back));
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });

  openModal(back, { label: label || "photo" });
  requestAnimationFrame(() => {
    if (start > 0) strip.scrollLeft = strip.clientWidth * start;
    paintDots();
  });
  return back;
}
