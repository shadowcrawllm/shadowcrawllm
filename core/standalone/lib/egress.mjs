// Standalone - VPN egress check. Works with every VPN that has its own WireGuard, OpenVPN or TUN
// interface: it looks at where the kernel routes traffic.
// Read-only and fail-closed: any error, a missing tool or a route that leaves through a normal interface means
// tunnel:false, and the core then refuses to contact the target. Nothing here changes routes, firewall or tunnels.
//
// Modes (config "egress"):
//   "strict"    (default) a Tailscale exit node is online OR the kernel routes public IPv4 and IPv6 through a tunnel
//               interface (WireGuard, OpenVPN, any TUN device, or one named in "tunnelInterfaces"). No tunnel = no request at all.
//   "tailscale" only the Tailscale exit-node check.
//   "route"     only the route check.
//   "off"       no check; targets are contacted directly. Explicit opt-in, never a fallback.
// Old names: "auto" = "strict", "none" = "off".
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";

export const EGRESS_MODES = Object.freeze(["strict", "tailscale", "route", "off"]);
export const EGRESS_ALIASES = Object.freeze({ auto: "strict", none: "off" });
const IP_CANDIDATES = ["/usr/sbin/ip", "/sbin/ip", "/usr/bin/ip", "/bin/ip"];
// Public probe addresses: only used as route lookups in the kernel (`ip route get`), never contacted.
const PROBE_V4 = "1.1.1.1";
const PROBE_V6 = "2606:4700:4700::1111";
// how long an answer is reused
const ROUTE_MS = 1000;
const TAILSCALE_MS = 10000;
const FAIL_MS = 3000;
const short = (e) => String((e && e.message) || e).slice(0, 80);

export const INTERFACE_NAME = /^[A-Za-z0-9_.:@-]{1,32}$/;
const IFF_TUN = 0x1; // tun_flags: a TUN device (IP packets, how VPN clients work); 0x2 = TAP (Ethernet frames)

/**
 * true when the interface is known to belong to a VPN, by sysfs: WireGuard, OpenVPN's kernel driver, or a TUN device
 * (OpenVPN, Tailscale, userspace WireGuard). An allowlist on purpose: the interface type alone also fits ordinary uplinks,
 * i.e. mobile modems in raw-IP mode (type "none", like WireGuard), PPP dial-up (DSL by PPPoE, UMTS sticks) and the TAP
 * uplink of rootless containers. Those count only when the user names them (config "tunnelInterfaces").
 */
export function isTunnelInterface(dev, sys = "/sys/class/net", named = []) {
  if (typeof dev !== "string" || !INTERFACE_NAME.test(dev) || dev === "." || dev === "..") return false;
  if (named.includes(dev)) return true;
  const read = (f) => { try { return fs.readFileSync(`${sys}/${dev}/${f}`, "utf8"); } catch { return ""; } };
  if (/^DEVTYPE=(wireguard|amneziawg|ovpn)$/m.test(read("uevent"))) return true;
  return (Number(read("tun_flags").trim()) & IFF_TUN) !== 0;
}

/** Output of `ip -j route get <addr>` -> device name or null. */
export function deviceFromRouteJson(out) {
  try {
    const j = JSON.parse(String(out));
    const r = Array.isArray(j) ? j[0] : null;
    return r && typeof r.dev === "string" ? r.dev : null;
  } catch { return null; }
}

function ipRouteGet(bin, family, addr, timeoutMs = 3000) {
  return new Promise((resolve) => {
    // with the own user id: VPN clients can route single users or programs around the tunnel
    execFile(bin, ["-j", family, "route", "get", addr, ...(process.getuid ? ["uid", String(process.getuid())] : [])], { timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 1 << 20 },
      (err, out, errOut) => {
        if (err) {
          // No route at all for this family (typical for IPv6-less hosts) is not a leak.
          const t = String(errOut || err.message || "");
          if (/unreachable|no route|not supported|address family/i.test(t)) return resolve({ dev: null, none: true });
          return resolve({ error: "ip route get " + family + ": " + t.split("\n")[0].slice(0, 80) });
        }
        resolve({ dev: deviceFromRouteJson(out) });
      });
  });
}

