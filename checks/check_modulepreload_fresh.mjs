// index.html's <link rel="modulepreload"> list matches what js/app.js imports
// (12 Dec 2026 — "Super slow to load"). The list lets a first visit fetch every
// module in one parallel wave instead of a chain of round trips. If a module is
// added and the list is not regenerated, the app still works — it is only slower —
// so this check is what keeps the list honest.
// Fix: node tools/gen-modulepreload.mjs
import { readFileSync } from "node:fs";
import { staticGraph } from "../tools/gen-modulepreload.mjs";

let failed = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? "✓" : "✗"} ${msg}`); if (!cond) failed++; };
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const listed = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
const graph = staticGraph();
const missing = graph.filter((p) => !listed.includes(p));
const stale = listed.filter((p) => !graph.includes(p));
ok(listed.length > 100, `index.html preloads ${listed.length} modules`);
ok(missing.length === 0, missing.length ? `${missing.length} imported module(s) not preloaded, e.g. ${missing.slice(0, 3).join(", ")}` : "every module js/app.js imports is preloaded");
ok(stale.length === 0, stale.length ? `${stale.length} preloaded file(s) no longer imported, e.g. ${stale.slice(0, 3).join(", ")}` : "nothing preloaded that the app no longer imports");
ok(listed.includes("js/app.js"), "the entry module itself is preloaded");
console.log(failed ? ` ✗ FAIL — ${failed} assertion(s) failed. Run: node tools/gen-modulepreload.mjs` : " ✓ PASS");
process.exit(failed ? 1 : 0);
