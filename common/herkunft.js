import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { URL } from "node:url";

export const KONTAKTSTUFEN = Object.freeze(["passiv (lokal)", "passiv", "indirekt", "direkt"]);
const ARTEN = Object.freeze(["beobachtet", "vorgeschlagen"]);
const PFLICHT = ["werkzeug", "version", "endpunkt", "kontaktstufe", "abgerufen_utc", "roh_sha256", "quelle_zuverlaessigkeit", "injektionsverdacht", "injektion_geprueft"];
const FELDER = new Set([...PFLICHT, "art", "store_ref", "beleg", "glaubwuerdigkeit", "softlock", "cache", "egress"]);
// Query-Parameter mit Geheimnissen: exakter Name, Groß-/Kleinschreibung egal.
const GEHEIM_PARAMETER = new Set(["token", "key", "apikey", "api_key", "access_token", "sig", "signature", "auth", "password", "session"]);
const GEHEIM_IN_TEXT = /[?&;](?:token|key|apikey|api_key|access_token|sig|signature|auth|password|session)(?:\[\])?=/i;
// Nach dem Gleichheits-/Doppelpunkt ist nur der Platzhalter "[entfernt]" erlaubt (bereinigter endpunkt).
const KOPFWERTE = [
  [/\b(?:set-)?cookie\s*[:=](?!\[entfernt\])/i, "Cookie-Wert"],
  [/\bauthorization\s*[:=](?!\[entfernt\])/i, "Authorization-Wert"],
  [/\bbearer\s+\S/i, "Bearer-Wert"],
];
const KOPF_PARAMETER = /cookie|authorization|bearer/i;
// version: eigenes Format, kein IP-Kandidat ("0.7.0.1", "10.1.2.3" erlaubt).
const VERSION = /^[0-9A-Za-z.+-]{1,64}$/;
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const HEX64 = /^[0-9a-f]{64}$/;
const STUFE = /^[A-F]$/;
const LAND = /^[A-Z]{2}$/;

const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const nichtLeer = (x) => typeof x === "string" && x.length > 0;
const istBytes = (x) => typeof x === "string" || x instanceof Uint8Array;
const sha256 = (roh) => createHash("sha256").update(typeof roh === "string" ? Buffer.from(roh, "utf8") : roh).digest("hex");
const gueltigeZeit = (s) => typeof s === "string" && ISO_Z.test(s) && Number.isFinite(Date.parse(s));
const fehler = (feld, was) => new Error(`herkunft: ${feld} ${was}`);

function parameterName(teil) {
  let n = teil.split("=")[0].replace(/\+/g, " ");
  try { n = decodeURIComponent(n); } catch { /* roh vergleichen */ }
  return n.trim().toLowerCase().replace(/\[\]$/, "");
}

function urlOderNull(s) {
  if (typeof s !== "string" || s.length === 0) return null;
  try { return new URL(s); } catch { return null; }
}

// Prozent-Dekodierung (wiederholt, gegen Doppelkodierung), Query zusätzlich "+" als Leerzeichen; nur zum Prüfen.
function dekodiere(s, plus = true) {
  let t = plus ? s.replace(/\+/g, " ") : s;
  for (let i = 0; i < 4; i++) {
    let n;
    try { n = decodeURIComponent(t); } catch { n = t.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); }
    if (n === t) break;
    t = n;
  }
  return t;
}
const kodiere = (s) => encodeURIComponent(s).replace(/%5B(privat|entfernt)%5D/g, "[$1]")
  .replace(/%(3A|40|2C|24|21)/gi, (x) => decodeURIComponent(x)); // ":@,$!" sind in Pfad und Query zulässig
const geheimInText = (s) => KOPFWERTE.some(([re]) => re.test(s)) || GEHEIM_IN_TEXT.test(s) || GEHEIM_IN_TEXT.test("?" + s);

