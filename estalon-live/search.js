// Estalon Live · searching together during the call (Desk #928, Dec 20 2026). "Find me…" shows what Google found, in our own panel: pictures with the
// site they are from, or a short answer with its sources. The first search of a call waits for one tap on the button with the price. Pinterest does not let its
// pages be shown inside another app, so its button opens the real Pinterest next to Estalon.
import { server } from "./live.js";
import { money } from "./pictures.js";
import { tiles } from "./space.js";

const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids.filter(Boolean)); return e; };
export const COST = { web: .02, pictures: .06 }, PINTEREST = (words) => (words ? `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(words)}` : "https://www.pinterest.com/");
const WHY = { too_many_today: "Enough searches for today" };

export class Search {
  /** @param o {code, show: () => void, change: () => void, tell, paid, linkPrice: () => usd, study: (study) => void} */
  constructor(o) { Object.assign(this, o); this.state = "empty"; this.tap = null; this.now = null; this.picks = new Set(); }
  get busy() { return this.state === "looking" || this.studying; }

  /** The order from the voice. The answer is what really happened. */
  async act({ words = "", where = "web" }) {
    words = String(words).trim(); const pin = where === "pinterest", home = pin && /^(pinterest|home ?page|home|pinterest\.com)?( home ?(page|screen)?)?$/i.test(words); if (pin) where = "pictures"; this.pin = pin; this.show();
    const honest = pin ? "Pinterest does not let its own pages be shown inside another app; the button Open Pinterest opens the real one beside Estalon, and a link copied there can be pasted under links. " : "";
    if (home || !words) { this.now = null; this.state = "empty"; this.change(); return `${honest}The search panel is open. Say that honestly in one or two short sentences and ask what they want to look for: you can search pictures for it here.`; }
    this.wish = { words, where }; if (!this.tap) { this.state = "ask"; this.change(); return `${honest}NOTHING was searched yet. The panel shows "${words}" and a button with the price. Say${pin ? " that honestly, and" : ""} in a few words that one tap lets you search in this call.`; }
    return honest + (await this.look());
  }
  /** Only a finger gets here the first time. It counts for this call. */
  async allow() { this.tap = crypto.randomUUID(); const said = await this.look(); this.tell(`they tapped, so you may search in this call. ${said}`); }
  async look() {
    const { words, where } = this.wish; this.state = "looking"; this.picks.clear(); this.change();
    try {
      const r = await server(this.code, { do: "search", tap: this.tap, words, where }); this.paid(r.usd || 0); this.now = r; this.state = "done"; this.change();
      if (where === "web") return r.text ? `Found on the web: ${r.text} Sources: ${[...new Set(r.from.map((x) => x.site))].join(", ") || "none named"}. Say it shortly and name a source.` : "The search found nothing useful. Say so.";
      return r.pics.length ? `${r.pics.length > 4 ? r.pics.length - r.pics.length % 2 : r.pics.length} pictures for "${words}" are in the search panel, numbered, from ${[...new Set(r.pics.map((x) => x.site))].slice(0, 5).join(", ")}. They are from the open web${this.pin ? ", not from Pinterest" : ""}. You have NOT seen them, so do not describe them. They tap the ones they like, then the button with the price makes them part of the style.` : "The search found no pictures. Say so and suggest other words.";
    } catch (e) { console.error("search", e); this.state = "failed"; this.why = WHY[e.message] ?? "The search did not work"; this.change(); return `The search did not work: ${this.why}. Say so plainly.`; }
  }
  /** Started only by a finger on the button that shows the price. */
  async use() {
    if (this.studying || !this.picks.size) return; this.studying = true; this.change(); const n = this.picks.size;
    try { const { study } = await server(this.code, { do: "picked", search: this.now.id, picks: [...this.picks] }); this.paid(study.usd || 0); this.picks.clear(); this.studying = false; this.change(); await this.study(study, this.now.words); }
    catch (e) { console.error("picked", e); this.studying = false; this.said = "These did not open. Try others"; this.change(); this.tell(`the ${n} chosen pictures could not be opened. Nothing of them is in the style. Say so plainly`); }
  }
  about() { return this.state === "done" ? `search panel: ${this.now.where === "web" ? `an answer about "${this.now.words}"` : `${this.now.pics.length} pictures for "${this.now.words}"`}` : this.state === "ask" ? `search panel: waits for their tap to look for "${this.wish.words}"` : ""; }

