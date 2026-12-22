import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../../package.json";
import { bundle } from "../../lib/web/serve.ts";
import { type Page, PAGES } from "../../lib/web/types.ts";
import { sampleAt } from "./sample.ts";

type Size = { width: number; height: number };
type Shot = { format: "webp" | "jpeg"; quality: number };
type Chrome = { send(method: "Page.captureScreenshot", shot: Shot): Promise<{ data: string }> };
type Tab = {
  on(event: "pageerror", hear: (e: Error) => void): void;
  on(event: "console", hear: (m: { type(): string; text(): string }) => void): void;
  goto(url: string): Promise<unknown>;
  evaluate<T>(run: (arg: T) => unknown, arg?: T): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  clock: { install(o: { time: Date }): Promise<void>; pauseAt(time: Date): Promise<void>; runFor(ms: number): Promise<void> };
  context(): { newCDPSession(tab: Tab): Promise<Chrome> };
  close(): Promise<void>;
};
type Browser = { newPage(o: { viewport: Size; deviceScaleFactor: number }): Promise<Tab>; close(): Promise<void> };
type Playwright = { chromium: { launch(o: { channel: "chrome" }): Promise<Browser> } };

const ROOT = join(import.meta.dir, "../..");
const OUT = join(ROOT, "site/public/web");
const NOW = new Date("2026-12-16T10:24:00");
const PICTURE: Size = { width: 1280, height: 800 };
const LIVE: Size = { width: 1060, height: 780 };
const FILMS: Record<string, Size> = { "live-wide": { width: 1240, height: 760 }, "live-phone": { width: 390, height: 700 } };
const SETTLE_MS = 2_500;
const QUALITY = 90;
const FPS = 30;
const LOOP_S = 8;
const BLEND_S = 0.2;

const sample = sampleAt(NOW.getTime());
const { assets } = await bundle();
const json = (body: unknown) => (body === undefined ? new Response("null", { status: 404 }) : Response.json(body));
const isPage = (name: string | undefined): name is Page => PAGES.some((p) => p === name);

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  fetch(req) {
    const { pathname } = new URL(req.url);
    const [, api, kind, id = ""] = pathname.split("/").map(decodeURIComponent);
    const asset = assets.get(pathname);
    if (asset) return new Response(asset.body, { headers: { "content-type": asset.type } });
    if (api !== "api") return new Response(Bun.file(join(ROOT, "web/index.html")));
    if (kind === "feed" && isPage(id)) return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ ok: true, data: sample.pages[id] })}\n\n`)) }), { headers: { "content-type": "text/event-stream" } });
    if (kind === "me") return json(sample.me);
    if (kind === "engine") return json({ ...sample.engine, version });
    if (kind === "job") return json(sample.jobs[id]);
    if (kind === "note") return json(sample.notes[id]);
    if (kind === "decided") return json(sample.decided);
    return json(undefined);
  },
});

const wrong: string[] = [];

async function open(browser: Browser, name: Page, viewport: Size): Promise<Tab> {
  const tab = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  tab.on("pageerror", (e) => wrong.push(`${name}: ${e.message}`));
  tab.on("console", (m) => m.type() === "error" && wrong.push(`${name}: ${m.text()}`));
  await tab.clock.install({ time: NOW });
  await tab.goto(`http://127.0.0.1:${server.port}/${name === "live" ? "" : name}`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(SETTLE_MS);
  return tab;
}

const shoot = async (chrome: Chrome, shot: Shot) => Buffer.from((await chrome.send("Page.captureScreenshot", shot)).data, "base64");
const still = (chrome: Chrome) => shoot(chrome, { format: "webp", quality: QUALITY });
const keep = (name: string, bytes: Buffer) => writeFileSync(join(OUT, `${name}.webp`), bytes);

async function picture(browser: Browser, name: Page) {
  const tab = await open(browser, name, name === "live" ? LIVE : PICTURE);
  keep(name, await still(await tab.context().newCDPSession(tab)));
  await tab.close();
}

async function film(browser: Browser, name: string, size: Size) {
  const tab = await open(browser, "live", size);
  const chrome = await tab.context().newCDPSession(tab);
  await tab.clock.pauseAt(new Date(NOW.getTime() + 60_000));
  const draft = join(drafts, `${name}.mp4`);
  let first: Buffer | null = null;
  const encoder = Bun.spawn(
    ["ffmpeg", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", `${FPS}`, "-c:v", "mjpeg", "-i", "-", "-filter_complex", `[0]split[a][b];[a]trim=${BLEND_S}:${LOOP_S + BLEND_S},setpts=PTS-STARTPTS,settb=1/${FPS}[body];[b]trim=0:${BLEND_S},setpts=PTS-STARTPTS,settb=1/${FPS}[head];[body][head]xfade=transition=fade:duration=${BLEND_S}:offset=${LOOP_S - BLEND_S},format=yuv420p[v]`, "-map", "[v]", "-c:v", "libx264", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an", draft],
    { stdin: "pipe", stderr: "pipe" },
  );
  for (let i = 0; i < (LOOP_S + BLEND_S) * FPS; i++) {
    await tab.clock.runFor(1000 / FPS);
    await tab.evaluate((step) => {
      for (const a of document.getAnimations()) {
        const at = Number(a.currentTime ?? 0);
        if (a.playState !== "paused") a.pause();
        const end = Number(a.effect?.getComputedTiming().endTime ?? Infinity);
        if (at + step >= end) a.finish();
        else a.currentTime = at + step;
      }
    }, 1000 / FPS);
    encoder.stdin.write(await shoot(chrome, { format: "jpeg", quality: 95 }));
    await encoder.stdin.flush();
    if (i === BLEND_S * FPS) first = await still(chrome);
  }
  await encoder.stdin.end();
  if (await encoder.exited) throw new Error(await new Response(encoder.stderr).text());
  copyFileSync(draft, join(OUT, `${name}.mp4`));
  if (first) keep(name, first);
  await tab.close();
}

const { chromium }: Playwright = createRequire(join(homedir(), ".claude/skills/iso/scripts/package.json"))("playwright");
const only = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(OUT, { recursive: true });
const drafts = mkdtempSync(join(tmpdir(), "twin-shots-"));
try {
  await Promise.all([...(only === "films" ? [] : PAGES.map((name) => picture(browser, name))), ...(only === "pictures" ? [] : Object.entries(FILMS).map(([name, size]) => film(browser, name, size)))]);
} finally {
  await browser.close();
  await server.stop(true);
  rmSync(drafts, { recursive: true, force: true });
}
if (wrong.length) throw new Error(wrong.join("\n"));
console.log(`site/public/web is up to date, from sample data`);
