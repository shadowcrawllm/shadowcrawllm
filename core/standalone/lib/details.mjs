// Standalone - the structured part of every answer (MCP structuredContent, CLI --json): English, short, stable.
// The engine's own details carry many internal fields; only what is listed here leaves the process (allowlist), so local
// paths, internal names and tuning values never do. docs/tools.md documents the fields.

import { ACTION_KEYS } from "./aliases.mjs";

const VIEWS = { karte: "card", pull: "full_text", ueberblick: "outline", website: "site", map: "url_list", delete: "delete" };
const CHANGES = { neu: "new", gleich: "unchanged", geaendert: "changed" };
const ERROR_TYPES = {
  "nicht-gefunden": "not_found", "suche-leer": "no_results", "netz-dns": "dns", netz: "network", "zu-duenn": "little_text", "injektion-verdacht": "suspected_injection",
};
const STEPS = Object.fromEntries(Object.entries(ACTION_KEYS).map(([en, de]) => [de, en]));
const CONTACT = { direkt: "website", passiv: "search_engine", indirekt: "third_party" };
const ROUTES = { station: "other_vpn_exit", seite: "equivalent_page", feed: "feed", wordpress: "wordpress_api", commoncrawl: "common_crawl", redlib: "redlib" };

/** Reasons that only exist in the structured details (the text answers never show them). */
const REASONS = {
  "website-nicht-im-index": "site not in memory", "kein-eintrag": "nothing kept for this target", "Ziel nicht gefunden": "target not found", "kein Text": "no text",
  "Dokumenttext zu gross": "document text too large", "gesperrt": "blocked by robots.txt", "leer": "empty", "ohne Treffer": "no results", "treffer-passen-nicht": "results do not match the query", "searxng-nicht-privat": "SearXNG address is not private",
  "searxng-adresse": "SearXNG address not usable", "searxng netz": "SearXNG not reachable", "searxng zeit": "SearXNG timeout", "searxng kein JSON": "SearXNG returned no JSON (enable format json)", "groesse": "too large",
};

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const num = (v) => (Number.isFinite(v) ? v : undefined);
const text = (v) => (typeof v === "string" && v ? v : undefined);
/** Drop undefined, null and empty objects. */
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(isObj(v) && Object.keys(v).length === 0)));

/** "e5" (also with its refinement steps), "bm25", or "whole_page" when the page was short enough to return completely. */
const ranking = (r) => (typeof r !== "string" ? undefined : r === "voll" ? "whole_page" : r.startsWith("e5") ? "e5" : r === "bm25" ? "bm25" : undefined);

/** A page URL of a crawl list (stored relative to the start URL) -> absolute. */
function absolute(u, base) {
  try { return new URL(String(u), base).href; } catch { return String(u); }
}

function siteIndex(i, reason) {
  if (!isObj(i)) return undefined;
  return clean({
    start: text(i.start), pages: num(i.seiten), new_pages: num(i.neu), complete: i.vollstaendig === true, not_fetched: num(i.offen), failed: num(i.fehler),
    expires_in_minutes: num(i.restMin), reason: i.grund ? reason(i.grund) : undefined,
    ...(isObj(i.thema) ? { topic: text(i.thema.wort), matching_pages: num(i.thema.treffer), urls: Array.isArray(i.thema.urls) ? i.thema.urls : undefined } : {}),
  });
}

/**
 * Engine details -> public details. reason/hint translate the engine's wording; graded: the user set reliability grades.
 */
