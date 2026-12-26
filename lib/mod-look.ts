import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type KeyTab, type Tab, withTab } from "./chrome.ts";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { readPages, refreshPages } from "./mods.ts";
import { ROOT } from "./profile.ts";
import type { Trial } from "./web/mods.ts";
import { type Page, PAGES } from "./web/types.ts";

const Spot = z.tuple([z.number(), z.number()]);
const OUT = join(ROOT, "state/pages");
const PORT = 4760;
const HEIGHT = 800;
const SIZES = [375, 768, 1280].map((width) => ({ width, height: HEIGHT }));
const BIG = { width: 1920, height: 1080 };
const MORE = 40;
const TALLEST = 3_200;
const BAR = 60;
const SETTLE_MS = 900;
const LOAD_MS = 12_000;
const DRAWN = `document.querySelector(".my .cover.gone") !== null || document.querySelector(".my > .state") !== null`;

const AT = /^at:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/;
const SIZE = /^size:(\d{3,4})x(\d{3,4})$/;
type Asked = { at: number | null; name: string; size: { width: number; height: number } | null; rest: string[] };
function askedIn(words: string[]): Asked {
  const found = words.map((w) => AT.exec(w)?.[1]).find((t) => t !== undefined);
  const at = found === undefined ? null : new Date(found).getTime();
  if (at !== null && Number.isNaN(at)) throw new Error(tr(`เวลา ${found} ไม่มีจริง`, `there is no time ${found}`));
  const [, width, height] = words.map((w) => SIZE.exec(w)).find((m) => m !== null) ?? [];
  const odd = words.find((w) => /^size:/.test(w) && !SIZE.test(w));
  if (odd) throw new Error(tr(`${odd} ต้องเป็นแบบ size:480x800`, `${odd} must look like size:480x800`));
  return { at, name: found === undefined ? "" : `at-${found.replace(/[-:]/g, "")}`, size: width && height ? { width: Number(width), height: Number(height) } : null, rest: words.filter((w) => !AT.test(w) && !SIZE.test(w)) };
}

