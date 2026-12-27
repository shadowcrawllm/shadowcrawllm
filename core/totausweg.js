// gx-webfetch: tote Adressen (Schalter totAusweg) - reine Hilfsfunktionen ohne Netz.
// Ablauf und Abrufe stehen in index.js (totVersuch); hier nur Kandidaten bilden und Treffer pruefen,
// damit ein falscher Ersatz seltener ist als kein Ersatz.

/** Grund einer Karte, der eine tote Adresse anzeigt (404/410, Domain weg, Verbindung abgelehnt). */
export const TOT_GRUND = /^(?:HTTP-Status (?:404|410)\b|fetch: dns\b)/i; // "netz" (Zeitlimit, TLS) heisst nicht tot

/** Seitentitel, die eine "weiche" 404 verraten (Status 200, Inhalt "nicht gefunden"). */
const WEICH_404 = /\b(?:404|page not found|not found|seite nicht gefunden|nicht gefunden|seite existiert nicht|no longer available|nicht mehr verf(?:ue|ü)gbar|error 404|fehler 404)\b/i;
export function istWeich404(titel) {
  return typeof titel === "string" && titel.length < 160 && WEICH_404.test(titel);
}

const STOPP = new Set(("html htm php aspx asp jsp shtml cgi www com net org index default the and for with from this that are was were " +
  "und der die das mit von den dem des ein eine einer fuer auf ist im in an zu bei aus news article articles artikel story stories " +
  "page pages seite content view item detail details en de us uk").split(" "));

/** Kennwoerter aus Text (klein, ohne Stoppwoerter, ab 3 Zeichen, keine reinen Zahlen ueber 4 Stellen). */
export function kennwoerter(text) {
  const w = String(text || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .split(/[^\p{L}\p{N}]+/u).filter((x) => x.length >= 3 && !STOPP.has(x) && !/^\d{5,}$/.test(x));
  return [...new Set(w)];
}

/** Grober Wortstamm fuer Vergleiche (tasks ~ task, deaths ~ death, regeln ~ regel). */
export function stamm(w) {
  return w.length > 4 ? w.replace(/(?:ings|ing|es|en|er|s|e|n)$/, "") : w;
}
const staemme = (xs) => xs.map(stamm);

/** Woerter des Pfads (ohne tokenartige Segmente: lange Zahlen, Hex, Sitzungsteile). */
export function pfadWoerter(u) {
  let pfad = u.pathname;
  try { pfad = decodeURIComponent(pfad); } catch { /* roh */ }
  const segs = pfad.split("/").filter(Boolean);
  // Datenschutz (Review W5): tokenartige Segmente (Sitzungsteile, lange Zahlen, Hex, Base64-artig) -> gar keine Suche
  if (segs.some((s) => s.length > 60 || /[;=@]/.test(s) || /\d{11,}/.test(s) || /^[0-9a-f]{16,}$/i.test(s) || (/^[A-Za-z0-9_-]{16,}$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s) && !/-/.test(s)))) return [];
  return kennwoerter(segs.join(" ").replace(/\.[a-z]{2,5}$/i, "")) // Endung des letzten Segments (.html, .ece, .cms ...)
    .filter((w) => /^(?:19|20)\d\d$/.test(w) || (!/\d/.test(w) && w.length <= 20 && (w.match(/[aeiouäöü]/gi) || []).length / w.length >= 0.15)); // Jahre ja, Tokens (kaum Vokale) nein
}

/** Anteil der Woerter von a, die in b vorkommen (0..1); leer -> 0. */
export function abdeckung(a, b) {
  const A = Array.isArray(a) ? a : kennwoerter(a);
  const Bs = new Set(Array.isArray(b) ? b : kennwoerter(b));
  if (!A.length) return 0;
  return A.filter((x) => Bs.has(x)).length / A.length;
}

/**
 * Passt ein Kandidat zum gesuchten Inhalt? Mit bekanntem Originaltitel: mindestens 60 % seiner Kennwoerter (und
 * mindestens zwei) im Kandidatentitel. Ohne Titel: mindestens zwei und 60 % der Pfadwoerter in Titel oder Pfad.
 */
export function passt(ziel, kandidatText) {
  const k = staemme(kennwoerter(kandidatText));
  const z = staemme(Array.isArray(ziel) ? ziel : kennwoerter(ziel));
  if (z.length === 0) return false;
  const treffer = z.filter((x) => k.includes(x)).length;
  return treffer >= Math.min(2, z.length) && treffer / z.length >= 0.6 && (z.length > 1 || treffer === 1 && k.length <= 6);
}

/** Textgleichheit ueber Fuenf-Wort-Schindeln: Anteil der Schindeln von alt, die in neu stehen. */
export function textGleich(alt, neu) {
  const sch = (t) => { const w = kennwoerter(t).length ? String(t).toLowerCase().split(/\s+/).filter(Boolean) : []; const s = new Set(); for (let i = 0; i + 5 <= w.length && s.size < 4000; i++) s.add(w.slice(i, i + 5).join(" ")); return s; };
  const a = sch(alt); const b = sch(neu);
  if (a.size < 5) return 0;
  let n = 0; for (const x of a) if (b.has(x)) n++;
  return n / a.size;
}

