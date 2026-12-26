import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readShape } from "../note-shape.ts";
import { bodyOf, NOTE_STATUSES, NOTES_DIR, readNotes } from "../notes.ts";
import { defineOpen, SECONDS } from "./define.ts";

const Step = z.object({ name: z.string(), detail: z.string(), state: z.enum(["done", "open", "cut"]), index: z.number(), line: z.string() });
export const Note = z.object({
  file: z.string(),
  title: z.string(),
  kind: z.enum(["idea", "todo", "decision", "fact", "meeting", "seed", "feedback"]),
  status: z.enum(NOTE_STATUSES),
  project: z.string().nullable(),
  due: z.string().nullable(),
  waiting: z.object({ who: z.string(), since: z.string() }).nullable(),
  next: z.string().nullable(),
  steps: z.array(Step),
  changedAt: z.number(),
});
export type Note = z.infer<typeof Note>;

const read = new Map<string, { stamp: number; steps: Note["steps"] }>();

function stepsIn(file: string, stamp: number): Note["steps"] {
  const known = read.get(file);
  if (known?.stamp === stamp) return known.steps;
  const steps = readShape(bodyOf(readFileSync(join(NOTES_DIR, file), "utf8"))).steps.map((s, index) => ({ ...s, index }));
  read.set(file, { stamp, steps });
  return steps;
}

export default defineOpen({
  schema: z.array(Note),
  everyMs: 5 * SECONDS,
  read: () =>
    readNotes()
      .notes.map((n) => {
        const changedAt = statSync(join(NOTES_DIR, n.file)).mtimeMs;
        const { file, title, kind, status } = n;
        return { file, title, kind, status, project: n.project ?? null, due: n.due ?? null, waiting: n.waiting ?? null, next: n.next ?? null, steps: stepsIn(file, changedAt), changedAt };
      })
      .reverse(),
});
