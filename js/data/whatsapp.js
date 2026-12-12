// =============================================================================
// OGGI Wholesale v2 — WHATSAPP (data)                Chat 9, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section H. Two ways to send, decided on Desk #778:
//
//   PHASE 1 — the wholesaler's OWN WhatsApp, on their own phone.
//     The photos are made into real files here and handed to the phone's share
//     sheet, so WhatsApp opens with the photos ALREADY ATTACHED and the
//     wholesaler picks the people or groups inside WhatsApp itself. A wa.me
//     link cannot do that — it carries text only. On a laptop (no file share)
//     the zip downloads and WhatsApp opens with the message ready.
//     Nothing is sent in bulk from a personal number by the app, which is what
//     gets numbers banned.
//
//   PHASE 2 — the store's own WhatsApp Business number (Meta Cloud API).
//     One click to many customers, through edge function wa-broadcast, with
//     Meta-approved templates and Meta's per-message price shown first.
//
// Settings, saved messages and the audience go through migration 149's
// functions; nothing here reads a table directly.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { makeZip, safeName } from "../lib/zip-store.js";

const LIVE_BASE = "https://oggi-wholesale-v2.oggi-teamz.workers.dev/";

// ------------------------------------------------------------ phones and links

/** Digits only, with the country code; a local Lebanese number gets 961.
 *  The same rule as the edge functions, so a number is never read two ways. */
export function waDigits(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length >= 7 && d.length <= 8) d = "961" + d.replace(/^0/, "");
  return d;
}

/** wa.me with the text ready. No phone = WhatsApp asks who to send it to. */
export function waLink(phone, text) {
  const d = waDigits(phone);
  return `https://wa.me/${d.length >= 9 ? d : ""}?text=${encodeURIComponent(text || "")}`;
}

// ------------------------------------------------------------ the message

export const DEFAULT_MESSAGE_EN = "New from {store} ✨\n{items}\nOrder here: {link}";
export const DEFAULT_MESSAGE_AR = "جديد من {store} ✨\n{items}\nاطلب من هنا: {link}";

function money(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "";
  return `$${v % 1 ? v.toFixed(2) : v.toFixed(0)}`;
}

/** One line per product: "• A12 — Linen shirt — $7.50". */
export function itemLines(items) {
  return (items || []).map((it) => {
    // "A-140 — A-140 Enamel Bangle Cuff" reads twice: drop the code when the name already starts with it.
    const name = it.code && String(it.name || "").startsWith(it.code) ? String(it.name).slice(it.code.length).replace(/^[\s\-–—:]+/, "") : it.name;
    const bits = [it.code, name, money(it.price)].filter(Boolean);
    return `• ${bits.join(" — ")}`;
  }).join("\n");
}

/** Fills {store} {items} {link} {count} in a saved message. */
export function fillMessage(template, { store = "", items = [], link = "" } = {}) {
  return String(template || "")
    .replaceAll("{store}", store)
    .replaceAll("{items}", itemLines(items))
    .replaceAll("{count}", String(items.length))
    .replaceAll("{link}", link)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ------------------------------------------------------------ photos into files

/** Smaller copy for "Normal": 1600 px on the long side, JPEG 0.85. A phone
 *  sends these in a second; WhatsApp would shrink a full photo anyway. */
async function downscale(blob, maxEdge = 1600, quality = 0.85) {
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return blob;
  const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  if (k >= 1 && blob.type === "image/jpeg") return blob;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob((b) => ok(b || blob), "image/jpeg", quality));
}

function extFor(type) {
  if (/png/.test(type)) return "png";
  if (/webp/.test(type)) return "webp";
  return "jpg";
}

/**
 * Downloads each product's photos and returns real Files.
 * @param {{code?:string,name?:string,images:string[]}[]} items
 * @param {{full?:boolean, onProgress?:(done:number,total:number)=>void}} opts
 * @returns {Promise<{files: File[], failed: number}>}
 *   failed = photos that could not be fetched (e.g. kept on another website the
 *   app is not allowed to read). Reported, never hidden.
 */
