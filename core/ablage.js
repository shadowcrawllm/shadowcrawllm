// gx-webfetch M36: Ablage der Datenpfade nur im Arbeitsspeicher (Schalter nurArbeitsspeicher).
// erzeugeRamAblage liefert ein fs-artiges Objekt: Pfade des Datenbereichs unter wurzel (store/, cache/, pdfs/, crawl/,
// sitzungen/, index*.jsonl, original-*.json) leben in einer Map im Prozess, mit Frist ab letzter Nutzung und
// Obergrenze in Bytes (aelteste Nutzung faellt zuerst). Alle anderen Pfade (Programmablagen, Anhaenge, Konfiguration)
// gehen unveraendert an node:fs. Altbestand auf der Platte im Datenbereich ist fuer die Ablage unsichtbar und wird nie
// geaendert. erzeugeFluechtig liefert einen privaten Ordner (0700) unter /dev/shm (tmpfs) fuer das, was zwingend eine
// Datei braucht (Screenshot, Extraktions- und OCR-Eingabe); Dateien darin fallen nach der Frist und beim Prozessende.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";

// screens/: mit Schalter liegt kein Screenshot dort (fluechtiger Ordner); Altbestand bleibt so unsichtbar (Review B1).
const RAM_ORDNER = new Set(["store", "cache", "pdfs", "screens", "crawl", "sitzungen"]);
const RAM_DATEI_RE = /^(?:index.*\.jsonl|original-.*\.json)$/i;

function fehler(code, p) {
  const e = new Error(code + ": " + p);
  e.code = code;
  return e;
}

function kodierung(opts) {
  if (typeof opts === "string") return opts;
  if (opts && typeof opts.encoding === "string") return opts.encoding;
  return null;
}

function alsBuffer(daten, opts) {
  if (daten instanceof Uint8Array) return Buffer.from(daten); // auch Buffer
  return Buffer.from(String(daten), kodierung(opts) ?? "utf8");
}

class Eintrag {
  constructor(name, dir) {
    this.name = name;
    this._dir = dir;
  }
  isFile() { return !this._dir; }
  isDirectory() { return this._dir; }
  isSymbolicLink() { return false; }
}

/**
 * @param {{wurzel: string, fristMs: number, maxBytes: number, now?: () => number}} o
 */
