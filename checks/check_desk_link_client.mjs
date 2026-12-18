// =============================================================================
// check_desk_link_client.mjs — Chat 8 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS (brief section G, the screen side — the database side is
// checks/check_desk_link.sql):
//   1. Product photos still draws every image card the old way AND puts the Desk's
//      tools on each one (voice note, notes thread, change after approval), the
//      Desk's badge on Desk jobs, and "Open my Desk" on the page and the Dashboard.
//   2. The microphone opens with the phone's call processing OFF (Desk CR-0032:
//      echo cancellation / noise suppression / auto gain chopped words).
//   3. #/desk-in/<code> is handled BEFORE every other route and before the sign-in
//      gate (a person arriving from the Desk is not signed in yet).
//   4. The hand-off becomes a session with verifyOtp(magiclink) — never by storing an
//      email or a password in the page.
//   5. Arabic: every string the Chat 8 screens draw through t() has an Arabic line.
//
// Usage:  node checks/check_desk_link_client.mjs
// RED PROOF (12 Dec 2026): the decorateImageCard line removed from photo-requests.js
// -> 1 fails; echoCancellation:true -> 2 fails; the desk-in line moved below the
// store-access block -> 3 fails; one Arabic line deleted -> 5 fails naming it.
// =============================================================================
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (cond, label) => { console.log(`${cond ? " ok  " : " FAIL"} ${label}`); if (!cond) fails += 1; };

const pr = read("js/views/photo-requests.js");
const ex = read("js/components/photo-review-extras.js");
const app = read("js/app.js");
const dl = read("js/data/desk-link.js");
const di = read("js/views/desk-in.js");

// 1
ok(/for \(const im of it\.images\) out\.appendChild\(imageCard\(im, \(\) => renderMine\(box\)\)\);/.test(pr), "1a the old image cards are still drawn the old way");
ok(/out\.querySelectorAll\(":scope > \.pr-img"\)\.forEach\(\(c, k\) => decorateImageCard\(c, it\.images\[k\]/.test(pr), "1b every image card gets the Desk's tools");
ok(/r\.source === "desk"\) card\.querySelector\("\.pr-req-head strong"\)\?\.appendChild\(fromDeskBadge\(\)\)/.test(pr), "1c a Desk job is labelled From your Desk");
ok((pr.match(/deskButton\(\)/g) || []).length === 1 && /deskButton\(\)/.test(readFileSync(new URL("../js/components/dashboard-tools.js", import.meta.url), "utf8")), "1d Open my Desk on the Product photos page and the Dashboard card");
ok(/v2_photo_note/.test(ex) && /v2_photo_thread/.test(ex) && /v2_photo_voice/.test(ex), "1e voice notes, the thread and playback go through the 148 functions");
ok(/im\.published \|\| im\.file_status === "approved"\) && !im\.change_open/.test(ex), "1f an approved / published image can still be changed");

// 2
ok(/echoCancellation:\s*false,\s*noiseSuppression:\s*false,\s*autoGainControl:\s*false/.test(ex), "2  the microphone opens with call processing off");

// 3
const iDesk = app.indexOf('path.startsWith("/desk-in/")');
const iAccess = app.indexOf("if (isStoreAccessPublicPath(path))");
const iGate = app.indexOf("if (!session || !session.role)");
ok(iDesk > 0 && iDesk < iAccess && iDesk < iGate, "3  #/desk-in/ is handled before every other route and the sign-in gate");

// 4
ok(/verifyOtp\(\{ type: "magiclink", token_hash: body\.token_hash \}\)/.test(dl) && !/password|email/i.test(dl.replace(/\/\/.*$/gm, "")), "4  the hand-off is a one-time token, never an email or password in the page");
ok(/\^\[0-9a-f\]\{48\}\$/.test(dl), "4b only a well-formed one-time code is ever sent");

// 5
const { AR } = await import(join(ROOT, "js/lib/i18n.js"));
const strings = new Set();
for (const src of [ex, di]) for (const m of src.matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)) strings.add(m[1]);
const missing = [...strings].filter((s) => !Object.prototype.hasOwnProperty.call(AR, s));
ok(missing.length === 0, `5  every Chat 8 string has Arabic (${strings.size} checked)${missing.length ? " — missing: " + missing.join(" | ") : ""}`);

if (fails) { console.error(`\ncheck_desk_link_client: ${fails} FAILURE(S)`); process.exit(1); }
console.log("\ncheck_desk_link_client: ALL ASSERTIONS HELD");
