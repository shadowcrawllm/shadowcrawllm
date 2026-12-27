// Standalone - the MCP front process: speaks the protocol with the client and runs the engine (mcp.mjs) in a child process.
// Reading a very large page keeps a process busy for seconds, a crafted one could keep it busy for good. Here that never silences
// the server: ping and initialize are answered in this process, a cancelled call is over at once, and an engine that shows no
// sign of life for STALL_MS, or that dies, is replaced; its open calls end with an error. What it kept in memory is gone then.
import { spawn } from "node:child_process";
import { CMD } from "./brand.mjs";
import { initializeResult, readMessages } from "./mcp.mjs";

export const STALL_MS = 30000;
const BEAT_MS = 2000;

/** command: [program, ...args] of the engine (an MCP server on stdio). Resolves when the client closed input and all calls ended. */
export async function supervise({ command, serverInfo, input = process.stdin, output = process.stdout, stallMs = STALL_MS, beatMs = Math.min(BEAT_MS, stallMs / 4) }) {
  const send = (obj) => output.write(JSON.stringify(obj) + "\n");
  const open = new Map(); // request id -> true, or false when the client cancelled it
  let engine = null;
  let idle = () => {};
  const settle = () => { if (![...open.values()].some(Boolean)) idle(); };

  const start = () => {
    // through sh for the limit only: neither the engine nor its browser leaves a memory image on disk after a crash
    const child = spawn("/bin/sh", ["-c", "ulimit -c 0; exec \"$0\" \"$@\"", ...command], { stdio: ["pipe", "pipe", "inherit"] });
    const e = { child, seen: Date.now() };
    const lost = (why) => {
      if (engine !== e) return;
      engine = null;
      clearInterval(e.beat);
      child.kill("SIGKILL");
      for (const [id, wanted] of open) if (wanted) send({ jsonrpc: "2.0", id, error: { code: -32603, message: CMD + ": " + why + "; the call was ended, pages kept in memory are gone" } });
      open.clear();
      settle();
    };
    child.on("error", (x) => lost("the engine does not start (" + x.code + ")"));
    child.on("exit", () => lost("the engine stopped unexpectedly"));
    child.stdin.on("error", () => {});
    readMessages(child.stdout, (m) => {
      e.seen = Date.now();
      if (m.id === BEAT) return;
      if (m.method === undefined && m.id !== undefined) {
        const wanted = open.get(m.id);
        open.delete(m.id);
        if (wanted) send(m);
        settle();
      } else send(m); // progress
    }, () => {});
    // while calls are open the engine must answer a ping now and then
    e.beat = setInterval(() => {
      if (!open.size) { e.seen = Date.now(); return; }
      if (Date.now() - e.seen > stallMs) lost("the engine did not respond for " + Math.round(stallMs / 1000) + " s (a page too large or too complex to process)");
      else child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: BEAT, method: "ping" }) + "\n");
    }, beatMs);
    return e;
  };
  const toEngine = (m) => { engine ??= start(); engine.child.stdin.write(JSON.stringify(m) + "\n"); };
  const stop = () => { if (engine) { try { engine.child.kill("SIGTERM"); } catch {} } };
  process.once("exit", stop);

  await readMessages(input, (m) => {
    const request = m && typeof m === "object" && m.id !== undefined && m.id !== null;
    if (request && m.jsonrpc === "2.0" && m.method === "initialize") return send({ jsonrpc: "2.0", id: m.id, result: initializeResult(m.params, serverInfo) });
    if (request && m.jsonrpc === "2.0" && m.method === "ping") return send({ jsonrpc: "2.0", id: m.id, result: {} });
    if (request) { open.set(m.id, true); return toEngine(m); }
    if (m && m.method === "notifications/cancelled") {
      const id = m.params && m.params.requestId;
      if (open.has(id)) { open.set(id, false); toEngine(m); settle(); }
      return undefined;
    }
    return undefined; // other notifications need no engine
  }, send);
  if ([...open.values()].some(Boolean)) await new Promise((resolve) => { idle = resolve; });
  process.off("exit", stop);
  const e = engine;
  engine = null; // from here on its exit is expected
  if (!e) return;
  clearInterval(e.beat);
  const gone = new Promise((resolve) => e.child.once("exit", resolve));
  e.child.stdin.end();
  const t = setTimeout(() => e.child.kill("SIGTERM"), open.size ? 0 : 5000);
  await gone;
  clearTimeout(t);
}
const BEAT = CMD + "-heartbeat";
