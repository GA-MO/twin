import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { characterScript } from "../../web/my/character.tsx";
import type { Outcome } from "../actions.ts";
import { readButtons } from "../buttons.ts";
import { tr } from "../lang.ts";
import { LOOKS_DIR, ownLooks } from "../look-file.ts";
import { DEFAULT_LOOK, faceOf, LOOK_ID } from "../looks.ts";
import { PAGE_NAME, pageNamed, refreshPages } from "../mods.ts";
import { CODE_ROOT, loadProfile, READ_ROOT, ROOT } from "../profile.ts";
import { Answer, answer, changeFix, changeLesson, changeLook, changeNotes, changeStep, CollectorAct, FixAct, LessonAct, LookAct, NotesAct, push, PushAct, runCollectorAct, StepAct, stopCollectors, tracked, UpdateAct } from "./act.ts";
import { decidedData } from "./decided.ts";
import { selfParts } from "./self.ts";
import { jobDetail, stillFile } from "./detail.ts";
import { engineNow, updateEngine } from "./engine.ts";
import { createFeed, type Feed } from "./feed.ts";
import { createFrames, faceStyle, frameStyle } from "./frame.ts";
import { growthData } from "./growth.ts";
import { ACT_HEADER, isOwnHost, refuse, SECURITY_HEADERS } from "./guard.ts";
import { ideasNow } from "./ideas.ts";
import { liveData } from "./live.ts";
import { mediaResponse, sheetOf } from "./media.ts";
import { askings, breakPage, closeAsk, doForPage, keepForPage, ModBroke, ModDo, ModId, ModStore, openAsk, resumeByOwner, undoForPage } from "./mod-do.ts";
import { createModHub, modTabs, type Trial } from "./mods.ts";
import { noteDetail, notesData, searchNotes } from "./notes.ts";
import { profileData } from "./profile.ts";
import { projectsData } from "./projects.ts";
import { readTheme } from "../theme.ts";
import { VERSION } from "../version.ts";
import { createReader } from "./read.ts";
import { createStages } from "./stages.ts";
import { type ActResult, type DoResult, type Me, type Page, PAGES } from "./types.ts";
import { createUsage } from "./usage.ts";

export const WEB_PORT = 4700;
const PORT_TRIES = 20;
const BODY_MAX = 64 * 1024;
const STORE_BODY_MAX = 8 * 1024 * 1024;
const HEARTBEAT_MS = 20_000;
const LAST_WORD_MS = 50;
const NEWS_MS = 5_000;
const WHEN_MAX = 100;
const CLIENT = join(CODE_ROOT, "web");

const TOKENS = readFileSync(join(CLIENT, "tokens.css"), "utf8");
const FACE = readFileSync(join(CLIENT, "live/face.css"), "utf8");
const INDEX = readFileSync(join(CLIENT, "index.html"), "utf8");

type Asset = { body: Blob; type: string };

