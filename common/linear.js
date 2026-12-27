// gx-common linear.js: HTML-Muster in linearer Zeit (22.12.2026, Audit S12). Ausdruecke wie <!--[\s\S]*?--> oder
// <(script|style)\b[\s\S]*?<\/\1\s*> laufen bei fehlendem Abschluss von JEDEM Anfang bis zum Textende: 64 KB aus "<<< "
// hielten den Prozess 6 bis 19 s an. Die Helfer hier liefern dasselbe Ergebnis wie der jeweils genannte Ausdruck, merken
// sich aber die naechste Fundstelle; jedes Zeichen wird hoechstens ein paarmal gelesen. Reine Textfunktionen. ASCII-only.

/** Naechste Fundstelle von nadel ab einer Stelle (-1 = keine), mit Gedaechtnis: steigende Anfragen kosten zusammen O(n). */
export function naechste(h, nadel) {
  let von = 0;
  let pos = -2;
  return (ab) => {
    if (pos !== -2 && ab >= von && (pos === -1 || pos >= ab)) return pos;
    von = ab;
    pos = h.indexOf(nadel, ab);
    return pos;
  };
}
/** Wie naechste, fuer einen Ausdruck mit Flag g -> Treffer (exec) oder null. */
export function naechsterTreffer(h, re) {
  let von = 0;
  let m;
  return (ab) => {
    if (m !== undefined && ab >= von && (m === null || m.index >= ab)) return m;
    von = ab;
    re.lastIndex = ab;
    m = re.exec(h);
    return m;
  };
}

/** h.replace(/<!--[\s\S]*?-->/g, ersatz) */
export function ohneKommentare(h, ersatz = " ") {
  let a = h.indexOf("<!--");
  if (a < 0) return h;
  const teile = [];
  let pos = 0;
  while (a >= 0) {
    const e = h.indexOf("-->", a + 4);
    if (e < 0) break;
    teile.push(h.slice(pos, a), ersatz);
    pos = e + 3;
    a = h.indexOf("<!--", pos);
  }
  if (!teile.length) return h;
  teile.push(h.slice(pos));
  return teile.join("");
}

/** h.replace(/<[^>]*>/g, ersatz); mindestens 1: /<[^>]+>/g */
export function tagsErsetzen(h, ersatz = " ", mindestens = 0) {
  let a = h.indexOf("<");
  if (a < 0) return h;
  const teile = [];
  let pos = 0;
  while (a >= 0) {
    let g = h.indexOf(">", a + 1);
    if (g < 0) break;
    if (g - a - 1 < mindestens) { a = h.indexOf("<", a + 1); continue; }
    teile.push(h.slice(pos, a), ersatz);
    pos = g + 1;
    a = h.indexOf("<", pos);
  }
  if (!teile.length) return h;
  teile.push(h.slice(pos));
  return teile.join("");
}

/** Stellen eines Textes ersetzen: stellen liefert der Reihe nach [start, ende, text]; ohne Stelle derselbe Text. */
export function stellenErsetzen(h, stellen) {
  const teile = [];
  let pos = 0;
  for (const [start, ende, text] of stellen) { teile.push(h.slice(pos, start), text); pos = ende; }
  return teile.length ? teile.join("") + h.slice(pos) : h;
}

/** h.replace(/<anfang>[^>]*>/gi, ersatz) fuer Tags mit einfachem Ende; anfang als Ausdruck ("<\\/?noscript\\b"). */
export function einfacheTagsErsetzen(h, anfang, ersatz) {
  const re = new RegExp(anfang, "gi");
  const gt = naechste(h, ">");
  const stellen = [];
  for (let m; (m = re.exec(h));) {
    const g = gt(re.lastIndex);
    if (g < 0) break;
    stellen.push([m.index, g + 1, ersatz]);
    re.lastIndex = g + 1;
  }
  return stellenErsetzen(h, stellen);
}

/**
 * Paare <name ...>innen</name>. namen: Alternativen als Ausdruck ("script|style", "h[1-4]").
 * auf "wort":  /<(namen)\b[\s\S]*?<\/\1\s*>/gi         (innen beginnt direkt hinter dem Namen)
 * auf "tag":   /<(namen)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi
 * auf "exakt": /<(namen)>([\s\S]*?)<\/\1>/gi
 * leerraum false: Endtag ohne \s*; wortgrenze false: ohne \b hinter dem Namen. Liefert der Reihe nach {start, ende, name, attrStart, attrEnde, innenStart, innenEnde}.
 */
