
import { naechste, naechsterTreffer, ohneKommentare, paare, paareErsetzen, stellenErsetzen, tagEnden, tagsErsetzen } from "./linear.js";

const KAPPE_HTML = 8 * 1024 * 1024;
const KAPPE_SKRIPT = 4 * 1024 * 1024;
const BLOECKE_MAX = 400;
const DUENN_WOERTER = 80; // sichtbarer Text darunter = Huelle (wie JS_WOERTER_GRENZE in gx-webfetch)
const PROSA_WOERTER = 6;
const VERSTECKT_WOERTER = 30;

// id/class eines Overlays (Wortgrenzen auch an - und _).
const OVERLAY_RE = /(^|[\s_-])(overlay|modal|paywall|regwall|loginwall|login-wall|consent|interstitial|backdrop|lightbox|cookie-?(wall|wand|overlay|sperre)|sperre|gate)($|[\s_-])/i;
const NAV_RE = /(^|[\s_-])(nav|navigation|menu|menue|dropdown|tooltip|submenu|megamenu|sidebar|offcanvas|search|suche)($|[\s_-])/i;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const NIE_OVERLAY = new Set(["html", "head", "body", "article", "main", "p", "span", "a", "li", "ul", "ol", "form", "input", "button", "label", "script", "style", "title", "h1", "h2", "h3", "h4", "h5", "h6"]);
const NIE_VERSTECKT = new Set(["nav", "header", "footer", "form", "select", "option", "button", "template", "svg", "iframe", "object", "embed", "video", "audio", "canvas", "picture", "img"]);

const ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", shy: "" };
function entities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : m; } catch { return m; }
    }
    const w = ENT[e.toLowerCase()];
    return w === undefined ? m : w;
  });
}
const eng = (s) => String(s).replace(/\s+/g, " ").trim();
const textVon = (html) => eng(entities(tagsErsetzen(String(html), " ")));
const woerter = (s) => (s ? s.split(" ").filter(Boolean).length : 0);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// x10 (Tempo, Verhalten gleich): die Attribut-Regexe je Name einmal bauen statt bei jedem Aufruf (vorher ~60 % der
// Softlock-Zeit auf einer 100-KB-Seite).
const ATTR_RE = new Map();
const HAT_RE = new Map();
function attr(attrs, name) {
  let re = ATTR_RE.get(name);
  if (!re) ATTR_RE.set(name, (re = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i")));
  const m = re.exec(attrs || "");
  return m ? entities(m[1] ?? m[2] ?? m[3] ?? "") : null;
}
// Boolesches Attribut ausserhalb von Attributwerten (class="... hidden" zaehlt nicht).
const hatAttr = (attrs, name) => {
  let re = HAT_RE.get(name);
  if (!re) HAT_RE.set(name, (re = new RegExp("(?:^|\\s)" + name + "(?=\\s|=|/?$)", "i")));
  return re.test(String(attrs || "").replace(/"[^"]*"|'[^']*'/g, "\"\""));
};

/** Skripte, Stile, Kommentare, noscript/template entfernen (fuer Text und Struktur). */
function ohneSkripte(html) {
  return paareErsetzen(ohneKommentare(html, ""), "script|style|noscript|template", "", { auf: "tag" });
}

// Korrektur 1 (Fund 4): harte Grenzen gegen quadratischen Aufwand bei verschachtelten Overlays/versteckten Elementen.
// Ueberschreitung -> kein Softlock (Weg zu js-erforderlich/Render bleibt).
const PRUEF_ZEICHEN_MAX = 16 * 1024 * 1024; // Summe der geprueften Element-Ausschnitte
const PRUEF_MS_MAX = 400;
class Abbruch extends Error {}
function budget() { return { zeichen: 0, bis: Date.now() + PRUEF_MS_MAX }; }
function verbrauche(b, n) {
  b.zeichen += n;
  if (b.zeichen > PRUEF_ZEICHEN_MAX || Date.now() > b.bis) throw new Abbruch("softlock: Pruefgrenze");
}

/** Alle Element-Enden in einem Durchlauf: Start-Tag-Ende -> Element-Ende (exklusiv); fehlt = nicht geschlossen. */
let endenLetzt = { html: null, karte: null };
function endenKarte(html, b) {
  // x10: entsperre sieht oft denselben Text wie ohneOverlays (kein Overlay entfernt) - Karte wiederverwenden.
  if (endenLetzt.html === html) return endenLetzt.karte;
  const karte = endenKarteRoh(html, b);
  endenLetzt = { html, karte };
  return karte;
}
function endenKarteRoh(html, b) {
  const karte = new Map();
  const offen = new Map();
  const re = /<(\/?)([a-zA-Z][\w-]*)\b/g;
  const gt = naechste(html, ">");
  let n = 0;
  for (let m; (m = re.exec(html));) {
    if ((++n & 4095) === 0) verbrauche(b, 0);
    const name = m[2].toLowerCase();
    const zu = gt(re.lastIndex);
    if (zu < 0) break;
    const ende = zu + 1;
    re.lastIndex = ende;
    if (VOID.has(name)) continue;
    if (m[1]) { const st = offen.get(name); if (st && st.length) karte.set(st.pop(), ende); }
    else if (html[zu - 1] !== "/") { let st = offen.get(name); if (!st) offen.set(name, (st = [])); st.push(ende); }
  }
  return karte;
}
/** Ende (exklusiv) des Elements, dessen Start-Tag bei ab endet; -1, wenn nicht geschlossen. */
function elementEnde(karte, name, ab) {
  if (VOID.has(name)) return ab;
  const e = karte.get(ab);
  return e === undefined ? -1 : e;
}

/** Start-Tags /<([a-zA-Z][\w-]*)((?:\s[^>]*)?)>/g: je {index, 0: Tag, 1: Name, 2: Attribute}. */
function* startTags(html) {
  const re = /<([a-zA-Z][\w-]*)(?=[\s>])/g;
  const gt = naechste(html, ">");
  for (let m; (m = re.exec(html));) {
    const g = gt(re.lastIndex);
    if (g < 0) return;
    yield { index: m.index, 0: html.slice(m.index, g + 1), 1: m[1], 2: html.slice(re.lastIndex, g) };
    re.lastIndex = g + 1;
  }
}

/** CSS-Regeln aus <style>: Selektoren (#id/.klasse) mit position:fixed. */
function festeSelektoren(html) {
  const aus = new Set();
  for (const p of paare(html, "style", { auf: "tag" })) {
    const css = html.slice(p.innenStart, p.innenEnde);
    // ([^{}]+)\{([^}]*)\}
    for (let pos = 0, a; (a = css.indexOf("{", pos)) >= 0;) {
      const vor = css.slice(pos, a);
      const selektor = vor.slice(vor.lastIndexOf("}") + 1);
      if (!selektor) { pos = a + 1; continue; }
      const e = css.indexOf("}", a);
      if (e < 0) break;
      pos = e + 1;
      if (!/position\s*:\s*fixed/i.test(css.slice(a + 1, e))) continue;
      for (const s of selektor.split(",")) {
        const t = /^\s*[a-z]*([#.][\w-]+)\s*$/i.exec(s);
        if (t) aus.add(t[1]);
      }
    }
  }
  return aus;
}

function istOverlay(name, attrs, fest) {
  if (NIE_OVERLAY.has(name)) return false;
  // x10 Schnellweg (Ergebnis gleich): ohne position:fixed im Attributtext, ohne Entitaet (koennte es kodieren) und ohne
  // feste Selektoren aus <style> kann das Element kein Overlay sein.
  if (fest.size === 0 && !/position|&/i.test(attrs || "")) return false;
  const kennung = (attr(attrs, "id") || "") + " " + (attr(attrs, "class") || "");
  if (NAV_RE.test(kennung)) return false;
  const stil = attr(attrs, "style") || "";
  // Nur was die Seite wirklich zeigt und ueber den Inhalt legt: versteckte Dialog-Vorlagen (display:none, hidden,
  // aria-hidden) sind kein Overlay, ebensowenig ein Modal ohne feste Position (inline oder per <style>-Regel).
  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(stil) || hatAttr(attrs, "hidden") || attr(attrs, "aria-hidden") === "true") return false;
  const perCss = (attr(attrs, "id") && fest.has("#" + attr(attrs, "id"))) ||
    (attr(attrs, "class") || "").split(/\s+/).some((k) => k && fest.has("." + k));
  if (!/position\s*:\s*fixed/i.test(stil) && !perCss) return false;
  if (attr(attrs, "aria-modal") === "true" || /^(alert)?dialog$/i.test(attr(attrs, "role") || "") || name === "dialog") return true;
  if (OVERLAY_RE.test(kennung)) return true;
  return /(inset\s*:\s*0|z-index\s*:\s*\d{3,})/i.test(stil);
}

/** Overlays herausschneiden -> { html, anzahl }. Ein Overlay, das den Inhalt selbst traegt (article/main, viel Text), bleibt. */
function ohneOverlays(rumpf, fest, b) {
  const weg = [];
  const karte = endenKarte(rumpf, b);
  let sperren = 0; // Overlays, die keine reinen Cookie-/Consent-Banner sind
  let bis = 0; // Ende des letzten entfernten Overlays
  for (const m of startTags(rumpf)) {
    if (m.index < bis) continue;
    const name = m[1].toLowerCase();
    if (!istOverlay(name, m[2], fest)) continue;
    const ende = elementEnde(karte, name, m.index + m[0].length);
    if (ende < 0) continue;
    verbrauche(b, ende - m.index);
    const inhalt = rumpf.slice(m.index, ende);
    if (/<(article|main)\b/i.test(inhalt) || woerter(textVon(inhalt)) > 150) continue;
    weg.push([m.index, ende, ""]);
    const kennung = (attr(m[2], "id") || "") + " " + (attr(m[2], "class") || "");
    if (!(BANNER_RE.test(kennung) && !WAND_RE.test(kennung))) sperren += 1;
    bis = ende;
  }
  return { html: stellenErsetzen(rumpf, weg), anzahl: weg.length, sperren };
}

// Fund 2: Cookie-/Consent-Banner (kein Wand/Sperre) verdecken einen sichtbaren Artikel nicht.
const BANNER_RE = /cookie|consent|gdpr|dsgvo|privacy|datenschutz|cmp/i;
const WAND_RE = /wall|wand|sperre|gate|paywall|regwall/i;

const VERSTECK_DEKL = /(?:^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden|filter\s*:\s*blur\([^)]*\)|overflow\s*:\s*hidden|max-height\s*:\s*[^;]+|height\s*:\s*100vh)\s*(?:!important)?\s*(?=;|$)/gi;

/** Verstecken aufheben (Inline-Stil, hidden-Attribut) bei Elementen mit Prosa, Scroll-Sperre an html/body loesen. */
function entsperre(html, b) {
  const ersatz = [];
  const karte = endenKarte(html, b);
  let versteckt = 0;
  let scroll = false;
  for (const m of startTags(html)) {
    const name = m[1].toLowerCase();
    const attrs = m[2] || "";
    const stil = attr(attrs, "style") || "";
    if (name === "html" || name === "body") {
      if (/overflow\s*:\s*hidden/i.test(stil)) {
        scroll = true;
        ersatz.push([m.index, m.index + m[0].length, m[0].replace(/overflow\s*:\s*hidden\s*;?/gi, "")]);
      }
      continue;
    }
    const verdeckt = /display\s*:\s*none|visibility\s*:\s*hidden|filter\s*:\s*blur/i.test(stil) || hatAttr(attrs, "hidden");
    if (!verdeckt || NIE_VERSTECKT.has(name) || NAV_RE.test((attr(attrs, "id") || "") + " " + (attr(attrs, "class") || ""))) continue;
    // Live-Regionen und Statusmeldungen (Eilmeldung, Newsletter-Bestaetigung) sind wartende Bedienelemente, kein Inhalt.
    if (attr(attrs, "aria-live") !== null || /^(status|alert|region|log|tooltip)$/i.test(attr(attrs, "role") || "")) continue;
    const ende = elementEnde(karte, name, m.index + m[0].length);
    if (ende > 0) verbrauche(b, ende - m.index);
    // nur versteckte Prosa (Absaetze), keine Filter-/Formular-Vorlagen
    if (ende < 0 || woerter(htmlBloecke(html.slice(m.index, ende)).join(" ")) < VERSTECKT_WOERTER) continue;
    versteckt += 1;
    let neu = m[0].replace(/(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')/i, (g, a, b, c, d) => {
      const q = b[0];
      return a + q + (c ?? d).replace(VERSTECK_DEKL, "") + q;
    });
    neu = neu.replace(/\shidden(?=[\s>/=])(\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/i, "");
    ersatz.push([m.index, m.index + m[0].length, neu]);
  }
  return { html: stellenErsetzen(html, ersatz), versteckt, scroll };
}

/** Prosa-Bloecke (Absaetze, Ueberschriften, Listen) aus HTML. */
function htmlBloecke(html) {
  const aus = [];
  for (const p of paare(html, "p|h[1-6]|li|blockquote|dd|figcaption|pre", { auf: "tag" })) {
    const t = textVon(html.slice(p.innenStart, p.innenEnde));
    if (woerter(t) >= PROSA_WOERTER) aus.push(t);
    if (aus.length >= BLOECKE_MAX) break;
  }
  return aus;
}

/** Prosa-Stuecke aus einem JSON-String: an Leerzeilen und HTML-Tags getrennt, jedes Stueck woertlich. */
function prosaStuecke(s) {
  const aus = [];
  for (const teil of tagsErsetzen(String(s), "\n\n").split(/\n\s*\n/)) {
    const t = teil.trim();
    if (t.length < 40 || woerter(eng(t)) < 8 || /^(https?:|\/|data:)/i.test(t) || !/[.!?:;,]/.test(t)) continue;
    if (/[{}<>]|\\u[0-9a-f]{4}/i.test(t)) continue;
    aus.push(t);
  }
  return aus;
}

// Korrektur 1 (Fund 3): Teilbaeume mit Oberflaechen-/Uebersetzungstexten (i18n, Cookie-Hinweis, Konfiguration) nie lesen.
const UI_SCHLUESSEL_RE = /^_?(i18n|_?nexti18next|i18nstore|intl|translations?|messages|locales?|lang|strings|labels|ui|config|settings|cookies?|consent|cookie-?banner|banner|notice|nav|navigation|menu|footer|header|seo|meta|layout)$|i18n|translation|cookie|consent/i;

const GEHEIM_SCHLUESSEL_RE = /token|secret|passw|session|csrf|xsrf|apikey|api_key|credential|cookie/i;

function sammleStrings(wert, nurSchluessel, aus, tiefe = 0) {
  if (tiefe > 40 || aus.length >= BLOECKE_MAX) return;
  if (typeof wert === "string") { aus.push(...prosaStuecke(wert)); return; }
  if (Array.isArray(wert)) { for (const w of wert) sammleStrings(w, nurSchluessel, aus, tiefe + 1); return; }
  if (!wert || typeof wert !== "object") return;
  for (const [k, w] of Object.entries(wert)) {
    if (GEHEIM_SCHLUESSEL_RE.test(k)) continue; // Token/Sitzung/Passwort nie als Text ausgeben
    if (nurSchluessel !== LD_SCHLUESSEL && UI_SCHLUESSEL_RE.test(k)) continue;
    // ld+json: nur die Textfelder (auch als Liste), andere Strings nie; Objekte werden durchsucht (@graph).
    if (typeof w === "string" || (Array.isArray(w) && w.every((x) => typeof x === "string"))) {
      if (!nurSchluessel || nurSchluessel.has(k)) sammleStrings(w, nurSchluessel, aus, tiefe + 1);
    } else sammleStrings(w, nurSchluessel, aus, tiefe + 1);
  }
}

const LD_SCHLUESSEL = new Set(["articleBody", "text", "description"]);
// application/json ausserhalb __NEXT_DATA__: nur klare Inhaltsfelder (Artikel/Beitrag), alles andere nie.
const INHALT_SCHLUESSEL = new Set(["articleBody", "body", "bodyHtml", "content", "contentHtml", "text"]);

/** Eingebettetes JSON: __NEXT_DATA__, application/ld+json (articleBody/text/description), application/json-Skripte. */
function jsonBloecke(html) {
  const aus = [];
  for (const p of paare(html, "script", { auf: "tag" })) {
    const m = [null, html.slice(p.attrStart, p.attrEnde), html.slice(p.innenStart, p.innenEnde)];
    const typ = (attr(m[1], "type") || "").toLowerCase().trim();
    const ld = typ === "application/ld+json";
    if (!ld && typ !== "application/json" && attr(m[1], "id") !== "__NEXT_DATA__") continue;
    if (m[2].length > KAPPE_SKRIPT) continue;
    let daten;
    try { daten = JSON.parse(m[2].trim()); } catch { continue; }
    if (ld) sammleStrings(daten, LD_SCHLUESSEL, aus);
    else if (attr(m[1], "id") === "__NEXT_DATA__") {
      // nur die Seitendaten (pageProps), nicht Laufzeit-Konfiguration oder Build-Infos
      const pp = daten && daten.props && daten.props.pageProps;
      if (pp && typeof pp === "object") sammleStrings(pp, null, aus);
    } else sammleStrings(daten, INHALT_SCHLUESSEL, aus);
  }
  return [...new Set(aus)];
}

function metaBloecke(kopf) {
  const aus = [];
  const re = /<meta\b/gi;
  const gt = naechste(kopf, ">");
  while (re.exec(kopf) !== null) {
    const g = gt(re.lastIndex);
    if (g < 0) break;
    const m = [null, kopf.slice(re.lastIndex, g)];
    re.lastIndex = g + 1;
    const art = (attr(m[1], "property") || attr(m[1], "name") || "").toLowerCase();
    if (art !== "og:description" && art !== "twitter:description" && art !== "description") continue;
    const t = eng(attr(m[1], "content") || "");
    if (woerter(t) >= 8 && !aus.includes(t)) aus.push(t);
  }
  return aus;
}

function titelVon(html) {
  for (const p of paare(html, "title", { auf: "tag" })) return textVon(html.slice(p.innenStart, p.innenEnde));
  return "";
}
const koerper = (rumpf) => { const i = rumpf.search(/<body\b/i); return i >= 0 ? rumpf.slice(i) : rumpf; };
/** ld+json-Skripte aus dem Original in das entsperrte HTML zurueckholen (Metadaten wie datePublished). */
function mitLd(html, roh) {
  const ld = [...paare(roh, "script", { auf: "tag" })]
    .filter((p) => /type\s*=\s*["']?application\/ld\+json/i.test(roh.slice(p.attrStart, p.attrEnde))).map((p) => roh.slice(p.start, p.ende)).join("");
  if (!ld) return html;
  const i = html.search(/<\/head\s*>/i);
  return i >= 0 ? html.slice(0, i) + ld + html.slice(i) : ld + html;
}
const schlicht = (titel, bloecke) => "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + esc(titel) + "</title></head><body><article>" +
  bloecke.map((b) => "<p>" + esc(b.text) + "</p>").join("") + "</article></body></html>";

/**
 * Softlock lesen. Reihenfolge: verdecktes HTML (Overlay/Modal/Cookie-Wand entfernt, Verstecken aufgehoben), sonst
 * eingebettetes JSON, sonst OG-/Twitter-Meta als Rueckfall. JSON und Meta zaehlen nur bei duennem sichtbarem Text und
 * nur mit Text, der nicht schon sichtbar ist (SSR-Doppel ist kein Softlock). Eine reine Anmeldeseite ist kein Softlock.
 */
export function softlockLesen(html, opts = {}) {
  void opts; // {url}: fuer kuenftige Hostregeln; heute keine
  const nichts = { softlock: false, bloecke: [], arten: [], html: null };
  if (typeof html !== "string" || !html) return nichts;
  const roh = html.length > KAPPE_HTML ? html.slice(0, KAPPE_HTML) : html;
  const rumpf = ohneSkripte(roh);
  const sichtbar = textVon(koerper(rumpf));
  const fest = festeSelektoren(roh);
  // 1. verdecktes HTML
  let o, e;
  try {
    const b = budget();
    o = ohneOverlays(rumpf, fest, b);
    e = entsperre(o.html, b);
  } catch (f) {
    if (f instanceof Abbruch) return nichts; // Fund 4: Pruefgrenze -> kein Softlock
    throw f;
  }
  const arten = [];
  if (o.anzahl > 0) arten.push("overlay");
  if (e.versteckt > 0) arten.push("versteckt");
  if (e.scroll) arten.push("scroll");
  // Fund 2: ein Overlay (Cookie-Banner) ueber ohnehin sichtbarem Volltext verdeckt nichts, was gelesen werden muesste.
  const nurOverlay = o.sperren === 0 && e.versteckt === 0 && !e.scroll && woerter(textVon(koerper(o.html))) >= DUENN_WOERTER;
  if (arten.length > 0 && !nurOverlay && !anmeldeSeite(e.html)) {
    const texte = htmlBloecke(koerper(e.html));
    if (texte.length > 0 && woerter(texte.join(" ")) >= 40) {
      // Fund 2: JSON-LD (Datum, Autor) bleibt fuer den Extraktor erhalten.
      return { softlock: true, bloecke: texte.map((text) => ({ text, quelle: "html" })), arten, html: mitLd(e.html, roh) };
    }
  }
  if (woerter(sichtbar) >= DUENN_WOERTER) return nichts;
  // Fund 1: eine Anmeldeseite (Passwortformular) ist nie ein JSON-/Meta-Softlock - Hardlock hat Vorrang.
  if (anmeldeSeite(roh)) return nichts;
  const titel = titelVon(roh);
  // 2. eingebettetes JSON, 3. Meta-Rueckfall - nur Text, der nicht schon sichtbar ist
  for (const [quelle, liste] of [["json", () => jsonBloecke(roh)], ["meta", () => metaBloecke(rumpf)]]) {
    const neu = liste().filter((t) => !sichtbar.includes(eng(t)));
    if (neu.length === 0) continue;
    const bloecke = neu.map((text) => ({ text, quelle }));
    return { softlock: true, bloecke, arten: [quelle], html: schlicht(titel, bloecke) };
  }
  return nichts;
}

/** Versteckte Formulare (hidden bzw. style display:none am Start-Tag) samt Inhalt entfernen. */
function ohneVersteckteFormulare(html) {
  const re = /<form\b/gi;
  const enden = tagEnden(html);
  const schluss = naechsterTreffer(html, /<\/form\s*>/gi);
  const stellen = [];
  for (let m; (m = re.exec(html));) {
    const e = enden(re.lastIndex);
    if (e < 0) continue;
    const attrs = html.slice(re.lastIndex, e);
    re.lastIndex = e + 1;
    if (!hatAttr(attrs, "hidden") && !/display\s*:\s*none/i.test(attr(attrs, "style") || "")) continue;
    const z = schluss(e + 1);
    if (!z) break;
    re.lastIndex = z.index + z[0].length;
    stellen.push([m.index, re.lastIndex, " "]);
  }
  return stellenErsetzen(html, stellen);
}
/** /<input\b[^>]*\btype\s*=\s*["']?password\b/i */
function hatPasswortfeld(html) {
  const re = /<input\b/gi;
  const gt = naechste(html, ">");
  const typ = naechsterTreffer(html, /\btype\s*=\s*["']?password\b/gi);
  while (re.exec(html) !== null) {
    const p = typ(re.lastIndex);
    if (!p) return false;
    const g = gt(re.lastIndex);
    if (g < 0 || g > p.index) return true;
    re.lastIndex = g;
  }
  return false;
}
/** Nur ein Anmeldeformular: Passwortfeld in einem Formular, ausserhalb der Formulare kaum Text. */
export function anmeldeSeite(html) {
  if (typeof html !== "string" || !hatPasswortfeld(html)) return false;
  // gx-webfetch M23: ein verstecktes Formular (style display:none, hidden) ist keine Anmeldewand - Discourse liefert
  // den ganzen Thread im noscript-Block und daneben ein unsichtbares Login-Formular fuer die App.
  html = ohneVersteckteFormulare(html);
  if (!hatPasswortfeld(html)) return false;
  const rumpf = koerper(ohneSkripte(html.length > KAPPE_HTML ? html.slice(0, KAPPE_HTML) : html));
  const ohneFormulare = paareErsetzen(rumpf, "form", " ");
  return woerter(textVon(ohneFormulare)) < DUENN_WOERTER;
}
