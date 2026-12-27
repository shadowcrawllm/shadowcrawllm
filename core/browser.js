import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
// M9.1: UA aus dem gemeinsamen Kopfprofil (gx-common, direkt relativ zum Plugin; Aenderungsantrag M0 13.12.2026).
import { browserProfil, fuerHttp1, kopfzeilen, CHROME_HAUPTVERSION, ACCEPT_ENCODING } from "../common/kopfprofil.js";
import { abrufErledigt, chromeAbruf, ladeTransport, schliessePool } from "./transport.js";
import { raeumeVerwaiste } from "./ablage.js";
import { starteDurchleiter } from "./durchleiter.js";
import { paareErsetzen } from "../common/linear.js";

const PLAYWRIGHT_ORTE = [
  "/opt/openclaw/lib/node_modules/openclaw/package.json",
  "/opt/openclaw/lib/node_modules/package.json",
];
const STANDARD_TIMEOUT_MS = 30000;
const STANDARD_LEERLAUF_MS = 30000;
const HTML_KAPPE_ZEICHEN = 2 * 1024 * 1024;
const SCHRITT_MAX_MS = 10000;
// M17.2: Suchzeit einer klick-Aktion ab geladener Seite (opts.klickSuchMs, Konfiguration klickSuchMs); 10000 = altes
// Verhalten (Ablation). warteAuf behaelt SCHRITT_MAX_MS.
export const KLICK_SUCH_STANDARD_MS = 2000;
const TEXT_MAX = 500;
export const AKTIONEN_MAX = 20;
const TASTEN = new Set(["Enter", "Tab", "Escape", "PageDown", "PageUp", "End", "Home", "ArrowDown", "ArrowUp"]);
const GEBLOCKT_OHNE_BILD = new Set(["image", "media", "font"]);
// M9.1: Desktop- und Mobil-UA des Abrufpfads (CHROME_HAUPTVERSION). M9.4: der Browser nennt die Version seiner Shell;
// ein opts.userAgent gleich dem Abruf-UA (das Plugin reicht ihn als Standard durch) gilt darum nicht als Uebersteuerung.
const UA_ABRUF = browserProfil().userAgent;
export const UA_MOBIL = browserProfil({ mobil: true }).userAgent;
/** Challenge-Seiten von Bot-Schutzdiensten (geteilt mit index.js: Sperre benennen, nie umgehen). */
export const CHALLENGE_RE = /cf-chl|challenge-platform|Just a moment\.\.\.|Attention Required! \| Cloudflare|DataDome|px-captcha|_Incapsula_Resource/i;

const originVon = (u) => { try { return new URL(u).origin; } catch { return null; } };
// M7.1 Datensparmodus: bekannte Tracker-/Analyse-Hosts (Domain oder Subdomain) und Pfade.
export const TRACKER_HOSTS = [
  "google-analytics.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com", "googleadservices.com",
  "adservice.google.com", "facebook.net", "connect.facebook.net", "hotjar.com", "hotjar.io", "clarity.ms",
  "segment.io", "segment.com", "mixpanel.com", "amplitude.com", "scorecardresearch.com", "quantserve.com",
  "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "amazon-adsystem.com", "adnxs.com", "bat.bing.com",
  "analytics.tiktok.com", "px.ads.linkedin.com", "snap.licdn.com", "mc.yandex.ru", "nr-data.net",
  "static.cloudflareinsights.com", "etracker.com", "etracker.de", "wt-safetag.com", "webtrekk.net", "ioam.de",
  "matomo.cloud", "plausible.io", "chartbeat.com", "newrelic.com", "fullstory.com", "mouseflow.com",
];
const TRACKER_PFAD_RE = /\/(gtm\.js|gtag\/js|analytics\.js|ga\.js|matomo\.js|matomo\.php|piwik\.js|piwik\.php|fbevents\.js)$/i;
const basisDomain = (h) => String(h || "").toLowerCase().split(".").slice(-2).join(".");
const gleicheSite = (a, b) => { try { return basisDomain(new URL(a).hostname) === basisDomain(new URL(b).hostname); } catch { return false; } };
const OHNE_KOPF = new Set(["set-cookie", "content-encoding", "content-length", "transfer-encoding", "connection"]);
const DOK_KAPPE = 16 * 1024 * 1024;

/** Datensparmodus: Anfrage in Node ohne jeden Cookie-Jar, Antwort ohne Set-Cookie (nie gespeichert). */
async function holeOhneKekse(ziel, methode, koerper, kopf, restMs) {
  const k = { ...kopf };
  for (const n of ["host", "connection", "content-length"]) delete k[n];
  const res = await fetch(ziel, {
    method: methode,
    headers: k,
    body: methode === "GET" || methode === "HEAD" ? undefined : koerper ?? undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(Math.max(1, restMs)),
  });
  const puffer = Buffer.from(await res.arrayBuffer());
  if (puffer.length > DOK_KAPPE) throw new Error("antwort zu gross");
  const headers = {};
  res.headers.forEach((v, n) => { if (!OHNE_KOPF.has(n.toLowerCase())) headers[n] = v; });
  return { status: () => res.status, headers: () => headers, headersArray: () => [], body: puffer };
}

/** Koerper mit Kappe lesen (waehrend des Lesens; content-length ueber der Kappe bricht sofort ab). */
async function leseMitKappe(res, kappe) {
  const laenge = Number(res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : NaN);
  const weg = async () => { try { if (res.body && typeof res.body.cancel === "function") await res.body.cancel(); } catch {} };
  if (Number.isFinite(laenge) && laenge > kappe) { await weg(); throw new Error("antwort zu gross"); }
  if (!res.body || typeof res.body.getReader !== "function") {
    const b = Buffer.from(typeof res.arrayBuffer === "function" ? await res.arrayBuffer() : new ArrayBuffer(0));
    if (b.length > kappe) throw new Error("antwort zu gross");
    return b;
  }
  const leser = res.body.getReader();
  const teile = [];
  let summe = 0;
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    summe += value.byteLength;
    if (summe > kappe) { try { await leser.cancel(); } catch {} throw new Error("antwort zu gross"); }
    teile.push(Buffer.from(value));
  }
  return Buffer.concat(teile, summe);
}

const KOERPER_KOEPFE = new Set(["content-type", "content-length", "content-encoding", "content-language", "content-location"]);
/** Anfragekoepfe ohne die des Koerpers (nach einer Weiterleitung, die POST zu GET macht). */
function ohneKoerperKoepfe(kopf) {
  return Object.fromEntries(Object.entries(kopf || {}).filter(([n]) => !KOERPER_KOEPFE.has(n.toLowerCase())));
}

const NICHT_AN_DEN_TRANSPORT = new Set(["host", "connection", "content-length", "transfer-encoding", "keep-alive"]);

// ---------- M9.4: Anfragekoepfe in Chromes Form (browserGlaetten) ----------
// Reihenfolge nach dem Mitschnitt der Headless-Shell 158 (test/fixtures/m9/ist/chromium-direkt.json: Navigation,
// style, script, fetch) und der Formvorlage; Positionen von origin/content-type/cache-control wie Chrome sie sendet.
// Unbekannte Koepfe (z. B. eigene XHR-Koepfe der Seite, Zugangskoepfe) stehen hinter content-type.
const NAV_ORDNUNG = ["cache-control", "pragma", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform", "upgrade-insecure-requests",
  "origin", "content-type", "user-agent", "accept", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-user", "sec-fetch-dest",
  "referer", "accept-encoding", "accept-language", "cookie", "priority"];
const SUB_ORDNUNG = ["cache-control", "pragma", "sec-ch-ua-platform", "user-agent", "sec-ch-ua", "content-type", "sec-ch-ua-mobile",
  "accept", "origin", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest", "referer", "accept-encoding", "accept-language",
  "cookie", "priority"];

/** Kopfzeilen [[name, wert]] stabil in Chromes Reihenfolge (Navigation an sec-fetch-mode navigate erkannt). */
export function chromeOrdnung(zeilen) {
  const liste = Array.isArray(zeilen) ? zeilen : [];
  const nav = liste.some(([n, w]) => String(n).toLowerCase() === "sec-fetch-mode" && w === "navigate");
  const ord = nav ? NAV_ORDNUNG : SUB_ORDNUNG;
  const fremd = ord.indexOf("content-type") + 0.5;
  const rang = (n) => { const i = ord.indexOf(String(n).toLowerCase()); return i < 0 ? fremd : i; };
  return liste.map((z, i) => [z, i]).sort((a, b) => rang(a[0][0]) - rang(b[0][0]) || a[1] - b[1]).map(([z]) => z);
}

// sec-fetch-dest je Playwright-Ressourcentyp; cors-Modus fuer Typen, die Chrome immer im cors-Modus holt.
const ZIEL_ART = { stylesheet: "style", script: "script", image: "image", font: "font", media: "video", fetch: "empty", xhr: "empty",
  eventsource: "empty", manifest: "manifest", texttrack: "track", other: "empty" };
const CORS_ARTEN = new Set(["fetch", "xhr", "eventsource", "font", "manifest"]);
// priority (nur h2/h3): Dokument, style, script, fetch gemessen (Mitschnitt 158); Bild/Schrift/sonst nach Chromes
// Prioritaetsklassen (nicht gemessen).
const PRIORITAET = { stylesheet: "u=0", font: "u=0", script: "u=1", fetch: "u=1, i", xhr: "u=1, i", image: "u=2, i", media: "u=3, i" };
const VERWALTET = new Set(["user-agent", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform", "accept", "accept-language",
  "accept-encoding", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-user", "sec-fetch-dest", "upgrade-insecure-requests", "priority",
  "host", "connection", "content-length", "transfer-encoding", "keep-alive"]);

/** sec-fetch-site ueber Initiator und bisherige Weiterleitungskette (Fetch Metadata: der schlechteste Wert zaehlt). */
export function fetchSite(ziel, initiatoren) {
  let t;
  try { t = new URL(ziel); } catch { return "cross-site"; }
  let site = "same-origin";
  for (const i of initiatoren || []) {
    let u;
    try { u = new URL(i); } catch { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue; // about:blank, data: - erbt den Ursprung
    if (u.origin === t.origin) continue;
    if (u.protocol === t.protocol && basisDomain(u.hostname) === basisDomain(t.hostname)) site = "same-site";
    else return "cross-site";
  }
  return site;
}

/**
 * Koepfe einer Browseranfrage wie Chrome sie sendet (M9.4): UA und Client Hints der Shell-Version aus dem Profil (nie
 * HeadlessChrome), Accept der Navigation aus dem Profil, sonst Chromiums eigener Accept, sec-fetch-* aus Ressourcentyp,
 * Rahmen und Kette, Accept-Language des Profils, priority; referer/origin/content-type/cookie und eigene Koepfe der
 * Seite aus req.headers(). k: {land, mobil, version, userAgent, uaEigen, acceptLanguage, seite(), nutzerZiele, kodierung}.
 */
export function browserKopf(req, ziel, kette, k) {
  const roh = req.headers();
  const typ = req.resourceType();
  const nav = req.isNavigationRequest();
  let rahmen = null;
  try { rahmen = req.frame(); } catch {}
  const seite = k.seite();
  const haupt = nav && (!seite || !rahmen || rahmen === seite.mainFrame());
  // Korrektur 1 (Fund 5): oberstes Dokument (auch eines Popups) ist dest document, nur ein Rahmen iframe.
  let oben = haupt;
  try { oben = haupt || (nav && Boolean(rahmen) && !rahmen.parentFrame()); } catch {}
  const profil = kopfzeilen("navigation", { land: k.land, mobil: k.mobil, version: k.version, marke: k.marke || null });
  const pw = (n) => (profil.find(([x]) => x === n) || [])[1];
  const z = [];
  if (!k.uaEigen) z.push(["sec-ch-ua", pw("sec-ch-ua")], ["sec-ch-ua-mobile", pw("sec-ch-ua-mobile")], ["sec-ch-ua-platform", pw("sec-ch-ua-platform")]);
  z.push(["user-agent", k.userAgent]);
  if (nav) z.push(["upgrade-insecure-requests", "1"]);
  z.push(["accept", nav ? pw("accept") : typeof roh.accept === "string" && roh.accept ? roh.accept : "*/*"]);
  let site;
  let user = false;
  // Adresszeile bzw. deren Weiterleitung; die per Meta-Refresh nachgeholte Weiterleitung traegt einen Referer - dann wie
  // Chrome bei einer Navigation der Seite nach Referer bzw. Seite (cross-site/same-origin), nie none mit Referer (Fund 4).
  if (haupt && k.nutzerZiele.has(req.url()) && typeof roh.referer !== "string") { site = "none"; user = true; }
  else {
    let initiator = null;
    try { initiator = nav ? (rahmen && rahmen.parentFrame() ? rahmen.parentFrame().url() : seite ? seite.url() : null) : rahmen ? rahmen.url() : seite ? seite.url() : null; } catch {}
    site = fetchSite(ziel, [initiator, ...(kette || [])].filter(Boolean));
    user = haupt;
  }
  const modus = nav ? "navigate" : CORS_ARTEN.has(typ) || (typeof roh.origin === "string" && req.method() === "GET") ? "cors" : "no-cors";
  z.push(["sec-fetch-site", site], ["sec-fetch-mode", modus]);
  if (user) z.push(["sec-fetch-user", "?1"]);
  z.push(["sec-fetch-dest", nav ? (oben ? "document" : "iframe") : ZIEL_ART[typ] || "empty"]);
  for (const [n, w] of Object.entries(roh)) if (!VERWALTET.has(n.toLowerCase()) && typeof w === "string") z.push([n.toLowerCase(), w]);
  if (k.kodierung) z.push(["accept-encoding", ACCEPT_ENCODING]);
  z.push(["accept-language", k.acceptLanguage]);
  z.push(["priority", nav ? "u=0, i" : PRIORITAET[typ] || "u=4, i"]);
  return Object.fromEntries(chromeOrdnung(z));
}

/** Sprachliste ohne q-Werte: "sv-SE,sv;q=0.9" -> "sv-SE,sv". */
const ohneQ = (t) => String(t || "").split(",").map((x) => x.split(";")[0].trim()).filter(Boolean).join(",");
/** Schreibweise vereinheitlichen: "europe/berlin" lehnt der Browser ab, als TZ gesetzt fiele es auf UTC. */
const zonenName = (z) => { try { return new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone; } catch { return z; } };
/** CDP-Werte fuer Emulation.setUserAgentOverride: userAgentData/sec-ch-ua der Shell-Version ohne HeadlessChrome. */
export function uaUeberschreibung(bp, vollVersion, acceptLanguage, mobil) {
  const voll = /^\d+\.\d+\.\d+\.\d+$/.test(String(vollVersion)) && String(vollVersion).startsWith(bp.version + ".") ? String(vollVersion) : bp.version + ".0.0.0";
  return {
    userAgent: bp.userAgent,
    // Korrektur 1 (Fund 1): CDP setzt hieraus navigator.languages - ohne q-Werte ("sv-SE,sv"); der Kopf im Netz kommt
    // weiter mit q-Werten aus dem Profil (browserKopf).
    acceptLanguage: ohneQ(acceptLanguage),
    // navigator.platform ist bei Chrome und Brave unter Linux immer "Linux x86_64", auch auf ARM64. Die Architektur "x86" gilt
    // nur noch fuer die Headless-Shell und Brave ohne braveScharf; echtes Brave auf ARM64 nennt "arm" (22.12.2026, BRAVE_NATIV_FLAGS).
    platform: mobil ? "Linux armv81" : "Linux x86_64",
    userAgentMetadata: {
      brands: bp.marken.map((m) => ({ brand: m.brand, version: m.version })),
      fullVersionList: bp.marken.map((m) => ({ brand: m.brand, version: /^Not/.test(m.brand) ? m.version + ".0.0.0" : voll })),
      fullVersion: voll,
      platform: mobil ? "Android" : "Linux",
      platformVersion: mobil ? "10.0.0" : "",
      architecture: mobil ? "" : "x86",
      model: mobil ? "K" : "",
      mobile: mobil,
      bitness: mobil ? "" : "64",
      wow64: false,
      formFactors: [mobil ? "Mobile" : "Desktop"],
    },
  };
}

const WORKER_TIEFE = 3;
const WORKER_FRIST_MS = 5000;
/** Kanal = {send(methode, params), on(ereignis, f), kind(sessionId)}; ein Verteiler je Kanal reicht Kindnachrichten weiter. */
function alsKanal(k) {
  const kinder = new Map();
  k.on("Target.receivedMessageFromTarget", (e) => {
    const f = e && kinder.get(e.sessionId);
    if (!f) return;
    let m; try { m = JSON.parse(e.message); } catch { return; }
    f(m);
  });
  k.on("Target.detachedFromTarget", (e) => { if (e) kinder.delete(e.sessionId); });
  k.kind = (sessionId) => {
    let nr = 0;
    const offen = new Map();
    const hoerer = new Map();
    kinder.set(sessionId, (m) => {
      if (m && m.id && offen.has(m.id)) {
        const [ok, nein, t] = offen.get(m.id);
        offen.delete(m.id); clearTimeout(t);
        if (m.error) nein(new Error(String(m.error.message))); else ok(m.result);
      } else if (m && m.method) for (const f of hoerer.get(m.method) || []) { try { f(m.params); } catch {} }
    });
    return alsKanal({
      send: (method, params) => new Promise((ok, nein) => {
        const id = ++nr;
        const t = setTimeout(() => { if (offen.delete(id)) nein(new Error("frist")); }, WORKER_FRIST_MS);
        if (typeof t.unref === "function") t.unref();
        offen.set(id, [ok, nein, t]);
        Promise.resolve(k.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method, params: params || {} }) }))
          .catch((e) => { if (offen.delete(id)) { clearTimeout(t); nein(e); } });
      }),
      on: (ev, f) => { if (!hoerer.has(ev)) hoerer.set(ev, []); hoerer.get(ev).push(f); },
    });
  };
  return k;
}
const kanalAus = (cdp) => alsKanal({ send: (m, p) => cdp.send(m, p || {}), on: (ev, f) => cdp.on(ev, f) });
/** Profil setzen, bei einem Fehler ein zweites Mal; wirft, wenn auch das scheitert. */
async function setzeProfil(k, ua) {
  if (!ua) return;
  try { await k.send("Emulation.setUserAgentOverride", ua); } catch { await k.send("Emulation.setUserAgentOverride", ua); }
}
/** Jeder Worker unter diesem Kanal (und seine Kinder bis WORKER_TIEFE) bekommt holeUa() vor seinem ersten Skript. */
async function deckeWorker(kanal, holeUa, tiefe = 0) {
  kanal.on("Target.attachedToTarget", (e) => {
    if (!e || !e.sessionId) return;
    const k = kanal.kind(e.sessionId);
    (async () => {
      await setzeProfil(k, holeUa());
      if (tiefe < WORKER_TIEFE) await deckeWorker(k, holeUa, tiefe + 1);
      await k.send("Runtime.runIfWaitingForDebugger");
    })().catch(() => {}); // bleibt angehalten
  });
  await kanal.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: false });
}
// Shared Worker: das Profil des zuletzt gestarteten Renderns dieses Browsers (in der Praxis eines je Prozess).
const profilJeBrowser = new WeakMap();
// 27.12.2026 (M20.1 wieder aufgenommen): Playwright haengt sich selbst an jeden Shared Worker und gibt ihn sofort frei; gegen
// diese Freigabe kam die zweite Sitzung unten unter Last zu spaet (gemessen mit mess/abdruck/shared-last.mjs). Darum uebernimmt
// uebernimmSharedWorker Playwrights eigene Sitzung zum Worker: erst Profil, dann Freigabe, und die Sitzung bleibt bestehen
// (mit ihr endete auch die Ueberschreibung). Fehlen die Interna, gilt der alte Weg.
function uebernimmSharedWorker(b) {
  const ereignis = "Target.attachedToTarget";
  let ses, bisher;
  try {
    ses = b._connection.toImpl(b)._session;
    bisher = ses.listeners(ereignis);
    if (!bisher.length || typeof ses.createChildSession !== "function") return false;
  } catch { return false; }
  ses.removeAllListeners(ereignis);
  ses.on(ereignis, (e) => {
    if (e.targetInfo.type !== "shared_worker") { for (const f of bisher) f(e); return; }
    const k = ses.createChildSession(e.sessionId);
    (async () => {
      await setzeProfil(k, profilJeBrowser.get(b));
      await k.send("Runtime.runIfWaitingForDebugger");
    })().catch(() => { ses.send("Target.closeTarget", { targetId: e.targetInfo.targetId }).catch(() => {}); }); // nie ohne Profil weiter
  });
  return true;
}
export async function deckeSharedWorker(b) {
  if (uebernimmSharedWorker(b)) return;
  const bs = await b.newBrowserCDPSession();
  const wk = kanalAus(bs);
  const gesehen = new Set();
  bs.on("Target.attachedToTarget", (e) => {
    const t = (e && e.targetInfo) || {};
    if (t.type !== "shared_worker" || gesehen.has(t.targetId)) return;
    gesehen.add(t.targetId);
    (async () => {
      try {
        // Browser-Ebene haengt nur flach an (fuer uns nicht ansprechbar) - zweite, nicht-flache Sitzung zum selben Ziel.
        const a = await bs.send("Target.attachToTarget", { targetId: t.targetId, flatten: false });
        const k = wk.kind(a.sessionId);
        await setzeProfil(k, profilJeBrowser.get(b));
        await k.send("Runtime.runIfWaitingForDebugger");
      } catch { bs.send("Target.closeTarget", { targetId: t.targetId }).catch(() => {}); } // nie ohne Profil weiter
    })();
  });
  bs.on("Target.targetDestroyed", (e) => { if (e) gesehen.delete(e.targetId); });
  await bs.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "shared_worker", exclude: false }, { exclude: true }] });
}
/** M15: Worker jeder Seite des Kontexts (auch Popups) abdecken; liefert die Funktion fuer die erste Seite. Eigene
 *  CDP-Sitzung je Seite - glaetteJedeSeite (M9.4) sendet weiter nur seine Overrides. */
