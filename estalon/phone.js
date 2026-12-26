// Estalon — a phone number, typed the easy way: the country is picked from a list with a search, Lebanon first, and nobody types an area code.
// Written for the WhatsApp numbers of a batch (Desk #1103), used by Messages (Desk #1141).
let X = null;
export function initPhone(helpers) { X = helpers; }

// country + calling code; the first country of a shared code is the one a number is shown with
const CODES = ("LB961 AE971 SA966 SY963 JO962 IQ964 KW965 QA974 BH973 OM968 YE967 PS970 EG20 TR90 CN86 HK852 US1 CA1 GB44 FR33 DE49 IT39 ES34 PT351 NL31 BE32 CH41 AT43 SE46 NO47 DK45 FI358 IE353 GR30 CY357 "
  + "PL48 CZ420 SK421 HU36 RO40 BG359 RS381 HR385 SI386 BA387 ME382 MK389 AL355 XK383 UA380 BY375 MD373 RU7 KZ7 GE995 AM374 AZ994 IR98 AF93 PK92 IN91 BD880 LK94 NP977 MV960 BT975 MM95 TH66 VN84 KH855 LA856 "
  + "MY60 SG65 ID62 PH63 BN673 TW886 KR82 JP81 MN976 MO853 UZ998 TM993 KG996 TJ992 AU61 NZ64 FJ679 PG675 MA212 DZ213 TN216 LY218 SD249 SS211 SN221 GM220 ML223 MR222 GN224 CI225 BF226 NE227 TG228 BJ229 MU230 "
  + "LR231 SL232 GH233 NG234 TD235 CF236 CM237 CV238 GQ240 GA241 CG242 CD243 AO244 GW245 RW250 ET251 SO252 DJ253 KE254 TZ255 UG256 BI257 MZ258 ZM260 MG261 ZW263 NA264 MW265 LS266 BW267 SZ268 ZA27 ER291 "
  + "BR55 AR54 CL56 CO57 VE58 PE51 EC593 BO591 PY595 UY598 GY592 SR597 MX52 GT502 SV503 HN504 NI505 CR506 PA507 BZ501 CU53 HT509 DO1 JM1 TT1 BS1 BB1 PR1 LU352 MT356 IS354 EE372 LV371 LT370 LI423 MC377")
  .split(" ").map((x) => ({ iso: x.slice(0, 2), cc: x.slice(2) }));
let names = null;
try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch { /* an old phone: the two letters are shown */ }
const nameOf = (iso) => { try { return names?.of(iso) || iso; } catch { return iso; } };
const flag = (iso) => String.fromCodePoint(...[...iso].map((c) => 127397 + c.charCodeAt(0)));
const byIso = (iso) => CODES.find((c) => c.iso === iso) || CODES[0];
const codeOf = (d) => CODES.filter((c) => d.startsWith(c.cc)).sort((a, b) => b.cc.length - a.cc.length)[0] || null;

// 96170123456 -> +961 70 123 456
export function pretty(digits) {
  const d = String(digits || "").replace(/\D/g, ""), c = codeOf(d);
  if (!c) return "+" + d;
  let r = d.slice(c.cc.length), head = "";
  if (r.length % 3) { head = r.slice(0, r.length % 3); r = r.slice(head.length); }
  return ["+" + c.cc, head, ...(r.match(/.{3}/g) || [])].filter(Boolean).join(" ");
}
// what was typed + the country -> { wa } or { bad }. Also takes a whole number pasted with + or 00, and one typed with its own country code
export function parse(typed, iso) {
  const raw = String(typed || "").trim(), whole = /^(\+|00)/.test(raw);
  let d = raw.replace(/\D/g, "");
  if (!d) return { bad: "Type the number." };
  if (whole) { d = d.replace(/^00/, ""); iso = codeOf(d)?.iso || iso; }
  else {
    const cc = byIso(iso).cc;
    if (iso !== "IT") d = d.replace(/^0+/, "");
    if (!(cc.length === 3 && d.startsWith(cc) && d.length >= 10)) d = cc + d;
  }
  if (d.startsWith("9610")) d = "961" + d.slice(4);
  if (d.startsWith("961") && ![10, 11].includes(d.length)) return { bad: "A Lebanese number has 8 digits, like 70 123 456 or 03 123 456." };
  if (!/^[1-9]\d{9,14}$/.test(d)) return { bad: d.length > 15 ? "That number is too long." : "That number is too short." };
  return { wa: d };
}


