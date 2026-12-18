// OGGI Wholesale v2 — real login (Batch 14)
// Desk #963 (18 Dec 2026): ONE sign-in for everybody. It used to open with four role buttons and, for a customer, ask for a
// phone number while every invitation handed out a username. Nobody picks a role any more: the account says what it is.
//   customer, salesperson -> username or phone + password (v2_sign_in, migration 186)
//   store owner           -> the same box; their short name or email goes to Supabase Auth
//   warehouse / finance   -> one tap away, because it needs the store code
// Earlier history:
// Replaces the Batch 0 "pick any role, no password" screen. Three real
// entry points, matching the two-tier auth model in js/lib/dev-auth.js:
//   Owner / Wholesaler -> email + password (real Supabase Auth), plus an
//     invite-code step for a first-time signup (owner/wholesaler accounts
//     are provisioned by invite only -- see dev-auth.js/migration 022).
//   Sales               -> username + password (v2_portal_accounts).
//   Buyer                -> wholesaler code + username + password, plus a
//     "request buyer access" form for someone who doesn't have an account
//     yet (goes to the wholesaler/owner's approval queue).
import { devAuth } from "../lib/dev-auth.js";
// ID-03, 30 Aug 2026 — the OGGI door. See renderBuyerPanel below for why it is
// offered FIRST and why the per-store door is kept rather than replaced.
import { marketplaceLogin, enterStore } from "../data/marketplace.js";
import { signInForm } from "../components/sign-in-form.js";   // Desk #963
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { renderStoreSignupFinder, goToWaitingIfPending } from "./store-access.js";   // 142, Chat 2
// 31 Aug 2026 — which front door was linked. Kept in its own import-free
// module so a Node gate can exercise it; see js/lib/login-doors.js.
import { doorFromHash } from "../lib/login-doors.js";
// Block 7 — the store-staff door. Its own module because the tier is its own
// table; see js/data/staff-auth.js for why it is neither of the other two.
import { staffLogin } from "../data/staff-auth.js";

/** What a wholesaler typed -> the address their login is stored under (Desk #901, 17 Dec 2026).
 * Store logins are short names: "zh" is zh@oggiwholesale.app. Estalon's sign-in already accepts the short
 * name, so this door does too. A full email address (the owner's) is passed through, only trimmed. */
function loginEmail(typed) {
  const t = String(typed ?? "").trim();
  return t && !t.includes("@") ? `${t.toLowerCase()}@oggiwholesale.app` : t;
}