export async function photosAsFiles(items, { full = false, onProgress = null } = {}) {
  const jobs = [];
  for (const it of items || []) {
    const nm = it.code && String(it.name || "").startsWith(it.code) ? it.name : [it.code, it.name].filter(Boolean).join(" - ");
    const base = safeName(nm || "product", "product");
    (it.images || []).forEach((url, i) => jobs.push({ url, name: `${base}${it.images.length > 1 ? `-${i + 1}` : ""}` }));
  }
  const files = [];
  let failed = 0, done = 0;
  for (const j of jobs) {
    try {
      const res = await fetch(j.url, { mode: "cors", cache: "force-cache" });
      if (!res.ok) throw new Error(String(res.status));
      let blob = await res.blob();
      if (!full) blob = await downscale(blob);
      files.push(new File([blob], `${j.name}.${extFor(blob.type)}`, { type: blob.type || "image/jpeg" }));
    } catch { failed += 1; }
    done += 1;
    onProgress?.(done, jobs.length);
  }
  return { files, failed };
}

/** All the files in one zip, as a File the share sheet or a download can carry. */
export async function zipOf(files, zipName = "products.zip") {
  const entries = [];
  for (const f of files) entries.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  return new File([makeZip(entries)], safeName(zipName, "products.zip"), { type: "application/zip" });
}

/** Can this browser hand FILES to another app (WhatsApp)? Phones: yes. Most laptops: no. */
export function canShareFiles(files) {
  try { return !!(navigator.canShare && navigator.share && navigator.canShare({ files })); }
  catch { return false; }
}

/** Saves a file to the device (the laptop fallback). */
export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url; a.download = file.name; a.rel = "noopener";
  a.style.display = "none";
  document.documentElement.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ------------------------------------------------------------ the store's link

/** The link customers tap to order: the main storefront if there is one. */
export async function storeLinkForMessage() {
  try {
    const { data } = await sbCall(supabase.rpc("v2_my_storefronts"));
    const main = (data || []).find((s) => s.is_main) || (data || [])[0];
    if (main?.slug) return `${location.origin}${location.pathname}#/shop/${encodeURIComponent(main.slug)}`;
  } catch { /* no storefronts: fall back below */ }
  return location.origin.startsWith("http") ? `${location.origin}${location.pathname}` : LIVE_BASE;
}

// ------------------------------------------------------------ 149: settings, saved messages, audience

export async function getWaSettings() {
  const { data, error } = await sbCall(supabase.rpc("v2_wa_my_settings"));
  if (error) throw new Error(error.message || "Could not load the WhatsApp settings");
  return data || {};
}

export async function saveWaSettings(patch) {
  const { data, error } = await sbCall(supabase.rpc("v2_wa_save_settings", { p: patch }));
  if (error) throw new Error(error.message || "Could not save");
  return data || {};
}

/** The access token goes into the vault through the existing Batch 12 function; it is never read back. */
export async function saveWaToken(wid, token) {
  return sbCall(supabase.rpc("v2_set_integration_secret", {
    p_wid: wid, p_integration_type: "whatsapp", p_secret_name: "access_token", p_secret_value: token,
  }));
}

export async function listPresets() {
  const { data } = await sbCall(supabase.rpc("v2_wa_presets_list"));
  return data || [];
}

export async function savePreset({ id = null, title = "", body }) {
  const { data, error } = await sbCall(supabase.rpc("v2_wa_preset_save", { p_id: id, p_title: title, p_body: body }));
  if (error) throw new Error(error.message || "Could not save the message");
  return data;
}

export async function deletePreset(id) {
  const { data } = await sbCall(supabase.rpc("v2_wa_preset_delete", { p_id: id }));
  return !!data;
}