const via = (d) => "leaves via " + d + " (not a known VPN interface; if it is your VPN, add it to \"tunnelInterfaces\" in the config)";
/** Tools of the route questions, null without iproute2. deps are for tests. */
function routing(deps) {
  const bin = deps.ipBin !== undefined ? deps.ipBin : IP_CANDIDATES.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  return bin ? { get: deps.routeGet || ((fam, addr) => ipRouteGet(bin, fam, addr)), inside: deps.isTunnel || ((d) => isTunnelInterface(d, undefined, deps.tunnelInterfaces)) } : null;
}
const NO_IP = "ip (iproute2) not found";

/** One address: null when the kernel routes it through a tunnel interface (or has no route at all), else the reason. */
export async function addressEgress(addr, deps = {}) {
  const fam = net.isIP(addr);
  if (!fam) return "not an address: " + String(addr).slice(0, 40);
  const r = routing(deps);
  if (!r) return NO_IP;
  const to = await r.get(fam === 6 ? "-6" : "-4", addr);
  if (to.error) return to.error;
  if (to.none) return null;
  if (!to.dev) return "no route to " + addr;
  return r.inside(to.dev) ? null : addr + " " + via(to.dev);
}

/**
 * Route check: public IPv4 must leave through a tunnel interface; IPv6 must either have no route or leave through a
 * tunnel interface too (otherwise IPv6 would leak past the VPN).
 */
export async function routeEgress(deps = {}) {
  const no = (grund) => ({ tunnel: false, exit: null, grund });
  const r = routing(deps);
  if (!r) return no(NO_IP);
  const [v4, v6] = await Promise.all([r.get("-4", PROBE_V4), r.get("-6", PROBE_V6)]);
  if (v4.error) return no(v4.error);
  if (!v4.dev) return no("no IPv4 route");
  if (!r.inside(v4.dev)) return no("IPv4 " + via(v4.dev));
  if (v6.error) return no(v6.error);
  if (v6.dev && !r.inside(v6.dev)) return no("IPv6 " + via(v6.dev));
  return { tunnel: true, exit: null, via: v4.dev };
}

/** First nameservers of a resolv.conf file ([] when missing). */
function nameserversOf(file) {
  try { return [...fs.readFileSync(file, "utf8").matchAll(/^\s*nameserver\s+([0-9A-Fa-f.:]+)/gm)].map((m) => m[1]); } catch { return []; }
}
const LOOPBACK = /^(127\.|::1$)/;
/**
 * Nameservers the system asks, as far as they are visible. {servers, all}: all = every one must be inside the tunnel
 * (resolv.conf: the C library asks them in turn); systemd-resolved lists the servers of all interfaces and picks by its own
 * rules, there it is a leak for certain only when none of them is inside. A local resolver of another kind hides its upstream: [].
 */
export function systemNameservers({ resolvConf = "/etc/resolv.conf", resolvedConf = "/run/systemd/resolve/resolv.conf" } = {}) {
  const own = nameserversOf(resolvConf);
  const outside = own.filter((a) => !LOOPBACK.test(a));
  if (outside.length || !own.some((a) => /^127\.0\.0\.5[34]$/.test(a))) return { servers: outside, all: true };
  return { servers: nameserversOf(resolvedConf).filter((a) => !LOOPBACK.test(a)), all: false };
}

/**
 * Egress function for the core (deps.egress): ({adressen?}) => Promise<{tunnel, exit, grund?}>, never throws. adressen: the
 * checked addresses of the next connection; the kernel must route every one of them through the tunnel (split tunnels,
 * excluded networks). A route answer is reused for 1 s, the Tailscale status for 10 s (its route check still runs).
 * dnsCheck "require": name lookups must leave through the tunnel too, "warn": reported by dns() only.
 * tailscaleEgress is the core's standardEgress (Tailscale exit node), passed in so this file stays independent.
 */