export function erzeugeRamAblage({ wurzel, fristMs, maxBytes, now = () => Date.now() }) {
  const basis = path.resolve(wurzel);
  /** @type {Map<string, {daten: Buffer, zuletzt: number, mtimeMs: number}>} */
  const dateien = new Map();
  let bytes = 0;
  let letzteKehre = -Infinity;
  // Eintraege einer Seite (store/<sha16>.md/.roh/.herkunft.json, cache/<sha16>.json ...) altern gemeinsam: wer die
  // Seite liest, haelt auch Rohkopie, Herkunft und Karte frisch (sonst fiele die Rohkopie vor dem Volltext).
  /** @type {Map<string, Set<string>>} */
  const gruppen = new Map();
  const gruppeVon = (r) => {
    const m = /\/([0-9a-f]{16})(?:\.[^/]*)?$/.exec(r);
    return m ? m[1] : null;
  };
  let takt = 0; // Nutzungsreihenfolge (die Uhr kann stehen; Gleichstand entscheidet sonst die Einfuegereihenfolge)
  function nutze(r, t) {
    const g = gruppeVon(r);
    const n = ++takt;
    for (const k of (g && gruppen.get(g)) || [r]) { const e = dateien.get(k); if (e) { e.zuletzt = t; e.takt = n; } }
  }

  /** Datenpfad -> relativer Pfad (mit "/"), sonst null. */
  function rel(p) {
    if (typeof p !== "string" || p.length === 0) return null;
    const abs = path.resolve(p);
    const r = path.relative(basis, abs);
    if (!r || r.startsWith("..") || path.isAbsolute(r)) return null;
    const teile = r.split(path.sep);
    if (RAM_ORDNER.has(teile[0])) return teile.join("/");
    if (teile.length === 1 && RAM_DATEI_RE.test(teile[0])) return teile[0];
    return null;
  }
  const istRamOrdner = (r) => RAM_ORDNER.has(r);

  function entferne(r) {
    const e = dateien.get(r);
    if (!e) return;
    bytes -= e.daten.length;
    dateien.delete(r);
    const g = gruppeVon(r);
    const m = g ? gruppen.get(g) : null;
    if (m) { m.delete(r); if (m.size === 0) gruppen.delete(g); }
  }

  /** Indexzeilen aelter als die Frist verwerfen (Feld zeit/time/fetchedAt als ISO-Zeit). */
  function kuerzeIndex(r, e, grenze) {
    const text = e.daten.toString("utf8");
    const zeilen = text.split("\n").filter((z) => z.trim().length > 0);
    const behalten = zeilen.filter((z) => {
      try {
        const j = JSON.parse(z);
        const t = Date.parse(j && (j.gesichertAm || j.zeit || j.time));
        return !Number.isFinite(t) || t >= grenze;
      } catch {
        return true;
      }
    });
    if (behalten.length === zeilen.length) return;
    if (behalten.length === 0) { entferne(r); return; }
    const neu = Buffer.from(behalten.join("\n") + "\n", "utf8");
    bytes += neu.length - e.daten.length;
    e.daten = neu;
  }

  function kehre(erzwingen = false) {
    const t = now();
    if (!erzwingen && t - letzteKehre < 1000 && t >= letzteKehre) return;
    letzteKehre = t;
    const grenze = t - fristMs;
    for (const [r, e] of [...dateien]) {
      if (e.zuletzt < grenze) entferne(r);
      else if (/^index.*\.jsonl$/i.test(r)) kuerzeIndex(r, e, grenze);
    }
  }

  function platzFuer(neu, ausser) {
    if (bytes + neu <= maxBytes) return;
    const reihe = [...dateien].filter(([r]) => r !== ausser).sort((a, b) => a[1].zuletzt - b[1].zuletzt || a[1].takt - b[1].takt);
    for (const [r] of reihe) {
      if (bytes + neu <= maxBytes) break;
      if (!dateien.has(r)) continue;
      const g = gruppeVon(r);
      const m = g ? gruppen.get(g) : null;
      if (m && !m.has(ausser)) for (const k of [...m]) entferne(k);
      else entferne(r);
    }
  }

  function setze(r, puff) {
    if (puff.length > maxBytes) {
      entferne(r); // zu gross fuer die Ablage: nicht halten (entbehrlich, der Aufruf gelingt ohne Eintrag)
      return;
    }
    const alt = dateien.get(r);
    const altLaenge = alt ? alt.daten.length : 0;
    platzFuer(puff.length - altLaenge, r);
    const t = now();
    bytes += puff.length - altLaenge;
    dateien.set(r, { daten: puff, zuletzt: t, mtimeMs: t, takt: 0 });
    const g = gruppeVon(r);
    if (g) { let m = gruppen.get(g); if (!m) gruppen.set(g, (m = new Set())); m.add(r); }
    nutze(r, t);
  }

  const istOrdnerRel = (r) => {
    if (istRamOrdner(r)) return true;
    const pre = r + "/";
    for (const k of dateien.keys()) if (k.startsWith(pre)) return true;
    return false;
  };

  const ablage = {
    kehre: () => kehre(true),
    leeren() { dateien.clear(); gruppen.clear(); bytes = 0; },

    existsSync(p) {
      const r = rel(p);
      if (r === null) {
        if (path.resolve(String(p)) === basis) return true; // Wurzel gilt als vorhanden (nie angelegt)
        return fs.existsSync(p);
      }
      kehre();
      return dateien.has(r) || istOrdnerRel(r);
    },
    readFileSync(p, opts) {
      const r = rel(typeof p === "string" ? p : null);
      if (r === null) return fs.readFileSync(p, opts);
      kehre();
      const e = dateien.get(r);
      if (!e) throw fehler(istOrdnerRel(r) ? "EISDIR" : "ENOENT", String(p));
      nutze(r, now());
      const enc = kodierung(opts);
      return enc ? e.daten.toString(enc) : Buffer.from(e.daten);
    },
    writeFileSync(p, daten, opts) {
      const r = rel(p);
      if (r === null) return fs.writeFileSync(p, daten, opts);
      kehre();
      const flag = opts && typeof opts === "object" ? opts.flag : undefined;
      if (flag === "wx" && dateien.has(r)) throw fehler("EEXIST", String(p));
      setze(r, alsBuffer(daten, opts));
    },
    appendFileSync(p, daten, opts) {
      const r = rel(p);
      if (r === null) return fs.appendFileSync(p, daten, opts);
      kehre();
      const alt = dateien.get(r);
      const neu = alsBuffer(daten, opts);
      setze(r, alt ? Buffer.concat([alt.daten, neu]) : neu);
    },
    mkdirSync(p, opts) {
      if (rel(p) === null && path.resolve(String(p)) !== basis) return fs.mkdirSync(p, opts);
      // Datenordner und Wurzel: nichts auf der Platte anlegen
      return undefined;
    },
    chmodSync(p, mode) {
      if (rel(p) === null) return fs.chmodSync(p, mode);
      return undefined;
    },
    statSync(p, opts) {
      const r = rel(p);
      if (r === null) return fs.statSync(p, opts);
      kehre();
      const e = dateien.get(r);
      if (e) {
        return { size: e.daten.length, mtimeMs: e.mtimeMs, mtime: new Date(e.mtimeMs), isFile: () => true, isDirectory: () => false };
      }
      if (istOrdnerRel(r)) return { size: 0, mtimeMs: 0, mtime: new Date(0), isFile: () => false, isDirectory: () => true };
      if (opts && opts.throwIfNoEntry === false) return undefined;
      throw fehler("ENOENT", String(p));
    },
    readdirSync(p, opts) {
      const abs = path.resolve(String(p));
      const mitTypen = Boolean(opts && opts.withFileTypes);
      const r = rel(abs);
      kehre();
      if (r === null && abs !== basis) return fs.readdirSync(p, opts);
      const namen = new Map(); // name -> istOrdner
      if (abs === basis) {
        // echte Programmablagen sichtbar, Datenbereich nur aus der Ablage (Altbestand bleibt unsichtbar)
        let echt = [];
        try { echt = fs.readdirSync(basis, { withFileTypes: true }); } catch { echt = []; }
        for (const d of echt) if (rel(path.join(basis, d.name)) === null) namen.set(d.name, d.isDirectory());
        for (const k of dateien.keys()) {
          const erst = k.split("/")[0];
          namen.set(erst, k.includes("/"));
        }
      } else {
        if (!istOrdnerRel(r)) throw fehler("ENOENT", String(p));
        const pre = r + "/";
        for (const k of dateien.keys()) {
          if (!k.startsWith(pre)) continue;
          const rest = k.slice(pre.length).split("/");
          namen.set(rest[0], rest.length > 1);
        }
      }
      const liste = [...namen].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      return mitTypen ? liste.map(([n, d]) => new Eintrag(n, d)) : liste.map(([n]) => n);
    },
    rmSync(p, opts) {
      const r = rel(p);
      if (r === null) {
        if (path.resolve(String(p)) === basis) { ablage.leeren(); return undefined; }
        return fs.rmSync(p, opts);
      }
      if (dateien.has(r)) { entferne(r); return undefined; }
      if (istOrdnerRel(r)) {
        const pre = r + "/";
        for (const k of [...dateien.keys()]) if (k.startsWith(pre)) entferne(k);
        return undefined;
      }
      if (opts && opts.force) return undefined;
      throw fehler("ENOENT", String(p));
    },
    unlinkSync(p) {
      const r = rel(p);
      if (r === null) return fs.unlinkSync(p);
      if (!dateien.has(r)) throw fehler("ENOENT", String(p));
      entferne(r);
      return undefined;
    },
  };
  // uebrige fs-Funktionen (realpathSync, openSync, fstatSync, closeSync, constants ...) unveraendert
  // Uebrige fs-Funktionen laufen nur fuer Pfade ausserhalb der Datenbereiche auf das echte Dateisystem (Anhaenge,
  // Konfiguration, Dateideskriptoren, Konstanten). Nennt ein Argument einen Datenpfad, den die Ablage nicht selbst
  // kennt (copyFileSync, renameSync, createWriteStream, fs.promises ...), lehnt sie ab statt auf die Platte zu schreiben.
  const istDaten = (a) => {
    const p = typeof a === "string" ? a : a instanceof URL && a.protocol === "file:" ? url.fileURLToPath(a) : Buffer.isBuffer(a) ? a.toString() : null;
    return p !== null && rel(p) !== null;
  };
  const bewacht = (quelle, name, v) => function (...args) {
    if (args.some(istDaten)) throw fehler("ENOTSUP", "nurArbeitsspeicher: fs." + String(name) + " auf Datenpfad " + String(args.find(istDaten)));
    return v.apply(quelle, args);
  };
  const huelle = (quelle) => {
    const gebunden = new Map(); // bewachte fs-Funktionen nur einmal erzeugen
    return (name) => {
      const v = quelle[name];
      if (typeof v !== "function") return v;
      if (!gebunden.has(name)) gebunden.set(name, bewacht(quelle, name, v));
      return gebunden.get(name);
    };
  };
  const ausFs = huelle(fs);
  const ausPromises = huelle(fs.promises);
  const promises = new Proxy({}, { get: (_z, name) => ausPromises(name) });
  return new Proxy(ablage, {
    get(ziel, name) {
      if (name in ziel) return ziel[name];
      if (name === "promises") return promises;
      return ausFs(name);
    },
  });
}

