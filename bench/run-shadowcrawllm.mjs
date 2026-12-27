#!/usr/bin/env node
// Run ShadowCrawLLM on the benchmark cases and write one result file per arm.
//   node bench/run-shadowcrawllm.mjs [--out bench/results] [--pause 3000] [--arms card,question,site] [--cases FILE]
// Arms: card (read_page, no question), question (read_page with the question), site (crawl_site with the question,
// depth 2, at most 25 pages). Uses your normal config (VPN check included) and the installed components.
// Each arm runs in its own process (the script re-runs itself), so no arm reads pages another arm kept in memory.
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg("out", path.join(HERE, "results")));
const PAUSE = Number(arg("pause", "3000"));
const CASES = arg("cases", "");
const ARMS = arg("arms", "card,question,site").split(",").map((a) => a.trim()).filter(Boolean);
if (ARMS.length > 1) {
  const { spawnSync } = await import("node:child_process");
  let code = 0;
  for (const a of ARMS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--out", OUT, "--pause", String(PAUSE), "--arms", a, ...(CASES ? ["--cases", CASES] : [])], { stdio: "inherit" });
    code = code || r.status || 0;
  }
  process.exit(code);
}
const { createHost } = await import(path.join(HERE, "..", "core", "standalone", "lib", "host.mjs"));
const { CMD } = await import(path.join(HERE, "..", "core", "standalone", "lib", "brand.mjs"));
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const host = await createHost({ sessionId: "bench-" + process.pid });
const e = await host.egress();
if (host.egressMode !== "off" && e.tunnel !== true) { console.error("no VPN tunnel: " + e.grund); process.exit(3); }

async function run(arm, cases, tool, params) {
  const rows = [];
  for (const c of cases) {
    const t0 = performance.now();
    let r;
    try { r = await host.call(tool, params(c)); } catch (x) { r = { content: [], details: { ok: false, reason: String(x).slice(0, 160) } }; }
    const text = (r.content || []).filter((x) => x.type === "text").map((x) => x.text).join("\n");
    const ok = !(r.details && r.details.ok === false) && text.trim().length > 0;
    rows.push({ id: c.id, ok, ms: Math.round(performance.now() - t0), text, reason: ok ? undefined : String((r.details && r.details.reason) || "").slice(0, 160) });
    console.log(arm, c.id, ok ? "ok" : "FAIL", rows.at(-1).ms + " ms", text.length + " chars");
    await sleep(PAUSE);
  }
  const file = path.join(OUT, `${CMD}-${arm}.json`);
  fs.writeFileSync(file, JSON.stringify({ arm: `${CMD} ${arm}`, tool, at: new Date().toISOString(), rows }, null, 1));
  console.log("wrote " + file);
}

const pages = JSON.parse(fs.readFileSync(CASES ? path.resolve(CASES) : path.join(HERE, "cases", "pages.json"), "utf8"));
const sites = JSON.parse(fs.readFileSync(path.join(HERE, "cases", "sites.json"), "utf8"));
try {
  const arm = ARMS[0];
  if (arm === "card") await run("card", pages, "read_page", (c) => ({ url: c.url }));
  else if (arm === "question") await run("question", pages, "read_page", (c) => ({ url: c.url, question: c.question }));
  else if (arm === "site") await run("site", sites, "crawl_site", (c) => ({ url: c.start, question: c.question, depth: 2, max_pages: 25 }));
  else { console.error("unknown arm " + arm); process.exitCode = 2; }
} finally { host.close(); }
process.exit(0);
