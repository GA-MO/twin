import type { Outcome } from "../../lib/actions.ts";
import { waitToReload } from "../feed.ts";
import { storeAct } from "./doing.ts";

const GATHER_MS = 500;
const AGAIN_MS = 2_000;

type Answer = (outcome: Outcome) => void;
type Write = { value: unknown; answers: Answer[] };
export type Outbox = { put(key: string, value: unknown, answer: Answer): void; flush(): void; leave(): void; isLost(): boolean; isBusy(): boolean };

const UNSAVED: Outcome = { state: "failed", why: "It could not be saved." };
const boxes = new Map<string, Outbox>();
const listeners = new Set<() => void>();

function outcomesOf(said: Record<string, Outcome> | Outcome): { all: Outcome; each: Record<string, Outcome> } {
  if ("state" in said && typeof said.state === "string") return { all: "why" in said && typeof said.why === "string" ? { state: "failed", why: said.why } : UNSAVED, each: {} };
  return { all: UNSAVED, each: { ...said } };
}

function createOutbox(page: string): Outbox {
  let writes = new Map<string, Write>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let before = Promise.resolve();
  let isLost = false, isSending = false;
  const flush = () => void (before = before.then(() => send(false)));
  const later = (ms: number) => void (timer ??= setTimeout(flush, ms));
  const send = async (isLeaving: boolean) => {
    if (timer) clearTimeout(timer);
    timer = null;
    const batch = writes;
    writes = new Map();
    if (!batch.size) return;
    const values = [...batch].map(([key, { value }]) => ({ key, value }));
    const set = Object.fromEntries(values.flatMap(({ key, value }) => (value === undefined ? [] : [[key, value]])));
    isSending = true;
    const said = await storeAct({ page, set, gone: values.flatMap(({ key, value }) => (value === undefined ? [key] : [])) }, isLeaving);
    isSending = false;
    isLost = said === null;
    for (const tell of listeners) tell();
    if (said === null) {
      for (const [key, { value, answers }] of batch) {
        const newer = writes.get(key);
        writes.set(key, newer ? { value: newer.value, answers: [...answers, ...newer.answers] } : { value, answers });
      }
      return later(AGAIN_MS);
    }
    const { all: whole, each } = outcomesOf(said);
    for (const [key, { answers }] of batch) for (const answer of answers) answer(each[key] ?? whole);
  };
  return {
    put(key, value, answer) {
      writes.set(key, { value, answers: [...(writes.get(key)?.answers ?? []), answer] });
      later(GATHER_MS);
    },
    flush,
    leave: () => void send(true),
    isLost: () => isLost,
    isBusy: () => writes.size > 0 || isSending,
  };
}

export function outboxOf(page: string): Outbox {
  const box = boxes.get(page) ?? createOutbox(page);
  boxes.set(page, box);
  return box;
}

export const onOutbox = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

const isAnyLost = () => [...boxes.values()].some((box) => box.isLost());
waitToReload(() => [...boxes.values()].some((box) => box.isBusy()));
addEventListener("pagehide", () => boxes.forEach((box) => box.leave()));
addEventListener("beforeunload", (e) => isAnyLost() && e.preventDefault());
