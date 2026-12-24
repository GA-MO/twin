import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { tr } from "./lang.ts";
import { BUSY, withLock } from "./lock.ts";
import { ROOT } from "./profile.ts";

export const OPEN_DIR = join(ROOT, "state/open");
const FILE = join(OPEN_DIR, "state.json");
const WAIT_MS = 15_000;

export const LoggedEvent = z.object({ id: z.string(), name: z.string(), at: z.number(), about: z.string(), by: z.string().nullable(), chain: z.number(), data: z.record(z.string(), z.unknown()) });
export type LoggedEvent = z.infer<typeof LoggedEvent>;
const Waiting = z.object({ event: LoggedEvent, tries: z.number(), triedAt: z.number().default(0), did: z.array(z.number()) });
export const ModState = z.object({
  hears: z.array(z.string()).default([]),
  queue: z.array(Waiting).default([]),
  acts: z.array(z.number()).default([]),
  touched: z.array(z.object({ about: z.string(), at: z.number(), chain: z.number() })).default([]),
});
export type ModState = z.infer<typeof ModState>;
export const ModAsk = z.object({ id: z.string(), page: z.string(), action: z.string(), input: z.unknown(), at: z.number(), turn: z.number().nullable().default(null) });
export type ModAsk = z.infer<typeof ModAsk>;
const Pause = z.object({ why: z.string(), at: z.number(), sign: z.string() });
export type Pause = z.infer<typeof Pause>;

const State = z.object({
  seen: z.record(z.string(), z.object({ at: z.number(), isKept: z.boolean(), value: z.unknown() })).default({}),
  log: z.array(LoggedEvent).default([]),
  mods: z.record(z.string(), ModState).default({}),
  asks: z.array(ModAsk).default([]),
  paused: z.record(z.string(), Pause).default({}),
  since: z.record(z.string(), z.number()).default({}),
});
export type State = z.infer<typeof State>;

export function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, file);
}

export function readJson<T>(file: string, shape: z.ZodType<T>): T | null {
  if (!existsSync(file)) return null;
  try {
    return shape.safeParse(JSON.parse(readFileSync(file, "utf8"))).data ?? null;
  } catch {
    return null;
  }
}

export const readState = (): State => readJson(FILE, State) ?? State.parse({});
export const modOf = (state: State, page: string): ModState => (state.mods[page] ??= ModState.parse({}));

export const tryState = <T>(waitMs: number, change: (state: State) => T | Promise<T>): Promise<T | typeof BUSY> =>
  withLock("open-state", waitMs, async () => {
    const state = readState();
    const before = JSON.stringify(state);
    const result = await change(state);
    if (JSON.stringify(state) !== before) writeJson(FILE, state);
    return result;
  });

export async function changeState<T>(change: (state: State) => T | Promise<T>): Promise<T> {
  const result = await tryState(WAIT_MS, change);
  if (result === BUSY) throw new Error(tr("สถานะของ mods ถูกใช้อยู่ ลองใหม่อีกครั้ง", "the state of the mods is in use, try again"));
  return result;
}
