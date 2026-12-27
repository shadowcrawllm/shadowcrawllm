
export const CHROME_HAUPTVERSION = 149;
export const CHROME_STAND = "2026-12-01";
export function versionNorm(version) {
  const v = Number(version);
  return Number.isInteger(v) && v >= 100 && v <= 999 ? v : CHROME_HAUPTVERSION;
}
export const PLATTFORM = "Linux";

// UA-Reduktion (seit Chrome 101/110): nur die Hauptversion, Desktop-Linux immer "X11; Linux x86_64" (auch auf
// aarch64), Android immer "Android 10; K".
const uaDesktop = (v) => `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
const uaMobil = (v) => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`;

/**
 * Markenliste wie Chrome sie aus der Hauptversion erzeugt (GREASE-Algorithmus, components/embedder_support
 * user_agent_utils): Not<c1>A<c2>Brand mit Zeichen und Version aus dem Seed, Reihenfolge aus seed % 6.
 * Fuer 158 ergibt das "Chromium", "Not.A/Brand";v="24", "Google Chrome" - wie die Formvorlage; fuer 149
 * "Google Chrome", "Chromium", "Not)A;Brand";v="24" - wie die Standardkoepfe von wreq-js chrome_149.
 * gx-webfetch M10: opts.marke "brave" ersetzt "Google Chrome" durch "Brave" (gleiche Position und Version, wie echtes
 * Brave 158: "Chromium", "Not.A/Brand";v="24", "Brave"); ohne marke unveraendert.
 */
export function marken(v = CHROME_HAUPTVERSION, { marke = null } = {}) {
  const zeichen = [" ", "(", ":", "-", ".", "/", ")", ";", "=", "?", "_"];
  const versionen = ["8", "99", "24"];
  const reihen = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const grease = { brand: `Not${zeichen[v % 11]}A${zeichen[(v + 1) % 11]}Brand`, version: versionen[v % 3] };
  const liste = [];
  const [a, b, c] = reihen[v % 6];
  liste[a] = grease;
  liste[b] = { brand: "Chromium", version: String(v) };
  liste[c] = { brand: markenName(marke), version: String(v) };
  return liste;
}
/** M10: Herstellermarke der Markenliste; nur "brave" kennt eine Abweichung, alles andere bleibt Google Chrome. */
const markenName = (marke) => (marke === "brave" ? "Brave" : "Google Chrome");
const secChUa = (v, marke = null) => marken(v, { marke }).map((m) => `"${m.brand}";v="${m.version}"`).join(", ");

/** Kodierungen wie Chrome; wer zstd nicht entpacken kann, ueberschreibt accept-encoding (kopfzeilen ueberschrieben). */
export const ACCEPT_ENCODING = "gzip, deflate, br, zstd";
// Aenderungsantrag Accept/image/jxl (aus M9.2, entschieden in gx-webfetch M9.4): EIN Accept fuer beide Versionen, mit
// image/jxl. Gemessen senden Chrome 158 (Formvorlage) und die Headless-Shell 158 (test/fixtures/m9/ist/chromium-direkt)
// image/jxl - der Browserpfad (158) ist damit stimmig. Fuer 149 gibt es keinen Mitschnitt eines echten Chrome, nur die
// Standardkoepfe von wreq-js (eine Nachbildung); P4 (eingefroren) verlangt die Formvorlage. Darum keine Weiche je
// Version; offene Abweichung nur im Abrufpfad (UA 149 + jxl), Pflege: mit einem echten Chrome-149-Mitschnitt neu entscheiden.
const ACCEPT_NAVIGATION =
  "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7";

/**
 * Land -> [Sprache, Zeitzone]; Accept-Language ist "<sprache>,<kurz>;q=0.9" (eine Sprache, wie ein frisch
 * eingerichteter Chrome im Land). Laender der gaengigen VPN-Exits; alles andere faellt auf en-US/UTC zurueck.
 * US-Exits bekommen America/New_York (eine Zone je Land, Stadt bleibt unbeachtet).
 */
