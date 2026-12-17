// OGGI Wholesale v2 — "Missing colours" on the product view (Desk #929, 17 Dec 2026).
//
// Hadi: "in their back end, they see something's missing, they just click on the product and request generation, and say we want extra
// colours ... and everything still gets tracked on Estalon." So the product view says which colours have no image of their own, and one
// button opens Estalon on this very product (same sign-in), where they are asked for, reviewed and tracked like every other image.
// Loaded only when a product is opened; a store without Estalon, or a product without Estalon images, sees nothing.
import { supabase, sbCall } from "../lib/supabase-client.js";
import { esc } from "../lib/utils.js";

export async function missingColoursSection(code) {
  if (!code) return null;
  const { data, error } = await sbCall(supabase.rpc("v2_estalon_colours", { p_code: code }));
  if (error || !data?.can) return null;
  const miss = data.colours.filter((c) => c.state === "missing"), going = data.colours.filter((c) => c.state === "making" || c.state === "review");
  const el = document.createElement("section");
  el.className = "pdet-section";
  el.dataset.missingColours = String(miss.length);
  el.innerHTML = `<h5>Colour images</h5>
    <p>${miss.length ? `<strong>No image yet:</strong> ${miss.map((c) => esc(c.name)).join(", ")}` : "Every colour has an image."}${
      going.length ? `<br>On the way in Estalon: ${going.map((c) => esc(c.name)).join(", ")}` : ""}</p>
    <div><a class="btn ${miss.length ? "btn-primary" : ""} btn-sm" href="/estalon/#/colours/${encodeURIComponent(code)}?from=shop">${miss.length ? "Request missing colours" : "Request another colour"}</a></div>`;
  return el;
}
