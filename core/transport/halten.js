// gx-webfetch M19.1: Verbindungen des Zieltransports ueber Aufrufe halten (Schalter verbindungenHaltenMs).
// Wie ein Browser: Verbindung und TLS-Sitzung bleiben kurz offen (kein Cookie-Jar), getrennt je VPN-Exit (Schluessel =
// Exit-Kennung aus standardExitKennung, nie das Land). Ein anderer Exit oder eine gescheiterte Tunnelpruefung schliessen
// sofort (auch bei laufenden Aufrufen: Datenschutz vor Tempo); die Ruhe-Uhr (ruheMs) laeuft erst, wenn kein Aufruf mehr
// laeuft (Korrekturrunde 1, K2). ruheMs <= 0 = nie halten.
import { execFile } from "node:child_process";
import fs from "node:fs";

/**
 * @param {{ruheMs:number, schliesse:(pool:Map)=>any, setTimeout?:Function, clearTimeout?:Function}} o
 * @returns {{pool:(exit:string)=>Map, freigeben:()=>void, tunnelFehler:()=>void, offen:()=>({exit:string,pool:Map}|null)}}
 */
export function erzeugeHalter({ ruheMs, schliesse, setTimeout: st = setTimeout, clearTimeout: ct = clearTimeout } = {}) {
  const halten = Number.isFinite(Number(ruheMs)) && Number(ruheMs) > 0;
  const zu = (p) => { try { const r = schliesse(p); if (r && typeof r.catch === "function") r.catch(() => {}); } catch {} };
  let akt = null; // { exit, pool, uhr, laufend }
  const einmal = []; // ruheMs <= 0: Maps der laufenden Aufrufe (jede wird beim Freigeben geschlossen)
  let verwaist = 0; // Aufrufe einer geschlossenen Map (Tunnelfehler, Exit-Wechsel), deren freigeben noch aussteht
  const uhrAus = () => { if (akt && akt.uhr) { ct(akt.uhr); akt.uhr = null; } };
  const weg = () => { if (!akt) return; uhrAus(); verwaist += akt.laufend; const p = akt.pool; akt = null; zu(p); };
  return {
    pool(exit) {
      if (!halten) { const m = new Map(); einmal.push(m); return m; }
      const e = String(exit ?? "-");
      if (akt && akt.exit !== e) weg();
      if (!akt) akt = { exit: e, pool: new Map(), uhr: null, laufend: 0 };
      uhrAus();
      akt.laufend += 1;
      return akt.pool;
    },
    freigeben() {
      if (!halten) { const m = einmal.shift(); if (m) zu(m); return; }
      // Welcher Aufruf freigibt, ist ohne Argument unbekannt: zuerst zaehlen die verwaisten (Ruhe erst, wenn wirklich
      // kein Aufruf mehr laeuft - lieber spaeter schliessen als einen laufenden Aufruf abschneiden).
      if (verwaist > 0) verwaist -= 1;
      else if (akt) akt.laufend = Math.max(0, akt.laufend - 1);
      if (!akt || akt.laufend > 0 || verwaist > 0) return; // ein anderer Aufruf laeuft noch: keine Ruhe
      uhrAus();
      const d = akt;
      d.uhr = st(() => { if (akt === d && d.laufend === 0) { akt = null; zu(d.pool); } }, Number(ruheMs));
      if (d.uhr && typeof d.uhr.unref === "function") d.uhr.unref();
    },
    tunnelFehler() {
      weg();
      while (einmal.length) zu(einmal.shift());
    },
    offen() { return akt ? { exit: akt.exit, pool: akt.pool } : null; },
  };
}

const TAILSCALE = ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/usr/sbin/tailscale"];
/**
 * Frische Exit-Kennung fuer gehaltene Verbindungen (K1): `tailscale status --json --peers=false` (lesend, ~5 ms, feste
 * Pfade, nie PATH). -> {ok, id} mit id = ExitNodeStatus.ID; ok nur bei BackendState Running und Exit online.
 * Fail-closed: jeder Fehler -> {ok: false, id: null, grund}.
 */
export function standardExitKennung({ kandidaten = TAILSCALE, zeitlimitMs = 3000 } = {}) {
  const bin = kandidaten.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  if (!bin) return Promise.resolve({ ok: false, id: null, grund: "tailscale nicht gefunden" });
  return new Promise((resolve) => {
    execFile(bin, ["status", "--json", "--peers=false"], { timeout: zeitlimitMs, killSignal: "SIGKILL", maxBuffer: 1024 * 1024, windowsHide: true }, (err, out) => {
      if (err) return resolve({ ok: false, id: null, grund: "tailscale status: " + String(err.code || err.signal || "fehler") });
      let st;
      try { st = JSON.parse(String(out)); } catch { return resolve({ ok: false, id: null, grund: "tailscale status: kein JSON" }); }
      const es = st && st.ExitNodeStatus;
      if (!st || st.BackendState !== "Running") return resolve({ ok: false, id: null, grund: "tailscale nicht verbunden" });
      if (!es || es.Online !== true || typeof es.ID !== "string" || !es.ID) return resolve({ ok: false, id: null, grund: "kein Exit-Knoten aktiv" });
      resolve({ ok: true, id: es.ID });
    });
  });
}