export function deckeJedeSeite(kontext, ueberschreibung) {
  const decke = async (s) => {
    if (!ueberschreibung) return;
    const cdp = await kontext.newCDPSession(s);
    await deckeWorker(kanalAus(cdp), () => ueberschreibung);
  };
  if (ueberschreibung) kontext.on("page", (s) => { decke(s).catch(() => { s.close().catch(() => {}); }); }); // Seite, deren Worker nicht abgedeckt sind
  return decke;
}

export function glaetteJedeSeite(kontext, ueberschreibung, kerne = 0) {
  // M13: feste Kernzahl je Seite (CDP Emulation.setHardwareConcurrencyOverride - nativ, kein Init-Skript-Getter).
  const k = Number.isInteger(kerne) && kerne > 0 ? kerne : 0;
  const glaette = async (s) => {
    if (!ueberschreibung && !k) return;
    const cdp = await kontext.newCDPSession(s);
    if (ueberschreibung) await cdp.send("Emulation.setUserAgentOverride", ueberschreibung);
    if (k) await cdp.send("Emulation.setHardwareConcurrencyOverride", { hardwareConcurrency: k });
  };
  if (ueberschreibung || k) kontext.on("page", (s) => { glaette(s).catch(() => {}); });
  return glaette;
}

/**
 * Abdruck 22.12.2026: sobald eine Route gesetzt ist, schaltet Playwright den Zwischenspeicher des Browsers ab - und Chrome
 * schickt dann mit jeder Anfrage "pragma: no-cache" und "cache-control: no-cache", als haette jemand hart neu geladen. Kein
 * gewoehnlicher erster Aufruf traegt das. Fuer diese Seite (auch ihre Rahmen und Worker, die spaeter dazukommen) bleibt der
 * Zwischenspeicher an; er lebt nur im fluechtigen Kontext. Die Route sieht weiter jede Netzanfrage der Seite. Greift auf Interna der
 * Steuerbibliothek zu (Version fest) - fehlen sie, bleibt es beim Bestand; Nagel test/abdruck-nativ.test.mjs.
 */
async function cacheAnlassen(page) {
  try {
    const nm = page._connection.toImpl(page).delegate._networkManager;
    const alt = nm._updateProtocolRequestInterceptionForSession;
    const an = (info) => info.session._sendMayFail("Network.setCacheDisabled", { cacheDisabled: false });
    nm._updateProtocolRequestInterceptionForSession = async (info, initial) => { await Promise.all([alt.call(nm, info, initial), an(info)]); };
    await nm._forEachSession(an);
  } catch {}
}

/**
 * Datensparmodus im eigenen Browser-Netz: Referer nur im eigenen Origin. Aus einer Anfrage laesst er sich nicht streichen (der
 * Browser setzt ihn beim Senden neu, 27.12.2026 gemessen); deshalb bekommt jedes Dokument "Referrer-Policy: same-origin", das gilt
 * auch fuer Weiterleitungen. Ein "no-referrer" der Seite bleibt.
 */
async function refererEigen(kontext, seite) {
  const setze = async (s) => {
    const cdp = await kontext.newCDPSession(s);
    cdp.on("Fetch.requestPaused", (e) => {
      const koepfe = e.responseHeaders || [];
      const alt = koepfe.find((h) => h.name.toLowerCase() === "referrer-policy");
      const neu = !e.responseStatusCode || (alt && alt.value.trim().toLowerCase() === "no-referrer") ? {}
        : { responseCode: e.responseStatusCode, responseHeaders: [...koepfe.filter((h) => h !== alt), { name: "Referrer-Policy", value: "same-origin" }] };
      cdp.send("Fetch.continueResponse", { requestId: e.requestId, ...neu }).catch(() => {});
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Response" }] });
  };
  await setze(seite);
  kontext.on("page", (s) => { setze(s).catch(() => {}); });
}

/**
 * M9.2 Korrektur 1: eine Browseranfrage ueber den Zieltransport. netz: {wreq} oder {attrappe} (Naegel), pinnen, mobil.
 * kopf: Objekt der Anfragekoepfe (der Aufrufer setzt cookie selbst). adressen: von pruefe gepruefte IPs (Pin).
 * -> {status, headers (ohne set-cookie, Entpack- und Laengenkoepfe), kekse: [Set-Cookie-Zeilen], body: Buffer}.
 */
async function holeUeberTransport(netz, ziel, methode, kopf, body, restMs, adressen) {
  const u = new URL(ziel);
  let zeilen = Object.entries(kopf).filter(([n]) => !NICHT_AN_DEN_TRANSPORT.has(n.toLowerCase()));
  if (netz.glaetten) zeilen = chromeOrdnung(zeilen); // M9.4: auch nachgetragene Kekse an Chromes Platz
  if (!zeilen.some(([n]) => n.toLowerCase() === "accept-encoding")) zeilen.push(["accept-encoding", "gzip, deflate, br, zstd"]);
  if (u.protocol === "http:") zeilen = fuerHttp1(zeilen, u.host);
  const pin = netz.pinnen && Array.isArray(adressen) && adressen.length ? adressen : null;
  const ms = Math.max(1, restMs);
  const daten = methode === "GET" || methode === "HEAD" ? undefined : body ?? undefined;
  const res = netz.attrappe
    ? await netz.attrappe(ziel, { method: methode, headers: zeilen, body: daten, redirect: "manual", timeout: ms,
      ...(pin ? { resolve: { [u.hostname.replace(/^\[|\]$/g, "")]: pin } } : {}) })
    : await chromeAbruf(netz.wreq, ziel, { method: methode, headers: zeilen, body: daten, timeoutMs: ms, adressen: pin, mobil: netz.mobil, pool: netz.pool, proxy: netz.proxy ? netz.proxy() : null });
  let puffer;
  try { puffer = await leseMitKappe(res, DOK_KAPPE); } finally { abrufErledigt(res); }
  const headers = {};
  if (res.headers && typeof res.headers.forEach === "function") {
    res.headers.forEach((v, n) => { if (!OHNE_KOPF.has(n.toLowerCase())) headers[n] = v; });
  }
  const h = res.headers;
  const kekse = h && typeof h.getSetCookie === "function" ? h.getSetCookie() : h && typeof h.get === "function" && h.get("set-cookie") ? [h.get("set-cookie")] : [];
  return { status: Number(res.status), headers, kekse, body: puffer };
}

const hostVon = (u) => u.hostname.replace(/^\[|\]$/g, "").toLowerCase();

/**
 * Korrektur 2: eine Set-Cookie-Zeile eines Zwischensprungs (den Chromium nicht sieht) als Playwright-Cookie fuer die
 * Antwortadresse url - immer host-only fuer genau diesen Host (ein Domain-Attribut wird nicht uebernommen, denn
 * addCookies prueft keine Public-Suffix-Liste; passt es nicht zum Host oder ist es ein einzelnes Label wie "com",
 * verwirft Chromium den Keks und wir auch). Secure (und __Secure-/__Host-) nur ueber https, SameSite=None nur mit
 * Secure, abgelaufene Kekse -> null.
 */
export function keksAusSetCookie(zeile, url) {
  const teile = String(zeile).split(";");
  const erstes = teile.shift();
  const i = erstes.indexOf("=");
  if (i <= 0) return null;
  const k = { name: erstes.slice(0, i).trim(), value: erstes.slice(i + 1).trim() };
  if (!k.name) return null;
  let domain = null;
  let pfad = null;
  let ablauf;
  for (const a of teile) {
    const j = a.indexOf("=");
    const n = (j < 0 ? a : a.slice(0, j)).trim().toLowerCase();
    const v = j < 0 ? "" : a.slice(j + 1).trim();
    if (n === "domain" && v) domain = v.replace(/^\./, "").toLowerCase();
    else if (n === "path" && v.startsWith("/")) pfad = v;
    else if (n === "max-age" && /^-?\d+$/.test(v)) ablauf = Date.now() / 1000 + Number(v);
    else if (n === "expires" && ablauf === undefined && Number.isFinite(Date.parse(v))) ablauf = Date.parse(v) / 1000;
    else if (n === "secure") k.secure = true;
    else if (n === "httponly") k.httpOnly = true;
    else if (n === "samesite") k.sameSite = /^strict$/i.test(v) ? "Strict" : /^none$/i.test(v) ? "None" : "Lax";
  }
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = hostVon(u);
  if (domain && !domainPasst(domain, host)) return null;
  if (k.secure && u.protocol !== "https:") return null;
  if (/^__(secure|host)-/i.test(k.name) && !k.secure) return null;
  if (/^__host-/i.test(k.name) && (domain || pfad !== "/")) return null; // __Host- verlangt ausdruecklich Path=/ (Chrome)
  if (k.sameSite === "None" && !k.secure) return null;
  if (ablauf !== undefined && ablauf <= Date.now() / 1000) return null;
  k.domain = host; // ohne Punkt: host-only
  k.path = pfad || u.pathname.slice(0, u.pathname.lastIndexOf("/")) || "/";
  if (ablauf !== undefined) k.expires = ablauf;
  return k;
}

/**
 * Passt das Domain-Attribut zum Host? Mehrlabelig und Host gleich oder darunter; bei einem IP-Host nur genau die IP
 * (Chrome: dann host-only; ein Suffix der IP ist keine Domain - M9.3, Fund F2).
 */
function domainPasst(domain, host) {
  if (net.isIP(host)) return domain.replace(/^\[|\]$/g, "") === host;
  return domain.includes(".") && (host === domain || host.endsWith("." + domain));
}

/**
 * Korrektur 3: loescht eine Set-Cookie-Zeile eines Zwischensprungs einen Keks (Max-Age<=0 oder Expires in der
 * Vergangenheit)? -> {name, pfad, domains, sameSite, secure} | null. Domains: der setzende Host (host-only) und, mit
 * gueltigem Domain-Attribut, dessen Domain-Keks (".domain").
 */
export function keksLoeschung(zeile, url) {
  const teile = String(zeile).split(";");
  const erstes = teile.shift();
  const i = erstes.indexOf("=");
  if (i <= 0) return null;
  const name = erstes.slice(0, i).trim();
  if (!name) return null;
  let domain = null;
  let pfad = null;
  let ablauf;
  let secure = false;
  let sameSite;
  for (const a of teile) {
    const j = a.indexOf("=");
    const n = (j < 0 ? a : a.slice(0, j)).trim().toLowerCase();
    const v = j < 0 ? "" : a.slice(j + 1).trim();
    if (n === "domain" && v) domain = v.replace(/^\./, "").toLowerCase();
    else if (n === "path" && v.startsWith("/")) pfad = v;
    else if (n === "max-age" && /^-?\d+$/.test(v)) ablauf = Date.now() / 1000 + Number(v);
    else if (n === "expires" && ablauf === undefined && Number.isFinite(Date.parse(v))) ablauf = Date.parse(v) / 1000;
    else if (n === "secure") secure = true;
    else if (n === "samesite") sameSite = /^strict$/i.test(v) ? "Strict" : /^none$/i.test(v) ? "None" : "Lax";
  }
  if (ablauf === undefined || ablauf > Date.now() / 1000) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = hostVon(u);
  if (secure && u.protocol !== "https:") return null;
  const domains = [host];
  const passt = Boolean(domain && domainPasst(domain, host));
  const domainKeks = passt && !net.isIP(host); // Domain = IP -> host-only (F2)
  if (domainKeks) domains.push("." + domain);
  // Nachtrag K3b: Zeilen, die Chrome verwirft, loeschen nichts (verworfen); Ziel ist genau ein Keks (domain): mit
  // gueltigem Domain-Attribut der Domain-Keks, sonst der host-only-Keks - gleichnamige Kekse sind verschiedene Kekse.
  let verworfen;
  if (domain && !passt) verworfen = "domain";
  else if (/^__(secure|host)-/i.test(name) && !secure) verworfen = "praefix";
  else if (/^__host-/i.test(name) && (domain || pfad !== "/")) verworfen = "praefix";
  else if (sameSite === "None" && !secure) verworfen = "samesite";
  return { name, pfad: pfad || u.pathname.slice(0, u.pathname.lastIndexOf("/")) || "/", domains, domain: domainKeks ? "." + domain : host,
    ...(verworfen ? { verworfen } : {}), sameSite, secure, https: u.protocol === "https:" };
}

/** Liegen alle beteiligten Adressen auf genau dem Host von ziel? (SameSite ohne PSL, konservativ) */
function alleAufHost(ziel, beteiligte) {
  let host;
  try { host = hostVon(new URL(ziel)); } catch { return false; }
  return beteiligte.every((b) => { try { return hostVon(new URL(b)) === host; } catch { return false; } });
}

/**
 * Set-Cookie-Zeilen eines Zwischensprungs fuer die Adresse url in den Kontext. sameSiteOk: alle Beteiligten auf dem
 * Host von url (Korrektur 3: sonst werden wie in Chrome nur SameSite=None-Kekse gesetzt - Lax, Strict und ohne
 * Angabe (Lax-Standard) cross-site nicht). Eine Loeschzeile (Max-Age=0, Expires vorbei) entfernt den Keks.
 * M9.3 (Fund F1): keksAusSetCookie legt auch Kekse aus Domain=-Zeilen (und renderOpts injiziert alle) host-only an.
 * Gibt es keinen Domain-Keks des Namens und Pfads, trifft eine Domain=-Loeschzeile darum den host-only-Keks des
 * setzenden Hosts (Abweichung von Chrome nur in Richtung weniger Kekse); gibt es ihn, nur ihn (K3b-K5).
 */
export async function merkeKekse(kontext, kekse, url, sameSiteOk) {
  for (const z of kekse) {
    const weg = keksLoeschung(z, url);
    if (weg) {
      if (weg.verworfen || (!sameSiteOk && weg.sameSite !== "None")) continue;
      let alle = [];
      try { alle = await kontext.cookies(); } catch {}
      const auf = (d) => alle.filter((c) => c.name === weg.name && (c.path || "/") === weg.pfad && String(c.domain).toLowerCase() === d);
      let ziele = auf(weg.domain);
      if (ziele.length === 0 && weg.domain !== weg.domains[0]) ziele = auf(weg.domains[0]);
      for (const c of ziele) {
        if (c.secure && !weg.https) continue; // http darf keinen Secure-Keks loeschen
        try { await kontext.clearCookies({ name: c.name, domain: c.domain, path: c.path }); } catch {}
      }
      continue;
    }
    const k = keksAusSetCookie(z, url);
    if (k && (sameSiteOk || k.sameSite === "None")) { try { await kontext.addCookies([k]); } catch {} }
  }
}

/** Gilt der Keks c (Playwright-Form; Domain mit Punkt = Domain-Keks, ohne = host-only) nach RFC 6265 fuer u? */
export function keksPasst(c, u) {
  const host = hostVon(u);
  const d = String(c.domain || "").toLowerCase();
  if (d.startsWith(".")) {
    const basis = d.slice(1);
    if (!basis.includes(".") || (host !== basis && !host.endsWith(d))) return false;
  } else if (host !== d) return false;
  const p = u.pathname || "/";
  const cp = c.path || "/";
  if (p !== cp && !(p.startsWith(cp) && (cp.endsWith("/") || p[cp.length] === "/"))) return false;
  if (c.secure && u.protocol !== "https:") return false;
  return !(Number.isFinite(c.expires) && c.expires > 0 && c.expires <= Date.now() / 1000);
}

/**
 * Cookie-Kopf fuer einen Zwischensprung ziel, den wir selbst verfolgen (Chromium kennt diese Adresse nicht): Kekse des
 * Kontexts, die nach keksPasst gelten. SameSite ohne Public-Suffix-Liste konservativ: Lax/Strict nur, wenn alle
 * Beteiligten (alle Ahnen-Rahmen, Seite, jeder Sprung der Kette) auf genau dem Host des Ziels liegen; sonst nur
 * SameSite=None.
 */
async function keksKopfFuerSprung(kontext, ziel, beteiligte) {
  const u = new URL(ziel);
  const gleich = alleAufHost(ziel, beteiligte);
  const passend = (await kontext.cookies())
    .filter((c) => keksPasst(c, u) && (gleich || c.sameSite === "None"))
    .sort((a, b) => (b.path || "/").length - (a.path || "/").length);
  return passend.map((c) => c.name + "=" + c.value).join("; ");
}

export function istTracker(u) {
  let x;
  try { x = new URL(u); } catch { return false; }
  const h = x.hostname.toLowerCase();
  if (TRACKER_HOSTS.some((d) => h === d || h.endsWith("." + d))) return "host";
  return TRACKER_PFAD_RE.test(x.pathname) ? "pfad" : false;
}

const msg = (e) => String(e && e.message ? e.message : e).slice(0, 300);

/** Prueft eine Aktionsliste nach SPEC M7 (vor jedem Abruf). -> {ok:true} | {ok:false, grund} */
export function pruefeAktionen(liste) {
  if (!Array.isArray(liste)) return { ok: false, grund: "aktionen muss eine Liste sein" };
  if (liste.length > AKTIONEN_MAX) return { ok: false, grund: "hoechstens 20 aktionen" };
  for (let i = 0; i < liste.length; i++) {
    const g = schrittFehler(liste[i]);
    if (g) return { ok: false, grund: `aktion ${i + 1} ungueltig: ${g}` };
  }
  return { ok: true };
}

const TYPEN = ["klick", "tippe", "scroll", "warte", "warteAuf", "taste"];
const istSelektor = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 500;
const ganz = (v, lo, hi) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

function schrittFehler(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return "kein Objekt";
  const typen = TYPEN.filter((t) => Object.prototype.hasOwnProperty.call(s, t));
  if (typen.length !== 1) return "genau einer von " + TYPEN.join(", ") + " erwartet";
  const typ = typen[0];
  const erlaubt = typ === "tippe" ? ["tippe", "text"] : [typ];
  const fremd = Object.keys(s).filter((k) => !erlaubt.includes(k));
  if (fremd.length) return "unbekanntes Feld " + fremd[0];
  const v = s[typ];
  switch (typ) {
    case "klick":
    case "warteAuf":
      return istSelektor(v) ? null : "CSS-Selektor erwartet";
    case "tippe":
      if (!istSelektor(v)) return "CSS-Selektor erwartet";
      return typeof s.text === "string" && s.text.length <= TEXT_MAX ? null : "text (bis 500 Zeichen) erwartet";
    case "scroll":
      return ganz(v, 1, 20) ? null : "scroll 1..20 erwartet";
    case "warte":
      return ganz(v, 0, 10000) ? null : "warte 0..10000 ms erwartet";
    case "taste":
      return TASTEN.has(v) ? null : "taste unbekannt";
  }
  return "unbekannt";
}

// ---------- Browser-Lebenszyklus: hoechstens ein Prozess je Startkonfiguration, Leerlauf schliesst ----------

const zusagen = new Map(); // Startschluessel -> Promise<Browser>
const laufende = new Map(); // gestartete, noch verbundene Browser -> PID des Hauptprozesses (browserPids)

// Playwright 1.63 hat browser.process() nicht mehr: der Hauptprozess ist das neue Kind dieses Node-Prozesses, das mit
// --remote-debugging-pipe laeuft (Playwrights Steuerkanal). Nur Linux (/proc); sonst null.
function kindPids() {
  const pids = new Set();
  try {
    for (const t of fs.readdirSync("/proc/self/task")) {
      let k = "";
      try { k = fs.readFileSync("/proc/self/task/" + t + "/children", "utf8"); } catch {}
      for (const p of k.trim().split(/\s+/).filter(Boolean)) pids.add(Number(p));
    }
  } catch {}
  return pids;
}
function neuerBrowserPid(vorher) {
  const vergeben = new Set(laufende.values());
  for (const p of kindPids()) {
    if (vorher.has(p) || vergeben.has(p)) continue;
    try { if (fs.readFileSync("/proc/" + p + "/cmdline", "utf8").split("\0").includes("--remote-debugging-pipe")) return p; } catch {}
  }
  return null;
}
let leerlaufTimer = null;
let aktiv = 0;

function ladePlaywright() {
  for (const ort of PLAYWRIGHT_ORTE) {
    try {
      return createRequire(ort)("playwright-core");
    } catch {}
  }
  throw new Error("playwright-core nicht gefunden");
}

// ---------- M16: Steuerbibliothek (browserSteuerung) und volles Chromium (shellArt) ----------
// patchright-core ist ein Playwright-Abkoemmling, der Runtime.enable nicht aufruft (Skripte in eigenen Ausfuehrungs-
// kontexten) - die Seite sieht die CDP-Steuerung nicht (Sonde Error.prepareStackTrace + console.log, auch im Worker).
// Ablage wie der Zieltransport (M9.2): eigenes Verzeichnis, npm ci aus steuerung/, Version fest; kein Rueckfall.
/** Fest, aus steuerung/package.json neben dieser Datei (die eigenstaendige Fassung bringt dort eine neuere mit); null ohne die Datei. */
export const STEUERUNG_VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("./steuerung/package.json", import.meta.url), "utf8")).dependencies["patchright-core"]; } catch { return null; }
})();
export function steuerungAblage() {
  const env = process.env.GX_WEBFETCH_STEUERUNG;
  return typeof env === "string" && env.trim() ? path.resolve(env.trim()) : path.join(os.homedir(), ".local", "share", "shadowcrawllm", "steuerung");
}
export function ladeSteuerung(art = "playwright") {
  if (art !== "patchright") {
    try { return { ok: true, mod: ladePlaywright(), art: "playwright", ablage: null }; }
    catch (e) { return { ok: false, grund: "steuerung-fehlt", meldung: msg(e), ablage: null }; }
  }
  const ablage = steuerungAblage();
  const pkgPfad = path.join(ablage, "node_modules", "patchright-core", "package.json");
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(pkgPfad, "utf8")); } catch {
    return { ok: false, grund: "steuerung-fehlt", meldung: "patchright-core " + STEUERUNG_VERSION + " nicht installiert in " + ablage + " (npm ci aus steuerung/, README)", ablage };
  }
  if (!pkg || pkg.version !== STEUERUNG_VERSION) {
    return { ok: false, grund: "steuerung-version", meldung: "patchright-core " + String(pkg && pkg.version) + " statt " + STEUERUNG_VERSION + " in " + ablage, ablage };
  }
  try {
    const mod = createRequire(path.join(ablage, "package.json"))("patchright-core");
    if (!mod || !mod.chromium || typeof mod.chromium.launch !== "function") throw new Error("kein chromium.launch");
    return { ok: true, mod, art: "patchright", ablage };
  } catch (e) {
    return { ok: false, grund: "steuerung-fehlt", meldung: "patchright-core in " + ablage + " nicht ladbar: " + msg(e).split("\n")[0], ablage };
  }
}
/** M16: volles Chromium - GX_WEBFETCH_CHROMIUM_VOLL (existierende Datei), sonst das neueste
 *  ~/.cache/ms-playwright/chromium-<rev>/chrome-linux*\/chrome (Revision numerisch); null, wenn keins da ist. */
