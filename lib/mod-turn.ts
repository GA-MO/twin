import { join } from "node:path";
import { type Happened, WATCHES } from "./events.ts";
import { tr } from "./lang.ts";
import { BUSY, withLock } from "./lock.ts";
import { put } from "./mod-act.ts";
import { changeState, modOf, readState, type State, tryState } from "./mod-state.ts";
import { type PageMod, pausePage, readPages, refreshPages } from "./mods.ts";
import type { OpenContext } from "./open/define.ts";
import { CODE_ROOT } from "./profile.ts";
import { createReader, type Reader } from "./web/read.ts";

const LEFT_MS = 2 * 60_000;
const TOUCH_MS = 30 * 60_000;
const HANDLER_MS = 60_000;
export const TRIES = 3;
const SEEN_MS = 60_000;
const ROUNDS = 20;

function causeOf(state: State, event: Happened, now: number): { by: string | null; chain: number } {
  for (const [page, mod] of Object.entries(state.mods)) {
    const touched = mod.touched.find((t) => t.about === event.about && now - t.at < TOUCH_MS);
    if (touched) return { by: page, chain: touched.chain + 1 };
  }
  return { by: null, chain: 0 };
}

type IsDue = (watch: string, everyMs: number) => boolean;

async function advance(state: State, pages: PageMod[], alsoHeard: string[], ctx: OpenContext, isDue: IsDue): Promise<void> {
  const now = ctx.now.getTime();
  const kept = new Set(pages.flatMap((p) => p.manifest.on));
  const wanted = new Set([...kept, ...alsoHeard]);
  const happened: Happened[] = [];
  for (const [name, watch] of Object.entries(WATCHES)) {
    if (!watch.events.some((e) => wanted.has(e)) || !isDue(name, watch.everyMs)) continue;
    const last = state.seen[name];
    const isKept = watch.events.some((e) => kept.has(e));
    const before = last && (last.isKept || now - last.at < LEFT_MS) ? last.value : undefined;
    const turn = await watch.turn(before, ctx);
    const isSame = last !== undefined && before !== undefined && last.isKept === isKept && now - last.at < SEEN_MS && JSON.stringify(last.value) === JSON.stringify(turn.seen);
    if (!isSame) state.seen[name] = { at: now, isKept, value: turn.seen };
    happened.push(...turn.happened);
  }
  const caused = new Set<string>();
  for (const event of happened) {
    const { by, chain } = causeOf(state, event, now);
    if (by !== null) caused.add(event.about);
    put(state, { id: `${event.name}:${event.key}:${now.toString(36)}`, name: event.name, at: now, about: event.about, by, chain, data: event.data });
  }
  for (const mod of Object.values(state.mods)) mod.touched = mod.touched.filter((t) => !caused.has(t.about) && now - t.at < TOUCH_MS);
  for (const { name, manifest } of pages) modOf(state, name).hears = manifest.on;
}

async function handle(page: string): Promise<boolean> {
  const result = await withLock(`mod-${page}`, 0, async () => {
    const child = Bun.spawn([process.execPath, join(CODE_ROOT, "twin.ts"), "_mod", "on", page], { cwd: CODE_ROOT, stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: HANDLER_MS, killSignal: "SIGKILL" });
    const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    if (code === 0) return true;
    const why = child.signalCode ? tr(`ใช้เวลาเกิน ${HANDLER_MS / 1000} วินาที`, `it took longer than ${HANDLER_MS / 1000} seconds`) : err.trim().split("\n").at(-1) || `exit ${code}`;
    const event = await changeState((state) => {
      const first = modOf(state, page).queue[0];
      if (!first) return null;
      first.tries++;
      return first.tries >= TRIES ? first.event.name : null;
    });
    if (event !== null) await pausePage(page, `${event}: ${why}`);
    return false;
  });
  return result === true;
}

export async function deliver(): Promise<void> {
  const stuck = new Set<string>();
  for (let round = 0; round < ROUNDS; round++) {
    const { mods } = readState();
    const ready = readPages().pages.filter((p) => !stuck.has(p.name) && mods[p.name]?.queue.length);
    if (!ready.length) return;
    const done = await Promise.all(ready.map(async (p) => [p.name, await handle(p.name)] as const));
    for (const [name, isDone] of done) if (!isDone) stuck.add(name);
  }
}

let reader: Reader | null = null;
export const turnContext = (): OpenContext => ({ now: new Date(), reader: () => (reader ??= createReader()) });

export async function look(waitMs: number, alsoHeard: string[] = [], ctx = turnContext(), isDue: IsDue = () => true): Promise<boolean> {
  const { pages } = readPages();
  if (!pages.length) return false;
  return (await tryState(waitMs, (state) => advance(state, pages, alsoHeard, ctx, isDue))) !== BUSY;
}

export async function turn(waitMs: number): Promise<void> {
  await refreshPages();
  if (await look(waitMs)) await deliver();
}
