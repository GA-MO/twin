import type { Outcome } from "../../lib/actions.ts";
import type { FrameError, FrameEvent, FromFrame, Kept, ToFrame } from "../../lib/web/frame-talk.ts";
import { createPointing } from "./pointing.ts";
import { watchWriting } from "./writing.ts";
import { keyProblem, sizeProblem, valueProblem } from "../../lib/store-value.ts";

type Data = Record<string, unknown> & { path: string };
type OnData = (data: Data) => unknown;
type OnEvent = (event: FrameEvent) => unknown;

const host = parent;
const base = new URL(".", location.href).href;
const post = (message: FromFrame) => host.postMessage(message, "*");
const point = createPointing(post);
watchWriting((isOn) => post({ twin: "writing", isOn }));
const onData = new Set<OnData>();
const onEvent = new Map<string, Set<OnEvent>>();
const waiting = new Map<number, (outcome: Outcome) => void>();
let last: { data: Record<string, unknown> } | null = null;
let path = window.name;
let isLoading = true;
let calls = 0;

for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) Reflect.deleteProperty(window, name);

const INNER = `iframe,frame,object,embed,fencedframe,link[rel~="preconnect" i],link[rel~="dns-prefetch" i]`;
const watchRoot = (root: Document | ShadowRoot) =>
  new MutationObserver(() => {
    for (const el of root.querySelectorAll(INNER)) el.remove();
  }).observe(root, { subtree: true, childList: true });
watchRoot(document);
const { attachShadow } = Element.prototype;
Element.prototype.attachShadow = function (init) {
  const root = attachShadow.call(this, init);
  watchRoot(root);
  return root;
};
for (const from of [Element.prototype, ShadowRoot.prototype, Document.prototype, Document]) for (const name of Object.getOwnPropertyNames(from)) if (/HTMLUnsafe$/.test(name)) Reflect.deleteProperty(from, name);
for (const name of ["write", "writeln"]) Reflect.deleteProperty(Document.prototype, name);

const whereOf = (stack: string) => {
  const line = stack.split("\n").find((l) => l.includes(base) && !l.includes("/_twin/"));
  return line ? line.slice(line.indexOf(base) + base.length).replace(/[)\s].*$/, "").replace(/^:/, "index.html:") : "";
};
const errorOf = (e: unknown, isFatal: boolean): FrameError => (e instanceof Error ? { why: `${e.name}: ${e.message}`, where: whereOf(e.stack ?? ""), isFatal } : { why: String(e), where: "", isFatal });
const failed = (e: unknown, isFatal: boolean) => post({ twin: "error", ...errorOf(e, isFatal) });

function call<T>(fn: (value: T) => unknown, value: T) {
  try {
    const result = fn(value);
    if (result instanceof Promise) result.catch((e: unknown) => failed(e, true));
  } catch (e) {
    failed(e, true);
  }
}

const tell = () => {
  if (last) for (const fn of onData) call(fn, { ...structuredClone(last.data), path });
};

let hasAsked = false;
function listen() {
  if (hasAsked) return;
  hasAsked = true;
  queueMicrotask(() => {
    hasAsked = false;
    post({ twin: "when", events: [...onEvent.keys()] });
  });
}

const kept = new Map<string, unknown>();
const onDisk = new Map<string, unknown>();
const saving = new Map<string, number>();
const onStore = new Set<(change: { key: string; value: unknown }) => unknown>();
const storeCame = Promise.withResolvers<void>();

function hold(from: Map<string, unknown>, key: string, value: unknown) {
  if (value === undefined) from.delete(key);
  else from.set(key, value);
}

function save(key: string, value: unknown): Promise<Outcome> {
  hold(kept, key, value);
  saving.set(key, (saving.get(key) ?? 0) + 1);
  return new Promise((resolve) => {
    const id = ++calls;
    waiting.set(id, (outcome) => {
      const left = (saving.get(key) ?? 1) - 1;
      if (left) saving.set(key, left);
      else saving.delete(key);
      if (outcome.state === "done") hold(onDisk, key, outcome.value ?? value);
      else if (!left) hold(kept, key, onDisk.get(key));
      if (outcome.state === "done" && outcome.value !== undefined && !left) take(key, outcome.value);
      resolve(outcome);
    });
    post({ twin: "keep", id, key, value });
  });
}

function take(key: string, value: unknown) {
  if (JSON.stringify(kept.get(key)) === JSON.stringify(value)) return;
  hold(kept, key, value);
  for (const fn of onStore) call(fn, { key, value: structuredClone(value) });
}