/**
 * Review W3: fluechtige Ordner toter Prozesse (nach SIGKILL/Absturz) desselben Benutzers wegraeumen. muster: Name mit der PID
 * als erster Gruppe; marke: nur Ordner, in denen diese Datei liegt.
 */
export function raeumeVerwaiste(wurzelPfad, muster, marke = null) {
  let namen = [];
  try { namen = fs.readdirSync(wurzelPfad); } catch { return; }
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  for (const n of namen) {
    const m = muster.exec(n);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === process.pid) continue;
    const p = path.join(wurzelPfad, n);
    try {
      const st = fs.lstatSync(p);
      if (!st.isDirectory() || (uid !== null && st.uid !== uid) || (marke && !fs.existsSync(path.join(p, marke)))) continue;
      try { process.kill(pid, 0); continue; } catch (e) { if (e && e.code === "EPERM") continue; } // lebt noch
      fs.rmSync(p, { recursive: true, force: true });
    } catch { /* best effort */ }
  }
}

/**
 * Privater fluechtiger Ordner fuer Dateien, die Fremdprogramme oder das Modell per Pfad lesen.
 * @param {{wurzel?: string, fristMs: number, now?: () => number}} o
 */
export function erzeugeFluechtig({ wurzel, fristMs, now = () => Date.now() }) {
  let ordner = null;
  let letzteKehre = -Infinity;
  const angelegt = new Set(); // alle angelegten Ordner dieser Instanz (beim Prozessende geraeumt)
  let exitHaken = false;
  /** @type {Map<string, number>} Datei -> zuletzt angelegt/genutzt (deps.now) */
  const zeiten = new Map();
  const basisWurzel = () => {
    if (typeof wurzel === "string" && wurzel.length > 0) return wurzel;
    try {
      if (fs.statSync("/dev/shm").isDirectory()) return "/dev/shm";
    } catch { /* kein tmpfs */ }
    return os.tmpdir();
  };
  function holeOrdner() {
    if (ordner && fs.existsSync(ordner)) return ordner;
    const wurzelPfad = basisWurzel();
    raeumeVerwaiste(wurzelPfad, /^gx-webfetch-fl-(\d+)-[A-Za-z0-9]{6}$/);
    ordner = fs.mkdtempSync(path.join(wurzelPfad, "gx-webfetch-fl-" + process.pid + "-"));
    try { fs.chmodSync(ordner, 0o700); } catch { /* mkdtemp legt 0700 an */ }
    angelegt.add(ordner);
    if (!exitHaken) {
      // ein Haken je Instanz (Wiederanlage nach Loeschen von aussen haengt keinen weiteren an)
      exitHaken = true;
      process.once("exit", () => { for (const o of angelegt) { try { fs.rmSync(o, { recursive: true, force: true }); } catch { /* best effort */ } } });
    }
    return ordner;
  }
  const f = {
    ordner: holeOrdner,
    /** Pfad fuer eine neue Datei (Unterordner werden nicht-rekursiv angelegt) und merkt sie fuer die Frist. */
    pfad(...teile) {
      const o = holeOrdner();
      let p = o;
      for (let i = 0; i < teile.length - 1; i++) {
        p = path.join(p, teile[i]);
        try { fs.mkdirSync(p, { mode: 0o700 }); } catch { /* existiert */ }
      }
      p = path.join(p, teile[teile.length - 1]);
      zeiten.set(p, now());
      return p;
    },
    merke(p) { zeiten.set(p, now()); },
    /** eigener privater Unterordner (fuer mkdtemp der Extraktion/OCR) */
    unterordner(praefix) {
      return fs.mkdtempSync(path.join(holeOrdner(), praefix));
    },
    kehre(erzwingen = false) {
      const t = now();
      if (!erzwingen && t - letzteKehre < 1000 && t >= letzteKehre) return;
      letzteKehre = t;
      for (const [p, z] of [...zeiten]) {
        if (z < t - fristMs) {
          try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best effort */ }
          zeiten.delete(p);
        }
        // Pfade, deren Datei (noch) fehlt, bleiben bis zur Frist gemerkt: ein laufender Render schreibt sie spaeter (Review W1)
      }
    },
    entferne(p) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best effort */ }
      zeiten.delete(p);
    },
  };
  return f;
}

const PROZESS_ABLAGEN = (globalThis[Symbol.for("gx-webfetch.arbeitsspeicher")] ??= new Map());
export function prozessAblage(wurzel, bau) {
  const k = path.resolve(wurzel);
  let a = PROZESS_ABLAGEN.get(k);
  if (!a) {
    a = bau();
    PROZESS_ABLAGEN.set(k, a);
  }
  return a;
}
