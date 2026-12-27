
/** English name -> { de: core name, desc: English description, values?: {english: german} }. */
export const PARAMS = Object.freeze({
  url: { de: "url", desc: "http(s) URL of the page to read." },
  mode: { de: "mode", desc: "card (default) = evidence card with verbatim quotes; pull = full text from the local store.", values: { card: "karte", pull: "pull" } },
  query: { de: "query", desc: "Optional terms; matches appear as quotes with position." },
  budget: { de: "budget", desc: "Token budget of the card (clamped 200-6000)." },
  raw: { de: "raw", desc: "Also return the stored full text in details.rohText." },
  delete: { de: "delete", desc: "Delete instead of fetch: URL or 16-char sha16 of a stored page; 'session:<host>' deletes kept cookies." },
  pdf: { de: "pdf", desc: "Read a PDF/DOCX instead of a page: http(s) URL or sha16 of stored bytes." },
  docType: { de: "typ", desc: "With a pdf sha16: file type.", values: { pdf: "pdf", docx: "docx" } },
  search: { de: "search", desc: "Web search instead of url (keyless DuckDuckGo HTML results); returns one card per hit." },
  k: { de: "k", desc: "With search: number of result cards (1-5, default 3; with resultsOnly 1-10)." },
  totalCap: { de: "gesamtKappe", desc: "With search/crawl: total token cap over all cards." },
  crawl: { de: "crawl", desc: "Crawl instead of url: start URL of a same-origin site; one card per page plus a map." },
  depth: { de: "tiefe", desc: "With crawl: link depth (0-2; with large 0-20)." },
  maxPages: { de: "maxSeiten", desc: "With crawl: hard page cap (1-12; with large 1-10000)." },
  includePaths: { de: "pfadErlaubt", desc: "With crawl: only paths containing one of these substrings." },
  excludePaths: { de: "pfadBlockiert", desc: "With crawl: never fetch paths containing one of these substrings." },
  crawlDelayMs: { de: "crawlPauseMs", desc: "With crawl: delay between fetches in ms (0-5000)." },
  render: { de: "render", desc: "auto (default) renders JavaScript pages in a headless browser when needed; always; never.", values: { auto: "auto", always: "immer", never: "nie" } },
  actions: { de: "aktionen", desc: "Up to 20 browser steps before reading, each one of {click:css}, {type:css, text}, {scroll:1..20}, {wait:ms}, {waitFor:css}, {key:Enter|Tab|Escape|PageDown|PageUp|End|Home|ArrowDown|ArrowUp}." },
  screenshot: { de: "screenshot", desc: "Store a PNG of the rendered page; path in details.screenshot." },
  language: { de: "sprache", desc: "Language version such as de-DE or en (Accept-Language, browser locale)." },
  mobile: { de: "mobil", desc: "Request the mobile view." },
  schema: { de: "schema", desc: "JSON schema {type:'object', properties:{...}} (up to 30 fields): structured data with evidence in details.json." },
  maxAge: { de: "maxAge", desc: "Seconds; a younger cached card is returned without fetching, 0 = always fetch." },
  browserBackend: { de: "browserBackend", desc: "Render backend: shell (headless shell) or brave (only if installed).", values: { shell: "shell", brave: "brave" } },
  saveData: { de: "datensparen", desc: "Data-saving mode: block trackers, no cookies, uniform profile." },
  session: { de: "sitzung", desc: "Keep the site's cookies per host across calls." },
  map: { de: "map", desc: "URL list instead of url: sitemap(s), robots.txt and start-page links of a site, without reading the pages." },
  limit: { de: "limit", desc: "With map: at most this many URLs (1-5000, default 500)." },
  filter: { de: "suche", desc: "With map: only URLs whose path contains these words, best first." },
  robots: { de: "robots", desc: "With map / large crawl: obey robots.txt strictly (true) or ignore it (false)." },
  large: { de: "gross", desc: "With crawl: large crawl (depth up to 20, up to 10000 pages, sitemap seeding)." },
  sitemap: { de: "sitemap", desc: "With large crawl: use the sitemap as an extra URL source (default true)." },
  concurrency: { de: "gleichzeitig", desc: "With large crawl: parallel fetches per host." },
  question: { de: "frage", desc: "With url, search or large crawl: a question; returns the best verbatim passages (each with URL) instead of a card." },
  questionLevel: { de: "frageStufe", desc: "With question: paragraph (default), sentence or window.", values: { paragraph: "absatz", sentence: "satz", window: "fenster" } },
  questionHits: { de: "frageTreffer", desc: "With question (sentence/window): number of passages 1-10." },
  questionBudget: { de: "frageBudget", desc: "With question (paragraph): token budget 50-4000." },
  overview: { de: "ueberblick", desc: "With url: overview instead of a card (title, description, size, key sentence, outline)." },
  scope: { de: "umfang", desc: "With search: narrow = one fact, broad = default, deep = research or comparison (more sources, more text).", values: { narrow: "knapp", broad: "breit", deep: "sehrbreit" } },
  resultsOnly: { de: "trefferliste", desc: "With search: only the result list (title, URL, snippet) without fetching pages." },
  website: { de: "website", desc: "Query the website index instead of fetching: URL or host of a site captured with crawl+large+index; combine with question, pages or topic." },
  pages: { de: "seiten", desc: "With website: list all captured pages." },
  topic: { de: "thema", desc: "With website: words; lists exactly all captured pages containing all words." },
  offset: { de: "ab", desc: "With website list: continue from this position." },
  index: { de: "index", desc: "With crawl+large: capture the site into the in-memory website index instead of returning cards." },
});

