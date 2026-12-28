// Estalon — published links (Desk #1106): the link of everything that went out, in one place.
// Website: saved by the server the moment a product is live. Social media: a person posts it and pastes the link of the post here.
//   v2_estalon_links()               every product with a link + social media products that still wait for one
//   v2_estalon_link_add(code, url)   the place is read from the address
//   v2_estalon_link_remove(id)       only a pasted one
import { picBg } from "/estalon/pics.js";
let X = null, list = null, listAt = 0, asking = null, show = "all", find = "";
export function initLinks(ctx) { X = ctx; }
export function resetLinks() { list = null; listAt = 0; asking = null; show = "all"; find = ""; }
const PLACE = { website: "Website", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube", other: "Other" };
const CHAIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 006.4 0l3-3A4.5 4.5 0 0013 4.6l-1.2 1.2M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1.2-1.2"/></svg>';
const s1 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const bare = (u) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const safe = (u) => (/^https?:\/\//i.test(u) ? u : "#");

export function loadLinks(force) {
  if (!force && list && Date.now() - listAt < 30000) return Promise.resolve(list);
  if (asking) return asking;
  const co = X.co();
  const mine = asking = X.sb.rpc("v2_estalon_links").then(({ data, error }) => {
    if (error) throw new Error(error.message);
    if (co !== X.co()) return [];              // they moved to another company
    list = data?.products || []; listAt = Date.now();
    return list;
  }).finally(() => { if (asking === mine) asking = null; });
  return mine;
}
const linksOf = (code) => list?.find((p) => p.code === code)?.links || [];

export async function copy(text, said) {
  try { await navigator.clipboard.writeText(text); }
  catch {                                      // an older phone, or no permission
    const t = X.h("textarea", { style: { position: "fixed", opacity: 0 } }); t.value = text; document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove();
    if (!ok) return X.toast("Couldn't copy. Hold the link to copy it.");
  }
  X.toast(said || "Link copied");
}

// home: "Links"
export function homeTile() {
  if (!list?.length) return null;
  const n = list.reduce((a, p) => a + p.links.filter((l) => l.live).length, 0), wait = list.filter((p) => !p.links.length).length;
  return X.h("button", { class: "c-home", onclick: () => location.hash = "#/links" },
    X.h("span", { class: "cat-ico", html: CHAIN }),
    X.h("span", { class: "grow" }, X.h("div", { class: "t-head" }, "Links"),
      X.h("div", { class: "t-small" }, [n ? `${s1(n, "published link")}` : "", wait ? `${s1(wait, "post")} without a link` : ""].filter(Boolean).join(" · "))),
    X.h("span", { class: "c-go", html: X.I.back }));
}

function linkRow(l) {
  const { h, I } = X;
  return h("div", { class: `l-row ${l.live ? "" : "off"}` },
    h("a", { class: "l-url", href: safe(l.url), target: "_blank", rel: "noopener" },
      h("b", {}, PLACE[l.place] || PLACE.other), h("span", {}, l.live ? bare(l.url) : "Hidden on the website now")),
    h("button", { class: "btn ghost sm", "aria-label": `Copy the ${PLACE[l.place] || ""} link`, onclick: () => copy(l.url) }, "Copy"),
    l.hand ? h("button", { class: "icon-btn", "aria-label": "Remove this link", html: I.x, onclick: () => X.sheet("Remove this link?", bare(l.url), [
      ["Remove", "primary", async () => {
        const { error } = await X.sb.rpc("v2_estalon_link_remove", { p_id: l.id });
        if (error) return X.toast("Couldn't remove it. Try again.");
        await loadLinks(true).catch(() => {}); redraw();
      }], ["Cancel", "ghost", null]]) }) : null);
}
// the live page of a product on the website: "Copy link" and "Open" stand in the row under its code (review.js)
export const pageOf = (code) => { const l = linksOf(code).find((x) => x.place === "website" && x.live); return l && safe(l.url) !== "#" ? l.url : null; };
// under a finished product in a batch: its other links (posts, a page that is hidden now), and for a social media batch the place to paste one
export function itemLinks(code, social) {
  const page = pageOf(code), ls = linksOf(code).filter((l) => l.url !== page);
  if (!ls.length && !social) return null;
  return X.h("div", { class: "l-box" }, ls.map(linkRow), social || ls.some((l) => l.hand) ? addButton(code) : null);
}
const addButton = (code) => X.h("button", { class: "l-add", onclick: () => addSheet(code) }, X.h("span", { html: X.I.plus }), "Add post link");

function addSheet(code) {
  const { h } = X;
  const input = h("input", { class: "field", type: "text", inputmode: "url", placeholder: "Paste the link of the post", "aria-label": "Link of the post", autocapitalize: "none", autocorrect: "off", spellcheck: "false" });
  const err = h("div", { class: "err-line", role: "alert" });
  const btn = h("button", { class: "btn primary wide", type: "submit" }, "Save link");
  const close = () => scrim.remove(), co = X.co();
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) { err.textContent = "Paste the link first."; return; }
    btn.disabled = true; err.textContent = "";
    const { data, error } = await X.sb.rpc("v2_estalon_link_add", { p_code: code, p_url: input.value.trim() });
    btn.disabled = false;
    if (error) { err.textContent = /bad_link/.test(error.message) ? "That isn't a link. Copy it from the post's Share button." : /fetch|network|Failed/i.test(error.message) ? "No connection. Try again." : "Couldn't save it. Try again."; return; }
    close(); X.toast(data?.again ? "This link was already saved" : `${PLACE[data?.place] || "Link"} link saved`);
    if (co === X.co()) { await loadLinks(true).catch(() => {}); redraw(); }
  } }, input, err, h("div", { class: "btns" }, btn, h("button", { class: "btn ghost wide", type: "button", onclick: () => close() }, "Cancel")));
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Add post link" }, h("div", { class: "grab" }), h("div", { class: "t-title" }, `Post link for ${code}`),
      h("div", { class: "t-body", style: { color: "var(--ink-2)", margin: "6px 0 14px" } }, "Instagram, Facebook, TikTok or any other post."), form));
  document.body.append(scrim); input.focus();
}
const redraw = () => { if (location.hash.startsWith("#/links")) paint(); else X.rerender(); };

