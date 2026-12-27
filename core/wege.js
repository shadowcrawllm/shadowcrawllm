import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { naechste, paare } from "../common/linear.js"; // Audit S12

const HIER = path.dirname(fileURLToPath(import.meta.url));

// ---------- Feeds (RSS/Atom) ----------
/** Uebliche Feed-Pfade, in dieser Reihenfolge versucht (hoechstens die ersten vier je Seite). */
export const FEED_PFADE = Object.freeze(["/feed", "/rss.xml", "/atom.xml", "/feed.xml", "/index.xml", "/rss"]);
// Entitaeten aufloesen; CDATA-Inhalt bleibt woertlich (Review K5: kein zweites Dekodieren).
const entNur = (t) => String(t || "").replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => { const c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
  .replace(/&#(\d{1,7});/g, (m, d) => { const c = Number(d); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const ent = (t0) => {
  const t = String(t0 || "");
  const teile = [];
  let pos = 0;
  for (let a; (a = t.indexOf("<![CDATA[", pos)) >= 0;) {
    const e = t.indexOf("]]>", a + 9);
    if (e < 0) break;
    teile.push(entNur(t.slice(pos, a)), t.slice(a + 9, e));
    pos = e + 3;
  }
  return teile.join("") + entNur(t.slice(pos));
};
const tag = (block, namen) => {
  for (const n of namen) {
    // <n>...</n> bzw. <n ...>...</n>, nie <n:x>
    for (const p of paare(block, n + "(?=[\\s>])", { auf: "tag", leerraum: false })) return ent(block.slice(p.innenStart, p.innenEnde)).trim();
  }
  return "";
};
/** Adresse vergleichbar machen (Host ohne www., Pfad ohne Schraegstrich am Ende, ohne Fragment/Query-Reihenfolge). */
export function normAdresse(u) {
  try { const x = new URL(u); return x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search; } catch { return String(u || ""); }
}
/** href des ersten <link ...> mit href="..." oder "". */
function linkHref(b) {
  const re = /<link/gi;
  const gt = naechste(b, ">");
  while (re.exec(b) !== null) {
    const g = gt(re.lastIndex);
    const m = /\shref="([^"]+)"/i.exec(b.slice(re.lastIndex, g < 0 ? b.length : g + 1));
    if (m) return ent(m[1]);
    if (g < 0) break;
    re.lastIndex = g;
  }
  return "";
}
/** Ein Feed-Eintrag zur Adresse url -> {titel, html, datum, link} oder null (nur exakt dieselbe Adresse). */
export function feedEintrag(xml, url) {
  const t = String(xml || "");
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(t.slice(0, 4000))) return null;
  const ziel = normAdresse(url);
  // Review K5: Bloecke per indexOf (linear, auch bei feindlichen Feeds ohne schliessende Tags), hoechstens 4 MB
  const bloecke = [];
  const roh = t.slice(0, 4_000_000);
  const klein = roh.toLowerCase();
  for (const [auf, zu] of [["<item", "</item>"], ["<entry", "</entry>"]]) {
    let i = 0;
    while (bloecke.length < 500) {
      const a = klein.indexOf(auf, i);
      if (a < 0) break;
      const nach = klein[a + auf.length];
      if (nach !== ">" && !/\s/.test(nach || "")) { i = a + auf.length; continue; }
      const e = klein.indexOf(zu, a);
      if (e < 0) break;
      bloecke.push(roh.slice(a, e + zu.length));
      i = e + zu.length;
    }
  }
  for (const b of bloecke) {
    let link = tag(b, ["link", "guid"]);
    if (!link) link = linkHref(b);
    if (!link || normAdresse(link) !== ziel) continue;
    const html = tag(b, ["content:encoded", "content", "description", "summary"]);
    if (!html) return null;
    return { titel: tag(b, ["title"]), html, datum: tag(b, ["pubDate", "published", "updated", "dc:date"]), link };
  }
  return null;
}