const LAENDER = Object.freeze({
  AL: ["sq-AL", "Europe/Tirane"], AR: ["es-AR", "America/Argentina/Buenos_Aires"], AT: ["de-AT", "Europe/Vienna"],
  AU: ["en-AU", "Australia/Sydney"], BE: ["nl-BE", "Europe/Brussels"], BG: ["bg-BG", "Europe/Sofia"],
  BR: ["pt-BR", "America/Sao_Paulo"], CA: ["en-CA", "America/Toronto"], CH: ["de-CH", "Europe/Zurich"],
  CL: ["es-CL", "America/Santiago"], CO: ["es-CO", "America/Bogota"], CY: ["el-CY", "Asia/Nicosia"],
  CZ: ["cs-CZ", "Europe/Prague"], DE: ["de-DE", "Europe/Berlin"], DK: ["da-DK", "Europe/Copenhagen"],
  EE: ["et-EE", "Europe/Tallinn"], ES: ["es-ES", "Europe/Madrid"], FI: ["fi-FI", "Europe/Helsinki"],
  FR: ["fr-FR", "Europe/Paris"], GB: ["en-GB", "Europe/London"], GR: ["el-GR", "Europe/Athens"],
  HK: ["zh-HK", "Asia/Hong_Kong"], HR: ["hr-HR", "Europe/Zagreb"], HU: ["hu-HU", "Europe/Budapest"],
  ID: ["id-ID", "Asia/Jakarta"], IE: ["en-IE", "Europe/Dublin"], IL: ["he-IL", "Asia/Jerusalem"],
  IT: ["it-IT", "Europe/Rome"], JP: ["ja-JP", "Asia/Tokyo"], MX: ["es-MX", "America/Mexico_City"],
  MY: ["ms-MY", "Asia/Kuala_Lumpur"], NG: ["en-NG", "Africa/Lagos"], NL: ["nl-NL", "Europe/Amsterdam"],
  NO: ["nb-NO", "Europe/Oslo"], NZ: ["en-NZ", "Pacific/Auckland"], PE: ["es-PE", "America/Lima"],
  PH: ["en-PH", "Asia/Manila"], PL: ["pl-PL", "Europe/Warsaw"], PT: ["pt-PT", "Europe/Lisbon"],
  RO: ["ro-RO", "Europe/Bucharest"], RS: ["sr-RS", "Europe/Belgrade"], SE: ["sv-SE", "Europe/Stockholm"],
  SG: ["en-SG", "Asia/Singapore"], SI: ["sl-SI", "Europe/Ljubljana"], SK: ["sk-SK", "Europe/Bratislava"],
  TH: ["th-TH", "Asia/Bangkok"], TR: ["tr-TR", "Europe/Istanbul"], UA: ["uk-UA", "Europe/Kyiv"],
  US: ["en-US", "America/New_York"], ZA: ["en-ZA", "Africa/Johannesburg"],
});
const RUECKFALL = Object.freeze(["en-US", "UTC"]);
export const LAENDER_BEKANNT = Object.freeze(Object.keys(LAENDER));

const landNorm = (land) => (typeof land === "string" && Object.hasOwn(LAENDER, land.trim().toUpperCase()) ? land.trim().toUpperCase() : null);

export function landAusExit(knoten) {
  if (typeof knoten !== "string" || !knoten) return null;
  const m = /(?:^|[^a-z0-9-])([a-z]{2})-[a-z]{3}-(?:wg|ovpn|br|wireguard|openvpn)-?\d+\b/i.exec(knoten.slice(0, 2000));
  return m ? landNorm(m[1]) : null;
}

/** Land -> {land, sprache, acceptLanguage, zeitzone}; unbekannt/null -> en-US, "en-US,en;q=0.9", UTC (land null). */
export function profilFuerLand(land) {
  const l = landNorm(land);
  const [sprache, zeitzone] = l ? LAENDER[l] : RUECKFALL;
  return { land: l, sprache, acceptLanguage: `${sprache},${sprache.split("-")[0]};q=0.9`, zeitzone };
}

export const ARTEN = Object.freeze(["navigation", "pdf", "text", "api"]);

/**
 * Kopfzeilen einer Anfrageart -> [[name, wert], ...] in Chrome-Reihenfolge.
 * opts: land (Profil, sonst Rueckfall), mobil (Android derselben Version), version (M9.4, Standard CHROME_HAUPTVERSION),
 * marke (M10: "brave" -> Brave-Marke in sec-ch-ua, UA bleibt Chrome wie bei echtem Brave), ueberschrieben ({name: wert}, wert null
 * streicht den Kopf; unbekannte Namen haengen hinten an). Ein ueberschriebener user-agent streicht die Client Hints
 * (sec-ch-ua*), damit kein fremder UA mit Chrome-Hints zusammen auftritt.
 */
