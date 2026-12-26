import { open, seed, advance, db, rpc } from "./estalon_social_ui.mjs";
seed(); for (const x of ["instagram", "facebook", "tiktok"]) rpc("v2_social_connect", { p_place: x });
const mk = (o, e) => rpc("v2_social_post_save", { p: { once: "walk-two-" + o, item: 100, runs: [501, 502], accounts: [1, 2, 3], caption: "Loose linen for hot days", ...e } });
mk(1, {}); advance(); mk(2, { go: "at", at: new Date(Date.now() + 2 * 864e5).toISOString(), runs: [521] }); mk(3, { go: "ask", at: new Date(Date.now() + 864e5).toISOString(), runs: [502] }); advance(); mk(4, { runs: [523] });
db("select wholesale_v2._soc_media(id) from wholesale_v2.v2_social_posts where status='preparing'"); JSON.parse(db("select wholesale_v2._soc_claim(10)")).forEach((s) => db(`select wholesale_v2._soc_done(${s.id}, '${s.place === "facebook" ? "failed" : s.place === "tiktok" ? "draft" : "sent"}', ${s.place === "instagram" ? "'https://hadis-desk.oggi-teamz.workers.dev/approve#y'" : "null"}, 'Connect this account again.')`));
let bad = 0;
for (const [w, h] of [[360, 740], [390, 844], [748, 900], [1440, 900]]) {
  const p = await open(w, h, { dpr: w > 700 ? 1 : 2 });
  for (const [name, hash, pre] of [["home", "#/"], ["social", "#/social"], ["batch", "#/b/10"], ["pick", "#/post/10/100"], ["look", "#/post/10/100", async () => { await p.click(".so-grid .rv-tile >> nth=1"); await p.click("text=Next with 2"); await p.waitForTimeout(1300); }]]) {
    await p.go(hash); if (pre) await pre();
    const r = await p.evaluate(() => { const W = innerWidth, over = document.documentElement.scrollWidth > W, cut = [...document.querySelectorAll("#app button, #app a, #app input, #app select, #app textarea, #app .t-head, #app .t-small")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && !e.closest(".b-strip,.so-strip") && (b.left < -1 || b.right > W + 1); }).length;
      const view = [...document.querySelectorAll("button,a,input,select,textarea")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && !e.hidden && b.top < innerHeight && b.bottom > 0 && getComputedStyle(e).visibility !== "hidden"; }).length;
      const small = [...document.querySelectorAll(".so-acc,.so-chip,.so-sw,.so-open,.so-post,.so-sel,.seg button")].filter((e) => e.getBoundingClientRect().height && e.getBoundingClientRect().height < 30).length; return { over, cut, view, small, prim: [...document.querySelectorAll(".btn.primary")].filter((e) => e.offsetWidth).length }; });
    const ok = !r.over && !r.cut && !r.small && (["home", "batch"].includes(name) || (r.view <= 12 && r.prim <= 1)); if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", w, name, JSON.stringify(r)); await p.shot(`g-${w}-${name}`);
  }
  if (w === 390) { await p.go("#/social"); await p.click(".so-card:has(.so-bad) .so-open"); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector(".sheet").scrollTo(0, 9999)); await p.shot("g-sheet"); }
  if (p.errors.length) { bad++; console.log(p.errors); } await p.done();
}
console.log(bad ? `${bad} to fix` : "all fine"); process.exit(0);