/** kind: "all" | "trader" | "customer" — active customers with a phone only. */
export async function waAudience(kind = "all") {
  const { data, error } = await sbCall(supabase.rpc("v2_wa_audience", { p_kind: kind }));
  if (error) throw new Error(error.message || "Could not load your customers");
  return data || [];
}

/** Records a phase-1 send in the Integrations activity log. Never blocks the send. */
export async function logShare(items, photos, how) {
  try { await sbCall(supabase.rpc("v2_wa_log_share", { p_items: items, p_photos: photos, p_how: how })); } catch { /* the send already happened */ }
}

// ------------------------------------------------------------ phase 2: the edge function

async function callBroadcast(body) {
  const { data, error } = await supabase.functions.invoke("wa-broadcast", { body });
  if (error) {
    let msg = error.message || "The WhatsApp server did not answer";
    try { const j = await error.context?.json?.(); if (j?.reason) msg = j.reason; } catch { /* keep msg */ }
    return { ok: false, reason: msg };
  }
  return data || { ok: false, reason: "No answer" };
}

export const sendTestMessage = (to) => callBroadcast({ action: "test", to });

export const sendBroadcast = ({ recipients, template, lang, imageUrl = "", nameParam = false }) =>
  callBroadcast({ action: "send", recipients, template, lang, image_url: imageUrl, name_param: nameParam });

/** What a broadcast will cost at Meta's rate, before it is sent. */
export function broadcastCost(n, perMessage) {
  const v = Number(n) * Number(perMessage || 0);
  return Math.round(v * 100) / 100;
}

// ------------------------------------------------------------ order messages, by hand

const STATUS_TEXT = {
  new:       ["✅ وصل طلبك رقم {ref} إلى {store}. سنؤكده قريباً.", "✅ Your order {ref} reached {store}. We will confirm it soon."],
  confirmed: ["👍 تم تأكيد طلبك رقم {ref} من {store} وبدأنا تجهيزه.", "👍 Your order {ref} from {store} is confirmed and being prepared."],
  shipped:   ["🚚 طلبك رقم {ref} من {store} في الطريق إليك.", "🚚 Your order {ref} from {store} is on its way."],
  delivered: ["📦 تم تسليم طلبك رقم {ref}. شكراً لتعاملك مع {store}!", "📦 Your order {ref} was delivered. Thank you for ordering from {store}!"],
  cancelled: ["❌ تم إلغاء طلبك رقم {ref} من {store}. للاستفسار راسلنا هنا.", "❌ Your order {ref} from {store} was cancelled. Reply here with any question."],
  changed:   ["✏️ عدّلت طلبك رقم {ref} من {store}. طلبك الجديد يحلّ محله.", "✏️ You changed your order {ref} from {store}. Your new order replaces it."],
};

/** Chat 7's "Change this order" cancels the old order with this note — that is a change, not a cancellation. */
export function buyerChangedOrder(status, fulfilNote) {
  return status === "cancelled" && /Changed by the buyer on/.test(String(fulfilNote || ""));
}

/** The same words the automatic message uses (edge function integration-dispatch),
 *  for the one-tap "Tell the buyer on WhatsApp" when no Business number is connected. */
export function orderStatusText(status, lang, { ref, store, link }) {
  const pair = STATUS_TEXT[status] || STATUS_TEXT.new;
  const ar = lang !== "en";
  const line = (ar ? pair[0] : pair[1]).replaceAll("{ref}", ref || "").replaceAll("{store}", store || (ar ? "التاجر" : "the wholesaler"));
  return link ? `${line}\n${ar ? "تابع طلبك" : "Follow your order"}: ${link}` : line;
}

/** The buyer's phone and language, for an order. */
export async function buyerContact(clientId) {
  if (!clientId) return null;
  const { data } = await sbCall(supabase.from("v2_clients").select("phone, language, shop_name").eq("id", clientId).maybeSingle());
  if (!data) return null;
  return { phone: data.phone || "", lang: String(data.language || "").toLowerCase() === "en" ? "en" : "ar", shop: data.shop_name || "" };
}
