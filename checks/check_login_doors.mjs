// =============================================================================
// OGGI Wholesale v2 — GATE: THE LOGIN DOORS                         31 Aug 2026
// =============================================================================
//
// WHY THIS EXISTS
// ---------------
// Separate links for the wholesalers, the clients and the control centre are
// links a person will paste into WhatsApp, retype by hand, and bookmark. Two
// things must therefore be true, and only one of them is obvious:
//
//   1. The right link opens the right tab.
//   2. EVERY OTHER STRING still opens the ordinary login page.
//
// (2) is the one that will break. A door table is a lookup, and the natural
// way to write a lookup is `DOORS[key]` — which, on a plain object, answers
// `constructor`, `toString` and `__proto__` with something truthy inherited
// from Object.prototype. `#/login/constructor` would then set activeTab to
// `undefined`, and the login screen would render with NO tab selected and no
// panel: a blank card, for a link that was only ever a typo. That is why
// doorFromHash uses hasOwnProperty and why assertion group 3 exists.
//
// WHAT THIS ASSERTS
//   1. Every door in DOORS resolves, and to a tab that login.js actually has.
//   2. A bare "#/login", a non-login hash, empty, null and undefined all
//      return null — meaning "behave exactly as before doors existed".
//   3. Inherited Object properties are NOT doors.
//   4. Case does not matter, because people retype these by hand.
//   5. The buyer and the control centre land on DIFFERENT tabs — the entire
//      point of the change, and the thing a careless edit to DOORS would undo
//      while every other assertion here stayed green.
//
// RUN:  node checks/check_login_doors.mjs
//
// PROVEN TO GO RED — 31 Aug 2026, see checks/GATE-EVIDENCE.md.
// =============================================================================

import { doorFromHash, DOORS } from "../js/lib/login-doors.js";
import { readFileSync } from "node:fs";

// The tabs login.js actually renders. Hard-coded on purpose: if someone
// renames a tab there and not here, that is exactly the drift worth failing on.
// ⚠️ READ FROM login.js RATHER THAN COPIED FROM IT.
//
// This was a hard-coded Set for three weeks, and on 11 Sep 2026 Block 7 added a
// fourth tab and four doors pointing at it -- and this gate went red saying the
// tab did not exist, while the tab plainly did. The gate was wrong, not the
// code. A duplicated expectation drifts, and then the check fails while
// agreeing with itself about the wrong thing (this repo's own phrase, in three
// other gates).
//
// login.js cannot be imported here -- it pulls in the Supabase client -- so the
// list is parsed out of its source, which is still ONE source of truth rather
// than two.
const loginSrc = readFileSync(new URL("../js/views/login.js", import.meta.url), "utf8");
// Desk #963 (18 Dec 2026): there are no role tabs any more, one box signs everybody in. A door now only decides what
// stands UNDER that box: the desks' own form (staff), or OGGI's invite code (admin). buyer and sales are the plain box.
const REAL_TABS = new Set(["buyer", "sales", ...[...loginSrc.matchAll(/door\?\.tab === "([a-z]+)"/g)].map((m) => m[1])]);
if (REAL_TABS.size !== 4 || /const TABS = \[/.test(loginSrc)) {
  console.log("  \u2717 login.js does not handle the staff and admin doors, or the role tabs are back");
  process.exit(1);
}

let assertions = 0;
const failures = [];
const ok = (label, cond, detail = "") => {
  assertions++;
  if (!cond) failures.push(`${label}${detail ? `\n       ${detail}` : ""}`);
};

// -- 1. every door resolves, to a tab that exists -----------------------------
for (const [key, def] of Object.entries(DOORS)) {
  const got = doorFromHash(`#/login/${key}`);
  ok(`door "${key}" resolves`, got !== null);
  ok(`door "${key}" points at a real tab`, got && REAL_TABS.has(got.tab),
     `got tab ${JSON.stringify(got && got.tab)}`);
  ok(`door "${key}" label is a string or null`,
     def.label === null || typeof def.label === "string");
}

// -- 2. everything else falls back to the ordinary page -----------------------
for (const h of ["#/login", "#/login/", "#/buyer", "#/c/abc123", "", "   ", "#", null, undefined]) {
  ok(`${JSON.stringify(h)} is not a door`, doorFromHash(h) === null,
     `got ${JSON.stringify(doorFromHash(h))}`);
}
ok("an unknown suffix is not a door", doorFromHash("#/login/nonsense") === null);

// -- 3. prototype keys are not doors ------------------------------------------
// Without hasOwnProperty these return functions, and activeTab becomes
// undefined -> a login card with no tab selected and no panel at all.
for (const k of ["constructor", "toString", "hasOwnProperty", "valueOf", "__proto__"]) {
  ok(`"${k}" is not a door`, doorFromHash(`#/login/${k}`) === null,
     `got ${JSON.stringify(doorFromHash(`#/login/${k}`))}`);
}

// -- 4. case-insensitive, because people retype these --------------------------
ok("upper case works", doorFromHash("#/LOGIN/BUYER")?.tab === "buyer");
ok("mixed case works", doorFromHash("#/Login/Client")?.tab === "buyer");
ok("no leading hash works", doorFromHash("/login/buyer")?.tab === "buyer");

// -- 5. THE POINT: the audiences are actually separated -----------------------
const buyer = doorFromHash("#/login/client");
const control = doorFromHash("#/login/control");
const seller = doorFromHash("#/login/wholesaler");
ok("client and control centre are different tabs", buyer.tab !== control.tab,
   `both are "${buyer.tab}"`);
ok("client lands on the buyer tab", buyer.tab === "buyer");
ok("control centre lands on the admin tab", control.tab === "admin");
ok("wholesaler lands on the admin tab", seller.tab === "admin");
ok("control centre and wholesaler read differently",
   control.label !== seller.label,
   `both say "${control.label}"`);

// -- 6. the wholesaler door takes the short store username (Desk #901) ---------
// Read out of login.js for the same reason TABS is: it cannot be imported here.
const fnSrc = loginSrc.match(/function loginEmail\(typed\) \{[\s\S]*?\n\}/)?.[0];
ok("login.js has loginEmail", !!fnSrc);
const loginEmail = fnSrc ? new Function(`${fnSrc}; return loginEmail;`)() : () => null;
for (const [typed, want] of [["zh", "zh@oggiwholesale.app"], [" ZH ", "zh@oggiwholesale.app"],
  ["zh@oggiwholesale.app", "zh@oggiwholesale.app"], [" owner@example.com ", "owner@example.com"], ["", ""]]) {
  ok(`typing ${JSON.stringify(typed)} signs in as ${JSON.stringify(want)}`, loginEmail(typed) === want, `got ${JSON.stringify(loginEmail(typed))}`);
}
ok("the sign-in button uses it", /devAuth\.signIn\(loginEmail\(id\), password\)/.test(loginSrc));

console.log("------------------------------------------------------------");
if (failures.length === 0) {
  console.log(` ✓ PASS — ${assertions} assertions.`);
  process.exit(0);
}
console.log(` ✗ FAIL — ${failures.length} of ${assertions} assertions failed:\n`);
failures.forEach((f) => console.log(`   • ${f}`));
process.exit(1);