  draw(body, size) {
    const r = this.now, all = this.state === "done" && r?.where === "pictures" ? r.pics.map((p, n) => ({ ...p, n })).filter((p) => !r.gone?.has(p.n)) : null, pics = all && all.length > 4 && all.length % 2 ? all.slice(0, -1) : all, key = JSON.stringify([this.state, r?.id, [...this.picks], this.studying, this.said, this.pin, r?.gone?.size, this.wish, size.small, size.low, Math.round(size.w / 12), Math.round(size.h / 12)]); if (body.sk === key) return; body.sk = key;
    if (size.small) return body.replaceChildren(el("b", { className: "big", textContent: pics?.length || "⌕" }), el("span", { className: "word", textContent: pics ? "found" : "Search" }));
    const out = el("a", { className: "out", href: PINTEREST(this.state === "empty" ? "" : this.wish?.words), target: "_blank", rel: "noopener noreferrer", textContent: "Open Pinterest", draggable: false }), head = el("p", { className: "say", textContent: this.said || { empty: "Say what we should look for", ask: `“${this.wish?.words}”`, looking: `Looking for “${this.wish?.words}”`, failed: this.why, done: r ? (r.where === "pictures" && !pics?.length ? `Nothing found for “${r.words}”` : `“${r.words}”`) : "" }[this.state], dir: "auto" });
    const bar = el("div", { className: "bar" }), box = el("div", { className: "found" }); this.said = "";
    if (this.state === "ask") bar.append(el("button", { type: "button", className: "go", onclick: () => this.allow() }, el("b", { textContent: "Search" }), el("span", { textContent: `web ${money(COST.web)}, pictures ${money(COST.pictures)} each time` })));
    if (pics) {
      const grid = el("div", { className: "tiles" }); pics.forEach((p, at) => { const i = p.n;
        const b = el("button", { type: "button", className: this.picks.has(i) ? "hit on" : "hit", onclick: () => { this.picks.has(i) ? this.picks.delete(i) : this.picks.add(i); this.change(); } }, el("img", { src: p.img, alt: p.title || `Found picture ${at + 1}`, referrerPolicy: "no-referrer", draggable: false, onerror: () => { (r.gone ??= new Set()).add(i); this.picks.delete(i); this.change(); } }), el("i", { textContent: this.picks.has(i) ? "✓" : at + 1 })); b.setAttribute("aria-pressed", this.picks.has(i));
        grid.append(el("div", { className: "cell" }, b, el("a", { href: p.page, target: "_blank", rel: "noopener noreferrer", textContent: p.site, draggable: false }))); });
      box.append(grid); if (this.picks.size || this.studying) bar.append(el("button", { type: "button", className: "go", disabled: !!this.studying, onclick: () => this.use() }, el("b", { textContent: this.studying ? "Looking at them" : `Use ${this.picks.size} for the style` }), el("span", { textContent: `about ${money(this.linkPrice())}` })));
      requestAnimationFrame(() => { const n = grid.children.length, room = tiles(grid, n, { w: box.clientWidth, h: box.clientHeight }, 8, 74); [...grid.children].forEach((x, i) => (x.hidden = i >= room)); });
    } else if (this.state === "done" && r.where === "web") {
      box.append(el("p", { className: "answer", textContent: r.text || "Nothing useful was found", dir: "auto" }), el("div", { className: "from" }, ...r.from.map((x) => el("a", { href: x.url, target: "_blank", rel: "noopener noreferrer", textContent: x.site, draggable: false }))));
      if (r.chips && !size.low && size.h > 260) box.append(el("iframe", { className: "chips", title: "Search on Google", sandbox: "allow-popups allow-popups-to-escape-sandbox", srcdoc: `<base target="_blank">${r.chips}` }));
    }
    if (this.state === "empty" || (this.pin && !this.picks.size)) bar.append(out);
    for (const x of box.querySelectorAll("img")) setTimeout(() => { if (x.isConnected && !x.complete) x.onerror?.(); }, 12000);      // a picture its own site will not give: no empty square
    body.replaceChildren(el("div", { className: "srch" }, head, box, ...(bar.children.length ? [bar] : [])));
  }
}
