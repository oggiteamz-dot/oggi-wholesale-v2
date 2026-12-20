// Estalon Live · what was talked about, as cards (Desk #928, Dec 20 2026): the side log, for the person. Subjects of now on top with what was decided;
// put away ones are only a title. A tap on one shows it again, and Estalon reads it again too.
const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids.filter(Boolean)); return e; };
export function drawSubjects(body, size, side, open) {
  const key = JSON.stringify([side.cards.map((c) => [c.id, c.n, c.on, c.busy, c.open]), side.rules, size.small, Math.round(size.w / 12), Math.round(size.h / 12)]); if (body.sj === key) return; body.sj = key;
  const now = side.cards.filter((c) => c.on), away = side.cards.filter((c) => !c.on);
  if (size.small) return body.replaceChildren(el("b", { className: "big", textContent: side.cards.length }), el("span", { className: "word", textContent: side.cards.length === 1 ? "subject" : "subjects" }));
  if (!side.cards.length && !side.rules.length) return body.replaceChildren(el("p", { className: "say", textContent: "Every subject we talk about gets its own card here" }));
  const box = el("div", { className: "subj" });
  if (side.rules.length) box.append(el("div", { className: "always" }, el("b", { textContent: "Always" }), ...side.rules.map((r) => el("span", { textContent: r }))));
  for (const c of now) box.append(el("div", { className: c.busy ? "one busy" : "one" }, el("b", { textContent: c.title }), ...c.facts.slice(-4).reverse().map((f) => el("span", { textContent: f })), c.n > 4 ? el("i", { textContent: `${c.n - 4} more` }) : null));
  if (away.length) box.append(el("div", { className: "away" }, el("b", { textContent: "Put away, never lost" }), ...away.map((c) => el("button", { type: "button", textContent: c.title, onclick: () => open(c.id) }))));
  body.replaceChildren(box);
}