// Ein Pfadsegment/Query-Teil: Geheimnis-Wert → "[entfernt]", private Adressen → "[privat]"; sonst unverändert.
function entschaerfe(teil, plus) {
  if (geheimInText(dekodiere(teil, true)) || geheimInText(dekodiere(teil, false))) return "[entfernt]";
  let t = dekodiere(teil, plus);
  let geaendert = false;
  for (let i = 0; i < 64; i++) {
    const ip = verboteneAdresse(t) ?? (plus ? null : verboteneAdresse(dekodiere(t, true)));
    if (!ip) break;
    const n = t.split(ip).join("[privat]");
    if (n === t) return "[privat]";
    t = n;
    geaendert = true;
  }
  if (verboteneAdresse(t) || verboteneAdresse(dekodiere(t, true))) return "[privat]";
  return geaendert ? kodiere(t) : teil;
}

// Absolute URL ohne Zugangsdaten, Fragment und Geheimnis-Parameter; Werte von Cookie-/Authorization-/Bearer-Parametern
// → "[entfernt]", private/Loopback/Tailscale/Link-local-Adressen in Pfad und Query → "[privat]" (Entscheid 3b).
// Der Host bleibt unangetastet: ein privater Host scheitert danach an pruefeHerkunft.
function bereinigeEndpunkt(s) {
  const u = urlOderNull(s);
  if (!u || !u.host) throw fehler("endpunkt", "ist keine absolute URL");
  u.username = "";
  u.password = "";
  u.hash = "";
  u.pathname = u.pathname.split("/").map((seg) => entschaerfe(seg, false)).join("/");
  const bleibt = u.search.replace(/^\?/, "").split("&").filter((t) => t.length > 0 && !GEHEIM_PARAMETER.has(parameterName(t))).map((t) => {
    const i = t.indexOf("=");
    const name = i < 0 ? t : t.slice(0, i);
    if (KOPF_PARAMETER.test(dekodiere(name))) return name + "=[entfernt]";
    const n = entschaerfe(name, true);
    if (n === "[entfernt]") return n;
    return i < 0 ? n : n + "=" + entschaerfe(t.slice(i + 1), true);
  });
  u.search = bleibt.length ? "?" + bleibt.join("&") : "";
  return u.href;
}

// ---- verbotene Adressen ----
function ipv4Verboten(s) {
  const o = s.split(".").map(Number);
  const [a, b] = o;
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
}

function ipv6Hextets(s) {
  let t = s.toLowerCase();
  const v4 = t.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[1].split(".").map(Number);
    t = t.slice(0, -v4[1].length) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }
  const [kopf, rumpf] = t.includes("::") ? t.split("::") : [t, null];
  const k = kopf ? kopf.split(":") : [];
  const r = rumpf ? rumpf.split(":") : [];
  const mitte = rumpf === null ? [] : Array(8 - k.length - r.length).fill("0");
  return [...k, ...mitte, ...r].map((h) => parseInt(h, 16));
}

function ipv6Verboten(s) {
  const h = ipv6Hextets(s);
  if (h.length !== 8) return true;
  if (h.slice(0, 7).every((x) => x === 0) && h[7] === 1) return true; // ::1
  if (h[0] === 0xfd7a && h[1] === 0x115c && h[2] === 0xa1e0) return true; // Tailscale fd7a:115c:a1e0::/48
  if ((h[0] & 0xfe00) === 0xfc00 || (h[0] & 0xffc0) === 0xfe80) return true; // ULA, Link-local
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) // IPv4-gemappt ::ffff:a.b.c.d
    return ipv4Verboten([h[6] >> 8, h[6] & 255, h[7] >> 8, h[7] & 255].join("."));
  return false;
}

