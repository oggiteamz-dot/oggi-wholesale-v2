// =============================================================================
// OGGI Wholesale v2 — wa-broadcast                     Chat 9, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section H, Recording 163 · 25:19:
//   "Better route: each wholesaler gets their own WhatsApp Business Platform
//    and broadcasts to e.g. 300 customers in one click."
//
// The wholesaler's OWN WhatsApp Business number (Meta Cloud API), never a
// personal WhatsApp — sending many photos from a personal number is what gets
// numbers banned (Hadi: "Khalil sends this way today").
//
// POST { action: "test", to }                       → Meta's hello_world template to one number
// POST { action: "send", recipients: [client ids], template, lang,
//        image_url?, name_param? }                  → one template message per customer
//
// WHO MAY CALL: only a signed-in store owner. verify_jwt is OFF and the function
// does its own check instead (as Chat 8's wholesale-desk-handoff does): the
// caller's own token is passed to PostgREST, and v2_my_role()/v2_my_wid() answer
// for THAT token. A buyer, a salesperson or a stranger gets 403 and nothing is
// sent. The access token is read with the service key, server-side only, and
// never returned.
//
// RULES IT KEEPS
//   • only ACTIVE customers of the caller's own store, with a phone (the same
//     filter as v2_wa_audience) — a forged id list cannot reach another store's
//     customers or a banned shop
//   • at most 1,000 per call, 6 at a time, so a broadcast to 300 finishes in
//     well under a minute and stays inside Meta's per-number throughput
//   • template messages only: Meta allows free-form text only within 24 h of the
//     customer's last message, so a broadcast to people who did not write first
//     must be an approved template
//   • every recipient's result is written to v2_integration_events, so the
//     Integrations activity log shows who got it and who did not
// =============================================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://olaipgdckbgjediddloj.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";
const MAX_RECIPIENTS = 1000;
const PARALLEL = 6;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** Same rule as integration-dispatch's waDigits: digits only, 961 in front of a local Lebanese number. */
function waDigits(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length >= 7 && d.length <= 8) d = "961" + d.replace(/^0/, "");
  return d;
}

async function rest(path: string, init: RequestInit & { asUser?: string } = {}) {
  const token = init.asUser || SERVICE_KEY;
  return fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      apikey: init.asUser ? ANON_KEY : SERVICE_KEY,
      Authorization: `Bearer ${token}`,
      "Accept-Profile": "wholesale_v2",
      "Content-Profile": "wholesale_v2",
      ...(init.headers || {}),
    },
  });
}

async function rpcAsUser(fn: string, userJwt: string, args: Record<string, unknown> = {}) {
  const r = await rest(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args), asUser: userJwt });
  if (!r.ok) return null;
  return r.json();
}

