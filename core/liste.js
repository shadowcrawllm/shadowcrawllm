// Listen- und Uebersichtsseiten im Frage-Modus (22.12.2026, blinde Messung: 64 Verlierer-Seiten).
//   istRahmen / ohneRahmen: Seitenrahmen (Navigation, Fusszeile, Cookie-/Einwilligungshinweis, Einzelnachweise)
//                           aus dem sichtbaren Volltext heraushalten - mit Rueckfall, wenn sonst fast nichts bleibt.
//   istListenFrage:         fragt die Frage nach den Eintraegen einer Seite (Meldungen, Produkte, Tarife, Themen)?
//   listenEintraege:        wiederholte Karten/Listenpunkte einer Seite als je eine Zeile (Titel, Preis, Datum).
// Ohne Abruf und ohne fremde Bibliothek; fail-open (Fehler = Liste leer, Volltext unveraendert).
import { istAnweisung } from "./fremdtext.js";
import { kleinerBaum, entschluesseln, sauber, kinderEl, LEER } from "./datenblatt.js";
import { naechsterTreffer, ohneKommentare, paareErsetzen, stellenErsetzen, tagEnden, tagsMitAttributen, tagsMitAttributenErsetzen } from "../common/linear.js"; // Audit S12

const RAHMEN_TAG = /^(nav|footer)$/;
const RAHMEN_ROLLE = /^(navigation|contentinfo|search)$/i;
// Klassen/IDs als ganzes Wort (nie an html/body/main): Navigation, Fusszeile, Brotkrumen, Sprunglinks, Cookie- und
// Einwilligungsdialoge (auch Anbieter-Wurzeln), Einzelnachweise und Navigationsleisten der Wikipedia.
const RAHMEN_WORT = /^(?:(?:site|page|global|main|header|top)[-_]?)?(?:footer|navigation|navbar|nav|menu|mega-?menu|breadcrumbs?|skip-?links?|skip-?to-?content)$/i;
const RAHMEN_TEIL = /cookie|consent|gdpr|onetrust|didomi|usercentrics|cookiebot|^cmp(?:[-_]|$)|^cc[-_](?:banner|window|revoke)|privacy[-_]?(?:banner|notice|overlay|popup)|^reflist$|^references$|^refbegin$|^mw-references-wrap$|^navbox|^mw-editsection$|^vector-(?:main-menu|page-toolbar|toc-landmark)/i;

/**
 * Ist ein Element (tag, Attribute {class, id, role}) Seitenrahmen? -> "hinweis" (Cookie-/Einwilligungsdialog,
 * Einzelnachweise: traegt nie die Antwort auf eine Frage zur Seite), "rahmen" (Navigation, Fusszeile) oder null.
 */
