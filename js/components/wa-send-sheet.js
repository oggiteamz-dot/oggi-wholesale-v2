// =============================================================================
// OGGI Wholesale v2 — "Send on WhatsApp" sheet        Chat 9, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section H (Recording 163 · 26:20–26:36):
//   "Send on WhatsApp: zip file or loose photos, a preset message, pick groups
//    or people."   + "normal photos or full-resolution files".
//
// One sheet, opened from three places: Inventory › Products (select items),
// Product photos (approved AI images) and the WhatsApp page.
//
// HOW IT SENDS (phase 1, decided on Desk #778):
//   1. "Get photos ready" downloads the photos and makes real files (and a zip
//      if asked). This is a separate tap because a phone only lets a page open
//      the share sheet straight after a tap — downloading 20 photos first would
//      use that moment up.
//   2. "Send on WhatsApp" opens the phone's share sheet with the files ATTACHED.
//      The wholesaler picks WhatsApp, then the people or groups. The message is
//      passed along and also copied, because WhatsApp on some phones drops text
//      that comes with photos.
//      More than 30 photos are split into groups of 30 (WhatsApp's own limit per
//      send), one tap each.
//   3. A laptop cannot hand files to WhatsApp, so it downloads them and opens
//      WhatsApp (Web or the app) with the message ready to paste the photos into.
//
// Every dialog goes through js/lib/modal-stack.js, so it closes when you navigate.
// =============================================================================

import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { openModal } from "../lib/modal-stack.js";
import { esc } from "../lib/utils.js";
import { t, applyDir, lang } from "../lib/i18n.js";
import { toast } from "./toast.js";
import {
  photosAsFiles, zipOf, canShareFiles, downloadFile, waLink, fillMessage,
  DEFAULT_MESSAGE_AR, DEFAULT_MESSAGE_EN, listPresets, savePreset, storeLinkForMessage,
  logShare, waAudience, itemLines,
} from "../data/whatsapp.js";

const PER_SEND = 30;

/**
 * @param {object} o
 * @param {{code?:string,name?:string,price?:number,images:string[]}[]} o.items
 * @param {string} [o.store]   the store's name, for {store}
 * @param {string} [o.source]  where it was opened from (for the log)
 */
