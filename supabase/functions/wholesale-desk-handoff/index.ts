// OGGI Wholesale v2 — Desk -> store, already signed in (Chat 8 of 10, Desk #778, 12 Dec 2026)
//
// Brief G1: "the wholesale account and the Desk account are the same account."
// The Desk's client page makes a one-time code (public.desk_client_store_link) and
// opens the store at #/desk-in/<code>. The store posts that code here. This function:
//   1. trades the code for the wholesaler's sign-in email through
//      wholesale_v2.v2_handoff_take — usable by the service role only, works ONCE,
//      for two minutes (migration 148);
//   2. asks Supabase Auth for a one-time sign-in token for that email (no email is
//      sent; generateLink only returns it);
//   3. returns the token hash, which the page turns into a normal session with
//      supabase.auth.verifyOtp({ type: "magiclink", token_hash }).
// Nothing else is returned: no email, no wid. A wrong, used or late code gets 410.
//
// verify_jwt is off on purpose: the caller is, by definition, not signed in to the
// store yet. The one-time code is the credential.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "post_only" }, 405);
  let code = "";
  try { code = String((await req.json())?.code ?? ""); } catch { /* empty body */ }
  if (!/^[0-9a-f]{48}$/.test(code)) return json({ error: "expired" }, 410);

  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, key, { db: { schema: "wholesale_v2" }, auth: { persistSession: false } });

  const { data: took, error: e1 } = await db.rpc("v2_handoff_take", { p_code: code });
  if (e1) return json({ error: "server" }, 500);
  if (!took?.ok) return json({ error: took?.error ?? "expired" }, 410);

  const { data: link, error: e2 } = await db.auth.admin.generateLink({ type: "magiclink", email: took.email });
  const hash = link?.properties?.hashed_token;
  if (e2 || !hash) return json({ error: "server" }, 500);
  return json({ token_hash: hash });
});
