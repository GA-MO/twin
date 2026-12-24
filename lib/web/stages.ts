import { existsSync } from "node:fs";
import { join } from "node:path";
import type { StoryLine } from "../note-shape.ts";
import { loadProfile } from "../profile.ts";
import { branchesWith, type Build, fetchedAt, type Found, lastBuild, type Reach, readRoutes, stagesOf, type Stop, usualRoute } from "../stages.ts";
import type { NoteStages } from "./types.ts";

const BRANCH_MS = 60_000;
const BUILD_MS = 10 * 60_000;
const UNUSED_MS = 60 * 60_000;

type Kept<T> = { at: number; usedAt: number; value: T | undefined; isReading: boolean };

function keeper<T>(everyMs: number, onNew: () => void) {
  const kept = new Map<string, Kept<T>>();
  return (key: string, now: number, read: () => Promise<T>): T | undefined => {
    const entry = kept.get(key) ?? { at: 0, usedAt: now, value: undefined, isReading: false };
    if (!kept.has(key)) for (const [old, { usedAt }] of kept) if (now - usedAt > UNUSED_MS) kept.delete(old);
    entry.usedAt = now;
    kept.set(key, entry);
    if (!entry.isReading && now - entry.at >= everyMs) {
      entry.isReading = true;
      void read()
        .then((value) => {
          const isNew = JSON.stringify(value) !== JSON.stringify(entry.value);
          entry.value = value;
          if (isNew) onNew();
        })
        .catch(() => {})
        .finally(() => {
          entry.at = Date.now();
          entry.isReading = false;
        });
    }
    return entry.value;
  };
}

export type StagesReader = (project: string | null, story: StoryLine[]) => NoteStages | null;

export function createStages(onNew: () => void): (now: number) => StagesReader {
  const usual = keeper<Stop[]>(BRANCH_MS, onNew);
  const fetched = keeper<number | null>(BRANCH_MS, onNew);
  const branches = keeper<Found | null>(BRANCH_MS, onNew);
  const builds = keeper<Build | null>(BUILD_MS, onNew);
  return (now) => {
    const { devRoot } = loadProfile();
    const { routes } = readRoutes();
    return (project, story) => {
      const line = story.find((e) => e.commits.length);
      if (!project || !line || !devRoot || !/^[\w-][\w.-]*$/.test(project)) return null;
      const repo = join(devRoot, project);
      if (!existsSync(join(repo, ".git"))) return null;
      const route = routes[project] ?? usual(repo, now, () => usualRoute(repo));
      if (!route || route.length < 2) return null;
      const found = branches(`${repo} ${line.commits} ${JSON.stringify(route)}`, now, () => branchesWith(repo, route, line.commits));
      if (!found) return null;
      const reach = found.held.map((held): Reach => ({ held, build: held ? (builds(`${repo} ${held.branch} ${held.tip}`, now, () => lastBuild(repo, held)) ?? null) : null }));
      return { list: stagesOf(route, reach, story), commits: found.commits, lost: found.lost, since: line.date, readAt: fetched(repo, now, () => fetchedAt(repo)) ?? null };
    };
  };
}
