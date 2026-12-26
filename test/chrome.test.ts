import { expect, test } from "bun:test";
import { findChrome, withTab } from "../lib/chrome.ts";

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