export async function openWaSendSheet({ items = [], store = "", source = "products" } = {}) {
  const withPhotos = items.filter((it) => (it.images || []).length);
  const photoCount = withPhotos.reduce((n, it) => n + it.images.length, 0);

  const back = document.createElement("div");
  back.className = "wa-sheet-back";
  const sheet = document.createElement("div");
  sheet.className = "wa-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  applyDir(sheet);
  back.appendChild(sheet);

  const thumbs = withPhotos.slice(0, 12).map((it) =>
    `<img src="${esc(pic(it.images[0], "thumb"))}" alt="${esc(it.code || it.name || "")}" loading="lazy">`).join("");
  sheet.innerHTML = `
    <div class="wa-sheet-grip" aria-hidden="true"></div>
    <div class="wa-sheet-head">
      <div>
        <h3>💬 ${esc(t("Send on WhatsApp"))}</h3>
        <p class="muted">${esc(t("{n} products · {m} photos", { n: items.length, m: photoCount }))}</p>
      </div>
      <button type="button" class="btn btn-ghost wa-x" data-a="close" aria-label="${esc(t("Close"))}">✕</button>
    </div>
    <div class="wa-thumbs">${thumbs}${withPhotos.length > 12 ? `<span class="wa-more">+${withPhotos.length - 12}</span>` : ""}</div>
    ${items.length > withPhotos.length ? `<p class="wa-warn">${esc(t("{n} of these have no photo yet — only their name and price go in the message.", { n: items.length - withPhotos.length }))}</p>` : ""}

    <fieldset class="wa-seg" data-k="as">
      <legend>${esc(t("Send as"))}</legend>
      <label><input type="radio" name="wa-as" value="photos" checked><span>🖼 ${esc(t("Loose photos"))}</span></label>
      <label><input type="radio" name="wa-as" value="zip"><span>🗂 ${esc(t("One zip file"))}</span></label>
    </fieldset>
    <fieldset class="wa-seg" data-k="q">
      <legend>${esc(t("Quality"))}</legend>
      <label><input type="radio" name="wa-q" value="normal" checked><span>⚡ ${esc(t("Normal (fast)"))}</span></label>
      <label><input type="radio" name="wa-q" value="full"><span>🔍 ${esc(t("Full resolution"))}</span></label>
    </fieldset>

    <label class="wa-label" for="wa-preset">${esc(t("Message"))}</label>
    <select id="wa-preset" class="input wa-preset"></select>
    <textarea class="input wa-msg" rows="6" aria-label="${esc(t("Message"))}"></textarea>
    <div class="wa-row">
      <button type="button" class="btn btn-ghost btn-sm" data-a="save-msg">💾 ${esc(t("Save this message"))}</button>
      <span class="muted wa-hint">${esc(t("{store} {items} {link} are filled in for you."))}</span>
    </div>

    <div class="wa-to" hidden>
      <label class="wa-label" for="wa-to">${esc(t("Open WhatsApp for"))}</label>
      <select id="wa-to" class="input"><option value="">${esc(t("I will choose in WhatsApp"))}</option></select>
    </div>

    <div class="wa-progress" hidden><div class="wa-bar"><span></span></div><p class="muted"></p></div>
    <div class="wa-send-btns"></div>
    <button type="button" class="btn btn-primary wa-go" data-a="prepare">📦 ${esc(t("Get photos ready"))}</button>
    <p class="wa-safe muted">🛡 ${esc(t("This sends from your own WhatsApp, one chat or group at a time. To reach hundreds of customers at once without risking your number, use WhatsApp Business."))}
      <a href="#/wholesaler/whatsapp/business">${esc(t("Set it up"))} →</a></p>`;

  const close = openModal(back, { label: t("Send on WhatsApp") });
  back.addEventListener("click", (e) => { if (e.target === back) close(); });
  sheet.querySelector('[data-a="close"]').onclick = () => close();

  const msg = sheet.querySelector(".wa-msg");
  const presetSel = sheet.querySelector(".wa-preset");
  const link = await storeLinkForMessage();
  const fillWith = (tpl) => { msg.value = fillMessage(tpl, { store, items, link }); };

  // ---- saved messages
  const presets = await listPresets().catch(() => []);
  const defaults = [
    { id: "ar", title: t("Arabic (default)"), body: DEFAULT_MESSAGE_AR },
    { id: "en", title: t("English (default)"), body: DEFAULT_MESSAGE_EN },
  ];
  const all = [...presets, ...defaults];
  presetSel.innerHTML = all.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("");
  const first = presets[0] || (lang() === "ar" ? defaults[0] : defaults[1]);
  presetSel.value = first.id;
  fillWith(first.body);
  presetSel.onchange = () => { const p = all.find((x) => String(x.id) === presetSel.value); if (p) fillWith(p.body); };

  sheet.querySelector('[data-a="save-msg"]').onclick = async () => {
    // Saved as a TEMPLATE, so the next send fills in its own products.
    let tpl = msg.value;
    const lines = itemLines(items);
    if (lines) tpl = tpl.replace(lines, "{items}");
    if (link) tpl = tpl.replace(link, "{link}");
    if (store) tpl = tpl.replaceAll(store, "{store}");
    try { await savePreset({ title: tpl.split("\n")[0].slice(0, 40), body: tpl }); toast(t("Message saved."), { type: "success" }); }
    catch (e) { toast(e.message, { type: "error" }); }
  };

  // ---- laptop: who to open WhatsApp for
  const probe = new File([new Uint8Array([0xff, 0xd8, 0xff])], "probe.jpg", { type: "image/jpeg" });
  const phoneCanShare = canShareFiles([probe]);
  if (!phoneCanShare) {
    const box = sheet.querySelector(".wa-to");
    box.hidden = false;
    waAudience("all").then((people) => {
      const sel = box.querySelector("select");
      for (const p of people) {
        const o = document.createElement("option");
        o.value = p.phone; o.textContent = `${p.shop_name}${p.owner_name ? ` — ${p.owner_name}` : ""}`;
        sel.appendChild(o);
      }
    }).catch(() => {});
  }

  // ---- step 1: get the files ready
  const prog = sheet.querySelector(".wa-progress");
  const bar = prog.querySelector("span");
  const progText = prog.querySelector("p");
  const btns = sheet.querySelector(".wa-send-btns");
  const prep = sheet.querySelector('[data-a="prepare"]');

  prep.onclick = async () => {
    const as = sheet.querySelector('input[name="wa-as"]:checked').value;
    const full = sheet.querySelector('input[name="wa-q"]:checked').value === "full";
    prep.disabled = true;
    prog.hidden = false;
    btns.innerHTML = "";
    const { files, failed } = await photosAsFiles(withPhotos, {
      full,
      onProgress: (d, n) => { bar.style.width = `${Math.round((d / Math.max(n, 1)) * 100)}%`; progText.textContent = t("Getting photos ready… {d} of {n}", { d, n }); },
    });
    let groups;
    if (as === "zip" && files.length) {
      progText.textContent = t("Making the zip…");
      const name = `${(store || "products").replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.zip`;
      groups = [[await zipOf(files, name)]];
    } else {
      groups = [];
      for (let i = 0; i < files.length; i += PER_SEND) groups.push(files.slice(i, i + PER_SEND));
      if (!groups.length) groups = [[]];
    }
    const mb = files.reduce((s, f) => s + f.size, 0) / 1048576;
    progText.textContent = failed
      ? t("{n} photos ready ({mb} MB). {f} could not be fetched (kept on another website).", { n: files.length, mb: mb.toFixed(1), f: failed })
      : t("{n} photos ready ({mb} MB).", { n: files.length, mb: mb.toFixed(1) });
    prep.hidden = true;
    renderSendButtons(groups, as, files.length);
  };

  // ---- step 2: send (one tap per group)
  function renderSendButtons(groups, as, nPhotos) {
    btns.innerHTML = "";
    groups.forEach((g, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-primary wa-go";
      const label = groups.length > 1
        ? t("Send photos {a}–{b} on WhatsApp", { a: i * PER_SEND + 1, b: i * PER_SEND + g.length })
        : t("Send on WhatsApp");
      b.innerHTML = `<span class="wa-glyph" aria-hidden="true">💬</span> ${esc(label)}`;
      b.onclick = () => sendGroup(g, i === 0, b, as, nPhotos);
      btns.appendChild(b);
    });
  }

  async function sendGroup(files, withText, button, as, nPhotos) {
    const text = msg.value;
    // WhatsApp on some phones drops the caption that comes with photos:
    // put the message on the clipboard too, so it can be pasted.
    try { await navigator.clipboard?.writeText(text); } catch { /* not allowed here */ }
    if (files.length && canShareFiles(files)) {
      try {
        await navigator.share({ files, text: withText ? text : undefined, title: store || undefined });
        button.disabled = true;
        button.textContent = `✓ ${t("Sent to WhatsApp")}`;
        logShare(items.length, nPhotos, `${as === "zip" ? "zip" : "loose photos"} · ${source}`);
        toast(t("If the message is not under the photos in WhatsApp, paste it — it is copied."), { duration: 6000 });
      } catch (e) {
        if (e?.name !== "AbortError") toast(t("This phone would not open WhatsApp. Try again, or send as a zip."), { type: "error" });
      }
      return;
    }
    // Laptop (or no photos): download, then open WhatsApp with the message.
    for (const f of files) downloadFile(f);
    const to = sheet.querySelector("#wa-to")?.value || "";
    window.open(waLink(to, text), "_blank", "noopener");
    button.disabled = true;
    button.textContent = `✓ ${t("WhatsApp opened")}`;
    logShare(items.length, nPhotos, `${as === "zip" ? "zip" : "loose photos"} (download) · ${source}`);
    if (files.length) toast(t("The photos are in your Downloads. Drag them into the WhatsApp chat that just opened."), { duration: 8000 });
  }

  return close;
}
