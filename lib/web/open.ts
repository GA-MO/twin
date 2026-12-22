import { spawn } from "node:child_process";
import { join } from "node:path";
import { tr } from "../lang.ts";
import { CODE_ROOT } from "../profile.ts";
import { findWeb } from "./serve.ts";

export const IDLE_MS = 30 * 60_000;
const START_MS = 15_000;
const OPENER_MS = 3_000;

const opener = (url: string): string[] =>
  process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];

async function startWeb(): Promise<string> {
  const server = spawn(process.execPath, [join(CODE_ROOT, "twin.ts"), "web", "--idle", String(IDLE_MS)], { cwd: CODE_ROOT, detached: true, stdio: "ignore", windowsHide: true });
  let hasFailed = false;
  server.once("error", () => (hasFailed = true));
  server.once("exit", (code) => (hasFailed ||= code !== 0));
  server.unref();
  for (const end = Date.now() + START_MS; Date.now() < end && !hasFailed; await Bun.sleep(100)) {
    const url = await findWeb();
    if (url) return url;
  }
  server.kill();
  throw new Error(tr("เปิดเว็บไม่สำเร็จ · ดูสาเหตุด้วย bun twin.ts web", "The web page did not start. See why with: bun twin.ts web"));
}

export async function openWeb(): Promise<string> {
  const url = (await findWeb()) ?? (await startWeb());
  const [cmd = "", ...args] = opener(url);
  const why = tr(`เปิด browser ไม่ได้ · เปิดเองที่ ${url}`, `No browser opened. Open it yourself: ${url}`);
  await new Promise<void>((done, fail) => {
    const browser = spawn(cmd, args, { stdio: "ignore", detached: true });
    const settled = setTimeout(done, OPENER_MS);
    browser.once("error", () => fail(new Error(why)));
    browser.once("exit", (code) => {
      clearTimeout(settled);
      if (code === 0) done();
      else fail(new Error(why));
    });
    browser.unref();
  });
  return url;
}
