import { z } from "zod";
import type { Job as WebJob, Need as WebNeed } from "../web/types.ts";
import { defineOpen, SECONDS } from "./define.ts";

const Need = z.object({
  kind: z.enum(["question", "approve", "pick", "stuck", "land"]),
  text: z.string(),
  questions: z.array(z.string()),
  answers: z.array(z.string()),
  gates: z.array(z.string()),
  picks: z.array(z.object({ id: z.string(), part: z.string(), options: z.array(z.object({ name: z.string(), why: z.string() })) })),
});

export const Job = z.object({
  id: z.string(),
  turn: z.number(),
  project: z.string(),
  title: z.string(),
  state: z.enum(["working", "asking", "stuck", "paused", "ship", "done"]),
  now: z.string(),
  steps: z.object({ title: z.string().nullable(), done: z.number(), of: z.number() }).nullable(),
  needs: Need.nullable(),
  helperCount: z.number(),
  startedAt: z.number(),
  activeAt: z.number(),
  finishedAt: z.number().nullable(),
  isQuiet: z.boolean(),
});
export type Job = z.infer<typeof Job>;

const needOf = (need: WebNeed): z.infer<typeof Need> => ({
  kind: need.kind,
  text: need.text,
  questions: need.kind === "question" ? need.list : [],
  answers: need.kind === "question" ? need.answers : [],
  gates: need.kind === "approve" ? need.gates : [],
  picks: need.kind === "pick" ? need.locks.map((l) => ({ id: l.id, part: l.part, options: l.options.map(({ name, why }) => ({ name, why })) })) : [],
});

export const jobOf = (j: WebJob): Job => ({
  id: j.id,
  turn: j.turn,
  project: j.project,
  title: j.title,
  state: j.state,
  now: j.now || (j.last?.text ?? ""),
  steps: j.steps,
  needs: j.need && needOf(j.need),
  helperCount: j.subs.filter((s) => s.isRunning).length,
  startedAt: j.startedAt,
  activeAt: j.activeAt,
  finishedAt: j.finishedAt,
  isQuiet: j.isQuiet,
});

export default defineOpen({ schema: z.array(Job), everyMs: 2 * SECONDS, read: ({ now, reader }) => reader().open(now.getTime()).map((r) => jobOf(r.job)) });
