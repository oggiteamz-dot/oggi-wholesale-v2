// OGGI Wholesale v2 — "Send a join link" on the owner's Wholesalers screen (migration 164, Desk #901, Dec 16 2026)
//
// The owner types the store's name and gets a link to send. The wholesaler opens it, picks their own username and
// password, and their store + Estalon account are made together. Nobody at OGGI ever sees the password.
// The link is shown once: only a hash of it is stored. A lost link is cancelled here and a new one made.
import { supabase, sbCall } from "../lib/supabase-client.js";
import { toast } from "../components/toast.js";
import { esc } from "../lib/utils.js";

const STATE = { waiting: ["Waiting for them", "badge-warning"], joined: ["Joined", "badge-success"], expired: ["Expired", "badge-neutral"], cancelled: ["Cancelled", "badge-neutral"] };

/** The button and the panel it opens. onMade is not needed: a store appears in the list below once they join. */
export function joinLinkPanel() {
  const wrap = document.createElement("div");
  wrap.style.cssText = "margin-bottom:16px;";
  const open = document.createElement("button");
  open.type = "button"; open.className = "btn btn-secondary"; open.textContent = "Send a join link";
  open.setAttribute("aria-expanded", "false");
  const panel = document.createElement("div");
  panel.className = "card"; panel.hidden = true; panel.style.cssText = "padding:16px;margin-top:12px;";
  panel.innerHTML = `
    <div style="font-weight:650;margin-bottom:4px;">Send a join link</div>
    <p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px;">They choose their own username and password. It opens both Estalon and their store. Works once, for 7 days.</p>
    <form style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;">
      <label style="font-size:12px;color:var(--text-secondary);">Store name<br><input class="input" name="brand" maxlength="60" required placeholder="e.g. SpeedX Wholesale" style="width:240px;max-width:100%;min-height:44px;"></label>
      <label style="font-size:12px;color:var(--text-secondary);">Estalon items a month<br><input class="input" name="items" type="number" min="0" max="500" value="20" required style="width:130px;min-height:44px;"></label>
      <button class="btn btn-primary" type="submit" style="min-height:44px;">Make the link</button>
    </form>
    <div data-out style="margin-top:14px;"></div>
    <div data-list style="margin-top:14px;"></div>`;
  wrap.append(open, panel);
  const out = panel.querySelector("[data-out]"), list = panel.querySelector("[data-list]"), form = panel.querySelector("form");

  async function paint() {
    const { data, error } = await sbCall(supabase.rpc("v2_store_links_list"));
    if (error) { list.textContent = "Could not load your links."; return; }
    list.innerHTML = (data || []).map((l) => {
      const [t, k] = STATE[l.state] || STATE.expired;
      return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--border);font-size:13px;">
        <strong>${esc(l.brand)}</strong><span class="badge ${k}">${t}</span>
        <span style="color:var(--text-tertiary);font-size:12px;">${l.wid ? esc(l.wid) + " · " : ""}${Number(l.items)} items a month</span>
        ${l.state === "waiting" ? `<button type="button" class="btn btn-ghost btn-sm" data-cancel="${esc(l.id)}">Cancel link</button>` : ""}</div>`;
    }).join("");
  }
  list.addEventListener("click", async (e) => {
    const id = e.target.closest("[data-cancel]")?.dataset.cancel;
    if (!id) return;
    const { error } = await sbCall(supabase.rpc("v2_store_link_cancel", { p_id: id }));
    toast(error ? "Could not cancel the link" : "Link cancelled", { type: error ? "danger" : "success" });
    out.innerHTML = ""; paint();
  });
  open.addEventListener("click", () => {
    panel.hidden = !panel.hidden; open.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) { paint(); form.elements.brand.focus(); }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button"); btn.disabled = true;
    const brand = form.elements.brand.value.trim();
    const { data, error } = await sbCall(supabase.rpc("v2_store_link_make", { p_brand: brand, p_monthly_items: Number(form.elements.items.value) }));
    btn.disabled = false;
    if (error || !data?.ok) { toast("Could not make the link", { type: "danger" }); return; }
    const url = `${location.origin}/estalon/#/join/${data.code}`;
    const msg = `Hi ${brand}, here is your link to join. Choose your username and password and you're in:\n${url}`;
    out.innerHTML = `<div style="background:var(--bg-sunken);border-radius:8px;padding:12px;">
      <div style="font-size:13px;word-break:break-all;">${esc(url)}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        <a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Send on WhatsApp</a>
        <button type="button" class="btn btn-secondary btn-sm" data-copy>Copy link</button></div>
      <div style="font-size:12px;color:var(--text-tertiary);margin-top:8px;">Copy or send it now. It is shown only once.</div></div>`;
    out.querySelector("[data-copy]").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(url); toast("Link copied", { type: "success" }); } catch { toast("Press and hold the link to copy it", { type: "danger" }); }
    });
    form.reset(); paint();
  });
  return wrap;
}
