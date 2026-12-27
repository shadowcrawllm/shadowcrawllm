// Standalone - private temp directory in memory. The browser library, the browser and the helpers create their short-lived
// files under TMPDIR; on most systems that is a disk. This points TMPDIR of this process at a private directory (0700) on a
// memory file system, removes it when the process ends and clears what killed processes left behind.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { raeumeVerwaiste } from "../../ablage.js";
import { CMD } from "./brand.mjs";

const TMPFS_MAGIC = 0x01021994;
const RAMFS_MAGIC = 0x858458f6;
const MIN_FREE = 192 * 1024 * 1024;
const MARKER = ".owned-by-" + CMD; // only directories with this file are ever removed
const NAME_RE = new RegExp("^" + CMD + "-(\\d+)-[A-Za-z0-9]{6}$");

/** Directory on a memory file system with room, where this user may create and start files. */
function usable(dir) {
  let d = null;
  try {
    const s = fs.statfsSync(dir);
    if (![TMPFS_MAGIC, RAMFS_MAGIC].includes(Number(s.type)) || Number(s.bavail) * Number(s.bsize) < MIN_FREE) return null;
    d = fs.mkdtempSync(path.join(dir, CMD + "-" + process.pid + "-"));
    fs.writeFileSync(path.join(d, MARKER), "", { mode: 0o600 });
    // the browser start uses a small script from here: a noexec mount (Docker's /dev/shm) does not work
    const probe = path.join(d, "probe");
    fs.writeFileSync(probe, "#!/bin/sh\nexit 0\n", { mode: 0o700 });
    const ok = spawnSync(probe, [], { stdio: "ignore", timeout: 5000 }).status === 0;
    fs.rmSync(probe, { force: true });
    if (ok) return d;
  } catch { /* next candidate */ }
  if (d) fs.rmSync(d, { recursive: true, force: true });
  return null;
}

/** Remove directories of dead processes of the same user (SIGKILL, crash, power-off of a container). */
export const sweep = (dir) => raeumeVerwaiste(dir, NAME_RE, MARKER);

let current = null; // {dir, memory}
/**
 * Set TMPDIR for this process (once). -> {dir, memory}: memory false = no memory file system found, TMPDIR stays as it was and
 * the browser's temporary profile touches the disk (doctor and the server's start-up line say so).
 */
export function privateTmp() {
  if (current && (!current.memory || fs.existsSync(current.dir))) return current;
  for (const c of ["/dev/shm", os.tmpdir(), process.env.XDG_RUNTIME_DIR]) {
    if (!c || !path.isAbsolute(c)) continue;
    sweep(c);
    const dir = usable(c);
    if (!dir) continue;
    process.env.TMPDIR = dir;
    process.once("exit", () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
    current = { dir, memory: true };
    return current;
  }
  current = { dir: os.tmpdir(), memory: false };
  return current;
}