export function makeEgress(mode0, opts = {}) {
  const { tailscaleEgress, tunnelInterfaces, dnsCheck = "require", nameservers = systemNameservers, now = () => Date.now() } = opts;
  const mode = Object.hasOwn(EGRESS_ALIASES, mode0) ? EGRESS_ALIASES[mode0] : mode0;
  if (!EGRESS_MODES.includes(mode)) throw new Error("egress: unknown mode " + JSON.stringify(mode) + " (" + EGRESS_MODES.join(", ") + ")");
  if (mode === "off") return null; // caller turns the core check off (egressPruefung false)
  const route = opts.route || (() => routeEgress({ tunnelInterfaces }));
  const leavesInside = opts.addressEgress || ((addr) => addressEgress(addr, { tunnelInterfaces }));
  /** Reuse the answer v for ttl(v) ms; parallel callers share one question. */
  const remember = (ask, ttl) => {
    let kept = null;
    let running = null;
    return () => {
      const t = now();
      if (kept && t - kept.at >= 0 && t - kept.at < ttl(kept.v)) return kept.v;
      running ??= ask().then((v) => { kept = { at: t, v }; return v; }).finally(() => { running = null; });
      return running;
    };
  };
  const safe = (name, ask) => async () => {
    try { const r = await ask(); return r && r.tunnel === true ? r : { tunnel: false, grund: name + ": " + ((r && r.grund) || "no tunnel") }; }
    catch (e) { return { tunnel: false, grund: name + ": " + short(e) }; }
  };
  // strict: without an exit node the route decides, and that is asked every second; no need to ask Tailscale more often
  const viaTailscale = mode === "route" ? null : remember(safe("tailscale", tailscaleEgress || (async () => ({ grund: "check unavailable" }))), (r) => (r.tunnel || mode === "strict" ? TAILSCALE_MS : FAIL_MS));
  const viaRoute = mode === "tailscale" ? null : remember(safe("route", route), () => ROUTE_MS);
  const known = new Map(); // address -> its remembered question; null = inside the tunnel, else the reason
  const outside = (addr) => {
    if (!known.has(addr)) {
      if (known.size > 512) known.clear();
      known.set(addr, remember(() => leavesInside(addr).catch(short), () => ROUTE_MS));
    }
    return known.get(addr)();
  };
  const dns = async () => {
    const { servers, all } = nameservers();
    const asked = await Promise.all(servers.slice(0, 6).map(async (a) => [a, await outside(a)]));
    const bad = asked.filter(([, reason]) => reason);
    return bad.length && (all || bad.length === asked.length) ? "name lookups leave outside the tunnel: nameserver " + bad[0][0] + " " + bad[0][1].replace(bad[0][0] + " ", "") : null;
  };

  const check = async ({ adressen } = {}) => {
    const no = (reason) => ({ tunnel: false, exit: null, grund: "no VPN tunnel (" + reason + ")" });
    try {
      const first = viaTailscale && (await viaTailscale());
      const base = first && first.tunnel ? first : viaRoute ? await viaRoute() : null;
      if (!base || !base.tunnel) return no([first, base].filter(Boolean).map((r) => r.grund).join("; "));
      const [names, ...targets] = await Promise.all([dnsCheck === "require" ? dns() : null, ...(adressen || []).map(outside)]);
      const reason = targets.find(Boolean) || (names && names + "; set your VPN's DNS server, or \"dnsCheck\": \"warn\" in the config to accept this");
      return reason ? no(reason) : base;
    } catch (e) { return no(short(e)); }
  };
  check.jeZiel = true; // the core passes the addresses of every connection
  check.dns = async () => { try { return await dns(); } catch (e) { return short(e); } };
  return check;
}
