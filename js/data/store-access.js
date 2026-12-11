// =============================================================================
// OGGI Wholesale v2 — STORE ACCESS & CUSTOMER ACCOUNTS     Chat 2, Desk #778, 12 Dec 2026
// =============================================================================
// The browser half of migration 142. Every decision — open or closed, who sees
// goods before approval, whose password is right — is made in the database.
// This file only carries the questions and the answers.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { marketplaceSession } from "./marketplace.js";

/** The store's own sign-up page. `s` for STORE — not `j` (a link a
 *  wholesaler made for someone), `i` (an invitation) or `c` (a catalogue). */
export function storeSignupUrl(token) {
  const base = `${location.origin}${location.pathname}`;
  return `${base}#/s/${encodeURIComponent(token || "")}`;
}

export function storeSignupWhatsappHref(token, wholesalerName) {
  const text = `${wholesalerName ? wholesalerName + " — " : ""}sign up to order from us / سجّل لتطلب منّا:\n${storeSignupUrl(token)}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// ------------------------------------------------------------ the wholesaler

/** { accessMode: 'open'|'closed', showBeforeApproval, token, joinedCount, waitingCount } */
export async function getStoreAccess() {
  const { data, error } = await sbCall(supabase.rpc("v2_store_access"));
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return null;
  return {
    accessMode: row.access_mode === "open" ? "open" : "closed",
    showBeforeApproval: !!row.show_before_approval,
    token: row.token || null,
    joinedCount: Number(row.joined_count || 0),
    waitingCount: Number(row.waiting_count || 0),
  };
}

/** Pass null to leave a setting as it is. */
export async function setStoreAccess({ accessMode = null, showBeforeApproval = null } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_store_access", {
    p_access_mode: accessMode, p_show_before_approval: showBeforeApproval,
  }));
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return { ok: false, error: "Could not save that just now. Try again." };
  if (!row.ok) return { ok: false, error: row.msg || "Could not save that." };
  return {
    ok: true, msg: row.msg || "",
    accessMode: row.access_mode, showBeforeApproval: !!row.show_before_approval, token: row.token,
  };
}

/** Trader / regular customer, set by the wholesaler on the Clients screen. */
export async function setClientBuyerKind(clientId, kind) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_client_buyer_kind", {
    p_client_id: clientId, p_buyer_kind: kind || null,
  }));
  return !error && data === true;
}

/** id → buyer_kind for this wholesaler's clients (RLS scopes the read). */
export async function getClientKinds(wid) {
  const { data, error } = await sbCall(
    supabase.from("v2_clients").select("id,buyer_kind").eq("wid", wid)
  );
  const map = new Map();
  if (!error && Array.isArray(data)) data.forEach((r) => map.set(r.id, r.buyer_kind || null));
  return map;
}

// --------------------------------------------------------------- the stranger

/** From a wholesaler code to that store's sign-up page token. */
export async function storeSignupLink(wid) {
  const { data, error } = await sbCall(supabase.rpc("v2_store_signup_link", { p_wid: String(wid || "") }));
  const row = Array.isArray(data) ? data[0] : data;
  if (error) return { ok: false, error: "network" };
  if (!row?.token) return { ok: false, error: "not_found" };
  return { ok: true, token: row.token, wholesalerName: row.wholesaler_name || null, accessMode: row.access_mode };
}

/** { isStoreLink, wholesalerName, accessMode, showBeforeApproval, slaHours } or null on a network error. */
export async function storeLinkFacts(token) {
  const { data, error } = await sbCall(supabase.rpc("v2_store_link_facts", { p_token: String(token || "") }));
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return {
    isStoreLink: !!row?.is_store_link,
    wholesalerName: row?.wholesaler_name || null,
    accessMode: row?.access_mode || null,
    showBeforeApproval: !!row?.show_before_approval,
    slaHours: row?.sla_hours == null ? null : Number(row.sla_hours),
  };
}

/** Products and photos before approval. There is no price in this result. */
export async function storePreview(token) {
  const { data, error } = await sbCall(supabase.rpc("v2_store_preview", { p_token: String(token || "") }));
  if (error || !Array.isArray(data)) return [];
  return data.map((r) => ({
    id: r.product_id, name: r.name || "", category: r.category || "",
    imageUrl: r.image_url || null, colours: Number(r.colours || 0),
  }));
}

/** Everything a phone-signed-in person is still waiting on. */
export async function sessionWaiting() {
  const s = marketplaceSession();
  if (!s?.sessionId || !s?.token) return { signedIn: false, rows: [] };
  const { data, error } = await sbCall(supabase.rpc("v2_session_waiting", {
    p_session_id: s.sessionId, p_token: s.token,
  }));
  if (error || !Array.isArray(data)) return { signedIn: true, rows: [], error: true };
  return {
    signedIn: true,
    rows: data.map((r) => ({
      wid: r.wid, wholesalerName: r.wholesaler_name || r.wid, status: r.status,
      requestedAt: r.requested_at, slaHours: r.sla_hours == null ? null : Number(r.sla_hours),
      hoursWaiting: Number(r.hours_waiting || 0), reason: r.reason_text || null,
      storeToken: r.store_token || null, showBeforeApproval: !!r.show_before_approval,
    })),
  };
}

// ------------------------------------------------------------------ my account

export async function getBuyerAccount(accountId) {
  if (!accountId) return null;
  const { data, error } = await sbCall(supabase.rpc("v2_buyer_account", { p_account_id: accountId }));
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return null;
  return {
    username: row.username || "", shopName: row.shop_name || "", ownerName: row.owner_name || "",
    phone: row.phone || "", buyerKind: row.buyer_kind || null, sells: row.sells || [],
    wholesalerName: row.wholesaler_name || "", mustChangePassword: !!row.must_change_password,
  };
}

/** Every change needs the current password; the database checks it. */
export async function updateBuyerAccount(accountId, { currentPassword, newUsername, newPassword, buyerKind } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_buyer_account_update", {
    p_account_id: accountId,
    p_current_password: String(currentPassword || ""),
    p_new_username: newUsername ? String(newUsername).trim() : null,
    p_new_password: newPassword ? String(newPassword) : null,
    p_buyer_kind: buyerKind || null,
  }));
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return { ok: false, error: "Could not save that just now. Try again." };
  return row.ok ? { ok: true, msg: row.msg || "Saved.", username: row.username } : { ok: false, error: row.msg };
}
