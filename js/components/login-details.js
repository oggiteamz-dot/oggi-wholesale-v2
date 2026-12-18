// OGGI Wholesale v2 — "Sign-in details" of one salesperson or customer (Desk #963, 18 Dec 2026)
//
// Hadi: the owner must be able to see, reset and send again the username, password and link of everybody, "anytime, as
// often as needed". A saved password is stored scrambled, so nobody can read it back, not even OGGI: the owner sets a
// new one and it is in the message, or sends a link where the person chooses their own.
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { openModal, closeModal } from "../lib/modal-stack.js";
import { toast } from "./toast.js";
import { loginDetails, setLogin, personalUrl, detailsMessage, detailsWhatsapp } from "../data/access-links.js";

Object.assign(AR, {
  "Sign-in details": "معلومات الدخول", "Username": "اسم المستخدم", "Password": "كلمة السر", "Save": "احفظ", "Close": "سكّر",
  "Set a new password": "حط كلمة سر جديدة", "Make one for me": "اعملي وحدة", "Type one, or let us make it": "اكتب وحدة، أو منعملها نحنا",
  "A saved password cannot be read back. Set a new one and it goes in the message.": "كلمة السر المحفوظة ما فيها تنقرا. حط وحدة جديدة وبتنزل بالرسالة.",
  "New password. Send it now.": "كلمة سر جديدة. ابعتها هلّأ.", "Their own link": "الرابط الخاص فيهن",
  "Opens their sign-in with the username filled in. Works as often as they need.": "بيفتح الدخول واسم المستخدم معبّى. بيشتغل قد ما بدن.",
  "Opens a page where they choose their password.": "بيفتح صفحة بيختارو فيها كلمة السر.",
  "Send on WhatsApp": "ابعت عالواتساب", "Copy the message": "انسخ الرسالة", "Copied": "انتسخ", "Saved": "انحفظ",
  "Let them choose a new password": "خلّيهن يختارو كلمة سر جديدة",
  "Salesperson": "مندوب مبيعات", "Customer": "زبون",
});

export async function copyText(text, done = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(t(done), { type: "success" }); return true; }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0;inset:0"; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch { /* shown below */ }
    ta.remove();
    toast(ok ? t(done) : text, { type: ok ? "success" : "default", duration: ok ? 2600 : 9000 });
    return ok;
  }
}

/** @param {{accountId?:string, clientId?:string, password?:string, choose?:boolean}} who  password: just set, still on screen */
export async function openLoginDetails({ accountId = null, clientId = null, password = "", choose = false, onChange = () => {} } = {}) {
  let d = await loginDetails({ accountId, clientId, choose });
  if (!d.ok) { toast(d.error, { type: "danger" }); return null; }
  let pw = password;
  const back = document.createElement("div");
  back.className = "x9-back"; back.setAttribute("data-testid", "login-details");
  const box = document.createElement("section");
  box.className = "x9-sheet"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", t("Sign-in details"));
  applyDir(box); back.appendChild(box);
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(back); });

  const paint = () => {
    box.innerHTML = `
      <header><div><h2>${esc(d.shop || d.name)}</h2><p>${esc(t(d.role === "sales" ? "Salesperson" : "Customer"))} · ${esc(t("Sign-in details"))}</p></div>
        <button type="button" class="x9-close" aria-label="${esc(t("Close"))}">✕</button></header>
      <div class="x9-fact"><small>${esc(t("Username"))}</small><div class="x9-line">
        <input class="input" data-user value="${esc(d.username)}" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" aria-label="${esc(t("Username"))}">
        <button type="button" class="btn btn-secondary" data-save-user hidden>${esc(t("Save"))}</button></div></div>
      <div class="x9-fact"><small>${esc(t("Password"))}</small>${pw
        ? `<div class="x9-line"><code dir="ltr" data-testid="new-password">${esc(pw)}</code></div><p>${esc(t("New password. Send it now."))}</p>`
        : `<div class="x9-line"><input class="input" data-pass type="text" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr" placeholder="${esc(t("Type one, or let us make it"))}" aria-label="${esc(t("Set a new password"))}">
           <button type="button" class="btn btn-secondary" data-make>${esc(t("Make one for me"))}</button></div>
           <p>${esc(t("A saved password cannot be read back. Set a new one and it goes in the message."))}</p>`}</div>
      <div class="x9-fact"><small>${esc(t("Their own link"))}</small><div dir="ltr" style="font-size:13px;overflow-wrap:anywhere" data-testid="personal-link">${esc(personalUrl(d.token))}</div>
        <p>${esc(t(d.chooses && !pw ? "Opens a page where they choose their password." : "Opens their sign-in with the username filled in. Works as often as they need."))}</p></div>
      <div class="x9-send">
        <a class="btn btn-primary" data-wa target="_blank" rel="noopener" href="${esc(detailsWhatsapp(d, pw))}">${esc(t("Send on WhatsApp"))}</a>
        <button type="button" class="btn btn-secondary" data-copy>${esc(t("Copy the message"))}</button>
        ${d.chooses || pw ? "" : `<button type="button" class="btn btn-ghost" data-choose>${esc(t("Let them choose a new password"))}</button>`}
      </div>`;
    const $ = (q) => box.querySelector(q);
    $(".x9-close").addEventListener("click", () => closeModal(back));
    $("[data-copy]").addEventListener("click", () => copyText(detailsMessage(d, pw)));
    const user = $("[data-user]"), save = $("[data-save-user]");
    user.addEventListener("input", () => { save.hidden = user.value.trim().toLowerCase() === d.username.toLowerCase() || !user.value.trim(); });
    save.addEventListener("click", async () => {
      save.disabled = true;
      const r = await setLogin(d.account_id, { username: user.value });
      save.disabled = false;
      if (!r.ok) { toast(r.error, { type: "danger" }); return; }
      d = { ...d, username: r.username }; toast(t("Saved"), { type: "success" }); onChange(); paint();
    });
    const pass = $("[data-pass]"), make = $("[data-make]");
    if (pass) {
      pass.addEventListener("input", () => { make.textContent = t(pass.value ? "Save" : "Make one for me"); });
      make.addEventListener("click", async () => {
        make.disabled = true;
        const r = await setLogin(d.account_id, pass.value ? { password: pass.value } : { make: true });
        make.disabled = false;
        if (!r.ok) { toast(r.error, { type: "danger" }); return; }
        pw = r.password; toast(t("Saved"), { type: "success" }); onChange(); paint();
      });
    }
    $("[data-choose]")?.addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      const r = await loginDetails({ accountId: d.account_id, choose: true });
      if (!r.ok) { toast(r.error, { type: "danger" }); paint(); return; }
      d = r; paint();
    });
  };
  paint();
  openModal(back, { label: t("Sign-in details") });
  return back;
}

/** The button that opens it. */
export function loginDetailsButton(who, { className = "btn btn-secondary btn-sm", onChange } = {}) {
  const b = document.createElement("button");
  b.type = "button"; b.className = className; b.textContent = t("Sign-in details"); b.setAttribute("data-testid", "open-login-details");
  b.addEventListener("click", async (e) => { e.stopPropagation(); b.disabled = true; await openLoginDetails({ ...who, onChange }); b.disabled = false; });
  return b;
}
