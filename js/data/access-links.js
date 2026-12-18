// OGGI Wholesale v2 — one sign-in, a link per role, sign-in details to send again (Desk #963, migration 186)
//
// signInAs() takes whatever the person has — username, phone or email — and answers with every account it opens. It is the
// only thing the sign-in screen, the invitation, the store link and the personal link call, so a door cannot ask for a
// phone while the message hands out a username again (that is what stopped "zahed1" on 18 Dec).
import { supabase, sbCall } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";
import { waLink } from "./whatsapp.js";

const OFFLINE = "Could not reach the store just now. Check your internet and try again.";

/** { ok, accounts:[…] } | { ok:false, error, waiting? }. Nothing is opened yet: openAccount() does that. */
export async function signInAs(id, password, wid = null) {
  const { data, error } = await sbCall(supabase.rpc("v2_sign_in", { p_id: String(id || "").trim(), p_password: String(password || ""), p_wid: wid || null }));
  if (error) return { ok: false, error: OFFLINE, offline: true };
  const rows = data || [];
  const accounts = rows.filter((r) => r.status === "ok");
  if (accounts.length) return { ok: true, accounts };
  const r = rows[0];
  if (r?.status === "locked") return { ok: false, locked: true, error: "Too many tries. Wait 15 minutes, or ask the store for a new password." };
  if (r?.status === "banned") return { ok: false, known: true, error: `${r.wholesaler_name} has closed this account. Contact them if you think this is a mistake.` };
  if (r?.status === "off") return { ok: false, known: true, error: `This account at ${r.wholesaler_name} is switched off. Ask them to switch it on.` };
  if (r?.status === "waiting") return { ok: false, known: true, waiting: true, store: r.wholesaler_name, error: `${r.wholesaler_name} has not approved you yet. You can sign in as soon as they do.` };
  return { ok: false, error: "That username or phone and password do not match. Ask the store to send your sign-in details again." };
}

/** Open one of the accounts signInAs() answered with. The page must reload or re-mount after it. */
export async function openAccount(a) {
  await devAuth.openPortalAccount({
    role: a.role, wid: a.wid, wholesalerName: a.wholesaler_name, actorId: a.account_id, actorLabel: a.actor_label, accountId: a.account_id,
    ...(a.role === "buyer" ? { clientId: a.client_id, shopName: a.shop_name, discountPct: a.discount_pct } : {}),
  });
}
export const homeOf = (role) => (role === "sales" ? "#/sales" : role === "buyer" ? "#/buyer" : "#/wholesaler");

// ---------------------------------------------------------------------------------- the links
const origin = () => window.location.origin;
export const joinUrl = (token) => `${origin()}/#/up/${token}`;
export const personalUrl = (token) => `${origin()}/#/in/${token}`;
export const storeUrl = (token) => `${origin()}/#/s/${token}`;

export async function roleLinks(renew = null) {
  const { data, error } = await sbCall(supabase.rpc("v2_role_links", { p_renew: renew }));
  return error ? { ok: false, error: OFFLINE } : data || { ok: false, error: OFFLINE };
}
export async function linkFacts(token) {
  const { data, error } = await sbCall(supabase.rpc("v2_access_link_facts", { p_token: String(token || "") }));
  return error ? { ok: false, error: "offline" } : data || { ok: false, error: "dead" };
}
export async function joinByLink(token, { name, username, password }) {
  const { data, error } = await sbCall(supabase.rpc("v2_access_link_join", { p_token: token, p_name: name, p_username: username, p_password: password }));
  return error ? { ok: false, error: "offline" } : data || { ok: false, error: "offline" };
}
export async function choosePassword(token, password) {
  const { data, error } = await sbCall(supabase.rpc("v2_access_link_password", { p_token: token, p_password: password }));
  return error ? { ok: false, error: "offline" } : data || { ok: false, error: "offline" };
}

// ------------------------------------------------------------- the owner's side: one person's details
export async function loginDetails({ accountId = null, clientId = null, choose = false } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_login_details", { p_account_id: accountId, p_client_id: clientId, p_choose: choose }));
  return error ? { ok: false, error: OFFLINE } : data || { ok: false, error: OFFLINE };
}
export async function setLogin(accountId, { username = null, password = null, make = false } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_login", { p_account_id: accountId, p_username: username, p_password: password, p_make: make }));
  return error ? { ok: false, error: OFFLINE } : data || { ok: false, error: OFFLINE };
}
export async function storeOwners() {
  const { data } = await sbCall(supabase.rpc("v2_store_owners"));
  return data || [];
}

/** The message with everything they need. The password is in it only when it was just set: nobody can read an old one. */
export function detailsMessage(d, password = "") {
  return [
    `Hi ${d.name || d.shop || ""}`.trim() + `, here is how you sign in to ${d.store}:`,
    personalUrl(d.token),
    `Username: ${d.username}`,
    password ? `Password: ${password}` : d.chooses ? "Open the link and choose your password." : "",
  ].filter(Boolean).join("\n");
}
export const detailsWhatsapp = (d, password = "") => waLink(d.phone || "", detailsMessage(d, password));
