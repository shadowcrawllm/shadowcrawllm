// gx-webfetch: englische Einzelwerkzeuge (Schalter werkzeugSatz, Standard "weblese" = aus). Duenne Schicht ueber dem
// Kern: jedes Werkzeug uebersetzt seine Parameter in einen weblese-Aufruf und ruft dasselbe execute des Kerns
// (VPN-Pruefung, SSRF-Kappe, Fremdtext-Schutz, Store, Website-Index gelten unveraendert). Entwurf: docs/werkzeuge-en.md.

import { ergebnisEn } from "./ausgabe-en.js";

export const WERKZEUG_SAETZE = Object.freeze(["weblese", "einzeln", "beide"]);

/** Schalter werkzeugSatz aus der Roh-Konfiguration; Ungueltiges warnend "weblese". */
export function werkzeugSatz(raw, warn = () => {}) {
  const v = raw && typeof raw === "object" ? raw.werkzeugSatz : undefined;
  if (v === undefined) return "weblese";
  if (WERKZEUG_SAETZE.includes(v)) return v;
  try { warn(`gx-webfetch: werkzeugSatz=${JSON.stringify(v)} unbekannt - Standard "weblese"`); } catch {}
  return "weblese";
}

/** Schalter ausgabeEnglisch (nur Einzelwerkzeuge): Text der Ergebnisse englisch; Ungueltiges warnend aus. */
export function ausgabeEnglisch(raw, warn = () => {}) {
  const v = raw && typeof raw === "object" ? raw.ausgabeEnglisch : undefined;
  if (v === undefined || v === false) return false;
  if (v === true) return true;
  try { warn(`gx-webfetch: ausgabeEnglisch=${JSON.stringify(v)} kein boolean - Standard false`); } catch {}
  return false;
}

/** Namen der Einzelwerkzeuge in dieser Schalterlage (query_site nur mit websiteIndex). */
export function EINZEL_NAMEN(kfg) {
  return ["read_page", "search_web", "crawl_site", ...(kfg && kfg.websiteIndex === true ? ["query_site"] : []), "forget"];
}

