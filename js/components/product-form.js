// =============================================================================
// OGGI Wholesale v2 — PRODUCT BUILDER
// =============================================================================
//
// Rewritten 18 Aug 2026, after Hadi looked at the first version and said it
// was "way too primitive" compared to what the old build had. He was right,
// and the old code proved it: deploy-2026-07-25/index.html has multi-photo
// upload, an eyedropper that samples a colour off a photo, and a colour x size
// stock grid. The grid was built, reviewed three times, had 11 real bugs found
// and fixed -- and was never deployed, which is why v2 never inherited it.
// (The live v1 is 412,116 bytes; that deploy record states the grid took it
// from 412,116 to 424,901. The live site is byte-for-byte the pre-grid build.)
//
// WHAT THIS IS
// ------------
// One form, still, used by BOTH the catalog builder and Inventory -- they
// differ by whether a catalog id comes along. Two copies would drift, quietly,
// exactly as the ten copies of the escape helper and seven of pageHeader
// already have.
//
// The shape of the entry changed completely, though. Instead of a flat list of
// variants where the operator retypes the colour on every row, it is now:
//
//     photos  ->  colours (named, sampled from the photos)  ->  sizes  ->  grid
//
// and every filled cell in that grid becomes one variant. Six colours in five
// sizes is 30 variants from one screen, not 30 rows typed by hand.
//
// PER-COLOUR SIZE RUNS COST NOTHING HERE, AND THAT IS NOT AN ACCIDENT
// ------------------------------------------------------------------
// v1 held stock as a keyed blob ("Blue|40") inside the product, so its grid had
// to be a rectangle -- every colour got every size column. Its own record lists
// per-colour size vocabularies as NOT built for that reason.
//
// In v2 a cell is simply a variant ROW. Nothing requires Blue and Black to
// have the same sizes: you create the rows that exist and skip the ones that
// do not. So "Blue in 38-42, Black in 36-46" needs no schema change at all --
// only this screen. Each colour therefore carries its own size list, seeded
// from a shared default so the common case stays one decision.
//
// The v1 backlog note said it best and the rule is kept: the grid must make
// the exception cheap, not the rule expensive.
//
// TWO BEHAVIOURS COPIED DELIBERATELY FROM THE v1 CODE
// ---------------------------------------------------
//   * Changing a size list CARRIES FORWARD every cell whose size name is
//     unchanged. Renaming or removing one size loses only its own cells, never
//     another colour's and never another size's.
//   * It NEVER auto-splits a quantity across sizes. v1's comment: "that's the
//     wholesaler's call." Guessing here silently invents stock figures.
//
// PHOTOS STAY LOCAL UNTIL SAVE
// ----------------------------
// uploadProductImage() needs a product id, and the product does not exist
// while someone is still choosing colours. So photos are held as Files with
// object URLs and uploaded once the product row exists. That also makes the
// eyedropper instant -- it samples a local bitmap, with no round trip.
//
// PRICING IS DELIBERATELY PRODUCT-LEVEL HERE
// ------------------------------------------
// One price/cost/retail applied to every cell. Per-variant pricing already has
// a home -- the Pricing & MOQ panel on the Products screen -- and duplicating
// it into 30 grid cells would make the fast path slow to serve a case that is
// already covered. Stated rather than hidden, because it is a real limit.
// =============================================================================

import { pic, loadPic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { ensurePicksCss } from "./product-picks.js";   // Desk #937
import { esc } from "../lib/utils.js";
import { toast } from "./toast.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { renderScanBar } from "./scan-bar.js";
import { uniqueNameForHex } from "../lib/colour-names.js";
import { createCutState, seedCuts, sortByColourRank, decorateColourRow, allCutsButton, applyPendingCuts } from "./pf-colour-cuts.js";   // 13 Dec 2026, Desk #823
import { seedColourPhotos } from "./pf-colour-cuts.js";   // 13 Dec 2026, Desk #823: an edit keeps each colour's photos
import { createBulkStock } from "./bulk-stock.js";   // 17 Dec 2026, Desk #937: series × boxes, copied colour to colour, checked against the invoice
import { KIND_LABEL, kindOf } from "../lib/product-pictures.js";   // Desk #937 (173): pictures belong to the product
import { hexForName } from "../lib/colour-names.js";
import { mountMainPhoto, mainPhotoHost } from "./r164-main-photo.js";   // 13 Dec 2026, Desk #826 (Recording 164): the main photo + 360° add-on
import { createSearchPick } from "./search-pick.js";   // Desk #942: category and supplier are lists you can search
import { confirmAction } from "./ask.js";   // Desk #942: the invoice check asks, with "Continue anyway"
import { createPhotoUploads } from "./photo-uploads.js";   // Desk #942: pictures go up while the form is being filled
import { mountBestTick, bestTickHost } from "./r829-best-tick.js";   // Desk #829 (fix D): the "Best seller" tick

/** A small palette for products with no photos yet. The eyedropper is the
 *  real answer; this is the fallback, not the feature. */
const SWATCHES = [
  ["Black", "#111827"], ["White", "#FFFFFF"], ["Grey", "#9CA3AF"],
  ["Navy", "#1E3A5F"], ["Blue", "#2563EB"], ["Sky", "#7DD3FC"],
  ["Green", "#15803D"], ["Olive", "#4D7C0F"], ["Mint", "#54E5A0"],
  ["Red", "#B91C1C"], ["Burgundy", "#7F1D1D"], ["Pink", "#EC4899"],
  ["Orange", "#EA580C"], ["Mustard", "#CA8A04"], ["Cream", "#F5E9D3"],
  ["Beige", "#D6C3A5"], ["Brown", "#78350F"], ["Purple", "#7C3AED"],
];

const SIZE_PRESETS = {
  "S–XL":    ["S", "M", "L", "XL"],
  "XS–XXL":  ["XS", "S", "M", "L", "XL", "XXL"],
  "36–46":   ["36", "38", "40", "42", "44", "46"],
  "One size": ["One size"],
};

const SELLING_MODELS = [
  ["open", "Open — buyers pick any quantity of any variant"],
  ["prepack", "Prepack — sold as fixed bundles"],
  ["series", "Series — sold as a full size run"],
  ["ratio", "Ratio — sized to a fixed curve"],
];

let uid = 0;
const nid = () => `pb-${++uid}`;

/** SKU-safe token: "Merino Crew" -> "MER", "Off White" -> "OFF". */
function tok(s, n = 3) {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, n) || "X";
}

/**
 * @param {object} opts
 * @param {Array}  [opts.locations]   [{id, name, is_default}]
 * @param {function} opts.onSubmit    async (draft) => { ok, error?, message? }
 * @param {function} opts.onCancel
 */
