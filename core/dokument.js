// Fragen an ein PDF mit bekanntem Seitenaufbau (py/pdf_layout.py): Zeilen mit Abschnitt und Spaltenkopf, ganze Abschnitte
// statt verstreuter Stuecke.

/**
 * PDF mit Seitenaufbau (py/pdf_layout.py): Volltextzeilen, Abschnitt je Zeile und Spaltenkopf je Tabellenzeile. Zeilen des
 * Inhaltsverzeichnisses ("Titel \u2026 12") entfallen, ausser die Frage gilt dem Aufbau des Dokuments: sie nennen jedes
 * Thema und verdraengten sonst den Abschnitt selbst. null = kein Aufbau bekannt.
 */
const VERZEICHNIS_ZEILE = /\s\u2026\s*(?:[A-Z]?-?(\d{1,4})(?:-\d{1,3})?|[ivxlc]{1,7})$/;
const VERZEICHNIS_TITEL = /^(?:(?:table|list) of |inhalts?|(?:abbildungs|tabellen)verzeichnis|contents?\b|figures$|tables$)/i;
/** Nummern der Verzeichniszeilen: nur Folgen mit nicht fallenden Seitenzahlen, ab 4 Zeilen unter einem Verzeichnistitel, sonst ab 8. */
function verzeichnisZeilen(bloecke) {
  const weg = new Set();
  let lauf = [];
  let seite = -1;
  let titel = -99;
  let start = -99;
  const schluss = () => { if (lauf.length >= (start - titel <= 4 ? 4 : 8)) for (const i of lauf) weg.add(i); lauf = []; seite = -1; };
  bloecke.forEach((b, i) => {
    if (VERZEICHNIS_TITEL.test(b.trim()) && b.length < 60) titel = i;
    const m = VERZEICHNIS_ZEILE.exec(b.replace(/\s*\n\s*/g, " ").trim());
    if (!m) { if (lauf.length && i - lauf[lauf.length - 1] > 2) schluss(); return; }
    const n = m[1] ? Number(m[1]) : seite;
    if (lauf.length && n < seite) schluss();
    if (!lauf.length) start = i;
    lauf.push(i);
    seite = n;
  });
  schluss();
  return weg;
}
const VERZEICHNIS_FRAGE = /\b(?:table of contents|contents|outline|(?:which|what|how many|list|all) (?:chapters|sections)|inhaltsverzeichnis|gliederung|aufbau|(?:welche|wie viele|alle) (?:kapitel|abschnitte))\b/i;
export function dokAufbau(text, arten, frage = "") {
  if (typeof arten !== "string" || !arten) return null;
  const bloecke = String(text).split("\n\n");
  if (bloecke.length !== arten.length) return null;
  const ohneVerzeichnis = !VERZEICHNIS_FRAGE.test(frage);
  const verzeichnis = ohneVerzeichnis ? verzeichnisZeilen(bloecke) : null;
  const zeilen = [];
  const je = [];
  const tabelle = [];
  const koepfe = new Map();
  let kap = null; // Abschnitt
  let titel = null; // Titel der laufenden Tabelle
  let kopf = null;
  let titelBenutzt = false;
  bloecke.forEach((b, i) => {
    const z = b.replace(/\s*\n\s*/g, " ").trim();
    const art = arten[i];
    if (!z || (ohneVerzeichnis && (art === "v" || verzeichnis.has(i)))) return;
    if (art === "k") kap = z;
    const tab = art === "h" || art === "T" || art === "t";
    if ((art === "h" || art === "T") && titelBenutzt) titel = null; // eine weitere Tabelle ohne eigenen Titel
    if (art === "c") { titel = z; titelBenutzt = false; }
    else if (!tab && art !== "u") titel = null;
    if (art === "d") { // Titel unter der Tabelle: gilt fuer die Tabellenzeilen davor
      titel = z;
      for (let j = je.length - 1; j >= 0 && tabelle[j]; j -= 1) { je[j] = z; if (tabelle[j] === "h" || tabelle[j] === "T") break; }
    }
    if (art !== "t") kopf = art === "h" ? z : null;
    else if (kopf !== z) koepfe.set(z, koepfe.has(z) && koepfe.get(z) !== kopf ? null : kopf); // gleiche Zeile in zwei Tabellen: kein Kopf
    zeilen.push(z);
    je.push(titel ?? kap);
    tabelle.push(tab ? art : "");
    if (tab) titelBenutzt = true;
    if (art === "d") titel = null;
  });
  for (const [z, k] of koepfe) if (k === null) koepfe.delete(z);
  return { zeilen, kapitel: Object.assign(new Set(je.filter(Boolean)), { je }), koepfe };
}