export async function bundle(): Promise<{ assets: Map<string, Asset>; build: string; style: string }> {
  const out = await Bun.build({
    entrypoints: [join(CLIENT, "app.tsx")],
    target: "browser",
    minify: true,
    external: ["/fonts/*"],
    splitting: true,
    naming: { entry: "[name].[ext]", chunk: "[name]-[hash].[ext]", asset: "[name].[ext]" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!out.success) throw new Error(out.logs.map(String).join("\n"));
  const folder = (dir: string, at: string, end: string, type: string) =>
    readdirSync(join(CLIENT, dir))
      .filter((f) => f.endsWith(end))
      .map((f): [string, Asset] => [`/${at}/${f}`, { body: Bun.file(join(CLIENT, dir, f)), type }]);
  const code = await Promise.all(out.outputs.map((o) => o.text()));
  const assets = new Map<string, Asset>([
    ...out.outputs.map((o): [string, Asset] => [`/${basename(o.path)}`, { body: o, type: o.type }]),
    ...folder("fonts", "fonts", ".woff2", "font/woff2"),
    ...folder("live/faces", "faces", ".webp", "image/webp"),
    ...folder("live/turns", "turns", ".webp", "image/webp"),
    ...folder("add/pictures", "add", ".webp", "image/webp"),
    ["/icon.svg", { body: Bun.file(join(CLIENT, "icon.svg")), type: "image/svg+xml" }],
  ]);
  return { assets, build: Bun.hash(code.join("\n")).toString(36), style: code[out.outputs.findIndex((o) => basename(o.path) === "app.css")] ?? "" };
}

const painted = (css: string) => readTheme().theme?.recolour(css) ?? css;
function pageHtml(): string {
  const { theme } = readTheme();
  return theme ? INDEX.replace('content="dark"', `content="${theme.isLight ? "light" : "dark"}"`).replace(/(name="theme-color" content=")[^"]+/, `$1${theme.ink}`) : INDEX;
}

async function bundleShim(): Promise<string> {
  const out = await Bun.build({ entrypoints: [join(CLIENT, "my/shim.ts")], target: "browser", format: "iife", minify: true });
  const [code] = out.outputs;
  if (!out.success || !code) throw new Error(out.logs.map(String).join("\n"));
  return code.text();
}

function characterNow(): string {
  const { look, name } = loadProfile();
  const own = ownLooks().looks;
  const character = faceOf(look, own) ?? faceOf(DEFAULT_LOOK, own);
  if (!character) throw new Error(`no character ${look}`);
  return characterScript(character);
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: SECURITY_HEADERS });
const decoded = (path: string): string[] | null => {
  try {
    return path.split("/").map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
};
const notFound = () => json({ ok: false, why: "Not found" }, 404);

type Subscribe = (send: (message: string) => void) => () => void;

function stream(subscribe: Subscribe, news: Feed, onClose: () => void): Response {
  const text = new TextEncoder();
  let stop = () => {};
  const closed = Promise.withResolvers<void>();
  void closed.promise.then(onClose);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(text.encode(chunk));
        } catch {
          stop();
        }
      };
      const leave = subscribe((message) => send(`data: ${message}\n\n`));
      const leaveNews = news.subscribe((message) => send(`event: me\ndata: ${message}\n\n`));
      const beat = setInterval(() => send(": here\n\n"), HEARTBEAT_MS);
      stop = () => {
        clearInterval(beat);
        leave();
        leaveNews();
        closed.resolve();
      };
    },
    cancel: () => stop(),
  });
  return new Response(body, { headers: { ...SECURITY_HEADERS, "content-type": "text/event-stream" } });
}

