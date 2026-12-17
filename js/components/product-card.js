// OGGI Wholesale v2 — buyer catalog product card (Batch 2)
// One card per product. Colour swatches select a colour; a size grid then
// appears for that colour with per-size availability; qty stepper adds/
// updates the cart line for the selected variant directly (in-place, no
// delete-and-re-add -- the #1 buyer complaint fixed per Research 3).

import { cart } from "../data/cart.js";
import { toast } from "./toast.js";
import { tierForQty, nextTier, effectivePrice, productMoqStatus, variantMoqStatus, marginPct, round2 } from "../data/pricing.js";
// Chat 5 (145): the offer badge and the "which discount applied" line.
import { appliedDiscountText, formatOfferDay } from "../data/pricing.js";
import { flyToCart } from "../lib/animations/fly-to-cart.js";
import { openHologramModal } from "../lib/animations/product-hologram.js";

import { priceLine, priceCart, aggregateQtyByProduct } from "../data/line-pricing.js";

import { esc, money } from "../lib/utils.js";
import { sortSizes } from "../lib/size-order.js";
import { packBreakdown } from "../lib/pack-breakdown.js";
import { t } from "../lib/i18n.js";   // Chat 7 (Desk #778): new words on this card in English + Arabic
import { picturesFor } from "../lib/product-pictures.js";   // 173 (Desk #937): a colour's own pictures, then the product's
import { openPhotoViewer } from "../lib/photo-viewer.js";   // Chat 7: "tap again and it opens big"
import { orderColours, orderPacks, packPhotos } from "../lib/colour-order.js";   // 13 Dec 2026: colour order + a photo per pack
import { cutoutOf, packCutouts } from "../lib/colour-order.js";   // 13 Dec 2026, 00:40: colours as see-through cut-outs
/** Sum of this product's qty already in the cart, across every colour/
 * size -- the "aggregated across colorways" basis for both tiered pricing
 * and product-level MOQ (Batch 6).
 *
 * BATCH 5 CORRECTION. This used to filter on `l.variantId`, which a PACK line
 * does not have (it carries `components`), so every pack in the cart counted
 * as zero pieces. A buyer with ten 12-piece packs of one product -- 120 pieces
 * -- was treated as having ordered none of it, so the quantity break they had
 * earned was never offered and the product-MOQ warning fired on a cart that
 * already met it. v2_submit_order has always counted those pieces, so the
 * invoice quietly disagreed with the screen.
 *
 * It now goes through aggregateQtyByProduct(), the same expansion the pricing
 * engine and checks/check_line_pricing.mjs use, so there is one answer to
 * "how many of this product is in the cart" rather than three. */
function cartQtyForProduct(wid, product) {
  const agg = aggregateQtyByProduct(cart.get(wid));
  const own = agg.get(product.id) || 0;
  if (own) return own;
  // Fallback for lines written before pack lines recorded their productId:
  // match by the variant ids we know belong to this product.
  const variantIds = new Set(product.variants.map((v) => v.id));
  return cart.get(wid).reduce((sum, l) => {
    if (l.isPack) return sum + (l.components || []).filter((c) => variantIds.has(c.variantId)).reduce((s2, c) => s2 + c.qtyPerPack * l.packQty, 0);
    return sum + (variantIds.has(l.variantId) ? l.qty : 0);
  }, 0);
}

/** How many pieces one press of "+" adds. Per product, never a wholesaler-wide
 *  default (Hadi, 20 Aug 2026: "they decide the base unit per product").
 *  1 means the product is sold by the single piece. */
function baseUnitOf(product) {
  const n = Number(product.baseUnit || 1);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 1;
}