const BENANNT = /(?:\b(art(?:ikel|icle)?|section|sect|sec|chapter|kapitel|abschnitt|appendix|anhang|annex|table|tabelle|figure|fig|abbildung|abb|teil|part)\.?\s*|(\u00a7)\s*)([A-Z]?\d+(?:[.-]\d+)*[a-z]?|[A-Z])\b/gi;
const ART = (w) => /^(?:art)/i.test(w) ? "art" : /^(?:table|tabelle)/i.test(w) ? "tab" : /^(?:fig|abb)/i.test(w) ? "abb" : /^(?:appendix|anhang|annex)/i.test(w) ? "anh" : "abs";
/** Abschnitte, die die Frage beim Namen nennt ("Artikel 5", "section 4.2", "Table 3") -> Pruefung einer Ueberschrift. */
export function benannteAbschnitte(frage) {
  const ziele = [...String(frage || "").matchAll(BENANNT)].filter((m) => /\d/.test(m[3]) || (/^[A-Z]$/.test(m[3]) && /\s$/.test(m[0].slice(0, -1)) && ["anh", "tab", "abb"].includes(ART(m[1] ?? "art")))).map((m) => ({ art: m[2] ? "art" : ART(m[1]), nr: m[3].toLowerCase() }));
  if (!ziele.length) return null;
  return (kap) => {
    const original = String(kap || "");
    const k = original.toLowerCase();
    return ziele.some(({ art, nr }) => {
      const n = nr.replace(/[.]/g, "\\.");
      if (art === "anh" && /^[a-z]$/.test(nr) && !/^(?:appendix|anhang|annex)/.test(k)) return new RegExp("^" + nr.toUpperCase() + "(?:\\.\\s|\\s+\\p{Lu})", "u").test(original);
      const vor = { art: "(?:art(?:ikel|icle)?\\.?|\u00a7)\\s*", tab: "tab(?:le|elle)\\s*", abb: "(?:fig(?:ure)?|abb(?:ildung)?)\\.?\\s*", anh: "(?:(?:appendix|anhang|annex)\\s*)?", abs: "(?:(?:section|chapter|kapitel|abschnitt|teil|part)\\s*)?" }[art];
      return new RegExp("^" + vor + n + "(?![\\d.]*\\d|[a-z])").test(k);
    });
  };
}
/** Budget (Tokens) einer Frage an ein PDF mit bekanntem Aufbau: ganze Abschnitte und Tabellen brauchen Platz. */
export const DOK_BUDGET = 2400;
const NUMMER = /^(\d{1,2}(?:\.\d{1,3})*)\.?\s+\S/;
/**
 * Gliederung rund um den besten Treffer: die nummerierten Ueberschriften derselben Ebene (und seiner Unterabschnitte),
 * woertlich. Fragen wie "welche Verfahren/Rahmentypen ..." beantwortet oft schon die Liste der Abschnitte. [] = keine.
 */