// a new WhatsApp number: country, number, an optional name. save({ phone, name }) answers what went wrong, or nothing
export function addNumber(save) {
  const { h } = X;
  let iso = "LB", busy = false;
  const cc = h("button", { type: "button", class: "ph-cc", onclick: () => pickCountry(iso, (x) => { iso = x; paintCc(); num.focus(); }) });
  const paintCc = () => { cc.replaceChildren(h("span", { class: "ph-flag" }, flag(iso)), "+" + byIso(iso).cc, h("i", {}, "▾")); cc.setAttribute("aria-label", `Country: ${nameOf(iso)}. Change`); num.placeholder = iso === "LB" ? "70 123 456" : "Phone number"; };
  const num = h("input", { class: "field", type: "tel", inputmode: "tel", autocomplete: "off", "aria-label": "WhatsApp number", oninput: () => {
    err.textContent = ""; const v = num.value.trim(), c = /^(\+|00)/.test(v) ? codeOf(v.replace(/\D/g, "").replace(/^00/, "")) : null;
    if (c && c.cc !== byIso(iso).cc) { iso = c.iso; paintCc(); } }, onkeydown: (e) => { if (e.key === "Enter") go(); } });
  const nm = h("input", { class: "field", maxlength: 40, placeholder: "Name (optional)", "aria-label": "Name (optional)", autocomplete: "off", onkeydown: (e) => { if (e.key === "Enter") go(); } });
  const err = h("div", { class: "err-line", role: "alert" }), btn = h("button", { class: "btn primary wide", type: "button", onclick: () => go() }, "Save number");
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Add a WhatsApp number" }, h("div", { class: "grab" }), h("div", { class: "t-title", style: { marginBottom: "14px" } }, "Add a WhatsApp number"),
      h("div", { class: "ph-new" }, cc, num), nm, err, h("div", { class: "btns" }, btn, h("button", { class: "btn ghost wide", type: "button", onclick: () => scrim.remove() }, "Cancel"))));
  async function go() {
    if (busy) return;
    const p = parse(num.value, iso);
    if (p.bad) { err.textContent = p.bad; num.focus(); return; }
    busy = true; btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }));
    const bad = await save({ phone: p.wa, name: nm.value.trim() });
    if (bad) { busy = false; btn.disabled = false; btn.textContent = "Save number"; err.textContent = bad; return; }
    scrim.remove();
  }
  paintCc(); document.body.append(scrim); setTimeout(() => num.focus(), 60);
}

function pickCountry(now, done) {
  const { h } = X, list = h("div", { class: "ph-countries" });
  const all = [...CODES.slice(0, 1), ...CODES.slice(1).sort((a, b) => nameOf(a.iso).localeCompare(nameOf(b.iso)))];
  const q = h("input", { class: "field", type: "search", placeholder: "Search a country", "aria-label": "Search a country", autocomplete: "off", oninput: () => paint() });
  const paint = () => {
    const t = q.value.trim().toLowerCase(), n = t.replace(/\D/g, "");
    const hit = all.filter((c) => !t || nameOf(c.iso).toLowerCase().includes(t) || c.iso.toLowerCase() === t || (n && c.cc.startsWith(n)));
    list.replaceChildren(...(hit.length ? hit.map((c) => h("button", { type: "button", class: c.iso === now ? "on" : "", onclick: () => { scrim.remove(); done(c.iso); } },
      h("span", { class: "ph-flag" }, flag(c.iso)), h("span", { class: "grow" }, nameOf(c.iso)), h("span", { class: "t-small" }, "+" + c.cc))) : [h("div", { class: "t-small", style: { padding: "14px 4px" } }, "No country with that name.")]));
  };
  const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) scrim.remove(); } },
    h("div", { class: "sheet ph-sheet", role: "dialog", "aria-label": "Country" }, h("div", { class: "grab" }), q, list));
  paint(); document.body.append(scrim);
}
