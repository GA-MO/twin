import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chrome, findChrome, withTab } from "../lib/chrome.ts";
import { isWindows } from "./system.ts";

test.skipIf(findChrome() === null)("a question to a frame that goes away is refused at once, and the next one is answered by the new frame", async () => {
  const html = (body: string) => new Response(`<!doctype html>${body}`, { headers: { "content-type": "text/html" } });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => html(new URL(r.url).pathname === "/in" ? "<p>in" : `<iframe sandbox="allow-scripts" src="/in"></iframe>`) });
  try {
    await withTab({ width: 600, height: 400 }, async (tab) => {
      for (let i = 0; i < 5; i++) {
        await tab.go(`${server.url}?${i}`);
        expect(await tab.until(`document.body.textContent.includes("in")`, true)).toBe(true);
        const asked = performance.now();
        const answer = tab.runInside(`new Promise(() => {})`).then(() => "answered", () => "refused");
        await tab.go(`${server.url}?${i}-next`);
        expect(await answer).toBe("refused");
        expect(performance.now() - asked).toBeLessThan(10_000);
      }
    });
  } finally {
    await server.stop(true);
  }
}, 60_000);

const homes = () => readdirSync(tmpdir()).filter((name) => name.startsWith("twin-chrome-"));

test.skipIf(findChrome() === null || isWindows)("what Chrome writes in the temp folder stays in the folder that is removed with it", async () => {
  await withTab({ width: 600, height: 400 }, async () => {
    const [home = ""] = homes();
    expect(readlinkSync(join(tmpdir(), home, "SingletonSocket"))).toStartWith(join(tmpdir(), home));
  });
  expect(homes()).toEqual([]);
}, 60_000);

test.skipIf(isWindows)("a part of Chrome that still writes for a moment after Chrome has ended leaves no folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slow-chrome-"));
  const bin = join(dir, "chrome"), before = process.env["CHROME"];
  writeFileSync(bin, `#!/bin/sh\n(for i in 1 2 3 4 5 6 7 8; do sleep 0.05; mkdir -p "$TMPDIR/Default"; echo x > "$TMPDIR/Default/$i"; done) > /dev/null 2>&1 &\necho drawn\n`);
  chmodSync(bin, 0o755);
  process.env["CHROME"] = bin;
  try {
    expect(await chrome([])).toBe("drawn\n");
    await Bun.sleep(700);
    expect(homes()).toEqual([]);
  } finally {
    if (before === undefined) delete process.env["CHROME"];
    else process.env["CHROME"] = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