// ---------- WordPress-Schnittstelle ----------
/** Letztes Pfadsegment als WordPress-Slug (nur [a-z0-9-], 3..120 Zeichen) oder null. */
export function wpSlug(url) {
  try {
    const seg = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
    const s = decodeURIComponent(seg).toLowerCase().replace(/\.html?$/, "");
    return /^[a-z0-9][a-z0-9-]{2,119}$/.test(s) ? s : null;
  } catch { return null; }
}
/** Antwort von /wp-json/wp/v2/(posts|pages)?slug=..  -> {titel, html, datum, link} fuer genau diese Adresse oder null. */
export function wpEintrag(json, url) {
  let arr;
  try { arr = typeof json === "string" ? JSON.parse(json) : json; } catch { return null; }
  if (!Array.isArray(arr)) return null;
  const ziel = normAdresse(url).replace(/\?.*$/, "");
  for (const e of arr.slice(0, 10)) {
    const link = e && typeof e.link === "string" ? e.link : "";
    const html = e && e.content && typeof e.content.rendered === "string" ? e.content.rendered : "";
    if (!html || normAdresse(link).replace(/\?.*$/, "") !== ziel) continue;
    if (e.content.protected === true) return null; // passwortgeschuetzt: nie
    return { titel: e.title && typeof e.title.rendered === "string" ? entNur(e.title.rendered.replace(/<[^>]+>/g, "")) : "", html, datum: typeof e.date_gmt === "string" ? e.date_gmt + "Z" : "", link };
  }
  return null;
}

/** Kleine HTML-Seite aus einem Eintrag (fuer die Kartenpipeline). */
export function eintragAlsSeite(e) {
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + esc(e.titel) + "</title>" +
    (e.datum ? "<meta property=\"article:published_time\" content=\"" + esc(e.datum) + "\">" : "") +
    "</head><body><article><h1>" + esc(e.titel) + "</h1>" + e.html + "</article></body></html>";
}

