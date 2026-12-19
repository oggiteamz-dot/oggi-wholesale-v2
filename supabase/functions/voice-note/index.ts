// voice-note — an address for one voice note, good for an hour (C0, Desk #997, 19 Dec 2026; migrations 192 and 193).
//
// Until now the folder v2-order-voice was public: whoever had a note's address could hear it for ever. It is private now.
// POST { path, account_id?, staff_id?, token? }, with the store's own sign-in when there is one.
// The database says yes or no for this very caller (v2_voice_allowed): the store's owner, its warehouse and money desks, its salespeople,
// the shop that spoke it, and whoever holds the order's own link. Nothing else is told, not even whether the note exists.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const BUCKET = "v2-order-voice", HOUR = 3600;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "post_only" });
  const b = await req.json().catch(() => ({}));
  const path = String(b?.path || "");
  if (!/^[A-Za-z0-9_-]+\/[0-9a-f]{32}\.[a-z0-9]{2,4}$/.test(path)) return json(400, { error: "bad_request" });

  // asked as the caller, never as ourselves. A signed-out shop sends only the app's public key, which is not a sign-in.
  const sent = req.headers.get("Authorization") || "";
  const auth = /^Bearer eyJ/.test(sent) ? sent : "";
  const ask = await fetch(`${URL_}/rest/v1/rpc/v2_voice_allowed`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Profile": "wholesale_v2", apikey: ANON, Authorization: auth || `Bearer ${ANON}` },
    body: JSON.stringify({ p_path: path, p_account_id: uuid(b?.account_id), p_staff_id: uuid(b?.staff_id), p_token: typeof b?.token === "string" ? b.token.slice(0, 200) : null }),
  });
  if (!ask.ok || (await ask.json()) !== true) return json(403, { error: "not_allowed" });

  const sign = await fetch(`${URL_}/storage/v1/object/sign/${BUCKET}/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: SERVICE, Authorization: `Bearer ${SERVICE}` }, body: JSON.stringify({ expiresIn: HOUR }),
  });
  const s = sign.ok ? await sign.json() : null;
  if (!s?.signedURL) return json(404, { error: "not_found" });
  return json(200, { url: `${URL_}/storage/v1${s.signedURL}`, seconds: HOUR });
});