export function* paare(h, namen, { auf = "wort", leerraum = auf !== "exakt", wortgrenze = true } = {}) {
  const re = new RegExp("<(" + namen + ")" + (auf === "exakt" ? ">" : wortgrenze ? "\\b" : ""), "gi"); // eigener Zustand (lastIndex)
  const gt = naechste(h, ">");
  const schluss = new Map(); // Name -> naechstes Endtag
  let m;
  while ((m = re.exec(h)) !== null) {
    const name = m[1].toLowerCase();
    const nach = m.index + m[0].length;
    let innen = nach;
    if (auf === "tag") {
      const g = gt(nach);
      if (g < 0) return; // kein Tag endet mehr
      innen = g + 1;
    }
    let s = schluss.get(name);
    if (!s) schluss.set(name, (s = naechsterTreffer(h, new RegExp("</" + name + (leerraum ? "\\s*>" : ">"), "gi"))));
    const z = s(innen);
    if (!z) { re.lastIndex = m.index + 1; continue; }
    const ende = z.index + z[0].length;
    yield { start: m.index, ende, name, attrStart: nach, attrEnde: auf === "tag" ? innen - 1 : nach, innenStart: innen, innenEnde: z.index };
    re.lastIndex = ende;
  }
}
/** Paare ersetzen: ersatz als Text oder (paar) => Text. nurErstes wie ein Ausdruck ohne g. */
export function paareErsetzen(h, namen, ersatz, opt = {}) {
  const stellen = [];
  for (const p of paare(h, namen, opt)) {
    stellen.push([p.start, p.ende, typeof ersatz === "function" ? ersatz(p) : ersatz]);
    if (opt.nurErstes) break;
  }
  return stellenErsetzen(h, stellen);
}

/**
 * Tag-Ende mit Attributwerten in Anfuehrungszeichen, die ">" enthalten duerfen:
 *   (?:[^>"']|"[^"]{0,max}"|'[^']{0,max}')*>      keinKlein: "<" ausserhalb der Werte beendet die Suche ohne Fund.
 * Liefert (ab) => Stelle des ">" oder -1. Bis zum ersten Fehlschlag wird vorwaerts gelesen (jeder Fund verbraucht seinen
 * Text), danach gilt eine Tabelle, die fuer jede Sonderstelle das Ende kennt.
 */
export function tagEnden(h, { max = Infinity, keinKlein = false, tabelleSofort = false } = {}) {
  let stellen = null;
  let enden = null;
  let tabAb = 0;
  const sonder = (c) => c === 62 || c === 34 || c === 39 || (keinKlein && c === 60);
  const tabelle = (ab) => {
    const s = [];
    const re = keinKlein ? /[>"'<]/g : /[>"']/g;
    re.lastIndex = ab;
    while (re.test(h)) s.push(re.lastIndex - 1);
    const e = new Int32Array(s.length + 1).fill(-1);
    let doppelt = -1; // naechste Stelle desselben Anfuehrungszeichens rechts
    let einfach = -1;
    for (let k = s.length - 1; k >= 0; k -= 1) {
      const c = h.charCodeAt(s[k]);
      if (c === 62) e[k] = s[k];
      else if (c !== 60) { // "<" bleibt -1
        const z = c === 34 ? doppelt : einfach;
        e[k] = z < 0 || s[z] - s[k] - 1 > max ? -1 : e[z + 1];
        if (c === 34) doppelt = k; else einfach = k;
      }
    }
    stellen = s;
    enden = e;
    tabAb = ab;
  };
  if (tabelleSofort) tabelle(0); // Anfragen, die ihren Text nicht verbrauchen
  return (ab) => {
    if (stellen === null || ab < tabAb) {
      let j = ab;
      for (;;) {
        while (j < h.length && !sonder(h.charCodeAt(j))) j += 1;
        if (j >= h.length) break;
        const c = h.charCodeAt(j);
        if (c === 62) return j;
        if (c === 60) { if (j - ab > 256) break; return -1; } // keinKlein: meist gleich am naechsten "<"; lange Laeufe in die Tabelle
        const z = h.indexOf(c === 34 ? "\"" : "'", j + 1);
        if (z < 0 || z - j - 1 > max) break;
        j = z + 1;
      }
      tabelle(ab);
      return -1;
    }
    let lo = 0;
    let hi = stellen.length;
    while (lo < hi) { const mitte = (lo + hi) >> 1; if (stellen[mitte] < ab) lo = mitte + 1; else hi = mitte; }
    return enden[lo] ?? -1;
  };
}
/**
 * Tags mit solchen Attributen: anfang ist ein Ausdruck fuer alles bis vor die Attribute (z. B. "<(img)\\b"). Liefert
 * {start, ende, attrStart, attrEnde}. mindestens 1: mindestens ein Zeichen zwischen Anfang und ">".
 */
export function* tagsMitAttributen(h, anfang, { max = Infinity, mindestens = 0 } = {}) {
  const re = new RegExp(anfang, "gi");
  const enden = tagEnden(h, { max });
  let m;
  while ((m = re.exec(h)) !== null) {
    const ab = m.index + m[0].length;
    const e = enden(ab);
    if (e < 0 || e - ab < mindestens) { re.lastIndex = m.index + 1; continue; }
    yield { start: m.index, ende: e + 1, attrStart: ab, attrEnde: e };
    re.lastIndex = e + 1;
  }
}
export function tagsMitAttributenErsetzen(h, anfang, ersatz, opt = {}) {
  return stellenErsetzen(h, Array.from(tagsMitAttributen(h, anfang, opt), (t) => [t.start, t.ende, ersatz]));
}
/** z.replace(/^[zeichen]+|[zeichen]+$/g, "") fuer einzelne Zeichen. */
export function randWeg(z, zeichen) {
  let a = 0;
  let e = z.length;
  while (a < e && zeichen.includes(z[a])) a += 1;
  while (e > a && zeichen.includes(z[e - 1])) e -= 1;
  return a === 0 && e === z.length ? z : z.slice(a, e);
}
