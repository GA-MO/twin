import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Tab, withTab } from "./chrome.ts";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { readPages, refreshPages } from "./mods.ts";
import { ROOT } from "./profile.ts";
import type { Trial } from "./web/mods.ts";

const OUT = join(ROOT, "state/pages");
const PORT = 4760;
const WIDTHS = [375, 768, 1280];
const HEIGHT = 800;
const TALLEST = 3_200;
const BAR = 60;
const SETTLE_MS = 900;
const LOAD_MS = 12_000;
const DRAWN = `document.querySelector(".my .cover.gone") !== null || document.querySelector(".my > .state") !== null`;

async function withPages<T>(trial: Trial, work: (url: string) => Promise<T>): Promise<T> {
  const { serveWeb } = await import("./web/serve.ts");
  const web = await serveWeb(PORT + (trial === "empty" ? 1 : 0), false, null, trial);
  const url = "already" in web ? web.already : web.url;
  try {
    return await work(url);
  } finally {
    if (!("already" in web)) await web.stop();
  }
}

const BROKE = `[...document.querySelectorAll("[data-broke]")].map((e) => e.dataset.broke).join(", ")`;

async function open(tab: Tab, url: string, at: string): Promise<string | null> {
  await tab.go(`${url}/my/${at}`);
  const isDrawn = await tab.until(DRAWN, false, LOAD_MS);
  await Bun.sleep(SETTLE_MS);
  const said = await tab.run(`document.querySelector(".my > .state .err")?.textContent ?? document.querySelector(".my .problem span")?.textContent ?? null`);
  const broke = await tab.runInside(BROKE).catch(() => "");
  if (typeof broke === "string" && broke) return broke;
  return typeof said === "string" ? said : isDrawn ? null : tr("โหลดไม่จบ", "it never finished loading");
}

export async function lookAtPage(name: string, places: string[] = []): Promise<string[]> {
  await refreshPages();
  const { pages, paused } = readPages();
  const stopped = paused.find((p) => p.name === name);
  if (stopped) throw new Error(`${stopped.title}: ${stopped.why}`);
  if (!pages.some((p) => p.name === name)) throw new Error(tr(`ไม่มีหน้า ${name}`, `there is no page ${name}`));
  const hasDrawings = (pages.find((p) => p.name === name)?.manifest.widgets?.drawings.length ?? 0) > 0;
  mkdirSync(OUT, { recursive: true });
  const lines: string[] = [];
  for (const kind of places.length ? (["now"] as const) : (["now", "empty"] as const))
    await withPages(kind, (url) =>
      withTab({ width: 1280, height: HEIGHT }, async (tab) => {
        for (const place of places.length ? places : [""]) for (const width of hasDrawings ? [1280] : WIDTHS) {
          await tab.resize({ width, height: HEIGHT });
          const wrong = await open(tab, url, place ? `${name}/${place}` : name);
          const file = join(OUT, `${[name, place || kind, width].join("-")}.png`);
          if (width < 1280) {
            const high = Number(await tab.runInside("document.documentElement.scrollHeight").catch(() => 0));
            await tab.resize({ width, height: Math.min(TALLEST, Math.max(HEIGHT, high + 2 * BAR)) });
            await Bun.sleep(SETTLE_MS);
          }
          await tab.picture(file);
          const over = Number(await tab.runInside("document.documentElement.scrollWidth - innerWidth").catch(() => 0));
          lines.push([shown(file), wrong && `⚠ ${wrong}`, over > 0 && `⚠ ${tr(`กว้างเกินจอ ${over}px`, `${over}px wider than the screen`)}`].filter(Boolean).join(" · "));
        }
      }),
    );
  return lines;
}

export async function tryPages(only?: string): Promise<{ name: string; why: string }[]> {
  await refreshPages();
  const pages = readPages().pages.filter((p) => only === undefined || p.name === only);
  if (!pages.length) return [];
  const wrong: { name: string; why: string }[] = [];
  await withPages("now", (url) =>
    withTab({ width: 1280, height: HEIGHT }, async (tab) => {
      for (const { name, manifest } of pages) {
        const said = await open(tab, url, name);
        if (said) wrong.push({ name, why: `${manifest.title}: ${said}` });
      }
    }),
  );
  return wrong;
}
