import { execFile } from "node:child_process";
import fs from "node:fs";

export const EGRESS_CACHE_MS = 60000;
export const EGRESS_FEHLER_CACHE_MS = 5000;
export const ZEITLIMIT_MS = 10000;
export const WIEDERHOLUNG_MS = 400;
const KANDIDATEN = ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/usr/sbin/tailscale"];

/**
 * Status-JSON von `tailscale status --json` -> {tunnel, exit, grund?}. Tunnel steht, wenn das Backend laeuft und ein
 * Exit-Knoten gesetzt und online ist; exit ist dessen Name (erstes Label von DNSName, sonst HostName) oder null.
 */
export function egressAusStatus(st) {
  if (!st || typeof st !== "object") return { tunnel: false, exit: null, grund: "kein Status" };
  if (st.BackendState !== "Running") return { tunnel: false, exit: null, grund: "tailscale nicht verbunden" };
  const es = st.ExitNodeStatus;
  if (!es || typeof es !== "object" || es.Online !== true) return { tunnel: false, exit: null, grund: "kein Exit-Knoten aktiv" };
  const peers = st.Peer && typeof st.Peer === "object" ? Object.values(st.Peer) : [];
  const knoten = peers.find((p) => p && p.ExitNode === true && (es.ID === undefined || p.ID === es.ID));
  if (!knoten || knoten.Online === false) return { tunnel: false, exit: null, grund: "Exit-Knoten nicht online" };
  const name = String(knoten.DNSName || "").split(".")[0] || String(knoten.HostName || "");
  return { tunnel: true, exit: name || null };
}

/** Fehler von execFile -> kurzer, lesbarer Grund (Zeitlimit, Signal, Exit-Code, Puffer) statt "Command failed". */
export function fehlerGrund(err) {
  if (!err) return "unbekannt";
  if (err.killed || err.signal === "SIGKILL") return "zeitlimit";
  if (err.signal) return "signal " + err.signal;
  if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return "ausgabe zu gross";
  if (typeof err.code === "number") return "exit " + err.code;
  if (typeof err.code === "string") return err.code.slice(0, 40);
  return String(err.message || err).split("\n")[0].slice(0, 80);
}

/** Standard-Statusquelle: `tailscale status --json` vom ersten vorhandenen Kandidaten (feste Pfade, nie PATH). */
export function holeStatus(kandidaten = KANDIDATEN, { zeitlimitMs = ZEITLIMIT_MS } = {}) {
  const bin = kandidaten.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  if (!bin) return Promise.resolve({ fehler: "tailscale nicht gefunden", endgueltig: true });
  return new Promise((resolve) => {
    execFile(bin, ["status", "--json"], { timeout: zeitlimitMs, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (err, out) => {
        if (err) return resolve({ fehler: "tailscale status: " + fehlerGrund(err) });
        try { resolve({ status: JSON.parse(String(out)) }); } catch { resolve({ fehler: "tailscale status: kein JSON" }); }
      });
  });
}

let zwischen = null; // {zeit, wert}
let laufend = null; // {status, p, start}: gemeinsame Pruefung gleichzeitiger Aufrufer
let quelle = holeStatus;
let pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Nur per Code (Preload der Suiten, Naegel): Statusquelle ersetzen, Zwischenspeicher leeren; liefert die vorige Quelle.
 * Bewusst ohne Umgebungsschalter - im Betrieb ruft niemand diese Funktion auf.
 */
export function statusQuelleSetzen(fn) {
  if (typeof fn !== "function") throw new TypeError("statusQuelleSetzen: Funktion erwartet");
  const alt = quelle;
  quelle = fn;
  zwischen = null;
  laufend = null;
  return alt;
}

/** Nur fuer Naegel: Wartefunktion zwischen den Versuchen ersetzen (ohne echte Pause testen); liefert die vorige. */
export function pauseSetzen(fn) {
  if (typeof fn !== "function") throw new TypeError("pauseSetzen: Funktion erwartet");
  const alt = pause;
  pause = fn;
  return alt;
}

/** Ein Versuch -> {wert, technisch}; technisch = Status voruebergehend nicht lesbar (Zeitlimit, Exit-Code, kaputtes JSON,
 * Ausnahme); ein fehlendes Programm (endgueltig) wird nicht wiederholt. */
async function einmal(status) {
  try {
    const r = await status();
    if (r && r.status) return { wert: egressAusStatus(r.status), technisch: false };
    return { wert: { tunnel: false, exit: null, grund: (r && r.fehler) || "kein Status" }, technisch: !(r && r.endgueltig === true) };
  } catch (e) {
    return { wert: { tunnel: false, exit: null, grund: "egress: " + String(e && e.message ? e.message : e).slice(0, 80) }, technisch: true };
  }
}

export async function standardEgress({ jetzt = Date.now(), status = quelle, maxAlterMs = EGRESS_CACHE_MS } = {}) {
  if (zwischen && jetzt - zwischen.zeit >= 0) {
    const grenze = Math.min(maxAlterMs, zwischen.wert.tunnel === true ? EGRESS_CACHE_MS : EGRESS_FEHLER_CACHE_MS);
    if (jetzt - zwischen.zeit < grenze) return zwischen.wert;
  }
  if (laufend && laufend.status === status && jetzt - laufend.start < maxAlterMs) return laufend.p;
  const p = (async () => {
    let r = await einmal(status);
    if (r.technisch) {
      await pause(WIEDERHOLUNG_MS);
      const r2 = await einmal(status);
      r = r2.technisch ? { wert: { ...r2.wert, grund: r2.wert.grund + " (2 Versuche)" } } : r2;
    }
    zwischen = { zeit: jetzt, wert: r.wert };
    return r.wert;
  })();
  laufend = { status, p, start: jetzt };
  try { return await p; } finally { if (laufend && laufend.p === p) laufend = null; }
}

/** Nur fuer Naegel: Zwischenspeicher leeren. */
export function egressVergessen() {
  zwischen = null;
  laufend = null;
}
