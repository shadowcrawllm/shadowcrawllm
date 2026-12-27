// gx-webfetch M37: weitere Suchquellen - eigene SearXNG-Instanz, Trefferpruefung, Verschmelzen zweier Listen.
// Der Aufrufer (suchAusfuehren in index.js) prueft vorher den VPN-Tunnel. ASCII-only.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export const SEARXNG_ARTEN = Object.freeze(["ausweich", "dazu", "zuerst"]);
const ZEITLIMIT_MS = 10000;
const MAX_BYTES = 2 * 1024 * 1024;

const PRIVAT = new net.BlockList();
for (const [n, p] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["100.64.0.0", 10]]) PRIVAT.addSubnet(n, p, "ipv4");
PRIVAT.addAddress("::1", "ipv6");
PRIVAT.addSubnet("fc00::", 7, "ipv6");

/** Loopback oder privates Netz (link-local und 0.0.0.0/:: nicht). BlockList prueft IPv4-in-IPv6 gegen die IPv4-Regeln. */
export function istPrivat(ip) {
  const f = net.isIP(ip);
  return f !== 0 && PRIVAT.check(ip, f === 6 ? "ipv6" : "ipv4");
}

/** Adresse der Instanz -> URL von /search oder null (nur http/https, ohne Zugangsdaten, Query und Fragment). */
export function searxngZiel(roh) {
  let u;
  try { u = new URL(String(roh).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) return null;
  u.pathname = u.pathname.replace(/\/+$/, "") + "/search";
  return u;
}

/** Alle Adressen des Hosts, wenn jede privat ist, sonst null. */
async function privateAdressen(host, lookup) {
  const h = host.replace(/^\[|\]$/g, "");
  if (net.isIP(h)) return istPrivat(h) ? [h] : null;
  let a;
  try { a = await lookup(h, { all: true }); } catch { return null; }
  const ips = (Array.isArray(a) ? a : [a]).map((x) => (typeof x === "string" ? x : x && x.address));
  return ips.length && ips.every((x) => typeof x === "string" && istPrivat(x)) ? ips : null;
}

/** Ein POST an genau die gepruefte Adresse; Weiterleitungen werden nicht befolgt (Status 3xx kommt so zurueck). */
function netzAbruf({ url, body, headers, adressen, signal }) {
  return new Promise((ok, nein) => {
    const u = new URL(url);
    const pin = adressen.map((address) => ({ address, family: net.isIP(address) }));
    const lookup = (_h, opt, cb) => (opt && opt.all ? cb(null, pin) : cb(null, pin[0].address, pin[0].family));
    const req = (u.protocol === "https:" ? https : http).request(u, { method: "POST", headers: { ...headers, "content-length": Buffer.byteLength(body) }, lookup, agent: false, signal }, (res) => {
      const teile = [];
      let n = 0;
      res.on("data", (c) => {
        n += c.length;
        if (n > MAX_BYTES) { req.destroy(new Error("zu gross")); return; }
        teile.push(c);
      });
      res.on("end", () => ok({ status: res.statusCode, text: Buffer.concat(teile).toString("utf8") }));
      res.on("error", nein);
    });
    req.on("error", nein);
    req.on("upgrade", (_res, socket) => { socket.destroy(); nein(new Error("Protokollwechsel")); });
    req.end(body);
  });
}

const sauber = (v) => (typeof v === "string" ? v.replace(/<[^>]{0,200}>/g, " ").replace(/\s+/g, " ").trim().slice(0, 600) : "");

/** Suche an der eigenen Instanz -> {treffer} oder {grund}. Die Anfrage steht nur im Koerper, nie in der Adresse. */
export async function sucheSearxng(query, { url, lookup = dns.promises.lookup, abruf = null, tunnel = async () => null, signal = null }) {
  const ziel = searxngZiel(url);
  if (!ziel) return { grund: "searxng-adresse" };
  let grund = await tunnel(); // vor der Namensaufloesung und noch einmal vor dem Abruf
  if (grund) return { grund };
  const adressen = await privateAdressen(ziel.hostname, lookup);
  if (!adressen) return { grund: "searxng-nicht-privat" };
  grund = await tunnel();
  if (grund) return { grund };
  const auftrag = { url: ziel.href, body: new URLSearchParams({ q: query, format: "json" }).toString(), headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" } };
  let r;
  const ende = AbortSignal.any([AbortSignal.timeout(ZEITLIMIT_MS), signal].filter(Boolean));
  let beiEnde;
  const schluss = new Promise((_, nein) => { beiEnde = () => nein(ende.reason); if (ende.aborted) beiEnde(); else ende.addEventListener("abort", beiEnde, { once: true }); });
  try { r = await Promise.race([abruf ? abruf(auftrag) : netzAbruf({ ...auftrag, adressen, signal: ende }), schluss]); } catch (e) { return { grund: "searxng " + (e && e.name === "TimeoutError" ? "zeit" : "netz") }; } finally { ende.removeEventListener("abort", beiEnde); }
  const status = Number(r && r.status);
  if (!(status >= 200 && status < 300)) return { grund: "searxng HTTP-Status " + status };
  let d;
  try { d = JSON.parse(r.text); } catch { return { grund: "searxng kein JSON" }; }
  const treffer = [];
  const gesehen = new Set();
  for (const x of Array.isArray(d && d.results) ? d.results.slice(0, 100) : []) {
    if (!x || typeof x.url !== "string" || x.url.length > 2048 || !/^https?:\/\//i.test(x.url)) continue;
    const k = gleich(x.url);
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    treffer.push({ url: x.url, titel: sauber(x.title), snippet: sauber(x.content) });
  }
  return treffer.length ? { treffer } : { grund: "ohne Treffer" };
}

/** Dieselbe Seite trotz Schema, www, Schraegstrich am Ende und Grossschreibung im Host (Pfad und Query zaehlen genau). */
export const gleich = (u) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").replace(/^[^/?#]+/, (h) => h.toLowerCase());

const klein = (s) => String(s).normalize("NFC").toLowerCase();
const OHNE_LUECKEN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]{2,}/gu;
const FUELL = new Set(("der die das den dem des ein eine einer eines einem einen und oder aber fuer für mit von vom im in am an auf aus bei zu zum zur ist sind war wird werden wie was wer wo wann warum " +
  "welche welcher welches nicht es ich man the a an and or for with without of in on at to from by is are was were be how what who where when why which vs do does it").split(" "));
/** Zaehlende Woerter einer Anfrage (ohne Operatoren wie site: und ohne Fuellwoerter). */
export function anfrageWoerter(query) {
  const q = klein(query).replace(/(^|\s)-?[a-z]+:\S+/g, " ");
  // Schriften ohne Wortzwischenraum (Chinesisch, Japanisch, Thai ...): Zeichenpaare statt Woerter
  const paare = (q.match(OHNE_LUECKEN) || []).flatMap((s) => { const z = [...s]; return z.slice(1).map((c, i) => z[i] + c); });
  return [...new Set([...(q.replace(OHNE_LUECKEN, " ").match(/[\p{L}\p{N}\p{M}]{2,}/gu) || []).filter((w) => !FUELL.has(w)), ...paare])];
}
const lesbar = (u) => { try { return decodeURIComponent(u); } catch { return u; } };

/** Treffer, die mindestens die Haelfte der Anfragewoerter tragen; zu wenige davon -> null (Quelle unbrauchbar). */
export function passendeTreffer(query, treffer) {
  const w = anfrageWoerter(query);
  if (!w.length) return treffer;
  const gut = treffer.filter((t) => {
    const s = klein(t.titel + " " + lesbar(t.url) + " " + t.snippet);
    return w.filter((x) => s.includes(x)).length * 2 >= w.length;
  });
  return gut.length >= Math.min(3, treffer.length) ? gut : null;
}

/** Zwei Trefferlisten nach Rang verschmelzen (Reciprocal Rank Fusion, k = 60; Gleichstand: a zuerst). */
export function trefferVerschmelzen(a, b) {
  const m = new Map();
  for (const liste of [a, b]) {
    liste.forEach((t, i) => {
      const k = gleich(t.url);
      const e = m.get(k);
      if (!e) m.set(k, { t, p: 1 / (61 + i) });
      else { e.p += 1 / (61 + i); if (!e.t.snippet && t.snippet) e.t = { ...e.t, snippet: t.snippet }; }
    });
  }
  return [...m.values()].sort((x, y) => y.p - x.p).map((e) => e.t); // sort ist stabil
}
