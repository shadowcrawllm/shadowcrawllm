#!/usr/bin/env node
// Command line and MCP server entry point.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BROWSER, browserProgram, camel, createHost, defaultConfigPath, defaultHome, DISK_TMP_WARNING, loadConfig, setDataEnv, SANDBOX_WARNING, SINGLE_TOOL, OFF_WARNING } from "./lib/host.mjs";
import { privateTmp } from "./lib/scratch.mjs";
import { serveStdio } from "./lib/mcp.mjs";
import { supervise } from "./lib/supervisor.mjs";
import { CMD, ENV, NAME, TAGLINE } from "./lib/brand.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(HERE, "..", "package.json"), "utf8")).version;

/** Subcommand -> [tool, name of the positional parameter]. */
export const COMMANDS = Object.freeze({
  read: ["read_page", "url"],
  search: ["search_web", "query"],
  crawl: ["crawl_site", "url"],
  ask: ["query_site", "site"],
  forget: ["forget", "target"],
  map: [SINGLE_TOOL, "map"],
});

const USAGE = `${CMD} ${VERSION} - ${NAME}, ${TAGLINE}

Usage:
  ${CMD} read <url> [--question "..."] [--view outline|full]   one page (or PDF/DOCX) as an evidence card
  ${CMD} search <query> [--max-results N]                      web search, one card per hit
  ${CMD} crawl <url> [--question "..."] [--max-pages N]        pages of one site
  ${CMD} ask <site> --question "..." | --topic "..."           ask a crawled site again, no new requests
  ${CMD} forget <url|cookies:<host>|site:<host>|site:all>      delete what is kept in memory
  ${CMD} map <url> [--filter words]                            list a site's URLs (sitemap, robots.txt, links)
  ${CMD} call <tool> '<json>'                                  any tool with JSON parameters
  ${CMD} mcp                                                   MCP server on stdio
  ${CMD} setup [--with-browser] [--with-semantic]              install the helpers (after npm install -g)
  ${CMD} doctor                                                check the installation and the VPN
  ${CMD} selftest                                              measure the privacy promises on this machine (sends nothing)
  ${CMD} apparmor                                              print the AppArmor profile that lets the browser use its sandbox
  ${CMD} egress                                                only the VPN check (exit 3 = no tunnel)
  ${CMD} tools                                                 list the tools and their parameters

Options: every tool parameter works as --name value (--max-pages = max_pages; booleans as --name).
  --json   print the whole result (text and structured details) as JSON

Environment: ${ENV}_HOME (default ~/.local/share/${CMD}), ${ENV}_CONFIG (default ~/.config/${CMD}/config.json)`;

const coerce = (v) => {
  if (typeof v !== "string") return v;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === "true" || v === "false") return v === "true";
  if (/^[[{]/.test(v)) { try { return JSON.parse(v); } catch {} }
  return v;
};

/** argv -> {cmd, positional[], params{}, json}; --flag value / --flag (boolean) / --flag=value; kebab-case -> snake_case. */
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const out = { cmd, positional: [], params: {}, json: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) { out.positional.push(a); continue; }
    let [k, v] = a.slice(2).split(/=(.*)/s, 2);
    if (k === "json") { out.json = true; continue; }
    if (v === undefined) {
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) { v = next; i++; } else v = true;
    }
    out.params[k.replace(/-/g, "_")] = coerce(v);
  }
  return out;
}

function printResult(r, json) {
  if (json) { process.stdout.write(JSON.stringify(r, null, 2) + "\n"); return; }
  for (const c of (r && r.content) || []) if (c.type === "text") process.stdout.write(c.text + "\n");
}

