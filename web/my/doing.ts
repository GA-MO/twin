import type { Outcome } from "../../lib/actions.ts";
import { ACT_HEADER } from "../../lib/web/guard.ts";
import type { AskThen, DoBody, DoResult, DraftBody, StoreBody } from "../../lib/web/types.ts";
import { LOST, pushAct, reply, settled, updateAct } from "../feed.ts";
import { claudeLink } from "../me.ts";

const HOST_PRESS_MS = 5_000;
const pressed = { at: -Infinity, leftAt: 0 };
for (const type of ["pointerdown", "keydown"] as const) addEventListener(type, () => (pressed.at = performance.now()), true);
addEventListener("blur", () => (pressed.leftAt = performance.now()));

export function isPressedIn(frame: HTMLIFrameElement): boolean {
  if (!navigator.userActivation.isActive) return false;
  return performance.now() - pressed.at > HOST_PRESS_MS || (document.activeElement === frame && pressed.leftAt > pressed.at);
}

export function forgetPress() {
  pressed.at = performance.now();
  pressed.leftAt = 0;
}

const CALM_MS = 600;
let calmUntil = 0;
for (const type of ["pointerdown", "click", "keydown"] as const)
  addEventListener(
    type,
    (e) => {
      if (performance.now() > calmUntil) return;
      calmUntil = performance.now() + CALM_MS;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
export const calmPresses = () => void (calmUntil = performance.now() + CALM_MS);

async function post<T>(kind: "do" | "undo" | "ask" | "drop" | "resume" | "broke" | "draft" | "drop-draft", body: DoBody | DraftBody | { page: string } | { id: string } | { id: string; stamp: string; why: string }): Promise<T | Outcome> {
  try {
    const r = await fetch(`/api/mod/${kind}`, { method: "POST", headers: { "content-type": "application/json", [ACT_HEADER]: "1" }, body: JSON.stringify(body) });
    return (await r.json()) as T | Outcome;
  } catch {
    return { state: "failed", why: LOST };
  }
}

const KEEPALIVE_MAX = 60_000;

export async function storeAct(body: StoreBody, isLeaving = false): Promise<Record<string, Outcome> | Outcome> {
  try {
    const text = new Blob([JSON.stringify(body)]);
    const r = await fetch("/api/mod/store", { method: "POST", keepalive: isLeaving && text.size < KEEPALIVE_MAX, headers: { "content-type": "application/json", [ACT_HEADER]: "1" }, body: text });
    return (await r.json()) as Record<string, Outcome> | Outcome;
  } catch {
    return { state: "failed", why: LOST };
  }
}

const asResult = (r: DoResult | Outcome): DoResult => ("kind" in r ? r : { kind: "done", outcome: r, undo: null });

export const doAct = async (body: DoBody): Promise<DoResult> => asResult(await post<DoResult>("do", body));
export const openAsk = async (id: string): Promise<DoResult> => asResult(await post<DoResult>("ask", { id }));
export const undoAct = (id: string) => post<Outcome>("undo", { id });
export const resumeAct = (id: string) => post<Outcome>("resume", { id });
export const breakAct = (id: string, stamp: string, why: string) => post<Outcome>("broke", { id, stamp, why });
export const dropAsk = (id: string) => post<Outcome>("drop", { id });

export const draftAct = async (body: DraftBody): Promise<DoResult> => asResult(await post<DoResult>("draft", body));

type Word = { text: string; undo?: { id: string; backTo: string | null } };
const left = new Map<string, Word>();
export const leaveWord = (page: string, word: Word) => void left.set(page, word);
export function takeWord(page: string): Word | null {
  const word = left.get(page) ?? null;
  left.delete(page);
  return word;
}

const outcomeOf = (r: Awaited<ReturnType<typeof pushAct>>): Outcome => (r.ok ? { state: "done" } : { state: "failed", why: r.why });

export async function perform(then: AskThen, folder: string): Promise<Outcome> {
  switch (then.kind) {
    case "reply":
      reply(then.body, then.label);
      return settled(then.body.run);
    case "push":
      return outcomeOf(await pushAct({ head: then.head }));
    case "update":
      return outcomeOf(await updateAct());
    case "chat":
      location.href = claudeLink(folder, then.text);
      return { state: "done" };
    case "link":
      open(then.url, "_blank", "noopener,noreferrer");
      return { state: "done" };
    case "own": {
      const result = await doAct({ page: then.page, action: then.action, input: then.input, isPressed: true, isConfirmed: true });
      return result.kind === "done" ? result.outcome : { state: "failed", why: "It did not run." };
    }
    case "draft": {
      const result = await draftAct(then);
      if (result.kind !== "done") return { state: "failed", why: "It did not run." };
      if (result.outcome.state === "done") leaveWord(then.page.replace(/^draft-/, ""), { text: "It is on your page now.", ...(result.undo ? { undo: { id: result.undo.id, backTo: result.undo.action === "first-draft" ? then.page : null } } : {}) });
      return result.outcome;
    }
    case "drop-draft": {
      const result = asResult(await post<DoResult>("drop-draft", { page: then.page }));
      return result.kind === "done" ? result.outcome : { state: "failed", why: "It did not run." };
    }
  }
}
