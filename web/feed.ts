import type { Outcome } from "../lib/actions.ts";
import type { StepFlip } from "../lib/notes.ts";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ACT_HEADER } from "../lib/web/guard.ts";
import type { ActResult, AnswerBody, CollectorBody, FeedMessage, FixBody, LessonBody, LookBody, Me, NotesBody, Page, PageData, PushBody, UpdateBody } from "../lib/web/types.ts";

export type Loaded<T> = { state: "loading" } | { state: "failed"; why: string; retry(): void } | { state: "ready"; data: T; problem: string | null; retry(): void };

export const LOST = "The page lost its connection to twin. If it does not come back by itself, say “open the web page” in Claude.";
const STILL_HERE_MS = 5 * 60_000;
const RESTART_MS = 30_000;
const RECHECK_MS = 3_000;
const last = new Map<Page, unknown>();
let build: string | null = null;
let restartingUntil = 0;
export const isRestarting = () => Date.now() < restartingUntil;
let isUpdated = false;
let recheck: Timer | null = null;
let hearMe: ((me: Me) => void) | null = null;

export const onMe = (hear: typeof hearMe) => {
  hearMe = hear;
};

export function followNews(source: EventSource) {
  source.addEventListener("me", (e: MessageEvent<string>) => {
    const message = JSON.parse(e.data) as { ok: true; data: Me } | { ok: false };
    if (!message.ok) return;
    hearMe?.(message.data);
    if (build !== null && message.data.build !== build) void reloadIfNew();
  });
  source.addEventListener("open", () => void reloadIfNew());
}

export function useNews() {
  useEffect(() => {
    const source = new EventSource("/api/news");
    followNews(source);
    return () => source.close();
  }, []);
}

const busy: (() => boolean)[] = [() => [...document.querySelectorAll("textarea")].some((t) => t.value)];
export const waitToReload = (isBusy: () => boolean) => void busy.push(isBusy);

export async function reloadIfNew(): Promise<boolean> {
  const me = await fetch("/api/me").then((r) => r.json() as Promise<Me>, () => null);
  if (!me) return false;
  hearMe?.(me);
  build ??= me.build;
  if (me.build === build && !isUpdated) return true;
  if (!busy.some((isBusy) => isBusy())) {
    location.reload();
    return true;
  }
  if (recheck) clearTimeout(recheck);
  recheck = setTimeout(() => void reloadIfNew(), RECHECK_MS);
  return true;
}

setInterval(() => {
  if (document.hidden) void fetch("/api/here").catch(() => {});
}, STILL_HERE_MS);

export function useFeed<P extends Page>(page: P): Loaded<PageData[P]> {
  const [data, setData] = useState<PageData[P] | null>((last.get(page) as PageData[P] | undefined) ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let source: EventSource | null = null;
    const open = () => {
      source = new EventSource(`/api/feed/${page}`);
      source.onmessage = (e: MessageEvent<string>) => {
        const message = JSON.parse(e.data) as FeedMessage<P>;
        if (!message.ok) return setProblem(message.why);
        last.set(page, message.data);
        setData(message.data);
        setProblem(null);
      };
      followNews(source);
      source.onerror = () => {
        if (!isRestarting()) setProblem(LOST);
      };
    };
    const follow = () => {
      source?.close();
      if (!document.hidden) open();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      source?.close();
    };
  }, [page, attempt]);

  const retry = () => {
    setProblem(null);
    setAttempt((n) => n + 1);
  };
  if (data !== null) return { state: "ready", data, problem, retry };
  return problem === null ? { state: "loading" } : { state: "failed", why: problem, retry };
}

