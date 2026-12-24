import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./profile.ts";

const LOCKS = join(ROOT, "state/.locks");
const TRY_MS = 25;
const EMPTY_MS = 2_000;
const OLD_MS = 15 * 60_000;

function isLeft(file: string): boolean {
  try {
    const pid = Number(readFileSync(file, "utf8"));
    if (Date.now() - statSync(file).mtimeMs > (pid ? OLD_MS : EMPTY_MS)) return true;
    if (!pid) return false;
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e instanceof Error && "code" in e && e.code === "ESRCH";
  }
}

function take(file: string): boolean {
  mkdirSync(LOCKS, { recursive: true });
  try {
    const fd = openSync(file, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return true;
  } catch (e) {
    if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    if (isLeft(file)) rmSync(file, { force: true });
    return false;
  }
}

export const BUSY = Symbol("busy");

export async function withLock<T>(name: string, waitMs: number, work: () => T | Promise<T>): Promise<T | typeof BUSY> {
  const file = join(LOCKS, `${name}.lock`);
  for (const end = Date.now() + waitMs; !take(file); await Bun.sleep(TRY_MS)) if (Date.now() >= end) return BUSY;
  try {
    return await work();
  } finally {
    rmSync(file, { force: true });
  }
}