// ---------- nachsichtiges Lesen ----------
const gesetzt = (v) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");
const str = (v) => (gesetzt(v) ? String(v).trim() : undefined);
function zahl(v) {
  if (!gesetzt(v) || typeof v === "boolean") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : v; // Unlesbares reicht der Kern mit seiner Meldung zurueck
}
function wahr(v) {
  if (v === true || v === "true") return true;
  if (v === false || v === "false") return false;
  return undefined;
}
function liste(v) {
  if (!gesetzt(v)) return undefined;
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    if (/^\s*\[/.test(v)) { try { const j = JSON.parse(v); if (Array.isArray(j)) return j; } catch {} }
    return [v.trim()];
  }
  return v;
}
function objekt(v) {
  if (!gesetzt(v)) return undefined;
  if (typeof v === "string" && /^\s*\{/.test(v)) { try { const j = JSON.parse(v); if (j && typeof j === "object" && !Array.isArray(j)) return j; } catch {} }
  return v;
}
/** Nur gesetzte Werte uebernehmen. */
const sauber = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const DOKUMENT_ENDUNG = /\.(pdf|docx)$/i;
function istDokument(url, kfg) {
  if (/^[0-9a-fA-F]{16}$/.test(url)) return true;
  // Anhangweg nur fuer Datei-Angaben; eine Adresse ohne Schema (www.x.de/..., x.de/..., http:/...) bleibt im Webweg
  if (!/^https?:\/\//i.test(url)) return kfg.pdfAnhaenge === true && !/^(https?:|www\.|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/)/i.test(url);
  try { return DOKUMENT_ENDUNG.test(new URL(url).pathname); } catch { return false; }
}
/** Kartenweg abgewiesen, weil der Server ein Dokument schickt (Hinweis des Kerns nennt pdf:<url>). */
const dokumentStattSeite = (r) => Boolean(r && r.details && r.details.ok === false && /format/.test(String(r.details.grund || "")) &&
  Array.isArray(r.content) && r.content.some((c) => c && /pdf:<url>/.test(String(c.text || ""))));

// ---------- seltene Einstellungen (options) und Browser-Schritte (actions) ----------
const enumLeser = (werte) => (v) => { const s0 = str(v); return s0 === undefined ? undefined : Object.hasOwn(werte, s0) ? werte[s0] : s0; };
const STUFE = enumLeser({ paragraph: "absatz", sentence: "satz", window: "fenster" });
/** Englischer Name -> [Kernname, Leser]; je Werkzeug eine Auswahl. */
const OPTIONEN = {
  render: ["render", enumLeser({ auto: "auto", always: "immer", never: "nie" })],
  screenshot: ["screenshot", wahr], language: ["sprache", str], mobile: ["mobil", wahr], session: ["sitzung", wahr],
  max_age: ["maxAge", zahl], save_data: ["datensparen", wahr], browser_backend: ["browserBackend", str], raw: ["raw", wahr],
  passage_level: ["frageStufe", STUFE], passages: ["frageTreffer", zahl], passage_budget: ["frageBudget", zahl],
  robots: ["robots", wahr], sitemap: ["sitemap", wahr], crawl_delay_ms: ["crawlPauseMs", zahl], concurrency: ["gleichzeitig", zahl],
  total_cap: ["gesamtKappe", zahl], filter: ["suche", str],
};
const OPT_SEITE = ["render", "screenshot", "language", "mobile", "session", "max_age", "save_data", "browser_backend", "raw", "passage_level", "passages", "passage_budget"];
const OPT_CRAWL = ["render", "language", "session", "max_age", "save_data", "robots", "sitemap", "crawl_delay_ms", "concurrency", "total_cap", "passage_level", "passages", "passage_budget", "filter"];
/** Nur wo der Name nicht reicht: erlaubte Werte. */
const OPT_ENUM = { render: ["auto", "always", "never"], browser_backend: ["shell", "brave"], passage_level: ["paragraph", "sentence", "window"] };
/** options lesen: {kern, unbekannt} (Objekt oder JSON-Text). */
function optionenLeser(erlaubt) {
  return (v) => {
    const o = objekt(v);
    if (o === undefined) return undefined;
    if (!o || typeof o !== "object" || Array.isArray(o)) return { kern: {}, unbekannt: ["options"] };
    const kern = {}, unbekannt = [];
    for (const [k, w] of Object.entries(o)) {
      if (!erlaubt.includes(k)) { unbekannt.push("options." + k); continue; }
      const [de, leser] = OPTIONEN[k];
      const x = leser(w);
      if (x !== undefined) kern[de] = x;
    }
    return { kern, unbekannt };
  };
}
const BOOL_OPT = ["screenshot", "mobile", "session", "save_data", "raw", "robots", "sitemap"];
const optionenSchema = (erlaubt) => ({
  type: "object", additionalProperties: false, description: "Rarely needed",
  properties: Object.fromEntries(erlaubt.map((k) => [k, OPT_ENUM[k] ? { type: "string", enum: OPT_ENUM[k] } : { type: BOOL_OPT.includes(k) ? "boolean" : k === "language" || k === "filter" ? "string" : "integer" }])),
});
const AKTION = { click: "klick", type: "tippe", scroll: "scroll", wait: "warte", waitFor: "warteAuf", key: "taste", text: "text" };
function aktionen(v) {
  const l = liste(v);
  if (!Array.isArray(l)) return l;
  return l.map((x) => {
    let st = x;
    if (typeof st === "string" && /^\s*\{/.test(st)) { try { st = JSON.parse(st); } catch {} }
    if (!st || typeof st !== "object" || Array.isArray(st)) return st;
    return Object.fromEntries(Object.entries(st).map(([k, w]) => [Object.hasOwn(AKTION, k) ? AKTION[k] : k, w]));
  });
}

// ---------- Schema ----------
const S = (description) => ({ type: "string", description });
const I = (description) => ({ type: "integer", description });
const B = (description) => ({ type: "boolean", description });
const schema = (properties, required) => ({ type: "object", properties, required, additionalProperties: false });

function definitionen(kfg) {
  const ub = kfg.ueberblick === true, su = kfg.sucheRecherche === true, wi = kfg.websiteIndex === true;
  const umfang = su && kfg.sucheUmfangWahl === true;
  const defs = {
    read_page: {
      label: "Read page",
      description: "Read one web page or PDF/DOCX. Default: an evidence card with key verbatim quotes, good for summaries. With question: the passages that answer it. Unknown address: use search_web, don't guess links.",
      parameters: schema({
        url: S(kfg.pdfAnhaenge === true ? "http(s) URL, or path of a file the user attached" : "http(s) URL"),
        question: S("What you want to know; returns matching passages"),
        view: { type: "string", enum: ["card", ...(ub ? ["outline"] : []), "full_text"], description: "card (default; also for summaries)" + (ub ? ", outline = section structure" : "") + ", full_text = entire raw text, long; only if the whole text is explicitly wanted" },
        extract: { type: "object", additionalProperties: true, description: "JSON schema {type:'object',properties:{...}}: structured fields with evidence" },
        token_budget: I("Answer tokens, 200-6000"),
        actions: { type: "array", items: { type: "object" }, description: "Browser steps first: {click|waitFor:css}, {type:css,text}, {scroll:n}, {wait:ms}, {key:'Enter'}" },
        options: optionenSchema(OPT_SEITE),
      }, ["url"]),
      lesen: { url: str, question: str, view: str, extract: objekt, token_budget: zahl, actions: aktionen, options: optionenLeser(OPT_SEITE) },
    },
    search_web: {
      label: "Search web",
      description: su
        ? "Search the web (no key) for facts, current information or sources. Returns the best verbatim passages from the top results, each with URL."
        : "Search the web (no key). Returns an evidence card per top result.",
      parameters: schema({
        query: S(su ? "Question or search terms" : "Search terms"),
        ...(umfang ? { scope: { type: "string", enum: ["fact", "standard", "research"], description: "fact = one short fact; standard (default) = explanation, how-to; research = comparison, market overview, thorough research" } } : {}),
        ...(su ? { results_only: B("Only a link list (title, URL, snippet), no content; only if the user wants links instead of answers") } : {}),
        max_results: I("Number of results"),
      }, ["query"]),
      lesen: { query: str, ...(umfang ? { scope: str } : {}), ...(su ? { results_only: wahr } : {}), max_results: zahl },
    },
    crawl_site: {
      label: "Crawl site",
      description: "Read pages of one website from a start URL. With question: best passages across the site" +
        (wi ? " (then available to query_site)" : "") + ". For questions about a whole site.",
      parameters: schema({
        url: S("Start URL"),
        question: S("What you want to know across the site"),
        max_pages: I("Page limit (default 12; with question the whole site, default 50)"),
        depth: I("Link depth from the start URL"),
        include_paths: { type: "array", items: { type: "string" }, description: "Only paths containing one of these" },
        exclude_paths: { type: "array", items: { type: "string" }, description: "Never fetch paths containing one of these" },
        urls_only: B("Only list the site URLs; read nothing"),
        options: optionenSchema(OPT_CRAWL),
      }, ["url"]),
      lesen: { url: str, question: str, max_pages: zahl, depth: zahl, include_paths: liste, exclude_paths: liste, urls_only: wahr, options: optionenLeser(OPT_CRAWL) },
    },
  };
  if (wi) {
    defs.query_site = {
      label: "Query site",
      description: "Ask a website already read with crawl_site, without fetching again. question: best passages; topic: all pages containing all words, with count; neither: list of pages.",
      parameters: schema({
        site: S("URL or host of the crawled site"),
        question: S("What you want to know"),
        topic: S("Words; lists exactly all pages containing all of them"),
        offset: I("Continue the list from here"),
      }, ["site"]),
      lesen: { site: str, question: str, topic: str, offset: zahl },
    };
  }
  defs.forget = {
    label: "Forget",
    description: "Delete a kept page, cookies" + (wi ? " or crawled site" : "") + ". Only when asked.",
    parameters: schema({
      target: S("page URL or id, 'cookies:<host>'" + (wi ? ", 'site:<host|all>'" : "")),
    }, ["target"]),
    lesen: { target: str },
  };
  return defs;
}


// ---------- Uebersetzung in Kernparameter ----------
const dokumentParameter = (p) => p.view === "full_text"
  ? { pdf: p.url, mode: "pull" }
  : sauber({ pdf: p.url, mode: "karte", query: p.question, budget: p.token_budget });
function kernParameter(name, p, kfg) {
  switch (name) {
    case "read_page": {
      if (istDokument(p.url, kfg)) return dokumentParameter(p);
      const extra = { ...(p.options ? p.options.kern : {}), aktionen: p.actions };
      if (p.view === "full_text") return sauber({ url: p.url, mode: "pull", ...extra });
      if (p.question) return sauber({ url: p.url, mode: "karte", frage: p.question, budget: p.token_budget, ...extra });
      if (p.view === "outline" && kfg.ueberblick === true) return sauber({ url: p.url, ueberblick: true, budget: p.token_budget, ...extra });
      return sauber({ url: p.url, mode: "karte", schema: p.extract, budget: p.token_budget, ...extra });
    }
    case "search_web": {
      const su = kfg.sucheRecherche === true;
      if (su && p.results_only === true) return sauber({ search: p.query, trefferliste: true, k: p.max_results });
      const umfang = { fact: "knapp", standard: "breit", research: "sehrbreit" }[p.scope];
      return sauber({ search: p.query, frage: su ? p.query : undefined, umfang: su && kfg.sucheUmfangWahl === true ? umfang : undefined, k: p.max_results });
    }
    case "crawl_site": {
      const o = p.options ? p.options.kern : {};
      if (p.urls_only === true) return sauber({ map: p.url, limit: p.max_pages, suche: o.suche, robots: o.robots });
      const mitFrage = Boolean(p.question);
      const gross = mitFrage || (Number.isFinite(p.max_pages) && p.max_pages > 12);
      return sauber({
        crawl: p.url, frage: p.question, maxSeiten: p.max_pages, tiefe: p.depth, pfadErlaubt: p.include_paths, pfadBlockiert: p.exclude_paths,
        gross: gross ? true : undefined,
        index: gross && !mitFrage && kfg.websiteIndex === true ? true : undefined,
        ...o, suche: undefined,
      });
    }
    case "query_site": {
      if (p.question) return sauber({ website: p.site, frage: p.question });
      if (p.topic) return sauber({ website: p.site, seiten: true, thema: p.topic, ab: p.offset });
      return sauber({ website: p.site, seiten: true, ab: p.offset });
    }
    case "forget": {
      const t = p.target;
      if (/^cookies:/i.test(t)) return { delete: "sitzung:" + t.slice(8).trim() };
      if (/^site:/i.test(t) && kfg.websiteIndex === true) {
        const ziel = t.slice(5).trim();
        return { delete: "website:" + (/^all$/i.test(ziel) ? "alle" : ziel) }; // Kern kennt "alle"
      }
      return { delete: t };
    }
    default:
      return null;
  }
}

function mitHinweis(r, unbekannt) {
  if (!unbekannt.length || !r || typeof r !== "object") return r;
  const zeile = "note: ignored unknown parameter(s): " + unbekannt.join(", ");
  const content = Array.isArray(r.content) ? r.content : [];
  if (content.length && content[0] && content[0].type === "text") {
    return { ...r, content: [{ ...content[0], text: zeile + "\n" + String(content[0].text ?? "") }, ...content.slice(1)] };
  }
  return { ...r, content: [{ type: "text", text: zeile }, ...content] };
}

/**
 * Fabrik der Einzelwerkzeuge: (tc, ctx) => [read_page, search_web, crawl_site, query_site?] oder null (Agent nicht
 * erlaubt). kern: (tc, ctx) => weblese-Werkzeug des Kerns (createWeblese(...).tool).
 */
export function einzelWerkzeuge(kfg, kern, opts = {}) {
  const k = kfg && typeof kfg === "object" ? kfg : {};
  const aus = opts && opts.englisch === true ? ergebnisEn : (r) => r;
  const defs = definitionen(k);
  return (tc, ctx) => {
    const kt = kern(tc, ctx);
    if (!kt) return null;
    return Object.entries(defs).map(([name, d]) => ({
      name,
      label: d.label,
      description: d.description,
      parameters: d.parameters,
      catalogMode: "direct-only",
      async execute(id, params, ...mehr) { // mehr: Abbruchsignal und Fortschritt des Gastgebers
        const roh = params && typeof params === "object" && !Array.isArray(params) ? params : {};
        const p = {};
        const unbekannt = [];
        for (const [f, v] of Object.entries(roh)) {
          if (Object.hasOwn(d.lesen, f)) {
            const w = d.lesen[f](v);
            if (w !== undefined) p[f] = w;
            if (f === "options" && w && w.unbekannt) unbekannt.push(...w.unbekannt);
          }
          else unbekannt.push(f);
        }
        const pflicht = d.parameters.required[0]; // je Werkzeug genau ein Pflichtfeld (Schema)
        if (!gesetzt(p[pflicht])) {
          return mitHinweis({ content: [{ type: "text", text: `${name}: ${pflicht} is required` }], details: { ok: false, grund: `${pflicht} is required` } }, unbekannt);
        }
        const kp = kernParameter(name, p, k);
        let r = await kt.execute(id, kp, ...mehr);
        // read_page: Server schickt ein Dokument ohne Dokumentendung -> einmal der Dokumentweg mit derselben Adresse
        if (name === "read_page" && kp.url && dokumentStattSeite(r)) r = await kt.execute(id, dokumentParameter(p), ...mehr);
        return mitHinweis(aus(r), unbekannt);
      },
    }));
  };
}