export function publicDetails(d, { reason = String, hint = String, graded = false } = {}) {
  if (!isObj(d)) return d;
  const base = text(d.url);
  const why = (v) => (v === undefined || v === null || v === "" ? undefined : reason(Object.hasOwn(REASONS, v) ? REASONS[v] : String(v)));
  const out = {
    ok: d.ok !== false,
    view: Object.hasOwn(VIEWS, d.mode) ? VIEWS[d.mode] : undefined,
    url: base,
    status: num(d.status),
    from_memory: d.cached === true ? true : undefined,
    tokens: num(d.tokens),
    quotes: num(d.zitate),
    title: text(d.titel),
    pages: num(d.seiten),
    change: Object.hasOwn(CHANGES, d.aenderung) ? CHANGES[d.aenderung] : undefined,
    over_budget: d.budgetUeberschritten === true ? true : undefined,
    raw_text: text(d.rohText),
  };
  if (d.ok === false || d.grund !== undefined) {
    out.reason = why(d.grund);
    out.error_type = Object.hasOwn(ERROR_TYPES, d.fehlerArt) ? ERROR_TYPES[d.fehlerArt] : undefined;
  }
  if (d.abgebrochen === true) { out.ok = false; out.reason = "cancelled by the client"; out.error_type = "cancelled"; }
  if (d.tunnelWeg) { out.reason = why(d.tunnelWeg); out.error_type = "no_vpn_tunnel"; }
  if (d.hinweis !== undefined) out.hint = hint(String(d.hinweis));
  if (d.paywall) out.paywall = d.paywall === "weich" ? "partial" : "full";
  if (d.softlock === true) out.overlay_removed = true;
  if (d.ocr) out.ocr = true;
  // browser
  if (d.gerendert === true) { out.rendered = true; out.sandbox = typeof d.sandbox === "boolean" ? d.sandbox : undefined; }
  if (d.renderGrund) out.render_error = why(d.renderGrund);
  if (Array.isArray(d.aktionen)) out.actions = d.aktionen.map((a) => clean({ step: num(a.i), action: STEPS[a.typ], ok: a.ok === true, reason: why(a.grund) }));
  if (text(d.screenshot)) out.screenshot = d.screenshot; // a file the caller asked for (memory-only mode: under /dev/shm)
  // structured extraction
  if (isObj(d.json)) {
    out.data = d.json;
    if (isObj(d.belege)) out.evidence = Object.fromEntries(Object.entries(d.belege).map(([k, b]) => [k, clean({ source: text(b && b.quelle), quote: text(b && b.zitat) })]));
  }
  // question, search, crawl, site index
  if (isObj(d.frage)) out.question = clean({ passages: num(d.frage.treffer), pages: num(d.frage.seiten), ranking: ranking(d.frage.rang) });
  if (isObj(d.such)) {
    out.query = text(d.such.query);
    if (Array.isArray(d.such.ausfaelle)) out.failed_search_sources = d.such.ausfaelle.map((a) => clean({ source: { ddg: "duckduckgo" }[a.quelle] ?? text(a.quelle), reason: why(a.grund) }));
    out.results = (Array.isArray(d.such.treffer) ? d.such.treffer : []).map((t) => clean({ url: text(t.url), title: text(t.titel), snippet: text(t.snippet) }));
  }
  if (isObj(d.crawl)) {
    const c = d.crawl;
    out.crawl = clean({
      start: text(c.start), pages: num(c.anzahl), max_pages: num(c.maxSeiten), depth: num(c.tiefe), blocked_by_robots: num(c.robotsGesperrt), crawl_delay_s: num(c.crawlDelaySek),
      not_fetched: isObj(c.tief) ? num(c.tief.offen) : undefined, stopped_early: isObj(c.tief) && c.tief.abgebrochen ? true : undefined,
      results: (Array.isArray(c.seiten) ? c.seiten : []).map((s) => clean({ url: absolute(s.url, base), title: text(s.titel), ok: s.ok === true, tokens: s.tokens ? num(s.tokens) : undefined, reason: why(s.grund) })),
    });
  }
  if (isObj(d.map)) out.urls = (Array.isArray(d.map.urls) ? d.map.urls : []).map((u) => clean({ url: text(u.url), last_modified: text(u.lastmod), blocked_by_robots: u.robots === "gesperrt" ? true : undefined }));
  out.site_index = siteIndex(d.websiteIndex, reason);
  if (Array.isArray(d.imIndex)) out.available_sites = d.imIndex.map((x) => clean({ start: text(x.start), pages: num(x.seiten) }));
  if (d.mode === "delete") out.deleted = d.geloescht === true;
  // answers that do not come from the requested address
  for (const k of ["ersatz", "ausweg", "tot"]) if (isObj(d[k])) out.replacement = clean({ requested: text(d[k].original), url: text(d[k].url), reason: why(d[k].grund) });
  if (isObj(d.archiv)) out.archive_copy = clean({ url: text(d.archiv.url), date: text(d.archiv.zeitpunkt), reason: why(d.archiv.sperre) });
  if (isObj(d.weg)) out.route = clean({ kind: ROUTES[d.weg.art] ?? "other", url: text(d.weg.quelle), date: text(d.weg.zeitpunkt), reason: why(d.weg.sperre) });
  // injection guard and provenance
  if (isObj(d.fremdschutz)) out.injection_guard = clean({ hidden_removed: num(d.fremdschutz.verborgen), instructions_marked: num(d.fremdschutz.anweisungen) });
  if (Array.isArray(d.herkunft) && d.herkunft.length) {
    out.sources = d.herkunft.filter(isObj).map((h) => clean({
      url: text(h.endpunkt), fetched_at: text(h.abgerufen_utc), sha256: text(h.roh_sha256), contact: CONTACT[h.kontaktstufe], exit_country: isObj(h.egress) ? text(h.egress.land) : undefined,
      reliability: graded ? text(h.quelle_zuverlaessigkeit) : undefined,
    }));
  }
  return clean(out);
}