async function sendOne(phoneNumberId: string, accessToken: string, body: unknown) {
  const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { ok: false, reason: "POST only" });
  try {
    const userJwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!userJwt || userJwt === ANON_KEY) return json(401, { ok: false, reason: "Sign in first." });

    // ---- who is this? (answered by the database for the caller's own token)
    const role = await rpcAsUser("v2_my_role", userJwt);
    const wid = await rpcAsUser("v2_my_wid", userJwt);
    if (role !== "wholesaler" || typeof wid !== "string" || !wid) {
      return json(403, { ok: false, reason: "Only the store owner can send WhatsApp broadcasts." });
    }

    // ---- the store's WhatsApp Business number
    const sres = await rest(`/rest/v1/v2_integration_settings?wid=eq.${encodeURIComponent(wid)}&integration_type=eq.whatsapp&select=config,enabled`);
    const srow = (await sres.json())?.[0];
    const phoneNumberId = String(srow?.config?.phone_number_id || "");
    const tres = await rest("/rest/v1/rpc/v2_get_integration_secret", {
      method: "POST", body: JSON.stringify({ p_wid: wid, p_integration_type: "whatsapp", p_secret_name: "access_token" }),
    });
    const accessToken = tres.ok ? await tres.json() : null;
    if (!phoneNumberId || typeof accessToken !== "string" || !accessToken) {
      return json(200, { ok: false, reason: "Connect your WhatsApp Business number first (Phone number ID and access token)." });
    }

    const input = await req.json().catch(() => ({}));
    const action = String(input?.action || "");

    // ---- TEST: Meta's own hello_world template, which every new Business account has
    if (action === "test") {
      const to = waDigits(input?.to || "");
      if (to.length < 9) return json(200, { ok: false, reason: "Type the number to test with, with its country code." });
      const r = await sendOne(phoneNumberId, accessToken, {
        messaging_product: "whatsapp", to, type: "template",
        template: { name: input?.template || "hello_world", language: { code: input?.lang || "en_US" } },
      });
      await rest("/rest/v1/v2_integration_events", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify([{ wid, integration_type: "whatsapp", event_type: "test_message", direction: "outbound",
          status: r.ok ? "success" : "failed", http_status: r.status, detail: `to …${to.slice(-4)}: ${r.text.slice(0, 400)}` }]),
      });
      return json(200, { ok: r.ok, status: r.status, meta: r.text.slice(0, 600) });
    }

    if (action !== "send") return json(400, { ok: false, reason: "Unknown action." });

    // ---- SEND: a broadcast to the store's own active customers
    const template = String(input?.template || "").trim();
    const lang = String(input?.lang || "ar").trim();
    if (!/^[a-z0-9_]{1,512}$/.test(template)) {
      return json(200, { ok: false, reason: "Type the name of a template Meta approved for your number (small letters, numbers and _ only)." });
    }
    const ids: string[] = Array.isArray(input?.recipients) ? input.recipients.map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)) : [];
    if (!ids.length) return json(200, { ok: false, reason: "Choose at least one customer." });
    if (ids.length > MAX_RECIPIENTS) return json(200, { ok: false, reason: `At most ${MAX_RECIPIENTS} customers per broadcast.` });

    const people: any[] = [];
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const r = await rest(`/rest/v1/v2_clients?wid=eq.${encodeURIComponent(wid)}&status=eq.active&id=in.(${chunk.join(",")})&select=id,shop_name,owner_name,phone,active`);
      const rows = r.ok ? await r.json() : [];
      for (const p of rows) if (p.active !== false && waDigits(p.phone || "").length >= 9) people.push(p);
    }
    if (!people.length) return json(200, { ok: false, reason: "None of the chosen customers is active with a phone number." });

    const imageUrl = String(input?.image_url || "").trim();
    const nameParam = !!input?.name_param;
    const results: { id: string; ok: boolean; status: number; text: string; to: string }[] = [];
    let k = 0;
    async function worker() {
      while (k < people.length) {
        const p = people[k++];
        const to = waDigits(p.phone);
        const components: any[] = [];
        if (/^https:\/\//.test(imageUrl)) components.push({ type: "header", parameters: [{ type: "image", image: { link: imageUrl } }] });
        if (nameParam) components.push({ type: "body", parameters: [{ type: "text", text: String(p.owner_name || p.shop_name || "").slice(0, 60) || "👋" }] });
        const r = await sendOne(phoneNumberId, accessToken as string, {
          messaging_product: "whatsapp", to, type: "template",
          template: { name: template, language: { code: lang }, ...(components.length ? { components } : {}) },
        });
        results.push({ id: p.id, ok: r.ok, status: r.status, text: r.text, to });
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL, people.length) }, worker));

    const sent = results.filter((r) => r.ok).length;
    await rest("/rest/v1/v2_integration_events", {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify(results.map((r) => ({
        wid, integration_type: "whatsapp", event_type: "broadcast", direction: "outbound",
        status: r.ok ? "success" : "failed", http_status: r.status,
        detail: `${template} to …${r.to.slice(-4)}: ${r.text.slice(0, 300)}`,
      }))),
    });
    const firstError = results.find((r) => !r.ok)?.text?.slice(0, 400) || "";
    return json(200, { ok: sent > 0, sent, failed: results.length - sent, skipped: ids.length - people.length, firstError });
  } catch (err) {
    return json(200, { ok: false, reason: "unexpected_error", message: String((err as Error)?.message || err) });
  }
});
