// Estalon — change an item after it was sent: its code, its category, its note (Dec 31 2026, migration 220)
//
// A code the store's system doesn't know: no images are made, the item says so, and "Fix the code" puts it back in the queue.
// Images already made stay: the new code is printed on them, they keep their approval, and the product goes to the website under the new code.
//   v2_estalon_item_edit(p_item, p = { code, cat, note, sure })   -> { did: "queued" | "reprint" | "saved" }
import { picker } from "/estalon/categories.js";

let X = null;
export function initEdit(ctx) { X = ctx; }

export const notFound = (it) => it.status === "failed" && it.error === "code_not_found" && !(it.images || []).length;
const busyNow = (it) => ["queued", "photos", "planning"].includes(it.status) || it.making > 0 || it.redoing > 0 || !!it.details?.recode;
const problem = (it, shop) => notFound(it) || (it.status === "failed" && !(it.images || []).length) || (!it.off && !!shop?.why);

// next to "Remove"; and one clear button under an item that has something wrong
export function editLink(b, it) {
  return busyNow(it) || it.off ? null : X.h("button", { class: "it-remove it-edit", "aria-label": `Edit ${it.code}`, onclick: () => editSheet(b, it) }, "Edit");
}
export function fixButton(b, it, shop) {
  if (busyNow(it) || !problem(it, shop)) return null;
  return X.h("button", { class: "btn primary wide it-fix", onclick: () => editSheet(b, it) }, it.status === "failed" && !notFound(it) ? "Check it and try again" : "Fix the code");
}

const WHY = [
  [/still_making/, "Estalon is still working on this one. Try again when it's done."], [/sending_now/, "It's going onto the website right now. Try again in a minute."],
  [/is_hidden/, "This code is hidden. Tap Show again first."], [/no_code/, "Type the code first."], [/bad_cat/, "That category was removed. Pick another one."],
  [/change_in_store/, "Its images are in your store already. Change the code on the product in your store."], [/no_item/, "This item isn't here any more."],
  [/fetch|network|Failed/i, "No connection. Try again."],
];
const why = (e) => { const m = String(e?.message || e); return (WHY.find(([r]) => r.test(m)) || [0, "Couldn't save. Try again."])[1]; };

export function editSheet(b, it) {
  const { h } = X, d = it.details || {}, made = (it.images || []).length;
  document.querySelector("#toast")?.classList.remove("show");
  const p = { cat: d.cat || "", gender: String(d.gender || "").toLowerCase(), dept: d.dept || "" };
  let busy = false, sure = false, catTouched = false;      // catTouched: only a tap counts as a change, not the list arriving
  const code = h("input", { class: "field", value: it.code, maxlength: 40, "aria-label": "Item code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "done",
    oninput: () => { sure = false; err.textContent = ""; label(); }, onkeydown: (e) => { if (e.key === "Enter") go(); } });
  const note = h("textarea", { class: "field", rows: 3, maxlength: 2000, "aria-label": "Additional info", placeholder: "What is it made of? Anything else we should know." });
  note.value = d.note || "";
  const err = h("div", { class: "err-line", role: "alert" }), hint = h("div", { class: "t-small", style: { marginTop: "8px" } });
  const save = h("button", { class: "btn primary wide", type: "button", onclick: () => go() });
  const moved = () => code.value.trim().toUpperCase() !== String(it.code).trim().toUpperCase();
  function label() {
    save.replaceChildren(sure ? "Use this code anyway" : it.status === "failed" && !made ? "Save and make the images" : "Save");
    hint.textContent = !moved() ? "" : made ? "The images stay. The new code is printed on them, and the product moves to the new code." : "";
  }
  async function go() {
    if (busy) return;
    if (!code.value.trim()) { err.textContent = "Type the code first."; code.focus(); return; }
    busy = true; err.textContent = ""; save.disabled = true; save.replaceChildren(h("span", { class: "spin" }));
    const body = { code: code.value.trim(), note: note.value };
    if (catTouched && /^[0-9a-f-]{36}$/.test(p.cat || "")) body.cat = p.cat;
    if (sure) body.sure = true;
    const { data, error } = await X.sb.rpc("v2_estalon_item_edit", { p_item: Number(it.id), p: body }).then((r) => r, (e) => ({ error: e }));
    busy = false; save.disabled = false;
    if (error) {
      if (/code_used/.test(String(error.message))) { sure = true; err.textContent = "Another item here already has this code. Both would share one page on the website."; }
      else err.textContent = why(error);
      return label();
    }
    scrim.remove();
    X.toast(data?.did === "queued" ? `${data.code} is back in the queue` : data?.did === "reprint" ? `Saved. Printing ${data.code} on the images` : "Saved");
    X.refresh();
  }
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim && !busy) scrim.remove(); } },
    h("div", { class: "sheet it-sheet", role: "dialog", "aria-label": `Edit ${it.code}` }, h("div", { class: "grab" }), h("div", { class: "t-title" }, "Edit item"),
      h("label", { class: "it-lab" }, "Item code"), code, hint,
      h("div", { class: "it-lab" }, "Category"), picker(p, { changed: () => {}, site: X.handsFree(b) || X.onSite(b) }),
      h("div", { class: "it-lab" }, "Additional info"), note, err,
      h("div", { class: "btns" }, save, h("button", { class: "btn ghost wide", type: "button", onclick: () => { if (!busy) scrim.remove(); } }, "Cancel"))));
  scrim.addEventListener("click", (e) => { if (e.target.closest?.(".cat-pick .chip")) catTouched = true; }, true);
  label(); document.body.append(scrim);
}
