// OGGI Wholesale v2 — the one sign-in form (Desk #963). Used by the sign-in screen, a personal link, a used invitation.
import { esc } from "../lib/utils.js";
import { t, AR } from "../lib/i18n.js";
import { signInAs, openAccount, homeOf } from "../data/access-links.js";

Object.assign(AR, {
  "With the username or phone number your store has for you.": "باسم المستخدم أو رقم التلفون يلي مع المتجر.", "New customer? Find your store": "زبون جديد؟ لاقي متجرك", "Warehouse or finance? Sign in here": "مستودع أو محاسبة؟ الدخول من هون", "Warehouse or finance": "مستودع أو محاسبة", "Find your store": "لاقي متجرك", "I have an invite code from OGGI": "معي رمز دعوة من OGGI", "Username or phone number": "اسم المستخدم أو رقم التلفون", "Password": "كلمة السر", "Signing in…": "عم ندخّلك…", "Show": "فرجي", "Hide": "خبّي",
  "Type your username or phone number, and your password.": "اكتب اسم المستخدم أو رقم التلفون، وكلمة السر.",
  "Which one are you opening?": "أي واحد بدك تفتح؟", "Salesperson": "مندوب مبيعات", "Customer": "زبون", "At least {n} characters.": "أقل شي {n} أحرف.",
});

export function passwordField(name, label, { autocomplete = "current-password", hint = "" } = {}) {
  return `<label><span>${esc(label)}</span><div class="x9-pass"><input class="input" name="${name}" type="password" autocomplete="${autocomplete}" dir="ltr" required>
    <button type="button" data-eye>${esc(t("Show"))}</button></div>${hint ? `<small>${esc(hint)}</small>` : ""}</label>`;
}
export function wireEyes(root) {
  root.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => {
    const i = b.previousElementSibling, on = i.type === "password";
    i.type = on ? "text" : "password"; b.textContent = t(on ? "Hide" : "Show");
  }));
}

/** Open what was found: one account goes straight in, several are asked about. */
export async function enterAccounts(host, accounts, onIn = defaultIn) {
  if (accounts.length === 1) { await openAccount(accounts[0]); onIn(accounts[0]); return; }
  host.innerHTML = `<p class="x9-sub">${esc(t("Which one are you opening?"))}</p><div class="x9-pick" data-testid="pick-account"></div>`;
  const list = host.querySelector(".x9-pick");
  accounts.forEach((a) => {
    const b = document.createElement("button");
    b.type = "button";
    const name = a.role === "sales" ? a.actor_label : a.shop_name || a.actor_label;
    b.innerHTML = `<span class="x9-ini">${esc((name || "?").trim().charAt(0).toUpperCase())}</span><span><b>${esc(name)}</b><small>${esc(a.wholesaler_name)} · ${esc(t(a.role === "sales" ? "Salesperson" : "Customer"))}</small></span>`;
    b.addEventListener("click", async () => { b.disabled = true; await openAccount(a); onIn(a); });
    list.appendChild(b);
  });
}
function defaultIn(a) { window.location.hash = homeOf(a.role); window.location.reload(); }

/** @param {{ username?:string, wid?:string, fallback?:(id:string,pw:string)=>Promise<{ok:boolean,done?:boolean,error?:string}>, onIn?:Function }} o
 *  fallback: asked when this is no customer or salesperson (the store owner's own sign-in). */
export function signInForm({ username = "", wid = null, fallback = null, onIn = undefined } = {}) {
  const host = document.createElement("div");
  host.setAttribute("data-testid", "sign-in");
  host.innerHTML = `<form class="x9-form" novalidate>
    <label><span>${esc(t("Username or phone number"))}</span><input class="input" name="id" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" value="${esc(username)}" required></label>
    ${passwordField("password", t("Password"))}
    <div class="x9-msg" role="alert"></div>
    <button class="btn btn-primary" type="submit">${esc(t("Sign in"))}</button></form>`;
  wireEyes(host);
  const form = host.querySelector("form"), msg = host.querySelector(".x9-msg"), btn = form.querySelector('[type="submit"]');
  const id = form.querySelector('[name="id"]'), pw = form.querySelector('[name="password"]');
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!id.value.trim() || !pw.value) { msg.textContent = t("Type your username or phone number, and your password."); return; }
    btn.disabled = true; btn.textContent = t("Signing in…"); msg.textContent = "";
    // An email address is only ever an owner's, so it is asked there first.
    let r = fallback && id.value.includes("@") ? await fallback(id.value.trim(), pw.value) : null;
    if (r?.done) return;
    r = await signInAs(id.value, pw.value, wid);
    if (r.ok) { await enterAccounts(host, r.accounts, onIn); return; }
    if (fallback && !r.known && !r.offline && !id.value.includes("@")) {
      const f = await fallback(id.value.trim(), pw.value);
      if (f?.done) return;
    }
    btn.disabled = false; btn.textContent = t("Sign in");
    msg.textContent = r.error;
  });
  return host;
}
