#!/usr/bin/env python3
"""218 (Desk #1279): the Estalon console in a real browser, phone and computer. The server is a stand-in: nothing reaches the live database.
Run from the repo root: python3 checks/check_estalon_console_screens.py [folder for pictures]"""
import http.server, json, pathlib, re, sys, threading, copy
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
CSP = "; ".join(re.findall(r'^\s+"([a-z-]+ .*)",$', (ROOT / "worker.js").read_text(), re.M))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a): super().__init__(*a, directory=str(ROOT))
    def do_GET(self):
        if self.path.split("?")[0] == "/estalon/console": self.path = "/estalon/console.html"
        super().do_GET()
    def end_headers(self): self.send_header("Content-Security-Policy", CSP); super().end_headers()
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_port}/estalon/console"

def person(i, n, u, co, main=False, group=True): return dict(id=i, name=n, username=u, company=co, main=main, group=group, off=False, last_in="2026-12-24T10:59:52Z")
def store(w, n, shop=False, code=True): return dict(wid=w, name=n, shop=shop, on=True, code=code)
def client(c, name, cap, used, held=0, usd=0, stores=(), people=(), set_=True, months=()):
    return dict(client=c, name=name, cap=cap, set=set_, used=used, held=held, usd=usd, paused=False, stores=list(stores), people=list(people), months=[dict(month=m, n=n) for m, n in months], log=[], can_rename=c.startswith("wh:"), limit_at="2026-12-30T13:34:14Z" if set_ else None, limit_by="Hadi Hamza")
def fresh_db():
    return {c["client"]: c for c in [
        client("orca", "Orca", 1000, 404, 0, 234.35, [store("orca", "Orca"), store("desic", "DESIC", code=False)], [person("p1", "Ala Faqih", "alafaqih", "Orca"), person("p2", "Zahid Hamza", "zhz", "Orca", True), person("p3", "Orca 1", "orca1", "Orca")], months=[("Oct", 0), ("Nov", 212), ("Dec", 404)]),
        client("square", "Square", 80, 80, 6, 31.42, [store("sq", "SQUARE Wholesale", True), store("square-kids", "Square Kids")], [person("p4", "SQUARE Wholesale", "square", "SQUARE Wholesale", True)]),
        client("wh:zahedtest", "SpeedX Wholesale", 20, 19, 0, 7.13, [store("zahedtest", "SpeedX Wholesale", True)], [person("p5", "SpeedX Wholesale", "zh", "SpeedX Wholesale", True, False)]),
        client("turbo", "Turbo", 0, 0),
        client("wh:oak", "Oak Wholesale", 0, 0, 0, 0, [store("oak", "Oak Wholesale", True)], [person("p6", "Nadia Oak", "oak", "Oak Wholesale", True, False)], set_=False)]}
class Bad(Exception): pass
def serve(db, calls):
    def summary(c): return {**{k: c[k] for k in ("client", "name", "cap", "set", "used", "held", "usd", "paused")}, "companies": [s["name"] for s in c["stores"]], "logins": len(c["people"])}
    def full(c, started=0): return {**summary(c), **c, "started": started}
    def answer(fn, b):
        if fn == "desk_logout": return None
        if fn == "desk_login": return {"token": "tok-" + b["p_name"]} if b["p_pass"] == "right" else {"error": "Wrong name or password."}
        if b["p_token"] == "tok-Alaa": raise Bad("not_allowed")
        if b["p_token"] != "tok-Hadi": raise Bad("signed_out")
        do, p = b["p_do"], b["p"]; calls.append((do, p))
        if do == "list": return dict(month="December 2026", renews="1 January", me="Hadi Hamza", clients=[summary(c) for c in db.values()])
        if do == "create":
            if p["username"] == "square": raise Bad("username_taken")
            k = p.get("client") or "wh:" + p["username"]; n = db[k]["name"] if k in db else p["name"]
            db[k] = client(k, n, p["items"], 0, stores=[store(p["username"], n, p["shop"])], people=[person("n1", p["person"] or n, p["username"], n, True, False)]); return dict(client=k, username=p["username"], started=0)
        c = db.get(p["client"])
        if not c: raise Bad("no_client")
        st = 0
        if do == "limit": st = c["held"]; c["log"].insert(0, dict(at="2026-12-30T13:00:00Z", by="Hadi Hamza", do="limit", d={"from": c["cap"], "to": p["items"], "started": st})); c.update(cap=p["items"], set=True, held=0, used=c["used"] + st)
        if do == "login_add": c["people"].append(person("n2", p["name"], p["username"], c["name"]))
        if do in ("login_off", "login_on"): next(x for x in c["people"] if x["id"] == p["login"])["off"] = do == "login_off"
        if do == "login_main":
            if not p["on"] and sum(x["main"] for x in c["people"]) < 2: raise Bad("last_main")
            next(x for x in c["people"] if x["id"] == p["login"])["main"] = p["on"]
        if do == "company_add": c["stores"].append(store("new-co", p["name"]))
        if do == "code": next(x for x in c["stores"] if x["wid"] == p["wid"])["code"] = p["on"]
        if do == "rename": c["name"] = p["name"]
        if do in ("pause", "resume"): c["paused"] = do == "pause"; [x.update(off=do == "pause") for x in c["people"]]
        return full(c, st)
    def handle(route):
        fn = route.request.url.split("/rpc/")[1]
        h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}
        if route.request.method == "OPTIONS": return route.fulfill(status=200, headers=h)
        try: route.fulfill(status=200, headers=h, json=copy.deepcopy(answer(fn, route.request.post_data_json)))
        except Bad as e: route.fulfill(status=400, headers=h, json={"message": str(e)})
    return handle

