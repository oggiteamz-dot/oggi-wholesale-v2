// OGGI Wholesale v2 — a store that is switched off says so (Desk #973, 18 Dec 2026)
//
// Hadi made salesperson links while signed in as Orca. Orca is kept switched off on purpose (migration 161: it only sends
// photos to Estalon), and the database refuses every sign-in and every link of a switched-off store. But this side of the
// app still handed the links out, so each one opened on "This link isn't active" and nothing said why.
// Team & Buyers and Clients now ask first, and offer nobody a link or a sign-in that cannot work.
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { devAuth } from "../lib/dev-auth.js";
import { getWholesaler } from "../data/catalog.js";

Object.assign(AR, {
  "{store} is switched off in this app": "{store} موقّف بهالتطبيق",
  "Salespeople and customers can't sign in to it, so it has no sign-up links. To add a salesperson, sign in with the store you sell from.":
    "المندوبين والزباين ما فيهن يفوتو عليه، فما إلو روابط تسجيل. لتزيد مندوب، فوت بحساب المتجر يلي بتبيع منو.",
  "Sign in to another store": "فوت على متجر تاني",
});

/** True only when the database says the store is off. No answer counts as on: a weak connection must not lock a real store. */
export async function storeIsOff(wid) {
  try { return (await getWholesaler(wid))?.active === false; } catch { return false; }
}

export function closedStoreCard(storeName) {
  const card = document.createElement("section");
  card.className = "card x9-links no-print"; card.setAttribute("data-testid", "store-off"); applyDir(card);
  card.innerHTML = `<h2>${esc(t("{store} is switched off in this app", { store: storeName }))}</h2>
    <p>${esc(t("Salespeople and customers can't sign in to it, so it has no sign-up links. To add a salesperson, sign in with the store you sell from."))}</p>
    <button type="button" class="btn btn-primary" style="min-height:48px">${esc(t("Sign in to another store"))}</button>`;
  card.querySelector("button").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    await devAuth.logout();
    window.location.hash = "#/login"; window.location.reload();
  });
  return card;
}
