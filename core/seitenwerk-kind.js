// gx-webfetch Erstcrawl 21.12.2026: Worker-Thread des Seitenwerks (seitenwerk.js). Dieselben Funktionen wie im
// Hauptthread (Bereinigung der Haertung, Verweise, Titel, Volltext, Tabellenkoepfe), je Nachricht eine Seite.
// Kein Netz, keine Datei, kein Zustand zwischen zwei Seiten. ASCII-only.
import { parentPort } from "node:worker_threads";
import { bereinigeHtml } from "./fremdtext.js";
import { frageVolltext, tabellenKoepfe, htmlTitel, linksAusHtml } from "./index.js";

{
  parentPort.on("message", ({ id, html, bereinigen, extras }) => {
    try {
      const b = bereinigen ? bereinigeHtml(html) : { html, entfernt: 0, urls: [] };
      const h = b.html;
      const aus = { id, html: b.entfernt ? h : null, entfernt: b.entfernt, urls: b.urls };
      if (extras) {
        aus.links = linksAusHtml(h);
        aus.titel = htmlTitel(h);
        aus.voll = frageVolltext(h, extras);
        if (extras.breit) aus.koepfe = [...tabellenKoepfe(h)];
      }
      parentPort.postMessage(aus);
    } catch (e) {
      parentPort.postMessage({ id, fehler: String(e && e.message || e) });
    }
  });
  parentPort.postMessage({ bereit: true });
}

