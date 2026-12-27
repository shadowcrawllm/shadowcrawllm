// Crawl-Tempo 20.12.2026: Sammelquellen fuer den grossen Crawl (eine Datei statt Hunderter Abrufe).
// ZIP im Arbeitsspeicher lesen (nur Deflate/Stored, keine Platte). Rueckgabe Map name -> Buffer.
import zlib from "node:zlib";
export function zipEintraege(buf, { maxDateien = 20000, maxBytes = 256 << 20, filter = () => true } = {}) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("zip: kein Verzeichnis");
  const anzahl = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  const aus = new Map();
  let summe = 0;
  for (let n = 0; n < anzahl && n < maxDateien; n++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error("zip: Verzeichnis kaputt");
    const methode = b.readUInt16LE(p + 10), groesse = b.readUInt32LE(p + 20), roh = b.readUInt32LE(p + 24);
    const nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), kl = b.readUInt16LE(p + 32), lokal = b.readUInt32LE(p + 42);
    const name = b.toString("utf8", p + 46, p + 46 + nl);
    p += 46 + nl + el + kl;
    if (name.endsWith("/") || !filter(name)) continue;
    if ((summe += roh) > maxBytes) throw new Error("zip: zu gross");
    const ln = b.readUInt16LE(lokal + 26), le = b.readUInt16LE(lokal + 28);
    const start = lokal + 30 + ln + le;
    const daten = b.subarray(start, start + groesse);
    if (methode === 0) aus.set(name, daten);
    else if (methode === 8) aus.set(name, zlib.inflateRawSync(daten, { maxOutputLength: Math.max(roh, 1) + 1024 }));
  }
  return aus;
}

// Sphinx-Textausgabe (python-X-docs-text) in Bloecke wie der Extraktor: Absaetze zu einer Zeile, Ueberschriften
// (Zeile + Unterstrich aus * = - ~ ^ " # +) als eigener Block, eingerueckter Code mit Zeilenumbruechen.
export function sphinxTextBloecke(text) {
  const bloecke = [];
  let titel = null;
  const teile = String(text || "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/);
  for (const roh of teile) {
    const zeilen = roh.split("\n").filter((z) => z.trim() !== "");
    if (zeilen.length === 0) continue;
    let t;
    if (zeilen.length === 2 && /^([*=\-~^"#+])\1{2,}\s*$/.test(zeilen[1])) {
      t = zeilen[0].trim();
      if (titel === null) titel = t;
    } else if (zeilen.every((z) => /^ {3}/.test(z))) {
      const einzug = Math.min(...zeilen.map((z) => z.match(/^ */)[0].length));
      t = zeilen.map((z) => z.slice(einzug)).join("\n");
    } else t = zeilen.map((z) => z.trim()).join(" ").replace(/\s+/g, " ");
    if (t) bloecke.push({ text: t, pos: bloecke.length });
  }
  return { title: titel, date: null, blocks: bloecke };
}

export const escHtml = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Schlichtes HTML aus der Sphinx-Textausgabe (Titel, Ueberschriften, Absaetze, Code) fuer Karte, Frage und Index. */
export function sammelHtml(text, zusatz = "") {
  const ex = sphinxTextBloecke(text);
  const teile = ex.blocks.map((b, i) => (i === 0 && ex.title === b.text ? "<h1>" + escHtml(b.text) + "</h1>" : /\n/.test(b.text) ? "<pre>" + escHtml(b.text) + "</pre>" : "<p>" + escHtml(b.text) + "</p>"));
  return "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + escHtml(ex.title || "") + "</title></head><body><main>" + teile.join("") + "</main>" + zusatz + "</body></html>";
}