// IPv4 auch in längeren Punktfolgen ("1.2.10.0.0.1") und mit führenden Nullen (dezimal und oktal gelesen).
function verboteneIPv4(text) {
  for (const m of text.matchAll(/\d+(?:\.\d+){3,}/g)) {
    const o = m[0].split(".");
    for (let i = 0; i + 4 <= o.length; i++) {
      const w = o.slice(i, i + 4);
      for (const lies of [(x) => parseInt(x, 10), (x) => (/^0[0-7]+$/.test(x) ? parseInt(x, 8) : parseInt(x, 10))]) {
        const z = w.map(lies);
        if (z.every((x) => x <= 255) && ipv4Verboten(z.join("."))) return w.join(".");
      }
    }
  }
  return null;
}

// IPv6: maximale Hex/Doppelpunkt/Punkt-Folgen linear finden und als GANZE Adresse bewerten (öffentliche Adressen wie
// "2001:db8::1" bleiben unberührt). Ist die Folge als Ganzes keine Adresse ("ip:fd7a:…", "x:fd12::5", ":::1"), wird je
// Gruppengrenze höchstens ein Rest bis zum Ende geprüft – nur Grenzen, vor denen ":" oder "." steht, nie mitten in einer
// Hex-Gruppe. Kandidaten über 45 Zeichen sind keine Adresse (linear statt quadratisch). Tailscale zusätzlich als Text.
const IPV6_MAX = 45;
const IPV6_FOLGE = /[0-9a-f:.]+/gi;
const ipv6Treffer = (c) => c.length >= 2 && c.length <= IPV6_MAX && isIPv6(c) && ipv6Verboten(c);
function verboteneIPv6(text) {
  for (const m of text.matchAll(IPV6_FOLGE)) {
    let r = m[0];
    const erster = r.indexOf(":");
    if (erster < 0 || erster === r.lastIndexOf(":")) continue; // IPv6 braucht mindestens zwei ":"
    let e = r.length;
    while (e > 0 && r[e - 1] === ".") e--; // Satzpunkt am Ende
    if (e > 1 && r[e - 1] === ":" && r[e - 2] !== ":") e--; // einzelner ":" am Ende
    r = r.slice(0, e);
    const ts = r.toLowerCase().indexOf("fd7a:115c:a1e0");
    if (ts >= 0) return r.slice(ts); // Tailscale fd7a:115c:a1e0::/48, auch hinter Hex-Präfix ("dead:fd7a:…")
    if (r.length <= IPV6_MAX && isIPv6(r)) {
      if (ipv6Verboten(r)) return r;
      continue; // gültige Adresse als Ganzes: keine Teilfolgen (sonst "::1" aus "2001:db8::1")
    }
    for (let p = Math.max(1, r.length - IPV6_MAX); p < r.length; p++) {
      const vor = r[p - 1];
      if (vor !== ":" && vor !== ".") continue;
      const c = r.slice(p);
      if (ipv6Treffer(c)) return c;
    }
  }
  return null;
}

function verboteneAdresse(text) {
  return verboteneIPv4(text) ?? verboteneIPv6(text);
}

function strings(x, aus = [], tiefe = 0) {
  if (tiefe > 8) return aus;
  if (typeof x === "string") aus.push(x);
  else if (Array.isArray(x)) for (const v of x) strings(v, aus, tiefe + 1);
  else if (istObjekt(x)) for (const [k, v] of Object.entries(x)) { aus.push(k); strings(v, aus, tiefe + 1); }
  return aus;
}

/** Zuverlässigkeit A–F je Host aus der Tabelle; längster passender Eintrag (exakt oder Subdomain), sonst "F". */
export function zuverlaessigkeit(endpunkt, tabelle) {
  if (!istObjekt(tabelle)) return "F";
  const u = urlOderNull(endpunkt);
  if (!u || !u.hostname) return "F";
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  let best = null;
  for (const roh of Object.keys(tabelle)) {
    const k = roh.trim().toLowerCase().replace(/\.$/, "");
    if (!k || !(host === k || host.endsWith("." + k))) continue;
    if (best === null || k.length > best.k.length) best = { k, wert: tabelle[roh] };
  }
  return best && typeof best.wert === "string" && STUFE.test(best.wert) ? best.wert : "F";
}

