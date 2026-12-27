// Standalone - minimal MCP server over stdio (newline-delimited JSON-RPC 2.0), no dependencies.
// Implements initialize, ping, tools/list and tools/call with cancellation and progress. supervisor.mjs runs it in a process of
// its own, so that a page that keeps the engine busy never silences the server.
import os from "node:os";
import readline from "node:readline";
import { CMD } from "./brand.mjs";
import { DETAILS_SCHEMA } from "./details.mjs";

export const PROTOCOL_VERSIONS = Object.freeze(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
const PROGRESS_MS = 1000; // at most one progress message per second and call
const PROGRESS_QUIET_MS = 10000; // and one while nothing new was read

/**
 * Core result {content, details} -> MCP CallToolResult. structured: add the details as structuredContent. Off by default: several
 * clients (Claude Code among them) then hand the model only the details and drop the text, i.e. the page and its envelope.
 */
export function toCallResult(r, { structured = false } = {}) {
  const content = Array.isArray(r && r.content)
    ? r.content.filter((c) => c && typeof c === "object" && (c.type === "text" || c.type === "image"))
    : [{ type: "text", text: CMD + ": empty result" }];
  const details = r && r.details && typeof r.details === "object" ? r.details : null;
  const out = { content: content.length ? content : [{ type: "text", text: "" }] };
  if (details && structured) out.structuredContent = details;
  if (details && details.ok === false) out.isError = true;
  return out;
}

export function initializeResult(params, serverInfo) {
  const want = params && params.protocolVersion;
  return {
    protocolVersion: PROTOCOL_VERSIONS.includes(want) ? want : PROTOCOL_VERSIONS[0],
    capabilities: { tools: { listChanged: false } },
    serverInfo,
    instructions: "Read the web with these tools: search_web to find pages, read_page for one page (add question for " +
      "facts), crawl_site for a whole site, query_site to ask a crawled site again. Do not guess URLs; search first.",
  };
}

/** Progress of one call: pages read so far, throttled; keeps clients with a timeout alive during long crawls. */
function progressReporter(token, send) {
  let pages = 0;
  let sent = 0;
  let last = Date.now();
  const say = () => {
    last = Date.now();
    sent = Math.max(sent + 0.001, pages); // the protocol wants an increasing value
    send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: sent, message: pages === 1 ? "1 address read" : pages + " addresses read" } });
  };
  const timer = setInterval(() => { if (Date.now() - last >= PROGRESS_QUIET_MS) say(); }, PROGRESS_MS);
  timer.unref?.();
  return { onProgress: (n) => { pages = n; if (Date.now() - last >= PROGRESS_MS) say(); }, stop: () => clearInterval(timer) };
}

/**
 * Handle one JSON-RPC message; returns the response object or null (notification, cancelled call). host: from createHost (lazy:
 * getHost() is awaited on the first tools call, so initialize answers fast). send: for progress notifications.
 */
export function createHandler({ getHost, serverInfo, send = () => {} }) {
  const running = new Map(); // request id -> AbortController
  const handle = async function handle(msg) {
    const isReq = msg && typeof msg === "object" && msg.jsonrpc === "2.0" && typeof msg.method === "string";
    if (!isReq) return msg && msg.id !== undefined ? { jsonrpc: "2.0", id: msg.id ?? null, error: { code: -32600, message: "invalid request" } } : null;
    const notify = msg.id === undefined || msg.id === null;
    const ok = (result) => (notify ? null : { jsonrpc: "2.0", id: msg.id, result });
    const fail = (code, message) => (notify ? null : { jsonrpc: "2.0", id: msg.id, error: { code, message } });
    try {
      switch (msg.method) {
        case "initialize":
          return ok(initializeResult(msg.params, serverInfo));
        case "notifications/initialized":
          return null;
        case "notifications/cancelled":
          running.get(msg.params && msg.params.requestId)?.abort();
          return null;
        case "ping":
          return ok({});
        case "tools/list": {
          const h = await getHost();
          return ok({ tools: h.tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, ...(h.structuredOutput ? { outputSchema: DETAILS_SCHEMA } : {}), annotations: t.annotations })) });
        }
        case "tools/call": {
          const stop = new AbortController();
          if (!notify) running.set(msg.id, stop); // before the first await: a cancellation can arrive right behind the call
          const p = msg.params || {};
          const token = p._meta && p._meta.progressToken;
          const progress = typeof token === "string" || Number.isInteger(token) ? progressReporter(token, send) : null;
          try {
            const h = await getHost();
            if (!h.tools.some((t) => t.name === p.name)) return fail(-32602, "unknown tool: " + String(p.name));
            if (stop.signal.aborted) return null;
            const r = await h.call(p.name, p.arguments || {}, { listedOnly: true, signal: stop.signal, ...(progress ? { onProgress: progress.onProgress } : {}) });
            return stop.signal.aborted ? null : ok(toCallResult(r, { structured: h.structuredOutput })); // the protocol expects no answer to a cancelled call
          } finally {
            progress?.stop();
            running.delete(msg.id);
          }
        }
        default:
          return fail(-32601, "method not found: " + msg.method);
      }
    } catch (e) {
      return fail(-32603, "internal error: " + String((e && e.message) || e).split(os.homedir()).join("~").slice(0, 300));
    }
  };
  handle.cancelAll = () => { for (const c of running.values()) c.abort(); };
  return handle;
}

/** Read newline-delimited JSON-RPC from input; onMessage(msg) per message, onError(response) for unreadable lines. Resolves at the end. */
export async function readMessages(input, onMessage, onError) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { onError({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); return; }
    for (const m of Array.isArray(msg) ? msg : [msg]) onMessage(m);
  });
  await new Promise((resolve) => rl.on("close", resolve));
}

/** Run the server on stdin/stdout until stdin closes; cancelOnClose: open calls end then, too (the front process is gone). */
export async function serveStdio({ getHost, serverInfo, input = process.stdin, output = process.stdout, cancelOnClose = false, onClose = () => {} }) {
  // stdout belongs to the protocol: anything the core logs goes to stderr.
  for (const k of ["log", "info", "debug"]) console[k] = (...a) => process.stderr.write(a.map(String).join(" ") + "\n");
  const send = (obj) => { if (obj) output.write(JSON.stringify(obj) + "\n"); };
  const handle = createHandler({ getHost, serverInfo, send });
  const pending = new Set();
  await readMessages(input, (m) => {
    const p = handle(m).then(send, (e) => send({ jsonrpc: "2.0", id: m && m.id, error: { code: -32603, message: String(e) } }));
    pending.add(p);
    p.finally(() => pending.delete(p));
  }, send);
  if (cancelOnClose) handle.cancelAll();
  await Promise.allSettled([...pending]);
  onClose();
}
