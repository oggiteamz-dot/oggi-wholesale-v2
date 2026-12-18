// Estalon — fast pictures (Dec 18 2026, Desk #949). Hadi: "I can't see the images that are being created, it's way too slow to load."
//
// Every made image is a 2K file of about 2 MB, and every tile, list and preview used to load that whole file. The wholesale app keeps small
// copies of each picture in the same bucket (_s/240, _s/800, _s/1400 — migration 178); this file picks the right one.
//   small(url, 240|800|1400)     the small copy's address (a photo the store sent: its own little copy, made on the phone at upload)
//   picImg(h, url, w, attrs)     an <img> that shows the small copy, and the full picture when there is no small copy (yet)
//   picBg(el, url, w)            the same for a background picture
//   sharp(img, url)              the big preview: the 800 px copy at once, then the FULL picture quietly takes its place. Quality is never lowered.
// Downloads, sending and the zip always use the full file.
const BUCKET = "/storage/v1/object/public/v2-product-img/";
const none = new Map();                       // small copies that were not there: asked again after 20 seconds (a new image gets its copy ~10 s later)
const seen = new Set();                       // small copies that loaded once: shown without waiting when the screen is drawn again

export function small(url, w = 800) {
  const u = String(url || ""), i = u.indexOf(BUCKET);
  if (i < 0) return u;
  const path = u.slice(i + BUCKET.length).split("?")[0], base = u.slice(0, i + BUCKET.length);
  if (path.startsWith("_s/")) return u;
  const s = path.includes("/_requests/") ? (w > 400 ? u : `${base}${path}.s.jpg`) : `${base}_s/${w}/${path}.webp`;
  return (none.get(s) || 0) > Date.now() ? u : s;
}
const miss = (s) => none.set(s, Date.now() + 20000);

export function picImg(h, url, w = 800, attrs = {}) {
  const s = small(url, w);
  const im = h("img", { alt: "", loading: "lazy", decoding: "async", ...attrs });
  im.addEventListener("load", () => seen.add(im.src));
  if (s !== url) im.addEventListener("error", () => { miss(s); im.src = url; }, { once: true });
  im.src = s;
  return im;
}
export function picBg(el, url, w = 240) {
  if (!url) return el;
  const put = (u) => { el.style.backgroundImage = `url("${u}")`; };
  const s = small(url, w);
  if (s === url || seen.has(s)) { put(s); return el; }
  const t = new Image();
  t.onload = () => { seen.add(s); put(s); };
  t.onerror = () => { miss(s); put(url); };
  t.src = s;
  return el;
}
// the big preview. Only the picture that is open loads in full; leaving it stops that download.
export function sharp(img, url) {
  if (img._want === url) return;
  img._want = url;
  if (img._full) { img._full.onload = null; img._full.src = ""; img._full = null; }
  const s = small(url, 800);
  img.classList.remove("in");
  img.onload = () => {
    img.onload = null; img.classList.add("in");
    if (s === url) return;
    const f = new Image();
    f.decoding = "async";
    f.onload = () => { if (img._want === url) img.src = url; };
    img._full = f; f.src = url;
  };
  img.onerror = () => { img.onerror = null; if (s !== url && img._want === url) { miss(s); img.src = url; } };
  img.src = s;
}
export function warm(urls) { for (const u of urls) if (u) { const t = new Image(); t.src = small(u, 800); } }