function heardStore({ set, gone, isAll }: Kept) {
  const lost = isAll ? [...onDisk.keys()].filter((key) => !Object.hasOwn(set, key)) : gone;
  const changes = [...Object.entries(set), ...lost.map((key) => [key, undefined] as const)];
  for (const [key, value] of changes) hold(onDisk, key, value);
  const isFirst = !isStoreHere;
  isStoreHere = true;
  for (const [key, value] of changes) {
    if (saving.has(key)) continue;
    if (isFirst) hold(kept, key, value);
    else take(key, value);
  }
  storeCame.resolve();
}
let isStoreHere = false;

const wrong = (why: string): Promise<Outcome> => Promise.resolve({ state: "failed", why });
const store = Object.freeze({
  async get(key: string): Promise<unknown> {
    await storeCame.promise;
    return structuredClone(kept.get(key));
  },
  set(key: string, value: unknown): Promise<Outcome> {
    try {
      const text = JSON.stringify(value) ?? "";
      const problem = keyProblem(key) ?? valueProblem(value) ?? sizeProblem(key, text);
      return problem ? wrong(problem) : save(key, JSON.parse(text));
    } catch (e) {
      return wrong(e instanceof Error ? e.message : String(e));
    }
  },
  remove(key: string): Promise<Outcome> {
    const problem = keyProblem(key);
    return problem ? wrong(problem) : save(key, undefined);
  },
  on(fn: (change: { key: string; value: unknown }) => unknown) {
    onStore.add(fn);
    return () => void onStore.delete(fn);
  },
});

const twin = {
  store,
  on(fn: OnData) {
    onData.add(fn);
    if (last) call(fn, { ...structuredClone(last.data), path });
    return () => void onData.delete(fn);
  },
  when(name: string, fn: OnEvent) {
    const all = onEvent.get(name) ?? new Set();
    onEvent.set(name, all.add(fn));
    if (all.size === 1) listen();
    return () => {
      all.delete(fn);
      if (!all.size) onEvent.delete(name);
      if (!all.size) listen();
    };
  },
  do(action: string, input?: unknown): Promise<Outcome> {
    return new Promise((resolve) => {
      const id = ++calls;
      waiting.set(id, resolve);
      try {
        post({ twin: "do", id, action, input: input ?? null });
      } catch (e) {
        waiting.delete(id);
        resolve({ state: "failed", why: e instanceof Error ? e.message : String(e) });
      }
    });
  },
  send: (name: string, data?: unknown) => twin.do("send", { name, data: data ?? null }),
  get path() {
    return path;
  },
  set path(next: string) {
    const to = String(next).replace(/^\/+/, "");
    if (to === path) return;
    path = to;
    post({ twin: "path", path });
    tell();
  },
};
Object.defineProperty(window, "twin", { value: Object.freeze(twin), enumerable: true });

addEventListener("message", (e: MessageEvent<ToFrame>) => {
  if (e.source !== host) return;
  const message = e.data;
  if (message.twin === "data") {
    last = { data: message.data };
    tell();
  } else if (message.twin === "path") {
    path = message.path;
    tell();
  } else if (message.twin === "point") {
    point(message.isOn);
  } else if (message.twin === "arrange") {
    document.dispatchEvent(new CustomEvent("arrange", { detail: { isOn: message.isOn, acts: message.acts } }));
  } else if (message.twin === "store") {
    heardStore(message);
  } else if (message.twin === "event") {
    const { event } = message;
    for (const fn of onEvent.get(event.name) ?? []) call(fn, event);
  } else if (message.twin === "answer") {
    waiting.get(message.id)?.(message.outcome);
    waiting.delete(message.id);
  }
});

addEventListener(
  "error",
  (e) => {
    if (e instanceof ErrorEvent && e.message.startsWith("ResizeObserver loop")) return;
    if (e instanceof ErrorEvent && !e.error && e.message.startsWith("Script error")) return post({ twin: "error", why: "A script written in index.html failed, and this browser does not say why. Chrome does", where: "index.html", isFatal: isLoading });
    if (e instanceof ErrorEvent) return post({ twin: "error", why: e.message.replace(/^Uncaught /, ""), where: e.filename.startsWith(base) ? `${e.filename.slice(base.length) || "index.html"}:${e.lineno}` : "", isFatal: isLoading });
    const el = e.target;
    const src = el instanceof HTMLScriptElement ? el.src : el instanceof HTMLLinkElement ? el.href : "";
    if (src) post({ twin: "error", why: `${src.startsWith(base) ? src.slice(base.length) : src} could not be loaded`, where: "index.html", isFatal: isLoading, isLost: true });
  },
  true,
);
addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => failed(e.reason, isLoading));
addEventListener("load", () => {
  isLoading = false;
  post({ twin: "loaded" });
});
post({ twin: "ready" });
