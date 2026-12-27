// gx-webfetch: pruefender Durchleiter fuer das eigene Netz des Browsers (Schalter browserNetz "eigen").
// Ein SOCKS5-Server nur auf 127.0.0.1, je Rendern einer, nur CONNECT. Chromium schickt bei SOCKS5 den Hostnamen
// (keine Aufloesung im Browser); der Durchleiter prueft jedes Ziel mit derselben pruefe-Funktion wie der Abruf
// (SSRF inkl. DNS) und verbindet sich NUR mit den dabei geprueften Adressen (Pin gegen DNS-Rebinding). Die Bytes
// laufen unveraendert durch: TLS, HTTP/2 und Kopfzeilen spricht der Browser selbst, sein Abdruck bleibt in sich
// stimmig. Der Weg nach draussen ist derselbe wie beim Abruf (Host-Netz, also der VPN-Tunnel). Kein UDP (WebRTC und
// QUIC laufen ueber einen Proxy ohnehin nicht), keine Anmeldung (Chromium kann keine SOCKS-Anmeldung), Zugang nur von
// Loopback; nach schliesse() ist jede Verbindung zu und keine neue moeglich.
// Ausgangswechsel (M21): opts.proxy() liefert je Verbindung die gewaehlte Mullvad-Station ("socks5://<IPv4>:<Port>",
// im Tunnel) oder null. Dann geht die Verbindung als SOCKS5-CONNECT an die Station - mit der GEPRUEFTEN Adresse als
// Ziel (ATYP IPv4/IPv6, nie der Hostname), der Pin gilt also auch ueber die Station. ASCII-only.
import fs from "node:fs";
import net from "node:net";

const VERBINDEN_MS = 10000;
const KOPF_MS = 5000;
export const DURCHLEITER_MAX = 64; // gleichzeitige Verbindungen je Rendern

/** Ziel-URL fuer pruefe aus Host und Port. SOCKS kennt kein Schema; die Pruefung haengt nur an Host und Port, darum
 *  443 -> https, sonst http (mit Port, wenn nicht 80). */
export function zielUrl(host, port) {
  const h = net.isIPv6(host) ? "[" + host + "]" : host;
  if (port === 443) return "https://" + h + "/";
  return "http://" + h + (port === 80 ? "" : ":" + port) + "/";
}

/** SOCKS5-Anfrage lesen: {host, port} | {fehler: code}. buf beginnt beim Anfragekopf (VER CMD RSV ATYP). */
export function leseAnfrage(buf) {
  if (buf.length < 4) return null;
  if (buf[0] !== 5) return { fehler: 1 };
  if (buf[1] !== 1) return { fehler: 7 }; // nur CONNECT
  const atyp = buf[3];
  let host;
  let off;
  if (atyp === 1) {
    if (buf.length < 10) return null;
    host = Array.from(buf.subarray(4, 8)).join(".");
    off = 8;
  } else if (atyp === 3) {
    if (buf.length < 5) return null;
    const n = buf[4];
    if (buf.length < 5 + n + 2) return null;
    host = buf.subarray(5, 5 + n).toString("latin1");
    off = 5 + n;
  } else if (atyp === 4) {
    if (buf.length < 22) return null;
    const t = [];
    for (let i = 0; i < 16; i += 2) t.push(buf.readUInt16BE(4 + i).toString(16));
    host = t.join(":");
    off = 20;
  } else return { fehler: 8 };
  return { host, port: buf.readUInt16BE(off), laenge: off + 2 };
}

const antwort = (code) => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]);