export function kopfzeilen(art = "navigation", { land = null, mobil = false, ueberschrieben = null, version = null, marke = null } = {}) {
  const v = versionNorm(version);
  const p = profilFuerLand(land);
  const ch = [
    ["sec-ch-ua", secChUa(v, marke)],
    ["sec-ch-ua-mobile", mobil ? "?1" : "?0"],
    ["sec-ch-ua-platform", mobil ? "\"Android\"" : `"${PLATTFORM}"`],
  ];
  const ua = ["user-agent", mobil ? uaMobil(v) : uaDesktop(v)];
  if (!ARTEN.includes(art)) throw new RangeError("kopfzeilen: unbekannte Anfrageart " + String(art));
  const ohneGeste = art === "text" || art === "api";
  let zeilen = [
    ...ch,
    ["upgrade-insecure-requests", "1"],
    ua,
    ["accept", ACCEPT_NAVIGATION],
    ["sec-fetch-site", "none"], ["sec-fetch-mode", "navigate"],
    ...(ohneGeste ? [] : [["sec-fetch-user", "?1"]]),
    ["sec-fetch-dest", "document"],
    ["accept-encoding", ACCEPT_ENCODING], ["accept-language", p.acceptLanguage], ["priority", "u=0, i"],
  ];
  if (ueberschrieben && typeof ueberschrieben === "object") {
    const neu = new Map(Object.entries(ueberschrieben).map(([k, w]) => [k.toLowerCase(), w]));
    const fremderUa = typeof neu.get("user-agent") === "string" && neu.get("user-agent") !== ua[1];
    zeilen = zeilen
      .filter(([n]) => !(fremderUa && n.startsWith("sec-ch-ua")))
      .map(([n, w]) => [n, neu.has(n) ? neu.get(n) : w]);
    for (const [n, w] of neu) if (!zeilen.some(([k]) => k === n)) zeilen.push([n, w]);
    zeilen = zeilen.filter(([, w]) => typeof w === "string");
  }
  return zeilen;
}

/** Kopfzeilen als Objekt (Einfuegereihenfolge = Chrome-Reihenfolge) fuer node:http/fetch. */
export const kopfObjekt = (art, opts) => Object.fromEntries(kopfzeilen(art, opts));

// Schreibweise, die Chrome ueber HTTP/1.1 sendet (Mitschnitt Chrome 158 Headless-Shell am Echo, 01.12.2026): die
// Client Hints (sec-ch-ua*) bleiben klein, die klassischen Koepfe sind gross geschrieben. HTTP/2 und HTTP/3 senden
// alles klein (dort gilt kopfzeilen unveraendert).
const H1_NAMEN = Object.freeze({
  "upgrade-insecure-requests": "Upgrade-Insecure-Requests", "user-agent": "User-Agent", accept: "Accept",
  "sec-fetch-site": "Sec-Fetch-Site", "sec-fetch-mode": "Sec-Fetch-Mode", "sec-fetch-user": "Sec-Fetch-User",
  "sec-fetch-dest": "Sec-Fetch-Dest", "accept-encoding": "Accept-Encoding", "accept-language": "Accept-Language",
  origin: "Origin", referer: "Referer", cookie: "Cookie", authorization: "Authorization", "cache-control": "Cache-Control",
  pragma: "Pragma", "if-none-match": "If-None-Match", "if-modified-since": "If-Modified-Since", range: "Range",
});

/**
 * Kopfzeilen in der Form, die Chrome ueber HTTP/1.1 sendet: "Host" zuerst, dann "Connection: keep-alive", dann die
 * uebrigen in ihrer Reihenfolge mit Chromes h1-Schreibweise; priority entfaellt (Chrome sendet es nur ueber h2/h3).
 * zeilen: [[name, wert], ...] (z. B. aus kopfzeilen); vorhandene host/connection-Eintraege werden ersetzt.
 */
export function fuerHttp1(zeilen, host) {
  const rest = (Array.isArray(zeilen) ? zeilen : [])
    .filter(([n]) => !["host", "connection", "priority"].includes(String(n).toLowerCase()))
    .map(([n, w]) => [H1_NAMEN[String(n).toLowerCase()] || n, w]);
  return [["Host", String(host)], ["Connection", "keep-alive"], ...rest];
}

/**
 * Browserprofil fuer den Renderer: {userAgent, locale, timezoneId, viewport, screen, deviceScaleFactor, isMobile,
 * hasTouch, marken, version, acceptLanguage}. Desktop-Linux 1920x1080 (Fenster 1920x963, nicht Windows-typisch); mobil
 * Android 390x844, DPR 3. version (M9.4): Hauptversion der Headless-Shell fuer den Browserpfad, Standard
 * CHROME_HAUPTVERSION. marke (M10): "brave" -> Markenliste mit Brave, sonst alles gleich (UA ohne Brave-Marke).
 */
export function browserProfil({ land = null, mobil = false, version = null, marke = null } = {}) {
  const v = versionNorm(version);
  const p = profilFuerLand(land);
  const fenster = mobil ? { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3 }
    : { viewport: { width: 1920, height: 963 }, screen: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };
  return {
    userAgent: mobil ? uaMobil(v) : uaDesktop(v),
    locale: p.sprache,
    timezoneId: p.zeitzone,
    ...fenster,
    isMobile: mobil === true,
    hasTouch: mobil === true,
    marken: marken(v, { marke }),
    version: v,
    acceptLanguage: p.acceptLanguage,
  };
}