// ---------------------------------------------------------------- the screen
let box = null;
const isSocial = (l) => l.place !== "website";
const FILTERS = [["all", "All"], ["website", "Website"], ["social", "Social media"], ["none", "No link yet"]];
const fits = (p, f) => f === "all" || (f === "none" ? !p.links.length : p.links.some((l) => (f === "social") === isSocial(l)));
const picked = () => (list || []).filter((p) => fits(p, show) && (!find || p.code.toLowerCase().includes(find) || p.links.some((l) => l.url.toLowerCase().includes(find))));
const outOf = (ps) => ps.flatMap((p) => p.links.filter((l) => l.live && (show !== "social" || isSocial(l)) && (show !== "website" || !isSocial(l))).map((l) => ({ code: p.code, ...l })));
function paint() {
  const { h } = X;
  if (!box?.isConnected) return;
  const ps = picked(), out = outOf(ps);
  box.replaceChildren(
    h("div", { class: "chips l-filters", role: "group", "aria-label": "Show" }, FILTERS.filter(([f]) => f === "all" || f === show || (list || []).some((p) => fits(p, f))).map(([f, name]) =>
      h("button", { class: `chip ${show === f ? "on" : ""}`, "aria-pressed": String(show === f), onclick: () => { show = f; paint(); } }, `${name} ${(list || []).filter((p) => fits(p, f)).length}`))),
    out.length ? h("div", { class: "l-tools" },
      h("button", { class: "btn ghost sm", onclick: () => copy(out.map((l) => `${l.code} ${l.url}`).join("\n"), `${s1(out.length, "link")} copied`) }, `Copy ${s1(out.length, "link")}`),
      h("button", { class: "btn ghost sm", onclick: () => download(out) }, "Download list")) : h("span"),
    ...(ps.length ? ps.map((p) => h("div", { class: "l-prod" },
      h("div", { class: "l-top" }, picBg(h("span", { class: "th" }), p.photo, 240),
        h("span", { class: "grow" }, h("div", { class: "t-head" }, p.code),
          h("div", { class: "t-small" }, p.links.length ? `Published ${new Date(p.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "Posted? Paste its link."))),
      p.links.map(linkRow), addButton(p.code)))
      : [h("div", { class: "empty t-body" }, find ? "Nothing with that code." : "Links show up here once something is published.")]));
}
function download(out) {
  const q = (v) => `"${String(v).replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"`;
  const csv = "\ufeff" + [["Code", "Place", "Link", "Date", "Added by"], ...out.map((l) => [l.code, PLACE[l.place] || "", l.url, new Date(l.at).toISOString().slice(0, 10), l.by || ""])].map((r) => r.map(q).join(",")).join("\r\n");
  const a = X.h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "Estalon links.csv" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export async function renderLinks() {
  const { h, I } = X, co = X.co();
  const search = h("input", { class: "field", type: "search", placeholder: "Find a code", "aria-label": "Find a code", value: find, oninput: () => { find = search.value.trim().toLowerCase(); paint(); } });
  box = h("div", {}, h("div", { class: "empty" }, h("span", { class: "spin", style: { margin: "0 auto" } })));
  X.mount(h("div", { class: "bar lined" }, h("button", { class: "icon-btn", "aria-label": "Back", html: I.back, onclick: () => location.hash = "#/" }),
      h("div", { class: "grow" }, h("div", { class: "t-head" }, "Links"), h("div", { class: "t-small" }, X.store()))),
    h("div", { class: "page" }, search, box));
  if (list) paint();
  try { await loadLinks(true); } catch { if (!list && box?.isConnected) box.replaceChildren(h("div", { class: "empty t-body" }, "Couldn't load. Check the connection and try again.")); return; }
  if (co === X.co()) paint();
}
