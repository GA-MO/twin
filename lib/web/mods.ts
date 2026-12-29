import { z } from "zod";
import { foundAt } from "../ask.ts";
import { isDue as isCollectorDue, loadCollector, runIsolated } from "../collector.ts";
import { collected } from "../open/collected.ts";
import { isEvent } from "../events.ts";
import { type LoggedEvent, readJson, readState } from "../mod-state.ts";
import { deliver, look } from "../mod-turn.ts";
import { isResting } from "../mod-off.ts";
import { isDraft, type Manifest, pageNamed, readPages, refreshPages } from "../mods.ts";
import type { OpenContext } from "../open/define.ts";
import { isOpenName, readOpen, sourceOf } from "../open/index.ts";
import { READ_ROOT } from "../profile.ts";
import { readTabs } from "../tabs.ts";
import { createFeed, type Feed } from "./feed.ts";
import { createLiveSources } from "./live-sources.ts";
import type { SourceValue } from "../page.ts";
import { readStore, storeSign } from "../store.ts";
import type { ModMessage, ModTab } from "./types.ts";
import { ASKS_CLAUDE, OWN_SOURCES } from "./does.ts";

const SOURCE_MS = 5_000;
const EVENTS_MS = 2_000;
const EARLY_MS = 500;
const isLive = READ_ROOT === null;

const asksFor = (m: Manifest | null) => ({ uses: m ? [...m.uses, ...(m.sources.some((s) => !s.isAsk) ? [`${OWN_SOURCES}:${m.sources.flatMap((s) => (s.isAsk ? [] : [s.name])).join()}`] : []), ...(m.sources.some((s) => s.isAsk) ? [ASKS_CLAUDE] : [])] : [], can: m ? [...m.can, ...m.actions.map((a) => a.label)] : [] });

export function modTabs(hasDrafts = false): ModTab[] {
  const { pages, paused } = readPages();
  const { order } = readTabs();
  const at = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  const all = [
    ...pages.map(({ name, manifest, sign }): ModTab => ({ name, title: manifest.title, hasWidgets: manifest.widgets !== null, acts: manifest.on.length > 0, stamp: sign, ...asksFor(manifest), paused: null })),
    ...paused.map(({ name, title, sign, manifest, why, since, file, worked }): ModTab => ({ name, title, hasWidgets: manifest?.widgets != null, acts: false, stamp: sign, ...asksFor(manifest), paused: { why, since, file, worked } })),
  ];
  return all.filter((t) => hasDrafts || !isDraft(t.name)).sort((a, b) => at(a.name) - at(b.name) || a.name.localeCompare(b.name));
}

const NEVER_WORKED: SourceValue = { value: null, at: null, looked: null, failed: { why: "It has never worked yet.", since: Date.now() } };
const emptied = (value: unknown): unknown => {
  if (Array.isArray(value)) return [];
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, Array.isArray(v) && key !== "at" ? [] : v]));
};

type Ear = { page: string; events: Set<string>; since: number | null; sent: Set<string>; store: Map<string, string> | null; send(message: ModMessage): void };
export type Trial = "now" | "empty";

export type ModHub = { join(page: string, events: string[], since: number | null, isShown: boolean, send: (message: string) => void): () => void; poke(): void };

