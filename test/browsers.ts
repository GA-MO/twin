import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { findChrome, type Size, type Tab, withTab as withChrome } from "../lib/chrome.ts";
import { removeDir, workDir } from "./system.ts";

export const BROWSER = z.enum(["chrome", "firefox", "webkit"]).default("chrome").parse(process.env["TWIN_BROWSER"]);
const DRAG_STEPS = 12;
const REST_STEPS = 25;
const START_MS = 40_000;
const ANSWER_MS = 30_000;
const LOOK_MS = 3_000;
const FRAME_MS = 5_000;
type Point = readonly [number, number];
type Driver = Omit<Tab, "until">;

const findFirefox = () => ["/Applications/Firefox.app/Contents/MacOS/firefox", "C:\\Program Files\\Mozilla Firefox\\firefox.exe"].find((p) => Bun.file(p).size > 0) ?? Bun.which("firefox");
export const hasBrowser = { chrome: () => findChrome() !== null, firefox: () => findFirefox() !== null, webkit: () => process.platform === "darwin" && Bun.which("swiftc") !== null }[BROWSER]();

const between = (from: Point, to: Point): Point[] => Array.from({ length: DRAG_STEPS + 1 }, (_, i) => [Math.round(from[0] + ((to[0] - from[0]) * i) / DRAG_STEPS), Math.round(from[1] + ((to[1] - from[1]) * i) / DRAG_STEPS)]);
const pathOf = (from: Point, rests: Point[]): Point[] =>
  rests.flatMap((to, leg) => {
    const at = rests[leg - 1] ?? from;
    return leg ? [...Array.from({ length: REST_STEPS }, () => at), ...between(at, to).slice(1)] : between(at, to);
  });

const tabOf = (driver: Driver): Tab => ({
  ...driver,
  async until(code, isInside = false, limitMs = 10_000) {
    for (const end = Date.now() + limitMs; Date.now() < end; await Bun.sleep(100)) if (await Promise.race([(isInside ? driver.runInside(code) : driver.run(code)).catch(() => false), Bun.sleep(LOOK_MS).then(() => false)])) return true;
    return false;
  },
});

function mailbox(name: string) {
  const waiting = new Map<number, PromiseWithResolvers<unknown>>();
  let last = 0;
  return {
    ask(send: (id: number) => void): Promise<unknown> {
      const id = ++last;
      const wait = Promise.withResolvers<unknown>();
      waiting.set(id, wait);
      send(id);
      const timer = setTimeout(() => wait.reject(new Error(`${name} did not answer`)), ANSWER_MS);
      return wait.promise.finally(() => clearTimeout(timer));
    },
    heard(id: number, value: unknown, wrong?: string) {
      const wait = waiting.get(id);
      waiting.delete(id);
      if (wrong === undefined) wait?.resolve(value);
      else wait?.reject(new Error(wrong));
    },
  };
}

const Remote = z.looseObject({ type: z.string(), value: z.unknown().optional() });
function plain(remote: unknown): unknown {
  const { type, value } = Remote.parse(remote);
  if (type === "array") return z.array(z.unknown()).parse(value).map(plain);
  if (type === "object") return Object.fromEntries(z.array(z.tuple([z.string(), z.unknown()])).parse(value).map(([key, v]) => [key, plain(v)]));
  return type === "null" ? null : value;
}

async function emptied(dir: string) {
  if (process.platform === "darwin") Bun.spawnSync(["chmod", "-RN", dir]);
  for (let tries = 0; ; tries++) {
    try {
      return removeDir(dir);
    } catch (e) {
      if (tries === 20) throw e;
      await Bun.sleep(250);
    }
  }
}

const PREFS = { "remote.active-protocols": 1, "focusmanager.testmode": true, "datareporting.policy.dataSubmissionEnabled": false, "app.update.enabled": false, "network.protocol-handler.external.claude": false, "network.protocol-handler.external-default": false, "browser.shell.checkDefaultBrowser": false, "browser.aboutwelcome.enabled": false };
const Away = z.looseObject({ method: z.literal("browsingContext.navigationStarted"), params: z.looseObject({ url: z.string().startsWith("claude:") }) });
const Bidi = z.looseObject({ id: z.number().nullish(), type: z.string(), result: z.unknown().optional(), message: z.string().optional() });
const Tree = z.object({ contexts: z.tuple([z.looseObject({ context: z.string(), children: z.array(z.looseObject({ context: z.string() })).nullish() })]) });
const Evaluated = z.discriminatedUnion("type", [z.looseObject({ type: z.literal("success"), result: z.unknown() }), z.looseObject({ type: z.literal("exception"), exceptionDetails: z.looseObject({ text: z.string() }) })]);

