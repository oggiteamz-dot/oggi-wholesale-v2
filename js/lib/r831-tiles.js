// OGGI Wholesale v2 — fewer banners on the tile photo                                     Desk #831, 13 Dec 2026, 22:51
//
// Hadi (screenshot of the On sale shelf): "there's like 100 billion different banners on top of this thing ... I want it
// to be more elegant. The series / how it's sold one at the bottom — move it outside the image, right below the code."
// So the "how it's sold" chip (Series 1-2-1-1-1, By colour · 5 pcs, Min 6 per colour …) leaves the photo and sits in the
// tile's text, right under the model code. Only the flags stay on the photo. The chip is the same element, moved.
//
// Flag looks for Baba to choose from (Desk #831), switched by .sa[data-flags]:
//   "corners"  the first flag a ribbon across the top-left corner, the second across the top-right corner
//   "thin"     both flags as thin ribbons on the left edge, one above the other
// No value = the flags as they were (pills). The chosen one becomes the default once Baba picks.

/** Moves every tile's "how it's sold" chip from the photo to right under the code. Safe to call again. */
export function tidyTiles(root) {
  if (!root?.querySelectorAll) return 0;
  let n = 0;
  root.querySelectorAll(".sa-tile").forEach((tile) => {
    const chip = tile.querySelector(".sa-ph .sa-rule");
    const meta = tile.querySelector(".sa-tmeta");
    if (!chip || !meta) return;
    const code = meta.querySelector(".sa-code");
    if (code) code.after(chip);
    else meta.insertBefore(chip, meta.querySelector(".sa-nm") || meta.firstChild);
    chip.classList.add("r831-rule");
    tile.classList.add("r831-tidy");
    n++;
  });
  return n;
}

export const FLAG_LOOKS = Object.freeze(["corners", "thin"]);

/** Sets the flag look on the store app (Baba's pick). Unknown values leave the old pills. */
export function setFlagLook(root, look) {
  const sa = root?.closest?.(".sa") || root?.querySelector?.(".sa") || root;
  if (!sa?.dataset) return;
  if (FLAG_LOOKS.includes(look)) sa.dataset.flags = look; else delete sa.dataset.flags;
}