export function createModHub(context: () => OpenContext, onStart: (p: Bun.Subprocess) => void, trial: Trial | null = null): ModHub {
  const isEmpty = trial === "empty";
  const values = new Map<string, { at: number; value: unknown }>();
  const running = new Set<string>();
  const feeds = new Map<string, { sign: string; feed: Feed }>();
  const ears = new Set<Ear>();
  const read = new Map<string, number>();
  const live = createLiveSources(onStart, (page) => feeds.get(page)?.feed.poke());
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isLooking = false;
  let delivering: Promise<void> | null = null;

  const valueOf = async (name: string, ctx: OpenContext): Promise<unknown> => {
    if (!isOpenName(name)) return null;
    const known = values.get(name);
    const now = ctx.now.getTime();
    if (known && now - known.at < sourceOf(name).everyMs - EARLY_MS) return known.value;
    const value = isEmpty ? emptied(await readOpen(name, ctx)) : await readOpen(name, ctx);
    values.set(name, { at: now, value });
    return value;
  };

  const start = async (id: string, isAsk: boolean, now: Date) => {
    if (!isLive || isEmpty || (isAsk && (trial !== null || isDraft(id))) || running.has(id)) return;
    running.add(id);
    try {
      if (isCollectorDue(await loadCollector(id), id, now)) {
        await runIsolated(id, onStart);
        const [page = ""] = id.split(".");
        feeds.get(page)?.feed.poke();
      }
    } finally {
      running.delete(id);
    }
  };

  const sourceValue = (id: string, isAsk: boolean): SourceValue => {
    if (isEmpty) return NEVER_WORKED;
    const f = collected(id);
    if (!f) return { value: null, at: null, looked: null, failed: null };
    const looked = f.okAt ? Date.parse(f.okAt) : null;
    return { value: f.data ?? null, at: (isAsk ? foundAt(id) : null) ?? looked, looked, failed: f.status !== "ok" ? { why: f.said ?? f.why ?? "", since: Date.parse(f.failedAt ?? f.ranAt) } : null };
  };

  const dataOf = async (name: string): Promise<Record<string, unknown>> => {
    const mod = pageNamed(name);
    if (!mod) throw new Error("This page is paused or gone.");
    const { uses, sources } = mod.manifest;
    const ctx = context();
    for (const s of sources) if (s.everySeconds === null) void start(`${name}.${s.name}`, s.isAsk, ctx.now);
    live.want(name, sources.flatMap((s) => (s.everySeconds !== null && !isResting(`${name}.${s.name}`) ? [s.name] : [])), mod.sign);
    const engine = await Promise.all(uses.map(async (use) => [use, await valueOf(use, ctx)] as const));
    return { ...Object.fromEntries(engine), sources: Object.fromEntries(sources.map((s) => [s.name, (isEmpty ? null : live.valueOf(`${name}.${s.name}`)) ?? sourceValue(`${name}.${s.name}`, s.isAsk)])) };
  };

  const feedOf = (name: string): Feed | null => {
    const mod = pageNamed(name);
    if (!mod) return null;
    const sign = JSON.stringify(mod.manifest);
    const known = feeds.get(name);
    if (known?.sign === sign) return known.feed;
    const rounds = mod.manifest.uses.flatMap((use) => (isOpenName(use) ? [sourceOf(use).everyMs] : []));
    const feed = createFeed(() => dataOf(name), Math.min(SOURCE_MS, ...rounds));
    feeds.set(name, { sign, feed });
    return feed;
  };

  const hears = (ear: Ear, event: LoggedEvent) => ear.since !== null && event.at > ear.since && event.by !== ear.page && ear.events.has(event.name) && !ear.sent.has(event.id);

  const isWatchDue = (now: number) => (name: string, everyMs: number) => {
    if (now - (read.get(name) ?? 0) < everyMs - EARLY_MS) return false;
    read.set(name, now);
    return true;
  };

  const stores = new Map<string, { sign: string; texts: Map<string, string> }>();
  const textsOf = (page: string): Map<string, string> => {
    if (isEmpty) return new Map();
    const sign = storeSign(page);
    const known = stores.get(page);
    if (known?.sign === sign) return known.texts;
    const texts = new Map([...readStore(page)].map(([key, value]) => [key, JSON.stringify(value)]));
    stores.set(page, { sign, texts });
    return texts;
  };
  const tellStore = (ear: Ear) => {
    const now = textsOf(ear.page);
    const was = ear.store;
    if (was === now) return;
    ear.store = now;
    const set = Object.fromEntries([...now].filter(([key, text]) => was?.get(key) !== text).map(([key, text]) => [key, JSON.parse(text)]));
    const gone = [...(was?.keys() ?? [])].filter((key) => !now.has(key));
    if (was === null || Object.keys(set).length || gone.length) ear.send({ kind: "store", set, gone, isAll: was === null });
  };

  const listen = async () => {
    if (isLooking) return;
    isLooking = true;
    if (timer) clearTimeout(timer);
    timer = null;
    try {
      const here = [...ears];
      for (const ear of here) tellStore(ear);
      const wanted = [...new Set(here.flatMap((e) => [...e.events]))];
      if (!wanted.length && !readPages().pages.some((p) => p.manifest.on.length)) return;
      const ctx = context();
      const now = ctx.now.getTime();
      const isFirst = here.some((e) => e.since === null);
      if (!(await look(0, wanted, ctx, (name, everyMs) => isWatchDue(now)(name, everyMs) || isFirst))) return;
      const { log } = readState();
      for (const ear of here) {
        for (const e of log.filter((e) => hears(ear, e))) {
          ear.sent.add(e.id);
          ear.send({ kind: "event", event: { ...e.data, id: e.id, name: e.name, at: e.at } });
        }
        if (ear.since !== null) continue;
        ear.since = now;
        ear.send({ kind: "from", at: now });
      }
      delivering ??= deliver().finally(() => {
        delivering = null;
        for (const ear of ears) tellStore(ear);
      });
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
    } finally {
      isLooking = false;
      if (ears.size && !timer) timer = setTimeout(() => void listen(), EVENTS_MS);
    }
  };

  const say = (send: (message: string) => void) => (message: ModMessage) => send(JSON.stringify(message));

  return {
    join(page, events, since, isShown, sendText) {
      const unwatch = isShown && isLive && !isEmpty ? live.watch(page) : () => {};
      const send = say(sendText);
      const unfollow = feedOf(page)?.subscribe((raw) => sendText(raw)) ?? (() => {});
      if (isShown) feeds.get(page)?.feed.poke();
      const leave = () => {
        unwatch();
        unfollow();
      };
      const unknown = events.filter((e) => !isEvent(e));
      if (unknown.length) send({ kind: "notice", why: `There is no event named ${unknown.join(", ")}.` });
      const ear: Ear = { page, events: new Set(events.filter(isEvent)), since, sent: new Set(), store: null, send };
      tellStore(ear);
      if (!isLive) return leave;
      ears.add(ear);
      void listen();
      return () => {
        leave();
        ears.delete(ear);
        if (!ears.size && timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
    },
    poke() {
      values.clear();
      for (const ear of ears) tellStore(ear);
      for (const { feed } of feeds.values()) feed.poke();
    },
  };
}
