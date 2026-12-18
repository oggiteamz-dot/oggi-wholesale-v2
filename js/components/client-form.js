// OGGI Wholesale v2 — "Add a client" (migration 060)
//
// Hadi, 20 Aug 2026: "I want them to be able to create this account by the
// bare minimum, meaning the required stuff are on the top. And then the
// secondary important stuff can be created another day. That's not a
// problem. Just to make it easier for them to actually do this."
//
// Desk #963 (18 Dec 2026): three things to fill in, not six. What they sell is optional, the password is optional (they
// choose their own from the link), and the result is the "Sign-in details" sheet (js/components/login-details.js).
import { esc } from "../lib/utils.js";
import { openLoginDetails } from "./login-details.js";   // Desk #963
import { renderTagInput } from "./tag-input.js";
import { createClient } from "../data/clients.js";

// Sensible starting suggestions for "what do they sell". Not a closed
// list -- the tag input accepts anything typed. A closed list would be us
// deciding what trades exist, which is exactly the mistake the wholesaler
// -owned field toggle (v2_wholesalers.client_fields) exists to avoid.
const SELLS_SUGGESTIONS = [
  "Womenswear", "Menswear", "Kidswear", "Babywear", "Denim", "Footwear",
  "Accessories", "Bags", "Lingerie", "Sportswear", "Abaya", "Homewear",
];

const BUSINESS_TYPES = [
  ["", "—"],
  ["shop", "Shop"],
  ["boutique", "Boutique"],
  ["market_stall", "Market stall"],
  ["online", "Online only"],
  ["distributor", "Distributor"],
  ["other", "Other"],
];

function field(label, id, { type = "text", required = false, placeholder = "", width = "100%" } = {}) {
  return `
    <div style="flex:1 1 ${width === "100%" ? "100%" : width};min-width:0;">
      <label for="${id}" style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">
        ${esc(label)}${required ? ` <span style="color:var(--danger,#b42318);">*</span>` : ""}
      </label>
      <input class="input" id="${id}" type="${type}" placeholder="${esc(placeholder)}" style="width:100%;" />
    </div>`;
}

/** The "Add a client" card. `onCreated` is called after a successful save
 *  so the list behind it can refresh. */
