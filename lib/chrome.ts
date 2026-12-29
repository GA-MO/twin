import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { tr } from "./lang.ts";

const PLACES: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  win32: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"],
};
const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];
const QUIET = ["--headless=new", "--no-first-run", "--hide-scrollbars", "--use-mock-keychain", "--password-store=basic"];
const LIMIT_MS = 5 * 60_000;
const CLEAR_MS = 5_000;
const SETTLE_MS = 100;

export const findChrome = (): string | null => process.env["CHROME"] ?? (PLACES[process.platform] ?? []).find(existsSync) ?? NAMES.map((n) => Bun.which(n)).find((p) => p !== null) ?? null;

function needChrome(): string {
  const bin = findChrome();
  if (!bin) throw new Error(tr("ไม่พบ Chrome ในเครื่องนี้: ติดตั้ง Chrome หรือบอกที่อยู่ด้วย CHROME=<path>", "Chrome is not on this computer: install it, or say where it is with CHROME=<path>"));
  return bin;
}

export const insideHome = (home: string) => ({ ...process.env, TMPDIR: home, MAC_CHROMIUM_TMPDIR: home });

async function cleared(home: string) {
  for (const end = Date.now() + CLEAR_MS; Date.now() < end; ) {
    try {
      rmSync(home, { recursive: true, force: true });
    } catch {}
    await Bun.sleep(SETTLE_MS);
    if (!existsSync(home)) return;
  }
}

export async function chrome(args: string[]): Promise<string> {
  const bin = needChrome();
  const home = mkdtempSync(join(tmpdir(), "twin-chrome-"));
  try {
    const p = Bun.spawn([bin, ...QUIET, `--user-data-dir=${home}`, ...args], { env: insideHome(home), stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: LIMIT_MS });
    const [out] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    return out;
  } finally {
    await cleared(home);
  }
}

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const START_MS = 20_000;
const ANSWER_MS = 30_000;
const Message = z.object({ id: z.number().optional(), method: z.string().optional(), sessionId: z.string().optional(), result: z.looseObject({}).optional(), error: z.object({ message: z.string() }).optional(), params: z.looseObject({}).optional() });
const Evaluated = z.object({ result: z.object({ value: z.unknown().optional() }), exceptionDetails: z.object({ text: z.string(), exception: z.object({ description: z.string().optional() }).optional() }).optional() });
const Detached = z.object({ sessionId: z.string() });
const Attached = z.object({ sessionId: z.string(), targetInfo: z.object({ type: z.string() }) });
const DRAG_STEPS = 12;
const REST_MS = 400;
export type Size = { width: number; height: number };

export type Tab = {
  go(url: string): Promise<void>;
  resize(size: Size): Promise<void>;
  run(code: string): Promise<unknown>;
  runInside(code: string): Promise<unknown>;
  until(code: string, isInside?: boolean, limitMs?: number): Promise<boolean>;
  press(x: number, y: number): Promise<void>;
  drag(from: readonly [number, number], ...rests: (readonly [number, number])[]): Promise<void>;
  picture(file: string): Promise<void>;
};
export type KeyTab = Tab & { key(name: string): Promise<void> };

const KEYS = new Map(Object.entries({ Enter: 13, Tab: 9, Backspace: 8, Escape: 27, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }));

async function answerOf(url: string): Promise<string> {
  for (const end = Date.now() + START_MS; Date.now() < end; await Bun.sleep(100)) {
    const list = await fetch(url).then((r) => r.json(), () => null);
    const page = z.array(z.object({ type: z.string(), webSocketDebuggerUrl: z.string().optional() })).safeParse(list).data?.find((t) => t.type === "page")?.webSocketDebuggerUrl;
    if (page) return page;
  }
  throw new Error("Chrome did not start");
}

