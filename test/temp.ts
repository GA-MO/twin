import { afterAll } from "bun:test";
import { mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isWindows, removeDir } from "./system.ts";

const OF_A_RUN = /^twin-test-(\d+)$/;

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e instanceof Error && "code" in e && e.code === "EPERM";
  }
};

function removeRun(dir: string) {
  if (process.platform === "darwin") Bun.spawnSync(["chmod", "-RN", dir]);
  try {
    removeDir(dir);
  } catch (e) {
    console.warn(`${dir} is still in use, the next test run removes it: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const shared = tmpdir();
for (const name of readdirSync(shared)) {
  const pid = OF_A_RUN.exec(name)?.[1];
  if (pid && !isRunning(Number(pid))) removeRun(join(shared, name));
}

const own = join(shared, `twin-test-${process.pid}`);
mkdirSync(own, { recursive: true });
for (const name of isWindows ? ["TEMP", "TMP"] : ["TMPDIR"]) process.env[name] = own;

afterAll(() => removeRun(own), 60_000);
