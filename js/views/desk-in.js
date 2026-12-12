// OGGI Wholesale v2 — #/desk-in/<code>: from the Desk to the store, already signed in
// (Chat 8 of 10, Desk #778, 12 Dec 2026 — brief G1, "the same account").
//
// The Desk's client page ("Open my store") made a one-time code that works once, for
// two minutes. This screen trades it for the store's own session (js/data/desk-link.js
// → edge function wholesale-desk-handoff → supabase.auth.verifyOtp) and reloads into
// the store's Product photos, where the Desk's jobs show beside the app's own.
// A used or late code says so plainly and offers the normal sign-in.
import { redeemDeskCode } from "../data/desk-link.js";
import { t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";

export async function deskInView(root, code) {
  const box = document.createElement("div");
  box.id = "public-outlet";
  box.style.cssText = "min-height:70vh;display:flex;align-items:center;justify-content:center;padding:24px";
  applyDir(box);
  box.innerHTML = `<div class="card" style="max-width:420px;width:100%;padding:24px;border-radius:20px;text-align:center">
    <div style="font-size:34px">🗂 → 🏬</div>
    <h3 style="margin:12px 0 6px">${esc(t("Opening your store…"))}</h3>
    <p class="muted" style="margin:0">${esc(t("Your Desk and your store are one account."))}</p></div>`;
  root.appendChild(box);
  const r = await redeemDeskCode(code);
  if (r.ok) {
    window.location.replace(`${window.location.pathname}#/wholesaler/photos/mine`);
    window.location.reload();
    return;
  }
  box.querySelector(".card").innerHTML = `<div style="font-size:34px">⏱</div>
    <h3 style="margin:12px 0 6px">${esc(t("This link has already been used or is too old."))}</h3>
    <p class="muted" style="margin:0 0 16px">${esc(t("Tap “Open my store” on your Desk again, or sign in here."))}</p>
    <button type="button" class="btn btn-primary" style="min-height:44px">${esc(t("Sign in"))}</button>`;
  box.querySelector("button").addEventListener("click", () => {
    window.location.replace(`${window.location.pathname}#/`);
    window.location.reload();
  });
}