/**
 * Pfadvarianten derselben Adresse (gleicher Host oder www-Gegenstueck): Schraegstrich, Endung, Kleinschreibung,
 * https, ohne Query. Hoechstens max Varianten, nie die Adresse selbst.
 */
/** Endungen, die Websites fuer dieselbe Seite verwechseln lassen (Ziel in Reihenfolge der Wahrscheinlichkeit). */
const TAUSCH = { htm: ["html"], html: ["htm"], shtml: ["html"], xhtml: ["html"], asp: ["aspx"], aspx: ["asp"], php3: ["php"], phtml: ["php"] };

export function pfadVarianten(u, max = 4) {
  const aus = [];
  // nie die Startseite (ein Abruf ohne Query oder Endung darf nicht auf "/" oder index fallen)
  const add = (x) => { try { const v = new URL(x); v.hash = ""; v.pathname = v.pathname.replace(/\/{2,}/g, "/"); if (/^\/*(?:index(?:\.\w+)?)?$/i.test(v.pathname) && !v.search) return; if (/^\/+$/.test(v.pathname)) return; if (v.href !== u.href && !aus.includes(v.href)) aus.push(v.href); } catch { /* weg */ } };
  const p = u.pathname.replace(/\/{2,}/g, "/");
  if (u.protocol === "http:") add("https://" + u.host + p + u.search);
  // Endung getauscht (controlflow.htm -> .html und umgekehrt): der haeufigste Tippfehler geratener Adressen
  const endung = /\.([a-z]{2,5})$/i.exec(p);
  const basis = u.protocol === "http:" ? "https://" + u.host : u.origin; // http leitet fast immer auf https
  for (const neu of endung ? TAUSCH[endung[1].toLowerCase()] || [] : []) add(basis + p.slice(0, -endung[1].length) + neu + u.search);
  if (/\.(?:s?html?|php|aspx?)$/i.test(p)) add(u.origin + p.replace(/\.(?:s?html?|php|aspx?)$/i, "") + u.search);
  else if (p.endsWith("/") && p.length > 1) add(u.origin + p.replace(/\/+$/, "") + u.search);
  else add(u.origin + p + "/" + u.search);
  if (p !== p.toLowerCase()) add(u.origin + p.toLowerCase() + u.search);
  if (u.search) add(u.origin + p);
  add((u.hostname.startsWith("www.") ? u.protocol + "//" + u.host.slice(4) : u.protocol + "//www." + u.host) + p); // anderer Host: ohne Query (Review K4)
  return aus.slice(0, max);
}

/** <loc>-Eintraege einer Sitemap (Index oder Liste), hoechstens max. */
export function sitemapLocs(xml, max = 50000) {
  const aus = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(String(xml || ""))) && aus.length < max) aus.push(m[1].replace(/&amp;/g, "&"));
  return aus;
}

/** Letztes sinntragendes Pfadsegment als Wortliste (Slug). */
export function slugWoerter(href) {
  try {
    const segs = new URL(href).pathname.split("/").filter(Boolean);
    for (let i = segs.length - 1; i >= 0; i--) {
      let s = segs[i]; try { s = decodeURIComponent(s); } catch { /* roh */ }
      s = s.replace(/\.(?:s?html?|php|aspx?)$/i, "");
      const w = kennwoerter(s).filter((x) => !/^\d+$/.test(x));
      if (w.length >= 2) return w;
    }
  } catch { /* keine */ }
  return [];
}

/** Bester Sitemap-Eintrag mit (fast) gleichem Slug: Jaccard >= 0.75 und mindestens drei gemeinsame Woerter. */
export function besterSlug(totHref, locs) {
  const z = slugWoerter(totHref);
  if (z.length < 3) return null;
  let best = null;
  for (const l of locs) {
    if (l === totHref) continue;
    const w = slugWoerter(l);
    if (!w.length) continue;
    const gemein = z.filter((x) => w.includes(x)).length;
    const j = gemein / new Set([...z, ...w]).size;
    if (gemein >= 3 && j >= 0.75 && (!best || j > best.j)) best = { url: l, j };
  }
  return best;
}

/**
 * Strengere Probe fuer Treffer ohne Archiv-Pruefstein: mindestens zwei und 80 % der Pfadwoerter in Titel/Pfad des
 * Treffers; Jahresregel siehe unten.
 */
export function passtPfad(pw0, kandidatText, { quote = 0.8, jahre = pw0, pflicht = [] } = {}) {
  const k = staemme(kennwoerter(kandidatText));
  const pw = staemme(pw0);
  if (!pw.length) return false;
  const treffer = pw.filter((x) => k.includes(x)).length;
  if (treffer < Math.min(2, pw.length) || treffer / pw.length < quote) return false;
  const jahr = (xs) => xs.filter((x) => /^(?:19|20)\d\d$/.test(x));
  const ja = jahr(jahre); const jk = jahr(k);
  // Jahr im Seitennamen (Saison 1972) ist Inhalt und muss vorkommen; ein Jahr in der Rubrik (Datumspfad) darf fehlen,
  // aber der Treffer darf kein anderes Jahr ohne dieses tragen
  if (pflicht.some((x) => !jk.includes(x))) return false;
  return !(ja.length && jk.length && !ja.some((x) => jk.includes(x)));
}