export function findeChromiumVoll() {
  const env = process.env.GX_WEBFETCH_CHROMIUM_VOLL;
  try { if (env && fs.statSync(env).isFile()) return env; } catch {}
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  let eintraege = [];
  try { eintraege = fs.readdirSync(cache); } catch { return null; }
  const rev = (n) => Number((n.match(/^chromium-(\d+)$/) || [])[1] || -1);
  for (const n of eintraege.filter((x) => rev(x) >= 0).sort((a, b) => rev(b) - rev(a))) {
    let unter = [];
    try { unter = fs.readdirSync(path.join(cache, n)).filter((d) => d.startsWith("chrome-linux")).sort(); } catch { continue; }
    for (const d of unter) {
      const p = path.join(cache, n, d, "chrome");
      try { if (fs.statSync(p).isFile()) return p; } catch {}
    }
  }
  return null;
}

/** true, wenn ladePlaywright() playwright-core findet (dieselbe Suche; fuer die Skip-Bedingung der Naegel). */
export function playwrightVerfuegbar() {
  try { ladePlaywright(); return true; } catch { return false; }
}

/** Chromium: GX_WEBFETCH_CHROMIUM, sonst die neueste Headless-Shell, sonst volles Chromium. */
export function findeChromium() {
  const env = process.env.GX_WEBFETCH_CHROMIUM;
  if (env && fs.existsSync(env)) return env;
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  let eintraege = [];
  try { eintraege = fs.readdirSync(cache); } catch { return null; }
  const rev = (n) => Number((n.match(/-(\d+)$/) || [])[1] || 0);
  const suche = (praefix, unter) =>
    eintraege
      .filter((n) => n.startsWith(praefix))
      .sort((a, b) => rev(b) - rev(a))
      .flatMap((n) => {
        try {
          return fs.readdirSync(path.join(cache, n)).map((d) => path.join(cache, n, d, unter));
        } catch { return []; }
      })
      .find((p) => fs.existsSync(p));
  return suche("chromium_headless_shell-", "chrome-headless-shell") || suche("chromium-", "chrome") || null;
}

export const OHNE_TELEMETRIE = [
  "--disable-background-networking", // Variations, Safe-Browsing-Listen, Vorabrufe
  "--disable-component-update", // keine Komponenten-Downloads
  "--disable-breakpad", "--disable-crash-reporter", // kein Crash-Reporting
  "--disable-sync", "--metrics-recording-only", "--disable-domain-reliability",
  "--disable-client-side-phishing-detection", "--disable-default-apps", "--no-pings",
  "--no-default-browser-check", "--disable-field-trial-config", "--disable-search-engine-choice-screen",
  "--disable-features=OptimizationHints,OptimizationGuideModelDownloading,MediaRouter,Translate," +
    "AutofillServerCommunication,CertificateTransparencyComponentUpdater,InterestFeedContentSuggestions," +
    "CalculateNativeWinOcclusion,PrivacySandboxSettings4,DialMediaRouteProvider,CriticalClientHint",
];
// Review M7 (B1): der Browser selbst baut keine Verbindung auf. Alle Seitenanfragen holt route.fetch
// bzw. Node (nach pruefe); was route nicht sieht (Speculation-Rules-Prefetch/Prerender, WebSocket,
// SharedWorker, WebRTC-UDP), laeuft in einen toten Proxy.
const TOTER_PROXY = ["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"];
export const START_FLAGS = ["--disable-dev-shm-usage", "--disable-gpu", "--no-first-run", "--disable-extensions", ...OHNE_TELEMETRIE, ...TOTER_PROXY];
// M9.4 (browserGlaetten): navigator.webdriver false ueber Chromes eigenen Schalter - kein Init-Skript-Getter, der sich
// an Function.prototype.toString verriete. Eigener Browserprozess je Schalterstand (Startschluessel).
export const GLAETTEN_FLAGS = ["--disable-blink-features=AutomationControlled"];

export const GPU_NAME = "NVIDIA GeForce RTX 3060/PCIe/SSE2";
export const GPU_FLAGS = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=gl-egl", "--enable-unsafe-swiftshader"];
export function gpuAblage() {
  const env = process.env.GX_WEBFETCH_GPU;
  return typeof env === "string" && env.trim() ? path.resolve(env.trim()) : path.join(os.homedir(), ".local", "share", "shadowcrawllm", "gpu");
}
/** M20.2: Maske nutzbar? {ok:true, ablage} | {ok:false, grund, ablage}. Ordner und Maske gehoeren dem Nutzer und sind
 *  fuer andere nicht beschreibbar (LD_LIBRARY_PATH zeigt dorthin); der Verweis zeigt auf eine Datei ausserhalb. */
export function pruefeGpuMaske(ablage = gpuAblage()) {
  try {
    // Review M20 N1: glibc trennt LD_LIBRARY_PATH an : und ; und ersetzt $-Platzhalter - solche Pfade nie.
    if (/[:;$]/.test(ablage)) return { ok: false, grund: "gpu-maske-unsicher", ablage };
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    const sicher = (st) => (uid === null || st.uid === uid) && (st.mode & 0o022) === 0;
    const ordner = fs.statSync(ablage);
    if (!ordner.isDirectory() || !sicher(ordner)) return { ok: false, grund: "gpu-maske-unsicher", ablage };
    const maske = fs.lstatSync(path.join(ablage, "libEGL.so.1"));
    if (!maske.isFile() || !sicher(maske)) return { ok: false, grund: "gpu-maske-unsicher", ablage };
    const echt = fs.realpathSync(path.join(ablage, "libEGL_gxecht.so.1"));
    const innen = fs.realpathSync(ablage) + path.sep;
    if (!fs.statSync(echt).isFile() || echt.startsWith(innen) || echt.startsWith(path.resolve(ablage) + path.sep)) return { ok: false, grund: "gpu-maske-fehlt", ablage };
    return { ok: true, ablage };
  } catch { return { ok: false, grund: "gpu-maske-fehlt", ablage }; }
}

const BRAVE_ABLAGE = [".local", "share", "shadowcrawllm", "brave", "aktuell", "app", "brave"];
const braveAblage = () => path.join(os.homedir(), ...BRAVE_ABLAGE);

/** Brave: GX_WEBFETCH_BRAVE (existierende Datei) vor der Ablage unter HOME, sonst null. */
export function findeBrave() {
  const env = process.env.GX_WEBFETCH_BRAVE;
  if (env && fs.existsSync(env)) return env;
  const p = braveAblage();
  return fs.existsSync(p) ? p : null;
}

const bravePruefung = new Map(); // Programmpfad -> {schluessel, zusage}
const statSchluessel = (p) => { try { const st = fs.statSync(p); return [st.mtimeMs, st.size, st.ino]; } catch { return null; } };
async function sha256Datei(p) {
  const h = crypto.createHash("sha256");
  for await (const teil of fs.createReadStream(p)) h.update(teil);
  return h.digest("hex");
}
/** Soll-Pruefsumme von ./brave aus <x>/app.SHA256SUMS (fuer <x>/app/brave); null, wenn Liste oder Eintrag fehlt. */
function sollSumme(liste) {
  let text;
  try { text = fs.readFileSync(liste, "utf8"); } catch { return { fehlt: "Liste " + liste + " fehlt" }; }
  for (const z of text.split("\n")) {
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(z.trim());
    if (m && m[2] === "./brave") return { soll: m[1].toLowerCase() };
  }
  return { fehlt: "Eintrag ./brave fehlt in " + liste };
}
/**
 * Brave finden und pruefen: {ok:true, exe (echter Pfad)} | {ok:false, grund:"brave-fehlt"|"brave-pruefsumme", meldung}.
 * Das Programm wird hier nie ausgefuehrt. Ergebnis je Pfad zwischengespeichert, solange Programm und Liste unveraendert.
 */
export async function pruefeBrave() {
  const gefunden = findeBrave();
  if (!gefunden) {
    return { ok: false, grund: "brave-fehlt", meldung: "Brave nicht gefunden: " + braveAblage() + " (oder GX_WEBFETCH_BRAVE) - kein Rueckfall auf die Headless-Shell" };
  }
  let exe;
  try { exe = fs.realpathSync(gefunden); } catch { return { ok: false, grund: "brave-fehlt", meldung: "Brave nicht lesbar: " + gefunden }; }
  const liste = path.dirname(gefunden) + ".SHA256SUMS";
  const schluessel = JSON.stringify([exe, statSchluessel(exe), statSchluessel(liste)]);
  const alt = bravePruefung.get(gefunden);
  if (alt && alt.schluessel === schluessel) return alt.zusage;
  const zusage = (async () => {
    const s = sollSumme(liste);
    if (!s.soll) return { ok: false, grund: "brave-pruefsumme", meldung: s.fehlt + " - Brave wird nicht gestartet" };
    let ist;
    try { ist = await sha256Datei(exe); } catch (e) { return { ok: false, grund: "brave-pruefsumme", meldung: "Brave nicht lesbar: " + msg(e) }; }
    if (ist !== s.soll) return { ok: false, grund: "brave-pruefsumme", meldung: "sha256 von " + exe + " passt nicht zu " + liste + " - Brave wird nicht gestartet" };
    return { ok: true, exe };
  })();
  bravePruefung.set(gefunden, { schluessel, zusage });
  return zusage;
}

