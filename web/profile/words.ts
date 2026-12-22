import type { Connection, Failure, ProfileData, SkillRow } from "../../lib/web/types.ts";
import { dayName, plural } from "../format.ts";

const NETWORK = /ENOTFOUND|ECONN|ETIMEDOUT|ENETUNREACH|EAI_AGAIN|connect to host|resolve host/;
const isNetwork = (why: string) => NETWORK.test(why);
export const SHOWN = 9;

type Broken = { name: string; failed: Failure };

export const brokenIn = ({ connections, skills }: Pick<ProfileData, "connections" | "skills">): Broken[] => [
  ...skills.flatMap((s) => (s.failed ? [{ name: s.title, failed: s.failed }] : [])),
  ...connections.flatMap((c) => (c.state === "failed" ? [{ name: c.name, failed: c.failed }] : [])),
];

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function heading(data: Pick<ProfileData, "connections" | "skills" | "problems">, now: number): { title: string; more: string } {
  const broken = brokenIn(data);
  const count = broken.length + data.problems.length;
  const off = data.connections.filter((c: Connection) => c.state === "off").length;
  const lines: string[] = [];
  if (broken.length) {
    const latest = Math.max(...broken.map((b) => b.failed.at));
    const did = broken.every((b) => isNetwork(b.failed.why)) ? "could not connect" : "failed";
    const day = dayName(latest, now);
    lines.push(`${listed(broken.map((b) => b.name))} ${did} ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`}.`);
  }
  if (data.problems.length) lines.push(`${plural(data.problems.length, "file")} could not be read.`);
  if (off) lines.push(`${plural(off, "connection")} ${off === 1 ? "is" : "are"} off.`);
  return { title: count ? `${plural(count, "thing")} ${count === 1 ? "needs" : "need"} a look.` : "Everything is working.", more: lines.join(" ") };
}

export function firstSkills(skills: SkillRow[]): SkillRow[] {
  const own = skills.filter((s) => s.isOwn);
  const pool = own.length ? own : skills;
  const keep = new Set([...pool.filter((s) => s.failed), ...pool.filter((s) => !s.failed)].slice(0, SHOWN));
  return pool.filter((s) => keep.has(s));
}

export const rowProblem = (why: string, isRetry: boolean): string | null => (!isNetwork(why) ? why : isRetry ? "It still could not connect." : null);

export const usesText = (n: number) => (n === 0 ? "Not used" : n === 1 ? "Once" : `${n} times`);