/** Prüft einen Block → {ok, fehler: [String]}; wirft nie. */
export function pruefeHerkunft(block) {
  const f = [];
  if (!istObjekt(block)) return { ok: false, fehler: ["herkunft: Block ist kein Objekt"] };
  for (const p of PFLICHT) if (!Object.hasOwn(block, p)) f.push(`${p} fehlt`);
  for (const k of Object.keys(block)) if (!FELDER.has(k)) f.push(`${k}: unbekanntes Feld`);
  const b = block;
  for (const k of ["werkzeug", "version"]) if (Object.hasOwn(b, k) && !nichtLeer(b[k])) f.push(`${k}: kein nicht leerer String`);
  const versionOk = typeof b.version === "string" && VERSION.test(b.version);
  if (Object.hasOwn(b, "version") && nichtLeer(b.version) && !versionOk) f.push("version: nur Ziffern/Buchstaben/.+- (max. 64)");
  if (Object.hasOwn(b, "endpunkt")) {
    const u = urlOderNull(b.endpunkt);
    if (!u || !u.host) f.push("endpunkt: keine absolute URL");
    else {
      if (u.username || u.password) f.push("endpunkt: enthält Zugangsdaten");
      if (u.hash || b.endpunkt.includes("#")) f.push("endpunkt: enthält Fragment");
      if (u.search.replace(/^\?/, "").split("&").some((t) => t && GEHEIM_PARAMETER.has(parameterName(t)))) f.push("endpunkt: enthält Token-Parameter");
      const host = u.hostname.replace(/^\[|\]$/g, "");
      if ((isIPv4(host) && ipv4Verboten(host)) || (isIPv6(host) && ipv6Verboten(host))) f.push("endpunkt: private/Loopback-Adresse");
    }
  }
  if (Object.hasOwn(b, "kontaktstufe") && !KONTAKTSTUFEN.includes(b.kontaktstufe)) f.push("kontaktstufe: nicht aus KONTAKTSTUFEN");
  if (Object.hasOwn(b, "abgerufen_utc") && !gueltigeZeit(b.abgerufen_utc)) f.push("abgerufen_utc: kein ISO 8601 mit Z");
  if (Object.hasOwn(b, "roh_sha256") && !(typeof b.roh_sha256 === "string" && HEX64.test(b.roh_sha256))) f.push("roh_sha256: keine 64 Kleinbuchstaben-Hex");
  if (Object.hasOwn(b, "quelle_zuverlaessigkeit") && !(typeof b.quelle_zuverlaessigkeit === "string" && STUFE.test(b.quelle_zuverlaessigkeit))) f.push("quelle_zuverlaessigkeit: nicht A–F");
  for (const k of ["injektionsverdacht", "injektion_geprueft"]) if (Object.hasOwn(b, k) && typeof b[k] !== "boolean") f.push(`${k}: kein bool`);
  if (Object.hasOwn(b, "art") && !ARTEN.includes(b.art)) f.push("art: weder beobachtet noch vorgeschlagen");
  for (const k of ["store_ref", "beleg"]) if (Object.hasOwn(b, k) && !nichtLeer(b[k])) f.push(`${k}: kein nicht leerer String`);
  if (Object.hasOwn(b, "glaubwuerdigkeit") && !(Number.isInteger(b.glaubwuerdigkeit) && b.glaubwuerdigkeit >= 1 && b.glaubwuerdigkeit <= 6)) f.push("glaubwuerdigkeit: keine ganze Zahl 1–6");
  if (b.art === "vorgeschlagen" && !Object.hasOwn(b, "beleg") && b.glaubwuerdigkeit !== 6) f.push("glaubwuerdigkeit: vorgeschlagen ohne beleg muss 6 sein");
  for (const k of ["softlock", "cache"]) if (Object.hasOwn(b, k) && b[k] !== true) f.push(`${k}: nur true erlaubt, sonst weglassen`);
  if (Object.hasOwn(b, "egress") && !(istObjekt(b.egress) && Object.keys(b.egress).length === 1 && typeof b.egress.land === "string" && LAND.test(b.egress.land))) f.push("egress: nur {land: \"XX\"}");
  // verbotene Inhalte irgendwo im Block
  // version mit gültigem Format ist kein IP-Kandidat (Entscheid 3a); alles andere roh und dekodiert prüfen.
  for (const roh of strings(versionOk ? { ...b, version: undefined } : b)) {
    for (const s of new Set([roh, dekodiere(roh, true), dekodiere(roh, false)])) {
      if (verboteneAdresse(s)) f.push(`verbotene Adresse im Block (privat/Tailscale/Loopback)`);
      for (const [re, was] of KOPFWERTE) if (re.test(s)) f.push(`${was} im Block`);
      if (GEHEIM_IN_TEXT.test(s)) f.push("Token-Parameter im Block");
    }
  }
  return { ok: f.length === 0, fehler: [...new Set(f)] };
}

