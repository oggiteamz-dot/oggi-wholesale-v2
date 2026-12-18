// OGGI Wholesale v2 — one order on one sheet, and as a PDF to send (Desk #963, 18 Dec 2026)
// Opened by the salesperson right after Submit and from Orders, by the owner, and by the customer. Every line has its
// picture, its notes (typed and spoken), the price, and the price before if somebody changed it on the floor.
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { toast } from "./toast.js";
import { pic } from "../lib/pics.js";
import { supabase, sbCall } from "../lib/supabase-client.js";
import { orderPdf, orderRef, sheetRows, beforeTotal, pieceCount } from "../lib/order-pdf.js";
import { voicePlayer } from "./voice-note.js";
import { waLink, canShareFiles, downloadFile } from "../data/whatsapp.js";
import { orderLink } from "../data/order-handoff.js";

Object.assign(AR, {
  "Order sent": "انبعتت الطلبية", "Order {ref}": "طلبية {ref}", "Taken by {name}": "أخدها {name}", "{n} pieces": "{n} قطعة", "Before discount": "قبل الخصم", "Discount": "الخصم", "Discount, with {n}% off the order": "الخصم، مع {n}% على الطلبية", "Total": "المجموع",
  "Download PDF": "نزّل PDF", "Send the PDF on WhatsApp": "ابعت الـ PDF عالواتساب", "Making the PDF…": "عم يعمل الـ PDF…", "The PDF could not be made. Try again.": "ما قدرنا نعمل الـ PDF. جرّب مرة تانية.",
  "The PDF is downloaded. Attach it in the chat that opens.": "نزل الـ PDF. ضيفو بالمحادثة يلي بتفتح.", "Order for another customer": "طلبية لزبون تاني", "Note on the order": "ملاحظة عالطلبية",
  "This order could not be opened just now.": "ما قدرنا نفتح هالطلبية هلّأ.", "Close": "سكّر",
});

export async function loadOrderSheet({ orderId = null, accountId = null, staffId = null, token = null }) {
  const { data } = await sbCall(supabase.rpc("v2_order_sheet", { p_order_id: orderId, p_account_id: accountId, p_staff_id: staffId, p_token: token }));
  return data || null;
}

/** "Download PDF" and "Send on WhatsApp" for a loaded sheet. */
export function pdfButtons(s) {
  const wrap = document.createElement("div");
  wrap.className = "os9-acts";
  wrap.innerHTML = `<button type="button" class="btn btn-primary" data-pdf-send>${esc(t("Send the PDF on WhatsApp"))}</button><button type="button" class="btn btn-secondary" data-pdf>${esc(t("Download PDF"))}</button>`;
  // Made as soon as the sheet is open: a phone only lets a file be shared in the same moment as the tap.
  let file = null; const making = orderPdf(s).then((f) => { file = f; return f; }).catch(() => null);
  const get = async (b) => { if (file) return file; const was = b.textContent; b.disabled = true; b.textContent = t("Making the PDF…"); const f = await making; b.disabled = false; b.textContent = was; if (!f) toast(t("The PDF could not be made. Try again."), { type: "danger" }); return f; };
  wrap.querySelector("[data-pdf]").addEventListener("click", async (e) => { const f = await get(e.currentTarget); if (f) downloadFile(f); });
  wrap.querySelector("[data-pdf-send]").addEventListener("click", async (e) => {
    const f = await get(e.currentTarget); if (!f) return;
    if (canShareFiles([f])) { try { await navigator.share({ files: [f], title: f.name }); return; } catch (err) { if (err?.name === "AbortError") return; } }
    downloadFile(f); toast(t("The PDF is downloaded. Attach it in the chat that opens."), { duration: 6000 });
    window.open(waLink(s.shopPhone || "", [`${s.store} · ${t("Order {ref}", { ref: orderRef(s) })}`, s.token ? orderLink(s.token) : ""].filter(Boolean).join("\n")), "_blank", "noopener");
  });
  return wrap;
}