const S = (description) => ({ type: "string", ...(description ? { description } : {}) });
const N = (description) => ({ type: "integer", ...(description ? { description } : {}) });
const B = (description) => ({ type: "boolean", ...(description ? { description } : {}) });
const L = (properties, description) => ({ type: "array", ...(description ? { description } : {}), items: { type: "object", properties } });
const O = (properties, description) => ({ type: "object", ...(description ? { description } : {}), properties });
/**
 * JSON Schema of publicDetails (MCP outputSchema). Contract: within one version fields are only added, never renamed, removed
 * or given another type; anything else raises DETAILS_VERSION and the package's major version.
 */
export const DETAILS_VERSION = 1;
export const DETAILS_SCHEMA = Object.freeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Structured details, version " + DETAILS_VERSION,
  type: "object",
  required: ["ok"],
  properties: {
    ok: B("false: nothing usable, see reason"), view: S("card, full_text, outline, site, url_list or delete"), url: S("address the answer is about"), status: N("HTTP status"),
    from_memory: B("answered without a request"), tokens: N("size of the answer (estimate)"), quotes: N("number of quotes"), title: S("page title (untrusted page text)"), pages: N("pages of a document or site"),
    change: S("new, unchanged or changed since the last read"), over_budget: B("larger than token_budget"), raw_text: S("handle of the full text"), reason: S("why it failed or is incomplete"),
    error_type: S("not_found, no_results, dns, network, little_text, suspected_injection, no_vpn_tunnel or cancelled"), hint: S("what to try next"), paywall: S("partial or full"), overlay_removed: B("a cookie or sign-up overlay was removed"),
    ocr: B("text recognized from images"), rendered: B("read in the browser"), sandbox: B("the browser ran in its sandbox"), render_error: S("why the browser was not used"),
    actions: L({ step: N(), action: S(), ok: B(), reason: S() }, "browser steps"), screenshot: S("file in memory"), data: O({}, "extracted fields (schema of the caller)"), evidence: O({}, "source and quote per extracted field"),
    question: O({ passages: N(), pages: N(), ranking: S("e5, bm25 or whole_page") }), query: S("search query"), results: L({ url: S(), title: S(), snippet: S() }, "search hits"), failed_search_sources: L({ source: S(), reason: S() }, "search sources that gave nothing usable"),
    crawl: O({ start: S(), pages: N(), max_pages: N(), depth: N(), blocked_by_robots: N(), crawl_delay_s: { type: "number" }, not_fetched: N(), stopped_early: B(), results: L({ url: S(), title: S(), ok: B(), tokens: N(), reason: S() }) }),
    urls: L({ url: S(), last_modified: S(), blocked_by_robots: B() }, "URL list of a site"),
    site_index: O({ start: S(), pages: N(), new_pages: N(), complete: B(), not_fetched: N(), failed: N(), expires_in_minutes: N(), reason: S(), topic: S(), matching_pages: N(), urls: { type: "array" } }, "what is kept of the site in memory"),
    available_sites: L({ start: S(), pages: N() }), deleted: B(), replacement: O({ requested: S(), url: S(), reason: S() }, "the answer comes from another address"),
    archive_copy: O({ url: S(), date: S(), reason: S() }), route: O({ kind: S(), url: S(), date: S(), reason: S() }, "how a blocked page was read"),
    injection_guard: O({ hidden_removed: N(), instructions_marked: N() }),
    sources: L({ url: S(), fetched_at: S("UTC"), sha256: S("checksum of the bytes received"), contact: S("website, search_engine or third_party"), exit_country: S(), reliability: S() }, "every address that was fetched"),
  },
});