/** Baut den Herkunftsblock; wirft bei fehlender/ungültiger Angabe (Meldung mit Feldname). */
export function herkunft(angaben = {}) {
  const a = istObjekt(angaben) ? angaben : {};
  if (!nichtLeer(a.werkzeug)) throw fehler("werkzeug", "fehlt oder ist kein nicht leerer String");
  if (!nichtLeer(a.version)) throw fehler("version", "fehlt oder ist kein nicht leerer String");
  if (!VERSION.test(a.version)) throw fehler("version", "nur Ziffern/Buchstaben/.+- (max. 64 Zeichen)");
  if (!nichtLeer(a.endpunkt)) throw fehler("endpunkt", "fehlt");
  const endpunkt = bereinigeEndpunkt(a.endpunkt);
  if (!KONTAKTSTUFEN.includes(a.kontaktstufe)) throw fehler("kontaktstufe", "fehlt oder nicht aus KONTAKTSTUFEN");

  let abgerufen_utc;
  let roh_sha256;
  if (a.roh !== undefined && !istBytes(a.roh)) throw fehler("roh", "ist weder Buffer/Uint8Array noch String");
  if (a.cache !== undefined) {
    const c = a.cache;
    if (!istObjekt(c) || !gueltigeZeit(c.abgerufen_utc) || !(typeof c.roh_sha256 === "string" && HEX64.test(c.roh_sha256)))
      throw fehler("cache", "braucht {abgerufen_utc (ISO mit Z), roh_sha256 (64 Hex)}");
    abgerufen_utc = c.abgerufen_utc;
    roh_sha256 = c.roh_sha256;
  } else {
    if (!istBytes(a.roh)) throw fehler("roh", "fehlt");
    roh_sha256 = sha256(a.roh);
  }
  if (a.cache !== undefined && a.abgerufen !== undefined) zeit(a.abgerufen); // ungültige Zeit wirft auch hier
  if (abgerufen_utc === undefined) abgerufen_utc = zeit(a.abgerufen);

  if (a.injektionsverdacht !== undefined && typeof a.injektionsverdacht !== "boolean") throw fehler("injektionsverdacht", "ist kein bool");
  if (a.art !== undefined && !ARTEN.includes(a.art)) throw fehler("art", "ist weder beobachtet noch vorgeschlagen");
  for (const k of ["beleg", "store_ref"]) if (a[k] !== undefined && !nichtLeer(a[k])) throw fehler(k, "ist kein nicht leerer String");
  const g = a.glaubwuerdigkeit;
  if (g !== undefined && !(Number.isInteger(g) && g >= 1 && g <= 6)) throw fehler("glaubwuerdigkeit", "ist keine ganze Zahl 1–6");
  if (a.softlock !== undefined && typeof a.softlock !== "boolean") throw fehler("softlock", "ist kein bool");
  if (a.egress !== undefined && !(istObjekt(a.egress) && Object.keys(a.egress).length === 1 && typeof a.egress.land === "string" && LAND.test(a.egress.land)))
    throw fehler("egress", "nur {land: \"XX\"} (zwei Großbuchstaben)");

  const art = a.art ?? "beobachtet";
  const block = {
    werkzeug: a.werkzeug,
    version: a.version,
    endpunkt,
    kontaktstufe: a.kontaktstufe,
    abgerufen_utc,
    roh_sha256,
    quelle_zuverlaessigkeit: zuverlaessigkeit(endpunkt, a.zuverlaessigkeitTabelle),
    injektionsverdacht: a.injektionsverdacht ?? false,
    injektion_geprueft: false,
    art,
  };
  if (a.store_ref !== undefined) block.store_ref = a.store_ref;
  if (a.beleg !== undefined) block.beleg = a.beleg;
  if (art === "vorgeschlagen" && a.beleg === undefined) block.glaubwuerdigkeit = 6;
  else if (g !== undefined) block.glaubwuerdigkeit = g;
  if (a.softlock === true) block.softlock = true;
  if (a.cache !== undefined) block.cache = true;
  if (a.egress !== undefined) block.egress = { land: a.egress.land };

  const r = pruefeHerkunft(block);
  if (!r.ok) throw new Error("herkunft: Block abgelehnt: " + r.fehler.join("; "));
  return block;
}