/** @param {{orderId?:string, accountId?:string, staffId?:string, token?:string, justSent?:boolean, again?:{label?:string,onClick:Function}}} o */
export async function openOrderSheet({ orderId, accountId = null, staffId = null, token = null, justSent = false, again = null, onClose = null } = {}) {
  const s = await loadOrderSheet({ orderId, accountId, staffId, token });
  if (!s) { toast(t("This order could not be opened just now."), { type: "danger" }); return null; }
  const priced = s.subtotal != null, cur = s.currency || "$", money = (n) => `${cur}${Number(n || 0).toFixed(2)}`;
  const back = document.createElement("div");
  back.className = "x9-back"; back.setAttribute("data-testid", "order-sheet"); back.dataset.orderId = s.id;
  const box = document.createElement("section");
  box.className = "x9-sheet os9"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); applyDir(box); back.appendChild(box);
  box.innerHTML = `
    <header><div>${justSent ? `<p class="os9-ok">✓ ${esc(t("Order sent"))}</p>` : ""}<h2>${esc(s.shop || "")}</h2>
      <p>${esc(t("Order {ref}", { ref: orderRef(s) }))} · ${esc(new Date(s.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }))}${s.placedBy ? ` · ${esc(t("Taken by {name}", { name: s.placedBy }))}` : ""}</p></div>
      <button type="button" class="x9-close" aria-label="${esc(t("Close"))}">✕</button></header>
    <div data-acts></div><div class="os9-lines"></div><div data-note></div><div class="os9-sum"></div>`;
  const lines = box.querySelector(".os9-lines");
  sheetRows(s).forEach((r) => {
    const c = document.createElement("article");
    c.className = "os9-line";
    c.innerHTML = `<div class="os9-ph">${r.imageUrl ? `<img src="${esc(pic(r.imageUrl, "thumb"))}" alt="" loading="lazy">` : `<span>${esc((r.name || "?").charAt(0).toUpperCase())}</span>`}</div>
      <div class="os9-in"><b>${esc(r.name)}</b>${r.pack ? `<em>${esc(`${r.pack.qty} × ${r.pack.name || "pack"}`)}</em>` : ""}${r.what.map((w) => `<small>${esc(w)}</small>`).join("")}
        ${r.note ? `<p>“${esc(r.note)}”</p>` : ""}</div>
      <div class="os9-mo"><b>${esc(t("{n} pieces", { n: r.qty }))}</b>${priced ? `${r.wasUnit != null && r.wasUnit !== r.unit ? `<s>${esc(money(r.wasUnit))}</s>` : ""}<small>× ${esc(money(r.unit))}</small><strong>${esc(money(r.total))}</strong>` : ""}</div>`;
    if (r.voice) c.querySelector(".os9-in").appendChild(voicePlayer(r.voice));
    lines.appendChild(c);
  });
  if (s.notes || s.notesVoice) {
    const n = box.querySelector("[data-note]"); n.className = "x9-fact";
    n.innerHTML = `<small>${esc(t("Note on the order"))}</small>${s.notes ? `<div>${esc(s.notes)}</div>` : ""}`;
    if (s.notesVoice) n.appendChild(voicePlayer(s.notesVoice));
  }
  const sum = box.querySelector(".os9-sum"), full = beforeTotal(s), off = Math.round((full - Number(s.subtotal || 0)) * 100) / 100;
  sum.innerHTML = `<div><span>${esc(t("{n} pieces", { n: pieceCount(s) }))}</span></div>${priced && off > 0 ? `<div><span>${esc(t("Before discount"))}</span><span>${esc(money(full))}</span></div><div class="is-off"><span>${esc(Number(s.discountPct) > 0 ? t("Discount, with {n}% off the order", { n: Number(s.discountPct) }) : t("Discount"))}</span><span>−${esc(money(off))}</span></div>` : ""}${priced ? `<div class="is-total"><span>${esc(t("Total"))}</span><strong>${esc(money(s.subtotal))}</strong></div>` : ""}`;
  if (priced) box.querySelector("[data-acts]").appendChild(pdfButtons(s));
  if (again) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-ghost"; b.style.cssText = "width:100%;min-height:48px;justify-content:center;margin-top:8px"; b.textContent = again.label || t("Order for another customer");
    b.addEventListener("click", () => { closeModal(back); again.onClick(); });
    box.appendChild(b);
  }
  box.querySelector(".x9-close").addEventListener("click", () => closeModal(back));
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });
  openModal(back, { label: t("Order {ref}", { ref: orderRef(s) }), onClose });
  return back;
}
