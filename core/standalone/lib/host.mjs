import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EGRESS_MODES, EGRESS_ALIASES, INTERFACE_NAME, makeEgress } from "./egress.mjs";
import { englishSchema, toCoreParams } from "./aliases.mjs";
import { CMD, ENV, NAME } from "./brand.mjs";
import { publicDetails } from "./details.mjs";
import { ownWords, wrapAnswer } from "./envelope.mjs";
import { privateTmp } from "./scratch.mjs";

/** Tool sets: "split" = five task tools (default), "single" = one tool with every parameter, "both". */
export const TOOL_SETS = Object.freeze(["split", "single", "both"]);
export const SINGLE_TOOL = CMD;

export const POLITE = Object.freeze({ robots: "beachten", parallelProHost: 2, tiefRate: 2, tiefRateMax: 4, ausweichen: false, totAusweg: false, offeneWege: false, crawlNachfragen: false });
export const STANDALONE_DEFAULTS = Object.freeze({
  transport: "chrome",
  browserSteuerung: "patchright",
  nurArbeitsspeicher: true,
  pdfAnhaenge: false,
  browserSandbox: "an",
  frageAusfuehrlich: true,
  suchePruefung: true,
  robots: "nutzen",
  ausweichen: true,
  totAusweg: true,
  offeneWege: true,
  crawlNachfragen: true,
  kopfOhneGeste: true,
});

/** Keys the host owns; a config file cannot set them in "engine". */
const HOST_KEYS = ["enabled", "agents", "excludeAgents", "direktErlaubt", "egressPruefung", "modellOrdner", "testHosts",
  "werkzeugSatz", "ausgabeEnglisch", "agent", "agentModell", "pdfAnhaenge"];

export const SINGLE_DESCRIPTION =
  "Read the web for an LLM, privately. Returns an evidence card (title, date, 3-8 verbatim quotes with position, " +
  "entities and numbers for query) instead of raw page text. One of: url (read a page; add question for the best " +
  "verbatim passages, overview for an outline), search (web search, one card per hit, or resultsOnly), crawl " +
  "(same-origin pages; large:true for big sites, index:true to capture a whole site), website (ask a captured site " +
  "without fetching again), map (list a site's URLs), pdf (PDF/DOCX), delete. JavaScript pages are rendered when " +
  "needed. All traffic leaves through the local VPN check; no external reader service, no account.";

export function defaultHome(env = process.env) {
  const v = env[ENV + "_HOME"];
  if (v && v.trim()) return path.resolve(v.trim());
  const base = env.XDG_DATA_HOME && env.XDG_DATA_HOME.trim() ? env.XDG_DATA_HOME.trim() : path.join(os.homedir(), ".local", "share");
  return path.join(base, CMD);
}

export function defaultConfigPath(env = process.env) {
  const v = env[ENV + "_CONFIG"];
  if (v && v.trim()) return path.resolve(v.trim());
  const base = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim() ? env.XDG_CONFIG_HOME.trim() : path.join(os.homedir(), ".config");
  return path.join(base, CMD, "config.json");
}

/**
 * English names for the engine settings in the config file's "engine" object (docs/configuration.md). The engine's own
 * (German) names are accepted too. values: English -> engine value.
 */