export function renderProductCard({ product, wid, locationId, currency, tiers = [], overridesByVariant = new Map(), isReorder = false, packs = [], onCartChange,
  // Migration 053. discountPct is the WHOLE percentage the server will apply
  // (catalog + customer, per the catalog's mode). customerPct is the part of
  // it the buyer is allowed to see: the catalog's own share is silent by
  // design, so only the customer's share may appear as a struck-through
  // "before" price. Both default to 0, so a screen that has not been taught
  // about discounts prices exactly as it did before.
  discountPct = 0, customerPct = 0,
  // Migration 145: live offers by product id. Optional; without it the card
  // prices and reads exactly as before.
  offersByProduct = null,
  // Pinned to the top of this catalog. The card SAYS SO rather than relying on
  // the reader remembering that everything above a header is special -- by the
  // time you have scrolled past six of them the header is off screen and the
  // grouping has stopped meaning anything.
  highlighted = false }) {
  // 13 Dec 2026 (Desk #778, Hadi: "this is the first colour, this is the second colour, this is the third"):
  // colours and packs follow the wholesaler's own order, not the database's (js/lib/colour-order.js).
  product = orderColours(product);
  packs = orderPacks(product, packs);
  const el = document.createElement("div");
  el.className = "card product-card";
  // The billboard's button scrolls to a specific product, so a card has to be
  // findable by id. Without this the button lands on nothing, which is the
  // failure a poster with a call to action can least afford.
  el.dataset.productId = product.id;
  if (highlighted) el.classList.add("product-card-highlighted");
  el.style.cssText = "padding:16px;display:flex;flex-direction:column;gap:10px;";

  let selectedColor = product.colors[0]?.name || null;

  // ---------------------------------------------------------------------
  // THE PHOTO. Batch 5.
  //
  // This card has rendered no <img> at all since it was written. catalog.js
  // has been fetching image_url and images on every variant of every request
  // the whole time and discarding them one line later; the only thing that
  // ever touched a product photo was the 360 viewer's modal, which a buyer has
  // to know to press. On production the one wholesaler with real photography
  // has a photo on all 46 of their variants -- and their buyers saw a wall of
  // text. It was the oldest open item in the project.
  //
  // Three rules, in order of how badly each is usually got wrong:
  //
  //  1. It follows the swatch. Photography is per colour, so selecting Blue
  //     and being shown the red one is worse than showing nothing.
  //  2. The box never changes size. A fixed 4:5 frame reserved before the
  //     image loads means the card does not jump under the reader's thumb
  //     when a photo arrives -- the layout shift that makes people tap the
  //     wrong product.
  //  3. Absent and broken look the same, and both look deliberate. A dead
  //     storage URL falls back to the same honest placeholder as no photo at
  //     all, never a broken-image icon.
  // ---------------------------------------------------------------------
  const photo = document.createElement("div");
  photo.className = "pc-photo";
  photo.style.cssText = "position:relative;aspect-ratio:4/5;width:100%;border-radius:10px;overflow:hidden;background:var(--surface-2,rgba(0,0,0,.04));display:flex;align-items:center;justify-content:center;";
  el.appendChild(photo);

  function photosFor(color) {
    const byColor = product.imagesByColor;
    const own = byColor && typeof byColor.get === "function" ? byColor.get(color) : null;
    if (own && own.length) return own;
    // CR-0004, 25 Aug 2026. This used to fall back to product.primaryImage --
    // "a partly-photographed range still shows a picture rather than a gap".
    //
    // That was harmless only for as long as every colour of a product carried
    // an identical gallery, which is what both save paths did until today. Now
    // that a colour can genuinely have its own photography, the same line
    // becomes the bug that shows a buyer the BLACK jean while they are
    // ordering the BROWN one -- a wrong picture read as fact, which is worse
    // than an honest empty frame.
    //
    // Hadi, 25 Aug: "if it's not available, then it's not available from my
    // client's side."
    //
    // Returning [] hands the caller renderPlaceholder(), which says "No photo
    // yet" tinted in this colour's own hex. The colour stays fully orderable:
    // a missing photograph must never quietly remove stock from sale.
    // Logged in REMOVALS-APPROVED.md.
    return [];
  }

  function renderPlaceholder() {
    const hex = product.colors.find((c) => c.name === selectedColor)?.hex || "#c9d3cd";
    photo.innerHTML = "";
    const ph = document.createElement("div");
    ph.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:linear-gradient(160deg, ${hex}22, ${hex}0a);`;
    // Says what it is instead of pretending. A grey box with no words reads as
    // a failure; "No photo yet" reads as a fact about this product.
    ph.innerHTML = `<div style="font-size:26px;opacity:.5;">🧵</div><div style="font-size:11px;color:var(--text-tertiary);">No photo yet</div>`;
    photo.appendChild(ph);
  }

  // 173 (17 Dec 2026, Desk #937): the big picture, and the other pictures of this colour and of the item itself small
  // underneath it. Tap a small one to see it big; tap the big one for full screen. Close-ups belong to the item, so
  // they show for every colour — unless the wholesaler hid them from the small row; full screen always has them all.
  let shownUrl = null;
  function renderPhoto() {
    const own = photosFor(selectedColor);
    const small = picturesFor(product, selectedColor, { small: true });
    const all = picturesFor(product, selectedColor);
    if (!small.includes(shownUrl) || !own.length) shownUrl = own[0] || null;
    if (!own.length) renderPlaceholder(); else photo.innerHTML = "";
    if (shownUrl) {
      const img = document.createElement("img");
      // setAttribute, not the IDL properties: jsdom does not implement
      // HTMLImageElement.loading/decoding, so assigning the property leaves no
      // attribute for checks/check_buyer_product_card.mjs to see -- and a
      // lazy-loading promise nothing can verify is a promise that quietly stops
      // being true. The attribute form behaves identically in every browser.
      img.setAttribute("loading", "lazy");
      img.setAttribute("decoding", "async");
      img.alt = `${product.name}${selectedColor ? ` in ${selectedColor}` : ""}`;
      img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in;";
      // A storage object can be deleted, made private, or simply 404. Whatever
      // the reason, the reader gets the placeholder, not a torn-page icon.
      img.addEventListener("error", renderPlaceholder, { once: true });
      img.src = shownUrl;
      img.addEventListener("click", () => openPhotoViewer(all, { label: product.name, start: Math.max(0, all.indexOf(shownUrl)) }));
      photo.appendChild(img);
    }
    if (small.length > 1 || (!own.length && small.length)) {
      const row = document.createElement("div");
      row.className = "pc-thumbs";
      row.setAttribute("data-testid", "pc-thumbs");
      row.style.cssText = "position:absolute;inset-inline:8px;bottom:8px;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;";
      small.forEach((u, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", `Photo ${i + 1} of ${small.length}`);
        b.setAttribute("aria-pressed", String(u === shownUrl));
        b.style.cssText = `flex:0 0 auto;width:44px;height:54px;padding:0;border-radius:8px;overflow:hidden;cursor:pointer;background:#fff;border:2px solid ${u === shownUrl ? "#111" : "rgba(255,255,255,.9)"};box-shadow:0 1px 4px rgba(0,0,0,.18);`;
        const im = document.createElement("img");
        im.setAttribute("loading", "lazy");
        im.alt = "";
        im.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
        im.addEventListener("error", () => b.remove(), { once: true });
        im.src = u;
        b.appendChild(im);
        b.addEventListener("click", () => { if (!own.length) { openPhotoViewer(all, { label: product.name, start: Math.max(0, all.indexOf(u)) }); return; } shownUrl = u; renderPhoto(); });
        row.appendChild(b);
      });
      photo.appendChild(row);
    }
  }

  const badges = [];
  if (product.isNew) badges.push('<span class="badge badge-info">New</span>');
  if (product.outOfStock) badges.push('<span class="badge badge-danger">Out of stock</span>');
  else if (product.lowStock) badges.push('<span class="badge badge-warning">Low stock</span>');
  const moqReq = isReorder && product.moqReorderQty != null ? product.moqReorderQty : product.moqQty;
  if (moqReq > 1) badges.push(`<span class="badge badge-neutral">Min ${moqReq}${isReorder ? " (reorder)" : ""}</span>`);

  const baseUnit = baseUnitOf(product);
  const tiersByProductLocal = new Map([[product.id, tiers]]);

  /**
   * THE PRICE ON THE CARD. Batch 5.
   *
   * Hadi, 20 Aug 2026: "The price they will read in the thumbnail is going to
   * be the per unit price."
   *
   * It used to be product.minPrice/maxPrice, which is the raw list price off
   * the variant rows -- no negotiated price, no quantity break, no catalog
   * discount. So a buyer shopping a 25%-off catalog read the full price on
   * every card and only found the real one after adding to the cart. This runs
   * each variant through the same effectivePrice() the cart and the server
   * use, at the quantity already in the cart, so the number on the card is the
   * number they will pay for the next piece they add.
   */
  function unitPriceRange() {
    const aggQty = cartQtyForProduct(wid, product);
    const prices = product.variants
      .filter((v) => v.price > 0)
      .map((v) => effectivePrice({
        basePrice: v.price, productId: product.id, variantId: v.id,
        aggregateQty: aggQty, tiersByProduct: tiersByProductLocal, overridesByVariant,
        discountPct, customerPct,
        offersByProduct,
      }));
    if (!prices.length) return null;
    const lo = Math.min(...prices.map((p) => p.price));
    const hi = Math.max(...prices.map((p) => p.price));
    const listLo = Math.min(...prices.map((p) => p.listPrice));
    const listHi = Math.max(...prices.map((p) => p.listPrice));
    return { lo, hi, listLo, listHi, cut: listLo > lo || listHi > hi };
  }

  const header = document.createElement("div");

  function renderHeader() {
    const r = unitPriceRange();
    const shown = !r ? "—" : r.lo === r.hi ? money(r.lo, currency) : `${money(r.lo, currency)} – ${money(r.hi, currency)}`;
    const was = r && r.cut
      ? ` <s class="pc-was" style="color:var(--text-tertiary);font-weight:400;">${r.listLo === r.listHi ? money(r.listLo, currency) : `${money(r.listLo, currency)} – ${money(r.listHi, currency)}`}</s>`
      : "";
    // Migration 145: a live offer is the one discount a buyer is MEANT to see
    // before adding anything -- so it is a badge on the card, with its last day.
    const offer = offersByProduct?.get(product.id);
    const offerBadge = offer && offer.pct > 0
      ? `<span class="badge pc-offer-badge">Offer −${Number.isInteger(offer.pct) ? offer.pct : offer.pct.toFixed(1)}%${offer.endsOn ? ` · ends ${formatOfferDay(offer.endsOn)}` : ""}</span>`
      : "";
    header.innerHTML = `
      ${offerBadge ? `<div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;">${offerBadge}</div>` : ""}
      <div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;">${badges.join("")}</div>
      <h4 style="margin-bottom:2px;">${esc(product.name)}</h4>
      <div style="color:var(--text-secondary);font-size:13px;display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;">
        <span><strong style="color:var(--text-primary);">${shown}</strong> <span style="font-size:11px;">per piece</span></span>${was}
        ${baseUnit > 1 ? `<span class="badge badge-neutral pc-multiplier" title="One unit of this product is ${baseUnit} pieces. Each + adds ${baseUnit}, and the total is the piece price times the pieces.">×${baseUnit}</span>` : ""}
      </div>
      ${baseUnit > 1 ? `<div style="font-size:11px;color:var(--text-tertiary);margin-top:2px;">Sold in units of ${baseUnit} — one unit is ${baseUnit} pieces.</div>` : ""}
      ${product.moqPerColour ? `<div style="font-size:11px;color:var(--text-tertiary);margin-top:2px;">At least ${product.moqPerColour} pieces of each colour you pick.</div>` : ""}
      ${tiers.length ? `<div style="font-size:11px;color:var(--accent-600,#2f6b4f);margin-top:2px;">${tiers.map((t) => `${t.minQty}+ pieces: ${money(t.unitPrice, currency)} each`).join(" · ")}</div>` : ""}
    `;
  }
  renderHeader();
  el.appendChild(header);

  // Chat 7 (Desk #778, migration 147) -- "what the fabric is made of"
  // (voice note 163, 00:50). Chat 4 lets the wholesaler type it; this is the
  // buyer reading it. Shown only when there is one: an empty "Fabric:" line is
  // a question the screen asks and cannot answer.
  if (product.material) {
    const fabric = document.createElement("div");
    fabric.className = "pc-fabric";
    fabric.innerHTML = `<span class="pc-fabric-k">${esc(t("Fabric"))}</span> <span class="pc-fabric-v">${esc(product.material)}</span>`;
    el.appendChild(fabric);
  }

  const swatchBar = document.createElement("div");
  swatchBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
  const swatchRow = document.createElement("div");
  swatchRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  // Hook for the touch-target rules in css/mobile.css. Added rather than
  // folded into the line above, so this file gains lines and never loses any.
  swatchRow.className = "swatch-row";
  swatchBar.appendChild(swatchRow);

  // Batch 13: "360°" hologram viewer button -- opens the 3-tier viewer
  // (real drag-rotate / tilt+sheen / placeholder) for whichever colour is
  // currently selected. Always rendered (even for a 0-photo variant) so
  // the feature is honest and discoverable rather than hidden until real
  // photography exists -- see js/lib/animations/product-hologram.js.
  const hologramBtn = document.createElement("button");
  hologramBtn.type = "button";
  hologramBtn.className = "btn btn-ghost btn-sm";
  hologramBtn.title = "360° view";
  hologramBtn.setAttribute("aria-label", "Open 360-degree product view");
  hologramBtn.textContent = "360°";
  hologramBtn.addEventListener("click", () => {
    const variantsForColor = product.variants.filter((v) => v.color === selectedColor);
    const source = variantsForColor[0] || product.variants[0];
    openHologramModal({
      images: source?.images || [],
      colorHex: source?.colorHex,
      productName: product.name,
    });
  });
  swatchBar.appendChild(hologramBtn);
  el.appendChild(swatchBar);

  // Chat 7: one line under the colours naming the picked one, and saying the
  // second tap opens it big -- a gesture nobody guesses unless told once.
  const swatchHint = document.createElement("div");
  swatchHint.className = "pc-swatch-hint";
  el.appendChild(swatchHint);

  // How is this product sold? 'open' means pick any quantity of any size.
  // Anything else means it is sold as a fixed bundle, and the per-size
  // stepper must NOT be offered -- the server rejects loose lines for those
  // products (migrations 029, 030), so showing the stepper would let a buyer
  // build an order that cannot be submitted.
  const sellingModel = product.sellingModel || "open";
  const isBundleOnly = sellingModel !== "open";

  const sizeRow = document.createElement("div");
  sizeRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;";
  // The sheet is mounted into this slot further down, once it is built. The
  // slot is appended HERE so the sheet keeps the exact position in the card
  // that the old size row held -- above the pack section and the footer.
  if (!isBundleOnly) el.appendChild(sizeRow);

  // Say plainly how this product is sold, so the absence of a size stepper
  // reads as a rule rather than a missing feature.
  if (isBundleOnly) {
    const note = document.createElement("div");
    note.style.cssText = "font-size:12px;color:var(--text-secondary);background:var(--surface-2,rgba(0,0,0,.03));border-radius:6px;padding:6px 8px;";
    note.textContent = {
      series:  "Sold as a full series — every colour and size together.",
      prepack: "Sold in fixed cartons. Choose a colour and how many cartons.",
      ratio:   "Sold in ratio packs — the wholesaler sets the size mix. Choose a colour and how many packs.",
    }[sellingModel] || "Sold as a fixed bundle.";
    el.appendChild(note);
  }

  const footer = document.createElement("div");
  footer.style.cssText = "margin-top:auto;display:flex;justify-content:flex-end;";
  el.appendChild(footer);

  // Batch 7: prepack/ratio-pack -- one-click, chat-orderable bundle units
  // ("2x Boutique Pack – Style ABC, Blue"). Shown for every pack defined
  // on this product regardless of the colour swatch currently selected
  // above (a pack is its own fixed bundle, not a variant of the open-mix
  // selector).
  //
  // CHANGED 15 Aug 2026: the open per-size stepper is NO LONGER an always-on
  // fallback. For a series/prepack/ratio product it is hidden entirely,
  // because the server now refuses loose lines for those products. Offering
  // a control whose result the server rejects is worse than offering none.
  // For an open-stock product nothing changes.
  if (isBundleOnly && !packs.length) {
    const warn = document.createElement("div");
    warn.style.cssText = "font-size:12px;color:var(--danger,#b42318);margin-top:8px;";
    warn.textContent = "This product has no bundles set up yet, so it cannot be ordered. Ask the wholesaler to add one.";
    el.appendChild(warn);
  }

  if (packs.length) {
    const packSection = document.createElement("div");
    packSection.style.cssText = "border-top:1px solid var(--border-subtle);margin-top:8px;padding-top:8px;display:flex;flex-direction:column;gap:8px;";
    packs.forEach((pack) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:8px;font-size:12px;";
      // AGGREGATED BY SIZE, not one entry per component row.        1 Sep 2026
      // A ratio pack has one component per size and read correctly either way.
      // A SERIES pack has one component per colour x size -- C-117 has 24 over
      // 6 sizes -- and the colour is not in the label, so the old row-order
      // map printed "1x39/1x40/1x39/1x38/..." and looked like a catalogue that
      // had entered every size four times. See js/lib/pack-breakdown.js and
      // checks/check_pack_breakdown.mjs (44 assertions, the sum is asserted
      // preserved on every one).
      const breakdown = packBreakdown(pack.components).text;
      const info = document.createElement("div");
      info.style.cssText = "flex:1;min-width:0;";
      row.appendChild(info);
      // 13 Dec 2026 (Desk #778, Hadi: "The colours are written again, they're not shown. I want each colour ... as its
      // own image."): every pack row carries its colour's photo — or, for a pack of several colours, a small mosaic of
      // them — beside its name. A pack whose colours have no photo stays as it was.
      row.classList.add("pc-pack-row");
      row.dataset.packColour = pack.color || "";
      const packPics = packPhotos(product, pack);
      if (packPics.length) {
        const head = document.createElement("div");
        head.className = "pc-pack-head";
        head.style.cssText = "display:flex;gap:10px;align-items:center;flex-basis:100%;min-width:0;";
        const pic = document.createElement("button");
        pic.type = "button";
        pic.className = `pc-pack-pic${packPics.length > 1 ? " is-mosaic" : ""}`;
        pic.setAttribute("aria-label", pack.color ? t("See {colour} big", { colour: pack.color }) : t("See the colours big"));
        pic.style.cssText = `flex:none;width:64px;height:80px;border-radius:10px;overflow:hidden;padding:0;border:1px solid var(--border-subtle,#e5e5e5);background:#f4f2ee;display:grid;cursor:zoom-in;${packPics.length > 1 ? "grid-template-columns:1fr 1fr;gap:1px;" : ""}`;
        pic.innerHTML = packPics.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;">`).join("");
        // 13 Dec 2026, 00:40 (Hadi's Moow video): where the colours have cut-outs, the pack shows the garment itself on
        // a see-through background instead of the photo. A tap still opens the real photos big.
        const packCuts = packCutouts(product, pack);
        if (packCuts.length) {
          pic.classList.add("is-cut");
          pic.innerHTML = packCuts.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block;">`).join("");
        }
        pic.addEventListener("click", () => openPhotoViewer(packPics, { label: pack.color || pack.name || "" }));
        row.insertBefore(head, info);
        head.appendChild(pic);
        head.appendChild(info);
      }

      // ---- THE PACK ROW HAS TO WRAP.                        1 Sep 2026 ----
      // Measured on the live Loom & Ash catalogue, card 308px wide:
      //
      //     row      274px, nowrap
      //     − 0 +    123px  +  "Add pack" 84px  +  4 gaps 32px  =  239px
      //     info      35px          <-- what is left
      //
      // At 35px the pack's name and size run wrap to ONE WORD PER LINE, and a
      // row that should be 32px tall renders at 276px. A product with three
      // packs became a column of vertical text taller than the photo above it.
      //
      // `flex:1;min-width:0` above is what ALLOWS this: it lets the label
      // shrink below its content rather than push the buttons out of the card.
      // That is right — the buttons must never be pushed off — but it needs a
      // partner rule saying where the label goes instead, and there wasn't one.
      //
      // So the row wraps and the label claims a whole line of its own. The
      // controls keep their intrinsic widths and sit underneath. Nothing is
      // hidden, nothing truncates, and the row is the height of two lines
      // rather than of nine words stacked vertically.
      //
      // Set as properties rather than by editing the cssText above, so this
      // adds lines and deletes none (checks/check_no_feature_loss.sh).
      row.style.flexWrap = "wrap";
      row.style.rowGap = "6px";
      info.style.flexBasis = "100%";

      /**
       * What this many of this pack actually costs.
       *
       * BEFORE BATCH 5 this line read `money(pack.price)/pack` -- the pack's
       * own price field, with no quantity break, no negotiated price and no
       * catalog discount applied, and with its pieces counted as zero toward
       * the aggregate that decides the break. v2_submit_order applies all
       * three to every component line. Proven against production on 21 Aug
       * 2026: the same 12-piece pack in a 25%-off catalog is charged 72.00
       * while this card displayed 96.00 (checks/check_line_pricing.sql).
       *
       * It now goes through the same priceLine() the cart and the gate use, at
       * the aggregate quantity including whatever is already in the cart, so
       * the pack quotes the same number the invoice will.
       */
      function pricePack(n) {
        const line = {
          isPack: true, packId: pack.id, packLineId: "preview", productId: product.id,
          packQty: Math.max(n, 1), unitCount: pack.unitCount,
          components: pack.components,
        };
        const inCart = cartQtyForProduct(wid, product);
        return priceLine(line, {
          productId: product.id,
          aggregateQty: inCart + pack.unitCount * Math.max(n, 1),
          basePriceFor: (vid) => product.variants.find((v) => v.id === vid)?.price || 0,
          tiersByProduct: tiersByProductLocal, overridesByVariant, discountPct, customerPct,
          offersByProduct,
        });
      }

      function renderPackInfo() {
        const n = parseInt(packQtyInput.value, 10) || 0;
        const one = pricePack(1);
        const many = pricePack(n || 1);
        // Per PIECE, then the multiplier, then the total -- the order Hadi
        // asked for. The pack's own flat price, if the wholesaler set one, is
        // deliberately not shown: it is not what anyone is charged (D4).
        const perPiece = `${money(one.unitPrice, currency)}${one.isBlended ? " avg" : ""} per piece`;
        info.innerHTML = `
          <div style="font-weight:600;">${esc(pack.name)}${pack.color ? ` — ${esc(pack.color)}` : ""}</div>
          <div style="color:var(--text-tertiary);"><span style="opacity:.72;">Packing content</span> ${esc(breakdown)}</div>
          <div style="margin-top:2px;">
            <strong>${perPiece}</strong>
            <span class="badge badge-neutral pc-multiplier" title="One pack is ${pack.unitCount} pieces.">×${pack.unitCount}</span>
            ${n > 0 ? `<span style="color:var(--text-secondary);">= ${money(many.lineTotal, currency)} for ${pack.unitCount * n} pieces</span>` : ""}
          </div>
        `;
      }

      const packQtyInput = document.createElement("input");
      packQtyInput.type = "number"; packQtyInput.className = "input"; packQtyInput.min = "0"; packQtyInput.value = "0";
      packQtyInput.style.width = "56px";
      // Chat 7 (voice note 163, 09:46 -- "Add series" instead of going in and
      // building it): the box starts at ONE, so a single tap adds one series /
      // one pack. 0 is still typeable; the check below still refuses it.
      packQtyInput.value = "1";
      packQtyInput.setAttribute("aria-label", `How many of ${pack.name}`);
      packQtyInput.addEventListener("input", renderPackInfo);

      // Batch 5 follow-up. The plan sketched this row as
      //     [ − ]   1 pack   [ + ]         = $54.00
      // and it shipped with a bare number field. The open-stock stepper got
      // real buttons and this did not, which left the two ways of buying
      // behaving differently for no reason a buyer could see -- and left the
      // pack row without a 44px tap target on a phone.
      function stepPack(delta) {
        const now = parseInt(packQtyInput.value, 10) || 0;
        packQtyInput.value = String(Math.max(0, now + delta));
        renderPackInfo();
      }
      const packMinus = document.createElement("button");
      packMinus.type = "button";
      packMinus.className = "btn btn-secondary btn-sm pc-step pc-step-pack";
      packMinus.textContent = "−";
      packMinus.setAttribute("aria-label", `One less ${pack.name}`);
      packMinus.addEventListener("click", () => stepPack(-1));
      const packPlus = document.createElement("button");
      packPlus.type = "button";
      packPlus.className = "btn btn-secondary btn-sm pc-step pc-step-pack";
      packPlus.textContent = "+";
      packPlus.setAttribute("aria-label", `One more ${pack.name}`);
      packPlus.addEventListener("click", () => stepPack(1));
      const addPackBtn = document.createElement("button");
      addPackBtn.className = "btn btn-primary btn-sm";
      addPackBtn.textContent = "Add pack";
      // Chat 7: a series is called a series, in both languages.
      if (sellingModel === "series") addPackBtn.textContent = t("Add series");
      else addPackBtn.textContent = t("Add pack");
      addPackBtn.addEventListener("click", async () => {
        const n = parseInt(packQtyInput.value, 10) || 0;
        if (n <= 0) { toast("Enter how many packs", { type: "danger" }); return; }
        addPackBtn.disabled = true;
        // productId is passed so the line can be counted toward this product's
        // quantity break -- see cart.addPack and cartQtyForProduct above.
        const result = await cart.addPack(wid, pack, n, locationId, undefined, { productId: product.id });
        addPackBtn.disabled = false;
        if (!result.ok) {
          toast(result.sku ? `Not enough stock for ${result.sku} in this pack` : "Could not add pack — insufficient stock", { type: "danger" });
          return;
        }
        const priced = pricePack(n);
        toast(`${n}× ${pack.name} added — ${pack.unitCount * n} pieces, ${money(priced.lineTotal, currency)}`, { type: "success" });
        packQtyInput.value = "0";
        packQtyInput.value = "1";   // Chat 7: ready for the next one-tap add
        renderPackInfo();
        // The header price can change once a pack pushes the cart over a
        // quantity break, so it is repainted rather than left stale -- and so
        // can the running total, since a pack's pieces belong to this product.
        renderHeader();
        renderTotals();
        if (onCartChange) onCartChange();
      });
      renderPackInfo();
      row.appendChild(packMinus);
      row.appendChild(packQtyInput);
      row.appendChild(packPlus);
      row.appendChild(addPackBtn);
      packSection.appendChild(row);
    });
    el.appendChild(packSection);
  }

  function variantFor(color, size) {
    return product.variants.find((v) => v.color === color && v.size === size);
  }

  function renderSwatches() {
    swatchRow.innerHTML = "";
    product.colors.forEach((c) => {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.title = c.name;
      // Same reason: a stable hook so CSS can expand the tap area on touch
      // without fighting the inline width/height below.
      sw.className = "color-swatch";
      const active = c.name === selectedColor;
      sw.style.cssText = `width:26px;height:26px;border-radius:50%;background:${c.hex};cursor:pointer;border:2px solid ${active ? "var(--accent-500)" : "transparent"};box-shadow:0 0 0 1px var(--border-default);`;
      sw.addEventListener("click", () => {
        selectedColor = c.name;
        renderSwatches();
        renderSizes();
        // Rule 1 of the photo block above: the picture follows the swatch.
        renderPhoto();
      });
      decorateSwatch(sw, c, active);   // Chat 7: the colour as a photo of the item
      swatchRow.appendChild(sw);
    });
  }

  // ===========================================================================
  // COLOURS AS PHOTOS                                   Chat 7, Desk #778, 12 Dec
  // ===========================================================================
  // Hadi, voice note 163 (04:51-05:10): "a small photo of the item in each
  // colour -- they pick from those; tap the small photo and it opens big."
  // References: ASOS, TikTok Shop, Walmart, Uniqlo (Mobbin).
  //
  // Added ON TOP of the swatch that renderSwatches() already draws, never
  // instead of it: the button, its click, its colour and its title are the
  // same element they always were (checks/check_no_feature_loss.sh). This only
  //   1. puts the colour's own photo inside it (the dot stays as a corner mark,
  //      and is the whole swatch again if there is no photo or it fails),
  //   2. opens the big photo viewer (js/lib/photo-viewer.js) on a SECOND tap of
  //      the colour already picked -- only when that colour has photos, so it
  //      never opens an empty viewer; a dead photo link is dropped, not torn,
  //   3. shows how many pieces of that colour are already in the cart.
  function piecesOfColour(name) {
    return linesForProduct().reduce((n, l) => {
      if (!l.isPack) return n + ((l.color || null) === name ? Number(l.qty) || 0 : 0);
      return n + (l.components || []).reduce((m, c) =>
        m + (((c.color || l.packColor || null) === name) ? (Number(c.qtyPerPack) || 0) * (Number(l.packQty) || 0) : 0), 0);
    }, 0);
  }

  function paintSwatchCount(sw, name) {
    const n = piecesOfColour(name);
    let badge = sw.querySelector(".pc-swatch-count");
    if (!n) { if (badge) badge.remove(); return; }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "pc-swatch-count";
      sw.appendChild(badge);
    }
    badge.textContent = String(n);
    badge.title = t("{n} in your cart", { n });
  }

  function refreshSwatchCounts() {
    swatchRow.querySelectorAll("[data-colour]").forEach((sw) => paintSwatchCount(sw, sw.dataset.colour));
  }

  function decorateSwatch(sw, c, active) {
    sw.dataset.colour = c.name;
    sw.setAttribute("aria-pressed", active ? "true" : "false");
    const pics = photosFor(c.name);
    if (pics.length) {
      sw.classList.add("pc-swatch-photo");
      const img = document.createElement("img");
      img.className = "pc-swatch-img";
      img.alt = "";
      img.setAttribute("loading", "lazy");
      img.setAttribute("decoding", "async");
      img.src = pics[0];
      // 13 Dec 2026, 00:40: the colour's see-through cut-out, where it has one, instead of the photo.
      const cutUrl = cutoutOf(product, c.name);
      if (cutUrl) { img.src = cutUrl; sw.classList.add("pc-swatch-cut"); }
      // A dead photo turns the tile back into the plain colour dot it was.
      img.addEventListener("error", () => {
        img.remove();
        sw.classList.remove("pc-swatch-photo");
        sw.querySelector(".pc-swatch-dot")?.remove();
      }, { once: true });
      sw.appendChild(img);
      const dot = document.createElement("span");
      dot.className = "pc-swatch-dot";
      dot.style.background = c.hex || "#c9d3cd";
      sw.appendChild(dot);
    }
    paintSwatchCount(sw, c.name);
    if (active) {
      swatchHint.innerHTML = `<strong>${esc(c.name || "")}</strong>${pics.length ? ` <span>· ${esc(t("tap again to see it big"))}</span>` : ""}`;
      sw.setAttribute("aria-label", pics.length ? t("{colour} — tap again to see it big", { colour: c.name }) : (c.name || ""));
      if (pics.length) {
        sw.addEventListener("click", () => {
          openPhotoViewer(photosFor(c.name), { label: `${product.name} — ${c.name}` });
        });
      }
    } else {
      sw.setAttribute("aria-label", c.name || "");
    }
  }

  // ===========================================================================
  // THE ORDER SHEET                                          (CV-01, 25 Aug)
  // ===========================================================================
  // Hadi, 25 Aug 2026, choosing between two rebuilds of the buyer screen:
  //   "the matrix style ... the colors in a table vertically and the sizes in
  //    the table horizontally."
  //
  // WHAT THIS REPLACES, and why the old shape was wrong.
  //
  // Before today a buyer picked ONE colour, then ONE size, and a stepper
  // appeared. Everything about the order except the cell you were standing on
  // was invisible. On a four-colour product that is sixteen separate visits to
  // find out what you had ordered, and the size labels were reprinted under
  // every colour so nothing lined up into a column the eye could follow.
  //
  // The sheet answers the question a wholesale buyer actually asks -- "what
  // have I taken, and in what spread" -- because the numbers now sit in
  // columns. Forty 32s against twelve 36s is visible without adding anything
  // up. That is also why the per-size totals along the bottom exist.
  //
  // THE ONE CONTROL. Cells are not steppers. A cell wide enough to hold
  // "- 12 +" is a cell too wide for eight sizes on a phone, and a row of
  // sixty-four tiny buttons is the wall CR-0001 has just finished deleting
  // from the wholesaler's side. So a cell is a NUMBER you tap to aim at, and
  // one large control at the foot -- which never moves, so the thumb never
  // hunts -- changes whichever cell is aimed at.
  //
  // WHAT IS DELIBERATELY UNCHANGED: the control still commits explicitly.
  // Every quantity change releases and re-reserves stock server-side
  // (cart.js), so a sheet that wrote on every press would fire two round trips
  // per tap. Auto-commit needs a debounce and a rollback path, and that is its
  // own change with its own gate -- not something to smuggle in behind a
  // layout rewrite.
  // ===========================================================================
  function cellQty(variant) {
    const line = cart.get(wid).find((l) => l.variantId === variant.id);
    return line ? line.qty : 0;
  }

  let aimed = null;                 // the variant the foot control is pointing at
  const sheet = document.createElement("div");
  sheet.className = "os-sheet";
  const sheetScroll = document.createElement("div");
  sheetScroll.className = "os-sheet-scroll";
  const grid = document.createElement("table");
  grid.className = "bs-grid";
  sheetScroll.appendChild(grid);
  sheet.appendChild(sheetScroll);
  // ------------------------------------------------------------- GAP-2 ----
  // THE RUNNING TOTAL.                                          28 Aug 2026
  //
  // The approved mockup keeps a live line under the colours -- "48 pieces
  // (4 x 12) = $456.00" -- that moves on every press. What shipped gave piece
  // counts in the sheet's footer and money for ONLY the one cell the foot
  // control was aimed at, so a buyer filling sixteen cells watched a number
  // climb that was not money and did not learn the cost of the product until
  // they left the catalogue for the cart.
  //
  // It sits between the grid and the control, which is where the mockup puts
  // it and the only place it is readable without moving the thumb.
  const totalLine = document.createElement("div");
  totalLine.className = "os-total";
  sheet.appendChild(totalLine);

  // ---------------------------------------------------------------------
  // THE CONTROL MOVED OFF THE FOOT AND ONTO THE ROW.       29 Aug 2026
  // ---------------------------------------------------------------------
  // Hadi, 28 Aug, on choosing the matrix as the ordering screen: "I don't
  // like the idea that when they click, the number change appears at the
  // bottom, because there's a very high chance that it might not be seen."
  //
  // He is right, and the reason is worse than "might not be seen". On a
  // six-colour product the foot of the sheet sits roughly 250-300px below
  // the cell being tapped, with the running total in between. On a phone
  // that is frequently BELOW THE FOLD -- so the buyer taps a number,
  // nothing visibly happens, and the honest conclusion to draw is that the
  // app is broken. The original reasoning for a control that "never moves,
  // so the thumb never hunts" was sound about the THUMB and wrong about
  // the EYE: a control the eye cannot find is not found by the thumb either.
  //
  // So the pad is now inserted INTO the grid, as a full-width row directly
  // beneath the colour being edited. It is created here and mounted by
  // renderSizes() into the aimed row's own edit row; when nothing is aimed
  // it is not in the document at all, and a single quiet line takes its
  // place. Same element, same class names, same behaviour -- only its
  // position in the document changes, which is why the 64 assertions on
  // this component keep passing.
  const pad = document.createElement("div");
  pad.className = "os-pad";

  // Shown only when nothing is aimed. One line, not a bar: a permanent
  // instruction is furniture the eye learns to skip, and then it is not
  // read on the one occasion it matters.
  const hint = document.createElement("div");
  hint.className = "bs-hint";
  hint.textContent = "Tap any number to change it.";
  sheet.appendChild(hint);

  sizeRow.appendChild(sheet);
  // The slot was a flex row of chips; the sheet is a block. Reset it rather
  // than leaving the old layout to squeeze the table.
  sizeRow.style.cssText = "display:block;margin-top:2px;";

  /** Every size this product has, in the order the catalogue gave them --
   *  NOT per colour. A column has to mean the same thing on every row or the
   *  grid stops being a grid. */
  // 31 Aug 2026: sorted, where it used to be "in the order the catalogue gave
  // them". The catalogue gives them in Postgres row order, which is not an
  // order -- on production this printed the columns XL S L XXL M. See
  // js/lib/size-order.js for why the sort has to know four size vocabularies.
  const allSizes = sortSizes([...new Set(product.variants.map((v) => v.size).filter(Boolean))]);

  // -------------------------------------------------------------- GAP-1 ----
  // A PRODUCT THAT HAS NO COLOURS AT ALL.                        28 Aug 2026
  //
  // product.colors is built in js/data/catalog.js by de-duplicating variant
  // colours and filtering out the falsy ones. A product whose variants carry
  // no colour therefore arrives here with colors: [], and every row of this
  // sheet was drawn by iterating that array -- so the grid came out with a
  // header, a footer and NOT ONE ROW. The card still drew its name, its price
  // and its photo frame. It looked finished. There was simply nothing to press,
  // and no error anywhere to say so.
  //
  // The approved buyer mockup (24 Aug) names this as one of its three fixes:
  // "the last product genuinely has no colours, so it shows none -- colours
  // appear only when a product has them."
  //
  // So the sheet now draws ONE row for such a product and drops the colour
  // column with it. Not a blank column headed "Colour" -- a blank column reads
  // as data that failed to load, which is the exact confusion an honest empty
  // state exists to prevent.
  const hasColours = product.colors.length > 0;
  const sheetRows = hasColours ? product.colors : [{ name: null, hex: null }];

  function variantAt(colour, size) {
    // Normalised on both sides. A colourless variant may carry null, undefined
    // or "" depending on which import wrote it, and `undefined === null` is
    // false -- which would leave the single row empty for the exact products
    // this block exists to rescue.
    const want = colour || null;
    return product.variants.find((v) => (v.color || null) === want && v.size === size);
  }

  /** Every cart line that belongs to THIS product, loose or packed.
   *  Mirrors cartQtyForProduct's two ways of recognising one, including the
   *  fallback for pack lines written before they recorded a productId. */
  function linesForProduct() {
    const variantIds = new Set(product.variants.map((v) => v.id));
    return cart.get(wid).filter((l) => {
      if (l.productId === product.id) return true;
      if (l.isPack) return (l.components || []).some((c) => variantIds.has(c.variantId));
      return variantIds.has(l.variantId);
    });
  }

  /** What this product currently costs, in the buyer's order.
   *
   *  Deliberately priceCart() and not a sum of the numbers already on screen.
   *  priceCart's subtotal is the value that has to equal v2_orders.subtotal, so
   *  routing through it is what makes this line agree with the invoice by
   *  construction rather than by coincidence. A hand-rolled multiply is exactly
   *  how the pack row came to display 96.00 on an order the server charged
   *  72.00 for (checks/check_line_pricing.sql, proven on production 21 Aug). */
  function renderTotals() {
    refreshSwatchCounts();   // Chat 7: the "in your cart" count on each colour follows the cart
    const lines = linesForProduct();
    if (!lines.length) {
      totalLine.className = "os-total os-total-idle";
      totalLine.textContent = "Nothing selected yet.";
      return;
    }
    totalLine.className = "os-total";
    const { subtotal } = priceCart(lines, {
      basePriceFor: (vid) => product.variants.find((v) => v.id === vid)?.price || 0,
      tiersByProduct: tiersByProductLocal, overridesByVariant, discountPct, customerPct,
      offersByProduct,
    });
    const pieces = lines.reduce((n, l) => n + (l.isPack
      ? (l.components || []).reduce((s, c) => s + c.qtyPerPack * l.packQty, 0)
      : l.qty), 0);
    // The multiplication is written out only when a base unit makes it mean
    // something. "12 pieces (1 x 12)" earns its space; "12 pieces (12 x 1)"
    // is noise dressed as arithmetic.
    const mult = baseUnit > 1 && pieces % baseUnit === 0
      ? ` <span class="pc-multiplier">(${pieces / baseUnit} × ${baseUnit})</span>` : "";
    totalLine.innerHTML = `<strong>${pieces}</strong> pieces${mult} = <strong>${money(subtotal, currency)}</strong>`;
  }

  function renderSizes() {
    // Name kept. Fifteen-odd call sites and two gates already say renderSizes,
    // and renaming a function to describe its new drawing is how a rename
    // turns into a regression. It draws the sheet now.
    if (isBundleOnly) { sheet.innerHTML = ""; return; }
    grid.innerHTML = "";
    renderTotals();

    const thead = document.createElement("thead");
    thead.innerHTML = `<tr>${hasColours ? '<th class="os-cch">Colour</th>' : ""}${
      allSizes.map((sz) => `<th data-size="${esc(sz)}">${esc(sz)}</th>`).join("")
    }<th class="os-tch">Total</th></tr>`;
    grid.appendChild(thead);

    const tbody = document.createElement("tbody");
    sheetRows.forEach((c) => {
      const tr = document.createElement("tr");
      if (c.name) tr.dataset.colour = c.name;
      // No colours means no colour column, so no row head either -- see the
      // GAP-1 block above.
      if (hasColours) {
        const photo = photosFor(c.name)[0];
        const head = document.createElement("td");
        head.className = "os-cc";
        head.innerHTML = `<div class="os-ccwrap">${
          photo ? `<img src="${esc(photo)}" alt="" class="os-cthumb">`
                : `<span class="os-cdot" style="background:${esc(c.hex)}"></span>`
        }<span class="os-cname">${esc(c.name)}</span></div>`;
        // The thumbnail is the swatch's job too: tapping a colour's picture sets
        // the hero, so the big image follows what the buyer just looked at.
        //
        // GAP-3, 28 Aug 2026: it now also OPENS. The approved mockup says
        // "thumbnails click to expand"; what shipped set the hero and stopped,
        // so the only routes to a big picture were the "+N more" badge and the
        // 360° button -- both at the top of the card, neither where the thumb
        // already is when a buyer is reading down the colour column deciding
        // what to take. The viewer was already built. This was a wire, not a
        // build. The thumbnail only exists when this colour HAS a photograph
        // (a colour without one draws a dot instead), so there is no case where
        // this opens an empty viewer.
        const th = head.querySelector(".os-cthumb");
        if (th) {
          th.setAttribute("role", "button");
          th.setAttribute("tabindex", "0");
          th.setAttribute("aria-label", `See ${c.name} full size`);
          th.style.cursor = "pointer";
          const openColour = () => {
            selectedColor = c.name;
            renderPhoto();
            const source = product.variants.find((v) => (v.color || null) === c.name) || product.variants[0];
            openHologramModal({ images: photosFor(c.name), colorHex: source?.colorHex || c.hex, productName: product.name });
          };
          th.addEventListener("click", openColour);
          th.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openColour(); }
          });
        }
        tr.appendChild(head);
      }

      allSizes.forEach((sz) => {
        const v = variantAt(c.name, sz);
        const td = document.createElement("td");
        td.className = "bs-cell";
        if (!v) {
          // This colour is not made in this size. Blank, and unaimable --
          // never a zero, which would read as "available, none taken".
          td.classList.add("os-none");
          td.textContent = "";
          td.setAttribute("aria-label", c.name ? `${c.name} is not made in size ${sz}` : `Size ${sz} is not made`);
        } else {
          const q = cellQty(v);
          td.textContent = String(q);
          td.dataset.variantId = v.id;
          if (q > 0) td.classList.add("os-has");
          if (v.available <= 0) {
            // Out of stock stays VISIBLE and unaimable. Hiding it would let a
            // buyer think the size does not exist; the server would refuse the
            // line anyway, so offering it is worse than showing it greyed.
            td.classList.add("os-out");
            td.setAttribute("aria-label", c.name ? `${c.name} size ${sz} is out of stock` : `Size ${sz} is out of stock`);
          } else {
            td.setAttribute("role", "button");
            td.setAttribute("tabindex", "0");
            td.setAttribute("aria-label", `${c.name ? `${c.name}, ` : ""}size ${sz}, ${q} pieces. Tap to change.`);
            const aim = () => { aimed = v; selectedColor = c.name; renderSizes(); renderPhoto(); };
            td.addEventListener("click", aim);
            td.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); aim(); } });
          }
          if (aimed && aimed.id === v.id) td.classList.add("os-aim");
        }
        tr.appendChild(td);
      });

      const total = allSizes.reduce((sum, sz) => {
        const v = variantAt(c.name, sz);
        return sum + (v ? cellQty(v) : 0);
      }, 0);
      const rt = document.createElement("td");
      rt.className = "os-rt";
      rt.textContent = String(total);
      // The per-colour minimum, on the colour it is about. The server enforces
      // it in v2_enforce_selling_model; a buyer used to meet the product MOQ,
      // press submit, and be refused by a rule no screen had mentioned.
      if (product.moqPerColour && total > 0 && total < product.moqPerColour) {
        rt.classList.add("os-short");
        rt.title = `Add ${product.moqPerColour - total} more in ${c.name} — minimum ${product.moqPerColour} per colour`;
      }
      tr.appendChild(rt);
      tbody.appendChild(tr);

      // The edit row, directly beneath the colour being changed. This is the
      // whole point of the rework: the control appears where the finger just
      // landed, not at the foot of the card.
      if (aimed && (aimed.color || null) === (c.name || null)) {
        const editTr = document.createElement("tr");
        editTr.className = "os-editrow";
        const td = document.createElement("td");
        // +1 for the Total column, +1 more for the Colour column when there is
        // one. Getting this wrong leaves a ragged table rather than a full-
        // width control, which is exactly the kind of thing that looks like a
        // rendering bug to whoever sees it first.
        td.colSpan = allSizes.length + (hasColours ? 2 : 1);
        // Sticky to the left of the horizontal scroller, so that on a product
        // with more sizes than fit -- the case this grid exists for -- scrolling
        // sideways to reach a size cannot scroll the control off the screen.
        const stick = document.createElement("div");
        stick.className = "os-editstick";
        stick.appendChild(pad);
        td.appendChild(stick);
        editTr.appendChild(td);
        tbody.appendChild(editTr);
      }
    });
    grid.appendChild(tbody);

    // Per-size totals. The reason the columns were worth building: a buyer can
    // see they have taken forty 32s and twelve 36s without adding it up.
    //
    // GAP-1: skipped entirely for a colourless product. With one row, a "Per
    // size" footer is that same row printed twice -- which teaches the reader
    // that the footer means nothing, and costs them the vertical space on a
    // phone for the privilege.
    if (hasColours) {
      const tfoot = document.createElement("tfoot");
      let grand = 0;
      const cells = allSizes.map((sz) => {
        const n = sheetRows.reduce((sum, c) => {
          const v = variantAt(c.name, sz);
          return sum + (v ? cellQty(v) : 0);
        }, 0);
        grand += n;
        return `<td data-total-size="${esc(sz)}">${n}</td>`;
      }).join("");
      tfoot.innerHTML = `<tr><td class="os-cc">Per size</td>${cells}<td class="os-gt" data-grand>${grand}</td></tr>`;
      grid.appendChild(tfoot);
    }

    sheetScroll.classList.toggle("os-wide", allSizes.length > 5);
    hint.hidden = !!aimed;
    renderPad();
  }

  function renderPad() {
    pad.innerHTML = "";
    if (!aimed) {
      // Not aimed means the pad is not in the document at all -- renderSizes
      // only mounts it under the row being edited. The idle bar it used to
      // draw here is gone; `hint` says the same thing in one line, above.
      // Kept as a guard rather than deleted: renderPad is called from three
      // places and a null-aimed call must not throw.
      pad.className = "os-pad os-pad-idle";
      return;
    }
    pad.className = "os-pad";
    const variant = aimed;
    const maxWhole = baseUnit > 1 ? Math.floor(variant.available / baseUnit) * baseUnit : variant.available;
    let draft = cellQty(variant);

    const what = document.createElement("div");
    what.className = "os-what";
    const minus = document.createElement("button");
    minus.type = "button"; minus.className = "btn bs-step"; minus.textContent = "−";
    minus.setAttribute("aria-label", baseUnit > 1 ? `Remove ${baseUnit} pieces` : "Remove one piece");
    const val = document.createElement("div");
    val.className = "os-val";
    const plus = document.createElement("button");
    plus.type = "button"; plus.className = "btn bs-step"; plus.textContent = "+";
    plus.setAttribute("aria-label", baseUnit > 1 ? `Add ${baseUnit} pieces` : "Add one piece");
    const commit = document.createElement("button");
    commit.className = "btn btn-primary btn-sm os-commit";

    const feedback = document.createElement("div");
    feedback.className = "os-feedback";

    function paint() {
      // GAP-1: "" · size M -- a leading separator with nothing before it -- is
      // how a colourless product used to read here. The colour is printed only
      // when there is one.
      what.innerHTML = `<b>${variant.color ? `${esc(variant.color)} · ` : ""}size ${esc(variant.size || "")}</b>` +
        `<span>${baseUnit > 1 ? `each press is ${baseUnit} pieces · ` : ""}${product.stockCounted === false ? "" : `${variant.available} available`}${
          variant.retailPrice ? ` · MSRP ${money(variant.retailPrice, currency)}${
            marginPct(variant.price, variant.retailPrice) != null ? ` (${marginPct(variant.price, variant.retailPrice)}% margin)` : ""}` : ""}</span>`;
      val.textContent = String(draft);
      minus.disabled = draft <= 0;
      commit.textContent = cellQty(variant) > 0 ? "Update" : "Add to cart";
      commit.disabled = draft === cellQty(variant);

      // The same live feedback the old stepper gave, unchanged in substance:
      // price and its source, the multiplication written out, every minimum the
      // server will enforce, and the next quantity break as a nudge.
      const otherQty = cartQtyForProduct(wid, product) - cellQty(variant);
      const aggQty = otherQty + draft;
      const lines = [];
      if (draft > 0) {
        const { price, listPrice, source } = effectivePrice({
          basePrice: variant.price, productId: product.id, variantId: variant.id,
          aggregateQty: aggQty, tiersByProduct: tiersByProductLocal, overridesByVariant,
          discountPct, customerPct,
          offersByProduct,
        });
        const label = source === "override" ? "your price" : source === "tier" ? "tier price" : "price";
        const shown = listPrice > price
          ? `<s class="pc-was">${money(listPrice, currency)}</s> <strong>${money(price, currency)}</strong>`
          : money(price, currency);
        lines.push(`<div>${shown} per piece (${label})</div>`);
        // 145: say WHICH discount is in that number, the same words the cart uses.
        const appliedText = appliedDiscountText(effectivePrice({
          basePrice: variant.price, productId: product.id, variantId: variant.id,
          aggregateQty: aggQty, tiersByProduct: tiersByProductLocal, overridesByVariant,
          discountPct, customerPct, offersByProduct,
        }).applied);
        if (appliedText) lines.push(`<div class="pc-applied">${esc(appliedText)}</div>`);
        lines.push(`<div><strong>${draft}</strong> pieces${baseUnit > 1 ? ` <span class="pc-multiplier">(${draft / baseUnit} × ${baseUnit})</span>` : ""} = <strong>${money(round2(price * draft), currency)}</strong></div>`);
        const skuMoq = variantMoqStatus(variant, draft);
        if (!skuMoq.met) lines.push(`<div class="os-warn">Add ${skuMoq.short} more of this SKU (min ${skuMoq.required})</div>`);
        const prodMoq = productMoqStatus(product, aggQty, isReorder);
        if (!prodMoq.met) lines.push(`<div class="os-warn">Add ${prodMoq.short} more of this product, any colour/size (min ${prodMoq.required})</div>`);
      }
      const nt = nextTier(tiers, aggQty);
      if (nt) lines.push(`<div class="os-nudge">Add ${nt.minQty - aggQty} more pieces (any colour/size) to reach ${money(nt.unitPrice, currency)} each</div>`);
      if (product.moqPerColour) {
        const thisColour = allSizes.reduce((sum, sz) => {
          const v2 = variantAt(variant.color, sz);
          if (!v2) return sum;
          return sum + (v2.id === variant.id ? draft : cellQty(v2));
        }, 0);
        if (thisColour > 0 && thisColour < product.moqPerColour) {
          lines.push(`<div class="os-warn">Add ${product.moqPerColour - thisColour} more in ${esc(variant.color)} (min ${product.moqPerColour} per colour)</div>`);
        }
      }
      feedback.innerHTML = lines.join("");
    }

    function step(delta) {
      const next = Math.max(0, Math.min(draft + delta * baseUnit, maxWhole || variant.available));
      draft = next;
      paint();
    }
    minus.addEventListener("click", () => step(-1));
    plus.addEventListener("click", () => step(1));

    commit.addEventListener("click", async () => {
      const otherQty = cartQtyForProduct(wid, product) - cellQty(variant);
      const { price } = effectivePrice({
        basePrice: variant.price, productId: product.id, variantId: variant.id,
        aggregateQty: otherQty + draft, tiersByProduct: tiersByProductLocal, overridesByVariant,
        discountPct, customerPct,
        offersByProduct,
      });
      commit.disabled = true;
      const result = await cart.setLineQty(wid, {
        variantId: variant.id, productId: product.id, locationId, productName: product.name,
        color: variant.color, colorHex: variant.colorHex, size: variant.size, price,
        listPrice: variant.price,
      }, draft);
      commit.disabled = false;
      if (!result.ok) {
        toast(product.stockCounted === false ? "Could not add that. Try again." : `Only ${variant.available} available in ${[variant.color, variant.size].filter(Boolean).join(" / ")}`, { type: "danger" });
        return;
      }
      toast(draft > 0 ? `Cart updated — ${product.name} (${[variant.color, variant.size].filter(Boolean).join(", ")})` : "Removed from cart", { type: "success" });
      if (draft > 0) flyToCart({ sourceEl: commit, color: variant.colorHex });
      // The sheet is the record of the order, so it is repainted from the cart
      // rather than trusted to still match it.
      renderSizes();
      renderHeader();
      if (onCartChange) onCartChange();
    });

    pad.appendChild(what);
    pad.appendChild(minus);
    pad.appendChild(val);
    pad.appendChild(plus);
    pad.appendChild(commit);
    pad.appendChild(feedback);
    paint();
  }

  renderSwatches();
  renderSizes();
  renderPhoto();

  return el;
}

