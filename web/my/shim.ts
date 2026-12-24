import type { Outcome } from "../../lib/actions.ts";
import type { FrameError, FrameEvent, FromFrame, ToFrame } from "../../lib/web/frame-talk.ts";

type Data = Record<string, unknown> & { path: string };
type OnData = (data: Data) => unknown;
type OnEvent = (event: FrameEvent) => unknown;

const host = parent;
const base = new URL(".", location.href).href;
const post = (message: FromFrame) => host.postMessage(message, "*");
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

const whereOf = (stack: string) => {
  const line = stack.split("\n").find((l) => l.includes(base) && !l.includes("/_twin/"));
  return line ? line.slice(line.indexOf(base) + base.length).replace(/[)\s].*$/, "") : "";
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

const twin = {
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
    if (e instanceof ErrorEvent) return post({ twin: "error", why: e.message.replace(/^Uncaught /, ""), where: e.filename.startsWith(base) ? `${e.filename.slice(base.length) || "index.html"}:${e.lineno}` : "", isFatal: isLoading });
    const el = e.target;
    const src = el instanceof HTMLScriptElement ? el.src : el instanceof HTMLLinkElement ? el.href : "";
    if (src) post({ twin: "error", why: `${src.startsWith(base) ? src.slice(base.length) : src} could not be loaded`, where: "index.html", isFatal: isLoading });
  },
  true,
);
addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => failed(e.reason, isLoading));
addEventListener("load", () => {
  isLoading = false;
  post({ twin: "loaded" });
});
post({ twin: "ready" });