export const BRAVE_WEBRTC_PREFS = Object.freeze({ ip_handling_policy: "disable_non_proxied_udp", multiple_routes_enabled: false, nonproxied_udp_enabled: false });
export const BRAVE_SCHARF_FEATURES = ["WebGLBalancedFingerprintingProtection"];
export const SCHRIFTEN_GEWOEHNLICH = Object.freeze(["DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono", "Liberation Sans", "Liberation Serif", "Liberation Mono", "Noto Color Emoji"]);
/** Haerten: privater Ordner im Arbeitsspeicher (/dev/shm, 0700) fuer Profil und Temporaeres eines Browsers, sonst null. */
let shmOrdner = null;
/** Audit T1: Ordner toter Prozesse (SIGKILL, Absturz) desselben Benutzers wegraeumen; der Name traegt die PID. */
export const raeumeProfile = (wurzel = "/dev/shm") => raeumeVerwaiste(wurzel, /^gx-webfetch-profil-(\d+)-[A-Za-z0-9]{6}$/);
export function arbeitsspeicherOrdner() {
  if (shmOrdner && fs.existsSync(shmOrdner)) return shmOrdner;
  try {
    if (!fs.statSync("/dev/shm").isDirectory()) return null;
    raeumeProfile();
    shmOrdner = fs.mkdtempSync(path.join("/dev/shm", "gx-webfetch-profil-" + process.pid + "-"));
    const o = shmOrdner;
    process.once("exit", () => { try { fs.rmSync(o, { recursive: true, force: true }); } catch {} });
    return shmOrdner;
  } catch { return null; }
}
// Wegwerf-Heim (21.12.2026): HOME und XDG-Ordner jedes Browserprozesses zeigen in einen privaten Ordner im Arbeitsspeicher
// (/dev/shm, sonst mkdtemp unter tmpdir, 0700) statt ins Home des Nutzers. Gemessen (strace): mit eigenem Browser-Netz
// oeffnete Chromium sonst ~/.local/share/pki/nssdb (cert9.db/key4.db mit O_RDWR|O_CREAT), dazu ~/.cache/fontconfig und
// ~/.local/share/vulkan. Das Heim gilt je Prozess und wird mit ihm geloescht; nur der Schriften-Cache (fontconfig) liegt
// geteilt daneben, damit nicht jeder Start alle Schriften neu einliest - auch er nur im Arbeitsspeicher, weg mit Prozessende.
const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
let heimWurzel = null;
function heimBasis() {
  const shm = arbeitsspeicherOrdner();
  if (shm) return shm;
  if (!heimWurzel || !fs.existsSync(heimWurzel)) {
    heimWurzel = fs.mkdtempSync(path.join(os.tmpdir(), "gx-webfetch-heim-"));
    const o = heimWurzel;
    process.once("exit", () => { try { fs.rmSync(o, { recursive: true, force: true }); } catch {} });
  }
  return heimWurzel;
}
/** Wegwerf-Heim fuer einen Browserprozess: {pfad, env} (env: HOME, XDG_*). Aufrufer loescht pfad mit dem Prozess. */
export function browserHeim(basis = heimBasis()) {
  const pfad = fs.mkdtempSync(path.join(basis, "heim-"));
  const cache = path.join(basis, "cache");
  fs.mkdirSync(cache, { recursive: true, mode: 0o700 });
  for (const d of ["share", "config", "state"]) fs.mkdirSync(path.join(pfad, d), { mode: 0o700 });
  return {
    pfad,
    env: { HOME: pfad, XDG_DATA_HOME: path.join(pfad, "share"), XDG_CONFIG_HOME: path.join(pfad, "config"), XDG_STATE_HOME: path.join(pfad, "state"), XDG_CACHE_HOME: cache },
  };
}
export const BRAVE_FLAGS = ["--disable-tor-client-updater-extension", "--disable-brave-wayback-machine-extension"];
export const BRAVE_FEATURES_AUS = ["AIChat", "BraveGlobalPrivacyControl"];
const BRAVE_NATIV_FEATURES_AUS = ["AIChat"]; // nativ: Global Privacy Control bleibt an wie bei jedem Brave
// Praeferenzen im Wegwerfprofil, VOR dem Start geschrieben (Schluessel aus Brave 1.100 belegt). Gemessen am
// Aufnahme-Proxy (02.12.2026): ohne Praeferenzen usage-ping.brave.com (Statistik) und dict.brave.com (Woerterbuch);
// mit ihnen nichts. brave.rewards.enabled NICHT setzen - schon der Eintrag "false" startet Abrufe bei
// api.rewards.brave.com/rewards.brave.com (Rewards ist ohne Eintrag aus).
export const BRAVE_LOCAL_STATE = Object.freeze({
  brave: { p3a: { enabled: false, notice_acknowledged: true }, stats: { reporting_enabled: false } },
  user_experience_metrics: { reporting_enabled: false },
  tor: { tor_disabled: true },
});
export const BRAVE_PREFERENCES = Object.freeze({
  webrtc: BRAVE_WEBRTC_PREFS,
  brave: {
    brave_ads: { enabled: false, opted_in_to_search_result_ads: false },
    web_discovery_enabled: false,
    today: { opted_in: false, should_show_toolbar_button: false },
    new_tab_page: { show_brave_news: false },
  },
  safebrowsing: { enabled: false },
  browser: { enable_spellchecking: false },
  spellcheck: { dictionaries: [], use_spelling_service: false },
});

// Startumschlag: Playwright legt das Benutzerverzeichnis selbst an (mkdtemp unter os.tmpdir(), 0700, je Prozess neu,
// geloescht nach close - auch bei Absturz und Startfehler) und verbietet --user-data-dir in args. Der Umschlag schreibt
// vor dem Start Local State und Default/Preferences in genau dieses Verzeichnis und ersetzt sich dann per exec durch die
// gepruefte Programmdatei (gleiche PID). So bleibt der Start derselbe Playwright-Weg wie bei der Shell. XDG_CONFIG_HOME
// zeigt ins Wegwerfprofil: Brave legt sonst Crash Reports/NativeMessagingHosts unter ~/.config/BraveSoftware an.
// M10 Korrektur 1: GSETTINGS_BACKEND=memory - GSettings ohne dconf (sonst legt Brave ~/.cache/dconf an; den Proxy setzen
// die Startflags, GSettings-Werte braucht der Headless-Render nicht). Das Skript ist je Start eine eigene Datei und
// loescht sich vor dem exec selbst (die Shell liest aus dem offenen Deskriptor weiter) - es bleibt auch dann nicht
// liegen, wenn der Node-Prozess danach per SIGTERM/SIGKILL endet.
const UMSCHLAG = [
  "#!/bin/sh",
  "# gx-webfetch M10: Praeferenzen ins Wegwerfprofil (Playwrights --user-data-dir), dann exec Brave.",
  "ziel=$GX_WEBFETCH_BRAVE_ZIEL; ls=$GX_WEBFETCH_BRAVE_LOCAL_STATE; pr=$GX_WEBFETCH_BRAVE_PREFS",
  "kerne=$GX_WEBFETCH_KERNE; zuweiser=$GX_WEBFETCH_ZUWEISER; profil=$GX_WEBFETCH_PROFIL",
  "unset GX_WEBFETCH_BRAVE_ZIEL GX_WEBFETCH_BRAVE_LOCAL_STATE GX_WEBFETCH_BRAVE_PREFS GX_WEBFETCH_KERNE GX_WEBFETCH_ZUWEISER GX_WEBFETCH_PROFIL",
  "rm -f -- \"$0\"",
  "# Haerten (braveScharf): Profil im Arbeitsspeicher statt in Playwrights Ordner unter /tmp (der bleibt leer)",
  "if [ -n \"$profil\" ]; then n=$#; for a in \"$@\"; do case $a in --user-data-dir=*) a=\"--user-data-dir=$profil\" ;; esac; set -- \"$@\" \"$a\"; done; shift \"$n\"; mkdir -m 700 \"$profil\" || exit 98; fi",
  "d=",
  "for a in \"$@\"; do case $a in --user-data-dir=*) d=${a#--user-data-dir=} ;; esac; done",
  "if [ -z \"$ziel\" ] || [ -z \"$d\" ] || [ ! -d \"$d\" ]; then echo 'gx-webfetch: Brave-Start ohne Profilordner' >&2; exit 97; fi",
  "umask 077",
  "mkdir -p \"$d/Default\" \"$d/xdg\" && printf '%s' \"$ls\" > \"$d/Local State\" && printf '%s' \"$pr\" > \"$d/Default/Preferences\" || exit 98",
  "# Standardordner (Crash Reports, NativeMessagingHosts) ins Wegwerfprofil statt ~/.config/BraveSoftware",
  "XDG_CONFIG_HOME=\"$d/xdg\"; GSETTINGS_BACKEND=memory; export XDG_CONFIG_HOME GSETTINGS_BACKEND",
  "# M15: feste Kernzahl ueber die CPU-Zuweisung des Prozesses (gilt in jedem Kontext, auch in Workern)",
  "if [ -n \"$kerne\" ] && [ -n \"$zuweiser\" ]; then exec \"$zuweiser\" -c \"$kerne\" \"$ziel\" \"$@\"; fi",
  "exec \"$ziel\" \"$@\"",
  "",
].join("\n");
// M15: Startumschlag der Headless-Shell - nur die CPU-Zuweisung, dann exec (gleiche PID, loescht sich selbst).
const KERN_UMSCHLAG = [
  "#!/bin/sh",
  "# gx-webfetch M15: CPU-Zuweisung, dann exec Chromium.",
  "ziel=$GX_WEBFETCH_KERN_ZIEL; kerne=$GX_WEBFETCH_KERNE; zuweiser=$GX_WEBFETCH_ZUWEISER",
  "unset GX_WEBFETCH_KERN_ZIEL GX_WEBFETCH_KERNE GX_WEBFETCH_ZUWEISER",
  "rm -f -- \"$0\"",
  "if [ -z \"$ziel\" ] || [ -z \"$kerne\" ] || [ -z \"$zuweiser\" ]; then echo 'gx-webfetch: Start ohne Kernliste' >&2; exit 96; fi",
  "exec \"$zuweiser\" -c \"$kerne\" \"$ziel\" \"$@\"",
  "",
].join("\n");
/** M15: Pfad von taskset oder null. */
export function findeZuweiser() {
  return ["/usr/bin/taskset", "/bin/taskset"].find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}
/** M15: die dem Prozess erlaubten CPUs (Cpus_allowed_list), [] wenn nicht lesbar. */
export function erlaubteKerne(text) {
  let t = text;
  if (typeof t !== "string") { try { t = (/^Cpus_allowed_list:\s*(.+)$/m.exec(fs.readFileSync("/proc/self/status", "utf8")) || [])[1] || ""; } catch { t = ""; } }
  const aus = [];
  for (const teil of t.trim().split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(teil.trim());
    if (!m) continue;
    const a = Number(m[1]); const b = m[2] === undefined ? a : Number(m[2]);
    for (let i = a; i <= b && aus.length < 4096; i++) aus.push(i);
  }
  return aus;
}
/** M15: CPU-Liste fuer genau k Kerne ("0,1,2") - null, wenn k nicht kleiner als die erlaubte Zahl ist oder taskset fehlt. */
export function kernListe(k, erlaubt = erlaubteKerne(), zuweiser = findeZuweiser()) {
  if (!Number.isInteger(k) || k <= 0 || !zuweiser || !Array.isArray(erlaubt) || k >= erlaubt.length) return null;
  return erlaubt.slice(0, k).join(",");
}
const UMSCHLAG_PRAEFIX = "gx-webfetch-brave-";
const UMSCHLAG_VERWAIST_MS = 60 * 60 * 1000;
let umschlagOrdner = null;
let umschlagNr = 0;
export function raeumeUmschlaege(jetzt = Date.now()) {
  const tmp = os.tmpdir();
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  let namen = [];
  try { namen = fs.readdirSync(tmp); } catch { return; }
  for (const n of namen) {
    if (!n.startsWith(UMSCHLAG_PRAEFIX)) continue;
    const p = path.join(tmp, n);
    if (p === umschlagOrdner) continue;
    try {
      const st = fs.lstatSync(p);
      if (!st.isDirectory() || st.uid !== uid || jetzt - st.mtimeMs <= UMSCHLAG_VERWAIST_MS) continue;
      fs.rmSync(p, { recursive: true, force: true });
    } catch {}
  }
}
/** Startskript fuer einen Brave-Start (eigene Datei je Start; loescht sich selbst vor dem exec). */
function braveUmschlag(inhalt = UMSCHLAG, wurzel = null) {
  if (wurzel) { // Haerten (braveScharf): Startskript im privaten Ordner im Arbeitsspeicher
    const p = path.join(wurzel, "brave-start-" + ++umschlagNr);
    fs.writeFileSync(p, inhalt, { mode: 0o700, flag: "wx" });
    return p;
  }
  if (!umschlagOrdner || path.dirname(umschlagOrdner) !== os.tmpdir() || !fs.existsSync(umschlagOrdner)) {
    raeumeUmschlaege();
    umschlagOrdner = fs.mkdtempSync(path.join(os.tmpdir(), UMSCHLAG_PRAEFIX));
    const ordner = umschlagOrdner;
    process.once("exit", () => { try { fs.rmSync(ordner, { recursive: true, force: true }); } catch {} });
  }
  const p = path.join(umschlagOrdner, "brave-start-" + ++umschlagNr);
  fs.writeFileSync(p, inhalt, { mode: 0o700, flag: "wx" });
  return p;
}

const PROXY_RE = /^http:\/\/(127\.0\.0\.1|\[::1\]|localhost):\d{1,5}$/;
/** M10 Korrektur 1: Proxy-Ziel aus GX_WEBFETCH_BROWSER_PROXY - nur http auf Loopback, sonst null (toter Proxy 127.0.0.1:9). */
export function proxyAusUmgebung(wert = process.env.GX_WEBFETCH_BROWSER_PROXY) {
  const w = String(wert || "");
  const m = PROXY_RE.exec(w);
  return m && Number(w.slice(w.lastIndexOf(":") + 1)) <= 65535 ? w : null;
}
/**
 * Startflags je Backend. GX_WEBFETCH_BROWSER_PROXY (nur fuer Naegel, nur Loopback) uebersteuert das Ziel des toten
 * Proxys; Brave bekommt seine Flags und eine erweiterte --disable-features-Liste (Chromium nimmt nur die letzte).
 */
export function startFlags({ backend = "shell", glaetten = true, gpu = false, nativ = false } = {}) {
  const proxy = proxyAusUmgebung();
  let f = START_FLAGS.map((a) => (proxy && a.startsWith("--proxy-server=") ? "--proxy-server=" + proxy : a));
  if (gpu) f = [...f.filter((a) => a !== "--disable-gpu"), ...GPU_FLAGS]; // M20.2
  if (backend === "brave") {
    f = f.map((a) => (a.startsWith("--disable-features=") ? a + "," + (nativ ? BRAVE_NATIV_FEATURES_AUS : BRAVE_FEATURES_AUS).join(",") : a));
    f.push(...BRAVE_FLAGS, ...(nativ ? BRAVE_NATIV_FLAGS : []));
  }
  return glaetten ? [...f, ...GLAETTEN_FLAGS] : f;
}

