import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pruefeAusgang } from "./ausgaenge.js";

/** Fest gepinnte Version (transport/package.json + package-lock.json). */
export const WREQ_VERSION = "3.3.0";
/** Impersonationsprofil (hoechstes Chrome-Profil von wreq-js 3.3.0); Desktop Linux, mobil Android. */
export const IMPERSONATION = "chrome_149";

export function transportAblage() {
  const env = process.env.GX_WEBFETCH_NODE;
  return typeof env === "string" && env.trim() ? path.resolve(env.trim()) : path.join(os.homedir(), ".local", "share", "shadowcrawllm", "node");
}

/**
 * wreq-js folgt den Proxy-Variablen der Umgebung (HTTP_PROXY/HTTPS_PROXY/ALL_PROXY, gemessen M9.2) und hat keinen
 * Schalter dagegen; ueber einen Proxy liefe der Abruf am DNS-Pin vorbei und ueber einen anderen Ausgang. Darum
 * verweigert der Chrome-Transport, solange eine davon gesetzt ist (Name der Variable oder null). Node (transport
 * "node") kennt diese Variablen nicht. Gross- und Kleinschreibung zaehlen beide (wreq-js folgt http_proxy und
 * all_proxy, gemessen). NO_PROXY/no_proxy hebt die Verweigerung bewusst NICHT auf (Korrektur 1, konservativ):
 * gemessen wirkt in wreq-js 3.3.0 NO_PROXY="*" nicht (der Abruf ging trotzdem an den Proxy), nur ein genau
 * passender Hostname; ob eine Liste jedes Ziel samt Weiterleitungszielen abdeckt, ist vorab nicht entscheidbar.
 */
export function proxyUmgebung(env = process.env) {
  for (const n of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) {
    if (typeof env[n] === "string" && env[n].trim()) return n;
  }
  return null;
}

const GELADEN = new Map(); // Ablage -> Modul (nur Erfolge; ein Fehlschlag wird beim naechsten Aufruf neu geprueft)

/**
 * wreq-js aus der Ablage laden (createRequire ueber den absoluten Pfad der Ablage). Wirft nie:
 * {ok:true, mod, ablage} oder {ok:false, grund:"transport-fehlt"|"transport-proxy", meldung}.
 */
export async function ladeTransport() {
  const ablage = transportAblage();
  const proxyFrei = (r) => {
    const n = r.ok ? proxyUmgebung() : null;
    return n ? { ok: false, grund: "transport-proxy", meldung: "Umgebung setzt " + n + " - wreq-js wuerde den DNS-Pin umgehen", ablage } : r;
  };
  if (GELADEN.has(ablage)) return proxyFrei({ ok: true, mod: GELADEN.get(ablage), ablage });
  const pkgPfad = path.join(ablage, "node_modules", "wreq-js", "package.json");
  const fehlt = (meldung) => ({ ok: false, grund: "transport-fehlt", meldung, ablage });
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPfad, "utf8"));
  } catch {
    return fehlt("wreq-js " + WREQ_VERSION + " nicht installiert in " + ablage + " (npm ci aus transport/, README)");
  }
  if (!pkg || pkg.version !== WREQ_VERSION) return fehlt("wreq-js " + String(pkg && pkg.version) + " statt " + WREQ_VERSION + " in " + ablage);
  try {
    // createRequire ueber die Ablage (wie ladePlaywright in browser.js): ein import() mit berechnetem Ziel liesse sich
    // von einspielen nicht einfrieren. Geladen wird der CommonJS-Einstieg des Pakets (exports "require").
    const laden = createRequire(path.join(ablage, "package.json"));
    const mod = laden("wreq-js");
    if (typeof mod.fetch !== "function") return fehlt("wreq-js ohne fetch in " + ablage);
    GELADEN.set(ablage, mod);
    return proxyFrei({ ok: true, mod, ablage });
  } catch (e) {
    // z. B. Binaerpaket fuer diese Plattform fehlt (linux-arm64-gnu / linux-x64-gnu)
    return fehlt("wreq-js laedt nicht: " + String((e && e.message) || e).split("\n")[0]);
  }
}