export function renderClientForm({ onCreated = () => {} } = {}) {
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText = "padding:18px;margin-bottom:16px;";

  card.innerHTML = `
    <div style="font-weight:700;font-size:15px;margin-bottom:2px;">Add a client</div>
    <div style="font-size:12px;color:var(--text-secondary);margin-bottom:14px;">
      Their shop, their name and their phone. One phone can have several shops.
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
      ${field("Company name", "cf-shop", { required: true, placeholder: "Boutique Farah", width: "220px" })}
      ${field("Owner name", "cf-owner", { required: true, placeholder: "Farah Chami", width: "200px" })}
      ${field("Owner phone", "cf-phone", { required: true, placeholder: "03 456 789", width: "170px" })}
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:4px;">
      ${field("Username", "cf-user", { required: true, placeholder: "farah", width: "170px" })}
      <div style="flex:1 1 240px;min-width:0;">
        <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">
          Password (optional)
        </label>
        <div style="display:flex;gap:8px;align-items:center;">
          <input class="input" id="cf-pass" type="text" placeholder="Leave empty: they choose their own" style="flex:1;min-width:0;" />
          <button type="button" class="btn btn-ghost btn-sm" id="cf-gen" title="Generate a random password">Generate</button>
        </div>
        <div style="font-size:11px;color:var(--text-tertiary);margin-top:4px;">
          You can change it and send it again anytime from “Sign-in details”.
        </div>
      </div>
    </div>

    <button type="button" id="cf-more-toggle" class="btn btn-ghost btn-sm" style="margin:10px 0;">
      ▸ Add more details <span style="color:var(--text-tertiary);font-weight:400;">(optional)</span>
    </button>

    <div id="cf-more" hidden style="border-top:1px solid var(--border-subtle);padding-top:14px;">
    <div style="margin-bottom:12px;">
      <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">
        What do they sell?
      </label>
      <div id="cf-sells-host"></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;" id="cf-sells-suggest"></div>
    </div>

      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
        ${field("City", "cf-city", { width: "150px" })}
        ${field("Area / district", "cf-area", { width: "150px" })}
        ${field("Address", "cf-address", { width: "240px" })}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
        ${field("Second phone", "cf-phone2", { width: "150px" })}
        ${field("Email", "cf-email", { type: "email", width: "200px" })}
        ${field("Instagram", "cf-instagram", { placeholder: "@handle", width: "160px" })}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
        <div style="flex:1 1 150px;min-width:0;">
          <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Business type</label>
          <select class="input" id="cf-btype" style="width:100%;">
            ${BUSINESS_TYPES.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}
          </select>
        </div>
        ${field("Branches", "cf-branches", { type: "number", width: "110px" })}
        ${field("Years in business", "cf-years", { type: "number", width: "140px" })}
        <div style="flex:1 1 130px;min-width:0;">
          <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Language</label>
          <select class="input" id="cf-lang" style="width:100%;">
            <option value="">—</option><option value="AR">Arabic</option>
            <option value="EN">English</option><option value="FR">French</option>
          </select>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:4px;">
        ${field("Discount %", "cf-discount", { type: "number", placeholder: "0", width: "110px" })}
        <div style="flex:1 1 130px;min-width:0;">
          <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Customer tier</label>
          <select class="input" id="cf-tier" style="width:100%;">
            ${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">Tier ${n}</option>`).join("")}
          </select>
        </div>
        ${field("Note", "cf-note", { width: "240px" })}
      </div>
      <div style="font-size:11px;color:var(--text-tertiary);margin-top:10px;">
        Nothing here is required. A client with only the fields above works exactly the same.
      </div>
    </div>

    <div id="cf-error" style="color:var(--danger,#b42318);font-size:13px;min-height:18px;margin:10px 0 6px;"></div>
    <button type="button" class="btn btn-primary" id="cf-save">Add client</button>
  `;

  const $ = (id) => card.querySelector("#" + id);

  // ---- what they sell -------------------------------------------------
  const sells = renderTagInput({ placeholder: "Type a category and press Enter" });
  $("cf-sells-host").appendChild(sells.el);

  const suggestRow = $("cf-sells-suggest");
  SELLS_SUGGESTIONS.forEach((s) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "btn btn-ghost btn-sm";
    chip.style.cssText = "padding:2px 10px;font-size:12px;border-radius:999px;";
    chip.textContent = "+ " + s;
    chip.addEventListener("click", () => {
      const cur = sells.getValues();
      if (!cur.some((v) => v.toLowerCase() === s.toLowerCase())) sells.setValues(cur.concat([s]));
    });
    suggestRow.appendChild(chip);
  });

  // ---- username auto-suggested from the owner's name -------------------
  // Endowed progress, cheaply: the field is already filled by the time
  // they reach it, so the form reads as shorter than it is. Only ever
  // suggests -- once the wholesaler types their own, we stop touching it.
  let userTouched = false;
  $("cf-user").addEventListener("input", () => { userTouched = true; });
  $("cf-owner").addEventListener("input", () => {
    if (userTouched) return;
    const first = $("cf-owner").value.trim().split(/\s+/)[0] || "";
    $("cf-user").value = first.toLowerCase().replace(/[^a-z0-9]/g, "");
  });

  // ---- more details fold ----------------------------------------------
  $("cf-more-toggle").addEventListener("click", () => {
    const box = $("cf-more");
    box.hidden = !box.hidden;
    $("cf-more-toggle").innerHTML = box.hidden
      ? `▸ Add more details <span style="color:var(--text-tertiary);font-weight:400;">(optional)</span>`
      : `▾ Hide extra details`;
  });

  // ---- generate a password in the browser ------------------------------
  // Only a convenience so the wholesaler can SEE it before saving. The
  // authoritative generation is server-side when this field is left
  // empty; this one is never trusted for anything.
  $("cf-gen").addEventListener("click", () => {
    const abc = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const buf = new Uint32Array(12);
    crypto.getRandomValues(buf);
    $("cf-pass").value = Array.from(buf, (n) => abc[n % abc.length]).join("");
  });

  // ---- save -------------------------------------------------------------
  $("cf-save").addEventListener("click", async () => {
    const err = $("cf-error");
    err.textContent = "";

    const shop  = $("cf-shop").value.trim();
    const owner = $("cf-owner").value.trim();
    const phone = $("cf-phone").value.trim();
    const list  = sells.getValues();
    const user  = $("cf-user").value.trim();

    // Checked here for a fast, specific message; checked AGAIN in
    // v2_create_client, which is the one that actually decides.
    const missing = [];
    if (!shop)  missing.push("company name");
    if (!owner) missing.push("owner name");
    if (!phone) missing.push("owner phone");
    if (!user)  missing.push("username");
    if (missing.length) {
      err.textContent = "Still needed: " + missing.join(", ") + ".";
      return;
    }

    const extra = {
      city: $("cf-city").value.trim(),
      area: $("cf-area").value.trim(),
      address: $("cf-address").value.trim(),
      phone2: $("cf-phone2").value.trim(),
      email: $("cf-email").value.trim(),
      instagram: $("cf-instagram").value.trim(),
      business_type: $("cf-btype").value,
      branches: $("cf-branches").value.trim(),
      years_in_business: $("cf-years").value.trim(),
      language: $("cf-lang").value,
      note: $("cf-note").value.trim(),
    };

    const btn = $("cf-save");
    btn.disabled = true; btn.textContent = "Adding…";

    const res = await createClient({
      shopName: shop, ownerName: owner, phone, sells: list, username: user,
      password: $("cf-pass").value.trim() || null,
      discountPct: Number($("cf-discount").value || 0),
      accessTier: Number($("cf-tier").value || 1),
      extra,
    });

    btn.disabled = false; btn.textContent = "Add client";

    if (!res.ok) {
      // Deliberately does NOT clear the form. Re-typing eight fields
      // because one was a duplicate is the single most avoidable reason
      // people give up on a form.
      err.textContent = res.msg || "Could not add this client.";
      return;
    }

    // Desk #963: their link, username and password on one sheet, ready to send — and there again whenever it is needed.
    const typed = $("cf-pass").value.trim();
    onCreated();
    await openLoginDetails({ accountId: res.account_id, password: typed, choose: !typed });

    // Reset for the next one -- wholesalers add clients in batches.
    ["cf-shop","cf-owner","cf-phone","cf-user","cf-pass","cf-city","cf-area","cf-address",
     "cf-phone2","cf-email","cf-instagram","cf-branches","cf-years","cf-discount","cf-note"]
      .forEach((id) => { const el = $(id); if (el) el.value = ""; });
    sells.clear();
    userTouched = false;
  });

  return card;
}