bad, good = [], 0
def ok(x, what):
    global good
    if x: good += 1
    else: bad.append(what); print("BAD ", what)
with sync_playwright() as pw:
    try: br = pw.chromium.launch()
    except Exception: br = pw.chromium.launch(executable_path="/usr/bin/google-chrome")
    for size, w, hgt in (("phone", 390, 844), ("small", 320, 640), ("computer", 1280, 860)):
        db, calls, errs = fresh_db(), [], []
        cx = br.new_context(viewport=dict(width=w, height=hgt), device_scale_factor=2, permissions=["clipboard-read", "clipboard-write"], service_workers="block"); pg = cx.new_page(); pg.set_default_timeout(6000)
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "400" not in m.text else None)
        pg.route("**/rest/v1/rpc/**", serve(db, calls))
        shot = lambda n: OUT and pg.screenshot(path=str(OUT / f"{size}-{n}.png"))
        flat = lambda n: ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{size} {n}: sideways scroll")
        btn = lambda n, **k: pg.get_by_role("button", name=n, **k)
        dlg = pg.locator("dialog[open]")
        pg.goto(BASE); pg.get_by_label("Name").wait_for(); shot("0-signin"); flat("sign in")
        def login(n, p): pg.get_by_label("Name").fill(n); pg.get_by_label("Password").fill(p); btn("Sign in").click()
        login("Hadi", "wrong"); pg.get_by_text("Wrong name or password.").wait_for()
        login("Alaa", "right"); pg.get_by_text("only for Hadi").wait_for(); ok(pg.evaluate("localStorage.getItem('estalon-console')") is None, "someone else's sign-in was kept")
        login("Hadi", "right"); pg.get_by_role("heading", name="Clients").wait_for(); shot("1-clients"); flat("clients")
        ok(pg.get_by_text("6 items waiting, limit reached").count() == 1 and pg.get_by_text("1 left of 20").count() == 1, "who needs you"); ok(pg.get_by_text("Oak Wholesale").count() == 0, "idle folded")
        pg.get_by_label("Find a client").fill("desic"); ok(btn("Orca").count() == 1 and btn("Turbo").count() == 0, "find by company"); ok(pg.evaluate("document.activeElement.id") == "c-find", "find keeps the cursor")
        pg.get_by_label("Find a client").fill("zzz"); ok(pg.get_by_text('No client called "zzz".').count() == 1, "find nothing"); pg.get_by_label("Find a client").fill("")
        btn("Raise limit").first.click(); dlg.get_by_role("button", name="+100").click(); shot("2-limit"); ok(dlg.get_by_label("Items a month").input_value() == "180", "+100")
        dlg.get_by_label("Items a month").fill("lots"); dlg.get_by_role("button", name="Save limit").click(); dlg.get_by_text("Type the limit as a number").wait_for()
        dlg.get_by_label("Items a month").fill("1,200"); dlg.get_by_role("button", name="Save limit").click(); pg.get_by_text("Square: 1,200 items a month. 6 waiting items started").wait_for(); dlg.wait_for(state="detached")
        ok(calls[-2][0] == "limit" and calls[-2][1] == {"client": "square", "items": 1200}, f"limit sent {calls[-2:]}")
        btn("New client").click(); dlg.get_by_label("Client or brand name").fill("Milano Kids"); ok(dlg.get_by_label("Username").input_value() == "milano-kids", "username made")
        pw1 = dlg.get_by_label("Password").input_value(); ok(re.fullmatch(r"[a-hjkmnp-z2-9]{10}", pw1), "password " + pw1); shot("3-new"); ok(pg.evaluate("(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth })()"), size + " sheet sideways")
        dlg.get_by_label("Username").fill("square"); dlg.get_by_role("button", name="Create account").click(); dlg.get_by_text("That username is taken").wait_for(); ok(dlg.get_by_label("Client or brand name").input_value() == "Milano Kids", "typed words stay after an error")
        dlg.get_by_label("Username").fill("milano-kids"); dlg.get_by_role("button", name="250", exact=True).click(); dlg.get_by_role("button", name="Create account").click(); dlg.get_by_role("heading", name="Milano Kids is ready").wait_for(); shot("4-ready")
        dlg.get_by_role("button", name="Copy message").click(); pg.wait_for_timeout(150); clip = pg.evaluate("navigator.clipboard.readText()"); ok("milano-kids" in clip and pw1 in clip and "/estalon/" in clip, "copied " + clip)
        c = [x for x in calls if x[0] == "create"][-1][1]; ok(c["items"] == 250 and c["shop"] is False, "create sent")
        dlg.get_by_role("button", name="Done").click(); pg.get_by_role("heading", name="Milano Kids", exact=True).wait_for(); pg.locator("dialog").first.wait_for(state="detached"); ok(pw1 not in pg.content() and pw1 not in pg.evaluate("JSON.stringify(localStorage)"), "the password stayed behind")
        btn("Change name").click(); dlg.get_by_label("Client name").fill("Milano Junior"); dlg.get_by_role("button", name="Save name").click(); pg.get_by_role("heading", name="Milano Junior").wait_for()
        btn("Pause client").click(); dlg.get_by_role("button", name="Pause client").click(); pg.get_by_text("Milano Junior is paused").wait_for(); shot("5-paused"); btn("Resume client").click(); pg.get_by_text("can sign in again").wait_for()
        btn("Back to all clients").click(); btn(re.compile("^Orca")).first.click(); pg.get_by_role("heading", name="Orca", exact=True).wait_for(); shot("6-client"); flat("client")
        if OUT: pg.screenshot(path=str(OUT / f"{size}-6-client-all.png"), full_page=True)
        ok(btn("Change name").count() == 0, "Orca can't be renamed")
        btn(re.compile("^Ala Faqih")).click(); shot("7-login"); dlg.get_by_role("button", name="Turn login off").click(); dlg.get_by_role("button", name="Turn off login").click(); pg.get_by_text("Ala Faqih is turned off").wait_for(); ok(db["orca"]["people"][0]["off"], "login off")
        btn(re.compile("^Zahid")).click(); dlg.get_by_role("button", name="Remove as main login").click(); pg.get_by_text("One main login has to stay").wait_for()
        btn(re.compile("^Orca 1")).click(); dlg.get_by_role("button", name="Give a new password").click(); v = dlg.get_by_label("Password").input_value(); dlg.get_by_role("button", name="Save password").click(); dlg.get_by_role("button", name="Copy message").wait_for(); ok(calls[-1][1] == {"client": "orca", "login": "p3", "password": v}, "password sent"); dlg.get_by_role("button", name="Done").click()
        btn("Add login").click(); dlg.get_by_label("Name", exact=True).fill("Rima Saab"); dlg.get_by_role("button", name="Add login").click(); dlg.get_by_role("button", name="Copy message").wait_for(); dlg.get_by_role("button", name="Done").click(); ok(btn(re.compile("^Rima Saab")).count() == 1, "login added")
        btn("Add company").click(); dlg.get_by_label("Company name").fill("Orca Kids"); dlg.get_by_role("button", name="Add company").click(); dlg.wait_for(state="detached"); ok(pg.get_by_role("switch", name="Print the item code on Orca Kids's images").count() == 1, "company added")
        pg.get_by_role("switch", name=re.compile("DESIC")).click(); pg.get_by_text("Item code on for DESIC").wait_for(); ok(db["orca"]["stores"][1]["code"], "code on")
        pg.goto(BASE + "#/turbo"); pg.get_by_text("Turbo has no Estalon login").wait_for(); shot("8-turbo"); btn("Give them Estalon").click(); dlg.get_by_label("Items a month").fill("40"); dlg.get_by_role("button", name="Create account").click(); dlg.get_by_role("heading", name="Turbo is ready").wait_for(); dlg.get_by_role("button", name="Done").click(); btn("Add login").wait_for(); ok([x for x in calls if x[0] == "create"][-1][1]["client"] == "turbo", "turbo linked")
        pg.reload(); pg.get_by_role("heading", name="Turbo").wait_for(); pg.evaluate("localStorage.setItem('estalon-console', 'old')"); pg.reload(); pg.get_by_text("You were signed out").wait_for()
        ok(not errs, f"{size} errors {errs}"); cx.close()
    br.close()
print(f"{good} good, {len(bad)} bad"); sys.exit(1 if bad else 0)