function rahmenArt(tag, a = {}) {
  const t = String(tag || "").toLowerCase();
  if (RAHMEN_TAG.test(t)) return "rahmen";
  if (/^(html|body|main|#)$/.test(t)) return null;
  const woerter = (String(a.class || "") + " " + String(a.id || "")).split(/\s+/).filter(Boolean);
  if (woerter.some((w) => RAHMEN_TEIL.test(w))) return "hinweis";
  // Nachweis-Marken der Wikipedia ([1]) - nur sup: "reference" heissen in Sphinx auch die Querverweis-Links im Text
  if (t === "sup" && woerter.includes("reference")) return "hinweis";
  if (a.role && RAHMEN_ROLLE.test(String(a.role).trim())) return "rahmen";
  return woerter.some((w) => RAHMEN_WORT.test(w)) ? "rahmen" : null;
}
const istRahmen = (tag, a = {}) => rahmenArt(tag, a) !== null;

const ATTR_RE = new Map(); // je Attributname ein Ausdruck (sonst drei neue je Tag)
const ATTR_WERT = (roh, name) => {
  let re = ATTR_RE.get(name);
  if (!re) ATTR_RE.set(name, re = new RegExp(String.raw`(?:^|\s)` + name + String.raw`\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, "i"));
  const m = re.exec(roh);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : "";
};

/**
 * HTML ohne Seitenrahmen (siehe rahmenArt; nurHinweise: nur Cookie-/Einwilligungsdialoge und Einzelnachweise). Ein
 * Rahmen-Element faellt samt Inhalt bis zu seinem passenden Endtag weg; ohne Endtag bleibt es stehen.
 * script/style/Kommentare fallen vorher weg (sie koennten Tags vortaeuschen).
 */
export function ohneRahmen(html, nurHinweise = false) {
  const h = paareErsetzen(ohneKommentare(String(html || ""), " "), "script|style|template", " ");
  // Endstelle je Start-Tag in einem Durchlauf (Tiefe ueber gleichnamige Tags, je Name ein Stapel). Jeder Name fuer sich:
  // ein Tag im Attributwert eines anderen (offenes Anfuehrungszeichen) zaehlt mit.
  const enden = tagEnden(h, { tabelleSofort: true });
  const tags = []; // Start-Tags {tag, start, ab, bis, zu}
  const jeName = new Map(); // Name -> {bis, offen}
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/g;
  const selbst = (ab, bis) => { let k = bis - 1; while (k >= ab && /\s/.test(h[k])) k -= 1; return k >= ab && h[k] === "/"; };
  for (let m; (m = re.exec(h));) {
    const e = enden(re.lastIndex);
    if (e < 0) continue;
    const x = { tag: m[2].toLowerCase(), start: m.index, ab: re.lastIndex, bis: e, zu: -1 };
    if (!m[1]) tags.push(x);
    if (LEER.has(x.tag)) continue;
    let n = jeName.get(x.tag);
    if (!n) jeName.set(x.tag, (n = { bis: 0, offen: [] }));
    if (m.index < n.bis) continue;
    n.bis = e + 1;
    if (m[1]) { if (n.offen.length) n.offen.pop().zu = e + 1; }
    else if (!selbst(x.ab, e)) n.offen.push(x);
  }
  const stellen = [];
  let frei = 0; // davor: Tags im Attributwert eines anderen oder in einem entfernten Rahmen
  for (const { tag, start, ab, bis, zu } of tags) {
    if (start < frei) continue;
    frei = bis + 1;
    if (zu < 0) continue; // ohne Endtag bleibt es stehen
    const roh = h.slice(ab, bis);
    const art = rahmenArt(tag, { class: ATTR_WERT(roh, "class"), id: ATTR_WERT(roh, "id"), role: ATTR_WERT(roh, "role") });
    if (art === null || (nurHinweise && art !== "hinweis")) continue;
    stellen.push([start, zu, "\n"]);
    frei = zu;
  }
  return stellenErsetzen(h, stellen);
}

// Fragen nach den Eintraegen einer Seite (de/en/fr/es): Fragewort plus Listenwort (Plural eines Eintragstyps) oder
// Listenverb ("werden angeboten", "are listed"). Nur dann kommt ein Listenblock dazu.
const LISTEN_WORT = String.raw`(?:stories|headlines|articles|news|items|entries|posts|topics|threads|discussions|products|models|offers|deals|listings|plans|tiers|tags|versions|releases|missions|projects|programs|programmes|events|courses|jobs|hotels|stays|laptops|notebooks|phones|tvs|cars|bikes|books|services|themes|sections|categories|warnings|alerts|advisories|priorities|countries|members|authors|quotes|kinds|meldungen|nachrichten|schlagzeilen|artikel|beitr\u00e4ge|themen|angebote|produkte|tarife|modelle|warnungen|inserate|anzeigen|missionen|priorit\u00e4ten|l\u00e4nder|termine|veranstaltungen|articles|rubriques|actualit\u00e9s|offres|produits|noticias|art\u00edculos|productos|ofertas|planes|temas)`;
const LISTEN_FRAGE = [
  new RegExp(String.raw`\b(?:which|what)\b[^?]{0,60}?\b` + LISTEN_WORT + String.raw`\b`, "iu"),
  /\b(?:are|is)\s+(?:being\s+)?(?:listed|shown|offered|featured|displayed|discussed|compared|covered)\b/i,
  /\b(?:main|top|latest|current)\s+(?:\S+\s+){0,2}(?:stories|headlines|news|articles|posts|items)\b/i,
  /^\s*(?:list|name|show)\s+(?:the|all)\b/i,
  /\bwelche\b[^?]{0,80}?\b(?:werden|wird|stehen|zeigt|zeigen|bietet|bieten|gibt\s+es|sind)\b/iu,
  new RegExp(String.raw`\bwas\s+sind\s+die\b[^?]{0,40}?` + LISTEN_WORT, "iu"),
  new RegExp(String.raw`\b(?:quels|quelles)\s+sont\b[^?]{0,60}?` + LISTEN_WORT, "iu"),
  new RegExp(String.raw`\bcu\u00e1les\s+son\b[^?]{0,60}?` + LISTEN_WORT, "iu"),
];
/** Fragt die Frage nach der Liste der Eintraege einer Seite? */
export function istListenFrage(frage) {
  const f = String(frage || "");
  return LISTEN_FRAGE.some((re) => re.test(f));
}

/** Knoten, deren Text nie zu einer Karte gehoert (Bedienelemente, Seitenrahmen). */
const uebergangen = (k) => k.tag === "button" || k.tag === "select" || k.tag === "form" || istRahmen(k.tag, k.a);
const INLINE = new Set(["b", "i", "em", "strong", "u", "small", "sup", "sub", "abbr", "mark", "code", "s", "del", "ins", "q", "cite", "bdi", "bdo", "wbr"]);
/** Text eines Knotens als eine Zeile; zwischen Elementen ein Leerzeichen (ausser Auszeichnungen wie b/i/em). */
function zeileVon(n) {
  if (typeof n === "string") return n;
  let t = "";
  for (const k of n.k) {
    if (typeof k === "string") t += k;
    else if (INLINE.has(k.tag)) t += zeileVon(k);
    else if (!uebergangen(k)) t += " " + zeileVon(k) + " ";
  }
  return t;
}
const woerter = (t) => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
// section nicht: Geschwister-Abschnitte einer Doku sind keine Karten
const MITGLIED = new Set(["li", "article", "div", "a", "h2", "h3", "h4", "dt", "figure"]);
const EINTRAG_MAX = 160;
function kuerzen(t) {
  if (t.length <= EINTRAG_MAX) return t;
  const wortende = t.lastIndexOf(" ", EINTRAG_MAX);
  return t.slice(0, wortende > 90 ? wortende : EINTRAG_MAX) + " \u2026";
}
const hatKopf = (n) => /^h[1-6]$/.test(n.tag) || n.k.some((k) => typeof k !== "string" && hatKopf(k));
/** Woerter in Links (Titel einer Karte ist meist ein Link; ein Link mitten im Fliesstext zaehlt wenig). */
const linkWoerter = (n) => (n.tag === "a" ? woerter(sauber(zeileVon(n))) : n.k.reduce((s, k) => s + (typeof k === "string" ? 0 : linkWoerter(k)), 0));
const istKarte = (n, w) => hatKopf(n) || linkWoerter(n) >= 0.3 * w;

/**
 * Wiederholte Karten/Listenpunkte -> [{text, voll}] in Seitenreihenfolge (hoechstens max). Eine Gruppe = mindestens
 * drei gleich gebaute Geschwister (Tag + erste Klasse, nicht in FAQ/Akkordeon) mit je 3 bis 120 Woertern und Ueberschrift
 * oder mindestens 30 % Linktext (Kartentitel; Fliesstext-Listen nicht), im Mittel
 * mindestens 5 Woerter (Menues, Sprachlisten und Varianten wie "Pink AT&T" haben 1-3). Seitenrahmen zaehlt nicht. Beste Gruppen zuerst
 * (Anzahl x mittlere Laenge), Ausgabe in Seitenreihenfolge, gleiche Zeilen einmal.
 */
export function listenEintraege(html, max = 80) {
  let baum;
  try { baum = kleinerBaum(html); } catch { return []; }
  const gruppen = [];
  let nr = 0;
  const lauf = (n, tiefe) => {
    if (tiefe > 250) return;
    n.nr = nr++;
    const kinder = kinderEl(n);
    const nachSig = new Map();
    const faq = (x) => /faq|accordion/i.test(String(x.a.class || "") + " " + String(x.a.id || ""));
    for (const k of kinder) {
      if (!MITGLIED.has(k.tag) || istRahmen(k.tag, k.a) || faq(n) || faq(k)) continue; // FAQ-Antworten sind keine Eintraege
      const sig = k.tag + "." + (String(k.a.class || "").split(/\s+/).filter(Boolean)[0] || "");
      if (!nachSig.has(sig)) nachSig.set(sig, []);
      nachSig.get(sig).push(k);
    }
    for (const glieder of nachSig.values()) {
      if (glieder.length < 3) continue;
      const texte = glieder.map((g) => ({ g, t: sauber(zeileVon(g)) })).map((x) => ({ ...x, w: woerter(x.t) }));
      const gut = texte.filter((x) => x.w >= 3 && x.w <= 120 && istKarte(x.g, x.w));
      if (gut.length < 3 || gut.length < 0.6 * glieder.length) continue;
      const mittel = gut.reduce((s, x) => s + x.w, 0) / gut.length;
      if (mittel < 5) continue;
      gruppen.push({ glieder: gut, wert: gut.length * Math.min(mittel, 25) });
    }
    for (const k of kinder) if (!uebergangen(k)) lauf(k, tiefe + 1);
  };
  try { lauf(baum, 0); } catch { return []; }
  gruppen.sort((a, b) => b.wert - a.wert);
  const wahl = [];
  const gesehen = new Set();
  for (const g of gruppen) {
    if (wahl.length >= max) break;
    const neu = g.glieder.filter((x) => !gesehen.has(x.t.toLowerCase()));
    // Gruppe, deren Zeilen schon in gewaehlten Zeilen stecken (innere Liste einer Karte), faellt weg
    if (neu.length < 3 || neu.every((x) => wahl.some((w) => w.text.includes(x.t)))) continue;
    for (const x of neu) {
      if (wahl.length >= max) break;
      if (gesehen.has(x.t.toLowerCase())) continue;
      gesehen.add(x.t.toLowerCase());
      wahl.push({ text: kuerzen(x.t), nr: x.g.nr, voll: x.t });
    }
  }
  return wahl.sort((a, b) => a.nr - b.nr).map((x) => ({ text: x.text, voll: x.voll }));
}

// ---------- Runde 3 (22.12.2026): Bildtexte, Sprachlisten, Beschreibung, Preise ----------
const ANKER_MAX = 4000; // Zeichen zwischen <a ...> und </a>
/**
 * Kacheln, deren Titel nur im Bild steht (Spiele- und Filmseiten): der alt-Text kommt als Text in den Link, wenn der Link
 * sonst kein Wort hat oder nur Preis, Rabatt und ein kurzes Abzeichen.
 */
export function mitBildtext(html) {
  const h = String(html || "");
  const enden = tagEnden(h, { tabelleSofort: true }); // ein zu langer Link verbraucht seinen Text nicht
  const schluss = naechsterTreffer(h, /<\/a\s*>/gi);
  const auf = /<a\b/gi;
  const stellen = [];
  while (auf.exec(h) !== null) {
    const e = enden(auf.lastIndex);
    if (e < 0) continue;
    const z = schluss(e + 1);
    if (z === null) break;
    if (z.index - e - 1 > ANKER_MAX) continue;
    const innen = h.slice(e + 1, z.index);
    const neu = bildtextDazu(innen);
    if (neu !== null) stellen.push([e + 1, z.index, neu]);
    auf.lastIndex = z.index + z[0].length;
  }
  return stellenErsetzen(h, stellen);
}
const BILDANTWORT_TEXT = 4000; // nur Seiten mit weniger sichtbarem Text
/**
 * Seiten mit wenig Text, deren Inhalt als Bild kommt (Rechenergebnisse, Formeln, Diagramme einer App): alt-Texte mit einer
 * Zahl oder ab 25 Zeichen, die nicht schon im Text stehen, kommen als eigene Zeile an die Stelle des Bildes.
 */
export function mitBildantworten(html) {
  const h = String(html || "");
  if (!/<img\b/i.test(h)) return h;
  const text = entschluesseln(tagsMitAttributenErsetzen(paareErsetzen(h, "script|style|svg|noscript|template", " "), "<", " ")).replace(/\s+/g, " ");
  if (text.length >= BILDANTWORT_TEXT) return h;
  const da = text.toLowerCase();
  const gesehen = new Set();
  const stellen = [];
  for (const x of tagsMitAttributen(h, "<img\\b")) {
    const roh = h.slice(x.attrStart, x.attrEnde);
    const alt = ATTR_WERT(roh, "alt").replace(/\s+/g, " ").trim();
    // ein Bild, das niemand sieht, und eine Anweisung an eine KI im alt-Text werden nie zu Seitentext
    if (/(?:^|\s)hidden(?:[\s=/]|$)|display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|aria-hidden\s*=\s*["']?true|(?:^|\s)(?:width|height)\s*=\s*["']?[01](?:px)?["'\s/]/i.test(roh) || istAnweisung(entschluesseln(alt))) continue;
    if (alt.length < 2 || alt.length > 600 || !(/\d/.test(alt) || alt.length >= 25) || /\.(?:png|jpe?g|gif|svg|webp)$/i.test(alt)) continue;
    const k = alt.toLowerCase();
    if (gesehen.has(k) || da.includes(entschluesseln(k))) continue;
    gesehen.add(k);
    stellen.push([x.start, x.start, "<p>" + alt.replace(/</g, "&lt;") + "</p>"]);
    if (stellen.length >= 60) break;
  }
  return stellenErsetzen(h, stellen);
}
/** Inhalt eines Links mit dem alt-Text davor, oder null (nichts zu tun). */
function bildtextDazu(innen) {
    if (!/<img\b/i.test(innen)) return null;
    const text = entschluesseln(tagsMitAttributenErsetzen(paareErsetzen(innen, "script|style|svg", " "), "<", " "));
    const alt = [...tagsMitAttributen(innen, "<img\\b")].map((x) => ATTR_WERT(innen.slice(x.attrStart, x.attrEnde), "alt").trim()).find((t) => t.length >= 3 && t.length <= 160 && !/^(?:image|bild|logo|icon|photo|foto|thumbnail)$/i.test(t));
    if (!alt) return null;
    const w = (text.match(/\p{L}{3,}/gu) || []).length;
    // hoechstens drei Woerter (Abzeichen wie "Top seller") neben einem Betrag/Rabatt, oder gar keins
    if (w > 3 || (w > 0 && !hatBetrag(text) && !/-?\d+\s?%/.test(text)) || text.toLowerCase().includes(alt.toLowerCase())) return null;
    return " <span>" + alt.replace(/</g, "&lt;") + " </span> " + innen;
}

const SPRACHEN = new Set(("afrikaans az\u0259rbaycan bosanski catal\u00e0 \u010de\u0161tina cymraeg dansk deutsch eesti english espa\u00f1ol euskara filipino fran\u00e7ais gaeilge galego hrvatski indonesia isizulu \u00edslenska italiano kiswahili latvie\u0161u lietuvi\u0173 magyar malti melayu nederlands norsk polski portugu\u00eas rom\u00e2n\u0103 shqip sloven\u010dina sloven\u0161\u010dina srpski suomi svenska t\u00fcrk\u00e7e " +
  "\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac \u0431\u044a\u043b\u0433\u0430\u0440\u0441\u043a\u0438 \u0440\u0443\u0441\u0441\u043a\u0438\u0439 \u0443\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430 \u05e2\u05d1\u05e8\u05d9\u05ea \u0627\u0644\u0639\u0631\u0628\u064a\u0629 \u0939\u093f\u0928\u094d\u0926\u0940 \u0e44\u0e17\u0e22 \ud55c\uad6d\uc5b4 \u65e5\u672c\u8a9e \u7b80\u4f53\u4e2d\u6587 \u7e41\u9ad4\u4e2d\u6587 \u4e2d\u6587").toLowerCase().split(" "));
/** Sprachwahl aus den Volltextzeilen nehmen: Bloecke ab acht kurzen Zeilen, in denen mindestens fuenf Sprachen mit Eigennamen
 *  stehen (dazwischen Laenderkuerzel und weitere Sprachnamen), und einzelne Zeilen mit sechs Sprachnamen. */
export function ohneSprachlisten(zeilen) {
  const erste = (z) => z.toLowerCase().split(/[\s(\u2013-]/)[0];
  const aus = [];
  let i = 0;
  while (i < zeilen.length) {
    const z = zeilen[i];
    if (z.length > 100 && (z.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []).filter((w) => SPRACHEN.has(w)).length >= 6) { i += 1; continue; }
    if (z.length <= 40 && SPRACHEN.has(erste(z))) {
      let j = i;
      let letzte = i;
      let n = 0;
      while (j < zeilen.length && zeilen[j].length <= 40 && !/\d/.test(zeilen[j]) && j - letzte <= 12) { if (SPRACHEN.has(erste(zeilen[j]))) { n += 1; letzte = j; } j += 1; }
      if (n >= 5 && letzte - i >= 7) { i = letzte + 1; continue; }
    }
    aus.push(z);
    i += 1;
  }
  return aus;
}

/** Beschreibung der Seite (meta description bzw. og:description), wenn sie mindestens 40 Zeichen hat; sonst "". */
export function beschreibung(html) {
  const kopf = String(html || "").slice(0, 400000);
  for (const name of ["description", "og:description"]) {
    for (const x of tagsMitAttributen(kopf, "<meta\\b")) {
      const a = kopf.slice(x.attrStart, x.attrEnde);
      if ((ATTR_WERT(a, "name") || ATTR_WERT(a, "property")).toLowerCase() !== name) continue;
      const t = sauber(ATTR_WERT(a, "content"));
      if (t.length >= 40) return t.slice(0, 600);
    }
  }
  return "";
}

const PREIS_FRAGE = /\b(?:prices?|pricing|costs?|how much|expensive|cheap(?:est)?|preise?n?|kosten|kostet|teuer|g\u00fcnstig\w*|prix|co\u00fbtent?|precios?|cuestan?)\b/iu;
const BETRAG = /(?:[$\u20ac\u00a3\u00a5]|\b(?:US\$|USD|EUR|CHF|GBP)\b)\s?\d|\d(?:[.,]\d+)?\s?(?:[\u20ac$\u00a3]|\b(?:EUR|USD|CHF|Euro)\b)/;
/** Fragt die Frage nach Preisen? */
export const istPreisFrage = (frage) => PREIS_FRAGE.test(String(frage || ""));
export const hatBetrag = (text) => BETRAG.test(String(text || ""));
/**
 * Zeilen mit Betrag (hoechstens 200 Zeichen) samt der kurzen Zeile davor und danach und der Ueberschrift ihres Abschnitts ->
 * Zeilenindizes in Seitenreihenfolge. zeilen = [{text, kap}]; gleiche Betragszeilen unter gleicher Ueberschrift einmal.
 */
export function preisZeilen(zeilen) {
  const wahl = new Set();
  const gesehen = new Set();
  zeilen.forEach((z, i) => {
    if (z.text.length > 200 || !hatBetrag(z.text)) return;
    const k = (z.kap || "") + "\u0000" + z.text;
    if (gesehen.has(k)) return;
    gesehen.add(k);
    if (z.kap) for (let j = i; j >= 0 && i - j < 40; j -= 1) if (zeilen[j].text === z.kap) { wahl.add(j); break; }
    // bis zu vier kurze Zeilen davor (Tarifname, Kurzbeschreibung), nie ueber den vorigen Betrag hinaus
    for (let j = i - 1; j >= 0 && i - j <= 4 && zeilen[j].text.length <= 80 && !wahl.has(j); j -= 1) wahl.add(j);
    wahl.add(i);
    if (i + 1 < zeilen.length && zeilen[i + 1].text.length <= 80) wahl.add(i + 1);
  });
  return [...wahl].sort((a, b) => a - b);
}
