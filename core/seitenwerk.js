// gx-webfetch Erstcrawl 21.12.2026: Seitenwerk - Seitenverarbeitung des grossen Crawls in Worker-Threads.
// Gemessen (MDN, 300 Seiten): die Ereignisschleife war bei 60 bis 100 Seiten/s voll (Bereinigung der Haertung, Volltext,
// Verweise, Titel). Hier laufen genau dieselben Funktionen auf einem eigenen Thread; der Crawl wartet nur auf das Ergebnis.
// Kein Netz, keine Datei, kein Zustand zwischen zwei Seiten. ASCII-only.
//
// Hauptthread: erzeugeSeitenwerk() -> { seite(html, opts) -> Promise<Ergebnis|null>, ende() }.
// Ergebnis: { html (bereinigt, oder die Eingabe selbst), entfernt, urls, links?, titel?, voll?, koepfe? } - null, wenn
// das Werk nicht laeuft (Aufrufer rechnet dann selbst, gleiches Ergebnis).
import { Worker } from "node:worker_threads";

const WERK_LEERLAUF_MS = 30000; // danach enden die Threads (keine Last ohne Crawl)

export function seitenwerkProzess(n) {
  const k = Symbol.for("gx-webfetch.seitenwerk");
  if (!globalThis[k]) globalThis[k] = erzeugeSeitenwerk(n);
  return globalThis[k];
}

export function erzeugeSeitenwerk(n = 1) { // ein Thread reicht: ~4 ms je Seite, also ~250 Seiten/s ueber der Decke 96/s; jeder weitere kostet ~40 MB
  let threads = []; // {w, offen, bereit}
  let nr = 0;
  const warte = new Map(); // id -> {ok, t}
  let uhr = null;
  let kaputt = false;
  const stoppe = () => {
    for (const t of threads) t.w.terminate().catch(() => {});
    threads = [];
    for (const { ok } of warte.values()) ok(null);
    warte.clear();
  };
  const leerlauf = () => {
    if (uhr) clearTimeout(uhr);
    uhr = setTimeout(() => { uhr = null; if (warte.size === 0) stoppe(); else leerlauf(); }, WERK_LEERLAUF_MS);
    uhr.unref?.();
  };
  const starte = () => {
    if (kaputt || threads.length) return;
    for (let i = 0; i < n; i += 1) {
      let w;
      try { w = new Worker(new URL("./seitenwerk-kind.js", import.meta.url)); } catch { kaputt = true; return; }
      const t = { w, offen: 0, bereit: false };
      w.unref();
      w.on("message", (m) => {
        if (m && m.bereit) { t.bereit = true; return; }
        const e = warte.get(m.id);
        if (!e) return;
        warte.delete(m.id);
        t.offen -= 1;
        e.ok(m.fehler ? null : m);
      });
      // Ein Fehler des Threads beendet das Werk fuer diesen Prozess: offene Seiten rechnet der Aufrufer selbst
      const aus = () => { kaputt = true; stoppe(); };
      w.on("error", aus);
      w.on("exit", (c) => { if (c !== 0 && threads.includes(t)) aus(); });
      threads.push(t);
    }
  };
  return {
    vorwaermen() { starte(); leerlauf(); },
    /** html -> Ergebnis oder null (Werk aus/kaputt/noch nicht bereit: der Aufrufer rechnet selbst). */
    seite(html, opts = {}) {
      starte();
      leerlauf();
      const frei = threads.filter((t) => t.bereit);
      if (!frei.length) return Promise.resolve(null);
      const t = frei.reduce((a, b) => (b.offen < a.offen ? b : a));
      const id = (nr += 1);
      t.offen += 1;
      return new Promise((ok) => {
        warte.set(id, { ok });
        t.w.postMessage({ id, html, bereinigen: opts.bereinigen === true, extras: opts.extras || null });
      });
    },
    ende: stoppe,
    get laeuft() { return threads.some((t) => t.bereit); },
  };
}
