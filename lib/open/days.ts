import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ROOT } from "../profile.ts";
import { defineOpen, MINUTES } from "./define.ts";

const JOURNAL = join(ROOT, "journal");
const KEPT = 90;
const PROJECT = /^## (.+) · (\d+) prompts · (\d+) commits$/gm;

const Day = z.object({ date: z.string(), projects: z.array(z.object({ name: z.string(), messages: z.number(), commits: z.number() })) });
type Day = z.infer<typeof Day>;

const read = new Map<string, { stamp: number; projects: Day["projects"] }>();

function projectsOn(file: string): Day["projects"] {
  const stamp = statSync(join(JOURNAL, file)).mtimeMs;
  const known = read.get(file);
  if (known?.stamp === stamp) return known.projects;
  const projects = [...readFileSync(join(JOURNAL, file), "utf8").matchAll(PROJECT)].map(([, name = "", messages, commits]) => ({ name, messages: Number(messages), commits: Number(commits) }));
  read.set(file, { stamp, projects });
  return projects;
}

function added(all: Day["projects"]): Day["projects"] {
  const sum = new Map<string, Day["projects"][number]>();
  for (const p of all) {
    const has = sum.get(p.name);
    sum.set(p.name, has ? { name: p.name, messages: has.messages + p.messages, commits: has.commits + p.commits } : p);
  }
  return [...sum.values()];
}

export default defineOpen({
  schema: z.array(Day),
  everyMs: MINUTES,
  read() {
    if (!existsSync(JOURNAL)) return [];
    const files = readdirSync(JOURNAL).filter((f) => /^\d{4}-\d{2}-\d{2}(@.+)?\.md$/.test(f));
    const byDate = Map.groupBy(files, (f) => f.slice(0, 10));
    return [...byDate]
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, KEPT)
      .map(([date, own]) => ({ date, projects: added(own.flatMap(projectsOn)) }));
  },
});
