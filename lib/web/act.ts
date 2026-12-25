import { z } from "zod";
import { readFragments, runIsolated } from "../collector.ts";
import { approvedNote } from "../contract.ts";
import { followup, hasQueued, MovedOn, readRun } from "../dispatch.ts";
import { setDeclined } from "../fixes.ts";
import { setRemoved } from "../lessons.ts";
import { tr } from "../lang.ts";
import { isSource } from "../mods.ts";
import { NOTE_STATUSES, NotesMoved, setNoteStatus, setStep, type StepFlip } from "../notes.ts";
import { LOOK_ID } from "../looks.ts";
import { CODE_ROOT } from "../profile.ts";
import { pushCode } from "./git.ts";
import type { ActResult, AnswerBody, CollectorBody, FixBody, LessonBody, LookBody, NotesBody, PushBody, UpdateBody } from "./types.ts";

const TEXT_MAX = 20_000;
const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).max(200);
const Text = z.string().trim().max(TEXT_MAX);

export const Answer = z.object({
  run: Id,
  turn: z.number().int().positive(),
  reply: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: Text.min(1) }),
    z.object({ kind: z.literal("approve") }),
    z.object({ kind: z.literal("pick"), picks: z.record(z.string().regex(/^l\d+$/), z.string().min(1).max(200)), text: Text }),
  ]),
}) satisfies z.ZodType<AnswerBody>;

export const CollectorAct = z.object({ name: z.string().regex(/^[a-z0-9][a-zA-Z0-9.-]*$/).max(90), act: z.enum(["on", "retry"]) }) satisfies z.ZodType<CollectorBody>;

const Status = z.enum(NOTE_STATUSES);
export const NotesAct = z.object({ changes: z.array(z.object({ file: z.string().min(1).max(300), from: Status, to: Status })).min(1).max(300) }) satisfies z.ZodType<NotesBody>;

export const StepAct = z.object({ file: z.string().min(1).max(300), at: z.number().int().min(0).max(10_000), line: z.string().min(1).max(TEXT_MAX) }) satisfies z.ZodType<StepFlip>;

export const FixAct = z.object({ keys: z.array(z.string().min(1).max(300)).min(1).max(100), act: z.enum(["decline", "restore"]) }) satisfies z.ZodType<FixBody>;
const LessonId = z.string().min(1).max(300);
export const LessonAct = z.discriminatedUnion("act", [z.object({ id: LessonId, act: z.literal("remove") }), z.object({ id: LessonId, act: z.literal("restore"), removedAt: z.iso.datetime().nullable() })]) satisfies z.ZodType<LessonBody>;
export const PushAct = z.object({ head: z.string().regex(/^[0-9a-f]{40,64}$/) }) satisfies z.ZodType<PushBody>;
export const LookAct = z.object({ look: z.string().regex(LOOK_ID) }) satisfies z.ZodType<LookBody>;
export const UpdateAct = z.strictObject({}) satisfies z.ZodType<UpdateBody>;

const moved = (why: string): ActResult => ({ ok: false, why, moved: true });
const failed = (e: unknown): ActResult => ({ ok: false, why: e instanceof Error ? e.message : String(e), moved: false });

const sending = new Set<string>();

export async function answer({ run, turn, reply }: AnswerBody): Promise<ActResult> {
  if (sending.has(run)) return moved("Another answer to this job is on its way.");
  sending.add(run);
  try {
    const view = readRun(run);
    if (view.status === "closed") return moved("This job was closed.");
    if (view.status === "running" || hasQueued(run)) return moved("This job is already working again.");
    if (view.turn !== turn) return moved("This job has moved on since you opened it.");
    if (reply.kind === "approve") {
      const gates = view.report?.gates_requested ?? [];
      if (!gates.length) return moved("This job no longer asks for approval.");
      await followup(run, gates, approvedNote("web page"), { web: { answers: turn, said: tr(`อนุมัติ ${gates.join(", ")}`, `Approved ${gates.join(", ")}`) } });
    } else if (reply.kind === "pick") {
      const chosen = Object.entries(reply.picks).map(([lock, option]) => `${lock}: ${option}`);
      const said = [...chosen, reply.text].filter(Boolean).join(" · ");
      await followup(run, [], reply.text, { web: { answers: turn, said }, picks: Object.entries(reply.picks).map(([lock, option]) => ({ lock, names: [option] })) });
    } else await followup(run, [], reply.text, { web: { answers: turn, said: reply.text } });
    return { ok: true };
  } catch (e) {
    return e instanceof MovedOn ? moved("This job has moved on since you opened it.") : failed(e);
  } finally {
    sending.delete(run);
  }
}