// Abdruck 22.12.2026 (braveScharf mit eigenem Browser-Netz): Brave traegt seine Kennwerte selbst, statt dass wir sie per CDP
// ueberschreiben. Gemessen gegen dieselbe Brave-Datei ohne Playwright (mess/abdruck/spiegel-alle.mjs): die Ueberschreibung
// nannte die volle Version (echtes Brave: 158.0.0.0), Architektur "x86" (echt: "arm", passend zum NaN-Vorzeichen des
// Prozessors) und kein Sec-GPC (echt: 1). Ohne Ueberschreibung gibt es auch keinen Wettlauf mehr, in dem ein Shared oder
// Service Worker etwas anderes nennt als die Seite. Dazu laeuft Brave im gewoehnlichen Modus auf der Ozone-Plattform
// "headless": kein Bildschirm, kein X-Server, aber auch kein "HeadlessChrome" in der UA-Zeile. Zeitzone und Sprache kommen
// aus der Umgebung des Prozesses (TZ, LANGUAGE) und gelten damit in jedem Kontext. Maus vorhanden wie an einem
// Schreibtischrechner (ohne Eingabegeraete meldete die Plattform sonst "kein Zeiger").
export const BRAVE_NATIV_FLAGS = ["--ozone-platform=headless", "--mute-audio",
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"];

let schriftenOrdner = null;
/** fontconfig-Datei, die nur die genannten Familien zulaesst (Rest des Systems abgewiesen). */
export function schriftenKonfig(familien, wurzel = null) {
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const xml = '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n' +
    '  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>\n  <selectfont>\n' +
    // Alle Schriften per Muster abweisen (scalable true/false deckt jede ab), dann die Liste
    // zulassen - acceptfont schlaegt rejectfont nur bei gleicher Art (Muster gegen Muster).
    '    <rejectfont><pattern><patelt name="scalable"><bool>true</bool></patelt></pattern>' +
    '<pattern><patelt name="scalable"><bool>false</bool></patelt></pattern></rejectfont>\n    <acceptfont>\n' +
    familien.map((f) => `      <pattern><patelt name="family"><string>${esc(f)}</string></patelt></pattern>\n`).join("") +
    "    </acceptfont>\n  </selectfont>\n</fontconfig>\n";
  // Review M7.1 #11: privater Ordner (mkdtemp, 0700) statt vorhersagbarem Namen in /tmp.
  // Haerten (braveScharf): im privaten Ordner im Arbeitsspeicher statt auf der Platte.
  if (!wurzel && !schriftenOrdner) schriftenOrdner = fs.mkdtempSync(path.join(os.tmpdir(), "gx-webfetch-schriften-"));
  const p = path.join(wurzel || schriftenOrdner, crypto.createHash("sha1").update(xml).digest("hex").slice(0, 12) + ".conf");
  if (!fs.existsSync(p)) fs.writeFileSync(p, xml, { encoding: "utf8", mode: 0o600, flag: "wx" });
  return p;
}

const WEBGL_PROBE_MS = 5000;
/** M20.2: true, wenn eine leere Seite WebGL hat und der Renderer GPU_NAME nennt (Maske greift, GPU lebt). */
async function webglProbe(b, scharf = false) {
  let kontext = null;
  try {
    kontext = await b.newContext();
    const seite = await kontext.newPage();
    // Review M20 M4: eigene Frist - ein haengender GPU-Prozess zaehlt als Ausfall.
    const frist = new Promise((r) => { const t = setTimeout(() => r(null), WEBGL_PROBE_MS); if (typeof t.unref === "function") t.unref(); });
    const name = await Promise.race([frist, seite.evaluate(async () => {
      const g = document.createElement("canvas").getContext("webgl");
      if (!g) return null;
      const d = g.getExtension("WEBGL_debug_renderer_info");
      // Review M20 M1: WebGPU darf keinen Adapter des echten Herstellers zeigen (die Maske deckt nur EGL).
      let gpu = null;
      try { const a = navigator.gpu && (await navigator.gpu.requestAdapter()); gpu = a ? String((a.info && a.info.vendor) || "adapter") : null; } catch {}
      if (gpu) return null;
      return d ? String(g.getParameter(d.UNMASKED_RENDERER_WEBGL)) : null;
    })]);
    // Haerten: mit Braves GPU-Schutz heisst der Renderer "Brave" (die Maske bleibt darunter als zweite Sperre).
    return typeof name === "string" && (name.includes(GPU_NAME) || (scharf && name === "Brave"));
  } catch { return false; } finally { if (kontext) await kontext.close().catch(() => {}); }
}

const SANDBOX_FEHLER_RE = /sandbox|namespace/i;
/** Audit S10: Grund (Anfang der Meldung), wenn die Sandbox verlangt ist und das System sie nicht zulaesst. */
export const SANDBOX_FEHLT = "browser-sandbox fehlt (AppArmor/Namensraeume)";
let sandboxGewarnt = false;

/** Ein Browserprozess je Startkonfiguration (Schriften, Sandbox; in der Praxis einer). Liefert
 *  {browser, sandbox}. M8 browserSandbox: "an" = nur mit Sandbox, "aus" = ohne, "auto" = mit,
 *  bei Startfehler (z. B. AppArmor sperrt Namensraeume) ohne. M10 Korrektur 1 (Betreiberentscheid 02.12.2026,
 *  fail-closed): Brave nie still ohne Sandbox - fuer Brave gilt "auto" wie "an", ohne Sandbox nur bei "aus". */
const versionen = new Map(); // M15: Programmdatei (Pfad + stat) -> Vollversion
async function holeBrowser(start = {}) {
  const schriften = Array.isArray(start.schriften) ? start.schriften.filter((f) => typeof f === "string" && f.trim()) : [];
  // M10: Backend (und die gepruefte Brave-Datei) gehoeren zum Startschluessel - Shell und Brave sind eigene Prozesse.
  const brave = typeof start.brave === "string" && start.brave ? start.brave : null;
  const gewuenscht = ["an", "aus"].includes(start.sandbox) ? start.sandbox : "auto";
  const sandbox = brave && gewuenscht === "auto" ? "an" : gewuenscht;
  const glaetten = start.glaetten !== false;
  // M15: Kernzuweisung, UA- und Sprachschalter gehoeren zum Prozess - eigener Browser je Stand.
  const kerne = glaetten ? kernListe(start.kerne) : null;
  const uaArt = glaetten && typeof start.uaArt === "string" && typeof start.uaFuer === "function" ? start.uaArt : "";
  const sprachen = glaetten && typeof start.sprachen === "string" && /^[A-Za-z0-9,\-]{2,80}$/.test(start.sprachen) ? start.sprachen : "";
  // M16: Steuerbibliothek und Shell-Programm gehoeren zum Startschluessel.
  const steuerung = start.steuerung === "patchright" ? "patchright" : "playwright";
  const shellExe = !brave && typeof start.shellExe === "string" && start.shellExe ? start.shellExe : null;
  // M20.2: GPU-Ablage (nur nach pruefeGpuMaske gesetzt) gehoert zum Startschluessel.
  const gpu = typeof start.gpu === "string" && start.gpu ? start.gpu : null;
  const scharf = Boolean(brave) && start.scharf === true; // Haerten 21.12.
  // Abdruck 22.12.: {zeitzone, locale} - gehoert zum Prozess (Umgebung), also auch zum Startschluessel.
  const nativ = scharf && glaetten && start.nativ ? start.nativ : null;
  const schluessel = JSON.stringify([schriften, sandbox, glaetten, brave ? "brave" : "shell", brave, kerne, uaArt, sprachen, steuerung, shellExe, gpu, ...(scharf ? ["scharf"] : []), ...(nativ ? [nativ.zeitzone, nativ.locale] : [])]);
  if (!zusagen.has(schluessel)) {
    const zusage = (async () => {
      const exe = brave ? null : shellExe || findeChromium();
      if (!brave && !exe) throw new Error("kein Chromium gefunden");
      const st = ladeSteuerung(steuerung);
      if (!st.ok) throw new Error(st.grund + ": " + st.meldung);
      const { chromium } = st.mod;
      const env = { ...process.env };
      // Haerten: Profil, Schriftenliste, Startskript und Temporaeres des Browsers im Arbeitsspeicher.
      const shm = scharf ? arbeitsspeicherOrdner() : null;
      if (schriften.length) env.FONTCONFIG_FILE = schriftenKonfig(schriften, shm);
      if (brave) {
        env.GX_WEBFETCH_BRAVE_ZIEL = brave;
        env.GX_WEBFETCH_BRAVE_LOCAL_STATE = JSON.stringify(BRAVE_LOCAL_STATE);
        env.GX_WEBFETCH_BRAVE_PREFS = JSON.stringify(BRAVE_PREFERENCES);
      }
      let args = startFlags({ backend: brave ? "brave" : "shell", glaetten, gpu: Boolean(gpu), nativ: Boolean(nativ) });
      if (nativ) {
        env.TZ = nativ.zeitzone;
        const l = nativ.locale.replace("-", "_");
        env.LANGUAGE = l;
        env.LANG = env.LC_ALL = l + ".UTF-8";
      }
      if (shm) {
        // Haerten: Temporaeres des Browsers im Arbeitsspeicher, NVIDIA-Shader-Cache aus (sonst ~/.cache/nvidia); das Profil
        // lenkt der Startumschlag je Start in den Ordner (GX_WEBFETCH_PROFIL) - keine Aenderung an process.env.
        env.TMPDIR = shm;
        env.__GL_SHADER_DISK_CACHE = "0";
        env.__GL_SHADER_DISK_CACHE_PATH = shm;
      }
      if (scharf) args = [...args, "--enable-features=" + BRAVE_SCHARF_FEATURES.join(",")];
      const ldVorher = env.LD_LIBRARY_PATH;
      if (gpu) {
        // M20.2: Maske vor die System-libEGL (nur fuer diesen Browserprozess), Name ueber die Umgebung.
        env.LD_LIBRARY_PATH = ldVorher ? gpu + path.delimiter + ldVorher : gpu;
        env.GXWF_GL_RENDERER = GPU_NAME;
      }
      if (sprachen) args.push("--accept-lang=" + sprachen);
      if (kerne) {
        env.GX_WEBFETCH_KERNE = kerne;
        env.GX_WEBFETCH_ZUWEISER = findeZuweiser();
        if (!brave) env.GX_WEBFETCH_KERN_ZIEL = exe;
      }
      const mitUmschlag = Boolean(brave || kerne);
      const starte = async (mitSandbox) => {
        const pfad = brave ? braveUmschlag(UMSCHLAG, shm) : kerne ? braveUmschlag(KERN_UMSCHLAG, shm) : exe;
        const profil = shm && brave ? path.join(shm, "profil-" + ++umschlagNr) : null;
        const heim = browserHeim();
        const weg = () => { for (const o of [profil, heim.pfad]) if (o) { try { fs.rmSync(o, { recursive: true, force: true }); } catch {} } };
        try {
          // PATH nur Systemordner: der Browser (und sein Startumschlag) sucht keine Programme im Home des Nutzers.
          const b = await chromium.launch({ executablePath: pfad, headless: !nativ, env: { ...env, ...heim.env, PATH: SYSTEM_PATH, ...(profil ? { GX_WEBFETCH_PROFIL: profil } : {}) }, args, chromiumSandbox: mitSandbox });
          b.on("disconnected", weg);
          return b;
        } catch (e) { weg(); throw e; }
        finally { if (mitUmschlag) { try { fs.rmSync(pfad, { force: true }); } catch {} } }
      };
      let mitSandbox = sandbox !== "aus";
      const oeffne = async () => {
      let b;
      try {
        b = await starte(mitSandbox);
      } catch (e) {
        // Nur ein Sandbox-Fehler (z. B. AppArmor sperrt Namensraeume) faellt bei "auto" zurueck -
        // andere Startfehler kommen unveraendert durch (Review/Simplify M8).
        // M10: Brave mit browserSandbox "an"/"auto" ohne nutzbare Sandbox (AppArmor gibt Namensraeume nur Programmen mit
        // eigenem Profil; chrome-sandbox ist nicht SUID-root) - klare Meldung statt "Target ... closed", kein Start ohne.
        if (brave && sandbox === "an" && SANDBOX_FEHLER_RE.test(String(e && e.message))) {
          throw new Error("Brave-Sandbox nicht verfuegbar (AppArmor-Profil mit userns fuer den Brave-Pfad fehlt?) - browserSandbox \"" + gewuenscht + "\" verlangt sie fuer Brave, ohne Sandbox nur mit \"aus\"");
        }
        // Audit S10: "an" heisst auch fuer Chromium - kein Rendern ohne Sandbox, mit einem Grund, den der Nutzer versteht.
        if (sandbox === "an" && SANDBOX_FEHLER_RE.test(String(e && e.message))) throw new Error(SANDBOX_FEHLT);
        if (sandbox !== "auto" || !SANDBOX_FEHLER_RE.test(String(e && e.message))) throw e;
        mitSandbox = false;
        if (!sandboxGewarnt) {
          sandboxGewarnt = true;
          console.warn("gx-webfetch: Chromium-Sandbox nicht verfuegbar (AppArmor/Namensraeume) - Rendern ohne Sandbox");
        }
        b = await starte(false);
      }
      return b;
      };
      // M15: der UA-Schalter (--user-agent, gilt nativ in jedem Kontext, auch im Shared Worker) braucht die Version der
      // Programmdatei - einmal je Datei per Probestart gelesen, danach aus dem Speicher.
      if (uaArt) {
        const dateiSchluessel = JSON.stringify([brave || exe, statSchluessel(brave || exe)]);
        let v = versionen.get(dateiSchluessel);
        if (!v) {
          const probe = await oeffne();
          try { v = String(probe.version() || ""); } catch { v = ""; }
          await probe.close().catch(() => {});
          if (v) versionen.set(dateiSchluessel, v);
        }
        let ua = null;
        try { ua = start.uaFuer(v); } catch {}
        if (typeof ua === "string" && ua && !/[\r\n\0]/.test(ua)) args = [...args, "--user-agent=" + ua];
      }
      let vorher = kindPids();
      let b = await oeffne();
      // M20.2: Startprobe - WebGL muss da sein und den Maskennamen melden. Stuerzt der GPU-Prozess ab (gemessen 14.12.:
      // phasenweise mehrfach exit 139 unter GPU-Last, danach gar kein WebGL) oder greift die Maske nicht (echter Name),
      // startet derselbe Browser in Software neu. So gibt es nie "kein WebGL" und nie den echten Namen.
      let webgl = gpu ? "gpu" : "software";
      if (gpu && !(await webglProbe(b, scharf))) {
        await b.close().catch(() => {});
        args = [...args.filter((a) => !GPU_FLAGS.includes(a)), "--disable-gpu"];
        if (ldVorher === undefined) delete env.LD_LIBRARY_PATH; else env.LD_LIBRARY_PATH = ldVorher;
        delete env.GXWF_GL_RENDERER;
        webgl = "software";
        vorher = kindPids();
        b = await oeffne();
      }
      if (glaetten && !nativ) {
        try { await deckeSharedWorker(b); }
        catch { try { await deckeSharedWorker(b); } catch (e) { await b.close().catch(() => {}); throw new Error("Browser-Profil nicht gesetzt: " + msg(e)); } }
      }
      // Review M7 (W4): nur die eigene Zusage loeschen - sonst verwaist ein schon neu gestarteter Browser.
      const pid = neuerBrowserPid(vorher);
      laufende.set(b, pid);
      b.on("disconnected", () => { laufende.delete(b); if (zusagen.get(schluessel) === zusage) zusagen.delete(schluessel); });
      // M9.4: echte Version der Shell (z. B. "158.0.8127.36") - der Browserpfad nennt sie in UA und Client Hints.
      let version = "";
      try { version = String(b.version() || ""); } catch {}
      return { browser: b, sandbox: mitSandbox, version, kerneNativ: Boolean(kerne), webgl };
    })();
    zusagen.set(schluessel, zusage);
    zusage.catch(() => { if (zusagen.get(schluessel) === zusage) zusagen.delete(schluessel); });
  }
  return zusagen.get(schluessel);
}

/** Audit S10: startet der Browser mit Sandbox? Probestart ohne Seite und ohne Netz -> {ok} | {ok:false, fehlt, grund}. */
export async function pruefeSandbox({ steuerung = "patchright" } = {}) {
  try {
    const { browser } = await holeBrowser({ sandbox: "an", steuerung });
    await browser.close().catch(() => {});
    return { ok: true };
  } catch (e) {
    const grund = msg(e).split("\n")[0];
    return { ok: false, fehlt: grund.startsWith(SANDBOX_FEHLT), grund };
  }
}

export function browserLaeuft() {
  return zusagen.size > 0;
}

/** M10 (Testschnittstelle): PIDs der laufenden Browser-Hauptprozesse (ueber /proc, siehe kindPids). */
export function browserPids() {
  return [...laufende.values()].filter((p) => Number.isInteger(p) && p > 0);
}

export async function schliesseBrowser() {
  if (leerlaufTimer) { clearTimeout(leerlaufTimer); leerlaufTimer = null; }
  const alle = [...zusagen.entries()];
  zusagen.clear();
  for (const [, z] of alle) {
    try { await (await z).browser.close(); } catch {}
  }
}

function planeLeerlauf(ms) {
  if (leerlaufTimer) clearTimeout(leerlaufTimer);
  leerlaufTimer = setTimeout(() => {
    leerlaufTimer = null;
    if (aktiv === 0) schliesseBrowser();
  }, ms);
  leerlaufTimer.unref?.();
}

// ---------- Rendern ----------

/**
 * M17.2: wartet, bis das klick-Ziel im DOM haengt (state attached), hoechstens t ms (SCHRITT_MAX_MS bzw. Restzeit).
 * Ist die Seite geladen (Ereignis "load", document.readyState "complete") und fehlt das Ziel dann noch suchMs lang,
 * wirft sie "Ziel nicht gefunden". Vor einer letzten Nachschau (suchMs 0 = genau eine Nachschau nach dem Laden) wird
 * nie aufgegeben; kommt "load" nicht binnen t, gilt die alte Grenze t. Liefert die verbrauchte Zeit (ms).
 * Korrektur 1 (Review): vor dem Aufgeben muss das AKTUELLE Dokument fertig sein - hat die Seite waehrend der Frist
 * navigiert (taste Enter, JS-Navigation) und laedt das neue Dokument noch, wird erneut auf dessen load gewartet und
 * die Frist danach neu gestartet. Passt die Frist nicht mehr in t, entscheidet allein die Suche bis t (Ablation 10000:
 * grund "page.waitForSelector: Timeout ..."). Gefundene ElementHandles werden freigegeben.
 */
async function sucheKlickziel(page, sel, suchMs, t) {
  const start = Date.now();
  const rest = () => t - (Date.now() - start);
  let timer = null;
  let aus = false;
  const frei = (h) => { if (h) h.dispose().catch(() => {}); };
  const gefunden = page.waitForSelector(sel, { state: "attached", timeout: t }).then((h) => { frei(h); return "da"; });
  gefunden.catch(() => {});
  const frist = (async () => {
    for (;;) {
      await page.waitForLoadState("load", { timeout: Math.max(1, rest()) });
      if (aus) return "da";
      if (suchMs >= rest()) return gefunden;
      await new Promise((r) => { timer = setTimeout(r, suchMs); });
      if (aus) return "da";
      // Waehrend einer Navigation kann evaluate scheitern (Kontext weg): dann gilt das Dokument als nicht fertig.
      const fertig = await page.evaluate(() => document.readyState === "complete").catch(() => false);
      if (aus) return "da";
      if (!fertig) continue;
      const h = await page.$(sel).catch(() => null);
      if (!h) return "fehlt";
      frei(h);
      return "da";
    }
  })();
  frist.catch(() => {});
  try {
    // Scheitert die Frist (load kam nicht binnen t), entscheidet allein die alte Suche bis t.
    const ergebnis = await Promise.race([gefunden, frist.catch(() => gefunden)]);
    if (ergebnis === "fehlt") throw new Error("Ziel nicht gefunden (klickSuchMs " + suchMs + " ms)");
  } finally {
    aus = true;
    if (timer) clearTimeout(timer);
  }
  return Date.now() - start;
}

// ---------- M20.3: menschliches Verhalten (browserMenschlich, Standard aus) ----------
// Playwrights click springt ohne einen einzigen mousemove auf die exakte Mitte und laesst sofort los, fill setzt den
// Wert ohne Tastenereignis, scroll per scrollBy hat kein Mausrad. Verhaltensbasierte Bot-Erkennung (Akamai, DataDome,
// Fingerprint, deviceandbrowserinfo-Interaktionen) wertet genau das aus. Mit dem Schalter: echte (vertrauenswuerdige)
// Eingabeereignisse ueber CDP - Maus auf gekruemmten Bahnen mit Anfahren und Abbremsen, Klickpunkt gestreut im Ziel,
// Druckdauer, Tippen Zeichen fuer Zeichen, Mausrad in Rasten; dazu einige Mausbewegungen waehrend ohnehin gewartet wird
// (Netzruhe nach dem Laden, Warten auf Freigabe einer Bot-Sperre). Kein Seitenskript, nichts im DOM.
// Preis je Aktion gemessen (README); die Wartezeiten sind bewusst knapp (schneller Nutzer), Tempo vor Schauspiel.
const zufall = (a, b) => a + Math.random() * (b - a);
/**
 * JavaScript-Apps: Netzruhe heisst nicht, dass der Inhalt da ist (WebSocket, Zeitgeber, zweite Abfrage nach dem Aufbau). Zeigt
 * die Seite wenig Text oder sichtbare Ladeplatzhalter, wird gewartet, bis der sichtbare Text da ist und sich nicht mehr
 * aendert. Seiten mit Inhalt kostet das eine Abfrage. Liest nur, veraendert nichts im DOM.
 */
export const NACHLADEN = Object.freeze({ genug: 1500, mittel: 800, kaum: 200, takt: 250, stabilMs: 750, wenigMs: 2000, kaumMs: 4000, ladeMs: 5000, zeitgeberMs: 11000, deckelMs: 11000 });
export function inhaltsStand() {
  const sicht = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < 3000; };
  const text = document.body ? document.body.innerText || "" : "";
  let lade = /^(?:loading|wird geladen|laden|chargement|cargando|please wait|bitte warten)\s*(?:\.{1,3}|\u2026)?$/im.test(text.slice(0, 20000));
  if (!lade) {
    const plaetze = document.querySelectorAll('[aria-busy="true"],[role="progressbar"],[class*="skeleton" i],[class*="shimmer" i],[class*="spinner" i]');
    for (let i = 0; i < plaetze.length && i < 60 && !lade; i += 1) lade = !(plaetze[i].innerText || "").trim() && sicht(plaetze[i]);
  }
  // Die Seite kuendigt selbst einen spaeteren Aufbau an: Zeitgeber in einem eigenen Skript der (fast leeren) Seite
  const zeitgeber = text.length < 200 && [...document.scripts].some((k) => !k.src && k.text.length < 200000 && /setTimeout\s*\(/.test(k.text) && /append|innerHTML|createElement|render/.test(k.text));
  return { zeichen: text.length, lade, zeitgeber, skripte: document.scripts.length };
}
export async function warteAufInhalt(page, rest, uhr = Date.now, warte = schlaf) {
  const start = uhr();
  const lies = () => page.evaluate(inhaltsStand);
  let z = await lies();
  if (!z || !z.skripte || (z.zeichen >= NACHLADEN.genug && !z.lade)) return z;
  const anfang = z.zeichen;
  let zuletzt = start; // letzte Aenderung
  for (;;) {
    const vorbei = uhr() - start;
    const still = uhr() - zuletzt;
    const gewachsen = z.zeichen > anfang + 80;
    // so lange darf sich nichts tun, bevor die Seite als fertig gilt
    const geduld = z.lade ? NACHLADEN.ladeMs : z.zeichen < NACHLADEN.kaum ? (z.zeitgeber ? NACHLADEN.zeitgeberMs : NACHLADEN.kaumMs) : z.zeichen >= NACHLADEN.genug || (gewachsen && z.zeichen >= NACHLADEN.mittel) ? NACHLADEN.stabilMs : NACHLADEN.wenigMs;
    if (still >= geduld || vorbei >= NACHLADEN.deckelMs || rest() < 3000) return z;
    await warte(NACHLADEN.takt);
    const n = await lies();
    if (n.zeichen !== z.zeichen || n.lade !== z.lade) zuletzt = uhr();
    z = n;
  }
}
const schlaf = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const klemme = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Normalverteilt um m mit Streuung s (Box-Muller). */
const gauss = (m, s) => m + s * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const mausLage = new WeakMap(); // page -> {x, y}
/** Punkte einer kubischen Bezier-Bahn von a nach b, Fortschritt mit Anfahren und Abbremsen, leichtes Zittern. */
export function mausBahn(a, b, schritte) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d, ny = dx / d;
  const k = Math.min(140, d * 0.35);
  const s1 = zufall(-k, k), s2 = zufall(-k, k);
  const c1 = { x: a.x + dx * zufall(0.15, 0.4) + nx * s1, y: a.y + dy * zufall(0.15, 0.4) + ny * s1 };
  const c2 = { x: a.x + dx * zufall(0.6, 0.85) + nx * s2, y: a.y + dy * zufall(0.6, 0.85) + ny * s2 };
  const pkte = [];
  for (let i = 1; i <= schritte; i++) {
    const t = i / schritte;
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const u = 1 - e;
    let x = u * u * u * a.x + 3 * u * u * e * c1.x + 3 * u * e * e * c2.x + e * e * e * b.x;
    let y = u * u * u * a.y + 3 * u * u * e * c1.y + 3 * u * e * e * c2.y + e * e * e * b.y;
    if (i < schritte) { x += zufall(-0.7, 0.7); y += zufall(-0.7, 0.7); }
    pkte.push({ x: Math.round(x), y: Math.round(y) }); // echte Maeuse liefern ganze Pixel
  }
  return pkte;
}
function fensterVon(page) {
  const v = (typeof page.viewportSize === "function" && page.viewportSize()) || null;
  return v && v.width > 0 && v.height > 0 ? v : { width: 1280, height: 800 };
}
async function bewegeMaus(page, ziel) {
  const f = fensterVon(page);
  const von = mausLage.get(page) || { x: zufall(0.3, 0.7) * f.width, y: zufall(0.05, 0.25) * f.height };
  const d = Math.hypot(ziel.x - von.x, ziel.y - von.y);
  const schritte = klemme(Math.round(d / 14), 6, 32);
  const dauer = klemme(120 + d * 0.45 + zufall(-40, 60), 120, 650);
  for (const p of mausBahn(von, ziel, schritte)) {
    // Review M20 N6: im Fenster bleiben (kein Verlassen am Rand -> keine Exit-Intent-Popups)
    await page.mouse.move(klemme(p.x, 0, f.width - 1), klemme(p.y, 0, f.height - 1));
    await schlaf(dauer / schritte - 1);
  }
  mausLage.set(page, ziel);
}
/** Einige ziellose Bewegungen im oberen Teil des Fensters, waehrend ohnehin gewartet wird: hoechstens bisMs, und
 *  nach der ersten Bewegung Schluss, sobald stopp.aus gesetzt ist (das Warten also vorbei ist). */