function zeit(abgerufen) {
  let d;
  if (abgerufen === undefined) d = new Date();
  else if (abgerufen instanceof Date) d = new Date(abgerufen.getTime());
  else if (typeof abgerufen === "number") d = new Date(abgerufen);
  else throw fehler("abgerufen", "ist weder Date noch ms-Zahl");
  if (!Number.isFinite(d.getTime())) throw fehler("abgerufen", "ist keine gültige Zeit");
  return d.toISOString();
}

/** Feldwerte {wert, herkunft}: beobachtet schlägt vorgeschlagen; gleiche Art → späteres abgerufen_utc, Gleichstand → neu. */
export function zusammenfuehren(alt, neu) {
  if (alt == null) return neu;
  if (neu == null) return alt;
  const vorg = (x) => x?.herkunft?.art === "vorgeschlagen";
  if (vorg(alt) !== vorg(neu)) return vorg(alt) ? neu : alt;
  const ta = Date.parse(alt?.herkunft?.abgerufen_utc);
  const tn = Date.parse(neu?.herkunft?.abgerufen_utc);
  return Number.isFinite(ta) && (!Number.isFinite(tn) || ta > tn) ? alt : neu;
}

/** Neue Kopie mit cache: true; Zeit und Hash des Originalabrufs bleiben, das Original bleibt unberührt. */
export function alsCacheTreffer(block) {
  if (!istObjekt(block)) throw new Error("herkunft: block ist kein Objekt");
  const kopie = { ...block, cache: true };
  if (istObjekt(block.egress)) kopie.egress = { ...block.egress };
  return kopie;
}

/** true, wenn store_ref gesetzt ist und sha256(bytes) === roh_sha256. */
export function pruefeStoreRef(block, bytes) {
  if (!istObjekt(block) || !nichtLeer(block.store_ref) || typeof block.roh_sha256 !== "string" || !istBytes(bytes)) return false;
  return sha256(bytes) === block.roh_sha256;
}

/** Bisheriger details.kontakt-Wert → Kontaktstufe, unbekannt → null (kein Raten). */
export function kontaktstufeAus(kontakt) {
  return typeof kontakt === "string" && KONTAKTSTUFEN.includes(kontakt) ? kontakt : null;
}