async function withPages<T>(trial: Trial, work: (url: string) => Promise<T>, at: number | null = null): Promise<T> {
  const { serveWeb } = await import("./web/serve.ts");
  const web = await serveWeb(PORT + (at !== null ? 2 : trial === "empty" ? 1 : 0), false, null, trial, at);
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

const lookAtTwin = (names: Page[]) =>
  withPages("now", (url) =>
    withTab({ width: 1280, height: HEIGHT }, async (tab) => {
      const files: string[] = [];
      for (const name of names) {
        await tab.go(`${url}/${name}`);
        await tab.until(`document.querySelector(".nav") !== null && document.querySelector("[aria-label=Loading]") === null`, false, LOAD_MS);
        await Bun.sleep(SETTLE_MS);
        const file = join(OUT, `twin-${name}-1280.png`);
        await tab.picture(file);
        files.push(shown(file));
      }
      return files;
    }),
  );

export async function lookAtPage(name: string, given: string[] = []): Promise<string[]> {
  const { at, name: when, size, rest: places } = askedIn(given);
  await refreshPages();
  const { pages, paused } = readPages();
  const twinPages = PAGES.filter((p) => [name, ...given].includes(p));
  if (twinPages.length === given.length + 1 && ![...pages, ...paused].some((p) => p.name === name)) {
    mkdirSync(OUT, { recursive: true });
    return lookAtTwin(twinPages);
  }
  const stopped = paused.find((p) => p.name === name);
  if (stopped) throw new Error(`${stopped.title}: ${stopped.why}`);
  if (!pages.some((p) => p.name === name)) throw new Error(tr(`ไม่มีหน้า ${name}`, `there is no page ${name}`));
  const hasDrawings = (pages.find((p) => p.name === name)?.manifest.widgets?.drawings.length ?? 0) > 0;
  const hasGrid = pages.find((p) => p.name === name)?.manifest.widgets !== null;
  mkdirSync(OUT, { recursive: true });
  const lines: string[] = [];
  for (const kind of places.length || at !== null || size ? (["now"] as const) : (["now", "empty"] as const))
    await withPages(kind, (url) =>
      withTab({ width: 1280, height: HEIGHT }, async (tab) => {
        for (const place of places.length ? places : [""]) for (const { width, height } of size ? [size] : hasDrawings ? [{ width: 1280, height: HEIGHT }] : kind === "empty" ? SIZES : [...SIZES, BIG]) {
          await tab.resize({ width, height });
          const wrong = await open(tab, url, place ? `${name}/${place}` : name);
          const file = join(OUT, `${[name, place || (when ? "" : kind), when, size ? `${width}x${height}` : width].filter(Boolean).join("-")}.png`);
          if (width < 1280 && hasGrid && !size) {
            const high = Number(await tab.runInside("document.documentElement.scrollHeight").catch(() => 0));
            await tab.resize({ width, height: Math.min(TALLEST, Math.max(HEIGHT, high + 2 * BAR)) });
            await Bun.sleep(SETTLE_MS);
          }
          await tab.picture(file);
          const isLong = !hasGrid && Number(await tab.runInside("document.documentElement.scrollHeight - innerHeight").catch(() => 0)) > MORE;
          if (isLong) {
            await tab.runInside("scrollTo(0, document.documentElement.scrollHeight)");
            await Bun.sleep(SETTLE_MS);
            await tab.picture(file.replace(".png", "-end.png"));
          }
          const over = Number(await tab.runInside("document.documentElement.scrollWidth - innerWidth").catch(() => 0));
          lines.push([shown(file), isLong && tr("และส่วนท้ายใน -end.png", "and its end in -end.png"), wrong && `⚠ ${wrong}`, over > 0 && `⚠ ${tr(`กว้างเกินจอ ${over}px`, `${over}px wider than the screen`)}`].filter(Boolean).join(" · "));
        }
      }),
      at,
    );
  return lines;
}

const SAID = `[...document.querySelectorAll("dialog[open] h2, .notices .bar-line span, .problem span")].map((e) => e.textContent.trim()).filter(Boolean).join(" · ")`;
const PRESSED_MS = 1_200;
const typing = (words: string) => `(() => {
  const el = document.activeElement, words = ${JSON.stringify(words)};
  if (!["date", "time", "month", "week", "datetime-local"].includes(el?.type)) return document.execCommand("insertText", false, words);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, words);
  for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
  return el.value !== "";
})()`;

async function step(tab: KeyTab, pick: string, before: string[]): Promise<void> {
  const typed = /^(type|key):(.*)$/s.exec(pick);
  if (typed) {
    const [, how = "", what = ""] = typed;
    if (!what) throw new Error(tr(`หลัง ${how}: ต้องมีคำหรือปุ่ม · ล้างช่องด้วย "key:Backspace"`, `${how}: needs something after it · empty a field with "key:Backspace"`));
    if (how === "key") await tab.key(what);
    else if (!(await tab.runInside(typing(what)))) throw new Error(tr(`ช่องนี้ไม่รับ ${what} · ช่องวันที่ใช้ 2027-01-13 ช่องเวลาใช้ 09:30`, `this field does not take ${what} · a date is written 2027-01-13 and a time 09:30`));
    return;
  }
  const spot = Spot.nullable().parse(await tab.runInside(`(() => { const el = document.querySelector(${JSON.stringify(pick)}); if (!el) return null; el.scrollIntoView({ block: "center" }); const { x, y, width, height } = el.getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`));
  if (!spot) throw new Error(tr(`ไม่มี ${pick} ในหน้า หลังกด ${before.join(" ") || "-"}`, `there is no ${pick} on the page after ${before.join(" ") || "-"}`));
  const top = z.number().parse(await tab.run(`document.querySelector("iframe").getBoundingClientRect().top`));
  await tab.press(spot[0], spot[1] + top);
}

export async function pressPage(name: string, given: string[]): Promise<string[]> {
  const { at, size, rest: picks } = askedIn(given);
  await refreshPages();
  if (!readPages().pages.some((p) => p.name === name)) throw new Error(tr(`ไม่มีหน้า ${name} หรือหน้านั้นหยุดอยู่`, `there is no page ${name}, or it is paused`));
  mkdirSync(OUT, { recursive: true });
  return withPages("now", (url) =>
    withTab(size ?? { width: 1280, height: HEIGHT }, async (tab) => {
      const wrong = await open(tab, url, name);
      if (wrong) throw new Error(wrong);
      const lines: string[] = [];
      for (const old of readdirSync(OUT)) if (old.startsWith(`${name}-press-`)) rmSync(join(OUT, old), { force: true });
      for (const [i, pick] of picks.entries()) {
        await step(tab, pick, picks.slice(0, i));
        await Bun.sleep(PRESSED_MS);
        const file = join(OUT, `${name}-press-${i + 1}.png`);
        await tab.picture(file);
        const [said, broke] = [await tab.run(SAID).catch(() => ""), await tab.runInside(BROKE).catch(() => "")];
        lines.push([pick, shown(file), typeof said === "string" && said, typeof broke === "string" && broke && `⚠ ${broke}`].filter(Boolean).join(" · "));
      }
      return lines;
    }),
    at,
  );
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