export function gliederung(je, kap, zaehle, deckel = 260) {
  const m = NUMMER.exec(String(kap || ""));
  if (!m) return [];
  const alle = [...new Set(je.filter((k) => k && NUMMER.test(k) && k.length <= 120))];
  const nr = (k) => NUMMER.exec(k)[1];
  const unter = (eltern) => alle.filter((k) => (eltern === "" ? !nr(k).includes(".") : nr(k).startsWith(eltern + ".") && !nr(k).slice(eltern.length + 1).includes(".")));
  const eltern = m[1].includes(".") ? m[1].slice(0, m[1].lastIndexOf(".")) : "";
  let liste = unter(m[1]);
  if (liste.length < 3) liste = unter(eltern);
  else liste = [kap, ...liste];
  if (liste.length < 3) return [];
  const aus = [];
  for (const k of liste) { const t = zaehle(k); if (t > deckel) break; aus.push(k); deckel -= t; }
  return aus.length >= 3 ? aus : [];
}
/** Doppelfrage ("Wer hat Anspruch und wer ist ausgenommen?") in ihre Teile; [] = eine einzige Frage. */
export function teilfragen(frage) {
  const t = String(frage || "").split(/\s*(?:,|\?)?\s+(?:and|und)\s+(?=(?:what|which|how|who|when|where|why|does|do|is|are|wer|was|wie|welche\w*|wann|wo|warum|ab wann)\b)/i).map((x) => x.trim()).filter((x) => x.length >= 10);
  return t.length >= 2 ? t.slice(0, 3) : [];
}
const TITELZEILE = /^(?:figure|fig\.|abbildung|abb\.|table|tabelle)\s*[\dA-Z]/i;
const BEIWERK = /^(?:[\dA-Z.]*\s*)?(?:references|bibliography|literature cited|literatur(?:verzeichnis)?|quellen(?:verzeichnis)?|acknowledge?ments?|danksagung|copyright notice|status of this memo|list of (?:figures|tables)|(?:abbildungs|tabellen)verzeichnis)\.?$/i;
const PUNKT = /^(?:[\u2022\u25cf\u25aa\u25cb\u25a0]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s/;
/** Aufzaehlungspunkt bis zum Ende seines ersten Satzes (woertlich, Auslassung gekennzeichnet). */
const ABKUERZUNG = /(?:^|[\s("])(?:\p{L}|(?:\p{L}\.\s?)+\p{L}|gem|bzw|ca|Dr|Prof|Nr|Abs|Art|S|vgl|ggf|evtl|inkl|insb|sog|St|Mr|Mrs|Ms|Jr|Sr|vs|No|Nos|Sec|Fig|Figs|Eq|Ref|Refs|Inc|Ltd|Co|Corp|Pub|approx|resp|al|etc|usw|cf|i\.e|e\.g)\.$/u;
function ersterSatz(z) {
  const re = /[.!?](?=\s+["\u201c(]?\p{Lu})/gu;
  for (let m; (m = re.exec(z));) {
    const satz = z.slice(0, m.index + 1);
    if (satz.length < 25 || ABKUERZUNG.test(satz.slice(-24))) continue;
    return satz.length < z.length - 20 ? satz + " \u2026" : z;
  }
  return z;
}
/** Stueck ohne eigenen Gehalt: nur die Ueberschrift, Schaubild-Beschriftung oder einzelne Woerter. */
const duerftig = (x) => (!x.kopf && x.text.replace(x.kap ?? "", "").replace(/[^\p{L}\p{N}]+/gu, "").length < 45) || istBildtext(x.text);
/** Beschriftungen aus einem Schaubild: fast nur kurze Zeilen ohne Aufzaehlung, Tabelle oder Satzende. */
function istBildtext(text) {
  const zz = text.split("\n");
  // Achsen und Marken eines Diagramms als "Tabelle": fast nur leere Zellen
  const tab = zz.filter((z) => z.includes("|"));
  if (tab.length >= 3 && tab.length >= 0.6 * zz.length && tab.reduce((n, z) => n + z.split("|").filter((c) => c.trim()).length, 0) < 1.7 * tab.length) return true;
  return zz.length >= 3 && zz.filter((z) => z.length < 32 && !/^(?:[\u2022\u25cf\u25aa-]|\(?\w{1,3}[.)])\s|\||[.:;!?]$/.test(z)).length >= 0.7 * zz.length;
}
/**
 * Rangliste r (Stuecke mit i, wert, kap) so umstellen, dass die Abschnitte der besten Treffer zuerst und moeglichst ganz
 * kommen: eine Aufzaehlung oder Tabelle hilft nur vollstaendig. Hoechstens 7 Abschnitte und 85 % des Budgets; von einem
 * Abschnitt, der nicht passt, der Anfang und die Umgebung des Treffers. Unter einer Bildzeile steht der Text der Abbildung davor.
 */
export function abschnittVorn(r, stuecke, frage, budget, zaehle, titel = null, vorrang = []) {
  if (!r.length) return r;
  const n = stuecke.length;
  const lauf = (i) => {
    let a = i;
    let b = i;
    const k = stuecke[i].kap ?? null;
    while (a > 0 && (stuecke[a - 1].kap ?? null) === k) a -= 1;
    while (b < n - 1 && (stuecke[b + 1].kap ?? null) === k) b += 1;
    return [a, b];
  };
  const starts = [];
  // Titelseite (Verfasser, Anschriften): ihr Text steht schon im Einstieg
  const ohneBelege = !/\b(?:references?|cite[sd]?|citations?|literature|bibliograph\w*|literatur|quellen|copyright|licen[cs]e|acknowledg\w*|thank\w*|fund(?:ed|ing)|dank\w*|gef\u00f6rdert|figures|tables)\b/i.test(frage);
  const deckblatt = (i) => (titel !== null && stuecke[i].kap === titel && i < 12) || (ohneBelege && BEIWERK.test(stuecke[i].kap ?? ""));
  const benannt = benannteAbschnitte(frage);
  if (benannt) {
    for (let i = 0; i < n && starts.length < 2; i += 1) if (benannt(stuecke[i].kap) && (i === 0 || stuecke[i - 1].kap !== stuecke[i].kap)) starts.push(i);
  }
  const mitNamen = starts.length;
  const beste = r[0].wert;
  const taugt = (i) => Number.isInteger(i) && !deckblatt(i) && !duerftig(stuecke[i]);
  if (taugt(r[0].i)) starts.push(r[0].i);
  for (const i of vorrang) if (taugt(i)) starts.push(i); // beste Treffer der Teilfragen
  // Danach die Abschnitte nach ihren drei besten Stuecken: mehrere mittlere Treffer wiegen einen einzelnen guten auf
  const je = new Map();
  for (const x of r.slice(0, 40)) {
    if (!(x.wert > beste - 9) || !taugt(x.i)) continue;
    const a = lauf(x.i)[0];
    const e = je.get(a) ?? je.set(a, { i: x.i, n: 0, summe: 0 }).get(a);
    if (e.n < 3) { e.summe += Math.exp((x.wert - beste) / 3); e.n += 1; }
  }
  for (const e of [...je.values()].sort((x, y) => y.summe - x.summe)) starts.push(e.i);
  const nimm = new Set();
  const gesehen = new Set();
  let rest = Math.floor(budget * 0.85);
  let zahl = 0;
  starts.forEach((i, nr) => {
    if (zahl >= 7 || rest < 60 || nimm.has(i)) return;
    const [a, b] = lauf(i);
    if (gesehen.has(a)) return;
    gesehen.add(a);
    zahl += 1;
    const kosten = (j) => (nimm.has(j) || (j !== i && istBildtext(stuecke[j].text)) ? 0 : zaehle(stuecke[j].text));
    let deckel = Math.min(rest, Math.floor(budget * (nr < Math.max(1, mitNamen) ? 0.5 : 0.28)));
    let summe = 0;
    for (let j = a; j <= b && summe <= deckel; j += 1) summe += kosten(j);
    // Lange Aufzaehlung: lieber jeder Punkt mit seinem ersten Satz als wenige Punkte ganz
    if (summe > deckel && b - a < 40) {
      const kurz = [];
      let punkte = 0;
      for (let j = a; j <= b; j += 1) {
        const zz = stuecke[j].text.split("\n").map((z) => { if (!PUNKT.test(z)) return z; punkte += 1; return ersterSatz(z); });
        kurz.push(zz.join("\n"));
      }
      const t = punkte >= 3 ? kurz.reduce((x, y) => x + zaehle(y), 0) : Infinity;
      if (t <= deckel) {
        kurz.forEach((text, k) => { if (text !== stuecke[a + k].text) stuecke[a + k] = { ...stuecke[a + k], text }; });
        summe = t;
      }
    }
    const drin = [];
    if (summe <= deckel) for (let j = a; j <= b; j += 1) drin.push(j);
    else {
      drin.push(i);
      deckel -= kosten(i);
      // zu lang: der Anfang des Abschnitts (worum es geht, erste Punkte) und die Umgebung des Treffers, je bis zur Haelfte
      const vorher = i > a ? kosten(i - 1) : Infinity;
      if (vorher <= deckel * 0.25) { drin.push(i - 1); deckel -= vorher; }
      let haelfte = deckel / 2;
      const dazu = (von) => { for (let j = von; j <= b; j += 1) { if (drin.includes(j)) continue; const t = kosten(j); if (t > haelfte) break; drin.push(j); haelfte -= t; deckel -= t; } };
      dazu(a);
      haelfte = deckel;
      dazu(i + 1);
    }
    if (TITELZEILE.test(stuecke[i].text) && i > 0 && !drin.includes(i - 1) && kosten(i - 1) <= 300) drin.push(i - 1);
    for (const j of drin.filter((x) => x === i || !istBildtext(stuecke[x].text))) { rest -= kosten(j); nimm.add(j); }
  });
  const wert = new Map(r.map((x) => [x.i, x]));
  const vorn = [...nimm].map((i) => ({ ...(wert.get(i) ?? { wert: -1e8 }), ...stuecke[i] }));
  // Nennt die Frage den Abschnitt, genuegen wenige weitere Stuecke; eine Ueberschrift ohne Text ist kein Treffer.
  // nachrangig, aber nie verworfen; der beste Treffer bleibt an seinem Platz
  const hinten = (x) => x !== r[0] && Number.isInteger(x.i) && (duerftig(stuecke[x.i]) || deckblatt(x.i));
  const offen = r.filter((x) => !nimm.has(x.i) && !(Number.isInteger(x.i) && x !== r[0] && stuecke[x.i].text === stuecke[x.i].kap));
  const uebrig = offen.filter((x) => !hinten(x)).concat(offen.filter(hinten));
  const rest2 = mitNamen && nimm.size ? uebrig.slice(0, 4) : uebrig;
  // Zur Bildzeile gehoert der Text der Abbildung darueber (Kasten mit Eigenschaften, Pseudocode)
  const dabei = new Set([...nimm, ...rest2.map((x) => x.i)]);
  const bester = nimm.has(r[0].i) ? [] : [r[0]];
  return bester.concat(vorn, rest2.filter((x) => !bester.includes(x)).flatMap((x) => {
    const v = Number.isInteger(x.i) && x.i > 0 && TITELZEILE.test(stuecke[x.i].text) && !dabei.has(x.i - 1) ? stuecke[x.i - 1] : null;
    if (!v || duerftig(v) || zaehle(v.text) > 300) return [x];
    dabei.add(v.i);
    return [x, { ...v, wert: x.wert }];
  }));
}
