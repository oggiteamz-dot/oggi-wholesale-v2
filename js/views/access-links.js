// OGGI Wholesale v2 — the pages a link opens (Desk #963, migration 186)
//   #/up/<token>   join a store as its salesperson or as another owner. The role is in the link; the page only says it.
//   #/in/<token>   one person's own link: sign in with the username filled in, or choose a password.
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { devAuth } from "../lib/dev-auth.js";
import { linkFacts, joinByLink, choosePassword, signInAs } from "../data/access-links.js";
import { signInForm, passwordField, wireEyes, enterAccounts } from "../components/sign-in-form.js";

Object.assign(AR, {
  "Join {store} as a salesperson": "فوت عـ {store} كمندوب مبيعات", "Join {store} as an owner": "فوت عـ {store} كصاحب متجر",
  "You will pick a customer, build their order and send it.": "بتختار زبون، بتعمل طلبيتو وبتبعتها.", "You will see and manage the whole store.": "بتشوف وبتدير كل المتجر.",
  "Your name": "اسمك", "Choose a username": "اختار اسم مستخدم", "Choose a password": "اختار كلمة سر", "Small letters and numbers, no spaces.": "أحرف صغيرة وأرقام، بلا فراغات.",
  "Create my account": "اعمل حسابي", "Creating your account…": "عم يعمل حسابك…", "This link isn't active": "هالرابط ما بقى شغّال",
  "Ask {store} to send you a new one.": "قول لـ {store} يبعتلك واحد جديد.", "the store": "المتجر", "We couldn't reach the store": "ما قدرنا نوصل للمتجر", "Try again": "جرّب مرة تانية",
  "Already have an account? Sign in": "عندك حساب؟ فوت", "Hi {name}": "أهلا {name}", "Sign in to {store}.": "فوت عـ {store}.", "Choose your password for {store}.": "اختار كلمة السر لـ {store}.",
  "Your username is {user}.": "اسم المستخدم تبعك هو {user}.", "Save and sign in": "احفظ وفوت", "I already have a password": "عندي كلمة سر",
  "Please write your name.": "اكتب اسمك.", "That username is taken. Try another.": "هالاسم مأخوذ. جرّب غيرو.",
  "A username is 3 letters or more: small letters and numbers, no spaces.": "اسم المستخدم 3 أحرف أو أكتر: أحرف صغيرة وأرقام، بلا فراغات.",
  "Your password needs at least {n} characters.": "كلمة السر بدها أقل شي {n} أحرف.", "Too many tries. Wait a few minutes.": "محاولات كتير. نطور كم دقيقة.", "Loading…": "عم يحمّل…",
});

const card = (outlet, html) => { outlet.className = "po-page"; applyDir(outlet); outlet.innerHTML = `<article class="card x9-door" style="margin:24px auto">${html}</article>`; return outlet.firstElementChild; };
const head = (title, sub) => `<div class="x9-brand"><b>O</b><h2>${esc(title)}</h2></div><p class="x9-sub">${esc(sub)}</p>`;

function deadEnd(outlet, f, again) {
  const off = f.error === "offline" || f.error === "too_many";
  const c = card(outlet, `${head(t(off ? "We couldn't reach the store" : "This link isn't active"), off ? "" : t("Ask {store} to send you a new one.", { store: f.store || t("the store") }))}
    ${off ? `<button type="button" class="btn btn-primary" style="width:100%;min-height:48px">${esc(t("Try again"))}</button>` : `<a class="btn btn-secondary" style="width:100%;min-height:48px;justify-content:center" href="#/login">${esc(t("Already have an account? Sign in"))}</a>`}`);
  c.querySelector("button")?.addEventListener("click", again);
  c.querySelector("a")?.addEventListener("click", (e) => { e.preventDefault(); window.location.hash = "#/login"; window.location.reload(); });
}
const say = (code, n) => ({
  name: t("Please write your name."), taken: t("That username is taken. Try another."), username: t("A username is 3 letters or more: small letters and numbers, no spaces."),
  password: t("Your password needs at least {n} characters.", { n }), too_many: t("Too many tries. Wait a few minutes."), dead: t("This link isn't active"),
}[code] || t("We couldn't reach the store"));

