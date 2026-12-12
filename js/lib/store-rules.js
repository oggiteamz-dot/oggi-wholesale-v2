// OGGI Wholesale v2 — "how is this sold?", said in a buyer's words, for ANY store.
//
// 12 Dec 2026, Desk #778 follow-up. Hadi, 22:25: "give it different rules. Each item has one of the different
// rules. For example, they sell per pack, they sell per colour, per size."
//
// The app has been able to sell every one of these ways since Batches 5–8 (selling_model, base_unit,
// moq_per_colour, packs) and the server enforces them (v2_enforce_selling_model). What a buyer could not do is
// SEE, at a glance on a tile, which way an item is sold. This module reads a product's own data and its packs and
// names the rule — so every store gets the chip, not only the demo, and nothing here can disagree with the server:
// it reads the same columns the server enforces.
//
// Pure: no DOM, no network. checks/check_store_app.mjs runs every branch.
import { t } from "./i18n.js";
import { compareSizes } from "./size-order.js";
import { packBreakdown } from "./pack-breakdown.js";

/** The kinds, in the order a buyer meets them on the "How ordering works" strip. */
export const RULE_KINDS = ["any", "units", "min-colour", "min", "series-box", "full-series", "by-colour", "by-size", "carton", "bundle-missing"];

const distinct = (xs) => [...new Set(xs.filter((x) => x != null && x !== ""))];

/** "1-2-1-1-1" from a pack's pieces, sizes in shop order. */
export function curveOf(components) {
  const bySize = new Map();
  for (const c of components || []) {
    const k = String(c?.size || "").trim();
    if (!k) continue;
    bySize.set(k, (bySize.get(k) || 0) + (Number(c.qtyPerPack) || 0));
  }
  const sizes = [...bySize.keys()].sort(compareSizes);
  return { sizes, weights: sizes.map((s) => bySize.get(s)), text: sizes.map((s) => bySize.get(s)).join("-") };
}

/** What one pack is made of, in the trade's words: "S1 M2 L1 XL1 XXL1". */
export function packContentsText(pack) {
  const rows = packBreakdown(pack?.components || []).rows;
  // Wrapped in a left-to-right isolate, so "S1 M2 L1" stays in order inside an Arabic sentence.
  return `\u2066${rows.map((r) => `${r.label}${r.qty}`).join(" ")}\u2069`;
}

/**
 * The rule for one product.
 * @param {object} product  catalog.js shape: sellingModel, baseUnit, moqPerColour, moqQty, ratioCurve
 * @param {Array}  packs    the buyer's packs for this product ({ name, color, components:[{size,color,qtyPerPack}] })
 * @returns {{kind:string, short:string, long:string, pieces:number|null, example:object|null}}
 *   short → the chip on a tile; long → the sentence on the product page; example → one pack to draw.
 */
export function describeRule(product, packs = []) {
  const model = product?.sellingModel || "open";
  const list = (packs || []).filter((p) => p && (p.components || []).length);
  const first = list[0] || null;
  const pieces = first ? first.components.reduce((s, c) => s + (Number(c.qtyPerPack) || 0), 0) : null;

  if (model === "open") {
    const unit = Number(product?.baseUnit) > 1 ? Math.floor(Number(product.baseUnit)) : 1;
    const perColour = Number(product?.moqPerColour) > 0 ? Number(product.moqPerColour) : 0;
    const moq = Number(product?.moqQty) > 1 ? Number(product.moqQty) : 0;
    if (unit > 1) {
      return { kind: "units", pieces: unit, example: null,
        short: t("Units of {n}", { n: unit }),
        long: t("Sold in units of {n}. Every + adds {n} pieces of the size and colour you pick.", { n: unit }) };
    }
    if (perColour) {
      return { kind: "min-colour", pieces: perColour, example: null,
        short: t("Min {n} per colour", { n: perColour }),
        long: t("Pick any sizes you like, with at least {n} pieces of each colour you choose.", { n: perColour }) };
    }
    if (moq) {
      return { kind: "min", pieces: moq, example: null,
        short: t("Min {n} pieces", { n: moq }),
        long: t("Pick any sizes and colours, at least {n} pieces in all.", { n: moq }) };
    }
    return { kind: "any", pieces: 1, example: null,
      short: t("Any amount"),
      long: t("Pick any number of each size and colour. No packs, no minimum.") };
  }

  if (!first) {
    return { kind: "bundle-missing", pieces: null, example: null,
      short: t("Ask the store"),
      long: t("This item is sold in packs that are not set up yet. Ask the store to add them.") };
  }

  if (model === "ratio") {
    const c = curveOf(first.components);
    return { kind: "series-box", pieces, example: first,
      short: t("Series {curve}", { curve: c.text }),
      long: t("Sold by the series: one series is {n} pieces of one colour — {contents}. Pick the colours and how many series.",
        { n: pieces, contents: packContentsText(first) }) };
  }

  if (model === "series") {
    const colours = distinct(first.components.map((x) => x.color)).length;
    return { kind: "full-series", pieces, example: first,
      short: t("Full series · {n} pcs", { n: pieces }),
      long: colours > 1
        ? t("One series is every colour in every size — {n} pieces ({c} colours). Choose how many series.", { n: pieces, c: colours })
        : t("One series is the whole size run — {n} pieces. Choose how many series.", { n: pieces }) };
  }

  // prepack: what shape are the packs?
  const oneColourEach = list.every((p) => distinct(p.components.map((x) => x.color)).length === 1);
  const oneSizeEach = list.every((p) => distinct(p.components.map((x) => x.size)).length === 1);
  const sizesInOne = distinct(first.components.map((x) => x.size)).length;
  const coloursInOne = distinct(first.components.map((x) => x.color)).length;
  if (oneColourEach && sizesInOne > 1) {
    return { kind: "by-colour", pieces, example: first,
      short: t("By colour · {n} pcs", { n: pieces }),
      long: t("Sold by colour: one pack is one colour in every size — {contents}. Pick the colours you want.",
        { contents: packContentsText(first) }) };
  }
  if (oneSizeEach && coloursInOne > 1) {
    return { kind: "by-size", pieces, example: first,
      short: t("By size · {n} pcs", { n: pieces }),
      long: t("Sold by size: one pack is one size in every colour ({c} pieces). Pick the sizes you want.", { c: coloursInOne }) };
  }
  return { kind: "carton", pieces, example: first,
    short: t("Carton of {n}", { n: pieces }),
    long: t("Sold as a ready-mixed carton of {n} pieces: {contents}. Choose how many cartons.",
      { n: pieces, contents: packContentsText(first) }) };
}

/** The distinct rules a list of products uses, in RULE_KINDS order — for "How ordering works". */
export function rulesInUse(products, packsByProduct) {
  const seen = new Map();
  for (const p of products || []) {
    const r = describeRule(p, packsByProduct?.get?.(p.id) || []);
    if (!seen.has(r.kind)) seen.set(r.kind, r);
  }
  return RULE_KINDS.filter((k) => seen.has(k)).map((k) => seen.get(k));
}
