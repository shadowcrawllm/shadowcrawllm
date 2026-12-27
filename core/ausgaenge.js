import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const LISTE_MAX_ALTER_MS = 24 * 3600 * 1000;
export const BINDUNG_MS = 30 * 60 * 1000;
export const SPERRE_MS = 15 * 60 * 1000;
export const MULLVAD_RELAYS = "https://api.mullvad.net/www/relays/wireguard/";

export function ausgangsAblage() {
  const env = process.env.GX_WEBFETCH_AUSGAENGE;
  return typeof env === "string" && env.trim() ? path.resolve(env.trim()) : path.join(os.homedir(), ".local", "share", "shadowcrawllm", "ausgaenge.json");
}

const imInnennetz = (ip) => {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  return (a === 10 && b === 124) || ip === "10.64.0.1";
};

/** Station gueltig: socks5://<IPv4 in 10.124.0.0/16 oder 10.64.0.1>:<1..65535>, Land zwei Buchstaben, Name vorhanden. */
export function pruefeAusgang(a) {
  if (!a || typeof a !== "object" || typeof a.name !== "string" || !a.name || typeof a.proxy !== "string") return false;
  if (typeof a.land !== "string" || !/^[A-Z]{2}$/.test(a.land)) return false;
  const m = /^socks5:\/\/(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(a.proxy);
  if (!m || !imInnennetz(m[1])) return false;
  const port = Number(m[2]);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** Aus Mullvads oeffentlicher Relay-Liste die aktiven SOCKS5-Stationen; aufloesen(name) -> IPv4 (DNS im Tunnel). */
export async function ausgaengeAusMullvad(relays, aufloesen, gleichzeitig = 32) {
  const kandidaten = (Array.isArray(relays) ? relays : []).filter((r) => r && r.active === true && typeof r.socks_name === "string" && r.socks_name);
  const ips = new Array(kandidaten.length).fill(null);
  let naechster = 0;
  const arbeiter = async () => {
    for (let i = naechster++; i < kandidaten.length; i = naechster++) {
      try { ips[i] = await aufloesen(kandidaten[i].socks_name); } catch { ips[i] = null; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(gleichzeitig, kandidaten.length)) }, arbeiter));
  const aus = [];
  for (let i = 0; i < kandidaten.length; i++) {
    const r = kandidaten[i];
    const ip = ips[i];
    const a = {
      name: String(r.hostname || r.socks_name),
      land: String(r.country_code || "").toUpperCase(),
      stadt: typeof r.city_name === "string" ? r.city_name : null,
      proxy: "socks5://" + String(ip) + ":" + String(Number.isInteger(r.socks_port) ? r.socks_port : 1080),
    };
    if (pruefeAusgang(a)) aus.push(a);
  }
  return aus;
}

/** Liste lesen -> {stand, ausgaenge} (nur gueltige Eintraege); fehlt/kaputt -> {stand: null, ausgaenge: []}. */
export function ladeAusgaenge(datei = ausgangsAblage()) {
  try {
    const j = JSON.parse(fs.readFileSync(datei, "utf8"));
    return { stand: typeof j.stand === "string" ? j.stand : null, ausgaenge: (Array.isArray(j.ausgaenge) ? j.ausgaenge : []).filter(pruefeAusgang) };
  } catch { return { stand: null, ausgaenge: [] }; }
}

/** Liste atomar schreiben (Ordner 0700, Datei 0600); nur gueltige Eintraege. */
export function speichereAusgaenge(datei, liste, jetzt = Date.now()) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = datei + ".neu-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify({ stand: new Date(jetzt).toISOString(), ausgaenge: (liste || []).filter(pruefeAusgang) }), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const hostSchluessel = (host) => String(host || "").toLowerCase().replace(/^www\./, "");

/**
 * Wahl: Ausgang fest je Zielhost fuer BINDUNG_MS; modus "gleich" nur im Land `land`, "alle" alle; zufaellig unter
 * den nicht gesperrten. meldeAusfall sperrt fuer SPERRE_MS und loest die Bindungen an diesen Ausgang.
 */
export function erzeugeWahl({ liste = [], jetzt = () => Date.now(), zufall = Math.random } = {}) {
  let ausgaenge = liste.filter(pruefeAusgang);
  const bindung = new Map(); // host -> {a, bis}
  const sperre = new Map(); // name -> bis
  const gesperrt = (a) => (sperre.get(a.name) || 0) > jetzt();
  return {
    setzeListe(neu) { ausgaenge = (neu || []).filter(pruefeAusgang); bindung.clear(); },
    anzahl() { return ausgaenge.length; },
    waehle(host, { land = null, modus = "gleich", ohne = null } = {}) {
      const h = hostSchluessel(host);
      // sperrStationen (21.12.): ohne = Namen schon versuchter Stationen; dann nie die bisherige Bindung, neu gebunden.
      const frei = (a) => !(ohne instanceof Set && ohne.has(a.name));
      // Review M21 N7: abgelaufene Bindungen nicht ewig im Speicher halten (sonst Liste aller besuchten Hosts).
      if (bindung.size > 256) for (const [k, v] of bindung) if (v.bis <= jetzt()) bindung.delete(k);
      const passt = (a) => !gesperrt(a) && frei(a) && (modus === "alle" || (land && a.land === String(land).toUpperCase()));
      const alt = bindung.get(h);
      if (alt && alt.bis > jetzt() && passt(alt.a) && ausgaenge.includes(alt.a)) return alt.a;
      const kandidaten = ausgaenge.filter(passt);
      if (!kandidaten.length) { bindung.delete(h); return null; }
      const a = kandidaten[Math.min(kandidaten.length - 1, Math.floor(zufall() * kandidaten.length))];
      bindung.set(h, { a, bis: jetzt() + BINDUNG_MS });
      return a;
    },
    meldeAusfall(a) {
      if (!a || typeof a.name !== "string") return;
      sperre.set(a.name, jetzt() + SPERRE_MS);
      for (const [h, b] of bindung) if (b.a.name === a.name) bindung.delete(h);
    },
  };
}

/** Proxy-Fehler (Station nicht erreichbar) - nur dann wird ueber einen anderen Ausgang wiederholt. */
export function istProxyFehler(e) {
  return /proxy|socks/i.test(String((e && e.message) || e || ""));
}

/** Station per TCP erreichbar? (nach einem Abruffehler: unterscheidet tote Station von langsamem Ziel) -> boolean. */
export function stationErreichbar(proxy, ms = 1500) {
  const m = /^socks5:\/\/([\d.]+):(\d+)$/.exec(String(proxy || ""));
  if (!m || !imInnennetz(m[1])) return Promise.resolve(false);
  return new Promise((ok) => {
    const s = net.connect({ host: m[1], port: Number(m[2]) });
    const fertig = (v) => { s.destroy(); ok(v); };
    s.setTimeout(ms, () => fertig(false));
    s.once("connect", () => fertig(true));
    s.once("error", () => fertig(false));
  });
}