/** Obergrenze neu angelegter Transporte je Pool (= je Rendern); darueber wird die Anfrage abgebrochen (Korrektur 3). */
export const POOL_MAX = 32;
const GESCHLOSSEN = new WeakSet(); // Pools nach schliessePool: keine neuen Transporte, keine neuen Abrufe
const ANGELEGT = new WeakMap(); // Pool -> Zahl der createTransport-Aufrufe
const LAUFEND = new WeakMap(); // Pool -> AbortController seiner Abrufe; schliessePool bricht sie ab (Nachtrag K3b)
const ERLEDIGEN = new WeakMap(); // Response -> Aufraeumen (aus LAUFEND austragen, Frist-Uhr stoppen) - M9.3 F3

/** Ist der Pool geschlossen (schliessePool lief)? */
export function poolGeschlossen(pool) {
  return Boolean(pool && typeof pool === "object" && GESCHLOSSEN.has(pool));
}

/**
 * Verbindungen wie Chrome (M9.2 Korrektur 2): mit init.pool (Map des Aufrufers) laeuft der Abruf ueber einen
 * wreq-Transport je Host, Pin und os (createTransport mit Profil und resolve), der seine Verbindung (h2 bzw.
 * keep-alive) fuer weitere Anfragen an denselben Host offen haelt; ein anderer Pin bekommt einen eigenen Transport.
 * Ohne Pool oder ohne createTransport (aelteres Paket) ein Einzelabruf wie bisher. schliessePool schliesst alle.
 * Korrektur 3: ein geschlossener Pool legt nichts mehr an (wirft); hoechstens POOL_MAX Transporte je Pool, danach wirft
 * der Abruf; ein fehlgeschlagener createTransport bleibt nicht im Pool (der naechste Abruf versucht es neu).
 */
function transportAusPool(mod, pool, host, liste, os, proxy = null) {
  if (GESCHLOSSEN.has(pool)) throw new Error("transport-pool geschlossen");
  // M21: der Ausgang (SOCKS5-Station) gehoert zum Schluessel - nie eine Verbindung eines Ausgangs fuer einen anderen.
  const schluessel = os + "|" + host + "|" + [...liste].sort().join(",") + "|" + (proxy || "-"); // Adressmenge, nicht Reihenfolge
  let t = pool.get(schluessel);
  if (!t) {
    const n = ANGELEGT.get(pool) || 0;
    if (n >= POOL_MAX) throw new Error("transport-pool voll (" + POOL_MAX + " Transporte je Rendern)");
    ANGELEGT.set(pool, n + 1);
    t = new Promise((ok) => ok(mod.createTransport({ browser: IMPERSONATION, os, ...(liste.length ? { resolve: { [host]: liste } } : {}), ...(proxy ? { proxy } : {}) })));
    pool.set(schluessel, t);
    t.catch(() => pool.delete(schluessel));
  }
  return t;
}

/**
 * M9.3 (Fund F3): der Aufrufer hat den Koerper von res gelesen (oder verworfen) - den Abruf aus LAUFEND austragen und
 * seine Frist-Uhr stoppen. Wirft nie; unbekannte Werte und wiederholte Aufrufe sind harmlos.
 */
export function abrufErledigt(res) {
  const f = res && typeof res === "object" ? ERLEDIGEN.get(res) : undefined;
  if (f) { ERLEDIGEN.delete(res); f(); }
}

/** Alle Transporte eines Pools schliessen und den Pool als geschlossen markieren (wirft nie). */
export async function schliessePool(pool) {
  if (!pool || typeof pool.values !== "function") return;
  GESCHLOSSEN.add(pool);
  for (const c of LAUFEND.get(pool) || []) c.abort(new Error("transport-pool geschlossen"));
  LAUFEND.delete(pool);
  const alle = [...pool.values()];
  pool.clear();
  await Promise.all(alle.map(async (z) => { try { const t = await z; if (t && typeof t.close === "function") await t.close(); } catch {} }));
}

/**
 * Ein Abruf ueber wreq-js. init: {method, body (Browser-Netz: POST-Daten), headers ([[name, wert], ...] in Sendereihenfolge), timeoutMs, adressen
 * (gepruefte IPs fuer den Pin; null = normale Aufloesung, z. B. dnsPin aus oder IP-Literal), mobil, pool}. Weiterleitungen
 * werden nie gefolgt. Liefert die Response von wreq-js (status, headers.get, body als ReadableStream, entpackt).
 * Die Frist gilt fuer den ganzen Austausch: wreq-js-timeout plus AbortSignal, das auch einen stockenden Koerper
 * abbricht.
 */
