// Datenblaetter (15.12.2026): Merkmal/Wert-Angaben einer Seite finden, ohne Abruf und ohne fremde Bibliothek.
//   Weg 1 (datenblattPaare):  zweispaltige Tabellenzeilen, dt/dd, Listenpunkte "Merkmal: Wert", wiederholte
//                             Merkmal/Wert-Paare aus Elementen (div/span-Raster der Shops).
//   Weg 2 (strukturPaare):    maschinenlesbare Produktdaten - JSON-LD (schema.org), Microdata (itemprop) und
//                             Merkmal/Wert-Objekte in eingebetteten JSON-Zustaenden (__NEXT_DATA__, application/json).
// Beide liefern [{merkmal, wert, quelle, roh?}] in Seitenreihenfolge; roh ist die Volltextzeile der Seite, falls die
// Angabe dort woertlich als eine Zeile steht (zum Entdoppeln im Frage-Modus).

import { ohneKommentare, paare as tagPaare, paareErsetzen, tagEnden, tagsErsetzen } from "../common/linear.js"; // Audit S12

const TIEFE_MAX = 300;
export const LEER = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const WEG = "script|style|noscript|template|svg|math|iframe|object|head";
const ENT = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", percnt: "%", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026",
  middot: "\u00b7", bull: "\u2022", shy: "", times: "\u00d7", deg: "\u00b0", micro: "\u00b5", plusmn: "\u00b1", euro: "\u20ac", pound: "\u00a3",
  auml: "\u00e4", ouml: "\u00f6", uuml: "\u00fc", Auml: "\u00c4", Ouml: "\u00d6", Uuml: "\u00dc", szlig: "\u00df", reg: "\u00ae", trade: "\u2122",
  copy: "\u00a9", sup2: "\u00b2", sup3: "\u00b3", frac12: "\u00bd", eacute: "\u00e9", thinsp: " ", ensp: " ", emsp: " ", colon: ":", sol: "/",
  lpar: "(", rpar: ")", comma: ",", period: ".", excl: "!", quest: "?", num: "#", dollar: "$", ast: "*", plus: "+", equals: "=" };