export const ENGINE_KEYS = Object.freeze({
  cardTokens: { de: "budgetTokens" },
  storeMaxBytes: { de: "storeMaxBytes" },
  memoryOnly: { de: "nurArbeitsspeicher" },
  saveData: { de: "datensparen" },
  robots: { de: "robots", values: { obey: "beachten", use: "nutzen", ignore: "ignorieren" } },
  maxPerHost: { de: "parallelProHost" },
  crawlRate: { de: "tiefRate" },
  crawlRateMax: { de: "tiefRateMax" },
  fallbacks: { de: "ausweichen" },
  deadLinkRecovery: { de: "totAusweg" },
  userAgent: { de: "userAgent" },
  profileCountry: { de: "profilLand" },
  browserProfile: { de: "browserProfil" },
  fonts: { de: "schriften" },
  humanLike: { de: "browserMenschlich" },
  browserBackend: { de: "browserBackend" },
  browserControl: { de: "browserSteuerung" },
  webgl: { de: "webglArt" },
  rotateExits: { de: "ausgangWechsel" },
  exitCountry: { de: "ausgangLand", values: { same: "gleich", any: "alle" } },
  accessFile: { de: "zugaengeDatei" },
  sourceReliability: { de: "zuverlaessigkeitTabelle" },
  questionRanking: { de: "frageRang" },
  fullerAnswers: { de: "frageAusfuehrlich" },
  extractor: { de: "extraktor" },
  browserSandbox: { de: "browserSandbox", values: { required: "an", off: "aus" } },
  retryOtherExits: { de: "sperrStationen" },
  publicRoutes: { de: "offeneWege" },
  searxngUrl: { de: "searxngUrl" },
  searxngMode: { de: "sucheSearxng", values: { fallback: "ausweich", add: "dazu", first: "zuerst" } },
  checkSearchResults: { de: "suchePruefung" },
  redlib: { de: "redlib" },
  redlibInstances: { de: "redlibInstanzen" },
});

/** English engine keys and values -> engine names; engine names pass unchanged; both for one key = error. */
export function engineKeys(obj) {
  const out = {};
  const from = {};
  for (const [k, v0] of Object.entries(obj || {})) {
    const e = Object.hasOwn(ENGINE_KEYS, k) ? ENGINE_KEYS[k] : null;
    const de = e ? e.de : k;
    const v = e && e.values && typeof v0 === "string" && Object.hasOwn(e.values, v0) ? e.values[v0] : v0;
    if (Object.hasOwn(out, de) && JSON.stringify(out[de]) !== JSON.stringify(v)) throw new Error("config: engine." + from[de] + " and engine." + k + " disagree");
    out[de] = v;
    from[de] = k;
  }
  return out;
}

const TOP_KEYS = ["egress", "tunnelInterfaces", "dnsCheck", "tools", "englishOutput", "polite", "structuredOutput", "engine", "core"];

/**
 * Config file -> {egress, tunnelInterfaces?, dnsCheck?, tools, englishOutput, polite, structuredOutput, engine}. Missing file = defaults; a
 * broken file or an unknown value is an error (never silently open). "core" is the old name of "engine".
 */
