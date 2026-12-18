// OGGI Wholesale v2 — the right size of a picture for the place it is shown in.        18 Dec 2026, Desk #944
//
// Hadi: pictures took about 10 seconds each. "Always show high-quality images that are optimized to load fast; full
// high-res only when he specifically asks for it." Tiles were showing the original files, 2 MB each.
//
// Every product picture has three small WebP copies beside it (migration 178, the small-pictures function):
//     thumb 240 · tile 800 · page 1400        _s/<width>/<path of the original>.webp
// pic(url, size) gives the copy's address. A picture that is not ours (another website, a blob: preview, a video) is
// returned as it is. A copy that is not made yet falls back to the original by itself, before any screen's own "this
// picture is broken" handling hears about it.
//
// The ORIGINAL address is what is stored, compared and sent around. pic() is only for the src of an <img>.

const OURS = /^(https?:\/\/[^/]+\/storage\/v1\/object\/public\/v2-product-img\/)(?!_s\/)([^?#]+\.(?:jpe?g|png|webp))(?:[?#].*)?$/i;
const SMALL = /^(https?:\/\/[^/]+\/storage\/v1\/object\/public\/v2-product-img\/)_s\/\d+\/(.+)\.webp$/;
export const SIZES = { thumb: 240, tile: 800, page: 1400 };

/** The address of `url` at a size. @param {"thumb"|"tile"|"page"} size */
export function pic(url, size = "tile") {
  const m = OURS.exec(String(url || ""));
  if (!m || /(^|\/)_requests\//.test(m[2])) return url;
  return `${m[1]}_s/${SIZES[size] || SIZES.tile}/${m[2]}.webp`;
}

/** The original behind a small copy; any other address comes back unchanged. */
export function fullPic(url) {
  const m = SMALL.exec(String(url || ""));
  return m ? m[1] + m[2] : url;
}

/** For a picture that is not on the page (read for its colours, say): the small one, or the original if there is none. */
export function loadPic(img, url, size = "tile") {
  const small = pic(url, size);
  if (small !== url) img.addEventListener("error", (e) => { e.stopImmediatePropagation(); img.src = url; }, { once: true });
  img.src = small;
}

// One listener for the whole app, before every other: the copy is missing → show the original instead.
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("error", (e) => {
    const im = e.target;
    if (!im || im.tagName !== "IMG") return;
    const full = fullPic(im.src);
    if (full === im.src) return;
    e.stopImmediatePropagation();
    im.src = full;
  }, true);
}