/** Station aus "socks5://<IPv4>:<Port>" -> {host, port} | null (nur IPv4-Literal, kein Hostname). */
export function stationAus(proxy) {
  const m = /^socks5:\/\/(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(String(proxy || ""));
  if (!m || !net.isIPv4(m[1])) return null;
  const port = Number(m[2]);
  return port >= 1 && port <= 65535 ? { host: m[1], port } : null;
}

/** SOCKS5-CONNECT-Anfrage an eine Station fuer ein IP-Literal. */
export function connectAnfrage(ip, port) {
  const p = Buffer.alloc(2);
  p.writeUInt16BE(port);
  if (net.isIPv4(ip)) return Buffer.concat([Buffer.from([5, 1, 0, 1]), Buffer.from(ip.split(".").map(Number)), p]);
  const sock = new net.SocketAddress({ address: ip, family: "ipv6" }); // normalisiert
  const teile = sock.address.includes("::") ? null : sock.address.split(":");
  const voll = teile || (() => { const [a, b] = sock.address.split("::"); const l = a ? a.split(":") : []; const r = b ? b.split(":") : []; return [...l, ...Array(8 - l.length - r.length).fill("0"), ...r]; })();
  const roh = Buffer.alloc(16);
  voll.forEach((t, i) => roh.writeUInt16BE(parseInt(t || "0", 16), i * 2));
  return Buffer.concat([Buffer.from([5, 1, 0, 4]), roh, p]);
}

/** Laenge einer vollstaendigen SOCKS5-Antwort in buf oder 0 (noch unvollstaendig). */
function antwortLaenge(buf) {
  if (buf.length < 5) return 0;
  const n = buf[3] === 1 ? 10 : buf[3] === 4 ? 22 : buf[3] === 3 ? 7 + buf[4] : -1;
  return n < 0 ? -1 : buf.length >= n ? n : 0;
}

/**
 * Audit S9: gehoert die Gegenstelle einer Loopback-Verbindung einem anderen Benutzer? Der Kernel nennt ihn in /proc/net/tcp.
 * true nur, wenn die Zeile gefunden ist und eine fremde UID traegt (SOCKS5-Kennwoerter kann Chromium nicht).
 */
export async function fremderNutzer(vonPort, anPort, tabelle = "/proc/net/tcp") {
  if (typeof process.getuid !== "function") return false;
  const hex = (p) => ":" + p.toString(16).toUpperCase().padStart(4, "0");
  try {
    for (const z of (await fs.promises.readFile(tabelle, "latin1")).split("\n")) {
      const f = z.trim().split(/\s+/);
      if (f[1] && f[1].startsWith("0100007F") && f[1].endsWith(hex(vonPort)) && f[2].endsWith(hex(anPort))) return Number(f[7]) !== process.getuid();
    }
  } catch { /* ohne /proc keine Aussage */ }
  return false;
}

/**
 * Durchleiter starten. opts: pruefe(url) -> {ok, adressen?, grund?} (Pflicht), proxy() -> Station oder null (optional).
 * Ergebnis: {port, server: "socks5://127.0.0.1:<port>", blockiert: [url], verbindungen: Zahl, schliesse()}.
 */
export async function starteDurchleiter(opts = {}) {
  if (typeof opts.pruefe !== "function") throw new Error("durchleiter: pruefe fehlt");
  const offen = new Set();
  const blockiert = [];
  let zu = false;
  let verbindungen = 0;
  const weg = (s) => { offen.delete(s); try { s.destroy(); } catch {} };

  // Ohne Station: Happy Eyeballs (autoSelectFamily) ueber genau die geprueften Adressen (lookup liefert nur die Pin-Liste).
  const verbindeDirekt = (adressen, port) => new Promise((ok, nein) => {
    const liste = adressen.map((a) => ({ address: a, family: net.isIPv6(a) ? 6 : 4 }));
    const ziel = net.connect({
      host: "gepinnt.invalid", port, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 300,
      lookup: (_h, o, cb) => (o && o.all ? cb(null, liste) : cb(null, liste[0].address, liste[0].family)),
    });
    offen.add(ziel);
    const t = setTimeout(() => { weg(ziel); nein(new Error("frist")); }, VERBINDEN_MS);
    ziel.once("connect", () => { clearTimeout(t); ok(ziel); });
    ziel.once("error", (e) => { clearTimeout(t); weg(ziel); nein(e); });
  });
  // Mit Station: SOCKS5 an die Station, CONNECT auf eine gepruefte Adresse (IPv4 zuerst), naechste bei Fehler.
  const ueberStation = (station, ip, port) => new Promise((ok, nein) => {
    const s = net.connect({ host: station.host, port: station.port });
    offen.add(s);
    let buf = Buffer.alloc(0);
    let phase = 0;
    const fehl = (e) => { clearTimeout(t); weg(s); nein(e instanceof Error ? e : new Error(String(e))); };
    const t = setTimeout(() => fehl("station-frist"), VERBINDEN_MS);
    s.once("error", fehl);
    s.once("connect", () => s.write(Buffer.from([5, 1, 0])));
    const lesen = (d) => {
      buf = Buffer.concat([buf, d]);
      if (phase === 0) {
        if (buf.length < 2) return;
        if (buf[0] !== 5 || buf[1] !== 0) return fehl("station-methode");
        buf = buf.subarray(2);
        phase = 1;
        s.write(connectAnfrage(ip, port));
      }
      if (phase === 1) {
        const n = antwortLaenge(buf);
        if (n === 0) return;
        if (n < 0 || buf[1] !== 0) return fehl("station-connect " + buf[1]);
        clearTimeout(t);
        s.off("data", lesen);
        s.off("error", fehl);
        s.pause();
        const rest = buf.subarray(n);
        if (rest.length) s.unshift(rest);
        ok(s);
      }
    };
    s.on("data", lesen);
  });
  const verbindeMitPin = async (adressen, port) => {
    if (zu) throw new Error("zu");
    const roh = typeof opts.proxy === "function" ? opts.proxy() : null;
    if (!roh) return verbindeDirekt(adressen, port);
    const station = stationAus(roh);
    if (!station) throw new Error("station-ungueltig"); // nie still ohne Station, wenn eine verlangt war
    const reihe = [...adressen.filter((a) => net.isIPv4(a)), ...adressen.filter((a) => !net.isIPv4(a))];
    let letzter;
    for (const ip of reihe) {
      try { return await ueberStation(station, ip, port); } catch (e) { letzter = e; if (zu) break; }
    }
    throw letzter || new Error("verbinden");
  };

  const server = net.createServer((sock) => {
    offen.add(sock);
    sock.on("error", () => weg(sock));
    sock.on("close", () => offen.delete(sock));
    if (zu || offen.size > DURCHLEITER_MAX * 2 || !["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(sock.remoteAddress)) return weg(sock);
    let buf = Buffer.alloc(0);
    let phase = 0; // 0 Begruessung, 1 Anfrage, 2 Pruefung laeuft, 3 durchgeleitet
    const frist = setTimeout(() => { if (phase < 3) weg(sock); }, KOPF_MS);
    const lesen = async (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length > 600) return weg(sock);
      if (phase === 0) {
        if (buf.length < 2 || buf.length < 2 + buf[1]) return;
        if (buf[0] !== 5 || !buf.subarray(2, 2 + buf[1]).includes(0)) { sock.end(Buffer.from([5, 0xff])); return; }
        buf = buf.subarray(2 + buf[1]);
        phase = 1;
        sock.write(Buffer.from([5, 0]));
      }
      if (phase !== 1) return;
      const a = leseAnfrage(buf);
      if (!a) return;
      if (a.fehler) { sock.end(antwort(a.fehler)); return; }
      phase = 2;
      sock.pause();
      sock.off("data", lesen);
      const rest = buf.subarray(a.laenge);
      const url = zielUrl(a.host, a.port);
      const [pr, fremd] = await Promise.all([Promise.resolve().then(() => opts.pruefe(url)).catch(() => null), fremderNutzer(sock.remotePort, sock.localPort)]);
      if (fremd) return weg(sock);
      if (zu) return weg(sock);
      if (!pr || pr.ok !== true) { blockiert.push(url); sock.end(antwort(2)); return; }
      // Ohne Adressliste (IP-Literal oder Testziel ohne Aufloesung) nur das IP-Literal selbst; Hostnamen nie offen.
      const adressen = Array.isArray(pr.adressen) && pr.adressen.length ? pr.adressen : net.isIP(a.host) ? [a.host] : null;
      if (!adressen) { blockiert.push(url); sock.end(antwort(4)); return; }
      let ziel;
      try { ziel = await verbindeMitPin(adressen, a.port); } catch { if (!zu) sock.end(antwort(5)); else weg(sock); return; }
      if (zu) { weg(ziel); return weg(sock); }
      clearTimeout(frist);
      phase = 3;
      verbindungen += 1;
      ziel.on("error", () => { weg(ziel); weg(sock); });
      ziel.on("close", () => { offen.delete(ziel); weg(sock); });
      sock.on("close", () => weg(ziel));
      sock.write(antwort(0));
      if (rest.length) ziel.write(rest);
      sock.pipe(ziel);
      ziel.pipe(sock);
      sock.resume();
    };
    sock.on("data", lesen);
  });
  server.maxConnections = DURCHLEITER_MAX * 2;
  await new Promise((ok, nein) => { server.once("error", nein); server.listen(0, "127.0.0.1", ok); });
  const port = server.address().port;
  return {
    port,
    server: "socks5://127.0.0.1:" + port,
    blockiert,
    get verbindungen() { return verbindungen; },
    schliesse: () => new Promise((ok) => {
      zu = true;
      for (const s of [...offen]) weg(s);
      server.close(() => ok());
    }),
  };
}