export function useGet<T>(path: string | null, stamp: unknown = null): Loaded<T> {
  const [got, setGot] = useState<{ path: string; data: T } | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) return;
    const stop = new AbortController();
    fetch(path, { signal: stop.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "It is not here any more." : `twin answered ${r.status}.`);
        const data = (await r.json()) as T;
        setGot({ path, data });
        setWhy(null);
      })
      .catch((e: unknown) => {
        if (!stop.signal.aborted) setWhy(e instanceof TypeError ? LOST : e instanceof Error ? e.message : String(e));
      });
    return () => stop.abort();
  }, [path, stamp, attempt]);

  const retry = () => {
    setWhy(null);
    setAttempt((n) => n + 1);
  };
  if (got && got.path === path) return { state: "ready", data: got.data, problem: why, retry };
  return why === null ? { state: "loading" } : { state: "failed", why, retry };
}

async function post(path: string, body: AnswerBody | StepFlip | CollectorBody | FixBody | LessonBody | LookBody | NotesBody | PushBody | UpdateBody): Promise<ActResult> {
  try {
    const r = await fetch(path, { method: "POST", keepalive: true, headers: { "content-type": "application/json", [ACT_HEADER]: "1" }, body: JSON.stringify(body) });
    return (await r.json()) as ActResult;
  } catch {
    return { ok: false, why: LOST, moved: false };
  }
}

export const collectorAct = (body: CollectorBody) => post("/api/collector", body);
export const fixAct = (body: FixBody) => post("/api/fix", body);
export const lessonAct = (body: LessonBody) => post("/api/lesson", body);
export const lookAct = (body: LookBody) => post("/api/look", body);
export const pushAct = (body: PushBody) => post("/api/push", body);
export async function updateAct(): Promise<ActResult> {
  const result = await post("/api/update", {});
  if (result.ok) {
    isUpdated = true;
    restartingUntil = Date.now() + RESTART_MS;
  }
  return result;
}
export const stepAct = (body: StepFlip) => post("/api/step", body);
export const notesAct = (body: NotesBody) => post("/api/notes", body);
const sendAnswer = (body: AnswerBody) => post("/api/answer", body);

export const HOLD_MS = 5_000;

export type Sent = { turn: number; label: string; body: AnswerBody } & ({ state: "held"; until: number } | { state: "sending" } | { state: "sent" } | { state: "failed"; why: string; moved: boolean });

const answers = new Map<string, Sent>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
let version = 0;

function put(run: string, sent: Sent | null) {
  if (sent) answers.set(run, sent);
  else answers.delete(run);
  version++;
  for (const l of listeners) l();
}

async function release(run: string) {
  const sent = answers.get(run);
  if (sent?.state !== "held") return;
  timers.delete(run);
  const base = { turn: sent.turn, label: sent.label, body: sent.body };
  put(run, { ...base, state: "sending" });
  const result = await sendAnswer(sent.body);
  put(run, result.ok ? { ...base, state: "sent" } : { ...base, state: "failed", why: result.why, moved: result.moved });
}

export function reply(body: AnswerBody, label: string) {
  clearTimeout(timers.get(body.run));
  put(body.run, { turn: body.turn, label, body, state: "held", until: Date.now() + HOLD_MS });
  timers.set(body.run, setTimeout(() => void release(body.run), HOLD_MS));
}

export function undo(run: string) {
  clearTimeout(timers.get(run));
  timers.delete(run);
  put(run, null);
}

addEventListener("pagehide", () => {
  for (const run of timers.keys()) void release(run);
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const settled = (run: string): Promise<Outcome> =>
  new Promise((resolve) => {
    const look = () => {
      const sent = answers.get(run);
      if (sent && sent.state !== "sent" && sent.state !== "failed") return;
      listeners.delete(look);
      resolve(!sent ? { state: "declined" } : sent.state === "failed" ? { state: "failed", why: sent.why } : { state: "done" });
    };
    listeners.add(look);
    look();
  });

export function useHeld(run: string | null): Sent | null {
  useSyncExternalStore(subscribe, () => version);
  return run === null ? null : (answers.get(run) ?? null);
}

export function useSent(): (job: { id: string; turn: number }) => Sent | null {
  useSyncExternalStore(subscribe, () => version);
  return ({ id, turn }) => {
    const sent = answers.get(id);
    return sent && sent.turn === turn ? sent : null;
  };
}

export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
