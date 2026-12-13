// OGGI Wholesale v2 — Arabic for the store app's lines that carry a number              Desk #829 (re-walk, 13 Dec 2026)
//
// translateDom() swaps whole known English lines. The order card (an older screen) also writes lines with a number in
// them — "$4.28 per piece", "+1 more", "Offer −10% · ends 2 Jan" — which no dictionary entry can match. Re-walking the
// R164 asks in Arabic (390 px) showed them in English. These rules rewrite just those lines, and keep watching the
// page, because the card redraws them after every change. English pages are never touched.
import { lang } from "./i18n.js";

export const AR_PATTERNS = [
  [/^\+(\d+) more$/, (m) => `+${m[1]} أخرى`],
  [/^(.*?\d[\d.,]*) per piece(.*)$/, (m) => `${m[1]} للقطعة${m[2]}`],
  [/^per piece$/, () => "للقطعة"],
  [/^Offer −([\d.]+)%(?: · ends (.+))?$/, (m) => `عرض −${m[1]}%${m[2] ? ` · ينتهي ${m[2]}` : ""}`],
  [/^(\d+) pieces$/, (m) => `${m[1]} قطعة`],
];

/** Rewrites matching text nodes under root. Returns how many changed. */
export function arPatterns(root) {
  if (!root || lang() !== "ar") return 0;
  const doc = root.ownerDocument || document;
  const walker = doc.createTreeWalker(root, 4 /* text */);
  let n = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue || "";
    const key = raw.trim();
    if (!key || !/[A-Za-z]/.test(key)) continue;
    for (const [re, fn] of AR_PATTERNS) {
      const m = key.match(re);
      if (m) { node.nodeValue = raw.replace(key, fn(m)); n++; break; }
    }
  }
  return n;
}

/** arPatterns now, and again whenever the page redraws part of itself (Arabic only). */
export function watchArPatterns(root) {
  if (!root || lang() !== "ar" || root._r829ar) return;
  arPatterns(root);
  if (typeof MutationObserver !== "function") return;
  let queued = false;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (root.isConnected) arPatterns(root); else mo.disconnect(); });
  });
  mo.observe(root, { childList: true, subtree: true, characterData: true });
  root._r829ar = mo;
}