export function renderLogin(outlet, onLoggedIn) {
  const door = doorFromHash(typeof location !== "undefined" ? location.hash : "");
  // "in" — the one box.  "staff" — warehouse / finance.  "find" — a customer without an account.  "invite"/"signup" — OGGI's
  // own invite codes, reachable from #/login/owner and by a person half-way through one; never offered to a customer.
  const pending = devAuth.getSession();
  let step = pending && pending.pendingAuthUser ? "invite" : door?.tab === "staff" ? "staff" : "in";
  let adminStep = "signin";
  const control = door?.tab === "admin";

  const wrap = document.createElement("div");
  wrap.style.cssText = "min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px 16px;";
  outlet.appendChild(wrap);

  function status(el, msg, type) {
    el.textContent = msg;
    el.style.color = type === "error" ? "var(--danger-600,#b3261e)" : type === "success" ? "var(--accent-600,#2f6b4f)" : "var(--text-tertiary)";
    el.style.fontSize = "12px";
    el.style.marginTop = "8px";
  }

  /** Not a customer or a salesperson: the store owner's own sign-in, then the phone sign-in of people waiting for approval. */
  async function ownerOrWaiting(id, password) {
    const r = await devAuth.signIn(loginEmail(id), password);
    if (r.ok) {
      devAuth.forgetPortal();
      if (r.needsInvite) { step = "invite"; render(); } else onLoggedIn(devAuth.getSession());
      return { done: true };
    }
    if (/^[0-9+ ()./-]{6,}$/.test(id)) {
      const m = await marketplaceLogin(id, password);
      if (m.ok && m.stores?.length === 1 && (await enterStore(m.stores[0].wid)).ok) { onLoggedIn(devAuth.getSession()); return { done: true }; }
      if (m.ok && !m.stores?.length && (await goToWaitingIfPending())) return { done: true };
    }
    return { ok: false };
  }

  function render() {
    wrap.innerHTML = "";
    const card = document.createElement("div");
    card.className = "card x9-door";
    const title = { in: "Sign in", staff: "Warehouse or finance", find: "Find your store", invite: "Your invite code", signup: "Create your account" }[step];
    card.innerHTML = `<div class="x9-brand"><b>O</b><h2>${esc(t(title))}</h2></div>${step === "in" ? `<p class="x9-sub">${esc(t("With the username or phone number your store has for you."))}</p>` : ""}`;
    const panel = document.createElement("div");
    card.appendChild(panel);
    if (step === "in") {
      panel.appendChild(signInForm({ fallback: ownerOrWaiting, onIn: () => onLoggedIn(devAuth.getSession()) }));
      const alt = document.createElement("div");
      alt.className = "x9-alt";
      const link = (text, to, id) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t(text); b.setAttribute("data-go", id); b.addEventListener("click", () => { step = to; render(); }); alt.appendChild(b); };
      link("New customer? Find your store", "find", "find");
      link("Warehouse or finance? Sign in here", "staff", "staff");
      if (control) link("I have an invite code from OGGI", "signup", "signup");
      card.appendChild(alt);
    } else {
      if (step === "staff") renderStaffPanel(panel);
      else if (step === "find") renderFind(panel);
      else { adminStep = step; renderAdminPanel(panel); }
      if (step !== "find") {
        const back = document.createElement("div");
        back.className = "x9-alt";
        back.innerHTML = `<button type="button">${esc(t("Back to sign in"))}</button>`;
        back.firstElementChild.addEventListener("click", () => { step = "in"; render(); });
        card.appendChild(back);
      }
    }
    wrap.appendChild(card);
  }

  // 142 (Chat 2): finds the store and opens its own sign-up page, which only ever makes a customer of that store.
  function renderFind(panel) {
    renderStoreSignupFinder(panel, { onBack: () => { step = "in"; render(); } });
  }

  function renderAdminPanel(panel) {
    if (adminStep === "invite") {
      panel.innerHTML = `
        <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">Your account is created — enter the invite code an owner (or, for the very first account, the bootstrap code Claude documented in the Batch 14 deploy record) gave you to activate it.</p>
        <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Invite code</label>
        <input class="input" id="invite-code" style="width:100%;margin-bottom:10px;" placeholder="paste the code here" />
        <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Your name (shown in the app)</label>
        <input class="input" id="invite-label" style="width:100%;margin-bottom:14px;" placeholder="e.g. Hadi Hamza" />
        <button class="btn btn-primary" id="redeem-btn" style="width:100%;">Activate account</button>
        <div id="admin-status"></div>
      `;
      const statusEl = panel.querySelector("#admin-status");
      panel.querySelector("#redeem-btn").addEventListener("click", async () => {
        const code = panel.querySelector("#invite-code").value.trim();
        const label = panel.querySelector("#invite-label").value.trim();
        if (!code) { status(statusEl, "Enter your invite code", "error"); return; }
        const btn = panel.querySelector("#redeem-btn"); btn.disabled = true;
        const result = await devAuth.redeemInvite(code, label);
        btn.disabled = false;
        if (!result.ok) { status(statusEl, result.error, "error"); return; }
        onLoggedIn(devAuth.getSession());
      });
      return;
    }

    if (adminStep === "signup") {
      panel.innerHTML = `
        <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">Create your account with a real email + password. You'll activate it with an invite code next.</p>
        <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Email</label>
        <input class="input" id="su-email" type="email" style="width:100%;margin-bottom:10px;" />
        <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Password (8+ characters)</label>
        <input class="input" id="su-pass" type="password" style="width:100%;margin-bottom:14px;" />
        <button class="btn btn-primary" id="signup-btn" style="width:100%;margin-bottom:8px;">Create account</button>
        <button class="btn btn-ghost btn-sm" id="back-to-signin" style="width:100%;">Back to sign in</button>
        <div id="admin-status"></div>
      `;
      const statusEl = panel.querySelector("#admin-status");
      panel.querySelector("#back-to-signin").remove();
      panel.querySelector("#signup-btn").addEventListener("click", async () => {
        const email = panel.querySelector("#su-email").value.trim();
        const password = panel.querySelector("#su-pass").value;
        if (!email || password.length < 8) { status(statusEl, "Enter a valid email and an 8+ character password", "error"); return; }
        const btn = panel.querySelector("#signup-btn"); btn.disabled = true;
        const result = await devAuth.signUp(email, password);
        btn.disabled = false;
        if (!result.ok) { status(statusEl, result.error, "error"); return; }
        if (result.needsEmailConfirmation) {
          status(statusEl, "Check your email to confirm your address, then come back and sign in.", "success");
          return;
        }
        step = "invite"; render();
      });
      return;
    }

  }

  // -------------------------------------------------------------- Block 7 ----
  // The warehouse and finance desks. Migrations 132/133.
  //
  // It asks for the STORE as well as the username, unlike the sales door. A
  // desk always belongs to one store, so there is no global username space --
  // which means two wholesalers can both have a login called "warehouse"
  // without either of them discovering that the other took the name.
  function renderStaffPanel(panel) {
    panel.innerHTML = `
      <p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px;">
        For the warehouse and finance desks. Your manager gives you these.
      </p>
      <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Store code</label>
      <input class="input" id="staff-wid" autocomplete="organization"
             style="width:100%;margin-bottom:10px;" placeholder="e.g. demo-loom" />
      <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Username</label>
      <input class="input" id="staff-user" autocomplete="username" style="width:100%;margin-bottom:10px;" />
      <label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Password</label>
      <input class="input" id="staff-pass" type="password" autocomplete="current-password"
             style="width:100%;margin-bottom:14px;" />
      <button class="btn btn-primary" id="staff-btn" style="width:100%;min-height:48px;">Sign in</button>
      <div id="staff-status"></div>
      <p style="font-size:11px;color:var(--text-tertiary);margin-top:12px;">
        These logins are created by the wholesaler from their Team screen. They open
        only the picking or finance screens — not the rest of the store.
      </p>
    `;
    const statusEl = panel.querySelector("#staff-status");
    const go = async () => {
      const wid = panel.querySelector("#staff-wid").value.trim();
      const user = panel.querySelector("#staff-user").value.trim();
      const pass = panel.querySelector("#staff-pass").value;
      if (!wid || !user || !pass) { status(statusEl, "Enter the store code, your username and your password", "error"); return; }
      const btn = panel.querySelector("#staff-btn"); btn.disabled = true;
      const result = await staffLogin(wid, user, pass);
      btn.disabled = false;
      if (!result.ok) { status(statusEl, result.error, "error"); return; }
      // The session was written by staffLogin; devAuth re-resolves it on the
      // next bootstrap, but the shell needs it NOW, so hand the shape over.
      //
      // FIXED 18 Sep 2026: handing it to onLoggedIn was not enough. app.js
      // passes `() => mountShell()`, a callback that ignores its argument, and
      // mountShell() reads devAuth.getSession() — which staff-auth.js has no
      // way to write, because it is deliberately a separate tier. The result
      // was a desk login that succeeded on the server and returned the person
      // to the sign-in form. Both desks were unreachable in production.
      devAuth.adoptSession(result.session);
      onLoggedIn(result.session);
    };
    panel.querySelector("#staff-btn").addEventListener("click", go);
    panel.querySelector("#staff-pass").addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
  }

  render();
}