export async function joinRoleView(outlet, params) {
  const token = params?.token;
  card(outlet, `<p class="x9-sub">${esc(t("Loading…"))}</p>`);
  const f = await linkFacts(token);
  if (!f.ok || f.kind !== "role") { deadEnd(outlet, f, () => joinRoleView(outlet, params)); return; }
  const c = card(outlet, `${head(t(f.role === "owner" ? "Join {store} as an owner" : "Join {store} as a salesperson", { store: f.store }), t(f.role === "owner" ? "You will see and manage the whole store." : "You will pick a customer, build their order and send it."))}
    <form class="x9-form" novalidate data-testid="join-role" data-role="${esc(f.role)}">
      <label><span>${esc(t("Your name"))}</span><input class="input" name="name" autocomplete="name" required></label>
      <label><span>${esc(t("Choose a username"))}</span><input class="input" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" required><small>${esc(t("Small letters and numbers, no spaces."))}</small></label>
      ${passwordField("password", t("Choose a password"), { autocomplete: "new-password", hint: t("At least {n} characters.", { n: 8 }) })}
      <div class="x9-msg" role="alert"></div><button class="btn btn-primary" type="submit">${esc(t("Create my account"))}</button></form>`);
  wireEyes(c);
  const form = c.querySelector("form"), msg = c.querySelector(".x9-msg"), btn = form.querySelector('[type="submit"]'), v = (n) => form.querySelector(`[name="${n}"]`);
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); msg.textContent = "";
    const name = v("name").value.trim(), username = v("username").value.trim().toLowerCase(), password = v("password").value;
    if (!name) { msg.textContent = say("name"); v("name").focus(); return; }
    if (password.length < 8) { msg.textContent = say("password", 8); v("password").focus(); return; }
    btn.disabled = true; btn.textContent = t("Creating your account…");
    const r = await joinByLink(token, { name, username, password });
    if (!r.ok) { btn.disabled = false; btn.textContent = t("Create my account"); msg.textContent = say(r.error, 8); return; }
    if (r.role === "owner") { await devAuth.signIn(r.login, password); window.location.hash = "#/wholesaler"; window.location.reload(); return; }
    const s = await signInAs(r.username, password, r.wid);
    if (s.ok) await enterAccounts(c, s.accounts.filter((a) => a.role === "sales").slice(0, 1));
    else { window.location.hash = "#/login"; window.location.reload(); }
  });
}

export async function personalLinkView(outlet, params) {
  const token = params?.token;
  card(outlet, `<p class="x9-sub">${esc(t("Loading…"))}</p>`);
  const f = await linkFacts(token);
  if (!f.ok || f.kind !== "account") { deadEnd(outlet, f, () => personalLinkView(outlet, params)); return; }
  const signInPart = () => {
    const c = card(outlet, head(t("Hi {name}", { name: f.name }), t("Sign in to {store}.", { store: f.store })));
    c.appendChild(signInForm({ username: f.username, wid: f.wid }));
    c.querySelector('[name="password"]').focus();
  };
  if (!f.sets_password) { signInPart(); return; }
  const c = card(outlet, `${head(t("Hi {name}", { name: f.name }), `${t("Choose your password for {store}.", { store: f.store })} ${t("Your username is {user}.", { user: f.username })}`)}
    <form class="x9-form" novalidate data-testid="choose-password"><input type="text" name="username" autocomplete="username" value="${esc(f.username)}" hidden>
      ${passwordField("password", t("Choose a password"), { autocomplete: "new-password", hint: t("At least {n} characters.", { n: 6 }) })}
      <div class="x9-msg" role="alert"></div><button class="btn btn-primary" type="submit">${esc(t("Save and sign in"))}</button></form>
    <div class="x9-alt"><button type="button" data-have>${esc(t("I already have a password"))}</button></div>`);
  wireEyes(c);
  c.querySelector("[data-have]").addEventListener("click", signInPart);
  const form = c.querySelector("form"), msg = c.querySelector(".x9-msg"), btn = form.querySelector('[type="submit"]'), pw = form.querySelector('[name="password"]');
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); msg.textContent = "";
    if (pw.value.length < 6) { msg.textContent = say("password", 6); return; }
    btn.disabled = true;
    const r = await choosePassword(token, pw.value);
    if (!r.ok) { btn.disabled = false; msg.textContent = say(r.error, 6); return; }
    const s = await signInAs(r.username, pw.value, r.wid);
    if (s.ok) await enterAccounts(c, s.accounts.filter((a) => a.role === f.role).slice(0, 1)); else signInPart();
  });
}

export const isAccessLinkPath = (p) => /^\/(up|in)\/[^/]+$/.test(p || "");
export function registerAccessLinkRoutes(router) {
  router.register("/up/:token", (o, p) => joinRoleView(o, p));
  router.register("/in/:token", (o, p) => personalLinkView(o, p));
}