async function mausPraesenz(page, bisMs, stopp = { aus: false }) {
  const ende = Date.now() + bisMs;
  const f = fensterVon(page);
  for (let i = 0; i < 4 && Date.now() < ende - 150 && !(i > 0 && stopp.aus); i++) {
    await bewegeMaus(page, { x: zufall(0.15, 0.85) * f.width, y: zufall(0.1, 0.6) * f.height });
    await schlaf(zufall(60, 220));
  }
}
/** Sichtbarer Teil der Box im Fenster (Ziele groesser als das Fenster). */
function imFenster(box, f) {
  const x0 = Math.max(box.x, 0), y0 = Math.max(box.y, 0);
  const x1 = Math.min(box.x + box.width, f.width), y1 = Math.min(box.y + box.height, f.height);
  return x1 - x0 >= 2 && y1 - y0 >= 2 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}
async function menschKlick(page, sel, timeout) {
  const ende = Date.now() + timeout;
  const ziel = page.locator(sel).first();
  await ziel.scrollIntoViewIfNeeded({ timeout });
  const box = await ziel.boundingBox({ timeout: Math.max(1, ende - Date.now()) });
  const sicht = box && imFenster(box, fensterVon(page));
  if (!sicht) return page.click(sel, { timeout: Math.max(1, ende - Date.now()) }); // unsichtbar/winzig: wie bisher
  const p = {
    x: Math.round(sicht.x + sicht.width * klemme(gauss(0.5, 0.14), 0.22, 0.78)),
    y: Math.round(sicht.y + sicht.height * klemme(gauss(0.5, 0.14), 0.25, 0.75)),
  };
  await bewegeMaus(page, p);
  await schlaf(zufall(35, 110));
  // Review M20 M3: Abschluss ueber Playwrights Klick am selben Punkt (Box neu gelesen) - behaelt die Pruefungen
  // (sichtbar, aktiviert, Trefferziel nicht verdeckt, wartet auf eine ausgeloeste Navigation) und die Druckdauer.
  const neu = (await ziel.boundingBox({ timeout: Math.max(1, ende - Date.now()) })) || box;
  const pos = { x: klemme(p.x - neu.x, 1, Math.max(1, neu.width - 1)), y: klemme(p.y - neu.y, 1, Math.max(1, neu.height - 1)) };
  await ziel.click({ position: pos, delay: Math.round(zufall(45, 110)), timeout: Math.max(1, ende - Date.now()) });
  mausLage.set(page, { x: neu.x + pos.x, y: neu.y + pos.y });
}
async function menschTippe(page, sel, text, timeout) {
  const ende = Date.now() + timeout;
  await menschKlick(page, sel, timeout);
  await page.keyboard.press("ControlOrMeta+A");
  if (!text) await page.keyboard.press("Backspace");
  const zeichen = [...(text || "")];
  for (let i = 0; i < zeichen.length; i++) {
    // Review M20 M2: reicht die Frist nicht, kommt der Rest auf einmal (nur diese Aktion wird schneller, kein Abbruch).
    if (Date.now() + 150 > ende) { await page.keyboard.insertText(zeichen.slice(i).join("")); break; }
    await page.keyboard.type(zeichen[i]);
    await schlaf(zufall(30, 100));
  }
  // Review M20 M3: Feld pruefen (Fokus kann gesprungen sein) - wie fill wirft eine Abweichung.
  const ist = await page.locator(sel).first().inputValue({ timeout: 1000 }).catch(() => null);
  if (ist !== null && ist !== (text || "")) throw new Error("tippe: Feldwert weicht ab (Fokus verloren?)");
}
async function menschScroll(page, ende = Infinity) {
  if (!mausLage.get(page)) { const f = fensterVon(page); await bewegeMaus(page, { x: zufall(0.35, 0.65) * f.width, y: zufall(0.4, 0.6) * f.height }); }
  const ziel = fensterVon(page).height;
  for (let weg = 0; weg < ziel && Date.now() < ende;) {
    const raste = Math.round(zufall(95, 125));
    await page.mouse.wheel(0, raste);
    weg += raste;
    await schlaf(zufall(14, 40));
  }
}

async function fuehreAus(page, s, restMs, klickSuchMs = KLICK_SUCH_STANDARD_MS, menschlich = false) {
  const t = Math.max(1, Math.min(SCHRITT_MAX_MS, restMs()));
  if ("klick" in s) {
    const verbraucht = await sucheKlickziel(page, s.klick, klickSuchMs, t);
    if (menschlich) return menschKlick(page, s.klick, Math.max(1, t - verbraucht));
    return page.click(s.klick, { timeout: Math.max(1, t - verbraucht) });
  }
  if ("tippe" in s) return menschlich ? menschTippe(page, s.tippe, s.text, t) : page.fill(s.tippe, s.text, { timeout: t });
  if ("warteAuf" in s) return page.waitForSelector(s.warteAuf, { timeout: t });
  if ("warte" in s) return page.waitForTimeout(Math.min(s.warte, t));
  if ("taste" in s) return page.keyboard.press(s.taste, menschlich ? { delay: Math.round(zufall(30, 90)) } : undefined);
  if ("scroll" in s && menschlich) {
    const ende = Date.now() + t; // Review M20 M2: Frist der Aktion
    for (let i = 0; i < s.scroll && Date.now() < ende; i++) { await menschScroll(page, ende); await page.waitForTimeout(Math.round(zufall(60, 140))); }
    return;
  }
  if ("scroll" in s) {
    for (let i = 0; i < s.scroll; i++) {
      await page.evaluate(() => window.scrollBy(0, window.innerHeight));
      await page.waitForTimeout(120);
    }
  }
}

/**
 * M9.6 (laeuft in der Seite, page.evaluate): fest positionierte Overlays, Modals und Cookie-Waende entfernen, die den
 * Inhalt verdecken, und Scroll-Sperren an html/body loesen. Nur DOM-Entfernen und Stil-Aendern - kein Klick, keine
 * Eingabe, kein Abruf. Ein Element, das selbst den Inhalt traegt (article/main, viel Text), bleibt. -> true, wenn etwas
 * entsperrt wurde.
 */
export function entsperreDom() {
  const MUSTER = /(^|[\s_-])(overlay|modal|paywall|regwall|loginwall|login-wall|consent|interstitial|backdrop|lightbox|cookie-?(wall|wand|overlay|sperre)|sperre|gate)($|[\s_-])/i;
  const flaeche = Math.max(1, window.innerWidth * window.innerHeight);
  let geaendert = false;
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (!el.isConnected || /^(ARTICLE|MAIN|SCRIPT|STYLE|HEAD|TITLE)$/.test(el.tagName)) continue;
    const cs = window.getComputedStyle(el);
    if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    const dialog = el.getAttribute("aria-modal") === "true" || /^(alert)?dialog$/i.test(el.getAttribute("role") || "") || el.tagName === "DIALOG";
    const kennung = String(el.id || "") + " " + String(typeof el.className === "string" ? el.className : "");
    const deckt = (r.width * r.height) / flaeche >= 0.5;
    if (!dialog && !MUSTER.test(kennung) && !deckt) continue;
    if (el.querySelector("article, main, [role=main]")) continue;
    if (String(el.textContent || "").trim().split(/\s+/).length > 150) continue;
    el.remove();
    geaendert = true;
  }
  for (const el of [document.documentElement, document.body]) {
    if (!el) continue;
    const vorher = el.getAttribute("style");
    if (vorher !== null && /overflow\s*:\s*hidden/i.test(vorher)) {
      el.style.removeProperty("overflow");
      el.style.removeProperty("overflow-y");
      if (!el.getAttribute("style")) el.removeAttribute("style");
      geaendert = true;
    }
    const cs = window.getComputedStyle(el);
    // nur die senkrechte Sperre (overflow-x:hidden gegen Querscrollen ist ueblich und sperrt nichts)
    if (/hidden|clip/.test(cs.overflowY)) {
      el.style.setProperty("overflow", "visible", "important");
      el.style.setProperty("height", "auto", "important");
      geaendert = true;
    }
  }
  return geaendert;
}

export function aufklappMarken(max) {
  const WORT = /^(?:alle\s+)?(?:technische(?:n)?\s+(?:daten|details|merkmale|eigenschaften)|tech(?:nical)?\s+spec(?:s|ification)?s?|spezifikation(?:en)?|specification(?:s)?|specs|datenblatt|data\s*sheet|produkt(?:details|daten|informationen|merkmale|eigenschaften)|product\s+(?:details|information|specs|specifications|features)|details|eigenschaften|merkmale|ausstattung|features|abmessungen|ma(?:\u00df|ss)e(?:\s+und\s+gewicht)?|dimensions|lieferumfang|in\s+the\s+box|what'?s\s+in\s+the\s+box|mehr\s+(?:anzeigen|details|lesen|erfahren)|alle\s+(?:anzeigen|details|daten|merkmale)|weitere\s+(?:details|informationen|daten)|show\s+(?:more|all)(?:\s+specs)?|see\s+(?:more|all)(?:\s+specs)?|view\s+(?:all\s+)?specs|read\s+more|weiterlesen)\s*[+:\u203a>\u25bc\u25be]?$/i;
  let n = 0;
  for (const d of Array.from(document.querySelectorAll("details:not([open])"))) d.setAttribute("open", "");
  const kand = Array.from(document.querySelectorAll("button, [role=tab], [role=button], [aria-expanded=false], [aria-controls], a[href^='#'], [data-toggle], [data-bs-toggle]"));
  const KERN = /technisch|spec|spezifikation|datenblatt|data\s*sheet|abmessung|ma(?:\u00df|ss)e|dimension/i;
  const liste = [];
  const gesehen = new Set();
  for (const el of kand) {
    if (n >= max) break;
    if (el.closest("form, nav, header, footer, summary, [role=navigation], [role=dialog]")) continue;
    if (el.hasAttribute("form") || String(el.getAttribute("type") || "").toLowerCase() === "submit") continue;
    if (el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-expanded") === "true") continue;
    const href = el.tagName === "A" ? String(el.getAttribute("href") || "") : "#";
    if (!href.startsWith("#")) continue;
    const t = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (!t || t.length > 45 || !WORT.test(t) || gesehen.has(t.toLowerCase())) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    gesehen.add(t.toLowerCase());
    liste.push({ el, kern: KERN.test(t) });
    n += 1;
  }
  // Reiter zeigen oft nur ein Feld zur Zeit: Datenblatt-Reiter zuletzt klicken, damit ihr Inhalt am Ende sichtbar ist
  liste.sort((a, b) => Number(a.kern) - Number(b.kern)).forEach((x, i) => x.el.setAttribute("data-gx-auf", String(i)));
  return n;
}

/**
 * Datenblatt Weg 3: vorgemerkte Bereiche per echtem Klick oeffnen und die Seite in Bildschirmschritten bis unten
 * durchlaufen (nachgeladene Abschnitte), dann kurz auf Netzruhe warten. Bleibt die Seite nicht auf derselben URL,
 * endet das Aufklappen (kein Zurueck). -> {marken, klicks, schritte}.
 */
async function klappeAuf(page, rest, max = 8) {
  const start = page.url();
  const marken = await page.evaluate(aufklappMarken, max).catch(() => 0);
  let klicks = 0;
  for (let i = 0; i < marken && rest() > 1500; i++) {
    try {
      const sel = `[data-gx-auf="${i}"]`;
      // echter Klick; verdeckt (Overlay, Kleber) oder ausserhalb: Klick im DOM als Ersatz
      const ok = await page.click(sel, { timeout: Math.min(1200, rest() - 1000), noWaitAfter: true }).then(() => true, () => false);
      if (!ok && !(await page.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; el.click(); return true; }, sel).catch(() => false))) continue;
      klicks += 1;
      await page.waitForTimeout(250);
    } catch {}
    await page.waitForTimeout(150);
    if (page.url().split("#")[0] !== start.split("#")[0]) return { marken, klicks, schritte: 0, verlassen: true, start: start.split("#")[0] };
  }
  let schritte = 0;
  for (; schritte < 12 && rest() > 1500; schritte++) {
    const unten = await page.evaluate(() => { window.scrollBy(0, window.innerHeight); return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4; }).catch(() => true);
    await page.waitForTimeout(150);
    if (unten) break;
  }
  await page.waitForLoadState("networkidle", { timeout: Math.max(1, Math.min(2500, rest() - 500)) }).catch(() => {});
  if (page.url().split("#")[0] !== start.split("#")[0]) return { marken, klicks, schritte, verlassen: true, start: start.split("#")[0] };
  return { marken, klicks, schritte, start: start.split("#")[0] };
}

