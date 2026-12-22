import type { Connection, Failure, Known, SkillRow } from "../../lib/web/types.ts";
import { dayName } from "../format.ts";

const NETWORK = /ENOTFOUND|ECONN|ETIMEDOUT|ENETUNREACH|EAI_AGAIN|connect to host|resolve host/;
const isNetwork = (why: string) => NETWORK.test(why);
export const SHOWN = 10;
const SURE = 3;
const LEAST = 3;

type Broken = { name: string; failed: Failure };

export const brokenConnections = (connections: Connection[]): Broken[] => connections.flatMap((c) => (c.state === "failed" ? [{ name: c.name, failed: c.failed }] : []));

export const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function trouble(broken: Broken[], now: number): string | null {
  if (!broken.length) return null;
  const did = broken.every((b) => isNetwork(b.failed.why)) ? "could not connect" : "failed";
  const day = dayName(Math.max(...broken.map((b) => b.failed.at)), now);
  return `${listed(broken.map((b) => b.name))} ${did} ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`}`;
}

export type Knowing = { bars: number[]; well: number; least: string[] };

export function knowingOf(known: Known[]): Knowing {
  const sorted = known.toSorted((a, b) => b.sure - a.sure);
  return { bars: sorted.map((k) => k.sure), well: known.filter((k) => k.sure === SURE).length, least: known.filter((k) => k.sure < SURE).toSorted((a, b) => a.sure - b.sure).slice(0, LEAST).map((k) => k.topic) };
}

export function firstSkills(skills: SkillRow[]): SkillRow[] {
  const own = skills.filter((s) => s.isOwn);
  const pool = own.length ? own : skills;
  const keep = new Set([...pool.filter((s) => s.failed), ...pool.filter((s) => !s.failed)].slice(0, SHOWN));
  return pool.filter((s) => keep.has(s));
}

export const rowProblem = (why: string) => (isNetwork(why) ? "it still could not connect." : why);

export const usesText = (n: number) => (n === 0 ? "Not used" : String(n));
