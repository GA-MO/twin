import { z } from "zod";
import { readNotes } from "../notes.ts";
import { readPlanNext, readRepos } from "../repos.ts";
import { nextStep } from "../web/projects.ts";
import { defineOpen, SECONDS } from "./define.ts";

export const Project = z.object({
  name: z.string(),
  branch: z.string(),
  changed: z.number(),
  unpushed: z.number(),
  lastCommitDays: z.number().nullable(),
  isOpen: z.boolean(),
  next: z.string().nullable(),
});
export type Project = z.infer<typeof Project>;

export default defineOpen({
  schema: z.array(Project),
  everyMs: 5 * SECONDS,
  read({ now }) {
    const { notes } = readNotes();
    const plans = readPlanNext();
    return (readRepos() ?? []).map((r) => ({
      name: r.name,
      branch: r.branch,
      changed: r.dirty,
      unpushed: r.ahead,
      lastCommitDays: r.lastCommitDays,
      isOpen: r.hasSession,
      next: nextStep(r.name, notes, plans, now.getTime())?.text ?? null,
    }));
  },
});