export function entschluesseln(t) {
  return String(t).replace(/&#(\d+);?/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; })
    .replace(/&#x([0-9a-f]+);?/gi, (_, n) => { const c = parseInt(n, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+[0-9]?);/gi, (m, n) => ENT[n] ?? ENT[n.toLowerCase()] ?? m)
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "");
}
export const sauber = (t) => entschluesseln(t).replace(/\s+/g, " ").trim();

/** Kleiner Baum: {tag, a: {class,itemprop,content,itemscope,itemtype,role,scope,colspan,id}, k: [Knoten|Text]}. */
export function kleinerBaum(html) {
  const wurzel = { tag: "#", a: {}, k: [] };
  const stapel = [wurzel];
  const h = paareErsetzen(ohneKommentare(String(html || ""), " "), WEG, " ");
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)|([^<]+)|</g; // Attribute bis ">" (Werte in Anfuehrungszeichen, sonst kein "<"): enden
  const enden = tagEnden(h, { keinKlein: true });
  const schliessen = (tag) => { for (let i = stapel.length - 1; i > 0; i--) if (stapel[i].tag === tag) { stapel.length = i; return; } };
  const IMPLIZIT = { li: ["li"], dt: ["dt", "dd"], dd: ["dt", "dd"], td: ["td", "th"], th: ["td", "th"], tr: ["tr", "td", "th"], p: ["p"], option: ["option"] };
  let m;
  while ((m = re.exec(h))) {
    if (m[3] !== undefined) { if (m[3].trim()) stapel[stapel.length - 1].k.push(m[3]); continue; }
    if (m[2] === undefined) continue; // einzelnes "<" ohne Tag
    const attrAb = m.index + m[0].length;
    const attrBis = enden(attrAb);
    if (attrBis < 0) { re.lastIndex = m.index + 1; continue; } // kein Tag: "<" faellt weg, der Rest ist Text
    re.lastIndex = attrBis + 1;
    const tag = m[2].toLowerCase();
    if (m[1]) { schliessen(tag); continue; }
    const imp = IMPLIZIT[tag];
    if (imp) {
      const grenze = tag === "p" ? ["td", "th", "li", "dd", "dt", "div", "table", "section", "article", "main", "body"] : tag === "tr" ? ["table", "tbody", "thead", "tfoot"] : tag === "li" ? ["ul", "ol"] : tag === "td" || tag === "th" ? ["tr", "table"] : tag === "dt" || tag === "dd" ? ["dl"] : [];
      for (let i = stapel.length - 1; i > 0; i--) {
        if (grenze.includes(stapel[i].tag)) break;
        if (imp.includes(stapel[i].tag)) { stapel.length = i; break; }
      }
    }
    const a = {};
    const roh = h.slice(attrAb, attrBis);
    for (const x of roh.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const n = x[1].toLowerCase();
      if (["class", "itemprop", "content", "itemscope", "itemtype", "role", "scope", "colspan", "id", "data-testid"].includes(n)) a[n] = x[2] ?? x[3] ?? x[4] ?? "";
    }
    const knoten = { tag, a, k: [] };
    stapel[stapel.length - 1].k.push(knoten);
    // Tiefe gekappt (kaputtes HTML mit nie geschlossenen Tags): tiefer bleibt alles auf der letzten Ebene, die rekursiven
    // Durchlaeufe sprengen so nie den Stack.
    if (!LEER.has(tag) && !/\/\s*$/.test(roh) && stapel.length < TIEFE_MAX) stapel.push(knoten);
  }
  return wurzel;
}
const BLOCK = new Set(["p", "div", "li", "ul", "ol", "dl", "dt", "dd", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "br", "td", "th"]);
/** Text eines Knotens (Zellen mit Leerzeichen, Bloecke mit Leerzeichen) - eine Zeile. */
const TEXT_MAX = 20000; // laengere Texte sind weder Merkmal noch Wert (WERT_MAX); gekappt, damit tiefe Schachtelung nicht je Ebene neu zaehlt
const TEXTE = new WeakMap(); // Knoten -> Text (jeder Knoten einmal)
export function textVon(n) {
  if (typeof n === "string") return n;
  let t = TEXTE.get(n);
  if (t !== undefined) return t;
  t = "";
  if (n.tag === "br") t = " ";
  else {
    for (const k of n.k) {
      t += typeof k === "string" ? k : (BLOCK.has(k.tag) ? " " : "") + textVon(k) + (BLOCK.has(k.tag) ? " " : "");
      if (t.length > TEXT_MAX) { t = t.slice(0, TEXT_MAX); break; }
    }
  }
  TEXTE.set(n, t);
  return t;
}
export const kinderEl = (n) => n.k.filter((k) => typeof k !== "string");
function* alle(n) { for (const k of n.k) if (typeof k !== "string") { yield k; yield* alle(k); } }
function zeilenVon(tabelle) {
  const z = [];
  const lauf = (n) => { for (const k of kinderEl(n)) { if (k.tag === "tr") z.push(k); else if (k.tag !== "table") lauf(k); } };
  lauf(tabelle);
  return z;
}

const MERKMAL_MAX = 80;
const WERT_MAX = 300;
// 22.12.2026: Literaturangaben (Einzelnachweise "Autor (2010). Titel. Ort: Verlag") sind kein Merkmal
const istMerkmal = (t) => t.length >= 2 && t.length <= MERKMAL_MAX && /\p{L}/u.test(t) && (t.match(/\s+/g) || []).length <= 8 &&
  !/^[\u2191^]|\(\d{4}[a-z]?\)|\bISBN\b/.test(t);
const LISTE_RE = /^([^:\n]{2,60}?)\s*:\s+(\S[^\n]{0,280})$/;

