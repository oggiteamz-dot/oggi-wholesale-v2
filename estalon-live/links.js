// Estalon Live · links during the call (Desk #928): Pinterest, Instagram, YouTube. One tap pastes, one tap studies, and the price stands on that second
// button. What was seen becomes part of the style guide and of every picture made afterwards.
import { server } from "./live.js";
import { sheets } from "./photos.js";
import { money } from "./pictures.js";

const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
const SITES = [["Pinterest", /^(pin\.it|([\w-]+\.)*pinterest\.[a-z.]{2,6})$/], ["Instagram", /^([\w-]+\.)?(instagram\.com|instagr\.am)$/], ["YouTube", /^([\w-]+\.)?(youtube\.com|youtu\.be)$/]];
const WHY = { not_a_link_we_open: "Not a post, board or video", pinterest_closed: "Pinterest did not let us in. Is the board public?", instagram_closed: "Instagram did not show this post. A screenshot works", nothing_to_see: "There was nothing to see", too_many_today: "Enough links for today" };
/** The links in a pasted text, each with its site. Anything else is told, not studied. */
export function find(text) { return [...new Set(String(text).match(/(https?:\/\/)?[\w.-]+\.[a-z]{2,6}\/[^\s<>"']*/gi) ?? [])].slice(0, 8).map((x) => { const url = /^https?:/i.test(x) ? x : "https://" + x; let site = null; try { const h = new URL(url).hostname.toLowerCase(); site = SITES.find(([, re]) => re.test(h))?.[0] ?? null; } catch {} return { url, site }; }); }

export class Links {
  /** @param o {code, change: () => void, see, tell, paid, price} */
  constructor(o) { Object.assign(this, o); this.list = []; this.said = ""; }
  get busy() { return this.list.filter((l) => l.state === "going").length; }
  get used() { return this.list.filter((l) => l.state === "done" && l.use); }
  take(text) { const all = find(text), good = all.filter((l) => l.site && !this.list.some((x) => x.url === l.url)); this.said = good.length ? "" : all.some((l) => l.site) ? "That link is here already" : all.length ? "Only Pinterest, Instagram and YouTube" : "There is no link in that"; for (const l of good) this.list.push({ ...l, n: this.list.length + 1, state: "waiting", use: true }); this.change(); }
  async paste(input) { let t = ""; try { t = await navigator.clipboard.readText(); } catch {} if (t.trim()) this.take(t); else { this.said = "Paste it in the line"; this.change(); input?.focus(); } }

  /** Started only by a finger on the button that shows the price. */
  async study() {
    const l = this.list.filter((x) => x.state === "waiting"); for (const x of l) { x.state = "going"; x.since = performance.now(); } this.change();
    for (const x of l) try {
      const { study } = await server(this.code, { do: "study", url: x.url }); Object.assign(x, study, { state: "done" }); this.paid(study.usd || 0);
      await this.show(x); this.change();
      const sheet = x.imgs.length ? await sheets(x.imgs.map((img, i) => ({ p: { img }, id: `link ${x.n}-${i + 1}` }))) : [];
      this.see(`link ${x.n} (${x.site}) was studied and is in the style guide now: "${x.title}". ${x.kind === "pinterest" && x.total > x.saw ? `${x.saw} of its ${x.total} pictures were looked at. ` : ""}${x.note ? `Honestly: ${x.note}. ` : ""}What was seen:\n${x.look}${x.motion ? `\nMOTION: ${x.motion}` : ""}\nSay in one or two sentences what you take from it`, sheet.map((s) => ({ ...s, id: `link ${x.n}` })), true);
    } catch (e) { console.error("link", e); x.state = "failed"; x.why = WHY[e.message] ?? "It did not open"; this.change(); this.tell(`link ${x.n} (${x.site}) could not be studied: ${x.why}. Nothing of it is in the style. Say so plainly and suggest a screenshot into their photos`); }
  }
  choose({ link, use, only = "" }) { const x = this.list[Number(link) - 1]; if (!x || x.state !== "done") return `There is no studied link ${link}. ${this.about() || "No link was given."}`; x.use = use !== false; x.only = x.use ? only.slice(0, 200) : ""; this.change(); return `Link ${x.n} ${x.use ? `counts for the style${x.only ? `, only this: ${x.only}` : ""}` : "is left out of the style"}.`; }
  style() { return this.used.map((x) => `LINK ${x.n}, "${x.title}"${x.only ? ` (TAKE ONLY THIS FROM IT: ${x.only})` : ""}:\n${x.look}`).join("\n\n"); }
  /** Pictures from a search that the person chose become a look, like a studied link. */
  async found(study, words) {
    const x = { ...study, n: this.list.length + 1, site: "Search", url: study.url, state: "done", use: true }; this.list.push(x); await this.show(x); this.change(); const sheet = x.imgs.length ? await sheets(x.imgs.map((img, i) => ({ p: { img }, id: `link ${x.n}-${i + 1}` }))) : [];
    this.see(`the pictures they chose from the search "${words}" are in the style guide now, as link ${x.n}: "${x.title}". What was seen:\n${x.look}\nSay in one or two sentences what you take from them`, sheet.map((s) => ({ ...s, id: `link ${x.n}` })), true);
  }
  async show(x) { x.imgs = (await Promise.all((x.pics ?? []).map(async (src) => { const i = Object.assign(new Image(), { crossOrigin: "anonymous", src }); try { await i.decode(); return i; } catch { return null; } }))).filter(Boolean); }
  about(most = 420) { return this.list.map((x) => `link ${x.n} (${x.site}): ${x.state === "done" ? `${x.use ? `counts for the style${x.only ? `, only ${x.only}` : ""}` : "studied, but left out"}. "${x.title}". ${x.look.replace(/\s+/g, " ").slice(0, most)}` : { waiting: "pasted, waiting for their tap", going: "is being studied right now", failed: `could not be opened (${x.why})` }[x.state]}`).join("\n"); }

  draw(body, size) {
    const wait = this.list.filter((x) => x.state === "waiting"), cents = money(wait.length * this.price());
    if (size.small) { body.lk = ""; return body.replaceChildren(el("b", { className: "big", textContent: this.list.length || "+" }), el("span", { className: "word", textContent: this.list.length === 1 ? "link" : this.list.length ? "links" : "Link" })); }
    const key = JSON.stringify([this.list.map((x) => [x.state, x.use, x.only, x.imgs?.length]), this.said, size.low, Math.round(size.h / 20)]); if (body.lk === key) return; body.lk = key;
    let box = body.querySelector(".links"), line = this.line; if (!line) { line = this.line = el("input", { type: "url", inputMode: "url", placeholder: "or paste it here", autocomplete: "off", enterKeyHint: "done" }); line.setAttribute("aria-label", "Paste a Pinterest, Instagram or YouTube link"); line.oninput = () => { if (find(line.value).some((l) => l.site)) { this.take(line.value); line.value = ""; } }; line.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { this.take(line.value); line.value = ""; } }; } if (!box) { box = el("div", { className: "links" }); body.replaceChildren(box); }
    const rows = this.list.map((x) => el("div", { className: `row ${x.state}${x.use ? "" : " out"}` }, el("div", { className: "strip" }, ...(x.imgs ?? []).slice(0, 4).map((i) => el("img", { src: i.src, alt: "", draggable: false }))), el("p", {}, el("b", { textContent: x.state === "done" ? x.title : x.site, dir: "auto" }), el("span", { textContent: x.state === "done" ? (x.use ? x.only || x.site : "Left out") : { waiting: x.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 34), going: "Looking at it", failed: x.why }[x.state] }))));
    const add = wait.length ? el("button", { type: "button", className: "go", onclick: () => this.study() }, el("b", { textContent: wait.length > 1 ? `Study ${wait.length} links` : "Study it" }), el("span", { textContent: `about ${cents}` })) : el("button", { type: "button", className: "paste", onclick: () => this.paste(line), textContent: "Paste a link" });
    box.replaceChildren(el("div", { className: "rows" }, ...rows), ...(this.said ? [el("p", { className: "say", textContent: this.said })] : []), el("div", { className: "bar" }, add, ...(wait.length || size.low || size.h < (size.w < 290 ? 180 : 120) + (rows.length ? 130 : 0) ? [] : [line])));
    const r = box.firstChild; while (r.scrollHeight > r.clientHeight + 1 && r.children.length > 1) r.firstChild.remove();            // the newest stay in sight
  }
}