async function readBody<T>(req: Request, shape: z.ZodType<T>, max = BODY_MAX): Promise<T | null> {
  const raw = await req.text();
  if (raw.length > max) return null;
  try {
    return shape.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

function facePicture(id: string, file: string): Response {
  const isPicture = LOOK_ID.test(id) && /^(twin|worker|agent)\.webp$/.test(file) && existsSync(join(LOOKS_DIR, id, file));
  return isPicture ? new Response(Bun.file(join(LOOKS_DIR, id, file)), { headers: { ...SECURITY_HEADERS, "content-type": "image/webp" } }) : notFound();
}

const READ_ONLY = { ok: false, why: "This page is showing another twin's data, so it cannot change anything.", moved: false } as const satisfies ActResult;
const STOPPING = { ok: false, why: "twin is stopping, so nothing was sent.", moved: false } as const satisfies ActResult;
const BAD_BODY = { ok: false, why: "The page sent something this server does not understand. Reload the page.", moved: false } as const satisfies ActResult;

const PAGES_WAIT_MS = 700;

export type Web = { url: string; port: number; done: Promise<"stop" | "restart">; stop(): Promise<void> };

const clockAt = (at: number) => `{const Real=Date,ahead=${at - Date.now()};globalThis.Date=class extends Real{constructor(...given){if(given.length)super(...given);else super(Real.now()+ahead)}static now(){return Real.now()+ahead}}}\n`;

export async function serveWeb(port: number, isFixed: boolean, idleMs: number | null = null, trial: Trial | null = null, at: number | null = null): Promise<Web | { already: string }> {
  const [{ assets, build, style }, shim] = await Promise.all([bundle(), bundleShim()]);
  const frames = createFrames({
    "twin.js": () => (at === null ? shim : `${clockAt(at)}${shim}`),
    "twin.css": () => frameStyle(painted(TOKENS), readTheme().theme?.isLight ?? false),
    "face.css": () => faceStyle(painted(FACE), painted(TOKENS)),
    "character.js": characterNow,
  });
  const fixed: Omit<Me, "build" | "look" | "looks" | "mods"> = { name: loadProfile().name, version: VERSION, folder: ROOT, canAct: READ_ROOT === null };
  const reader = createReader();
  const usage = createUsage(loadProfile().sources.claudeCodeDir);
  const stages = createStages(() => feeds.notes.poke());
  const feeds: Record<Page, Feed> = {
    live: createFeed(() => {
      const now = Date.now();
      const runs = reader.open(now);
      return liveData(runs, (s) => reader.chatName(s, now), reader.asks(runs, now), reader.seesChats(now));
    }, 2_000),
    projects: createFeed(() => {
      const now = Date.now();
      return projectsData(reader.open(now), now);
    }, 5_000),
    notes: createFeed(() => {
      const now = Date.now();
      return notesData(reader.open(now), now, stages(now));
    }, 5_000),
    growth: createFeed(() => growthData(new Date()), 15_000),
    profile: createFeed(() => profileData(usage, Date.now(), () => feeds.profile.poke()), 10_000),
  };
  const acting = new Set<Promise<ActResult>>();
  let isStopping = false;
  const done = Promise.withResolvers<"stop" | "restart">();
  let openPages = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const watchIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = idleMs === null || openPages ? null : setTimeout(() => done.resolve("stop"), idleMs);
  };
  const meNow = (): Me => ({ ...fixed, build: `${build}${readTheme().theme?.sign ?? ""}`, look: loadProfile().look, looks: ownLooks().looks, mods: { at: frames.at, tabs: modTabs(trial !== null), asks: askings(), buttons: readButtons().buttons } });
  const news = createFeed(async () => {
    await refreshPages();
    return meNow();
  }, NEWS_MS);
  const hub = createModHub(() => ({ now: new Date(), reader: () => reader }), tracked, trial);
  const poke = () => {
    PAGES.forEach((p) => feeds[p].poke());
    news.poke();
    hub.poke();
  };
  const watched = (req: Request, server: Bun.Server<undefined>, subscribe: Subscribe): Response => {
    server.timeout(req, 0);
    openPages++;
    watchIdle();
    return stream(subscribe, news, () => {
      openPages--;
      watchIdle();
    });
  };

  const act = async <T>(req: Request, shape: z.ZodType<T>, run: (body: T) => Promise<ActResult>): Promise<Response> => {
    if (!fixed.canAct) return json(READ_ONLY, 403);
    const body = await readBody(req, shape);
    if (body === null) return json(BAD_BODY, 400);
    if (isStopping) return json(STOPPING, 503);
    const doing = run(body);
    acting.add(doing);
    const result = await doing.finally(() => acting.delete(doing));
    poke();
    return json(result, result.ok ? 200 : 409);
  };

  const modAct = async <T>(req: Request, shape: z.ZodType<T>, run: (body: T) => Promise<DoResult | Outcome | Record<string, Outcome>> | Outcome | Record<string, Outcome>, max?: number): Promise<Response> => {
    const no = (why: string, status: number) => json({ state: "failed", why } satisfies Outcome, status);
    if (!fixed.canAct) return no(READ_ONLY.why, 403);
    const body = await readBody(req, shape, max);
    if (body === null) return no(BAD_BODY.why, 400);
    if (isStopping) return no(STOPPING.why, 503);
    const result = await run(body);
    poke();
    return json(result);
  };

  async function handle(req: Request, server: Bun.Server<undefined>): Promise<Response> {
    const host = req.headers.get("host") ?? "";
    if (req.method === "GET" && isOwnHost(host, server.port ?? port)) {
      const { pathname, searchParams } = new URL(req.url);
      const [, first, ...file] = decoded(pathname) ?? [];
      if (first === "mod") return frames.serve(host, file, searchParams);
    }
    const no = refuse(req, server.port ?? port);
    if (no) return json({ ok: false, why: no.why }, no.status);
    watchIdle();
    const path = new URL(req.url).pathname;
    const parts = decoded(path);
    if (!parts) return notFound();
    const [, api, kind, ...rest] = parts;
    if (api !== "api") {
      if (req.method !== "GET") return notFound();
      if (parts[1] === "faces" && parts[2] === "own") return facePicture(parts[3] ?? "", parts[4] ?? "");
      const asset = assets.get(path);
      if (path === "/app.css") return new Response(painted(style), { headers: { ...SECURITY_HEADERS, "content-type": "text/css; charset=utf-8" } });
      if (asset) return new Response(asset.body, { headers: { ...SECURITY_HEADERS, "content-type": asset.type } });
      const isPage = path === "/" || path === "/add" || PAGES.some((p) => path === `/${p}`) || (parts[1] === "my" && PAGE_NAME.test(parts[2] ?? ""));
      const headers = { ...SECURITY_HEADERS, "content-security-policy": `${SECURITY_HEADERS["content-security-policy"]}; ${frames.hostPolicy(host)}` };
      if (isPage) return new Response(pageHtml(), { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
      if (req.headers.get("sec-fetch-dest") !== "document") return notFound();
      const meant = parts.length === 2 ? pageNamed(parts[1] ?? "")?.name : undefined;
      return new Response(null, { status: 302, headers: { ...SECURITY_HEADERS, location: meant ? `/my/${meant}` : "/" } });
    }
    if (req.method === "POST") {
      if (kind === "answer") return act(req, Answer, async (body) => {
        const result = await answer(body);
        reader.forget(body.run);
        return result;
      });
      if (kind === "collector") return act(req, CollectorAct, runCollectorAct);
      if (kind === "notes") return act(req, NotesAct, changeNotes);
      if (kind === "step") return act(req, StepAct, changeStep);
      if (kind === "look") return act(req, LookAct, changeLook);
      if (kind === "fix") return act(req, FixAct, changeFix);
      if (kind === "lesson") return act(req, LessonAct, changeLesson);
      if (kind === "push") return act(req, PushAct, push);
      if (kind === "mod") {
        server.timeout(req, 0);
        if (rest[0] === "do") return modAct(req, ModDo, (body) => doForPage(body, reader));
        if (rest[0] === "store") return modAct(req, ModStore, (body) => keepForPage(body, trial !== null), STORE_BODY_MAX);
        if (rest[0] === "undo") return modAct(req, ModId, undoForPage);
        if (rest[0] === "ask") return modAct(req, ModId, (body) => openAsk(body, reader));
        if (rest[0] === "broke") return modAct(req, ModBroke, breakPage);
        if (rest[0] === "resume") return modAct(req, ModId, resumeByOwner);
        if (rest[0] === "drop") return modAct(req, ModId, closeAsk);
      }
      if (kind === "update") {
        server.timeout(req, 0);
        return act(req, UpdateAct, async () => {
          const result = await updateEngine();
          if (result.ok) setTimeout(() => done.resolve("restart"), LAST_WORD_MS);
          return result;
        });
      }
      if (kind === "stop") {
        setTimeout(() => done.resolve("stop"), LAST_WORD_MS);
        return json({ ok: true });
      }
      return notFound();
    }
    if (kind === "here") return json({ ok: true });
    if (kind === "me") {
      if (loadProfile().sources.claudeCode) void usage.scan(Date.now());
      await Promise.race([refreshPages(), Bun.sleep(PAGES_WAIT_MS)]);
      return json(meNow());
    }
    if (kind === "feed") {
      const page = PAGES.find((p) => p === rest[0]);
      if (!page) return notFound();
      return watched(req, server, feeds[page].subscribe);
    }
    if (kind === "news") return watched(req, server, () => () => {});
    if (kind === "mod" && rest[0] === "feed") {
      const page = pageNamed(rest[1] ?? "")?.name;
      if (!page) return notFound();
      const query = new URL(req.url).searchParams;
      const since = Number(query.get("since")) || null;
      return watched(req, server, (send) => hub.join(page, query.getAll("when").slice(0, WHEN_MAX), since, !query.has("hidden"), send));
    }
    if (kind === "job") {
      const open = reader.one(rest[0] ?? "", Date.now());
      return open ? json(jobDetail(open)) : notFound();
    }
    if (kind === "note") {
      const note = noteDetail(rest[0] ?? "");
      return note ? json(note) : notFound();
    }
    if (kind === "media") {
      const [note = "", ...file] = rest;
      return (await mediaResponse(note, file, new URL(req.url).searchParams.has("small"))) ?? notFound();
    }
    if (kind === "sheet") {
      const [note = "", ...file] = rest;
      const sheet = await sheetOf(note, file);
      return sheet ? json(sheet) : notFound();
    }
    if (kind === "decided") return json(decidedData(new Date()));
    if (kind === "engine") return json(await engineNow());
    if (kind === "self") return json(selfParts());
    if (kind === "ideas") return json(await ideasNow({ now: new Date(), reader: () => reader }, new Set(modTabs().flatMap((t) => t.uses))));
    if (kind === "search") return json(searchNotes(new URL(req.url).searchParams.get("q") ?? ""));
    if (kind === "still") {
      const open = reader.one(rest[0] ?? "", Date.now());
      const file = open ? stillFile(open, rest[1] ?? "", Number(rest[2])) : null;
      return file ? new Response(Bun.file(file), { headers: SECURITY_HEADERS }) : notFound();
    }
    return notFound();
  }

  for (let p = port; p < port + (isFixed ? 1 : PORT_TRIES); p++) {
    try {
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: p,
        maxRequestBodySize: STORE_BODY_MAX,
        fetch: (req, s) => handle(req, s).catch((e: unknown) => json({ ok: false, why: e instanceof Error ? e.message : String(e) }, 500)),
      });
      const stop = async () => {
        isStopping = true;
        stopCollectors();
        await Promise.allSettled(acting);
        await server.stop(true);
      };
      watchIdle();
      return { url: `http://127.0.0.1:${server.port}`, port: p, done: done.promise, stop };
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "EADDRINUSE")) throw e;
      if ((await whoIs(p))?.canAct === fixed.canAct) return { already: `http://127.0.0.1:${p}` };
    }
  }
  throw new Error(isFixed ? tr(`port ${port} ถูกใช้อยู่ · ใส่ --port อื่น`, `port ${port} is in use · give another --port`) : tr(`ไม่มี port ว่างใน ${port}-${port + PORT_TRIES - 1} · ใส่ --port`, `no free port in ${port}-${port + PORT_TRIES - 1} · give a --port`));
}

const Who = z.object({ folder: z.string(), canAct: z.boolean() });

async function whoIs(port: number): Promise<z.infer<typeof Who> | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/me`, { signal: AbortSignal.timeout(1_000) });
    const who = Who.safeParse(await r.json()).data;
    return who?.folder === ROOT ? who : null;
  } catch {
    return null;
  }
}

export const stopWeb = async (url: string): Promise<boolean> =>
  fetch(`${url}/api/stop`, { method: "POST", headers: { origin: url, [ACT_HEADER]: "1", "content-type": "application/json" }, body: "{}" }).then((r) => r.ok, () => false);

export async function findWeb(): Promise<string | null> {
  const ports = Array.from({ length: PORT_TRIES }, (_, i) => WEB_PORT + i);
  const answers = await Promise.all(ports.map(whoIs));
  const at = answers.findIndex((who) => who?.canAct);
  return at < 0 ? null : `http://127.0.0.1:${WEB_PORT + at}`;
}
