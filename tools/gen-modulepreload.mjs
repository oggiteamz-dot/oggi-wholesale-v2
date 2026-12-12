// Writes <link rel="modulepreload"> for every module js/app.js imports statically
// (12 Dec 2026, Desk #778 follow-up — Hadi: "Super slow to load").
//
// The app is ~350 small ES modules with no build step. Without this list the
// browser only discovers a module after downloading the one that imports it, so
// a first visit is a chain of round trips ~15 deep. With it, the browser fetches
// the whole set in one parallel wave. Nothing else changes: a module missing from
// the list still loads the normal way, and a stale entry only costs one wasted fetch.
//
// Run after adding, removing or renaming a module:   node tools/gen-modulepreload.mjs
// checks/check_modulepreload_fresh.mjs fails while the list is out of date.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
const START = "<!-- modulepreload:start (tools/gen-modulepreload.mjs) -->";
const END = "<!-- modulepreload:end -->";

export function staticGraph(entry = "js/app.js") {
  const seen = new Set();
  const order = [];
  const re = /(?:^|[;\n])\s*(?:import|export)\s+(?:[\w*{}\s,$]+?\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/g;
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) return;
    const src = readFileSync(abs, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const m of src.matchAll(re)) walk(relative(ROOT, resolve(dirname(abs), m[1])).split("\\").join("/"));
    order.push(rel);
  };
  walk(entry);
  return order.filter((p) => existsSync(join(ROOT, p)));
}

export function preloadBlock(list = staticGraph()) {
  return [START, ...list.map((p) => `<link rel="modulepreload" href="${p}" />`), END].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const file = join(ROOT, "index.html");
  let html = readFileSync(file, "utf8");
  const block = preloadBlock();
  if (html.includes(START)) {
    html = html.replace(new RegExp(`${START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${END}`), block);
  } else {
    html = html.replace("</head>", `${block}\n</head>`);
  }
  writeFileSync(file, html);
  console.log(`index.html: ${block.split("\n").length - 2} modules preloaded`);
}