export async function chromeAbruf(mod, url, init = {}) {
  const u = new URL(String(url));
  // Zugangsdaten in der URL nie als Basic-Auth senden (wie abrufNode).
  if (u.username || u.password) throw new TypeError("URL mit Zugangsdaten nicht erlaubt");
  let host = u.hostname;
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  const liste = Array.isArray(init.adressen) ? init.adressen.filter((a) => typeof a === "string" && net.isIP(a)) : [];
  const resolve = liste.length && !net.isIP(host) ? { [host]: liste } : undefined;
  // M21: Ausgang ueber eine Mullvad-SOCKS5-Station (nur socks5 mit IP: DNS bleibt lokal im Tunnel mit Pin).
  // Nur Stationen in Mullvads Innennetz (pruefeAusgang) - ein anderer Proxy wuerde nie angenommen.
  // Review M21 N4: ein gesetzter, aber ungueltiger Proxy ist ein Fehler (kein stiller Weg ohne Station).
  if (init.proxy !== undefined && init.proxy !== null && !(typeof init.proxy === "string" && pruefeAusgang({ name: "x", land: "XX", proxy: init.proxy }))) {
    throw new TypeError("Proxy ausserhalb von Mullvads Innennetz abgelehnt");
  }
  const proxy = init.proxy || null;
  // Review M21 N3: ueber SOCKS5 nimmt wreq nur die erste gepinnte Adresse (kein Happy Eyeballs) - IPv4 zuerst.
  if (proxy && liste.length > 1) liste.sort((a, b) => (net.isIPv4(b) ? 1 : 0) - (net.isIPv4(a) ? 1 : 0));
  const ms = Number(init.timeoutMs);
  const ctl = new AbortController();
  let uhr = null;
  if (Number.isFinite(ms) && ms > 0) {
    uhr = setTimeout(() => ctl.abort(new Error("timeout nach " + ms + " ms")), ms);
    // M9.3 Korrektur 2: nicht unref - die Frist ist oft das Einzige, das einen stockenden Koerper beendet; unref'd endete
    // der Prozess vorher ("unsettled top-level await", KR6 in der Cloud). Jeder Abbruch (Pool zu, Frist) raeumt sie weg.
    ctl.signal.addEventListener("abort", () => clearTimeout(uhr), { once: true });
  }
  const os = init.mobil === true ? "android" : "linux";
  if (init.pool instanceof Map) {
    if (!LAUFEND.has(init.pool)) LAUFEND.set(init.pool, new Set());
    LAUFEND.get(init.pool).add(ctl);
  }
  const austragen = () => {
    if (uhr) clearTimeout(uhr);
    if (init.pool instanceof Map) LAUFEND.get(init.pool)?.delete(ctl);
  };
  try {
    if (init.pool && GESCHLOSSEN.has(init.pool)) throw new Error("transport-pool geschlossen");
    let transport = null;
    if (init.pool instanceof Map && typeof mod.createTransport === "function") {
      // Korrektur 1 M9.4 (Fund 3): im Abrufweg (poolVollEinzeln) bei vollem Pool ein Einzelabruf statt Fehler; das
      // Browser-Netz behaelt die Grenze.
      try { transport = await transportAusPool(mod, init.pool, host, resolve ? liste : [], os, proxy); }
      catch (e) { if (!(init.poolVollEinzeln === true && /transport-pool voll/.test(String(e && e.message)))) throw e; }
    }
    const res = await mod.fetch(u.toString(), {
      method: init.method || "GET",
      headers: Array.isArray(init.headers) ? init.headers : Object.entries(init.headers || {}),
      ...(transport ? { transport } : { browser: IMPERSONATION, os, ...(proxy ? { proxy } : {}) }),
      disableDefaultHeaders: true,
      redirect: "manual",
      ...(init.body !== undefined && init.body !== null ? { body: init.body } : {}),
      ...(resolve && !transport ? { resolve } : {}),
      ...(Number.isFinite(ms) && ms > 0 ? { timeout: ms } : {}),
      signal: ctl.signal,
    });
    if (res && typeof res === "object") ERLEDIGEN.set(res, austragen);
    return res;
  } catch (e) {
    austragen();
    throw e;
  }
}
