import { statSync } from "node:fs";
import { join } from "node:path";
import { HOME } from "../profile.ts";
import { readTasks, SKILL_STEPS, type Task } from "../steps.ts";
import { shorten } from "./doing.ts";
import type { Steps } from "./types.ts";

const FEWEST = 3;
const NUMBERED = /^(bug fix |feature )?\d+[a-z]?\.\s/i;
const ROUTINE =
  /^(skills?\b|bugfix|independent review|design review|thermo-nuclear|review(er|s)?\b|benchmark-checklist|interrogate|throughput|checkpoint|write the throughput|run opening a pr|opening a pr|delegate code-writing|rebase into small|if the design is contested|verify on the|reproduce it yourself|binary-search the cause|plan the fix|stage the commits|route through the|apply the unslop|produce the how)/i;

const TASKS = join(HOME, ".claude/tasks");
const SKILL = new RegExp(`^(${SKILL_STEPS.map((s) => s.skill).join("|")})\\b`, "i");

export const tasksSince = (session: string, at: number): Task[] =>
  readTasks(TASKS, session).filter((t) => t.status !== "completed" || (statSync(join(TASKS, session, `${t.id}.json`), { throwIfNoEntry: false })?.mtimeMs ?? 0) >= at);

const plainText = (subject: string) => subject.replace(/[`*]/g, "").trim();

function isRoutine(task: Task): boolean {
  const text = plainText(task.subject);
  return NUMBERED.test(text) || ROUTINE.test(text) || SKILL.test(text);
}

export function stepsOf(tasks: Task[]): Steps | null {
  const own = tasks.filter((t) => !isRoutine(t)).sort((a, b) => Number(a.id) - Number(b.id));
  if (own.length < FEWEST) return null;
  const current = own.find((t) => t.status === "in_progress");
  return { title: current ? shorten(current.subject) : null, done: own.filter((t) => t.status === "completed").length, of: own.length };
}