async function withFirefox<T>(size: Size, work: (tab: Tab) => Promise<T>): Promise<T> {
  const home = workDir("twin-firefox-");
  const profile = join(home, "profile");
  mkdirSync(profile);
  writeFileSync(join(profile, "user.js"), Object.entries(PREFS).map(([key, value]) => `user_pref(${JSON.stringify(key)},${JSON.stringify(value)});`).join("\n"));
  const p = Bun.spawn([findFirefox() ?? "firefox", "--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0", "about:blank"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } });
  try {
    const portFile = join(profile, "WebDriverBiDiServer.json");
    for (const end = Date.now() + START_MS; !(await Bun.file(portFile).exists()) && Date.now() < end; ) await Bun.sleep(100);
    const { ws_port } = z.looseObject({ ws_port: z.number() }).parse(JSON.parse(readFileSync(portFile, "utf8")));
    const socket = new WebSocket(`ws://127.0.0.1:${ws_port}/session`);
    await new Promise((done, fail) => Object.assign(socket, { onopen: done, onerror: fail }));
    const mail = mailbox("Firefox");
    socket.onmessage = (e) => {
      const said: unknown = JSON.parse(String(e.data));
      const away = Away.safeParse(said);
      if (away.success) void evaluate(`void window.opened?.push(${JSON.stringify(away.data.params.url)})`, context);
      const m = Bidi.parse(said);
      if (typeof m.id === "number") mail.heard(m.id, m.result, m.type === "error" ? (m.message ?? "it failed") : undefined);
    };
    const send = (method: string, params: object = {}) => mail.ask((id) => socket.send(JSON.stringify({ id, method, params })));
    await send("session.new", { capabilities: {} });
    const tree = async () => Tree.parse(await send("browsingContext.getTree")).contexts[0];
    const { context } = await tree();
    const evaluate = async (expression: string, at: string) => {
      const said = Evaluated.parse(await send("script.evaluate", { expression, target: { context: at }, awaitPromise: true }));
      if (said.type === "exception") throw new Error(said.exceptionDetails.text);
      return plain(said.result);
    };
    await send("session.subscribe", { events: ["browsingContext.navigationStarted"] });
    const pointer = (actions: object[]) => send("input.performActions", { context, actions: [{ type: "pointer", id: "mouse", actions }] });
    const down = { type: "pointerDown", button: 0 }, up = { type: "pointerUp", button: 0 };
    const move = ([x, y]: Point) => ({ type: "pointerMove", x: Math.round(x), y: Math.round(y), duration: 16 });
    const driver: Driver = {
      go: async (url) => void (await send("browsingContext.navigate", { context, url, wait: "none" })),
      resize: async (viewport) => void (await send("browsingContext.setViewport", { context, viewport })),
      run: (code) => evaluate(code, context),
      async runInside(code) {
        for (const end = Date.now() + FRAME_MS; ; await Bun.sleep(50)) {
          const inside = (await tree()).children?.at(-1);
          if (inside) return evaluate(code, inside.context);
          if (Date.now() > end) throw new Error("there is no frame on this page");
        }
      },
      press: async (x, y) => void (await pointer([move([x, y]), down, up])),
      async drag(from, ...rests) {
        const [first = from, ...rest] = pathOf(from, rests);
        await pointer([move(first), down, ...rest.map(move), up]);
      },
      picture: async (file) => void (await Bun.write(file, Buffer.from(z.looseObject({ data: z.string() }).parse(await send("browsingContext.captureScreenshot", { context })).data, "base64"))),
    };
    await driver.resize(size);
    return await work(tabOf(driver));
  } finally {
    p.kill();
    await p.exited;
    await emptied(home);
  }
}

const Said = z.object({ id: z.number(), value: z.unknown().optional(), wrong: z.string().optional() });
const parsed = (said: unknown): unknown => (typeof said === "string" ? JSON.parse(said) : undefined);
let built: string | null = null;

function webkit(): string {
  if (built) return built;
  const source = join(import.meta.dir, "webkit.swift");
  const file = join(import.meta.dir, "../node_modules/.cache", `twin-webkit-${Bun.hash(readFileSync(source)).toString(36)}`);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    const making = `${file}.${process.pid}`;
    const r = Bun.spawnSync(["swiftc", "-O", "-o", making, source]);
    if (r.exitCode !== 0) throw new Error(r.stderr.toString());
    renameSync(making, file);
  }
  return (built = file);
}

async function withWebKit<T>(size: Size, work: (tab: Tab) => Promise<T>): Promise<T> {
  const p = Bun.spawn([webkit(), String(size.width), String(size.height)], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const mail = mailbox("WebKit");
  void (async () => {
    const decoder = new TextDecoder();
    let left = "";
    for await (const chunk of p.stdout) {
      const lines = (left + decoder.decode(chunk, { stream: true })).split("\n");
      left = lines.pop() ?? "";
      for (const line of lines) {
        const { id, value, wrong } = Said.parse(JSON.parse(line));
        mail.heard(id, value, wrong);
      }
    }
  })();
  const send = (what: string, more: { text?: string; points?: readonly Point[] } = {}) =>
    mail.ask((id) => {
      p.stdin.write(`${JSON.stringify({ id, what, ...more })}\n`);
      void p.stdin.flush();
    });
  try {
    return await work(
      tabOf({
        go: async (text) => void (await send("go", { text })),
        resize: async ({ width, height }) => void (await send("resize", { points: [[width, height]] })),
        run: async (text) => parsed(await send("run", { text })),
        runInside: async (text) => parsed(await send("inside", { text })),
        press: async (x, y) => void (await send("press", { points: [[x, y]] })),
        drag: async (from, ...rests) => void (await send("drag", { points: pathOf(from, rests) })),
        picture: async (text) => void (await send("picture", { text })),
      }),
    );
  } finally {
    p.kill("SIGKILL");
    await p.exited;
  }
}

export const withTab = { chrome: withChrome, firefox: withFirefox, webkit: withWebKit }[BROWSER];