/** AppArmor profile for the installed browser: allows user namespaces (the browser sandbox needs them) for this one program. */
export function apparmorProfile(chrome) {
  // the revision in the path changes with every browser update; "*" keeps the profile valid
  const p = chrome.replace(/(\/chromium[\w]*)-\d+(?=\/)/, "$1-*").replace(/(\/browsers\/)[\d.]+(?=\/)/, "$1*");
  if (/[\s"'{}\[\]?,^]/.test(p)) throw new Error("the browser path contains characters AppArmor patterns do not allow: " + p);
  return `# ${NAME}: lets the headless browser build its sandbox (user namespaces).
abi <abi/4.0>,
include <tunables/global>

profile ${CMD}-browser ${p} flags=(unconfined) {
  userns,
  include if exists <local/${CMD}-browser>
}
`;
}

const BROWSER_MAX_DAYS = 60;
/** Days since this browser was released: the date of the release for the one this version ships with, else the file's date. */
export function browserAgeDays(chrome, home, now = Date.now()) {
  try { return Math.floor((now - (chrome === browserProgram(home) ? Date.parse(BROWSER.released) : fs.statSync(chrome).mtimeMs)) / 86400000); } catch { return 0; }
}

async function doctor() {
  const home = defaultHome();
  const cfgFile = defaultConfigPath();
  const rows = [];
  const add = (name, ok, info, required = true) => rows.push({ name, ok, info, required });
  add("node >= 22", Number(process.versions.node.split(".")[0]) >= 22, process.versions.node);
  let conf;
  try { conf = loadConfig(cfgFile); add("config", true, fs.existsSync(cfgFile) ? cfgFile : "defaults (no " + cfgFile + ")"); }
  catch (e) { add("config", false, e.message); conf = loadConfig(null); }
  setDataEnv(home);
  const py = process.env.GX_WEBFETCH_PYTHON;
  const pr = spawnSync(py, ["-I", "-c", "import trafilatura, lxml; print(trafilatura.__version__)"], { encoding: "utf8", timeout: 30000 });
  add("python venv + trafilatura", pr.status === 0, pr.status === 0 ? py + " (trafilatura " + pr.stdout.trim() + ")" : py + ": " + String(pr.stderr || pr.error || "missing").split("\n").filter(Boolean).pop());
  const tr = await import("../transport.js");
  const t = await tr.ladeTransport();
  add("wreq-js transport (Chrome TLS)", t.ok, t.ok ? t.ablage : t.meldung);
  const br = await import("../browser.js");
  const st = br.ladeSteuerung(conf.engine.browserSteuerung || "patchright");
  add("browser control (patchright)", st.ok, st.ok ? st.ablage || st.art : st.meldung, false);
  const chrome = br.findeChromium();
  const age = chrome ? browserAgeDays(chrome, home) : 0;
  const shipped = chrome === browserProgram(home) ? " (" + BROWSER.version + ", released " + BROWSER.released + ")" : "";
  if (!chrome) add("headless chromium", false, "not found (JavaScript pages are read without rendering)", false);
  else if (age <= BROWSER_MAX_DAYS) add("headless chromium", true, chrome + shipped);
  else add("headless chromium", false, chrome + shipped + "\n       is " + age + " days old (counted from its release) and misses security fixes: update " + NAME + " and run \"" + CMD + " setup --with-browser\"", false);
  const tmp = privateTmp();
  add("temporary files in memory", tmp.memory, tmp.memory ? "yes" : DISK_TMP_WARNING, false);
  if (chrome && st.ok) {
    const off = conf.engine.browserSandbox === "aus";
    const sb = off ? null : await br.pruefeSandbox({ steuerung: conf.engine.browserSteuerung || "patchright" });
    const profile = "/etc/apparmor.d/" + CMD + "-browser";
    add("browser sandbox", Boolean(sb && sb.ok), off ? SANDBOX_WARNING : sb.ok ? "works" : !sb.fehlt ? "the browser does not start: " + sb.grund
      : "blocked by this system, JavaScript pages are NOT rendered. On Ubuntu 23.10 and newer allow it once:\n" +
        "       " + CMD + " apparmor | sudo tee " + profile + " && sudo apparmor_parser -r " + profile + "\n" +
        "       Containers and other systems: docs/privacy.md, section \"The browser sandbox\"", !off);
  }
  const { ocrProgramm } = await import("../index.js");
  const missing = ["pdfinfo", "pdftoppm", "tesseract"].filter((n) => !ocrProgramm(n));
  add("tesseract + poppler (OCR of scanned PDFs)", !missing.length, missing.length ? "not found: " + missing.join(", ") : "found", false);
  const sem = fs.existsSync(path.join(home, "modelle", "multilingual-e5-small", "model_quantized.onnx")) && fs.existsSync(path.join(home, "venv-frage", "bin", "python"));
  add("semantic ranking model (e5)", sem, sem ? "installed" : "not installed (question uses BM25)", false);
  const host = await createHost({ home, config: conf, warn: () => {} });
  const e = await host.egress();
  const egressOk = conf.egress === "off" || e.tunnel === true;
  if (host.egress.dns) {
    const names = await host.egress.dns();
    add("name lookups (DNS)", !names, names ? names + ". Websites' names are visible outside the VPN: set your VPN's DNS server" : "no nameserver outside the tunnel found", conf.dnsCheck !== "warn");
  }
  add("VPN (" + conf.egress + ")", egressOk, conf.egress === "off" ? OFF_WARNING : e.tunnel ? "tunnel" + (e.exit ? " " + e.exit : "") + (e.via ? " via " + e.via : "") : e.grund);
  add("tools", true, conf.tools + ": " + host.tools.map((x) => x.name).join(", ") + (conf.englishOutput ? " (English output)" : ""));
  add("polite profile", true, conf.polite ? "on (robots.txt obeyed for crawls, 2 parallel requests per host)" : "off (fast adaptive crawls, robots.txt read but not binding)");
  host.close();
  for (const r of rows) process.stdout.write(`${r.ok ? "ok  " : r.required ? "FAIL" : "--  "} ${r.name}: ${r.info}\n`);
  process.stdout.write("data: " + home + "\n");
  return rows.every((r) => r.ok || !r.required) ? 0 : 1;
}

async function runTool(tool, params, json) {
  const h = await createHost();
  try {
    const r = await h.call(tool, params);
    printResult(r, json);
    return r && r.details && r.details.ok === false ? 1 : 0;
  } finally { h.close(); }
}

export async function main(argv) {
  const a = parseArgs(argv);
  switch (a.cmd) {
    case undefined: case "help": case "--help": case "-h":
      process.stdout.write(USAGE + "\n"); return 0;
    case "version": case "--version":
      process.stdout.write(VERSION + "\n"); return 0;
    case "mcp":
      await supervise({ command: [process.execPath, fileURLToPath(import.meta.url), "engine"], serverInfo: { name: CMD, title: NAME, version: VERSION } });
      return 0;
    case "engine": { // started by "mcp"
      let hostP = null;
      const getHost = () => (hostP ??= createHost({ sessionId: "mcp-" + process.pid }));
      await serveStdio({ getHost, serverInfo: { name: CMD, title: NAME, version: VERSION }, cancelOnClose: true, onClose: () => hostP && hostP.then((h) => h.close(), () => {}) });
      return 0;
    }
    case "doctor":
      return doctor();
    case "selftest": {
      const { selftest } = await import("./lib/selftest.mjs");
      const rows = await selftest();
      for (const r of rows) process.stdout.write(`${r.ok ? "ok  " : r.ok === null ? "--  " : "FAIL"} ${r.name}: ${r.info}\n`);
      return rows.every((r) => r.ok !== false) ? 0 : 1;
    }
    case "setup": {
      // after `npm install -g`: the same installer as the git checkout (venv, transport, optional browser and model)
      const r = spawnSync("sh", [path.join(HERE, "install.sh"), ...argv.slice(1)], { stdio: "inherit" });
      return r.status ?? 1;
    }
    case "apparmor": {
      setDataEnv(defaultHome()); // the browser lives in the data directory
      const br = await import("../browser.js");
      const chrome = br.findeChromium();
      if (!chrome) { process.stderr.write(CMD + " apparmor: no headless chromium installed (install.sh --with-browser)\n"); return 1; }
      process.stdout.write(apparmorProfile(fs.realpathSync(chrome)));
      return 0;
    }
    case "egress": {
      // used by install.sh before any download: exit 0 = tunnel (or check off), 3 = no tunnel
      const conf = loadConfig(defaultConfigPath());
      const h = await createHost({ config: conf, warn: () => {} });
      const e = await h.egress();
      h.close();
      process.stdout.write(JSON.stringify({ mode: conf.egress, ...e }) + "\n");
      return conf.egress === "off" || e.tunnel === true ? 0 : 3;
    }
    case "tools": case "schema": {
      const h = await createHost({ warn: () => {} });
      const want = a.positional[0];
      const list = h.tools;
      if (a.json || want) {
        const sel = want ? list.filter((t) => t.name === want) : list;
        if (want && !sel.length) { process.stderr.write(CMD + ": unknown or unlisted tool " + want + "\n"); h.close(); return 2; }
        process.stdout.write(JSON.stringify(sel, null, 2) + "\n");
      } else {
        for (const t of list) process.stdout.write(t.name + "  (" + Object.keys(t.inputSchema.properties || {}).join(", ") + ")\n  " + t.description + "\n\n");
      }
      h.close();
      return 0;
    }
    case "call": {
      let [tool, ...json] = a.positional;
      if (tool && /^\s*\{/.test(tool)) { json = [tool, ...json]; tool = SINGLE_TOOL; } // call '<json>' = single tool
      if (!tool) { process.stderr.write(CMD + " call: missing tool name\n"); return 2; }
      let params;
      try { params = { ...JSON.parse(json.join(" ") || "{}"), ...a.params }; }
      catch (e) { process.stderr.write(CMD + " call: invalid JSON (" + e.message + ")\n"); return 2; }
      return runTool(tool, params, a.json);
    }
    default: {
      if (!Object.hasOwn(COMMANDS, a.cmd)) {
        process.stderr.write(CMD + ": unknown command " + JSON.stringify(a.cmd) + "\n\n" + USAGE + "\n");
        return 2;
      }
      const [tool, key] = COMMANDS[a.cmd];
      if (!a.positional.length) { process.stderr.write(`${CMD} ${a.cmd}: missing ${key}\n`); return 2; }
      const params = { ...(tool === SINGLE_TOOL ? camel(a.params) : a.params), [key]: a.positional.join(" ") };
      return runTool(tool, params, a.json);
    }
  }
}

// end through process.exit on signals, so that the exit handlers remove the temporary files in memory
export function exitOnSignals() {
  for (const [sig, code] of [["SIGTERM", 143], ["SIGHUP", 129], ["SIGINT", 130]]) process.once(sig, () => process.exit(code));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  exitOnSignals();
  for (const k of ["NODE_TEST_CONTEXT", "GX_WEBFETCH_BROWSER_PROXY"]) delete process.env[k]; // switches of the engine's own test runs
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    process.stderr.write(CMD + ": " + ((e && e.stack) || e) + "\n");
    process.exit(1);
  });
}
