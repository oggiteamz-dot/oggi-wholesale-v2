// OGGI Wholesale v2 — one sign-up link per role (Desk #963, 18 Dec 2026)
// Hadi, about ten times: the owner, the salesperson and the customer each get their own link; nobody picks their role.
// The role is inside the link and the database reads it from there (migration 186).
import { esc } from "../lib/utils.js";
import { t, applyDir, AR } from "../lib/i18n.js";
import { roleLinks, joinUrl, storeUrl } from "../data/access-links.js";
import { waLink } from "../data/whatsapp.js";
import { copyText } from "./login-details.js";
import { confirmAction } from "./ask.js";
import { toast } from "./toast.js";

Object.assign(AR, {
  "Invite people": "اعزم ناس", "Each link makes one kind of account in your store. Nobody chooses for themselves.": "كل رابط بيعمل نوع حساب واحد بمتجرك. ما حدا بيختار لحالو.",
  "Customer link": "رابط الزبون", "Salesperson link": "رابط المندوب", "Owner link": "رابط صاحب المتجر",
  "Opens your store's sign-up. They order straight away.": "بيفتح التسجيل بمتجرك. وبيطلبو دغري.",
  "Opens your store's sign-up. You approve each one.": "بيفتح التسجيل بمتجرك. وإنت بتوافق على كل واحد.",
  "They sell for you and place orders for customers. For up to {n} more people.": "بيبيعو عنك وبيحطو طلبيات للزباين. لـ {n} أشخاص بعد.",
  "Sees and changes everything in your store. Works once, for one person.": "بيشوف وبيغيّر كل شي بمتجرك. بيشتغل مرة وحدة لشخص واحد.",
  "Send on WhatsApp": "ابعت عالواتساب", "Copy link": "انسخ الرابط", "Make a new link": "اعمل رابط جديد", "Link copied": "انتسخ الرابط",
  "Who can get into your store, and how to let somebody in.": "مين فيه يفوت على متجرك، وكيف بتفوّت حدا.",
  "Add a salesperson yourself": "زيد مندوب إنت", "Or send them the Salesperson link above and they fill this in.": "أو ابعتلو رابط المندوب يلي فوق وهوي بيعبّي.",
  "Add salesperson": "زيد المندوب", "Password (optional)": "كلمة السر (اختياري)", "shown on their orders": "بيبيّن على طلبياتو", "Empty: they choose": "فاضي: هوي بيختار",
  "Owners": "أصحاب المتجر", "Salespeople": "المندوبين", "Switch off": "وقّف", "Switch on": "شغّل",
  "Nobody yet. Send the Salesperson link above.": "ما في حدا بعد. ابعت رابط المندوب يلي فوق.", "Nobody yet. Send the Customer link above.": "ما في حدا بعد. ابعت رابط الزبون يلي فوق.",
});

const ROLES = [
  { key: "buyer", title: "Customer link", sub: (l) => t(l.access_mode === "open" ? "Opens your store's sign-up. They order straight away." : "Opens your store's sign-up. You approve each one."),
    url: (l) => storeUrl(l.buyer.token), msg: (l, u) => `Hi, sign up to order from ${l.store}:\n${u}` },
  { key: "sales", title: "Salesperson link", sub: (l) => t("They sell for you and place orders for customers. For up to {n} more people.", { n: l.sales.left }),
    url: (l) => joinUrl(l.sales.token), msg: (l, u) => `Hi, this is your link to sell for ${l.store}. Choose your username and password:\n${u}`, renew: true },
  { key: "owner", title: "Owner link", sub: () => t("Sees and changes everything in your store. Works once, for one person."),
    url: (l) => joinUrl(l.owner.token), msg: (l, u) => `Hi, this is your link to manage ${l.store}. Choose your username and password:\n${u}`, renew: true },
];

/** @param {{only?: string[]}} o */
export function roleLinksCard({ only = null } = {}) {
  const card = document.createElement("section");
  card.className = "card x9-links no-print"; card.setAttribute("data-testid", "role-links"); applyDir(card);
  card.innerHTML = `<h2>${esc(t("Invite people"))}</h2><p>${esc(t("Each link makes one kind of account in your store. Nobody chooses for themselves."))}</p><div class="x9-roles"></div>`;
  const grid = card.querySelector(".x9-roles");
  const paint = async (renew = null) => {
    const l = await roleLinks(renew);
    if (!l.ok) { grid.innerHTML = `<p>${esc(l.error)}</p>`; return; }
    grid.innerHTML = "";
    ROLES.filter((r) => !only || only.includes(r.key)).forEach((r) => {
      const url = r.url(l);
      const box = document.createElement("article");
      box.className = "x9-role"; box.setAttribute("data-role-link", r.key); box.dataset.url = url;
      box.innerHTML = `<div><h3>${esc(t(r.title))}</h3><p>${esc(r.sub(l))}</p></div><div class="x9-acts">
        <a class="btn btn-primary" target="_blank" rel="noopener" href="${esc(waLink("", r.msg(l, url)))}">${esc(t("Send on WhatsApp"))}</a>
        <button type="button" class="btn btn-secondary" data-copy>${esc(t("Copy link"))}</button>
        ${r.renew ? `<button type="button" class="btn btn-ghost x9-quiet" data-renew>${esc(t("Make a new link"))}</button>` : ""}</div>`;
      box.querySelector("[data-copy]").addEventListener("click", () => copyText(url, "Link copied"));
      box.querySelector("[data-renew]")?.addEventListener("click", async () => {
        if (!(await confirmAction({ title: "Make a new link?", body: "The link you sent before stops working. People who already joined stay in.", confirmLabel: "Make a new link" }))) return;
        await paint(r.key); toast("The old link is off", { type: "success" });
      });
      grid.appendChild(box);
    });
  };
  paint();
  return card;
}