// ---------- Common Crawl ----------
export const CC_INDEX = "https://index.commoncrawl.org";
export const CC_DATEN = "https://data.commoncrawl.org";
/** collinfo.json -> Index-Kennungen, neueste zuerst (hoechstens n). */
export function ccIndizes(json, n = 2) {
  let arr;
  try { arr = typeof json === "string" ? JSON.parse(json) : json; } catch { return []; }
  return Array.isArray(arr) ? arr.map((e) => e && e.id).filter((id) => typeof id === "string" && /^CC-MAIN-\d{4}-\d{2}$/.test(id)).slice(0, n) : [];
}
/** Index-Antwort (JSON-Zeilen) -> bester Eintrag {filename, offset, length, timestamp} mit Status 200 und HTML, neuester zuerst. */
export function ccEintrag(text) {
  const liste = [];
  for (const z of String(text || "").split("\n")) {
    if (!z.trim()) continue;
    try {
      const e = JSON.parse(z);
      const off = Number(e.offset); const len = Number(e.length);
      if (String(e.status) !== "200" || !/html/i.test(String(e.mime || e["mime-detected"] || "")) || typeof e.filename !== "string" ||
        !/^crawl-data\/CC-MAIN-[\w./-]+\.warc\.gz$/.test(e.filename) || e.filename.includes("..") || !Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len <= 0 || len > 8_000_000) continue;
      liste.push({ filename: e.filename, offset: off, length: len, timestamp: String(e.timestamp || "") });
    } catch { /* Zeile ueberspringen */ }
  }
  liste.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return liste[0] || null;
}
/** Zeitpunkt aus einem 14-stelligen CDX-Zeitstempel (ISO) oder "". */
export function ccZeit(ts) {
  return /^\d{14}$/.test(ts) ? ts.slice(0, 4) + "-" + ts.slice(4, 6) + "-" + ts.slice(6, 8) + "T" + ts.slice(8, 10) + ":" + ts.slice(10, 12) + ":" + ts.slice(12, 14) + "Z" : "";
}
/** Ein WARC-Datensatz (gzip-Glied) -> {status, html} der archivierten HTTP-Antwort oder null. */
export function warcHtml(bytes) {
  let roh;
  try { roh = zlib.gunzipSync(Buffer.from(bytes), { maxOutputLength: 32 * 1024 * 1024 }); } catch { return null; }
  const t = roh.toString("latin1");
  const a = t.indexOf("\r\n\r\n"); // Ende der WARC-Kopfzeilen
  if (a < 0 || !/^WARC\/1\.[01]\r\n/.test(t) || !/\r\nWARC-Type: response\r\n/i.test(t.slice(0, a + 2))) return null;
  const b = t.indexOf("\r\n\r\n", a + 4); // Ende der HTTP-Kopfzeilen
  if (b < 0) return null;
  const kopf = t.slice(a + 4, b);
  const m = /^HTTP\/[\d.]+ (\d{3})/.exec(kopf);
  if (!m) return null;
  let koerper = roh.subarray(b + 4);
  const ce = /\r\ncontent-encoding:\s*([^\r\n]+)/i.exec(kopf);
  try {
    if (ce && /gzip/i.test(ce[1])) koerper = zlib.gunzipSync(koerper, { maxOutputLength: 32 * 1024 * 1024 });
    else if (ce && /br/i.test(ce[1])) koerper = zlib.brotliDecompressSync(koerper, { maxOutputLength: 32 * 1024 * 1024 });
  } catch { /* Common Crawl speichert meist entpackt */ }
  const cs = /charset=["']?([\w-]+)/i.exec(kopf);
  let html;
  try { html = new TextDecoder(cs ? cs[1] : "utf-8", { fatal: false }).decode(koerper); } catch { html = koerper.toString("utf8"); }
  return { status: Number(m[1]), html };
}

// ---------- Redlib (Reddit ueber eine oeffentliche Oberflaeche) ----------
export const REDLIB_LISTE = "https://raw.githubusercontent.com/redlib-org/redlib-instances/main/instances.json";
const REDDIT_RE = /^(?:www\.|old\.|new\.|np\.)?reddit\.com$/i;
/** true fuer Reddit-Adressen. */
export function istReddit(url) { try { return REDDIT_RE.test(new URL(url).hostname); } catch { return false; } }
/** Reddit-Adresse -> dieselbe Seite auf der Instanz (https-Ursprung), sonst null. */
export function redlibUrl(url, instanz) {
  try {
    const u = new URL(url); const i = new URL(instanz);
    if (!REDDIT_RE.test(u.hostname) || i.protocol !== "https:" || i.pathname.replace(/\/+$/, "") !== "") return null;
    return i.origin + u.pathname + u.search;
  } catch { return null; }
}
export function redlibInstanzen(json, n = 3, zufall = Math.random) {
  let d;
  try { d = typeof json === "string" ? JSON.parse(json) : json; } catch { return []; }
  const arr = d && Array.isArray(d.instances) ? d.instances : [];
  const urls = arr.map((e) => e && typeof e.url === "string" ? e.url : null)
    .filter((u) => { try { const x = new URL(u); return x.protocol === "https:" && !/\.(onion|i2p)$/i.test(x.hostname) && x.pathname.replace(/\/+$/, "") === ""; } catch { return false; } })
    .map((u) => new URL(u).origin);
  for (let i = urls.length - 1; i > 0; i--) { const j = Math.floor(zufall() * (i + 1)); [urls[i], urls[j]] = [urls[j], urls[i]]; }
  return urls.slice(0, n);
}


// ---------- Seitenwege (Weg "seite", Schalter offeneWege; gemessen 21.12.2026) ----------
// Feste, offene Seiten mit demselben Gegenstand, wenn die angefragte Seite gesperrt ist: keine Umgehung, kein Netz hier.
// Etsy-Suche -> Etsys eigene Themenseite (/market/<begriffe>, offen); ImmoScout24-Suche -> dieselbe Suche bei immowelt
// (anderes Portal, eigene Angebote); mobile.de-Markenseite (/auto/<marke[-modell]>.html) -> AutoScout24-Liste.
const SW_WORT = /[\p{L}\p{N}]+/gu;
const swWoerter = (t) => (String(t || "").toLowerCase().match(SW_WORT) || []);
const IMMO_ART = Object.freeze({ "wohnung-mieten": ["wohnungen", "mieten"], "wohnung-kaufen": ["wohnungen", "kaufen"], "haus-mieten": ["haeuser", "mieten"], "haus-kaufen": ["haeuser", "kaufen"] });
/** Marken mit gleichem Namensteil bei mobile.de und AutoScout24 (laengste zuerst gepruefte Treffer). */
export const SW_MARKEN = Object.freeze(["abarth", "alfa-romeo", "audi", "bmw", "citroen", "cupra", "dacia", "ds-automobiles", "fiat", "ford", "honda", "hyundai", "jaguar", "jeep", "kia", "land-rover", "lexus", "mazda", "mercedes-benz", "mini", "mitsubishi", "nissan", "opel", "peugeot", "porsche", "renault", "seat", "skoda", "smart", "subaru", "suzuki", "tesla", "toyota", "volkswagen", "volvo"]);
/** Gesperrte Adresse -> [{url, art, text}] offener Seiten mit demselben Gegenstand (hoechstens zwei; leer = keiner). */
export function seitenwegKandidaten(url) {
  let u;
  try { u = new URL(String(url)); } catch { return []; }
  if (u.protocol !== "https:" && u.protocol !== "http:" || u.username || u.password) return [];
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const pfad = u.pathname;
  if (host === "etsy.com") {
    const m = /^\/(?:([a-z]{2}(?:-[a-z]{2})?)\/)?search\/?$/i.exec(pfad);
    const w = m ? swWoerter(u.searchParams.get("q")) : [];
    if (m && w.length && w.length <= 6 && w.every((x) => x.length <= 30)) {
      return [{ url: "https://www.etsy.com/" + (m[1] ? m[1].toLowerCase() + "/" : "") + "market/" + w.map(encodeURIComponent).join("_"), art: "etsy-themenseite", text: "Etsys eigene Themenseite zu denselben Suchbegriffen" }];
    }
    return [];
  }
  if (host === "immobilienscout24.de") {
    const s = pfad.split("/").filter(Boolean);
    if (s.length >= 4 && s.length <= 6 && s[0].toLowerCase() === "suche" && s[1].toLowerCase() === "de") {
      const art = IMMO_ART[s[s.length - 1].toLowerCase()];
      const ort = s[s.length - 2].toLowerCase();
      if (art && /^[a-z0-9]+(?:-[a-z0-9]+){0,5}$/.test(ort) && ort.length <= 60 && !/-kreis$/.test(ort) && !/\d{5,}/.test(ort) && !/[0-9][a-z]+[0-9]/.test(ort)) {
        return [{ url: "https://www.immowelt.de/suche/" + ort + "/" + art[0] + "/" + art[1], art: "immowelt-suche", text: "dieselbe Suche (Ort, Objektart) bei immowelt, anderes Portal mit eigenen Angeboten" }];
      }
    }
    return [];
  }
  if (host === "suchen.mobile.de" || host === "mobile.de" || host === "m.mobile.de") {
    const m = /^\/auto\/([a-z0-9]+(?:-[a-z0-9]+){0,6})\.html$/.exec(pfad);
    if (!m) return [];
    const slug = m[1];
    const marke = [...SW_MARKEN].sort((a, b) => b.length - a.length).find((k) => slug === k || slug.startsWith(k + "-"));
    if (!marke) return [];
    const modell = slug === marke ? "" : slug.slice(marke.length + 1);
    if (/\d{5,}/.test(modell) || modell.length > 30) return []; // Review K2: keine tokenartigen Teile
    const text = "dieselbe Marke bzw. dasselbe Modell bei AutoScout24, anderes Portal mit eigenen Angeboten";
    const aus = [];
    if (modell) aus.push({ url: "https://www.autoscout24.de/lst/" + marke + "/" + modell, art: "autoscout24-liste", text });
    aus.push({ url: "https://www.autoscout24.de/lst/" + marke, art: "autoscout24-liste", text });
    return aus;
  }
  return [];
}
