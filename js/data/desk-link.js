// OGGI Wholesale v2 — THE STORE AND THE DESK ARE ONE ACCOUNT (Chat 8 of 10, Desk #778, 12 Dec 2026)
//
// Brief G1 (walkthrough 163 · 16:04–16:27): "the wholesale account and the Desk
// account are the same account, they talk to each other — but keep it as a
// separate function, so the Desk can still be sold on its own."
//
// The link itself, the one-time codes and every rule are in the database
// (migration 148). This file only asks:
//   myDeskLink()       is this store joined to a Desk? (false for everyone else)
//   openMyDesk()       one tap from the store to the Desk, already signed in
//   redeemDeskCode(c)  the Desk sent someone here with a one-time code: sign them
//                      in as their store (edge function wholesale-desk-handoff)
import { supabase, sbCall } from "../lib/supabase-client.js";

const FN_URL = "https://olaipgdckbgjediddloj.supabase.co/functions/v1/wholesale-desk-handoff";
const PUBLISHABLE = "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";

let cached = null;
export async function myDeskLink({ fresh = false } = {}) {
  if (cached && !fresh) return cached;
  const { data, error } = await sbCall(supabase.rpc("v2_my_desk_link"));
  cached = !error && data ? data : { linked: false };
  return cached;
}

export async function openMyDesk() {
  const { data, error } = await sbCall(supabase.rpc("v2_open_my_desk"));
  if (error || !data?.url) return { ok: false, error: error?.message || "no_desk" };
  return { ok: true, url: data.url };
}

/** Returns { ok } once the store session exists, or { ok:false, error }. */
export async function redeemDeskCode(code) {
  if (!/^[0-9a-f]{48}$/.test(String(code || ""))) return { ok: false, error: "expired" };
  let r;
  try {
    r = await fetch(FN_URL, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: PUBLISHABLE },
      body: JSON.stringify({ code }),
    });
  } catch { return { ok: false, error: "network" }; }
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.token_hash) return { ok: false, error: body.error || "expired" };
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: body.token_hash });
  if (error) return { ok: false, error: error.message || "expired" };
  return { ok: true };
}