export function renderProductForm({
  locations = [], hasLocation = true, locationName = "",
  suppliers = [], onCreateSupplier = null,
  // Batch 19: the same form reopened on an existing product. One component
  // for create and edit, because two forms for one object drift -- the edit
  // one always ends up missing the field the create one grew last week.
  initial = null,
  // Batch 8D, 23 Aug 2026. Hadi: "create a button at the end of the product
  // creation page. So if I pick ratio, then at the end, it automatically
  // generates a button that says set ratios."
  //
  // Passed IN rather than imported, for the same reason onCreateSupplier is:
  // this component must not reach into a view, and the ratio/prepack builder
  // lives in js/views/wholesaler.js. Signature: (productId, model) => void.
  onOpenSellingSetup = null,
  loadStorefronts = null,   // 174 (Desk #937): async () => [{ id, name, isMain, active, shown }]
  // Batch 8A, 23 Aug 2026. The "N on hand" figure on an existing product used
  // to be a button that changed the page route straight to Inventory. It was
  // added in good faith -- the form said "you cannot change stock here" and
  // gave nowhere to go, so someone gave it somewhere to go.
  //
  // But this form is a DIALOG. Navigating from inside a dialog changes the
  // route out from under it and leaves it hanging over whatever loads next,
  // because it lives on document.body and not in the view. That is exactly
  // the orphaned edit form found sitting over the dashboard on the morning of
  // 23 Aug: a fix for one dead end that opened a trapdoor.
  //
  // The rule it was enforcing is still right -- stock only moves through
  // receive/adjust/transfer so every change is dated and explained. So the
  // answer is not to navigate but to open the receive dialog OVER this one.
  // The host supplies it, for the same reason it supplies onOpenSellingSetup:
  // a component must not reach into a view. Signature: (variant) => void.
  onOpenStock = null,
  loadCategories = null,   // Desk #942: async () => ["Linen shirts", …] — this store's own categories
  uploadPhoto = null,      // Desk #942: async ({ file, productId }) => { ok, url, error } — starts the moment a picture is added
  discardPhoto = null,     // Desk #942: (url) => void — a picture that went up and was then taken out, or a form that was cancelled
  onMakeBarcodes = null,   // Desk #937: () => [{ variantId, barcode }]
  onSubmit = async () => ({ ok: true }), onCancel = () => {},
} = {}) {
  // Desk #942. Not a constant any more: the moment the first save lands ("Create product", or "Set ratios", which saves
  // first) the product is real, and this same form becomes its editor. It used to stay a "new product" form, so the next
  // press created a second one and was refused: "Another product already has the code…".
  let isEdit = !!initial;
  // Back-compat: older callers passed hasLocation/locationName rather than the
  // list. Synthesising a single entry keeps them working unchanged.
  if (!locations.length && hasLocation) locations = [{ id: null, name: locationName || "your warehouse", is_default: true }];

  // ---- state ----
  const photos = [];            // { file, url, id, kind }
  let hideCloseups = !!initial?.hideCloseups;   // 173 (Desk #937)
  let openedWith = initial?.images || [];       // 173: the pictures this form knows about (grows when a save lands)
  let stockOpen = false;                        // Desk #942: the quantities are locked until "Set quantity" is pressed
  // CR-0004. `photoIds` is the real answer to "which photographs are this
  // colour's", and `photoId` is kept as its FIRST entry rather than deleted --
  // the eyedropper, openColourPicker() and the swatch preview all read
  // `photoId`, and rewriting four call sites to gain nothing would be a
  // rewrite pretending to be a fix. syncPhotoIds() keeps the two honest.
  const colours = [];           // { id, name, hex, photoId|null, photoIds:[], sizes:[], cells:{size:{qty,sku,barcode}} }
  // 13 Dec 2026, Desk #823: each colour's order arrows and see-through picture (js/components/pf-colour-cuts.js).
  const cutState = createCutState();
  const cutCtx = { colours, photos, state: cutState, productId: () => savedProductId, repaint: () => { paintColours(); paintGrid(); } };

  /** photoId is photoIds[0]. Called after any change to either. */
  function syncPhotoIds(c) {
    if (!Array.isArray(c.photoIds)) c.photoIds = c.photoId ? [c.photoId] : [];
    // A photo sampled by the eyedropper counts as tagged, and leads the list --
    // it is the one the wholesaler was literally looking at when they named
    // this colour, so it is the hero.
    if (c.photoId && !c.photoIds.includes(c.photoId)) c.photoIds.unshift(c.photoId);
    // A photo removed from the strip cannot stay tagged to anything.
    c.photoIds = c.photoIds.filter((id) => photos.some((p) => p.id === id));
    c.photoId = c.photoIds[0] || null;
  }
  let defaultSizes = SIZE_PRESETS["S–XL"].slice();

  const el = document.createElement("section");
  el.className = "card detail-card product-form product-builder";

  const ids = {
    name: nid(), cat: nid(), desc: nid(), model: nid(), 
    price: nid(), cost: nid(), retail: nid(), loc: nid(), sizes: nid(),
    supplier: nid(), supName: nid(), supContact: nid(), supPhone: nid(),
    supEmail: nid(), supAddress: nid(), supCountry: nid(), supRef: nid(), supNotes: nid(),
    supSells: nid(), supBrands: nid(), supLead: nid(), supTerms: nid(),
    supCurrency: nid(), supSite: nid(), supWhats: nid(), supInsta: nid(), supCatalog: nid(),
    barcode: nid(),
    // Chat 4 (Desk #778): the product's own code, and what it is made of.
    code: nid(), material: nid(),
  };
  // Mutable so a supplier created inline can join the list without a reload.
  let supplierList = suppliers.slice();

  el.innerHTML = `
    <header class="detail-card-head">
      <h3>${isEdit ? "Edit product" : "New product"}</h3>
      <p>${isEdit
        ? "Change anything here and save. Removing a colour or size that already holds stock or sits on a past order is refused — that would rewrite what your orders say they contained."
        : `Photos, then colours, then sizes. It goes on your website and into Inventory straight away.`}</p>
    </header>
    <div class="detail-card-body">
      <div class="pf-grid">
        <div class="pf-field pf-span-2 pf-code-field">
          <label class="pf-label" for="${ids.code}">Product code <span class="pf-optional">on the box, label or invoice</span></label>
          <input class="input" id="${ids.code}" placeholder="e.g. SG3286B" autocomplete="off" autocapitalize="characters" spellcheck="false">
          <p class="pf-hint">Type this code anywhere in Inventory to open the product again.</p>
        </div>
        <div class="pf-field pf-span-2">
          <label class="pf-label" for="${ids.name}">Product name</label>
          <input class="input" id="${ids.name}" placeholder="e.g. Merino Crew Knit" autocomplete="off">
          <p class="pf-error" data-for="${ids.name}" hidden></p>
        </div>
        <div class="pf-field">
          <label class="pf-label" for="${ids.cat}">Category</label>
          <input class="input" id="${ids.cat}" placeholder="Choose or type a category" autocomplete="off">
          <p class="sp-hint" data-cat-hint hidden></p>
        </div>
        <div class="pf-field">
          <label class="pf-label" for="${ids.price}">Wholesale price</label>
          <input class="input" id="${ids.price}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">
          <p class="pf-hint">Applies to every colour and size.</p>
          <p class="pf-error" data-for="${ids.price}" hidden></p>
        </div>
        <div class="pf-field">
          <label class="pf-label" for="${ids.cost}">Your cost <span class="pf-optional">optional</span></label>
          <input class="input" id="${ids.cost}" type="number" min="0" step="0.01" inputmode="decimal">
          <p class="pf-hint">Never shown to buyers.</p>
        </div>
        <div class="pf-field">
          <label class="pf-label" for="${ids.retail}">RRP <span class="pf-optional">optional · the price the shop should sell it at</span></label>
          <input class="input" id="${ids.retail}" type="number" min="0" step="0.01" inputmode="decimal">
        </div>
        <div class="pf-field">
          <label class="pf-label" for="${ids.loc}">Stock goes to</label>
          <select class="input" id="${ids.loc}">
            ${locations.map((l) => `<option value="${esc(l.id || "")}">${esc(l.name)}${l.is_default ? " (default)" : ""}</option>`).join("")}
          </select>
        </div>
        <div class="pf-field pf-span-2">
          <label class="pf-label" for="${ids.model}">How it sells</label>
          <select class="input" id="${ids.model}">
            ${SELLING_MODELS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}
          </select>
        </div>
        <div class="pf-field pf-span-2">
          <label class="pf-label" for="${ids.desc}">Description <span class="pf-optional">optional</span></label>
          <textarea class="input" id="${ids.desc}" rows="2" placeholder="What a buyer should know about it."></textarea>
        </div>
        <div class="pf-field pf-span-2">
          <label class="pf-label" for="${ids.material}">Fabric / made of <span class="pf-optional">optional</span></label>
          <input class="input" id="${ids.material}" placeholder="e.g. 100% cotton" autocomplete="off">
          <p class="pf-hint">Shown with the description on your website.</p>
        </div>
      </div>

      <div class="pf-section-head"><h4>Photos</h4>
        <p>Add photos first — you can tap one to pick a colour straight off the fabric.</p></div>
      <div class="pb-photos" id="pb-photos"></div>
      <p class="pf-error" data-for="photos" hidden></p>

      <div class="pf-section-head"><h4>Colours</h4>
        <p>Name each one. Tap a photo to sample its colour, or pick from the palette.</p></div>
      <div class="pb-colours" id="pb-colours"></div>
      <p class="pf-error" data-for="colours" hidden></p>

      <div class="pf-section-head"><h4>Sizes and stock</h4>
        <p>Tap a ready set or type your own. Any colour that differs can have its own.</p></div>
      <div class="pb-sizes" id="pb-sizes"></div>
      <div class="pf-field pf-span-2 pb-product-barcode" hidden><!-- Desk #937 (Recording 168, 01:00): the model number is the product's code, so this is not asked any more. A code saved here before is kept and still scans. -->
        <label class="pf-label" for="${ids.barcode}">Barcode for the whole product <span class="pf-optional">optional</span></label>
        <div class="pb-cell-bc">
          <input class="input" id="${ids.barcode}" autocomplete="off" placeholder="One code for every colour and size">
          <button type="button" class="btn btn-secondary btn-sm" data-scan-product>Scan</button>
        </div>
        <p class="pf-hint">Use this if one code covers the entire style. You can also give each colour its own, and each size its own — fill in whichever levels your labels actually use.</p>
        <p class="pf-error" data-for="${ids.barcode}" hidden></p>
      </div>

      <div id="pb-bulk"></div>
      <div class="pb-scan" id="pb-scan"></div>
      <button type="button" class="btn btn-secondary btn-sm" id="pb-make-codes" hidden>Make barcodes for the sizes that have none</button>
      <div class="pb-grid" id="pb-grid"></div>

      <!-- CR-0006. AFTER the grid, never before it. Hadi: "at the end, when
           they're done, they can then log their warehouses." Splitting stock is
           a second pass over numbers that already exist; asking "which
           warehouse?" up front is what forced the put-it-all-in-one-and-
           transfer dance this replaces. Hidden entirely for a wholesaler with
           one warehouse -- see paintWarehouses(). -->
      <div class="pb-warehouses" id="pb-warehouses" hidden></div>
      <p class="pf-error" data-for="warehouses" hidden></p>

      <div class="pf-section-head"><h4>Supplier <span class="pf-optional">optional</span></h4>
        <p>Who you buy this from. Pick one you already have, or add a new one without leaving this form.</p></div>
      <div class="pb-supplier" id="pb-supplier"></div>

      <div class="showin" id="pb-showin" hidden></div>

      <div class="pf-selling-setup" id="pb-selling-setup" hidden></div>

      <p class="pf-status" role="status" hidden></p>
      <div class="pf-actions">
        <button type="button" class="btn btn-primary" id="pb-save">${isEdit ? "Save changes" : "Create product"}</button>
        <button type="button" class="btn btn-secondary" id="pb-cancel">Cancel</button>
      </div>
    </div>
  `;

  // Chat 4 (Desk #778). Hadi, Recording 162: "Basic form only: code, name,
  // colours, sizes, wholesale price, category. One 'Details / Advanced
  // information' button at the end opens the rest." and "Minimum order —
  // 90% don't have one." The fields are MOVED into a closed section when the
  // form is drawn, not deleted from the template above: every id, value and
  // save path stays exactly as it was (Gate 1). The minimum order itself is
  // gone since Desk #942 (migration 176).
  {
    const mainGrid = el.querySelector(".pf-grid");
    const adv = document.createElement("details");
    adv.className = "pf-advanced";
    adv.innerHTML = '<summary class="pf-advanced-sum">Details / Advanced information</summary><div class="pf-grid pf-advanced-grid"></div>';
    const advGrid = adv.querySelector(".pf-advanced-grid");
    [ids.cost, ids.retail, ids.material, ids.desc].forEach((fid) => {
      const field = el.querySelector(`#${fid}`)?.closest(".pf-field");
      if (field) advGrid.appendChild(field);
    });
    if (mainGrid) mainGrid.after(adv);
  }

  const $ = (s) => el.querySelector(s);
  const photosHost = $("#pb-photos");
  const coloursHost = $("#pb-colours");
  const sizesHost = $("#pb-sizes");
  const gridHost = $("#pb-grid");
  const whHost = $("#pb-warehouses");
  // "colourId|size" -> [{ locationId, qty }]. Sparse on purpose: a cell with no
  // entry means "not split", which is different from "split into nothing".
  const stockSplit = {};
  // Desk #937: series × boxes. On a new product it fills the opening stock; on an existing one, pieces to ADD — both are
  // saved with the form, so entering stock never closes it.
  const bulk = createBulkStock({ colours: () => colours, field: () => (isEdit ? "add" : "qty"), onFill: () => syncCells(), onCount: () => refreshLock() });
  // Desk #942. Hadi: "How much do we have" must not always be open, "so it isn't changed by mistake". The numbers are
  // shown; "Set quantity" opens the boxes; "Done" locks them again. Typed numbers are kept either way.
  const lock = document.createElement("div");
  lock.className = "qty-lock";
  lock.setAttribute("data-testid", "qty-lock");
  $("#pb-bulk").append(lock, bulk.el);
  function paintLock() {
    const cells = colours.flatMap((c) => c.sizes.map((s) => c.cells[s] || {}));
    lock.hidden = !cells.length;
    const have = cells.reduce((n, x) => n + (Number(x.qty) || 0), 0), plus = isEdit ? cells.reduce((n, x) => n + (Number(x.add) || 0), 0) : 0;
    const inv = bulk.check();
    lock.classList.toggle("is-open", stockOpen);
    lock.innerHTML = `<div><strong>How much do we have?</strong>
        <p><b data-qty-total>${have}</b> piece${have === 1 ? "" : "s"}${plus ? ` <em>+ ${plus} to add when you save</em>` : ""}${inv.state !== "none" ? ` · invoice: ${esc(inv.text)}` : ""}</p></div>
      <button type="button" class="btn ${stockOpen ? "btn-secondary" : "btn-primary"} btn-sm" data-set-qty>${stockOpen ? "Done" : "🔒 Set quantity"}</button>`;
    lock.querySelector("[data-set-qty]").addEventListener("click", () => { stockOpen = !stockOpen; paintGrid(); if (stockOpen) bulk.el.querySelector("input")?.focus({ preventScroll: true }); });
    bulk.el.hidden = !stockOpen || bulk.el.hidden;
  }
  if (!document.getElementById("bulk-stock-css")) {
    const l = document.createElement("link"); l.id = "bulk-stock-css"; l.rel = "stylesheet"; l.href = "css/bulk-stock.css"; document.head.appendChild(l);
  }
  /** The series changed: put the new numbers in the cells below without redrawing them (the typing keeps its place). */
  function syncCells() {
    colours.forEach((c) => {
      c.sizes.forEach((s) => { const n = gridHost.querySelector(`[data-cell-qty="${CSS.escape(`${c.id}|${s}`)}"]`); if (n) n.value = String(c.cells[s]?.[isEdit ? "add" : "qty"] || (isEdit ? "" : 0)); });
      updateTotal(c);
    });
    paintWarehouses();
  }
  /** Only the sentence, so the button under a finger is never redrawn. */
  function refreshLock() {
    const p = lock.querySelector("p"); if (!p) return;
    const was = document.activeElement; paintLock(); if (was && lock.contains(was)) lock.querySelector("button")?.focus();
  }
  const supplierHost = $("#pb-supplier");
  const scanHost = $("#pb-scan");
  const status = $(".pf-status");

  // =========================================================================
  // PHOTOS
  // =========================================================================
  // Desk #942. Hadi: pictures "must start uploading automatically in the background as soon as they're added, so the
  // wholesaler can go on … without waiting". Each one goes up by itself, two at a time; the tile says how far it is.
  // A new product has no id yet, so the form picks it now and the product is created with it.
  const draftId = initial?.id || (globalThis.crypto?.randomUUID ? crypto.randomUUID() : null);
  const uploads = createPhotoUploads({ upload: uploadPhoto && draftId ? (file) => uploadPhoto({ file, productId: draftId }) : null, discard: discardPhoto, onChange: (p) => paintUpload(p) });
  /** Takes a picture off the server again, but never one that belongs to the saved product. */
  const dropUpload = (p) => { if (p.file && !openedWith.includes(p.savedUrl)) uploads.drop(p); };
  function paintUpload(p) {
    const tile = [...photosHost.querySelectorAll("[data-photo-id]")].find((x) => x.dataset.photoId === String(p.id));
    const line = el.querySelector("[data-up-line]"), s = uploads.summary(photos);
    if (line) { line.hidden = !s.text; line.textContent = s.text; line.dataset.state = s.state; }
    if (!tile) return;
    let b = tile.querySelector(".pb-up");
    if (!p.up) { b?.remove(); return; }
    if (!b) { b = document.createElement("span"); b.className = "pb-up"; tile.appendChild(b); }
    b.dataset.state = p.up;
    b.innerHTML = p.up === "done" ? "✓" : p.up === "failed" ? '<button type="button">Try again</button>' : "<i></i>";
    b.title = p.up === "done" ? "Uploaded" : p.up === "failed" ? (p.upError || "This picture did not go up") : "Uploading";
    b.querySelector("button")?.addEventListener("click", (ev) => { ev.stopPropagation(); uploads.add(p); });
  }

  function paintPhotos() {
    photosHost.innerHTML = "";

    photos.forEach((p, i) => {
      const cell = document.createElement("div");
      cell.className = "pb-photo";
      cell.dataset.photoId = p.id;
      cell.innerHTML = `
        <img src="${pic(p.url, "tile")}" alt="Product photo ${i + 1}">
        ${i === 0 ? '<span class="pb-photo-primary">Main</span>' : ""}
      `;
      // 173 (Desk #937): what this picture is — the colour it belongs to, or that it belongs to the whole item.
      {
        const on = colours.filter((c) => (c.photoIds || []).includes(p.id)).map((c) => c.name || "a colour");
        const kind = document.createElement("span");
        kind.className = "pb-photo-kind";
        kind.textContent = on.length ? on.join(", ") : (p.kind && p.kind !== "photo" && p.kind !== "colour" && p.kind !== "main" ? KIND_LABEL[p.kind] : colours.length ? "No colour" : "");
        if (!on.length && colours.length && kind.textContent === "No colour") kind.classList.add("is-free");
        if (kind.textContent) cell.appendChild(kind);
      }
      // Tapping a photo opens the colour picker on THAT photo. Picking colours
      // is what these thumbnails are for; reordering is the rarer act, so it
      // gets its own button below rather than owning the whole tile.
      cell.addEventListener("click", () => openColourPicker({ startPhotoId: p.id }));

      const del = document.createElement("button");
      del.type = "button";
      del.className = "pb-photo-del";
      del.setAttribute("aria-label", `Remove photo ${i + 1}`);
      del.title = "Remove this picture from the item for good";
      del.textContent = "×";
      del.addEventListener("click", (ev) => {
        ev.stopPropagation();
        photos.splice(i, 1);
        dropUpload(p);   // Desk #942
        // A colour that pointed at this photo keeps its colour and loses only
        // the reference. Dropping the colour too would throw away naming work
        // for something the operator did not ask to delete.
        colours.forEach((c) => {
          if (c.photoId === p.id) c.photoId = null;
          if (Array.isArray(c.photoIds)) c.photoIds = c.photoIds.filter((id) => id !== p.id);
          syncPhotoIds(c);
        });
        paintPhotos(); paintColours();
      });
      cell.appendChild(del);

      if (i !== 0) {
        const main = document.createElement("button");
        main.type = "button";
        main.className = "pb-photo-main";
        main.textContent = "Make main";
        main.addEventListener("click", (ev) => {
          ev.stopPropagation();          // do not also open the picker
          const [moved] = photos.splice(i, 1);
          photos.unshift(moved);
          paintPhotos(); paintColours();
        });
        cell.appendChild(main);
      }

      photosHost.appendChild(cell);
    });

    const add = document.createElement("label");
    add.className = "pb-photo pb-photo-add";
    add.innerHTML = `<span>+ Add photos</span><input type="file" accept="image/*" multiple hidden>`;
    add.querySelector("input").addEventListener("change", (ev) => {
      [...ev.target.files].forEach((file) => {
        if (!file.type.startsWith("image/")) return;
        const p = { file, url: URL.createObjectURL(file), id: nid(), kind: "photo" };
        photos.push(p);
        uploads.add(p);   // Desk #942: up it goes
      });
      ev.target.value = "";
      paintPhotos(); paintColours();
    });
    photosHost.appendChild(add);

    // 173 (Desk #937). Hadi: "The second you de-link a picture from a colour, it's removed from the product. That's a
    // bad thing." The rule is said where the pictures are, and the close-ups get their own switch.
    let foot = el.querySelector("#pb-pics-foot");
    if (!foot) { foot = document.createElement("div"); foot.id = "pb-pics-foot"; photosHost.after(foot); }
    foot.innerHTML = photos.length ? `<p class="pb-pics-note">Only × removes a picture. Taking one off a colour keeps it here, on the item.</p>` : "";
    { const line = document.createElement("p"); line.className = "pb-up-line"; line.dataset.upLine = ""; line.setAttribute("role", "status"); line.hidden = true; foot.prepend(line); }
    photos.forEach(paintUpload);
    if (photos.some((p) => p.kind === "closeup")) {
      const lab = document.createElement("label");
      lab.className = "pb-closeups";
      lab.innerHTML = `<input type="checkbox" data-hide-closeups ${hideCloseups ? "checked" : ""}><span>Hide close-ups from the small pictures (buyers still see them full screen)</span>`;
      lab.querySelector("input").addEventListener("change", (e) => { hideCloseups = e.target.checked; });
      foot.appendChild(lab);
    }
  }

  // =========================================================================
  // THE COLOUR PICKER
  // =========================================================================
  // Hadi: "when I click on pick from photo... nothing. What we did last time is
  // the actual image of the products appears in front of me, expands to take
  // over most of the screen, and I can with my finger click on any colour in
  // the image and extract that colour. And I can switch between different
  // images so I can pick every colour that I want. Every click is a colour."
  //
  // That is the whole specification and it is worth taking literally:
  //
  //   THE PHOTO GETS THE SCREEN. Sampling a colour off a garment means hitting
  //   a specific few pixels -- a cuff, a stripe, the body away from a fold.
  //   The old flow asked for that on a 90px thumbnail, which is not a
  //   precision instrument, and gave no visible response to the button press
  //   at all. It did not fail; it just never looked like it had started.
  //
  //   IT STAYS OPEN. "Every click is a colour" means a run of taps, not one
  //   tap and a dismissal. Closing after each pick would make a six-colour
  //   product six trips through the same modal.
  //
  //   IMAGES SWITCH INSIDE IT. Colourways usually live across several photos,
  //   so having to close, change photo and reopen would break the run.
  //
  // The live chip under the finger is not decoration. A fingertip is roughly
  // 40px across and completely covers the pixel it is aiming at, so without a
  // readout the person literally cannot see what they are about to pick. It
  // shows the colour and its name before the tap commits anything.
  function openColourPicker({ forColourId = null, startPhotoId = null } = {}) {
    if (!photos.length) {
      showError("photos", "Add a photo first — there is nothing to pick a colour from.");
      photosHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return null;
    }

    // Start on the photo this colour already came from, if it has one, so
    // re-picking a colour opens where it was found rather than at photo 1.
    const existing = colours.find((c) => c.id === forColourId);
    const openOn = startPhotoId || existing?.photoId || null;
    let index = Math.max(0, photos.findIndex((p) => p.id === openOn));
    let target = forColourId;          // cleared after the first tap
    const pickedIds = [];

    const overlay = document.createElement("div");
    overlay.className = "pb-picker";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Pick colours from photo");
    overlay.innerHTML = `
      <div class="pb-picker-bar">
        <span class="pb-picker-title">Tap the photo to pick a colour</span>
        <span class="pb-picker-live" data-live>
          <i class="pb-picker-chip" data-live-chip></i>
          <span data-live-name>—</span>
        </span>
        <button type="button" class="btn btn-primary btn-sm" data-done>Done</button>
      </div>
      <div class="pb-picker-stage"><canvas data-stage></canvas></div>
      <div class="pb-picker-picked" data-picked></div>
      <div class="pb-picker-strip" data-strip></div>
    `;

    const canvas = overlay.querySelector("[data-stage]");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const liveChip = overlay.querySelector("[data-live-chip]");
    const liveName = overlay.querySelector("[data-live-name]");
    const pickedHost = overlay.querySelector("[data-picked]");
    const stripHost = overlay.querySelector("[data-strip]");

    // A 12MP phone photo would otherwise become a 4000x3000 canvas held in
    // memory on the device least able to afford it. Colour is unaffected by
    // downscaling; only the long edge is capped.
    const MAX_EDGE = 1600;

    function drawPhoto() {
      const photo = photos[index];
      if (!photo) return;
      const img = new Image();
      loadPic(img, photo.url, "page");   // Desk #944: before the handlers, so a missing small copy is asked for in full first
      img.onload = () => {
        const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.onerror = () => {
        // Blocked or unreadable image: say so in the picker rather than
        // leaving a blank rectangle that reads as "the app is broken".
        liveName.textContent = "This photo could not be read";
      };
    }

    function hexAt(ev) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const x = Math.floor((ev.clientX - rect.left) * (canvas.width / rect.width));
      const y = Math.floor((ev.clientY - rect.top) * (canvas.height / rect.height));
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
      try {
        const d = ctx.getImageData(x, y, 1, 1).data;
        // A fully transparent pixel reports as black, which would silently add
        // a wrong colour. Treat it as "nothing here" instead.
        if (d[3] === 0) return null;
        return "#" + [d[0], d[1], d[2]].map((n) => ("0" + n.toString(16)).slice(-2)).join("");
      } catch {
        return null;
      }
    }

    function paintPicked() {
      pickedHost.innerHTML = "";
      if (!pickedIds.length) {
        pickedHost.innerHTML = `<span class="pb-picker-empty">Every tap adds a colour. If a name is wrong, tap it and type the right one.</span>`;
        return;
      }
      pickedIds.forEach((id) => {
        const c = colours.find((x) => x.id === id);
        if (!c) return;
        const chip = document.createElement("span");
        chip.className = "pb-picker-picked-chip";
        chip.innerHTML = `<i style="background:${esc(c.hex)}"></i><input class="pb-picker-name" value="${esc(c.name || "")}" placeholder="Name" autocomplete="off" aria-label="Name of this colour">`;
        // Desk #942: "it said silver for beige" — the name is put right here, on the spot, and what he typed stays.
        chip.querySelector("input").addEventListener("input", (ev) => { c.name = ev.target.value; c.nameTyped = c.name.trim() !== ""; });
        const undo = document.createElement("button");
        undo.type = "button";
        undo.className = "pb-picker-undo";
        undo.setAttribute("aria-label", `Remove ${c.name || "this colour"}`);
        undo.textContent = "×";
        // Undo has to be here, inside the picker. A mis-tap on a shadow is the
        // most likely thing to go wrong in a fast run of picks, and making
        // someone close the modal to delete it would end the run.
        undo.addEventListener("click", () => {
          const at = colours.findIndex((x) => x.id === id);
          if (at >= 0) colours.splice(at, 1);
          pickedIds.splice(pickedIds.indexOf(id), 1);
          paintPicked();
          paintColours(); paintGrid();
        });
        chip.appendChild(undo);
        pickedHost.appendChild(chip);
      });
    }

    function paintStrip() {
      stripHost.innerHTML = "";
      if (photos.length < 2) return;
      photos.forEach((p, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pb-picker-thumb" + (i === index ? " is-active" : "");
        b.setAttribute("aria-label", `Photo ${i + 1}`);
        b.setAttribute("aria-pressed", String(i === index));
        b.innerHTML = `<img src="${pic(p.url, "thumb")}" alt="">`;
        b.addEventListener("click", () => { index = i; drawPhoto(); paintStrip(); });
        stripHost.appendChild(b);
      });
    }

    function preview(ev) {
      const hex = hexAt(ev);
      if (!hex) return;
      liveChip.style.background = hex;
      liveName.textContent = `${uniqueNameForHex(hex, []) || "Colour"} · ${hex.toUpperCase()}`;
    }

    function commit(ev) {
      const hex = hexAt(ev);
      if (!hex) return;
      const taken = colours.map((c) => c.name);
      const name = uniqueNameForHex(hex, taken) || "";
      const photoId = photos[index]?.id || null;

      if (target) {
        // The first tap fills the colour whose button opened this. After that,
        // every further tap adds a NEW colour -- "every click is a colour".
        const c = colours.find((x) => x.id === target);
        if (c) {
          c.hex = hex;
          c.photoId = photoId;
          syncPhotoIds(c);
          // Only name it if the wholesaler has not written their own name.
          // Overwriting a name someone typed would be the app arguing with the
          // person who knows what the colour is actually called.
          if (!c.nameTyped) c.name = name;
          if (!pickedIds.includes(c.id)) pickedIds.push(c.id);
        }
        target = null;
      } else {
        const c = addColour({ hex, photoId, name });
        pickedIds.push(c.id);
      }
      paintPicked();
      paintColours(); paintGrid();
    }

    canvas.addEventListener("pointermove", preview);
    canvas.addEventListener("pointerdown", (ev) => { ev.preventDefault(); preview(ev); commit(ev); });

    // Batch 8A. Escape and the scroll lock come from the modal stack now.
    // The repaint that used to live at the end of close() is the onClose
    // hook, so it runs however this closes -- including when a route change
    // closes it, which previously left the form showing stale swatches.
    const close = () => closeModal(overlay);

    overlay.querySelector("[data-done]").addEventListener("click", close);
    openModal(overlay, {
      label: "Pick a colour from the photo",
      onClose: () => { paintPhotos(); paintColours(); paintGrid(); },
    });
    drawPhoto(); paintStrip(); paintPicked();
    return overlay;
  }

  // =========================================================================
  // COLOURS
  // =========================================================================
  function addColour(prefill = {}) {
    const c = {
      id: nid(),
      // Deliberately blank, not "Colour 1". Hadi asked to name each colour
      // AFTER picking it, and a prefilled placeholder is the thing people
      // forget to replace -- the catalogue then ships with "Colour 3" on it.
      name: prefill.name || "",
      hex: prefill.hex || "#111827",
      photoId: prefill.photoId || null,
      photoIds: prefill.photoId ? [prefill.photoId] : [],
      sizes: defaultSizes.slice(),
      cells: {},
    };
    colours.push(c);
    // paintGrid() is NOT optional here. Without it a new colour appeared in the
    // colour list with no row in the stock grid, and the grid only caught up
    // when something ELSE happened to repaint it -- typing in any name field
    // did, which is why this looked fine to whoever added a colour and then
    // named it, and looked broken to Hadi, who added several and then went
    // looking for the matrix. The check missed it for the same reason: it
    // typed a name after every colour, so its own ordering repainted the grid
    // and hid the gap.
    paintColours(); paintGrid();
    // Focus the name box: naming is the next thing to do.
    setTimeout(() => el.querySelector(`[data-colour-name="${c.id}"]`)?.focus(), 0);
    return c;
  }

  function paintColours() {
    coloursHost.innerHTML = "";

    colours.forEach((c, idx) => {
      const row = document.createElement("div");
      row.className = "pb-colour";
      syncPhotoIds(c);
      const tagged = c.photoIds.map((id) => photos.find((p) => p.id === id)).filter(Boolean);
      row.innerHTML = `
        <span class="pb-colour-dot" style="background:${esc(c.hex)}"></span>
        <input class="input pb-colour-name" data-colour-name="${c.id}"
               value="${esc(c.name)}" placeholder="Name this colour" autocomplete="off"
               aria-label="Name for colour ${idx + 1}">
        ${tagged.map((p, i) => `<img class="pb-colour-photo" src="${pic(p.url, "thumb")}" alt=""${i ? ' style="margin-left:-8px"' : ""}>`).join("")}
      `;

      // ── CR-0004: which photographs belong to THIS colour ──────────────────
      // Hadi, 25 Aug: "I want each color to have its own corresponding image."
      //
      // Rendered as an inline strip rather than a modal. A modal here would sit
      // on top of the colour it is about, so the wholesaler could not see the
      // swatch they are choosing photos for -- and this form already opens one
      // modal (the eyedropper) that has to close before the next colour.
      //
      // Only shown when there is more than nothing to choose from. A row of
      // controls for zero photos reads as a broken feature.
      if (photos.length) {
        const pickWrap = document.createElement("div");
        pickWrap.className = "pb-colour-photos";
        const label = document.createElement("div");
        label.className = "pb-colour-photos-label";
        label.textContent = tagged.length
          ? `${tagged.length} photo${tagged.length === 1 ? "" : "s"} for ${c.name || "this colour"}`
          : `No picture on ${c.name || "this colour"} yet — tap the one that shows it`;
        if (!tagged.length) label.classList.add("pb-colour-photos-none");
        pickWrap.appendChild(label);

        const strip = document.createElement("div");
        strip.className = "pb-colour-photos-strip";
        photos.forEach((p) => {
          const btn = document.createElement("button");
          btn.type = "button";
          const on = c.photoIds.includes(p.id);
          btn.className = "pb-photo-tag" + (on ? " is-on" : "");
          btn.setAttribute("aria-pressed", on ? "true" : "false");
          btn.setAttribute("aria-label",
            `${on ? "Take this picture off" : "Put this picture on"} ${c.name || "this colour"} (it stays on the item)`);
          btn.title = btn.getAttribute("aria-label");
          btn.innerHTML = `<img src="${pic(p.url, "thumb")}" alt="">`;
          btn.addEventListener("click", () => {
            // A photo may belong to SEVERAL colours -- one flat-lay can show
            // two colourways -- so this toggles membership rather than moving
            // the photo from one colour to another.
            if (c.photoIds.includes(p.id)) c.photoIds = c.photoIds.filter((x) => x !== p.id);
            else c.photoIds.push(p.id);
            c.photoId = c.photoIds[0] || null;
            syncPhotoIds(c);
            paintColours(); paintPhotos();
          });
          strip.appendChild(btn);
        });
        pickWrap.appendChild(strip);
        row.appendChild(pickWrap);
      }

      row.querySelector(".pb-colour-name").addEventListener("input", (ev) => {
        c.name = ev.target.value;
        // A name the wholesaler typed outranks any name the app worked out.
        // Clearing the box hands naming back to the picker, which is the
        // natural way to say "you choose" -- so this is not a one-way latch.
        c.nameTyped = ev.target.value.trim() !== "";
        paintGrid();   // the grid's row labels follow the name as it is typed
        paintPhotos(); // and so do the pictures' labels (Desk #937)
      });

      const tools = document.createElement("div");
      tools.className = "pb-colour-tools";

      const eye = document.createElement("button");
      eye.type = "button";
      eye.className = "btn btn-secondary btn-sm pb-eye";
      eye.textContent = "Pick from photo";
      // Opens the photo full-screen and sets THIS colour from the next tap.
      // The old behaviour armed a mode and then waited for a tap on a 90px
      // thumbnail in the strip above, with the only feedback a line of text --
      // which on a phone is indistinguishable from the button doing nothing.
      eye.addEventListener("click", () => openColourPicker({ forColourId: c.id }));
      tools.appendChild(eye);

      const hex = document.createElement("input");
      hex.type = "color";
      hex.className = "pf-color-input";
      hex.value = /^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : "#111827";
      hex.setAttribute("aria-label", `Colour value for ${c.name || "this colour"}`);
      hex.addEventListener("input", () => {
        c.hex = hex.value;
        // The grid header carries this colour's dot, so it goes stale too.
        paintColours(); paintGrid();
      });
      tools.appendChild(hex);

      // btn-danger-quiet, not btn-ghost. Hadi looked straight at this row and
      // reported "there is no remove button" -- and he was right about the
      // thing that matters: a ghost button is text with no border and no fill,
      // so next to a real bordered button it reads as a caption rather than
      // something you can press. It was 77x30 and perfectly visible, which is
      // exactly why "it renders" is not the same as "it is findable". The
      // symbol makes it scannable without reading, and the wording stays
      // explicit for screen readers.
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-danger-quiet btn-sm pb-colour-del";
      del.innerHTML = `<span aria-hidden="true">🗑</span> Remove`;
      del.setAttribute("aria-label", `Remove colour ${c.name || idx + 1}`);
      del.title = "Remove this colour";
      del.addEventListener("click", () => {
        colours.splice(idx, 1);
        paintColours(); paintGrid();
      });
      tools.appendChild(del);

      row.appendChild(tools);
      decorateColourRow(row, c, idx, cutCtx);   // 13 Dec 2026, Desk #823: ↑ ↓ and the see-through picture
      coloursHost.appendChild(row);
    });

    const add = document.createElement("div");
    add.className = "pb-colour-add";

    // The primary way in: open the photo big and take as many colours off it
    // as the product has. Listed first because on a product with photos it is
    // the faster path by a wide margin -- one modal, N taps, N named colours,
    // versus N rounds of "add colour, open picker, tap, close".
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn btn-primary btn-sm";
    pickBtn.textContent = "Pick colours from photo";
    pickBtn.addEventListener("click", () => openColourPicker({}));
    add.appendChild(pickBtn);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-secondary btn-sm";
    addBtn.textContent = "+ Add colour";
    addBtn.addEventListener("click", () => addColour());
    add.appendChild(addBtn);
    if (colours.length) add.appendChild(allCutsButton(cutCtx));   // 13 Dec 2026, Desk #823

    // The palette stays as a fallback for products with no photos.
    const pal = document.createElement("div");
    pal.className = "pf-swatches";
    SWATCHES.forEach(([label, hexv]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pf-swatch";
      const dot = document.createElement("span");
      dot.className = "pf-swatch-dot";
      dot.style.background = hexv;
      b.appendChild(dot);
      b.title = `Add ${label}`;
      b.setAttribute("aria-label", `Add ${label}`);
      b.addEventListener("click", () => addColour({ name: label, hex: hexv }));
      pal.appendChild(b);
    });
    add.appendChild(pal);
    coloursHost.appendChild(add);
  }

  // =========================================================================
  // SIZES + GRID
  // =========================================================================
  function paintSizes() {
    sizesHost.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "pb-size-presets";
    Object.keys(SIZE_PRESETS).forEach((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-secondary btn-sm";
      b.textContent = k;
      b.addEventListener("click", () => {
        defaultSizes = SIZE_PRESETS[k].slice();
        // Only colours still on the previous default follow along. One that
        // was given its own run keeps it -- changing the preset must not
        // silently undo a per-colour decision.
        colours.forEach((c) => { if (!c.custom) { c.sizes = defaultSizes.slice(); reconcile(c); } });
        paintSizes(); paintGrid();
      });
      wrap.appendChild(b);
    });
    sizesHost.appendChild(wrap);

    const field = document.createElement("div");
    field.className = "pf-field";
    field.innerHTML = `
      <label class="pf-label" for="${ids.sizes}">Sizes, comma separated</label>
      <input class="input" id="${ids.sizes}" value="${esc(defaultSizes.join(", "))}" autocomplete="off">
      <p class="pf-hint">${isEdit ? "Change them here and every colour changes with them. A colour with its own sizes keeps its own." : "Applies to every colour that has not been given its own."}</p>
    `;
    field.querySelector("input").addEventListener("change", (ev) => {
      defaultSizes = parseSizes(ev.target.value);
      colours.forEach((c) => { if (!c.custom) { c.sizes = defaultSizes.slice(); reconcile(c); } });
      paintGrid();
    });
    sizesHost.appendChild(field);
  }

  const parseSizes = (s) =>
    String(s || "").split(",").map((x) => x.trim()).filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i);

  /**
   * Reshapes a colour's cells after its size list changes.
   *
   * Copied from v1's onEpSizesChange, whose comment is worth keeping: every
   * cell whose size NAME is unchanged carries forward; renamed or removed
   * sizes lose only their own cells, never another colour's and never another
   * size's. Rebuilding from scratch here would silently zero typed-in stock.
   */
  function reconcile(c) {
    const next = {};
    c.sizes.forEach((s) => { next[s] = c.cells[s] || { qty: 0, sku: "", barcode: "" }; });
    c.cells = next;
  }

  function autoSku(c, size) {
    // Desk #937 (Recording 168): the model number IS the product's code, so the codes under it start with it. Two
    // colours that begin the same ("white / blue", "white / black") must not end up with one code.
    const model = String(el.querySelector(`#${ids.code}`)?.value || "").trim().toUpperCase().replace(/[^A-Z0-9-]+/g, "");
    const base = model || tok(el.querySelector(`#${ids.name}`).value, 3);
    const t3 = tok(c.name, 3);
    const twin = colours.slice(0, colours.indexOf(c)).filter((x) => tok(x.name, 3) === t3).length;
    return `${base}-${t3}${twin ? twin + 1 : ""}-${tok(size, 6)}`;
  }

  // =========================================================================
  // SUPPLIER
  // =========================================================================
  // Hadi asked to be able to create a supplier "here in the inventory and in
  // the catalogs whenever we create an actual product". So the picker carries
  // its own create form: leaving a half-built product to go and make a supplier
  // means either losing the product or juggling two screens, and this form
  // holds unsaved photos and a grid that cannot survive a navigation.
  //
  // Optional, and it says so. A wholesaler who does not track sourcing must not
  // be blocked from saving a product, which is also why supplier_id is nullable
  // in migration 050.
  let selectedSupplierId = "";
  let supplierFormOpen = false;
  let newSupplierName = "";   // Desk #942: what was typed before "New supplier" was tapped

  function paintSupplier() {
    supplierHost.innerHTML = "";

    // Desk #942: "a dropdown like Category, with New supplier when none fits."
    const row = document.createElement("div");
    row.className = "pb-supplier-row";
    const pick = createSearchPick({
      value: supplierList.find((sp) => sp.id === selectedSupplierId)?.name || "",
      options: supplierList.map((sp) => ({ value: sp.id, label: sp.name, sub: sp.country || "" })),
      createLabel: "New supplier", clearLabel: "No supplier", placeholder: "Choose or type a supplier", ariaLabel: "Supplier for this product",
      onPick: (o) => { selectedSupplierId = o ? o.value : ""; supplierFormOpen = false; paintSupplier(); },
      onCreate: (typed) => { supplierFormOpen = true; newSupplierName = typed; paintSupplier(); el.querySelector(`#${ids.supName}`)?.focus(); },
    });
    pick.input.id = ids.supplier;
    row.appendChild(pick.el);
    if (supplierFormOpen) {
      const back = document.createElement("button");
      back.type = "button";
      back.className = "btn btn-secondary btn-sm";
      back.textContent = "Cancel new supplier";
      back.addEventListener("click", () => { supplierFormOpen = false; newSupplierName = ""; paintSupplier(); });
      row.appendChild(back);
    }
    supplierHost.appendChild(row);

    // Show what was chosen. A bare select says the name and nothing else, and
    // the reason to record a supplier at all is to be able to reach them.
    const chosen = supplierList.find((sp) => sp.id === selectedSupplierId);
    if (chosen && !supplierFormOpen) {
      const card = document.createElement("div");
      card.className = "pb-supplier-card";
      const bits = [
        chosen.contactName && `Contact: ${chosen.contactName}`,
        chosen.phone,
        chosen.email,
        [chosen.address, chosen.country].filter(Boolean).join(", "),
        chosen.refCode && `Ref ${chosen.refCode}`,
      ].filter(Boolean);
      card.innerHTML = bits.length
        ? bits.map((b) => `<span>${esc(b)}</span>`).join("")
        : `<span class="pf-hint">No contact details recorded for this supplier yet.</span>`;
      supplierHost.appendChild(card);
    }

    if (!supplierFormOpen) return;

    const form = document.createElement("div");
    form.className = "pb-supplier-new pf-grid";
    form.innerHTML = `
      <div class="pf-field pf-span-2">
        <label class="pf-label" for="${ids.supName}">Supplier name <span class="pf-required">required</span></label>
        <input class="input" id="${ids.supName}" autocomplete="off" placeholder="e.g. Zhejiang Textiles" value="${esc(newSupplierName)}">
        <p class="pf-error" data-for="${ids.supName}" hidden></p>
      </div>
      <div class="pf-field">
        <label class="pf-label" for="${ids.supContact}">Contact person <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supContact}" autocomplete="off">
      </div>
      <div class="pf-field">
        <label class="pf-label" for="${ids.supPhone}">Phone <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supPhone}" type="tel" autocomplete="off">
      </div>
      <div class="pf-field">
        <label class="pf-label" for="${ids.supEmail}">Email <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supEmail}" type="email" autocomplete="off">
      </div>
      <div class="pf-field">
        <label class="pf-label" for="${ids.supCountry}">Country <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supCountry}" autocomplete="off">
      </div>
      <div class="pf-field pf-span-2">
        <label class="pf-label" for="${ids.supAddress}">Address <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supAddress}" autocomplete="off">
      </div>
      <div class="pf-field pf-span-2">
        <label class="pf-label" for="${ids.supSells}">What they sell <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supSells}" autocomplete="off" placeholder="Denim, knitwear, outerwear — separate with commas">
      </div>
      <div class="pf-field pf-span-2">
        <label class="pf-label" for="${ids.supBrands}">Brands they carry <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supBrands}" autocomplete="off" placeholder="Separate with commas">
      </div>
      <div class="pf-field">
        <label class="pf-label" for="${ids.supRef}">Your reference <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supRef}" autocomplete="off">
      </div>
      <div class="pf-field pf-span-2">
        <label class="pf-label" for="${ids.supNotes}">Notes <span class="pf-optional">optional</span></label>
        <input class="input" id="${ids.supNotes}" autocomplete="off">
      </div>
      <p class="pf-hint pf-span-2">Trade terms, links and your own rating live on the Suppliers screen — this form keeps to what you need right now so you can get back to the product.</p>
    `;
    supplierHost.appendChild(form);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-sm";
    saveBtn.textContent = "Save supplier";
    saveBtn.addEventListener("click", async () => {
      const val = (k) => el.querySelector(`#${ids[k]}`)?.value || "";
      // Desk #942: only the name. Everything else can wait.
      if (!val("supName").trim()) {
        showError(ids.supName, "Give the supplier a name. The rest is optional.");
        el.querySelector(`#${ids.supName}`)?.focus();
        return;
      }
      if (typeof onCreateSupplier !== "function") {
        showError(ids.supName, "Suppliers cannot be created from here yet.");
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving…";
      const res = await onCreateSupplier({
        name: val("supName"), contactName: val("supContact"), phone: val("supPhone"),
        email: val("supEmail"), address: val("supAddress"), country: val("supCountry"),
        refCode: val("supRef"), notes: val("supNotes"),
        sells: val("supSells"), brands: val("supBrands"),
      });
      saveBtn.disabled = false;
      saveBtn.textContent = "Save supplier";
      if (!res?.ok) {
        // The database's own message, which names the real reason -- "you
        // already have a supplier called X" tells them to pick it instead.
        showError(ids.supName, res?.error || "Could not save that supplier.");
        return;
      }
      supplierList = supplierList.concat([res.supplier]).sort((a, b) => a.name.localeCompare(b.name));
      selectedSupplierId = res.supplier.id;   // created it, so it is the one they meant
      supplierFormOpen = false; newSupplierName = "";
      paintSupplier();
    });

    const actions = document.createElement("div");
    actions.className = "pb-supplier-actions";
    actions.appendChild(saveBtn);
    supplierHost.appendChild(actions);
  }

  // =========================================================================
  // SCANNING INTO THE GRID
  // =========================================================================
  // A cell is a colour+size, and the barcode belongs to that exact pair, so
  // "where does this scan go?" has to have one unambiguous answer at all
  // times. That answer is the AIMED cell, shown in words next to the scan bar
  // -- a scanner fires instantly and a code landing in an invisible or guessed
  // place is worse than no scanning at all.
  //
  // After a successful scan the aim advances to the next cell (next size, then
  // the first size of the next colour), which is what makes a run of scans
  // possible without touching the screen between them -- the same reason the
  // warehouse scan bar refocuses itself. It stops at the last cell rather than
  // wrapping: wrapping would quietly overwrite the first barcode with the last
  // scan, and an operator watching the label gun would not see it happen.
  // The aim now has a KIND, because there are three barcode tiers and a scan
  // has to land on exactly one of them. Guessing which level a code belongs to
  // is not possible from the code itself -- an EAN-13 for a whole style looks
  // identical to one for a single size -- so the operator points first and the
  // scan follows the pointer.
  let scanAim = null;      // { kind: "cell"|"colour"|"product", cid?, size? }
  let scanBarRef = null;   // the live scan bar, so a cell button can hand it focus

  function aimScanner(cid, size) {
    scanAim = { kind: "cell", cid, size };
    paintScanAim();
  }

  function aimColourScanner(cid) {
    scanAim = { kind: "colour", cid };
    paintScanAim();
  }

  function aimProductScanner() {
    scanAim = { kind: "product" };
    paintScanAim();
  }

  /** Every barcode currently on the form, across all three tiers, as
   *  { code, where } -- so a duplicate can be refused with the place it
   *  already lives rather than a bare "already used". */
  function allBarcodes() {
    const out = [];
    const prod = el.querySelector(`#${ids.barcode}`)?.value.trim();
    if (prod) out.push({ code: prod, where: "the whole product", kind: "product" });
    colours.forEach((c) => {
      if (c.barcode) out.push({ code: c.barcode, where: `${c.name || "a colour"} (whole colourway)`, kind: "colour", cid: c.id });
      c.sizes.forEach((size) => {
        const bc = c.cells[size]?.barcode;
        if (bc) out.push({ code: bc, where: `${c.name || "a colour"} · ${size}`, kind: "cell", cid: c.id, size });
      });
    });
    return out;
  }

  function cellSequence() {
    const seq = [];
    colours.forEach((c) => c.sizes.forEach((size) => seq.push({ cid: c.id, size })));
    return seq;
  }

  function paintScanAim() {
    const label = scanHost.querySelector("[data-scan-aim]");
    if (!label) return;
    const c = colours.find((x) => x.id === scanAim?.cid);
    if (!scanAim) label.textContent = "pick a cell first";
    else if (scanAim.kind === "product") label.textContent = "the whole product";
    else if (scanAim.kind === "colour") label.textContent = `${c?.name || "Unnamed colour"} — whole colourway`;
    else label.textContent = `${c?.name || "Unnamed colour"} · ${scanAim.size}`;

    gridHost.querySelectorAll(".pb-cell").forEach((n) => n.classList.remove("pb-cell-aimed"));
    gridHost.querySelectorAll(".pb-colour-barcode").forEach((n) => n.classList.remove("pb-aimed-field"));
    el.querySelector(`#${ids.barcode}`)?.classList.remove("pb-aimed-field");

    if (!scanAim) return;
    if (scanAim.kind === "product") {
      el.querySelector(`#${ids.barcode}`)?.classList.add("pb-aimed-field");
    } else if (scanAim.kind === "colour") {
      gridHost.querySelector(`[data-colour-barcode="${scanAim.cid}"]`)?.classList.add("pb-aimed-field");
    } else {
      const node = gridHost.querySelector(`[data-barcode-for="${scanAim.cid}|${scanAim.size}"]`);
      node?.closest(".pb-cell")?.classList.add("pb-cell-aimed");
    }
  }

  function applyScan(code) {
    const value = String(code || "").trim();
    if (!value) return;
    if (!scanAim) {
      setStatus("Tap the barcode box you are scanning into first, so the code has somewhere to go.", true);
      return;
    }

    // A barcode identifies exactly one thing, at exactly one level. The same
    // code on a colour AND on a size inside it would make a scan ambiguous in
    // the warehouse, which is the failure the tiers exist to avoid -- so the
    // clash is checked across ALL THREE tiers, not within one.
    const clash = allBarcodes().find((b) => {
      if (b.code.toLowerCase() !== value.toLowerCase()) return false;
      if (scanAim.kind === "product") return b.kind !== "product";
      if (scanAim.kind === "colour") return !(b.kind === "colour" && b.cid === scanAim.cid);
      return !(b.kind === "cell" && b.cid === scanAim.cid && b.size === scanAim.size);
    });
    if (clash) {
      setStatus(`${value} is already on ${clash.where}. Each barcode belongs to one thing.`, true);
      return;
    }

    if (scanAim.kind === "product") {
      const field = el.querySelector(`#${ids.barcode}`);
      if (field) field.value = value;
      setStatus(`${value} → the whole product.`, false);
      paintScanAim();
      return;
    }

    const c = colours.find((x) => x.id === scanAim.cid);
    if (!c) {
      setStatus("That colour is gone. Pick a barcode box and scan again.", true);
      scanAim = null; paintScanAim();
      return;
    }

    if (scanAim.kind === "colour") {
      c.barcode = value;
      const field = gridHost.querySelector(`[data-colour-barcode="${c.id}"]`);
      if (field) field.value = value;
      setStatus(`${value} → every size in ${c.name || "this colour"}.`, false);
      paintScanAim();
      return;
    }

    if (!c.sizes.includes(scanAim.size)) {
      // The aimed cell can disappear underneath the operator if the size list
      // was edited between scans. Refusing is right; silently retargeting
      // would put the code on a different garment than the one in their hand.
      setStatus("That cell is gone — the sizes changed. Tap a cell and scan again.", true);
      scanAim = null; paintScanAim();
      return;
    }

    c.cells[scanAim.size] = c.cells[scanAim.size] || { qty: 0, sku: "", barcode: "" };
    c.cells[scanAim.size].barcode = value;
    const field = gridHost.querySelector(`[data-barcode-for="${scanAim.cid}|${scanAim.size}"]`);
    if (field) field.value = value;

    const seq = cellSequence();
    const at = seq.findIndex((x) => x.cid === scanAim.cid && x.size === scanAim.size);
    const next = at >= 0 ? seq[at + 1] : null;
    setStatus(
      next
        ? `${value} → ${c.name || "colour"} · ${scanAim.size}. Next: ${(colours.find((x) => x.id === next.cid)?.name) || "colour"} · ${next.size}.`
        : `${value} → ${c.name || "colour"} · ${scanAim.size}. That was the last cell.`,
      false
    );
    if (next) {
      scanAim = { kind: "cell", cid: next.cid, size: next.size };
      const nc = colours.find((x) => x.id === next.cid);
      scanBarRef?.setPlaceholder(`Scan for ${nc?.name || "colour"} · ${next.size}…`);
    }
    paintScanAim();
  }

  function setStatus(text, isProblem) {
    const line = scanHost.querySelector("[data-scan-status]");
    if (!line) return;
    line.textContent = text;
    line.classList.toggle("pf-error-text", !!isProblem);
  }

  function paintScanner() {
    scanHost.innerHTML = "";
    if (!colours.length) return;

    const head = document.createElement("div");
    head.className = "pb-scan-head";
    head.innerHTML = `<span class="pf-label">Barcodes</span>
      <span class="pb-scan-aim">Scanning into: <strong data-scan-aim>pick a cell first</strong></span>`;
    scanHost.appendChild(head);

    // autofocus is off here: in the warehouse the operator's next act is
    // always another scan, but this bar sits in the middle of a form someone
    // is still typing into, and stealing focus would fight them.
    const bar = renderScanBar({
      placeholder: "Scan a barcode, or type it and press Enter…",
      onSubmit: applyScan,
      autofocus: false,
      compact: true,
    });
    scanBarRef = bar;
    scanHost.appendChild(bar.el);

    const line = document.createElement("p");
    line.className = "pf-hint";
    line.setAttribute("data-scan-status", "");
    line.textContent = "Optional. A hardware scanner types the code and presses Enter, so it just works here.";
    scanHost.appendChild(line);

    paintScanAim();
  }

  // ===========================================================================
  // WHERE IS THIS STOCK?                                             (CR-0006)
  // ===========================================================================
  // One block per item that HAS opening stock, each listing every warehouse.
  // The running total is shown against the number typed in the grid, and it
  // says so out loud the moment they disagree -- because the failure this
  // prevents is not a crash, it is a stock count that is quietly wrong.
  function paintWarehouses() {
    // A wholesaler with one warehouse must never see this. It would be a
    // screen whose only possible answer is the one they already gave.
    const real = locations.filter((l) => l.id);
    if (real.length < 2) { whHost.hidden = true; whHost.innerHTML = ""; return; }

    const withStock = [];
    colours.forEach((c) => c.sizes.forEach((size) => {
      const cell = c.cells[size];
      const qty = Number(cell?.qty) || 0;
      if (qty > 0) withStock.push({ c, size, qty, key: c.id + "|" + size });
    }));
    if (!withStock.length) { whHost.hidden = true; whHost.innerHTML = ""; return; }

    whHost.hidden = false;
    whHost.innerHTML = `<div class="pf-section-head"><h4>Where is this stock?</h4>
      <p>Split each item across your warehouses. Leave one alone and it all goes to the default.</p></div>`;

    withStock.forEach(({ c, size, qty, key }) => {
      const rows = stockSplit[key] || [];
      const allocated = rows.reduce((s2, r) => s2 + (Number(r.qty) || 0), 0);
      const box = document.createElement("div");
      box.className = "pb-wh-item";
      const matches = rows.length === 0 || allocated === qty;
      box.innerHTML = `<div class="pb-wh-head">
          <span class="pb-colour-dot" style="background:${esc(c.hex)}"></span>
          <span class="pb-wh-name">${esc(c.name || "colour")} · ${esc(size)}</span>
          <span class="pb-wh-tot${matches ? "" : " pb-wh-bad"}">${
            rows.length ? `${allocated} of ${qty}` : `${qty} pieces`}</span>
        </div>`;
      const list = document.createElement("div");
      list.className = "pb-wh-list";
      real.forEach((loc) => {
        const cur = rows.find((r) => r.locationId === loc.id);
        const row = document.createElement("label");
        row.className = "pb-wh-row";
        row.innerHTML = `<span class="pb-wh-loc">${esc(loc.name)}${loc.is_default ? " (default)" : ""}</span>`;
        const inp = document.createElement("input");
        inp.type = "number"; inp.min = "0"; inp.className = "input pb-wh-qty";
        inp.value = cur ? String(cur.qty) : "";
        inp.placeholder = "0";
        inp.setAttribute("aria-label", `Pieces of ${c.name || "colour"} ${size} in ${loc.name}`);
        inp.addEventListener("input", () => {
          const n = Number(inp.value);
          const next = (stockSplit[key] || []).filter((r) => r.locationId !== loc.id);
          if (Number.isFinite(n) && n > 0) next.push({ locationId: loc.id, qty: n });
          if (next.length) stockSplit[key] = next; else delete stockSplit[key];
          // Repaint only the running total, not the whole block -- rebuilding
          // the inputs would steal focus on every keystroke.
          const tot = box.querySelector(".pb-wh-tot");
          const rows2 = stockSplit[key] || [];
          const sum = rows2.reduce((s2, r) => s2 + (Number(r.qty) || 0), 0);
          tot.textContent = rows2.length ? `${sum} of ${qty}` : `${qty} pieces`;
          tot.classList.toggle("pb-wh-bad", rows2.length > 0 && sum !== qty);
        });
        row.appendChild(inp);
        list.appendChild(row);
      });
      box.appendChild(list);
      whHost.appendChild(box);
    });
  }

  function paintGrid() {
    // Deferred: paintWarehouses reads the cells this function is about to
    // rebuild, so it runs after, not during.
    setTimeout(paintWarehouses, 0);
    if (!bulk.hasFocus()) bulk.paint();   // Desk #937
    paintLock();   // Desk #942
    gridHost.innerHTML = "";
    if (!colours.length) {
      const p = document.createElement("p");
      p.className = "pf-hint";
      p.textContent = "Add a colour and the stock grid appears here.";
      gridHost.appendChild(p);
      return;
    }

    colours.forEach((c) => {
      reconcile(c);
      const block = document.createElement("div");
      block.className = "pb-grid-row";

      const head = document.createElement("div");
      head.className = "pb-grid-head";
      head.innerHTML = `
        <span class="pb-colour-dot" style="background:${esc(c.hex)}"></span>
        <strong>${esc(c.name || "Unnamed colour")}</strong>
        <span class="pb-grid-total" data-total="${c.id}">0</span>
      `;
      // Starts a run at this colour's first size. Each scan advances to the
      // next size on its own, so a colour with six sizes is one button press
      // and six trigger pulls rather than twelve alternating actions.
      const cbWrap = document.createElement("div");
      cbWrap.className = "pb-colour-bc";
      const cbLabel = document.createElement("span");
      cbLabel.className = "pf-label";
      cbLabel.textContent = "Barcode for this colour";
      const cbInput = document.createElement("input");
      cbInput.className = "input pb-colour-barcode";
      cbInput.autocomplete = "off";
      cbInput.placeholder = "Covers every size in this colour";
      cbInput.value = c.barcode || "";
      cbInput.dataset.colourBarcode = c.id;
      cbInput.setAttribute("aria-label", `Barcode for ${c.name || "this colour"}`);
      cbInput.addEventListener("input", () => { c.barcode = cbInput.value.trim(); });
      cbInput.addEventListener("focus", () => aimColourScanner(c.id));
      const cbScan = document.createElement("button");
      cbScan.type = "button";
      cbScan.className = "btn btn-secondary btn-xs";
      cbScan.textContent = "Scan";
      cbScan.dataset.scanColour = c.id;
      cbScan.setAttribute("aria-label", `Scan the barcode for ${c.name || "this colour"}`);
      cbScan.addEventListener("click", () => {
        aimColourScanner(c.id);
        scanBarRef?.setPlaceholder(`Scan for the whole ${c.name || "colour"} colourway…`);
        scanBarRef?.refocus();
        scanHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      const cbRow = document.createElement("div");
      cbRow.className = "pb-cell-bc";
      cbRow.appendChild(cbInput);
      cbRow.appendChild(cbScan);
      cbWrap.appendChild(cbLabel);
      cbWrap.appendChild(cbRow);

      const runBtn = document.createElement("button");
      runBtn.type = "button";
      runBtn.className = "btn btn-secondary btn-xs pb-grid-scanall";
      runBtn.textContent = "Scan sizes";
      runBtn.dataset.scanRun = c.id;
      runBtn.setAttribute("aria-label", `Scan barcodes for every size of ${c.name || "this colour"}`);
      runBtn.addEventListener("click", () => {
        if (!c.sizes.length) return;
        aimScanner(c.id, c.sizes[0]);
        scanBarRef?.setPlaceholder(`Scan for ${c.name || "colour"} · ${c.sizes[0]}…`);
        scanBarRef?.refocus();
        scanHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      head.appendChild(runBtn);
      block.appendChild(head);
      block.appendChild(cbWrap);

      const sizeField = document.createElement("div");
      sizeField.className = "pb-grid-sizes";
      const sizeInput = document.createElement("input");
      sizeInput.className = "input";
      sizeInput.value = c.sizes.join(", ");
      sizeInput.setAttribute("aria-label", `Sizes for ${c.name || "this colour"}`);
      sizeInput.addEventListener("change", () => {
        c.sizes = parseSizes(sizeInput.value);
        // Marking it custom is what stops a later preset click wiping it.
        c.custom = c.sizes.join(",") !== defaultSizes.join(",");
        reconcile(c);
        paintGrid();
      });
      const lbl = document.createElement("span");
      lbl.className = "pf-label";
      lbl.textContent = "Sizes";
      sizeField.appendChild(lbl);
      sizeField.appendChild(sizeInput);
      block.appendChild(sizeField);

      const cells = document.createElement("div");
      cells.className = "pb-cells";
      c.sizes.forEach((size) => {
        const cell = document.createElement("label");
        cell.className = "pb-cell";
        const inputId = nid();
        cell.innerHTML = `<span class="pb-cell-size">${esc(size)}</span>`;
        // On CREATE this is opening stock. On EDIT it is not editable, and
        // saying so is the point.
        //
        // Stock only ever moves through receive/adjust/transfer RPCs -- the
        // architecture rule is that nothing writes v2_inventory_balances
        // directly, so a number typed here on an existing product had no path
        // to the database and was silently dropped on save. A box that accepts
        // a number and discards it is worse than no box: the operator watches
        // themselves type 40, clicks Save, is told it saved, and finds 0.
        if (!stockOpen) {
          // Desk #942: read-only until "Set quantity" is pressed.
          const x = c.cells[size] || {}, shown = document.createElement("span");
          shown.className = "pb-cell-locked";
          shown.dataset.lockedQty = `${c.id}|${size}`;
          shown.innerHTML = `${Number(x.qty) || 0}${isEdit && x.add ? ` <em>+${x.add}</em>` : ""}`;
          shown.setAttribute("aria-label", `${c.name || "colour"} ${size}: ${Number(x.qty) || 0} pieces`);
          cell.appendChild(shown);
        } else if (isEdit) {
          // CHANGED 20 Aug 2026. This used to be a plain <span> whose only
          // explanation was a hover title -- invisible on a phone, missed on
          // desktop. Hadi hit it: "I can't update the amount on hand."
          //
          // The rule it enforces is right and stays: stock only ever moves
          // through receive/adjust/transfer so every change carries a reason
          // and a timestamp. What was wrong is that the form said "no"
          // without saying where "yes" lives. Now it is a button that goes
          // there. Same rule, no dead end.
          const held = document.createElement("button");
          held.type = "button";
          held.className = "pb-cell-onhand";
          const n = c.cells[size]?.qty ?? 0;
          held.textContent = `${n} on hand`;
          held.title = onOpenStock
            ? "Stock changes through Receive & transfer so every movement is dated and explained. Tap to receive stock into this size without leaving this form."
            : "Stock changes through Receive & transfer so every movement is dated and explained. Close this form and open Inventory to change it.";
          held.style.cssText = "background:none;border:0;padding:2px 4px;font:inherit;color:inherit;cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px;";
          held.dataset.onhandFor = `${c.id}|${size}`;
          held.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            // NEVER navigate from inside this form. See onOpenStock above.
            //
            // The host opens the receive dialog on top of this one -- the modal
            // stack handles two dialogs deep, so the form is still underneath,
            // still holding everything typed into it, when the receipt is done.
            if (onOpenStock) {
              onOpenStock({
                colourName: c.name,
                hex: c.hex,
                size,
                sku: c.cells[size]?.sku || "",
                onHand: n,
              });
              return;
            }
            // No host handler (an older caller). Explain rather than move --
            // an unhandled click is annoying, a silent navigation that
            // strands this dialog is a bug.
            toast("Stock is changed in Inventory → Stock, so every movement is dated and explained. Close this form to go there.", { type: "info" });
          });
          cell.appendChild(held);
          const addWrap = document.createElement("span");
          addWrap.className = "pb-cell-add";
          addWrap.innerHTML = `<span aria-hidden="true">+</span>`;
          const addIn = document.createElement("input");
          addIn.className = "input"; addIn.inputMode = "numeric"; addIn.autocomplete = "off"; addIn.placeholder = "0";
          addIn.dataset.cellQty = `${c.id}|${size}`;
          addIn.value = String(c.cells[size]?.add || "");
          addIn.setAttribute("aria-label", `Pieces to add to ${c.name || "colour"} ${size}`);
          addIn.addEventListener("input", () => {
            c.cells[size] = { ...(c.cells[size] || { qty: 0, sku: "", barcode: "" }), add: Math.max(0, parseInt(addIn.value.replace(/[^0-9]/g, ""), 10) || 0) };
            updateTotal(c); bulk.paintCount();
          });
          addWrap.appendChild(addIn);
          cell.appendChild(addWrap);
        } else {
          const qty = document.createElement("input");
          qty.className = "input";
          qty.type = "number";
          qty.min = "0";
          qty.step = "1";
          qty.inputMode = "numeric";
          qty.id = inputId;
          qty.value = String(c.cells[size]?.qty ?? 0);
          qty.dataset.cellQty = `${c.id}|${size}`;
          qty.setAttribute("aria-label", `${c.name || "colour"} ${size} opening quantity`);
          qty.addEventListener("input", () => {
            c.cells[size] = c.cells[size] || { qty: 0, sku: "", barcode: "" };
            c.cells[size].qty = Math.max(0, parseInt(qty.value, 10) || 0);
            // CR-0006: the warehouse step follows the grid. An item that just
            // gained stock needs a block; one that just lost it must not keep
            // a stale split pointing at a quantity that no longer exists.
            paintWarehouses();
            updateTotal(c);
            bulk.paintCount();
          });
          qty.addEventListener("focus", () => aimScanner(c.id, size));
          cell.appendChild(qty);
        }

        // The barcode that will be printed on THIS colour+size. It is a
        // separate field from the code/SKU on purpose (migration 016): a SKU
        // is the wholesaler's own readable identifier, a barcode is whatever
        // the UPC/EAN label actually carries, and they are usually different
        // strings. Typing here works; scanning fills it without typing.
        const bc = document.createElement("input");
        bc.className = "input pb-cell-barcode";
        bc.type = "text";
        bc.autocomplete = "off";
        bc.placeholder = "Barcode";
        bc.value = c.cells[size]?.barcode || "";
        bc.dataset.barcodeFor = `${c.id}|${size}`;
        bc.setAttribute("aria-label", `${c.name || "colour"} ${size} barcode`);
        bc.addEventListener("input", () => {
          c.cells[size] = c.cells[size] || { qty: 0, sku: "", barcode: "" };
          c.cells[size].barcode = bc.value.trim();
        });
        bc.addEventListener("focus", () => aimScanner(c.id, size));

        const bcRow = document.createElement("div");
        bcRow.className = "pb-cell-bc";
        bcRow.appendChild(bc);

        // Hadi asked for a scan button on each barcode box. It aims at THIS
        // cell and hands focus to the scan bar, which is what a hardware
        // scanner needs -- those devices type into whatever is focused and
        // press Enter, so "focus the right field" IS the whole integration.
        // The camera path, where the browser has one, lives on the scan bar's
        // own button rather than being duplicated 30 times down the grid.
        const scanBtn = document.createElement("button");
        scanBtn.type = "button";
        scanBtn.className = "btn btn-secondary btn-xs pb-cell-scan";
        scanBtn.textContent = "Scan";
        scanBtn.dataset.scanFor = `${c.id}|${size}`;
        scanBtn.setAttribute("aria-label", `Scan a barcode for ${c.name || "this colour"} ${size}`);
        scanBtn.addEventListener("click", () => {
          aimScanner(c.id, size);
          scanBarRef?.setPlaceholder(`Scan for ${c.name || "colour"} · ${size}…`);
          scanBarRef?.refocus();
          scanHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
        bcRow.appendChild(scanBtn);
        cell.appendChild(bcRow);

        cells.appendChild(cell);
      });
      block.appendChild(cells);
      gridHost.appendChild(block);
      updateTotal(c);
    });

    const note = document.createElement("p");
    note.className = "pf-hint";
    note.textContent =
      "Every size you list becomes a variant, whether or not it has stock. Leave a size out of a colour if you do not carry it.";
    gridHost.appendChild(note);

    // The grid is rebuilt wholesale on every change, so the aim has to be
    // re-checked against what now exists rather than assumed to still be valid.
    if (scanAim?.kind === "cell" &&
        !colours.find((x) => x.id === scanAim.cid && x.sizes.includes(scanAim.size))) {
      scanAim = null;
    }
    if (scanAim?.kind === "colour" && !colours.find((x) => x.id === scanAim.cid)) {
      scanAim = null;
    }
    paintScanner();
  }

  function updateTotal(c) {
    const t = Object.values(c.cells).reduce((a, v) => a + (v.qty || 0), 0);
    const plus = Object.values(c.cells).reduce((a, v) => a + (v.add || 0), 0);   // Desk #937: pieces about to be added
    const node = el.querySelector(`[data-total="${c.id}"]`);
    if (node) node.textContent = `${t} unit${t === 1 ? "" : "s"}${plus ? ` + ${plus} to add` : ""}`;
  }

  // =========================================================================
  // VALIDATE + SUBMIT
  // =========================================================================
  function showError(key, message) {
    const p = el.querySelector(`.pf-error[data-for="${key}"]`);
    if (!p) return;
    p.textContent = message;
    p.hidden = !message;
  }
  function clearErrors() {
    el.querySelectorAll(".pf-error").forEach((p) => { p.hidden = true; p.textContent = ""; });
  }

  /** Flattens the grid into the flat variant list createProduct already takes.
   *  The grid is an ENTRY SURFACE, not a second data model -- one shape all
   *  the way to the database. */
  function toVariants() {
    const out = [];
    colours.forEach((c) => {
      c.sizes.forEach((size) => {
        const cell = c.cells[size] || { qty: 0 };
        out.push({
          sku: (cell.sku || autoSku(c, size)).trim(),
          color: c.name.trim(),
          colorHex: c.hex,
          size,
          barcode: cell.barcode || "",
          openingStock: cell.qty || 0,
          addStock: isEdit ? cell.add || 0 : 0,   // Desk #937
          variantId: cell.variantId || null,      // Desk #937: renaming a colour keeps the same item, its stock and its orders
        });
      });
    });
    return out;
  }

  function readDraft() {
    const v = (id) => el.querySelector(`#${id}`).value;
    const variants = toVariants();
    const price = v(ids.price), cost = v(ids.cost), retail = v(ids.retail);
    return {
      code: v(ids.code).trim(),            // Chat 4 (144)
      material: v(ids.material).trim(),    // Chat 4 (144)
      name: v(ids.name).trim(),
      description: v(ids.desc).trim(),
      category: v(ids.cat).trim(),
      sellingModel: v(ids.model),
      locationId: v(ids.loc) || null,
      // Only NEWLY picked files. In edit mode the strip also holds photos that
      // are already in storage; they have a url and no File, and handing a
      // null to the uploader would fail a save for a photo that is fine.
      photos: photos.filter((p) => p.file && !p.savedUrl).map((p) => p.file),
      // The WHOLE strip, in the order it is on screen: existing photos keep
      // their url, new ones carry the File. Creating a product only needs the
      // new files above, but editing one needs the order and the deletions
      // too -- "Make main" and the × button were doing nothing on save,
      // because a list of new files cannot express "this one was removed" or
      // "these two swapped places".
      photoStrip: photos.map((p) => (p.savedUrl ? { url: p.savedUrl, kind: p.kind || "photo" } : p.file ? { file: p.file, kind: p.kind || "photo" } : { url: p.url, kind: p.kind || kindOf(p.url) })),
      photosOpened: isEdit ? openedWith : undefined,   // 173: what this form opened with — a picture that arrived since is never counted as removed
      id: savedProductId || draftId || undefined,   // Desk #942: the product is created with the id its pictures went up under
      productId: savedProductId,                    // Desk #942: set = this product exists, so saving UPDATES it
      hideCloseups,
      showIn: showIn.value(),   // 174: storefront ids, or null when nothing was changed
      stockNote: bulk.invoice() ? `Invoice of ${bulk.invoice()} pieces` : "",
      supplierId: selectedSupplierId || null,
      barcode: v(ids.barcode).trim(),
      // CR-0006. Keyed by SKU, because that is what the server matches on --
      // the form's internal colour ids mean nothing to it.
      stockSplit: Object.entries(stockSplit).map(([key, allocations]) => {
        const [cid, size] = key.split("|");
        const c = colours.find((x) => x.id === cid);
        return { sku: (c?.cells?.[size]?.sku || "").trim(), allocations };
      }).filter((r) => r.sku),
      colourBarcodes: colours
        .filter((c) => (c.barcode || "").trim())
        .map((c) => ({ color: c.name.trim(), barcode: c.barcode.trim() })),
      // CR-0004. THIS LINE IS THE FIX.
      //
      // The form has recorded which photograph each colour came from since the
      // day the eyedropper was written. readDraft() never sent it, so both save
      // paths fell back to writing one gallery onto every variant -- and the
      // buyer card's "the picture follows the swatch" could never show a
      // difference, because there was never a difference to show.
      //
      // Photos are identified by POSITION IN THE STRIP, not by the form's
      // internal ids, because that is the only thing the server also sees: the
      // upload loop walks the strip in order and hands back a url per position.
      // Ids would have to be mapped twice and could drift once.
      coloursPhotos: colours.map((c) => {
        syncPhotoIds(c);
        return {
          colour: c.name.trim(),
          photoIndexes: c.photoIds
            .map((id) => photos.findIndex((p) => p.id === id))
            .filter((i) => i >= 0),
        };
      }),
      // Product-level pricing spread onto every variant -- see the header.
      variants: variants.map((x) => ({ ...x, price, cost, retailPrice: retail })),
    };
  }

  function validate(draft) {
    clearErrors();
    let bad = null;
    if (!draft.name) { showError(ids.name, "Every product needs a name."); bad = ids.name; }
    if (!colours.length) {
      showError("colours", "Add at least one colour — that is what the grid is built from.");
      bad = bad || "colours";
    }
    const unnamed = colours.filter((c) => !c.name.trim());
    if (unnamed.length) {
      showError("colours", `Name ${unnamed.length === 1 ? "the colour" : `all ${unnamed.length} colours`} before saving — buyers see these names.`);
      bad = bad || "colours";
      el.querySelector(`[data-colour-name="${unnamed[0].id}"]`)?.focus();
    }
    const dupes = new Set();
    const seen = new Set();
    draft.variants.forEach((x) => {
      const k = x.sku.toLowerCase();
      if (seen.has(k)) dupes.add(x.sku);
      seen.add(k);
    });
    if (dupes.size) {
      showError("colours", `Two variants ended up with the same code (${[...dupes][0]}). Rename a colour or a size so they differ.`);
      bad = bad || "colours";
    }
    if (draft.variants.length === 0) {
      showError("colours", "No sizes listed, so there is nothing to create.");
      bad = bad || "colours";
    }
    // applyScan already refuses a duplicate at the moment it is scanned, but a
    // barcode can also be TYPED straight into a cell, which never goes through
    // applyScan. The database has a unique index on barcode (migration 016), so
    // without this the save reaches Postgres and comes back as a constraint
    // violation naming neither of the two cells involved.
    const seenCodes = new Map();
    const codeDupes = new Set();
    draft.variants.forEach((x) => {
      const code = (x.barcode || "").trim().toLowerCase();
      if (!code) return;
      if (seenCodes.has(code)) codeDupes.add(x.barcode.trim());
      seenCodes.set(code, `${x.color} · ${x.size}`);
    });
    if (codeDupes.size) {
      showError("colours", `Barcode ${[...codeDupes][0]} is on more than one variant. Each barcode belongs to exactly one colour and size.`);
      bad = bad || "colours";
    }
    if (draft.variants[0]?.price !== "" && Number(draft.variants[0]?.price) < 0) {
      showError(ids.price, "A price cannot be negative."); bad = bad || ids.price;
    }
    if (bad && el.querySelector(`#${bad}`)) {
      el.querySelector(`#${bad}`).focus();
      el.querySelector(`#${bad}`).scrollIntoView({ block: "center", behavior: "smooth" });
    }
    return !bad;
  }

  $("#pb-cancel").addEventListener("click", () => { photos.forEach(dropUpload); onCancel(); });   // Desk #942: what was not saved leaves no pictures behind
  // ==========================================================================
  // "How it sells" -> what you have to do about it            Batch 8D, 23 Aug
  // ==========================================================================
  // THE BUG THIS EXISTS FOR, which is bigger than the missing button:
  //
  // v2_enforce_selling_model refuses any LOOSE order for a ratio, prepack or
  // series product -- "choose a colour and a number of packs rather than
  // individual sizes". If the product has no pack, the buyer cannot choose one
  // either. It is refused BOTH ways: silently unsellable.
  //
  // Measured on production, 23 Aug 2026, on Hadi's own wholesaler:
  //     guyhj    ratio     28 variants   0 packs
  //     htfd     prepack   18 variants   0 packs
  //
  // Both unorderable from the moment their model was set. Picking "Ratio" in
  // this very form is what did it, and this form said nothing.
  //
  // So this section is not decoration. It is the only place the consequence of
  // that dropdown is ever stated.
  //
  // SERIES IS DELIBERATELY DIFFERENT. Migration 029 defines a series as "a
  // pack whose components are every live variant at one unit each" -- there is
  // no curve and no choice, so there is nothing for a human to build.
  // Migration 079 generates it with a trigger. Offering a button here would be
  // a button with exactly one possible answer, and pressing it would teach
  // people that series needs attention when it does not.
  const setupHost = $("#pb-selling-setup");
  const SETUP = {
    ratio:   { title: "Ratio packs",
               btn: "Set ratios",
               why: "A ratio is the size curve a buyer orders in — 1-2-3-3-2-1 across 36 to 46, say. Write it once and apply it to every colour. You can save as many as you like and reuse them on other products." },
    prepack: { title: "Prepacks",
               btn: "Set prepacks",
               why: "A prepack is a fixed carton a buyer orders as one line. You decide exactly what is inside it." },
  };

  let savedProductId = isEdit ? (initial?.id || null) : null;

  function paintSellingSetup() {
    const model = el.querySelector(`#${ids.model}`)?.value || "open";
    setupHost.innerHTML = "";

    if (model === "open") { setupHost.hidden = true; return; }
    setupHost.hidden = false;

    if (model === "series") {
      setupHost.innerHTML = `
        <div class="pf-section-head"><h4>Full series</h4></div>
        <p class="pf-hint">Nothing to set up. A series is every colour and every size together, one of each —
        so the pack is built and kept in step automatically as you add or remove sizes.
        Buyers order whole series only.</p>`;
      return;
    }

    const cfg = SETUP[model];
    if (!cfg) { setupHost.hidden = true; return; }

    const head = document.createElement("div");
    head.className = "pf-section-head";
    head.innerHTML = `<h4>${esc(cfg.title)}</h4><p>${esc(cfg.why)}</p>`;
    setupHost.appendChild(head);

    // The warning is the point. Say the consequence, not the rule.
    const warn = document.createElement("p");
    warn.className = "pf-setup-warn";
    warn.textContent = savedProductId
      ? `Until this product has at least one ${model === "ratio" ? "ratio" : "prepack"}, buyers cannot order it at all — the server refuses loose sizes for this selling model, and there is nothing else for them to choose.`
      : `Heads up: once this is created, buyers cannot order it until you set ${model === "ratio" ? "at least one ratio" : "at least one prepack"}. The server refuses loose sizes for this selling model.`;
    setupHost.appendChild(warn);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-primary";
    btn.id = "pb-open-selling-setup";
    btn.textContent = cfg.btn;
    // CHANGED 23 Aug 2026 (Batch 8E). This used to be `disabled` on a new
    // product, with a caption explaining that a ratio has to belong to a
    // product row. The reasoning was right; the button was still wrong.
    //
    // Hadi: "the button to set a ratio is broken and doesn't allow me to do
    // anything. Like, it's faded out, and whenever I hover over it, it gives
    // me the stop sign."
    //
    // A greyed button with a no-entry cursor reads as BROKEN. Nobody reads the
    // caption underneath to discover it is merely early. The button now does
    // the missing step instead of refusing: it saves the product, then opens
    // the builder.
    btn.addEventListener("click", async () => {
      if (typeof onOpenSellingSetup !== "function") return;
      if (savedProductId) { onOpenSellingSetup(savedProductId, model); return; }

      // No product row yet -- make one. Same save path as the Save button, so
      // the same validation, the same photo upload, the same error handling.
      btn.disabled = true;
      const was = btn.textContent;
      btn.textContent = "Saving the product first\u2026";
      const res = await doSave();
      btn.disabled = false;
      btn.textContent = was;
      // doSave() has already put the reason on screen if it failed, and
      // validate() has already marked the offending field. Saying nothing more
      // here is deliberate: two messages for one problem is worse than one,
      // and the second would be the vaguer of the two.
      if (res?.ok && res.productId) onOpenSellingSetup(res.productId, model);
    });
    setupHost.appendChild(btn);

    if (!savedProductId) {
      const note = document.createElement("p");
      note.className = "pf-hint";
      note.textContent = "This saves the product first, then opens the builder.";
      setupHost.appendChild(note);
    }
  }

  el.querySelector(`#${ids.model}`).addEventListener("change", paintSellingSetup);

  /**
   * Desk #942. The product exists now. Same form, same typing, but it is its EDITOR: the next save updates it. What was
   * opening stock is stock on hand, the pictures are the product's own, and each cell knows its item — so nothing is
   * added, uploaded or created a second time.
   */
  function becomeEditor(result) {
    savedProductId = result.productId;
    isEdit = true;
    const made = new Map((result.variants || []).map((v) => [`${String(v.color || "").trim().toLowerCase()}|${String(v.size || "").trim().toLowerCase()}`, v]));
    colours.forEach((c) => c.sizes.forEach((s) => {
      const cell = (c.cells[s] ||= { qty: 0, sku: "", barcode: "" });
      const v = made.get(`${c.name.trim().toLowerCase()}|${s.trim().toLowerCase()}`);
      if (v) { cell.variantId = v.id; cell.sku = v.sku || cell.sku; }
      cell.add = 0;
    }));
    Object.keys(stockSplit).forEach((k) => { delete stockSplit[k]; });
    (result.photoUrls || []).forEach((url, i) => { const p = photos[i]; if (p && url && !p.savedUrl) { p.savedUrl = url; p.up = "done"; } });
    openedWith = photos.map((p) => p.savedUrl || (p.file ? null : p.url)).filter(Boolean);
    bulk.reset(); stockOpen = false;
    el.querySelector(".detail-card-head h3").textContent = "Edit product";
    el.querySelector(".detail-card-head p").textContent = "This product is saved and on your website. Change anything and save again — it stays the same product.";
    el.dataset.productId = savedProductId;
    paintPhotos(); paintGrid();
  }

  /**
   * Save the form. Extracted from the Save button's listener on 23 Aug 2026
   * (Batch 8E) so that "Set ratios" can ALSO reach it.
   *
   * Hadi: "the button to set a ratio is broken and doesn't allow me to do
   * anything. Like, it's faded out, and whenever I hover over it, it gives me
   * the stop sign."
   *
   * It was disabled on purpose, because a ratio has to belong to a product row
   * and on a NEW product there is not one yet. That reasoning is sound and the
   * result was still wrong: a greyed-out button with a no-entry cursor reads
   * as BROKEN, not as "not yet". The explanation underneath it does not help,
   * because nobody reads a caption to find out why a button is dead.
   *
   * So the button no longer refuses. It does the missing step itself: saves
   * the product, then opens the builder. That is what "Set ratios" says it
   * will do, and a button should do what it says rather than explain why it
   * cannot.
   *
   * @returns {Promise<{ok:boolean, productId?:string}>}
   */
  let saving = false;
  async function doSave() {
    if (saving) return { ok: false };   // Desk #942: two quick presses are one save
    let draft = readDraft();
    if (!validate(draft)) return { ok: false };

    // The invoice check (Desk #937), as a question since Desk #942: "warn him to fix it, with a Continue anyway option".
    const inv = bulk.check();
    if (inv.state === "short" || inv.state === "over") {
      const n = Math.abs(inv.diff);
      const go = await confirmAction({
        title: `${bulk.entered()} of ${bulk.invoice()} pieces`,
        body: `You entered ${n} piece${n === 1 ? "" : "s"} ${inv.state === "short" ? "less than" : "more than"} the invoice says. Fix the quantities, or continue if the invoice is the one that is wrong.`,
        confirmLabel: "Continue anyway", cancelLabel: "Fix the quantities", preferCancel: true,
      });
      if (!go) {
        stockOpen = true; paintGrid();
        lock.scrollIntoView({ block: "start", behavior: "smooth" });
        return { ok: false };
      }
    }

    const save = $("#pb-save");
    saving = true;
    save.disabled = true;
    save.textContent = isEdit ? "Saving…" : "Creating…";
    status.hidden = false;
    status.className = "pf-status";
    status.textContent = isEdit ? "Saving…" : `Creating ${draft.variants.length} variants…`;
    // Desk #942: most pictures are up already; wait only for the ones still on their way, then read the form again so
    // the draft carries their addresses.
    await uploads.settle(photos, (m) => { status.textContent = m; });
    draft = readDraft();
    const wasNew = !isEdit;

    let result;
    try {
      result = await onSubmit({ ...draft, onProgress: (m) => { status.textContent = m; } });
    } catch (err) {
      result = { ok: false, error: err?.message || "Something went wrong." };
    }
    saving = false;
    // Desk #942: from here on this form edits that product — whatever else went wrong after it was made.
    if (wasNew && result?.productId) becomeEditor(result);

    save.disabled = false;
    // FIXED 23 Aug 2026 (Batch 8D): this said "Create product" unconditionally,
    // so saving an EDIT relabelled the button to Create -- press it again and
    // you would reasonably expect a second product.
    save.textContent = isEdit ? "Save changes" : "Create product";
    if (!result?.ok) {
      status.className = "pf-status pf-status-error";
      status.textContent = result?.error || (isEdit ? "Could not save the changes." : "Could not create the product.");
      return { ok: false };
    }
    status.className = "pf-status pf-status-ok";
    status.textContent = result.message || (isEdit ? "Saved." : "Created.");

    // The product now exists, so the ratio/prepack button has something to
    // attach to. Turn it on where the person is already looking, rather than
    // making them find their way back to a card action to finish the job they
    // are visibly in the middle of.
    if (!savedProductId && result.productId) savedProductId = result.productId;
    await applyPendingCuts(cutState, colours, savedProductId);   // 13 Dec 2026, Desk #823: cut-outs made before the product existed
    if (savedProductId) mountMainPhoto(mainPhotoHost(el, $("#pb-save")), savedProductId, { strip: false }).catch(() => {});   // Desk #826
    if (savedProductId) mountBestTick(bestTickHost(el, $("#pb-save")), savedProductId).catch(() => {});   // Desk #829
    paintColours();
    const model = el.querySelector(`#${ids.model}`)?.value || "open";
    if (savedProductId && (model === "ratio" || model === "prepack")) {
      paintSellingSetup();
      const openBtn = el.querySelector("#pb-open-selling-setup");
      if (openBtn) {
        status.textContent = `${status.textContent} Now set ${model === "ratio" ? "its ratios" : "its prepacks"} — buyers cannot order it until you do.`;
        openBtn.scrollIntoView({ block: "center", behavior: "smooth" });
        openBtn.focus();
      }
    }
    return { ok: true, productId: savedProductId };
  }

  // ---- Show in (174, Desk #937): which storefronts this product is on ----
  const showIn = { value: () => null };
  if (loadStorefronts) {
    ensurePicksCss();
    Promise.resolve(loadStorefronts()).then((list) => {
      if (!list?.length) return;
      const host = $("#pb-showin");
      host.hidden = false;
      host.innerHTML = `<div class="pf-section-head"><h4>Show in</h4><p>The websites this product is on.</p></div>`
        + list.map((s) => `<label class="showin-row"><input type="checkbox" value="${esc(s.id)}"${s.shown ? " checked" : ""}><span><bdi>${esc(s.name)}</bdi>${s.active ? "" : " <small>Off</small>"}</span></label>`).join("");
      const read = () => [...host.querySelectorAll("input:checked")].map((i) => i.value);
      const start = read().join();
      showIn.value = () => (read().join() === start ? null : read());
    }).catch(() => { /* the product still saves; it stays where it was */ });
  }
  $("#pb-save").addEventListener("click", () => { doSave(); });
  // Desk #937: each colour and size has its own barcode — typed, scanned, or made here. Only empty ones are filled.
  if (isEdit && onMakeBarcodes) {
    const mk = $("#pb-make-codes");
    mk.hidden = false;
    mk.addEventListener("click", async () => {
      mk.disabled = true;
      const made = new Map((await onMakeBarcodes() || []).map((r) => [r.variantId, r.barcode]));
      let n = 0;
      colours.forEach((c) => Object.values(c.cells).forEach((x) => { if (!x.barcode && made.has(x.variantId)) { x.barcode = made.get(x.variantId); n++; } }));
      mk.disabled = false;
      paintGrid();
      toast(n ? `${n} barcode${n === 1 ? "" : "s"} made.` : "Every saved size already has a barcode.", { type: n ? "success" : "info" });
    });
  }
  if (isEdit && initial?.id) mountMainPhoto(mainPhotoHost(el, $("#pb-save")), initial.id, { strip: false }).catch(() => {});   // Desk #826: pick the main photo
  if (isEdit && initial?.id) mountBestTick(bestTickHost(el, $("#pb-save")), initial.id).catch(() => {});   // Desk #829: tick it as a best seller

  el.querySelector("[data-scan-product]")?.addEventListener("click", () => {
    aimProductScanner();
    scanBarRef?.setPlaceholder("Scan the code for the whole product…");
    scanBarRef?.refocus();
    scanHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  // ---- edit mode: fill the form from the product it was opened on --------
  if (isEdit) {
    const set = (idKey, value) => {
      const node = el.querySelector(`#${ids[idKey]}`);
      if (node != null && value != null) node.value = value;
    };
    set("name", initial.name);
    set("desc", initial.description || "");
    set("cat", initial.category || "");
    set("model", initial.sellingModel || "open");
    set("barcode", initial.barcode || "");
    // Chat 4 (144): the code and fabric, and open "Details / Advanced" when
    // something inside it already has a value, so nothing looks lost.
    set("code", initial.code || "");
    set("material", initial.material || "");
    // Product-level price/cost/retail are shown from the FIRST variant,
    // because that is where the create form puts them -- they are a
    // convenience spread across variants, not a column on the product.
    const first = (initial.variants || [])[0] || {};
    set("price", first.price ?? "");
    set("cost", first.cost ?? "");
    set("retail", first.retailPrice ?? "");
    {
      const advEl = el.querySelector(".pf-advanced");
      const has = (fid) => String(el.querySelector(`#${fid}`)?.value ?? "").trim();
      if (advEl && (has(ids.cost) || has(ids.retail) || has(ids.material) || has(ids.desc))) advEl.open = true;
    }

    selectedSupplierId = initial.supplierId || "";

    // Existing photos are shown as already-uploaded, distinct from newly
    // picked files: they have a url but no File, so the save path must not
    // try to re-upload them.
    (initial.images || []).forEach((url) => {
      photos.push({ file: null, url, id: nid(), existing: true, kind: (initial.imageKinds || {})[url] || kindOf(url) });
    });

    // 13 Dec 2026, Desk #823: in the wholesaler's colour order — saving writes the form's order back as colorRank,
    // so rebuilding in database order would have reshuffled the colours on every save.
    initial.variants = sortByColourRank(initial.variants);
    // Rebuild colours and the grid from the variants.
    const byColour = new Map();
    (initial.variants || []).forEach((v) => {
      const cname = (v.color || "").trim();
      if (!cname) return;
      let c = byColour.get(cname.toLowerCase());
      if (!c) {
        c = {
          id: nid(), name: cname, hex: v.colorHex || hexForName(cname) || "#111827",
          photoId: null, sizes: [], cells: {},
          nameTyped: true,     // a name that already shipped is not a guess
          custom: true,        // its sizes are its own, not the shared run
          barcode: (initial.colourBarcodes || {})[cname.toLowerCase()] || "",
        };
        byColour.set(cname.toLowerCase(), c);
        colours.push(c);
      }
      const size = (v.size || "").trim();
      if (!size) return;
      if (!c.sizes.includes(size)) c.sizes.push(size);
      c.cells[size] = {
        qty: Number(v.onHand) || 0,
        sku: v.sku || "",
        barcode: v.barcode || "",
        variantId: v.id,
      };
    });
    // Desk #937: when the colours share one size run, that run is the form's — so a size added by mistake (the 35 that
    // came in from Estalon) is taken off every colour in one edit instead of five.
    const runs = new Map();
    colours.forEach((c) => { const k = c.sizes.join("|"); runs.set(k, (runs.get(k) || 0) + 1); });
    const common = [...runs.entries()].sort((a, b) => b[1] - a[1])[0];
    if (common) {
      defaultSizes = common[0].split("|").filter(Boolean);
      colours.forEach((c) => { c.custom = c.sizes.join("|") !== common[0]; });
    }
  }

  // Desk #942: the category is a list of this store's own categories, searched as it is typed.
  {
    const catInput = $(`#${ids.cat}`), hint = $("[data-cat-hint]");
    let known = [];
    const say = () => {
      const v = catInput.value.trim();
      const isNew = v && !known.some((k) => k.toLowerCase() === v.toLowerCase());
      hint.hidden = !isNew;
      hint.textContent = isNew ? `New category “${v}”. It appears on your website when you save.` : "";
    };
    const pick = createSearchPick({
      input: catInput, value: catInput.value, freeText: true, createLabel: "Create new category",
      onPick: say,
      onCreate: (typed) => { if (!typed) { pick.set(""); hint.hidden = false; hint.textContent = "Type the name of the new category."; catInput.focus(); pick.close(); return; } say(); },
    });
    if (loadCategories) Promise.resolve(loadCategories()).then((list) => {
      const seen = new Set();
      known = (list || []).filter((c) => { const k = String(c).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      pick.setOptions(known.map((c) => ({ value: c, label: c })));
      say();
    }).catch(() => { /* the box still takes any name */ });
  }

  seedCuts(cutState, colours, initial?.variants);   // 13 Dec 2026, Desk #823: the cut-outs it already has
  seedColourPhotos(colours, photos, initial?.variants);   // 13 Dec 2026, Desk #823: each colour opens with its own photos
  paintPhotos();
  paintColours();
  paintSupplier();
  paintSizes();
  paintGrid();

  // Painted last, so edit mode has already put the product's real model into
  // the dropdown -- painting before that would always show the "open" state
  // and a ratio product would open its own editor showing nothing to set.
  paintSellingSetup();

  return {
    el,
    /** Desk #942: save from outside (the editor saves before it opens the boxes), and which product this form is on. */
    save: () => doSave(),
    productId: () => savedProductId,
    /** Desk #937: stock received while this form is open — only the number changes, nothing typed here is lost. */
    setOnHand(colourName, size, n) {
      const c = colours.find((x) => x.name.trim().toLowerCase() === String(colourName || "").trim().toLowerCase());
      if (!c || !c.sizes.includes(size)) return;
      c.cells[size] = { ...(c.cells[size] || { sku: "", barcode: "" }), qty: n };
      const b = gridHost.querySelector(`[data-onhand-for="${CSS.escape(`${c.id}|${size}`)}"]`);
      if (b) b.textContent = `${n} on hand`;
      updateTotal(c);
    },
    focus: () => el.querySelector(`#${ids.name}`)?.focus(),
    /** Desk #944: opened to set quantities (Stock, "Needs setup"): they are unlocked and on screen. With no sizes yet there
     *  is nothing to count, so the colours and sizes are what comes into view. */
    openQuantities() {
      const any = colours.some((c) => c.sizes.length);
      if (any) { stockOpen = true; paintGrid(); }
      const at = any ? lock : gridHost;
      at.style.scrollMarginTop = "76px";
      requestAnimationFrame(() => { at.scrollIntoView({ block: "start" }); if (any) lock.querySelector("[data-set-qty]")?.focus({ preventScroll: true }); });
    },
    reset: () => {
      photos.splice(0).forEach((p) => URL.revokeObjectURL(p.url));
      colours.splice(0);
      el.querySelector(`#${ids.name}`).value = "";
      el.querySelector(`#${ids.desc}`).value = "";
      el.querySelector(`#${ids.cat}`).value = "";
      clearErrors();
      status.hidden = true;
      paintPhotos(); paintColours(); paintGrid();
    },
  };
}