export async function changeNotes({ changes }: NotesBody): Promise<ActResult> {
  try {
    setNoteStatus(changes);
    return { ok: true };
  } catch (e) {
    return e instanceof NotesMoved ? moved(changes.length === 1 ? "This note changed since you opened it. Look again, then press once more." : "Some of these notes changed since you picked them, so none was changed. Look again, then press once more.") : failed(e);
  }
}

export async function changeStep(step: StepFlip): Promise<ActResult> {
  try {
    setStep(step);
    return { ok: true };
  } catch (e) {
    return e instanceof NotesMoved ? moved("This step changed since you opened the note. Look again, then press once more.") : failed(e);
  }
}

export async function changeFix({ keys, act }: FixBody): Promise<ActResult> {
  try {
    setDeclined(keys, act === "decline");
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}

export async function changeLesson(body: LessonBody): Promise<ActResult> {
  try {
    setRemoved(body.id, body.act === "remove" ? new Date().toISOString() : body.removedAt);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}

let pushing: Promise<ActResult> | null = null;

export async function push({ head }: PushBody): Promise<ActResult> {
  if (pushing) return moved("It is already being pushed.");
  pushing = pushCode(head).then((r) => (r === "moved" ? moved("There are newer changes since you opened this page. Look again, then press once more.") : r ? failed(r) : { ok: true }), failed);
  return pushing.finally(() => (pushing = null));
}

const running = new Set<Bun.Subprocess>();
let isStopping = false;

export const tracked = (p: Bun.Subprocess) => {
  running.add(p);
  void p.exited.then(() => running.delete(p));
};

export function stopCollectors() {
  isStopping = true;
  for (const p of running) {
    try {
      process.kill(process.platform === "win32" ? p.pid : -p.pid);
    } catch {}
  }
}

async function twin(...args: string[]): Promise<ActResult> {
  if (isStopping) return { ok: false, why: "twin is stopping.", moved: false };
  const p = Bun.spawn([process.execPath, "twin.ts", ...args], { cwd: CODE_ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: true });
  running.add(p);
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  running.delete(p);
  return code === 0 ? { ok: true } : { ok: false, why: (err || out).trim().split("\n").at(-1) ?? "", moved: false };
}

let lastSetting: Promise<unknown> = Promise.resolve();

function saveSetting(setting: string): Promise<ActResult> {
  const saved = lastSetting.then(() => twin("profile", setting));
  lastSetting = saved.catch(() => {});
  return saved;
}

export const syncNow = (collector: string): Promise<string | null> => runCollectorAct({ name: collector, act: "retry" }).then((r) => (r.ok ? null : r.why));

export const changeLook = ({ look }: LookBody): Promise<ActResult> => saveSetting(`look=${look}`);

export async function runCollectorAct({ name, act }: CollectorBody): Promise<ActResult> {
  if (act === "on") {
    const on = await saveSetting(`collector.${name}=on`);
    if (!on.ok) return on;
  }
  if (isSource(name) && !isStopping) await runIsolated(name, tracked);
  else {
    const ran = await twin("sync", name);
    if (!ran.ok) return ran;
  }
  const [row] = readFragments([name]);
  return row?.status === "error" ? { ok: false, why: row.why ?? "", moved: false } : { ok: true };
}