/** Weg 1: Merkmal/Wert-Paare aus der sichtbaren Struktur. */
export function datenblattPaare(html, max = 400) {
  const baum = kleinerBaum(html);
  const paare = [];
  const gesehen = new Set();
  const dazu = (merkmal, wert, quelle, roh) => {
    if (paare.length >= max) return false;
    const m = sauber(merkmal).replace(/\s*:$/, "");
    const w = sauber(wert);
    if (!istMerkmal(m) || !w || w.length > WERT_MAX || m === w || /\bISBN\b/.test(w)) return false; // 22.12.2026: Literatur
    const s = m.toLowerCase() + "\u0000" + w.toLowerCase();
    if (gesehen.has(s)) return false;
    gesehen.add(s);
    paare.push({ merkmal: m, wert: w, quelle, ...(roh ? { roh: sauber(roh) } : {}) });
    return true;
  };
  const besucht = new Set();
  const lauf = (n) => {
    if (paare.length >= max) return;
    // Seitenrahmen (Navigation, Kopf, Fuss, Cookie-Hinweis) traegt kein Datenblatt
    // (Klassen nur als ganzes Wort und nie an html/body/main - "has-navbar" am body ist kein Rahmen)
    if (/^(nav|footer|form|button|select)$/.test(n.tag) || n.a.role === "navigation") return;
    if (!/^(html|body|main|#)$/.test(n.tag) && String(n.a.class || "").split(/\s+/).some((c) => /^(site-?)?(footer|navigation|navbar|nav|menu|breadcrumbs?|cookie-?banner|consent|newsletter)$/i.test(c))) return;
    // 22.12.2026: Einzelnachweise, Literatur und Navigationsleisten (Wikipedia), Filter-/Facettenleisten der Shops
    if (!/^(html|body|main|#)$/.test(n.tag) && String(n.a.class || "").split(/\s+/).some((c) => /^(reflist|references|mw-references-wrap|refbegin|navbox.*|citation)$|facet|filter/i.test(c))) return;
    if (n.tag === "table") {
      const zeilen = zeilenVon(n);
      const kand = [];
      for (const r of zeilen) {
        const zellen = kinderEl(r).filter((c) => c.tag === "td" || c.tag === "th");
        if (zellen.length === 2) kand.push([textVon(zellen[0]), textVon(zellen[1])]);
        else if (zellen.length > 2 && zellen[0].tag === "th" && zellen.slice(1).every((c) => c.tag === "td")) kand.push([textVon(zellen[0]), zellen.slice(1).map(textVon).map(sauber).join(" | ")]);
      }
      if (kand.length >= 2 && kand.length >= 0.5 * zeilen.length) for (const [m, w] of kand) dazu(m, w, "tabelle", sauber(m) + " " + sauber(w));
    } else if (n.tag === "dl") {
      let m = null;
      for (const k of kinderEl(n).flatMap((c) => (c.tag === "div" ? kinderEl(c) : [c]))) {
        if (k.tag === "dt") m = textVon(k);
        else if (k.tag === "dd" && m !== null) { dazu(m, textVon(k), "dl"); }
      }
    } else if (n.tag === "ul" || n.tag === "ol") {
      const li = kinderEl(n).filter((c) => c.tag === "li");
      const treffer = li.map((x) => LISTE_RE.exec(sauber(textVon(x)))).filter(Boolean);
      if (treffer.length >= 3 && treffer.length >= 0.5 * li.length) for (const t of treffer) dazu(t[1], t[2], "liste", t[0]);
      else {
        // Listenpunkte mit genau zwei Kindelementen (Merkmal | Wert)
        const zwei = li.map((x) => kinderEl(x).filter((c) => sauber(textVon(c)))).filter((c) => c.length === 2);
        if (zwei.length >= 3 && zwei.length >= 0.6 * li.length) for (const [a, b] of zwei) dazu(textVon(a), textVon(b), "raster");
      }
    } else if (!besucht.has(n)) {
      // Raster: mindestens drei Geschwister mit je genau zwei nicht leeren Kindelementen (kurzes Merkmal, Wert)
      const kinder = kinderEl(n);
      if (kinder.length >= 3) {
        const zwei = kinder.map((c) => {
          if (BLOCK.has(c.tag) && ["table", "ul", "ol", "dl"].includes(c.tag)) return null;
          const e = kinderEl(c).filter((x) => sauber(textVon(x)));
          if (e.length !== 2 || c.k.some((x) => typeof x === "string" && x.trim())) return null;
          const [a, b] = e.map((x) => sauber(textVon(x)));
          return istMerkmal(a) && b.length <= WERT_MAX && !/[.!?]$/.test(a) ? [a, b] : null;
        });
        const ok = zwei.filter(Boolean);
        if (ok.length >= 3 && ok.length >= 0.6 * kinder.length) {
          for (const [a, b] of ok) dazu(a, b, "raster");
          for (const c of kinder) besucht.add(c);
        }
      }
    }
    for (const k of kinderEl(n)) if (!(n.tag === "table" && k.tag === "tr")) lauf(k);
  };
  lauf(baum);
  return paare;
}

// ---------- Weg 2: maschinenlesbare Produktdaten ----------
const LD_TYP = /type\s*=\s*["']?application\/ld\+json/i;
const SCHEMA_NAMEN = {
  name: "Name", brand: "Marke", manufacturer: "Hersteller", model: "Modell", sku: "Artikelnummer", mpn: "Herstellernummer",
  gtin: "EAN/GTIN", gtin8: "EAN/GTIN", gtin12: "EAN/GTIN", gtin13: "EAN/GTIN", gtin14: "EAN/GTIN", color: "Farbe", material: "Material",
  weight: "Gewicht", height: "H\u00f6he", width: "Breite", depth: "Tiefe", price: "Preis", lowPrice: "Preis ab", highPrice: "Preis bis",
  priceCurrency: null, availability: "Verf\u00fcgbarkeit", itemCondition: "Zustand", ratingValue: "Bewertung", reviewCount: "Bewertungen",
  ratingCount: "Bewertungen", bestRating: "Bestnote", category: "Kategorie", releaseDate: "Erscheinungsdatum", productionDate: "Herstellungsdatum",
  author: "Autor", datePublished: "Ver\u00f6ffentlicht", dateModified: "Ge\u00e4ndert", publisher: "Herausgeber", headline: "Titel",
  startDate: "Beginn", endDate: "Ende", telephone: "Telefon", openingHours: "\u00d6ffnungszeiten", address: "Adresse", seller: "Verk\u00e4ufer",
  priceValidUntil: "Preis g\u00fcltig bis", shippingDetails: null, description: null, image: null, url: null, offerCount: "Angebote",
};
const ALS_TEXT = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? (v.name ?? v["@value"] ?? v.value ?? "") : String(v));
const ohneSchema = (t) => String(t).replace(/^https?:\/\/schema\.org\//i, "");
const EINHEIT = { KGM: "kg", GRM: "g", CMT: "cm", MMT: "mm", MTR: "m", INH: "Zoll", LTR: "l", WTT: "W", HUR: "h", MIN: "min" };

function ldWalk(o, paare, dazu, tiefe = 0, typ = null) {
  if (!o || tiefe > 6) return;
  if (Array.isArray(o)) { for (const x of o) ldWalk(x, paare, dazu, tiefe + 1, typ); return; }
  if (typeof o !== "object") return;
  const t = [].concat(o["@type"] || typ || []).map(String).join(",");
  // Rahmen der Seite (Brotkrumen, Betreiber, Website) liefert kein Datenblatt - nur ihr @graph wird weiter gelesen
  if (/^(?:BreadcrumbList|ListItem|Organization|Corporation|WebSite|WebPage|SearchAction|ImageObject|Person|SiteNavigationElement|CollectionPage|ItemPage|FAQPage)$/i.test(t)) { if (o["@graph"]) ldWalk(o["@graph"], paare, dazu, tiefe + 1, null); return; }
  // Merkmal/Wert-Objekte (PropertyValue, additionalProperty)
  if (/PropertyValue/i.test(t) || (o.name !== undefined && o.value !== undefined && typeof o.value !== "object")) {
    const w = ALS_TEXT(o.value) + (o.unitText ? " " + o.unitText : o.unitCode ? " " + (EINHEIT[o.unitCode] || o.unitCode) : "");
    if (o.name !== undefined) dazu(ALS_TEXT(o.name), w, "json-ld");
    return;
  }
  const preisWaehrung = o.priceCurrency ? " " + o.priceCurrency : "";
  for (const [k, v] of Object.entries(o)) {
    if (k.startsWith("@")) continue;
    if (k === "additionalProperty" || k === "offers" || k === "aggregateRating" || k === "hasVariant" || k === "mainEntity" || k === "@graph" || k === "itemListElement") { ldWalk(v, paare, dazu, tiefe + 1, null); continue; }
    if (!Object.hasOwn(SCHEMA_NAMEN, k)) continue;
    const name = SCHEMA_NAMEN[k];
    if (name === null) continue;
    if (Array.isArray(v)) { const w = v.map(ALS_TEXT).filter(Boolean).join(", "); if (w) dazu(name, w, "json-ld"); continue; }
    if (v && typeof v === "object" && (v.value !== undefined || v["@type"] === "QuantitativeValue")) {
      dazu(name, ALS_TEXT(v.value) + (v.unitText ? " " + v.unitText : v.unitCode ? " " + (EINHEIT[v.unitCode] || v.unitCode) : ""), "json-ld");
      continue;
    }
    let w = ohneSchema(ALS_TEXT(v));
    if (!w) continue;
    if (/^(price|lowPrice|highPrice)$/.test(k)) w += preisWaehrung;
    if (/rating/i.test(t) && k === "ratingValue" && o.bestRating) w += " von " + ALS_TEXT(o.bestRating);
    dazu(name, w, "json-ld");
  }
  if (o["@graph"]) ldWalk(o["@graph"], paare, dazu, tiefe + 1, null);
}

/** Merkmal/Wert-Objekte in beliebigem JSON: {name|label|key|title|attribute: "...", value|wert|values: "..."}. */
function paarObjekte(o, dazu, tiefe = 0, budget = { n: 0 }) {
  if (!o || tiefe > 14 || budget.n > 20000) return;
  budget.n += 1;
  if (Array.isArray(o)) { for (const x of o) paarObjekte(x, dazu, tiefe + 1, budget); return; }
  if (typeof o !== "object") return;
  const mk = ["label", "name", "key", "title", "attribute", "attributeName", "featureName", "specName", "displayName"].find((k) => typeof o[k] === "string");
  const wk = ["value", "displayValue", "formattedValue", "valueText", "values", "wert"].find((k) => typeof o[k] === "string" || typeof o[k] === "number" || (Array.isArray(o[k]) && o[k].length && o[k].every((x) => typeof x === "string" || typeof x === "number")));
  if (mk && wk && mk !== wk) {
    const w = Array.isArray(o[wk]) ? o[wk].join(", ") : String(o[wk]);
    const unit = typeof o.unit === "string" ? " " + o.unit : typeof o.unitText === "string" ? " " + o.unitText : "";
    dazu(o[mk], w + unit, "zustand");
  }
  for (const v of Object.values(o)) if (v && typeof v === "object") paarObjekte(v, dazu, tiefe + 1, budget);
}

/** Weg 2: Paare aus JSON-LD, Microdata und eingebetteten JSON-Zustaenden. */
export function strukturPaare(html, max = 400) {
  const h = String(html || "");
  const paare = [];
  const gesehen = new Set();
  const dazu = (merkmal, wert, quelle) => {
    if (paare.length >= max) return;
    const m = sauber(tagsErsetzen(String(merkmal ?? ""), " "));
    const w = sauber(tagsErsetzen(String(wert ?? ""), " "));
    if (!istMerkmal(m) || !w || w.length > WERT_MAX || /^(true|false|null|undefined)$/i.test(w) || m === w) return;
    const s = m.toLowerCase() + "\u0000" + w.toLowerCase();
    if (gesehen.has(s)) return;
    gesehen.add(s);
    paare.push({ merkmal: m, wert: w, quelle });
  };
  const skripte = [...tagPaare(h, "script", { auf: "tag" })].map((p) => ({ attr: h.slice(p.attrStart, p.attrEnde), innen: h.slice(p.innenStart, p.innenEnde) }));
  for (const s of skripte) {
    if (!LD_TYP.test(s.attr)) continue;
    let j = null;
    try { j = JSON.parse(s.innen.trim().replace(/^<!\[CDATA\[|\]\]>$/g, "")); } catch { continue; }
    ldWalk(j, paare, dazu);
  }
  // Microdata: itemprop mit content-Attribut oder Text (Kurzwerte)
  // Microdata nur innerhalb von Produkt, Angebot und Bewertungsschnitt (keine Brotkrumen, keine Rezensenten)
  const md = (n, typ) => {
    for (const k of kinderEl(n)) {
      const it = k.a.itemscope !== undefined ? String(k.a.itemtype || "") : null;
      const ip = k.a.itemprop;
      if (ip && /(?:^|\/)(?:Product|IndividualProduct|ProductModel|Offer|AggregateOffer|AggregateRating)$/i.test(typ || "")) {
        for (const p of ip.split(/\s+/)) {
          if (!Object.hasOwn(SCHEMA_NAMEN, p) || SCHEMA_NAMEN[p] === null) continue;
          const v = k.a.content !== undefined ? k.a.content : it !== null ? "" : textVon(k);
          if (v) dazu(SCHEMA_NAMEN[p], ohneSchema(v), "microdata");
        }
      }
      md(k, it !== null ? it : typ);
    }
  };
  md(kleinerBaum(h), null);
  // Eingebettete Zustaende (application/json, __NEXT_DATA__, window.X = {...})
  for (const { attr, innen } of skripte) {
    if (/ld\+json/i.test(attr)) continue;
    let text = innen.trim();
    if (text.length < 50 || text.length > 4_000_000) continue;
    if (!/application\/json/i.test(attr)) {
      // name = {...};  (Zuweisung eines Objekts, nichts dahinter)
      const z = /^(?:window\.|self\.|var |let |const )?[\w$.[\]"']+\s*=\s*(?=\{)/.exec(text);
      if (!z) continue;
      text = text.slice(z[0].length);
      if (text.endsWith(";")) text = text.slice(0, -1).trimEnd();
      if (!text.endsWith("}")) continue;
    }
    let j = null;
    try { j = JSON.parse(text); } catch { continue; }
    paarObjekte(j, dazu);
  }
  return paare;
}

/** Block "Merkmal: Wert" je Zeile. */
export const paarZeile = (p) => p.merkmal + ": " + p.wert;

/** Weg 3: Produktseite? (schema.org Product/Offer als JSON-LD oder Microdata, og:type product) - Ausloeser fuers Rendern. */
const PRODUKT_RE = /"@type"\s*:\s*\[?\s*"(?:Product|ProductGroup|Offer|AggregateOffer|IndividualProduct|ProductModel)"|itemtype\s*=\s*["']https?:\/\/schema\.org\/(?:Product|Offer|AggregateOffer|IndividualProduct)["']|property\s*=\s*["']og:type["']\s+content\s*=\s*["'](?:og:)?product["']/i;
export const istProduktSeite = (html) => typeof html === "string" && PRODUKT_RE.test(html);