export function loadConfig(file, { warn = () => {} } = {}) {
  let raw = {};
  if (file && fs.existsSync(file)) {
    try { raw = JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { throw new Error("config " + file + ": " + e.message); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("config " + file + ": object expected");
  }
  return normalizeConfig(raw, { warn });
}

export function normalizeConfig(raw = {}, { warn = () => {} } = {}) {
  for (const k of Object.keys(raw)) if (!TOP_KEYS.includes(k)) warn("config: unknown key \"" + k + "\" ignored");
  let egress = raw.egress === undefined ? "strict" : raw.egress;
  if (Object.hasOwn(EGRESS_ALIASES, egress)) egress = EGRESS_ALIASES[egress];
  if (!EGRESS_MODES.includes(egress)) throw new Error("config: egress must be one of " + EGRESS_MODES.join(", "));
  const tunnelInterfaces = raw.tunnelInterfaces === undefined ? [] : raw.tunnelInterfaces;
  if (!Array.isArray(tunnelInterfaces) || !tunnelInterfaces.every((n) => typeof n === "string" && INTERFACE_NAME.test(n))) throw new Error("config: tunnelInterfaces must be a list of network interface names");
  const dnsCheck = raw.dnsCheck === undefined ? "require" : raw.dnsCheck;
  if (!["require", "warn"].includes(dnsCheck)) throw new Error("config: dnsCheck must be \"require\" or \"warn\"");
  const tools = raw.tools === undefined ? "split" : raw.tools;
  if (!TOOL_SETS.includes(tools)) throw new Error("config: tools must be one of " + TOOL_SETS.join(", "));
  const bool = (k, d) => {
    if (raw[k] === undefined) return d;
    if (typeof raw[k] !== "boolean") throw new Error("config: " + k + " must be true or false");
    return raw[k];
  };
  const src = raw.engine !== undefined ? raw.engine : raw.core;
  if (src !== undefined && (!src || typeof src !== "object" || Array.isArray(src))) throw new Error("config: engine must be an object");
  const engine = engineKeys(src || {});
  for (const k of HOST_KEYS) if (Object.hasOwn(engine, k)) { warn("config: engine." + k + " is set by " + CMD + " and ignored"); delete engine[k]; }
  if (engine.browserSandbox !== undefined && !["an", "aus"].includes(engine.browserSandbox)) throw new Error("config: engine.browserSandbox must be \"required\" or \"off\"");
  return { egress, ...(tunnelInterfaces.length ? { tunnelInterfaces } : {}), ...(dnsCheck === "warn" ? { dnsCheck } : {}), tools, englishOutput: bool("englishOutput", true), polite: bool("polite", false), structuredOutput: bool("structuredOutput", false), engine };
}

/** The browser this release ships with (install.sh --with-browser): version, date of the stable release, builds. */
export const BROWSER = JSON.parse(fs.readFileSync(new URL("../browser.json", import.meta.url), "utf8"));
export function browserProgram(home) {
  const platform = (BROWSER.builds[{ x64: "x86_64", arm64: "aarch64" }[process.arch]] || {}).platform;
  return path.join(home, "browsers", BROWSER.version, "chrome-headless-shell-" + platform, "chrome-headless-shell");
}

/** Point the engine's data locations (env-configurable there) into home; existing values win. */
export function setDataEnv(home, env = process.env) {
  const set = (k, v) => { if (!env[k] || !String(env[k]).trim()) env[k] = v; };
  set("GX_WEBFETCH_PYTHON", path.join(home, "venv", "bin", "python"));
  set("GX_WEBFETCH_NODE", path.join(home, "node"));
  set("GX_WEBFETCH_STEUERUNG", path.join(home, "steuerung"));
  set("GX_WEBFETCH_GPU", path.join(home, "gpu"));
  set("GX_WEBFETCH_AUSGAENGE", path.join(home, "ausgaenge.json"));
  set("GX_WEBFETCH_CHROMIUM", browserProgram(home));
  set("GX_WEBFETCH_BRAVE", path.join(home, "brave", "aktuell", "app", "brave"));
}

/** The default font list only makes sense where one of its fonts is installed; without any font the browser shows no text. */
function fontsPresent(dirs = ["/usr/share/fonts", "/usr/local/share/fonts"]) {
  for (const d of dirs) {
    try { if (fs.readdirSync(d, { recursive: true }).some((f) => /(?:DejaVu|Liberation)[^/]*\.(?:ttf|otf)$/i.test(f))) return true; } catch {}
  }
  return false;
}

/** Engine config from the host config: engine defaults < host defaults < (polite) < user "engine" < host keys. */
export function engineConfig(conf, home, { fonts = [] } = {}) {
  const base = { ...STANDALONE_DEFAULTS, ...(conf.polite ? POLITE : {}), schriften: [...fonts] }; // rendered pages see these fonts, not the ones installed on this machine
  return {
    ...base,
    ...conf.engine,
    enabled: true,
    agents: ["mcp"],
    excludeAgents: [],
    modellOrdner: path.join(home, "modelle"),
    direktErlaubt: true, // contacting the target is the tool's purpose; the egress check guards it
    egressPruefung: conf.egress !== "off",
  };
}

/** snake_case keys -> camelCase (the single tool takes camelCase parameters). */
export const camel = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));

const NETWORK = ["url", "search", "crawl", "map", "pdf"];
/** Calls that never touch the network (answered from memory): no egress gate needed. */
const OFFLINE = (name, p) => name === "forget" || name === "query_site" ||
  (name === SINGLE_TOOL && (p.delete !== undefined || p.website !== undefined) && NETWORK.every((k) => p[k] === undefined));

/** Last pass over English answers: the engine's internal name becomes the public name; one label the translation
 *  layer does not cover. Only at line starts, so page text (quotes) is never touched. */