export async function withTab<T>(size: Size, work: (tab: KeyTab) => Promise<T>): Promise<T> {
  const bin = needChrome();
  const home = mkdtempSync(join(tmpdir(), "twin-chrome-"));
  const p = Bun.spawn([bin, ...QUIET, `--user-data-dir=${home}`, "--remote-debugging-port=0", "about:blank"], { env: insideHome(home), stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: LIMIT_MS, killSignal: "SIGKILL" });
  const end = async () => {
    p.kill("SIGKILL");
    await p.exited;
    await cleared(home);
  };
  const stopped = () => void end().finally(() => process.exit(1));
  for (const signal of SIGNALS) process.once(signal, stopped);
  try {
    const portFile = join(home, "DevToolsActivePort");
    for (const end = Date.now() + START_MS; !existsSync(portFile) && Date.now() < end; ) await Bun.sleep(100);
    const port = existsSync(portFile) ? readFileSync(portFile, "utf8").split("\n")[0] : "0";
    const socket = new WebSocket(await answerOf(`http://127.0.0.1:${port}/json`));
    await new Promise((done, fail) => Object.assign(socket, { onopen: done, onerror: fail }));
    const waiting = new Map<number, PromiseWithResolvers<unknown> & { sessionId: string | undefined }>();
    let calls = 0;
    let inside: string | null = null;
    const send = (method: string, params: object = {}, sessionId?: string): Promise<unknown> => {
      const id = ++calls;
      const wait = { ...Promise.withResolvers<unknown>(), sessionId };
      waiting.set(id, wait);
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      const timer = setTimeout(() => wait.reject(new Error(`Chrome did not answer ${method}`)), ANSWER_MS);
      return wait.promise.finally(() => clearTimeout(timer));
    };
    socket.onmessage = (e) => {
      const m = Message.parse(JSON.parse(String(e.data)));
      if (m.id !== undefined) {
        const wait = waiting.get(m.id);
        waiting.delete(m.id);
        return m.error ? wait?.reject(new Error(m.error.message)) : wait?.resolve(m.result);
      }
      if (m.method === "Target.attachedToTarget") {
        const to = Attached.parse(m.params);
        if (to.targetInfo.type === "iframe") inside = to.sessionId;
      }
      if (m.method === "Target.detachedFromTarget") {
        const { sessionId } = Detached.parse(m.params);
        if (inside === sessionId) inside = null;
        for (const [id, wait] of waiting) if (wait.sessionId === sessionId && waiting.delete(id)) wait.reject(new Error("the frame is gone"));
      }
    };
    const evaluate = async (code: string, sessionId?: string) => {
      const { result, exceptionDetails: wrong } = Evaluated.parse(await send("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true }, sessionId));
      if (wrong) throw new Error(wrong.exception?.description ?? wrong.text);
      return result.value;
    };
    await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    const tab: KeyTab = {
      go: async (url) => void (await send("Page.navigate", { url })),
      resize: async ({ width, height }) => void (await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })),
      run: (code) => evaluate(code),
      runInside: async (code) => {
        if (!inside) throw new Error("there is no frame on this page");
        return evaluate(code, inside);
      },
      async until(code, isInside = false, limitMs = 10_000) {
        for (const end = Date.now() + limitMs; Date.now() < end; await Bun.sleep(100)) if (await (isInside ? tab.runInside(code) : tab.run(code)).catch(() => false)) return true;
        return false;
      },
      async drag(from, ...rests) {
        const mouse = (type: string, [x, y]: readonly [number, number], buttons: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
        await mouse("mousePressed", from, 1);
        let at = from;
        for (const [leg, to] of rests.entries()) {
          if (leg) await Bun.sleep(REST_MS);
          for (let i = 1; i <= DRAG_STEPS; i++) await mouse("mouseMoved", [at[0] + ((to[0] - at[0]) * i) / DRAG_STEPS, at[1] + ((to[1] - at[1]) * i) / DRAG_STEPS], 1);
          at = to;
        }
        await mouse("mouseReleased", at, 0);
      },
      async press(x, y) {
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
      },
      async key(name) {
        const code = KEYS.get(name);
        if (code === undefined && [...name].length !== 1) throw new Error(tr(`ไม่รู้จักปุ่ม ${name} · ใช้ได้: ตัวอักษรตัวเดียว หรือ ${[...KEYS.keys()].join(", ")}`, `there is no key ${name} · there are: one letter, or ${[...KEYS.keys()].join(", ")}`));
        const text = name === "Enter" ? "\r" : code === undefined ? name : undefined;
        const pressed = { key: name, ...(code === undefined ? {} : { code: name, windowsVirtualKeyCode: code }) };
        await send("Input.dispatchKeyEvent", { type: text === undefined ? "rawKeyDown" : "keyDown", ...pressed, ...(text === undefined ? {} : { text }) });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...pressed });
      },
      async picture(file) {
        const { data } = z.object({ data: z.string() }).parse(await send("Page.captureScreenshot", { format: "png" }));
        await Bun.write(file, Buffer.from(data, "base64"));
      },
    };
    await tab.resize(size);
    return await work(tab);
  } finally {
    for (const signal of SIGNALS) process.off(signal, stopped);
    await end();
  }
}