/** Keys inside one actions[] step: English -> German. */
export const ACTION_KEYS = Object.freeze({ click: "klick", type: "tippe", scroll: "scroll", wait: "warte", waitFor: "warteAuf", key: "taste", text: "text" });

const BY_DE = new Map(Object.entries(PARAMS).map(([en, p]) => [p.de, en]));

function translateAction(step) {
  if (!step || typeof step !== "object" || Array.isArray(step)) return step;
  const out = {};
  for (const [k, v] of Object.entries(step)) out[Object.hasOwn(ACTION_KEYS, k) ? ACTION_KEYS[k] : k] = v;
  return out;
}

/**
 * Parameters (English, German or mixed) -> core parameters (German). Unknown keys pass through unchanged so the core
 * reports them as before. An English and a German spelling of the same parameter with different values is an error.
 */
export function toCoreParams(params) {
  if (!params || typeof params !== "object" || Array.isArray(params)) return params;
  const out = {};
  const from = {};
  for (const [k, v0] of Object.entries(params)) {
    const en = Object.hasOwn(PARAMS, k) ? k : BY_DE.get(k);
    const de = en ? PARAMS[en].de : k;
    let v = v0;
    if (en && PARAMS[en].values && typeof v === "string" && Object.hasOwn(PARAMS[en].values, v)) v = PARAMS[en].values[v];
    if (de === "aktionen" && Array.isArray(v)) v = v.map(translateAction);
    if (Object.hasOwn(out, de) && JSON.stringify(out[de]) !== JSON.stringify(v)) {
      throw new Error(`parameter given twice with different values: ${from[de]} and ${k}`);
    }
    out[de] = v;
    from[de] = k;
  }
  return out;
}

/**
 * English JSON schema from the core's German property map (types, limits and items stay; names, enum values and
 * descriptions become English). Core properties without an entry here keep their German name (and are reported by
 * the coverage test).
 */
export function englishSchema(coreProps) {
  const properties = {};
  for (const [de, spec] of Object.entries(coreProps || {})) {
    const en = BY_DE.get(de);
    const p = en ? PARAMS[en] : null;
    const s = { ...spec };
    if (p) s.description = p.desc;
    if (p && p.values && Array.isArray(spec.enum)) {
      const back = Object.fromEntries(Object.entries(p.values).map(([e, g]) => [g, e]));
      s.enum = spec.enum.map((g) => back[g] ?? g);
      if (typeof spec.default === "string") s.default = back[spec.default] ?? spec.default;
    }
    properties[en || de] = s;
  }
  return { type: "object", properties, additionalProperties: true };
}