/**
 * Rendert url im Headless-Browser. Wirft nie. opts: aktionen, screenshotPfad, sprache,
 * mobil, userAgent, timeoutMs, leerlaufMs, warteFreigabeMs, klickSuchMs (M17.2, Standard 2000), extraHeaders (Objekt; nur an
 * Anfragen an extraHeadersOrigin, die auch von dort ausgehen), extraHeadersOrigin, cookies ([{name,value,domain,path}]),
 * pruefe(url) -> {ok, grund?}. Ergebnis: {ok:true, status, url, html, contentType,
 * gerendert:true, aktionen, screenshot?, cookies, blockiert} | {ok:false, grund}.
 */
export async function standardRender(url, opts = {}) {
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : STANDARD_TIMEOUT_MS;
  const leerlaufMs = Number.isFinite(opts.leerlaufMs) && opts.leerlaufMs >= 0 ? opts.leerlaufMs : STANDARD_LEERLAUF_MS;
  // M17.2: ohne gueltige Option derselbe Standard wie die Konfiguration (Messskripte rufen den Renderer direkt).
  const menschlich = opts.menschlich === true; // M20.3
  const klickSuchMs = Number.isFinite(opts.klickSuchMs) && opts.klickSuchMs >= 0
    ? Math.min(SCHRITT_MAX_MS, Math.floor(opts.klickSuchMs)) : KLICK_SUCH_STANDARD_MS;
  const aktionen = Array.isArray(opts.aktionen) ? opts.aktionen : [];
  const pa = pruefeAktionen(aktionen);
  if (!pa.ok) return { ok: false, grund: pa.grund };
  if (typeof opts.pruefe !== "function") return { ok: false, grund: "render: pruefe fehlt (SSRF-Guard Pflicht)" };
  // M9.2 Korrektur 1: Zieltransport fuer das Browser-Netz (siehe Dateikopf); fehlt er, startet kein Browser.
  let netz = null;
  if (opts.transport === "chrome") {
    if (typeof opts.zielTransport === "function") netz = { attrappe: opts.zielTransport };
    else {
      const t = await ladeTransport();
      if (!t.ok) return { ok: false, grund: t.grund, meldung: t.meldung };
      netz = { wreq: t.mod };
    }
    netz.pinnen = opts.dnsPin !== false;
    netz.mobil = opts.mobil === true;
    netz.pool = new Map(); // ein wreq-Transport je Host+Pin, geschlossen am Ende des Renderns
    // M21: Ausgang des Aufrufs (Mullvad-SOCKS5-Station) - als Funktion, damit ein Wechsel nach Ausfall sofort gilt.
    netz.proxy = typeof opts.proxy === "function" ? opts.proxy : () => (typeof opts.proxy === "string" ? opts.proxy : null);
  }
  const mitZugang = Boolean(opts.extraHeaders && typeof opts.extraHeaders === "object" && Object.keys(opts.extraHeaders).length);
  const eigenNetz = opts.browserNetz === "eigen" && Boolean(netz && netz.wreq) && !mitZugang && typeof opts.anfrageWaechter !== "function";
  const stationFuer = eigenNetz ? netz.proxy : null;
  if (eigenNetz) netz = null;
  let leiter = null;
  // M10: Backend; Brave nur, wenn gefunden und Pruefsumme stimmt - sonst klarer Grund, kein Start, kein Rueckfall.
  const backend = opts.browserBackend === "brave" ? "brave" : "shell";
  let braveExe = null;
  if (backend === "brave") {
    const bv = await pruefeBrave();
    if (!bv.ok) return { ok: false, grund: bv.grund, meldung: bv.meldung, backend };
    braveExe = bv.exe;
  }
  // M16: Steuerbibliothek und Shell-Art vor jedem Start pruefen - klarer Grund, kein Rueckfall, kein Browserstart.
  const steuerung = opts.browserSteuerung === "patchright" ? "patchright" : "playwright";
  if (steuerung === "patchright") {
    const st = ladeSteuerung("patchright");
    if (!st.ok) return { ok: false, grund: st.grund, meldung: st.meldung, backend, steuerung };
  }
  const shellArt = backend === "shell" && opts.shellArt === "chromium" ? "chromium" : "headless-shell";
  let shellExe = null;
  if (shellArt === "chromium") {
    shellExe = findeChromiumVoll();
    if (!shellExe) {
      return { ok: false, grund: "chromium-fehlt", meldung: "volles Chromium nicht gefunden (GX_WEBFETCH_CHROMIUM_VOLL oder ~/.cache/ms-playwright/chromium-<rev>/chrome-linux*/chrome)", backend, steuerung, shellArt };
    }
  }
  // M20.2: WebGL auf der GPU nur mit vollem Chromium, Desktop-Profil und nutzbarer Namensmaske - sonst Software mit
  // Grund (webglGrund), nie der echte GPU-Name und kein Abbruch des Renderns.
  let webgl = "software";
  let webglGrund = null;
  let gpuOrdner = null;
  if (opts.webglArt === "gpu") {
    if (backend === "shell" && shellArt !== "chromium") webglGrund = "gpu-nur-chromium"; // Headless-Shell ohne GPU-Pfad
    else if (opts.mobil === true) webglGrund = "gpu-nicht-mobil";
    else {
      const m = pruefeGpuMaske();
      if (m.ok) { webgl = "gpu"; gpuOrdner = m.ablage; } else webglGrund = m.grund;
    }
  }
  const ende = Date.now() + timeoutMs;
  const rest = () => Math.max(0, ende - Date.now());
  const waechter = typeof opts.anfrageWaechter === "function" ? opts.anfrageWaechter : null; // Agent (Prototyp)
  // M17.1 Zeitprofil: opts.zeiten (nur mit Messschalter zeitprofil) bekommt die Phasen in ms; ohne bleibt alles still.
  const zeiten = opts.zeiten && typeof opts.zeiten === "object" ? opts.zeiten : null;
  if (zeiten) for (const p of ["browserstart", "kontext", "laden", "warten", "freigabe", "aktionen", "auslesen"]) zeiten[p] = zeiten[p] || 0;
  const uhr = () => (zeiten ? performance.now() : 0);
  const buche = (phase, t0) => { if (zeiten) zeiten[phase] += performance.now() - t0; };
  aktiv += 1;
  if (leerlaufTimer) { clearTimeout(leerlaufTimer); leerlaufTimer = null; }
  let kontext = null;
  let fristTimer = null;
  let beendet = false; // Korrektur 3: nach Ende des Renderns oeffnet kein Route-Handler mehr Netz
  const lauf = (async () => {
    const glaetten = opts.browserGlaetten !== false;
    const mobil = opts.mobil === true;
    // M15: was der Prozess selbst tragen muss, damit es in jedem Kontext (Seite, Worker, Shared Worker) gleich ist -
    // Kernzahl (CPU-Zuweisung), UA-Zeile (--user-agent) und Sprachen (--accept-lang). Einmal abgeleitet; Prozess und Kontext nehmen dieselben Werte.
    const land = typeof opts.land === "string" && opts.land ? opts.land : null;
    // M10: Brave nennt seine Marke in sec-ch-ua/userAgentData (UA bleibt Chrome wie bei echtem Brave).
    const marke = backend === "brave" ? "brave" : null;
    const profil = opts.profil && typeof opts.profil === "object" ? opts.profil : {};
    const sprache = typeof opts.sprache === "string" && opts.sprache ? opts.sprache : typeof profil.sprache === "string" ? profil.sprache : null;
    const uaEigen = !mobil && typeof opts.userAgent === "string" && opts.userAgent.trim() && opts.userAgent !== UA_ABRUF ? opts.userAgent : null;
    const profilFuer = (v) => browserProfil({ land, mobil, version: Number(String(v || "").split(".")[0]) || CHROME_HAUPTVERSION, marke });
    const startBp = profilFuer(null); // Sprache, Locale und Zeitzone haengen nicht an der Version
    const locale = (sprache && sprache.split(",")[0].split(";")[0].trim()) || startBp.locale;
    const zeitzone = typeof profil.zeitzone === "string" ? zonenName(profil.zeitzone) : startBp.timezoneId;
    const startKerne = glaetten && Number.isInteger(opts.geraetKerne) ? opts.geraetKerne : glaetten && opts.geraetKerne === undefined ? 8 : 0;
    let t0 = uhr();
    const scharfGewuenscht = backend === "brave" && opts.braveScharf === true && !mobil;
    const startOpts = { ...(opts.start || {}) };
    if (scharfGewuenscht && !(Array.isArray(startOpts.schriften) && startOpts.schriften.length)) startOpts.schriften = [...SCHRIFTEN_GEWOEHNLICH];
    const nativ = scharfGewuenscht && glaetten && eigenNetz && !uaEigen ? { zeitzone, locale } : null;
    const { browser, sandbox: mitSandbox, version: vollVersion, kerneNativ, webgl: webglIst } = await holeBrowser({
      ...startOpts, scharf: scharfGewuenscht, sandbox: opts.sandbox, glaetten, brave: braveExe, kerne: startKerne, steuerung, shellExe, gpu: gpuOrdner,
      nativ, uaArt: nativ ? null : uaEigen ? "e:" + uaEigen : mobil ? "m" : "d",
      uaFuer: (v) => uaEigen || profilFuer(v).userAgent,
      sprachen: ohneQ(sprache || startBp.acceptLanguage),
    });
    buche("browserstart", t0);
    t0 = uhr();
    const sparen = opts.datensparen === true;
    // Agent (Nachmessung K1): im Datensparmodus bleiben Tracker geblockt, aber Kekse leben im fluechtigen Kontext (nur im
    // Speicher, mit dem Rendern verworfen) - Suchformulare mit Sitzungs-/CSRF-Keks (OSM) brauchen sie.
    const keksfrei = sparen && opts.kekseImSpeicher !== true && !eigenNetz;
    const refererNurEigen = sparen && opts.kekseImSpeicher !== true; // Datensparmodus, auch im eigenen Netz
    const hauptVersion = Number(String(vollVersion || "").split(".")[0]) || CHROME_HAUPTVERSION;
    const bp = profilFuer(vollVersion);
    // Ein Accept-Language fuer Dokument und Unterressourcen (Review M7.1 #10).
    const acceptLanguage = sprache || bp.acceptLanguage;
    const fenster = Number.isInteger(profil.breite) && Number.isInteger(profil.hoehe) ? { width: profil.breite, height: profil.hoehe } : bp.viewport;
    const userAgent = uaEigen || bp.userAgent;
    const extraOrigin = typeof opts.extraHeadersOrigin === "string" ? opts.extraHeadersOrigin : null;
    const extra = opts.extraHeaders && typeof opts.extraHeaders === "object" ? opts.extraHeaders : {};
    const hauptHosts = new Set();
    const trackerZiele = new Set();
    if (eigenNetz) {
      // Tracker auch als Ziel einer Weiterleitung (die sieht nur der Durchleiter): nach der Antwort des Hauptdokuments kein Host der
      // Liste, ausser derselben Site und Hosts, zu denen die Seite selbst navigiert (hauptHosts).
      const pruefeHost = async (u) => {
        if (sparen && dokStatus !== null && !(dokStatus >= 300 && dokStatus < 400) && istTracker(u) === "host" && !hauptHosts.has(new URL(u).hostname) && !gleicheSite(u, page ? page.url() : url)) { trackerZiele.add(u); return { ok: false, grund: "tracker" }; }
        return opts.pruefe(u);
      };
      leiter = await starteDurchleiter({ pruefe: pruefeHost, proxy: stationFuer });
      if (beendet) { await leiter.schliesse(); throw new Error("beendet"); } // Frist schon abgelaufen: kein Netz mehr
    }
    kontext = await browser.newContext({
      ...(leiter ? { proxy: { server: leiter.server } } : {}),
      ...(nativ ? {} : { userAgent, locale, timezoneId: zeitzone,
        extraHTTPHeaders: { "accept-language": acceptLanguage } }),
      viewport: mobil ? bp.viewport : fenster,
      screen: mobil ? bp.screen : { width: Math.max(bp.screen.width, fenster.width), height: Math.max(bp.screen.height, fenster.height) },
      deviceScaleFactor: Number.isFinite(profil.dpr) ? profil.dpr : bp.deviceScaleFactor,
      colorScheme: sparen ? "light" : undefined,
      isMobile: mobil,
      hasTouch: mobil,
      // "block" ersetzt navigator.serviceWorker.register durch eine eigene Funktion - fuer jede Seite sichtbar. Mit eigenem
      // Browser-Netz prueft der Durchleiter auch die Verbindungen eines Service Workers; er lebt nur in diesem Kontext.
      // Agent: ein Service Worker, der Anfragen durchreicht, verdeckte dem Waechter Navigation und POST - dort bleibt er aus.
      serviceWorkers: nativ && !waechter ? "allow" : "block",
      acceptDownloads: false, // keine Downloads (Agent: Review K1 H9; Audit T2: sonst Zwischendatei im Temp-Ordner)
    });
    const ueberschreibung = glaetten && !uaEigen && !nativ ? uaUeberschreibung(bp, vollVersion, acceptLanguage, mobil) : null;
    // M15: mit CPU-Zuweisung ist die Kernzahl schon echt (kerneNativ) - der CDP-Override bleibt nur als Rueckfall, wenn die
    // gewuenschte Zahl nicht unter der echten liegt oder taskset fehlt (dann wie M13 nur auf der Seite, nicht im Worker).
    // Brave nativ: nie ueberschreiben - der Override gilt nur auf der Seite und widerspraeche ihren Workern.
    const geraetKerne = kerneNativ || nativ ? 0 : startKerne;
    const glaetteSeite = glaetteJedeSeite(kontext, ueberschreibung, geraetKerne);
    const deckeSeite = deckeJedeSeite(kontext, ueberschreibung);
    if (ueberschreibung) profilJeBrowser.set(browser, ueberschreibung);
    const nutzerZiele = new Set([url]); // Adresszeile: sec-fetch-site none, sec-fetch-user ?1 (auch nach Weiterleitung)
    const kopfInfo = { land, mobil, version: hauptVersion, marke, userAgent, uaEigen: Boolean(uaEigen), acceptLanguage, seite: () => page, nutzerZiele, kodierung: Boolean(netz) };
    if (netz) netz.glaetten = glaetten;
    // Haerten (tagesKekse): Kekse im fluechtigen Kontext auch im Datensparmodus (nur im Speicher, kekseImSpeicher).
    if ((!sparen || opts.kekseImSpeicher === true) && Array.isArray(opts.cookies) && opts.cookies.length) await kontext.addCookies(opts.cookies);
    if (keksfrei) {
      // Keine Cookies: auch per JavaScript gesetzte bleiben wirkungslos (Datenschutz, keine Tarnung).
      await kontext.addInitScript(() => {
        try { Object.defineProperty(Document.prototype, "cookie", { get: () => "", set: () => true, configurable: true }); } catch {}
        try { Object.defineProperty(window, "cookieStore", { get: () => undefined, configurable: true }); } catch {} // Cookie Store API (Review M7.1 #2)
      });
    }
    let tracker = 0;
    const blockiert = [];
    let page = null;
    let umleitung = null; // Weiterleitung des Hauptdokuments, die der Browser als Navigation nachholt
    let dokStatus = null;
    let dokRoh = null; // H3: Rohbytes des Hauptdokuments wie vom Transport geliefert (roh_sha256)
    const erlaubt = async (ziel) => {
      let ok;
      try { ok = await opts.pruefe(ziel); } catch (e) { ok = { ok: false, grund: msg(e) }; }
      if (ok && ok.ok === true) return ok; // traegt bei pruefeFuerRender die geprueften Adressen (Pin)
      blockiert.push(ziel);
      return null;
    };
    const mitAnmeldung = Boolean(extraOrigin && Object.keys(extra).length) || (opts.ohneAnmeldung !== true && Array.isArray(opts.cookies) && opts.cookies.length > 0);
    const kopfFuer = (ziel, req) => {
      if (!extraOrigin || !Object.keys(extra).length) return undefined;
      return originVon(ziel) === extraOrigin && originVon(req.url()) === extraOrigin ? { ...req.headers(), ...extra } : undefined;
    };
    // Jede Anfrage: Pruefung, dann route.fetch OHNE automatische Weiterleitung. Weiterleitungen
    // folgen wir selbst (jedes Ziel wieder durch pruefe): bei Unterressourcen bis 5 Spruenge,
    // beim Hauptdokument als Navigation ueber eine Weiterleitungsseite (ein 3xx-fulfill
    // haengt in Chromium), damit Adresse und Basis der Seite stimmen.
    await kontext.route("**/*", async (route) => {
      const req = route.request();
      try {
        if (beendet) return await route.abort("failed");
        if (!opts.screenshotPfad && GEBLOCKT_OHNE_BILD.has(req.resourceType())) return await route.abort("blockedbyclient");
        const hauptDok = page !== null && req.isNavigationRequest() && req.frame() === page.mainFrame();
        // Agent (Prototyp): Netzschicht des Agenten - Hauptdokument nur auf erlaubten Sites, kein Absenden ohne Erlaubnis.
        if (waechter) {
          let g;
          try { let neben = false;
          try { neben = page !== null && req.isNavigationRequest() && req.frame().page() !== page; } catch {}
          g = waechter({ url: req.url(), methode: req.method(), hauptDok, nebenSeite: neben, navigation: req.isNavigationRequest(), art: req.resourceType(), koerper: req.postData() }); } catch { g = "agent: waechter-fehler"; }
          if (g) { blockiert.push(req.url()); return await route.abort("blockedbyclient"); }
        }
        if (sparen && req.resourceType() === "ping") {
          tracker += 1;
          return await route.abort("blockedbyclient");
        }
        // browserNetz "eigen": der Browser holt selbst (Durchleiter prueft und pinnt jede Verbindung); hier bleiben nur
        // der Tracker-Block (Zugangskoepfe: siehe eigenNetz, Referer: siehe refererEigen).
        if (leiter) {
          const ziel = req.url();
          const art = sparen && !hauptDok ? istTracker(ziel) : false;
          if (art === "pfad" || (art === "host" && !gleicheSite(ziel, page ? page.url() : url))) {
            tracker += 1;
            return await route.abort("blockedbyclient");
          }
          if (hauptDok) hauptHosts.add(new URL(ziel).hostname);
          return await route.continue();
        }
        let ziel = req.url();
        const kette = [];
        // Korrektur 3: alle Ahnen-Rahmen (nicht nur der direkte) zaehlen fuer SameSite; Methode/Koerper folgen den
        // Weiterleitungsregeln (303 -> GET, 301/302 bei POST -> GET wie Chrome); credentials "omit" wird an Sprung 0
        // erkannt (Chromium liess einen Keks weg, der sonst galte) und gilt dann fuer alle Spruenge.
        const ahnen = [];
        try { for (let f = req.frame(); f; f = f.parentFrame()) ahnen.push(f.url()); } catch {}
        let methode = req.method();
        let koerper = req.postDataBuffer();
        let ohneKoerper = false;
        let ohneKekse = false;
        let refererWeg = false;
        for (let sprung = 0; sprung <= 5; sprung++) {
          kette.push(ziel);
          const freigabe = await erlaubt(ziel);
          if (!freigabe) return await route.abort("blockedbyclient");
          if (beendet) return await route.abort("failed");
          // Tracker: nie das Hauptdokument und nie Anfragen derselben Site (Review M7.1 #6: sonst
          // waeren z. B. die Seiten von segment.com selbst unerreichbar).
          const art = sparen && !hauptDok ? istTracker(ziel) : false;
          if (art === "pfad" || (art === "host" && !gleicheSite(ziel, page ? page.url() : url))) {
            tracker += 1;
            return await route.abort("blockedbyclient");
          }
          let kopf = kopfFuer(ziel, req);
          if (glaetten) kopf = { ...browserKopf(req, ziel, kette.slice(0, -1), kopfInfo), ...(kopf ? extra : {}) };
          if (ohneKoerper) kopf = ohneKoerperKoepfe(kopf || req.headers());
          // Korrektur 1 (Fund 5): Referer eines Weiterleitungssprungs wie strict-origin-when-cross-origin - fremder Ursprung
          // nur der Ursprung, https -> http keiner (Chromium setzte ihn nur fuer Sprung 0).
          // Korrektur 2 (Fund 4): einmal weggefallen (https -> http) bleibt er weg, auch wenn die Kette zu https zurueckkehrt
          // (Chromium rechnet vom vorigen Sprung weiter). Grenzen (README): Rueckkehr zum eigenen Ursprung traegt wieder den
          // vollen Referer, die Referrer-Policy der Seite wird nicht gelesen.
          if (glaetten && sprung > 0 && kopf && typeof kopf.referer === "string" && (refererWeg || originVon(kopf.referer) !== originVon(ziel))) {
            kopf = { ...kopf };
            if (refererWeg || (/^https:/i.test(kopf.referer) && !/^https:/i.test(ziel))) { delete kopf.referer; refererWeg = true; }
            else kopf.referer = originVon(kopf.referer) + "/";
          }
          let antwort;
          if (keksfrei) {
            kopf = { ...(kopf || req.headers()) };
            const zugangsKeks = kopfFuer(ziel, req) && typeof extra.cookie === "string" ? extra.cookie : null;
            delete kopf.cookie;
            if (zugangsKeks) kopf.cookie = zugangsKeks;
            if (kopf.referer && originVon(kopf.referer) !== originVon(ziel)) delete kopf.referer;
            if (acceptLanguage) kopf["accept-language"] = acceptLanguage;
            antwort = netz
              ? await holeUeberTransport(netz, ziel, methode, kopf, koerper, rest(), freigabe.adressen)
              : await holeOhneKekse(ziel, methode, koerper, kopf, rest());
            if (netz) antwort.kekse = []; // Datensparmodus: Set-Cookie nie an den Browser
          } else if (netz) {
            const browserKeks = req.headers().cookie;
            kopf = { ...(kopf || req.headers()) };
            const zugang = kopfFuer(ziel, req) && typeof extra.cookie === "string" && extra.cookie ? extra.cookie : null;
            delete kopf.cookie;
            const beteiligte = [...kette, page ? page.url() : url, ...ahnen];
            const jar = sprung === 0
              ? browserKeks
              : ohneKekse ? null : await keksKopfFuerSprung(kontext, ziel, [...kette, page ? page.url() : url, ...ahnen]);
            const keks = [jar, zugang].filter(Boolean).join("; ");
            if (keks) kopf.cookie = keks;
            antwort = await holeUeberTransport(netz, ziel, methode, kopf, koerper, rest(), freigabe.adressen);
            // credentials "omit" (bzw. same-origin bei fremdem Origin): Chromium sendete an Sprung 0 keinen Keks, obwohl
            // einer galte - dann auch in den Zwischenspruengen keine Kekse senden und keine setzen.
            if (sprung === 0 && !browserKeks && antwort.status >= 300 && antwort.status < 400) {
              ohneKekse = (await keksKopfFuerSprung(kontext, ziel, beteiligte)) !== "";
            }
            if (ohneKekse && ziel !== req.url()) antwort.kekse = [];
            // Set-Cookie: fuer die Anfrageadresse selbst per fulfill (der Browser wertet es aus), nach einer
            // Weiterleitung fuer die Adresse, die es gesetzt hat (addCookies) - sonst landete es beim falschen Host.
            if (ziel !== req.url() && antwort.kekse.length) { await merkeKekse(kontext, antwort.kekse, ziel, alleAufHost(ziel, beteiligte)); antwort.kekse = []; }
          } else {
            antwort = await route.fetch({ url: ziel, maxRedirects: 0, timeout: Math.max(1, rest()), ...(methode !== req.method() ? { method: methode } : {}),
              ...(ohneKoerper ? { postData: Buffer.alloc(0) } : {}), ...(kopf ? { headers: kopf } : {}) });
          }
          const st = netz ? antwort.status : antwort.status();
          const kopfAntwort = netz ? antwort.headers : antwort.headers();
          const ort = st >= 300 && st < 400 ? kopfAntwort["location"] : null;
          if (!ort) {
            if (hauptDok) {
              dokStatus = st;
              try {
                const b = typeof antwort.body === "function" ? await antwort.body() : antwort.body;
                dokRoh = Buffer.isBuffer(b) ? b : b instanceof Uint8Array ? Buffer.from(b) : typeof b === "string" ? Buffer.from(b, "utf8") : null;
              } catch { dokRoh = null; }
            }
            if (netz) {
              const h = { ...kopfAntwort };
              if (antwort.kekse.length) h["set-cookie"] = antwort.kekse.join("\n");
              return await route.fulfill({ status: st, headers: h, body: antwort.body });
            }
            return await (keksfrei ? route.fulfill({ status: st, headers: antwort.headers(), body: antwort.body }) : route.fulfill({ response: antwort }));
          }
          const weiter = new URL(ort, ziel).href;
          if (hauptDok) {
            if (!(await erlaubt(weiter))) return await route.abort("blockedbyclient");
            if (waechter && waechter({ url: weiter, methode: "GET", hauptDok: true, art: "document", koerper: null })) { blockiert.push(weiter); return await route.abort("blockedbyclient"); }
            umleitung = weiter;
            nutzerZiele.add(weiter);
            const attr = weiter.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
            // Cookies der Weiterleitung (z. B. Einwilligung gespeichert) gehen mit an den Browser.
            const kekse = netz ? antwort.kekse : antwort.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value);
            return await route.fulfill({
              status: 200,
              contentType: "text/html",
              headers: kekse.length && !keksfrei ? { "set-cookie": kekse.join("\n") } : {},
              body: `<!doctype html><meta http-equiv="refresh" content="0;url=${attr}">`,
            });
          }
          // Korrektur 1: Set-Cookie einer Unterressourcen-Weiterleitung gehoert der Adresse, die sie gesetzt hat.
          if (netz && antwort.kekse.length && !ohneKekse) {
            await merkeKekse(kontext, antwort.kekse, ziel, alleAufHost(ziel, [...kette, page ? page.url() : url, ...ahnen]));
          }
          // Review M7 (B3): Unterressourcen folgen nur Weiterleitungen im selben Origin - sonst
          // laese ein fremder Frame Antworten von A unter seiner eigenen Adresse.
          // (Folge-Review: ohne Zugang/Sitzung ist das unkritisch - dann je Sprung mit pruefe folgen.)
          if (mitAnmeldung && originVon(weiter) !== originVon(req.url())) return await route.abort("blockedbyclient");
          // Korrektur 3 (Hinweis 7 seit M7): 303 -> GET ohne Koerper (ausser HEAD); 301/302 bei POST -> GET wie Chrome.
          if (st === 303 ? methode !== "GET" && methode !== "HEAD" : (st === 301 || st === 302) && methode === "POST") {
            methode = "GET";
            koerper = null;
            ohneKoerper = true;
          }
          ziel = weiter;
        }
        return await route.abort("failed"); // zu viele Weiterleitungen
      } catch (e) {
        if (/transport-pool voll/.test(msg(e))) blockiert.push(req.url()); // Nachtrag K3b: Obergrenze sichtbar
        try { await route.abort("failed"); } catch {}
      }
    });
    page = await kontext.newPage();
    if (nativ) { await cacheAnlassen(page); kontext.on("page", (s) => { cacheAnlassen(s); }); } // auch Popups
    if (leiter && refererNurEigen) await refererEigen(kontext, page);
    let letzteDok = null; // browserNetz "eigen": Antwort des Hauptdokuments (Status, Rohbytes)
    if (leiter) page.on("response", (r) => { try { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) { dokStatus = r.status(); letzteDok = r; } } catch {} });
    await glaetteSeite(page); // M9.4 UA-Override und M13 Kernzahl (nichts, wenn beides aus)
    await deckeSeite(page); // M15 dasselbe Profil in den Workern der Seite
    buche("kontext", t0);
    t0 = uhr();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: Math.max(1, rest()) });
    for (let i = 0; i < 6 && umleitung; i++) {
      const z = umleitung;
      umleitung = null;
      await page.waitForURL((u) => u.href === z, { waitUntil: "domcontentloaded", timeout: Math.max(1, rest()) });
    }
    buche("laden", t0);
    t0 = uhr();
    // M20.3: mit browserMenschlich ein paar Mausbewegungen, waehrend ohnehin auf Netzruhe gewartet wird.
    const ruhe = { aus: false };
    const praesenz = menschlich ? mausPraesenz(page, Math.min(1500, rest()), ruhe).catch(() => {}) : null;
    await page.waitForLoadState("networkidle", { timeout: Math.max(1, Math.min(5000, rest())) }).catch(() => {});
    ruhe.aus = true;
    if (praesenz) await praesenz;
    buche("warten", t0);
    if (opts.nachladen === true) {
      if (zeiten) zeiten.nachladen = zeiten.nachladen || 0;
      t0 = uhr();
      await warteAufInhalt(page, rest).catch(() => {});
      buche("nachladen", t0);
    }
    t0 = uhr();
    if (Number.isFinite(opts.warteFreigabeMs) && opts.warteFreigabeMs > 0) {
      // M20.3: waehrend des Wartens auf die Freigabe einer Bot-Sperre bewegt sich die Maus weiter (Sensor-Skripte).
      let freigabeAus = false;
      const unruhe = menschlich ? (async () => {
        const stopp = { get aus() { return freigabeAus; } };
        while (!freigabeAus && rest() > 600) {
          await mausPraesenz(page, Math.min(1200, rest() - 300), stopp).catch(() => {});
          if (!freigabeAus) await schlaf(zufall(200, 600));
        }
      })() : null;
      await page
        .waitForFunction(
          (quelle) => !new RegExp(quelle, "i").test(document.title + " " + document.documentElement.outerHTML.slice(0, 50000)),
          CHALLENGE_RE.source,
          { polling: 500, timeout: Math.max(1, Math.min(opts.warteFreigabeMs, rest())) }
        )
        .catch(() => {});
      freigabeAus = true;
      if (unruhe) await unruhe;
      await page.waitForLoadState("networkidle", { timeout: Math.max(1, Math.min(3000, rest())) }).catch(() => {});
    }
    buche("freigabe", t0);
    t0 = uhr();
    const protokoll = [];
    for (let i = 0; i < aktionen.length; i++) {
      const s = aktionen[i];
      const typ = TYPEN.find((t) => t in s);
      try {
        await fuehreAus(page, s, rest, klickSuchMs, menschlich);
        protokoll.push({ i: i + 1, typ, ok: true });
      } catch (e) {
        protokoll.push({ i: i + 1, typ, ok: false, grund: msg(e).split("\n")[0] });
      }
      if (rest() <= 0) break;
    }
    let agentErg = null;
    buche("aktionen", t0);
    t0 = uhr();
    if (aktionen.length) await page.waitForLoadState("networkidle", { timeout: Math.max(1, Math.min(2000, rest())) }).catch(() => {});
    buche("warten", t0);
    t0 = uhr();
    let screenshot;
    if (opts.screenshotPfad) {
      fs.mkdirSync(path.dirname(opts.screenshotPfad), { recursive: true });
      await page.screenshot({ path: opts.screenshotPfad, timeout: Math.max(1, rest()) });
      screenshot = opts.screenshotPfad;
    }
    // M9.6 Softlock: Overlays/Modals/Cookie-Waende per DOM entfernen und Scroll-Sperren loesen, bevor das HTML
    // extrahiert wird - kein Klick, keine Eingabe, keine Zusatzanfrage. Fehler hier sind kein Renderfehler.
    // Datenblatt Weg 3: eingeklappte Reiter und nachgeladene Bereiche oeffnen (nur mit opts.aufklappen).
    let aufgeklappt = null;
    if (opts.aufklappen === true) {
      if (zeiten) zeiten.aufklappen = zeiten.aufklappen || 0;
      t0 = uhr();
      aufgeklappt = await klappeAuf(page, rest).catch(() => null);
      buche("aufklappen", t0);
      t0 = uhr();
      // Seite verlassen (Klick hat navigiert): nichts von der fremden Seite liefern
      if (aufgeklappt && aufgeklappt.verlassen) {
        return { ok: false, grund: "render: aufklappen hat die Seite verlassen" };
      }
    }
    const softlock = await page.evaluate(entsperreDom).catch(() => false);
    let html = await page.content();
    // Runde 3: grosse App-Seiten (YouTube) bestehen vor allem aus Skript- und Zeichendaten; vor dem Kappen fallen sie weg
    // (JSON-LD bleibt), damit der sichtbare Text am Seitenende nicht abgeschnitten wird.
    if (html.length > HTML_KAPPE_ZEICHEN) {
      const ganz = html;
      html = paareErsetzen(ganz, "script|style|svg", (p) => (/ld\+json/i.test(ganz.slice(p.attrStart, p.attrEnde)) ? ganz.slice(p.start, p.ende) : ""), { auf: "tag" }).slice(0, HTML_KAPPE_ZEICHEN);
    }
    // Review M7 (W5): nur Cookies, die fuer die Startadresse gelten - keine fremden Domains. Korrektur 2: streng nach
    // keksPasst (Playwrights eigener Filter gibt host-only-Kekse auch an Subdomains und Pfade ohne Grenze).
    let cookies;
    if (opts.cookiesZurueck) {
      let start = null;
      try { start = new URL(url); } catch {}
      cookies = start ? (await kontext.cookies(url)).filter((c) => keksPasst(c, start)) : [];
    }
    if (leiter) {
      blockiert.push(...leiter.blockiert.filter((u) => !trackerZiele.has(u)));
      tracker += trackerZiele.size;
      if (letzteDok && !dokRoh) { try { dokRoh = await letzteDok.body(); } catch { dokRoh = null; } }
    }
    const erg = {
      ok: true,
      status: dokStatus,
      url: page.url(),
      html,
      contentType: "text/html",
      gerendert: true,
      aktionen: protokoll,
      blockiert,
      tracker,
      sandbox: mitSandbox,
      backend,
      steuerung,
    };
    if (backend === "shell") erg.shellArt = shellArt;
    // M20.2: nur wenn GPU verlangt war (Bestandsvergleiche der Antwort bleiben ohne Schalter unveraendert).
    if (opts.webglArt === "gpu") {
      // M20.2: Startprobe gescheitert -> Software mit Grund gpu-ausfall.
      if (webgl === "gpu" && webglIst !== "gpu") { webgl = "software"; webglGrund = "gpu-ausfall"; }
      erg.webgl = webgl;
      if (webglGrund) erg.webglGrund = webglGrund;
    }
    if (leiter) erg.netz = "eigen";
    if (screenshot) erg.screenshot = screenshot;
    // H3: nicht aufzaehlbar - Bestandsvergleiche der Render-Antwort bleiben unveraendert.
    if (dokRoh) Object.defineProperty(erg, "roh", { value: dokRoh, enumerable: false, configurable: true, writable: true });
    if (cookies) erg.cookies = cookies;
    if (softlock === true) erg.softlock = true;
    if (aufgeklappt) erg.aufgeklappt = aufgeklappt;
    if (agentErg) erg.agent = agentErg;
    buche("auslesen", t0);
    return erg;
  })();
  const frist = new Promise((resolve) => {
    fristTimer = setTimeout(() => resolve({ ok: false, grund: `render: Zeitkappe ${timeoutMs} ms` }), timeoutMs + 2000);
  });
  // Audit S1: faellt der VPN-Tunnel, endet das Rendern sofort - auch offene Verbindungen der Seite (HTTP/2) schliessen.
  let abrissMelden = null;
  const abriss = new Promise((resolve) => { if (opts.beiAbriss instanceof Set) opts.beiAbriss.add(abrissMelden = () => resolve({ ok: false, grund: "vpn-tunnel fehlt (waehrend des Renderns)" })); });
  try {
    return await Promise.race([lauf.catch((e) => ({ ok: false, grund: "render: " + msg(e).split("\n")[0] })), frist, abriss]);
  } finally {
    if (abrissMelden) opts.beiAbriss.delete(abrissMelden);
    // Korrektur 3: zuerst als beendet markieren (kein Handler holt mehr), dann Pool zu (keine neuen Transporte, laufende
    // Abrufe per AbortSignal abgebrochen - Nachtrag K3b) - im
    // Erfolgs-, Fehler- und Fristweg. Laeuft lauf nach der Frist weiter, schliesst er seinen Kontext beim Ende selbst.
    beendet = true;
    clearTimeout(fristTimer);
    if (netz && netz.pool) await schliessePool(netz.pool);
    if (leiter) await leiter.schliesse();
    lauf.then(() => {}, () => {}).then(() => (kontext ? kontext.close().catch(() => {}) : null));
    if (kontext) { try { await kontext.close(); } catch {} }
    aktiv -= 1;
    planeLeerlauf(leerlaufMs);
  }
}

