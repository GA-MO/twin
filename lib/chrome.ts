import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tr } from "./lang.ts";

const PLACES: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  win32: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"],
};
const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];
const LIMIT_MS = 5 * 60_000;

export const findChrome = (): string | null => process.env["CHROME"] ?? (PLACES[process.platform] ?? []).find(existsSync) ?? NAMES.map((n) => Bun.which(n)).find((p) => p !== null) ?? null;

export async function chrome(args: string[]): Promise<string> {
  const bin = findChrome();
  if (!bin) throw new Error(tr("ไม่พบ Chrome ในเครื่องนี้: ติดตั้ง Chrome หรือบอกที่อยู่ด้วย CHROME=<path>", "Chrome is not on this computer: install it, or say where it is with CHROME=<path>"));
  const home = mkdtempSync(join(tmpdir(), "twin-chrome-"));
  try {
    const p = Bun.spawn([bin, "--headless=new", `--user-data-dir=${home}`, "--no-first-run", "--hide-scrollbars", ...args], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: LIMIT_MS });
    const [out] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    return out;
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}