export function brandText(t) {
  return String(t).replace(/\u27e6weblese: /g, "\u27e6" + NAME + ": ").replace(/\[\[weblese: /g, "[[" + NAME + ": ").replace(/^Warning \(weblese\):/gm, "Warning (" + NAME + "):").replace(/^weblese: /gm, CMD + ": ")
    .replace(/^Weblese (card|error|outline|URL list|deletion|cache|crawl)\b/gm, NAME + " $1").replace(/^(- [^\n:]{1,80}: .*) \(Quelle (json-ld|meta|text|tabelle|microdata)\)$/gm, "$1 (source $2)").replace(/^(> )?Datenblatt:$/gm, "$1Data sheet:").replace(/^(> )?Eintr\u00e4ge:$/gm, "$1Entries:");
}
/** Apply f to the text of the first n text blocks of an answer. */
function mapText(r, f, n = Infinity) {
  let left = n;
  return { ...r, content: r.content.map((c) => (c && c.type === "text" && typeof c.text === "string" && left-- > 0 ? { ...c, text: f(c.text) } : c)) };
}

const CALL = new AsyncLocalStorage(); // notes of the running call
const DOC_TEXT_MAX = 4 * 1024 * 1024; // characters; more (thousands of pages) would cost over a gigabyte of memory
/** Document extractor whose text ends at a paragraph before DOC_TEXT_MAX; the answer says so. */
export const cappedDocument = (extract) => async (args) => {
  const r = await extract(args);
  if (!r || r.ok !== true || typeof r.text !== "string" || r.text.length <= DOC_TEXT_MAX) return r;
  const cut = r.text.lastIndexOf("\n\n", DOC_TEXT_MAX);
  CALL.getStore()?.push("the text of this document is very long; only its first 4 million characters were read.");
  const text = r.text.slice(0, cut > 0 ? cut : DOC_TEXT_MAX);
  return { ...r, text, ...(typeof r.arten === "string" ? { arten: r.arten.slice(0, text.split("\n\n").length) } : {}) }; // arten: one character per paragraph
};
/** MCP hints for clients: nothing here changes anything outside this process; forget only drops what is kept in memory. */
const annotationsOf = (name) => (name === "forget" ? { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  : name === "query_site" ? { readOnlyHint: true, openWorldHint: false } : { readOnlyHint: name !== SINGLE_TOOL, ...(name === SINGLE_TOOL ? { destructiveHint: true } : {}), openWorldHint: true });

/** Engine messages that reach the user outside the answer text (VPN reasons, console warnings), in English. */
const MESSAGES = [
  [/tailscale nicht gefunden/g, "tailscale not found"],
  [/tailscale nicht verbunden/g, "tailscale not connected"],
  [/kein Exit-Knoten aktiv/g, "no exit node active"],
  [/Exit-Knoten nicht online/g, "exit node offline"],
  [/kein Status/g, "no status"],
  [/Chromium-Sandbox nicht verfuegbar \(AppArmor\/Namensraeume\) - Rendern ohne Sandbox/g, "Chromium sandbox unavailable (AppArmor/namespaces) - rendering without sandbox"],
  [/browser-sandbox fehlt \(AppArmor\/Namensraeume\)/g, "the browser sandbox is not available on this system"],
  // reasons of the helper processes
  [/Dokument entpackt zu gross/g, "the document unpacks to more than the allowed size"],
  [/Dokumenttext zu gross/g, "document text too large"],
  [/(?:Extraktor|Struktur)-Timeout nach (\d+)s, Prozess gekillt/g, "time limit of $1 s reached"],
  [/(?:Extraktor|Struktur)-Ausgabe ueber Kappe, gekillt/g, "output too large"],
  [/(?:Extraktor|Struktur)-Exit (\d+)/g, "helper exit $1"],
  [/(?:Extraktor|Struktur) lieferte kein JSON/g, "the helper gave no usable answer"],
  [/(?:Dokument-Extraktor-Start|(?:Extraktor|Struktur)-(?:Start fehlgeschlagen|Prozess|Eingabe))/g, "the helper does not start"],
  [/Extraktor-Dienst beendet/g, "the extraction helper ended"],
  [/kein HTML uebergeben/g, "no HTML"], [/dateipfad fehlt/g, "file path missing"], [/kein stderr/g, "no message"],
  [/netzsperre-fehlt/g, "the helper's network block could not be set"], [/netzsperre: nicht unterstuetzt/g, "network block: not supported"], [/\bnetzsperre:/g, "network block:"],
  [/: nicht installiert/g, ": not installed"], [/(document extraction|document text): zeit\b/g, "$1: time limit reached"],
  [/^gx-webfetch:/, CMD + ":"],
];
export const englishMessage = (t) => MESSAGES.reduce((a, [re, to]) => a.replace(re, to), String(t));
let consolePatched = false;
function patchConsole() {
  if (consolePatched) return;
  consolePatched = true;
  const orig = console.warn.bind(console);
  console.warn = (...a) => orig(...a.map((x) => (typeof x === "string" ? englishMessage(x) : x)));
}

export const SANDBOX_WARNING = "WARNING: the browser sandbox is OFF (config engine.browserSandbox \"off\"). A malicious page that exploits a browser bug can run code as your user.";
export const SANDBOX_FIX = "Fix: this page needs JavaScript, but pages are rendered only inside the browser sandbox, which this system blocks (Ubuntu 23.10 and newer without an AppArmor profile, some containers). " +
  "Run \"" + CMD + " doctor\" for the one-time command that allows it.";
export const DISK_TMP_WARNING = "no memory file system found for temporary files (/dev/shm missing, too small or mounted noexec): the browser's temporary profile is written to disk while it runs";

export const OFF_WARNING = "WARNING: the VPN check is OFF (config egress \"off\"). Websites see your real IP address.";

/**
 * Create the tools. opts: {home, configFile, config, warn, coreModule (tests), deps (tests), egress (tests, selftest), egressDeps (tests), sessionId}.
 * Returns {tools: [{name, title, description, inputSchema}], call(name, params) -> {content, details}, close(),
 *          egress(), egressMode, home, config}.
 */
export async function createHost(opts = {}) {
  const warn = opts.warn || ((m) => process.stderr.write(CMD + ": " + m + "\n"));
  const home = opts.home || defaultHome();
  const conf = opts.config ? normalizeConfig(opts.config, { warn }) : loadConfig(opts.configFile || defaultConfigPath(), { warn });
  setDataEnv(home);
  const scratch = opts.scratch === false ? null : privateTmp();
  if (scratch && !scratch.memory) warn(DISK_TMP_WARNING);
  const { raeumeProfile, SANDBOX_FEHLT, SCHRIFTEN_GEWOEHNLICH } = await import("../../browser.js");
  if (scratch) process.env.GX_WEBFETCH_AUSGAENGE = path.join(scratch.dir, "relays.json"); // relay list (rotateExits): memory, not the data directory
  if (scratch) raeumeProfile(); // browser home directories of killed processes (memory)
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  // Import after the env is set: the engine reads GX_WEBFETCH_PYTHON when it loads.
  const core = opts.coreModule || (await import("../../index.js"));
  const en = opts.enModule || (await import("../../werkzeuge-en.js"));
  const out = opts.outModule || (await import("../../ausgabe-en.js"));
  const cfg = core.resolveConfig(engineConfig(conf, home, { fonts: fontsPresent() ? SCHRIFTEN_GEWOEHNLICH : [] }), warn);
  const base = opts.deps || core.standardDeps();
  if (conf.englishOutput) patchConsole();
  // makeEgress keeps the Tailscale status for 10 s; the Tailscale check below it would otherwise answer from its own 60 s cache
  const tailscaleNow = base.egress && (() => base.egress({ maxAlterMs: 1000 }));
  const tailscaleEgress = tailscaleNow && conf.englishOutput
    ? async () => { const r = await tailscaleNow(); return r && typeof r.grund === "string" ? { ...r, grund: englishMessage(r.grund) } : r; }
    : tailscaleNow;
  const egress = opts.egress || makeEgress(conf.egress, { tailscaleEgress, tunnelInterfaces: conf.tunnelInterfaces, dnsCheck: conf.dnsCheck, ...opts.egressDeps });
  // search requests carry the same Chrome TLS handshake as page requests (engine default: Node's own)
  // abbruch: the engine honours the caller's abort signal and reports progress; extraktMerken: a page that ran into the extractor's
  // time limit fails at once for the next 5 minutes instead of costing the full time again
  const deps = { ...base, stateDir: home, suchTransport: "chrome", abbruch: true, kleinerCrawlGross: true, extraktMerken: true, extrahiereDokument: cappedDocument(base.extrahiereDokument || core.standardExtrahiereDokument), ...(egress ? { egress } : {}) };
  if (conf.egress === "off") warn(OFF_WARNING);
  if (cfg.browserSandbox === "aus") warn(SANDBOX_WARNING);
  const w = core.createWeblese(cfg, deps);
  const tc = { agentId: "mcp", sessionId: opts.sessionId || CMD + "-" + process.pid };
  const single = w.tool(tc, {});
  if (!single) throw new Error("engine did not offer the tool");
  const split = en.einzelWerkzeuge(cfg, (a, b) => w.tool(a, b), { englisch: conf.englishOutput })(tc, {}) || [];

  const english = conf.englishOutput ? out.ergebnisEn : (r) => r;
  const graded = Object.keys(cfg.zuverlaessigkeitTabelle || {}).length > 0;
  const reason = (g) => englishMessage(out.grundEn(g));
  // error messages of the system can name local paths (missing interpreter, browser): never the account name
  const local = [[home, "<data directory>"], [scratch && scratch.dir, "<temp>"], [os.homedir(), "~"]].filter(([p]) => typeof p === "string" && p.length > 1);
  const scrub = (t) => local.reduce((a, [p, to]) => a.split(p).join(to), String(t));
  /** Engine result -> public answer: labels, name, sandbox help, envelope around page text, short English details. */
  const finish = (r0) => {
    if (!r0 || !Array.isArray(r0.content)) return r0;
    let r = r0;
    if (conf.englishOutput) {
      if (r.details && r.details.mode === "pull" && r.details.ok !== false) r = mapText(r, out.volltextEn);
      r = mapText(r, brandText);
    }
    let d = r.details || {};
    const texts = () => r.content.filter((c) => c && c.type === "text").map((c) => c.text).join("\n");
    const edit = (f) => { r = mapText(r, f, 1); };
    // a crawl that read nothing says so instead of returning an empty answer
    if (d.ok !== false && d.crawl && !texts().trim()) {
      const failed = (Array.isArray(d.crawl.seiten) ? d.crawl.seiten : []).find((s) => s && s.grund);
      const why = d.tunnelWeg || (failed && failed.grund);
      d = { ...d, ok: false, grund: d.grund ?? why ?? "kein Text" };
      const text = NAME + " error\nURL: " + d.url + "\nReason: no page could be read" + (why ? " (" + reason(why) + ")" : "");
      r = { ...r, content: [{ type: "text", text }], details: d };
    }
    if (d.ok === false) edit((t) => scrub(ownWords(t, englishMessage)));
    const details = publicDetails(r.details, { reason: (g) => scrub(reason(g)), hint: (h) => scrub(out.hinweisEn(h)), graded });
    // what is in the details only, for clients that see nothing but the text
    if (details && d.ok !== false) {
      const extra = details.raw_text ? ["Full text:\n" + details.raw_text] : [];
      for (const [k, e] of Object.entries(details.evidence || {})) if (e.quote) extra.push("Evidence for " + k + ": \"" + e.quote + "\"");
      if (extra.length) r = { ...r, content: [...r.content, { type: "text", text: extra.join("\n") }] };
    }
    r = wrapAnswer(r);
    // the tool's own words stay outside the envelope
    if (details && details.screenshot) edit((t) => "Screenshot: " + details.screenshot + " (in memory, gone when the tool ends)\n" + t);
    if (d.ok !== false && d.tunnelWeg) edit((t) => "Warning (" + NAME + "): the VPN tunnel dropped, this answer is incomplete. " + reason(d.tunnelWeg) + "\n" + t);
    if ((String(d.renderGrund || "") + String(d.grund || "")).includes(SANDBOX_FEHLT)) edit((t) => SANDBOX_FIX + "\n" + t);
    if (details && details.tokens !== undefined) details.tokens = core.zaehleTokens(texts()); // as sent, envelope included
    return { ...r, details };
  };
  const all = new Map();
  for (const t of split) {
    all.set(t.name, { name: t.name, title: t.label || t.name, description: t.description, inputSchema: t.parameters, annotations: annotationsOf(t.name), run: (p, ...more) => t.execute(t.name, p, ...more) });
  }
  all.set(SINGLE_TOOL, {
    name: SINGLE_TOOL,
    title: NAME,
    description: SINGLE_DESCRIPTION,
    inputSchema: englishSchema(single.parameters),
    annotations: annotationsOf(SINGLE_TOOL),
    run: async (params, ...more) => {
      let p;
      try { p = toCoreParams(params || {}); }
      catch (e) { return { content: [{ type: "text", text: CMD + ": " + e.message }], details: { ok: false } }; }
      return english(await single.execute(SINGLE_TOOL, p, ...more));
    },
  });
  const listed = conf.tools === "single" ? [SINGLE_TOOL] : conf.tools === "split" ? split.map((t) => t.name) : [...split.map((t) => t.name), SINGLE_TOOL];
  let warned = false;
  return {
    tools: listed.map((n) => { const { run, ...t } = all.get(n); return t; }),
    allToolNames: [...all.keys()],
    egressMode: conf.egress,
    structuredOutput: conf.structuredOutput,
    config: conf,
    home,
    egress: egress || (async () => ({ tunnel: false, exit: null, grund: "check off (egress off)" })),
    /** listedOnly: MCP may only call what it listed; the CLI may call every tool. signal ends the call early, onProgress(n) counts the addresses read. */
    async call(name, params, { listedOnly = false, signal, onProgress } = {}) {
      const t = all.get(name);
      if (!t || (listedOnly && !listed.includes(name))) {
        return { content: [{ type: "text", text: CMD + ": unknown tool " + JSON.stringify(name) }], details: { ok: false, reason: "unknown tool" } };
      }
      const p = params && typeof params === "object" && !Array.isArray(params) ? params : {};
      // Host gate before the engine: the engine itself still sends a search query to the search engine without a
      // tunnel ("passive" search). In strict/route/tailscale mode nothing leaves without a tunnel, search included.
      if (egress && !OFFLINE(name, p)) {
        let e;
        try { e = await egress(); } catch (x) { e = { tunnel: false, grund: String((x && x.message) || x) }; }
        if (!e || e.tunnel !== true) {
          const why = "no VPN tunnel - nothing was sent (" + String((e && e.grund) || "check failed").slice(0, 400) + ")";
          return { content: [{ type: "text", text: NAME + " error\nReason: " + why + "\nFix: connect your VPN, or set \"egress\": \"off\" in the config (not recommended)." }], details: { ok: false, reason: why, error_type: "no_vpn_tunnel" } };
        }
      }
      const notes = [];
      let r = finish(await CALL.run(notes, () => t.run(p, signal, onProgress)));
      if (notes.length && r && r.details && r.details.ok !== false) r = mapText(r, (x) => notes.map((n) => "Warning (" + NAME + "): " + n + "\n").join("") + x, 1);
      if (conf.egress === "off" && !warned && r && Array.isArray(r.content)) {
        warned = true; // once per process: the model and the user see it, without paying for it on every call
        return { ...r, content: [{ type: "text", text: OFF_WARNING }, ...r.content] };
      }
      return r;
    },
    close() {
      try { core.beendeExtraktorDienst?.(); } catch {}
    },
  };
}
