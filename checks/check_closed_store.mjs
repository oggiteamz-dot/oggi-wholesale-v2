// A store that is switched off says so, and hands out no link that cannot work (Desk #973, 18 Dec 2026).
// Hadi's salesperson link "always" said "not active": he was signed in as Orca, which is off on purpose. An open store
// must keep every link, and a connection that gives no answer must never look like a closed store.
// The database is a stand-in (_lab.mjs). The refusal itself is v2_access_link_facts / v2_sign_in, migrations 186 and 190.
import { serve, launch, newPage, freshDb, FOLDED, UNFOLDED, id, USER } from "./_lab.mjs";
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) bad++; console.log(c ? "  ✓" : "  ✗", what); };
const { srv, base } = await serve();
const browser = await launch();
const rep = { id: id(92), wid: "w1", role: "sales", username: "gadi", actor_label: "Gadi", active: true, client_id: null, created_at: "2026-12-18" };
const world = (active) => ({ db: { ...freshDb(), v2_portal_accounts: [rep] }, rpcs: [], on: {
  v2_public_wholesaler: () => (active === null ? [] : [{ wid: "w1", name: "Test store", currency: "$", active }]),
  v2_role_links: () => ({ ok: true, store: "Test store", access_mode: "open", owner: { token: "own", left: 1 }, sales: { token: "sal", left: 10 }, buyer: { token: "buy" } }),
  v2_list_portal_accounts: () => [rep], v2_store_owners: () => [{ name: "Hadi", username: "hadi", me: true }],
} });
const open = async (vp, active, path) => {
  // _lab signs the page in again on every load, which would hide a sign-out that does not work. Here it happens once.
  const w = world(active), p = await newPage(browser, vp, w, { signedIn: false });
  await p.addInitScript((user) => { if (sessionStorage.getItem("in")) return; sessionStorage.setItem("in", "1");
    localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 36000, user })); }, USER);
  await p.goto(base + path); await p.waitForFunction((re) => new RegExp(re, "i").test(document.body.innerText), /team/.test(path) ? "customers\\s+\\d" : "total clients"); await p.waitForTimeout(600);
  return { p, w, text: await p.locator("body").innerText() };
};
for (const [name, vp] of [["folded", FOLDED], ["unfolded", UNFOLDED]]) {
  console.log(`\n${name}`);
  let { p, w, text } = await open(vp, false, "#/wholesaler/team");
  ok(/Test store is switched off in this app/.test(text), "off: Team & Buyers says the store is switched off");
  ok(await p.locator("[data-role-link], [data-testid=add-salesperson], [data-testid=open-login-details]").count() === 0, "off: no sign-up link, no add form, no sign-in details to send");
  ok(!w.rpcs.some((r) => r.name === "v2_role_links"), "off: no link is even made");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "off: nothing hangs off the side");
  ok(!p.errs.length, `off: no errors ${p.errs.join(" | ")}`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/off-team-${name}.png` });
  await p.locator('[data-testid="store-off"] button').click(); await p.waitForSelector('[data-testid="sign-in"]');
  ok(true, "off: the button leads to the sign-in"); await p.context().close();

  ({ p, text } = await open(vp, false, "#/wholesaler/clients"));
  ok(/switched off in this app/.test(text) && !/Invite a shop|Share links/.test(text), "off: Clients says the same and offers no invitation");
  ok(!p.errs.length, `off: no errors ${p.errs.join(" | ")}`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/off-clients-${name}.png` });
  await p.context().close();

  for (const [state, label] of [[true, "open"], [null, "no answer"]]) {
    ({ p, text } = await open(vp, state, "#/wholesaler/team"));
    ok(await p.locator("[data-role-link]").count() === 3 && await p.locator("[data-testid=add-salesperson]").count() === 1 && await p.locator("[data-testid=open-login-details]").count() === 1 && !/switched off in this app/.test(text), `${label}: three links, the add form and sign-in details are all there`);
    ok(/#\/up\/sal$/.test(await p.locator('[data-role-link="sales"]').getAttribute("data-url")), `${label}: the salesperson link is the salesperson's`);
    if (process.env.SHOTS && state) await p.screenshot({ path: `${process.env.SHOTS}/open-team-${name}.png` });
    await p.context().close();
  }
  ({ p, text } = await open(vp, true, "#/wholesaler/clients"));
  ok(/Invite a shop/.test(text) && /Share links/.test(text) && !/switched off in this app/.test(text), "open: Clients keeps its invitations"); await p.context().close();
}
await browser.close(); srv.close();
console.log(`\n${bad ? "✗ FAIL" : "✓ PASS"} — ${n - bad} of ${n}`); process.exit(bad ? 1 : 0);
