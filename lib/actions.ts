import { z } from "zod";
import { LOOK_ID } from "./looks.ts";
import { NOTE_STATUSES } from "./notes.ts";

const TEXT_MAX = 20_000;
const Text = z.string().trim().min(1).max(TEXT_MAX);
const Short = z.string().trim().min(1).max(300);
const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).max(200);
const Nothing = z.strictObject({});
const DayText = z.iso.date();

export type Level = "free" | "undo" | "ask";

export const ACTIONS = {
  open: { level: "free", input: z.union([z.strictObject({ page: Id, path: z.string().max(500).optional() }), z.strictObject({ job: Id }), z.strictObject({ note: Short }), z.strictObject({ project: Short })]) },
  toast: { level: "free", input: z.strictObject({ text: Short }) },
  refresh: { level: "free", input: z.strictObject({ source: Id.optional() }) },
  "look.set": { level: "free", input: z.strictObject({ look: z.string().regex(LOOK_ID) }) },
  send: { level: "free", input: z.strictObject({ name: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,59}$/), data: z.unknown() }) },
  "note.add": { level: "undo", input: z.strictObject({ title: Short, kind: z.enum(["idea", "todo", "decision", "fact", "meeting"]).default("todo"), project: Short.optional(), due: DayText.optional(), text: Text.optional() }) },
  "note.status": { level: "undo", input: z.strictObject({ file: Short, status: z.enum(NOTE_STATUSES) }) },
  "note.step": { level: "undo", input: z.strictObject({ file: Short, index: z.number().int().min(0).max(10_000), line: Text }) },
  "collector.run": { level: "undo", input: z.strictObject({ name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(60) }) },
  "source.refresh": { level: "undo", input: z.strictObject({ source: Id }) },
  "job.answer": { level: "ask", input: z.strictObject({ job: Id, text: Text }) },
  "job.approve": { level: "ask", input: z.strictObject({ job: Id }) },
  "job.pick": { level: "ask", input: z.strictObject({ job: Id, picks: z.record(z.string().regex(/^l\d+$/), Short) }) },
  "code.push": { level: "ask", input: Nothing },
  update: { level: "ask", input: Nothing },
  "chat.open": { level: "ask", input: z.strictObject({ text: Text }) },
  "link.open": { level: "ask", input: z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(2_000) }) },
} as const satisfies Record<string, { level: Level; input: z.ZodType }>;

export type ActionName = keyof typeof ACTIONS;
export type ActionInput<A extends ActionName> = z.input<(typeof ACTIONS)[A]["input"]>;
export type Outcome = { state: "done"; value?: unknown } | { state: "asked" } | { state: "declined" } | { state: "failed"; why: string };
export type Do = { <A extends ActionName>(action: A, ...input: Record<string, never> extends ActionInput<A> ? [ActionInput<A>?] : [ActionInput<A>]): Promise<Outcome>; (action: string, input?: unknown): Promise<Outcome> };

export const isAction = (name: string): name is ActionName => Object.hasOwn(ACTIONS, name);
