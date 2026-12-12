#!/usr/bin/env python3
"""
make_cutouts.py — see-through cut-outs of each colour's garment, for the store's colour pictures.
13 Dec 2026, Desk #778 (Hadi's video of the MyStories/Moow app: colours are the item itself, not colour dots).

The app shows a colour's cut-out (extra_attrs.cutoutUrl on its variants) wherever it would draw a dot. Quick add makes
one in the browser when the photo has a plain background (js/lib/auto-cutout.js). For photos of MODELS — a person in a
street, a garden, a studio of any colour — this tool takes the GARMENT ALONE off the photo with an open-source
clothing-segmentation model (rembg's u2net_cloth_seg: upper-body / lower-body / full), then:
  * keeps the biggest piece only (a stray hand or shoe does not ride along),
  * fills holes inside the garment (a hand crossed over a shirt) from the fabric around them (OpenCV inpaint),
  * crops to the garment, pads 4%, scales to 480px on the long side, saves WebP with transparency.

Run in a Claude cloud session (needs: pip install --break-system-packages "rembg[cpu]" opencv-python-headless scipy):

    python3 tools/make_cutouts.py jobs.json OUT_DIR

jobs.json is a list of {"src": "photo.jpg", "part": "upper"|"lower"|"full", "out": "code_colour.webp",
                        "box": [x0, y0, x1, y1] (optional: one panel of a group photo),
                        "drop": "green-dark" | "off-colour" (optional: a hedge the model takes for cloth; a shoe or hand left on the garment),
                        "close": 30 (optional: close notches such as hands resting on the front, in pixels)}

Then put the files where the store can load them (the product-photo bucket, or design/… for the demo) and set
extra_attrs.cutoutUrl on that colour's variants (see supabase/seeds/demo_square_cutouts.sql for the demo).
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

PARTS = {"upper": 0, "lower": 1, "full": 2}
_session = None

def session():
    global _session
    if _session is None:
        from rembg import new_session
        _session = new_session("u2net_cloth_seg")
    return _session

def biggest(mask, er=7):
    """The largest connected piece, found after a small erosion so thin bridges (an arm, a shoe) are cut first."""
    e = ndimage.binary_erosion(mask, iterations=er)
    lab, n = ndimage.label(e)
    if n == 0:
        return mask
    sizes = ndimage.sum(np.ones(mask.shape), lab, range(1, n + 1))
    keep = lab == (1 + int(np.argmax(sizes)))
    return ndimage.binary_dilation(keep, iterations=er + 2) & mask

def fill_holes(rgb, alpha, max_share=0.08):
    """Holes inside the garment (smaller than max_share of it) become garment: alpha 255, colour inpainted."""
    import cv2
    m = alpha > 40
    filled = ndimage.binary_fill_holes(m)
    holes = filled & ~m
    if not holes.any():
        return rgb, alpha
    lab, n = ndimage.label(holes)
    area = m.sum()
    fix = np.zeros_like(holes)
    for i in range(1, n + 1):
        h = lab == i
        if h.sum() <= max_share * area:
            fix |= h
    if not fix.any():
        return rgb, alpha
    grow = ndimage.binary_dilation(fix, iterations=3)          # take the hole's rim too, so no skin halo stays
    out = cv2.inpaint(np.ascontiguousarray(rgb), (grow.astype(np.uint8) * 255), 9, cv2.INPAINT_TELEA)
    a = alpha.copy()
    a[grow & filled] = 255
    return out, a

def close_gaps(rgb, alpha, radius):
    """Closes notches in the garment's outline (hands resting on the front) and fills them from the fabric."""
    import cv2
    m = alpha > 40
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    closed = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, k).astype(bool)
    add = closed & ~m
    if not add.any():
        return rgb, alpha
    grow = ndimage.binary_dilation(add, iterations=3) & closed
    out = cv2.inpaint(np.ascontiguousarray(rgb), grow.astype(np.uint8) * 255, 9, cv2.INPAINT_TELEA)
    a = alpha.copy()
    a[closed] = np.maximum(a[closed], 255 * grow[closed])
    return out, a

def cut(src, part="upper", box=None, mask_filter=None, close=0):
    im = Image.open(src).convert("RGB")
    if box:
        im = im.crop(tuple(box))
    from rembg import remove
    w, h = im.size
    res = remove(im, session=session())
    k = PARTS[part]
    a = np.asarray(res.crop((0, k * h, w, (k + 1) * h)))[:, :, 3].copy()
    rgb = np.asarray(im).copy()
    if mask_filter is not None:
        a[mask_filter(rgb, a)] = 0
    keep = biggest(a > 40)
    a = np.where(keep, a, 0).astype(np.uint8)
    if close:
        rgb, a = close_gaps(rgb, a, close)
    rgb, a = fill_holes(rgb, a)
    ys, xs = np.where(a > 20)
    if not len(ys):
        return None
    c = Image.fromarray(np.dstack([rgb, a]).astype(np.uint8)).crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    pad = int(max(c.size) * 0.04)
    cv = Image.new("RGBA", (c.size[0] + 2 * pad, c.size[1] + 2 * pad), (0, 0, 0, 0))
    cv.paste(c, (pad, pad))
    s = 480 / max(cv.size)
    return cv.resize((max(1, round(cv.size[0] * s)), max(1, round(cv.size[1] * s))), Image.LANCZOS)

# Optional per-job colour filters for a background the model mistakes for clothing ("drop": "green-dark").
def _off_colour(rgb, alpha, limit=70):
    """Pixels far from the garment's own median colour (a shoe, a hand, a leg left over from the pose)."""
    m = alpha > 128
    if not m.any():
        return np.zeros(alpha.shape, bool)
    med = np.median(rgb[m].astype(int), axis=0)
    d = np.sqrt(((rgb.astype(int) - med) ** 2).sum(2))
    return d > limit

DROPS = {
    "green-dark": lambda rgb, a: ((rgb[..., 1].astype(int) > rgb[..., 0].astype(int) + 6) & (rgb[..., 1] > rgb[..., 2]))
                                 | (rgb.astype(int).mean(2) < 95),
    "off-colour": _off_colour,
}

def main():
    jobs = json.load(open(sys.argv[1]))
    out_dir = sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    for j in jobs:
        img = cut(j["src"], j.get("part", "upper"), j.get("box"), DROPS.get(j.get("drop")), int(j.get("close", 0)))
        if img is None:
            print("EMPTY", j["out"]); continue
        p = os.path.join(out_dir, j["out"])
        img.save(p, "WEBP", quality=88, method=6, exact=True)
        print("ok", j["out"], img.size, os.path.getsize(p))

if __name__ == "__main__":
    main()
