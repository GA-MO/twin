import { $ } from "bun";
import { existsSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { defineCollector, type AttentionItem } from "../lib/collector.ts";
import { listRuns } from "../lib/dispatch.ts";
import { ROOT } from "../lib/profile.ts";
import { DRIVEN_KIND, VERIFY_SKILL, verifySkillAt } from "../lib/steps.ts";

const STALE_COMMITS = 15;
const RUNS_BEFORE_OFFER = 3;
const WINDOW_DAYS = 30;
const DAY = 86_400_000;
const TARGETS = ["origin/develop", "origin/HEAD", "HEAD"];
const ABOUT_VERIFY = /verif(y|ication)-skill/i;

export type Skill = { kind: "fresh"; behind: number } | { kind: "stale"; behind: number } | { kind: "missing"; runs: number } | { kind: "in-flight" };
export type Row = { name: string; runs: number; skill: Skill };
type Driven = { runs: number; inFlight: boolean };

async function target(repo: string): Promise<string> {
  for (const ref of TARGETS) if ((await $`git -C ${repo} rev-parse --verify -q ${ref}`.quiet().nothrow()).exitCode === 0) return ref;
  return "HEAD";
}

async function behind(repo: string, ref: string): Promise<number> {
  const last = (await $`git -C ${repo} log -1 --format=%H ${ref} -- ${VERIFY_SKILL}`.quiet().nothrow()).text().trim();
  if (!last) return 0;
  return Number((await $`git -C ${repo} rev-list --count ${`${last}..${ref}`} -- . ${`:!${VERIFY_SKILL}`}`.quiet().nothrow()).text().trim()) || 0;
}

function drivenRuns(now: Date): Map<string, Driven> {
  const since = now.getTime() - WINDOW_DAYS * DAY;
  const repos = new Map<string, Driven>();
  for (const r of listRuns()) {
    if (r.isolated || r.slug.startsWith("eval-") || relative(ROOT, r.repo) === "" || !existsSync(join(r.repo, ".git"))) continue;
    const d = repos.get(r.repo) ?? { runs: 0, inFlight: false };
    if (r.status !== "closed" && ABOUT_VERIFY.test(r.slug)) d.inFlight = true;
    if (DRIVEN_KIND.test(r.kind ?? "") && Date.parse(r.startedAt) >= since) d.runs++;
    repos.set(r.repo, d);
  }
  return repos;
}

async function row(repo: string, d: Driven): Promise<Row> {
  const base = { name: basename(repo), runs: d.runs };
  if (d.inFlight) return { ...base, skill: { kind: "in-flight" } };
  const ref = await target(repo);
  if (!verifySkillAt(repo, ref)) return { ...base, skill: { kind: "missing", runs: d.runs } };
  const n = await behind(repo, ref);
  return { ...base, skill: n >= STALE_COMMITS ? { kind: "stale", behind: n } : { kind: "fresh", behind: n } };
}

export function attention(rows: Row[]): AttentionItem[] {
  const stale = rows.flatMap((r) => (r.skill.kind === "stale" && r.runs > 0 ? [`${r.name} ${r.skill.behind}`] : []));
  const missing = rows.flatMap((r) => (r.skill.kind === "missing" && r.skill.runs >= RUNS_BEFORE_OFFER ? [`${r.name} ${r.skill.runs}`] : []));
  return [
    ...(stale.length ? [{ key: "verify:stale", title: `verify skill ตามหลังโค้ด (commit): ${stale.join(", ")}: ส่ง run ที่ใช้ maintain-verification-skill (state/verify/)`, score: 25 }] : []),
    ...(missing.length ? [{ key: "verify:missing", title: `ได้งาน ui/bug/feature ใน ${WINDOW_DAYS} วันแต่ยังไม่มี verify skill (run): ${missing.join(", ")}: เสนอ run ที่ใช้ create-verification-skill (state/verify/)`, score: 25 }] : []),
  ];
}

function describe(s: Skill): string {
  switch (s.kind) {
    case "in-flight":
      return "กำลังมี run ที่ทำ verify skill อยู่";
    case "missing":
      return `ยังไม่มี · งาน ui/bug/feature ${s.runs} run ใน ${WINDOW_DAYS} วัน`;
    case "fresh":
      return `มีแล้ว · โค้ดใหม่กว่า skill ${s.behind} commit`;
    case "stale":
      return `มีแล้ว · โค้ดใหม่กว่า skill ${s.behind} commit (ควร maintain)`;
  }
}

export default defineCollector({
  title: "Verify skills",
  order: 76,
  everyMinutes: 24 * 60,
  inBrief: false,
  keep: "snapshot",
  defaultOn: true,
  requires: ["devRoot"],
  async run({ now }) {
    const rows = (await Promise.all([...drivenRuns(now)].map(([repo, d]) => row(repo, d)))).filter((r) => r.skill.kind !== "missing" || r.skill.runs > 0);
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const md = [
      `# Verify skills · ${now.toLocaleDateString("sv-SE")}`,
      `โปรเจกต์ที่เคยส่งงานไป อ่านจาก origin/develop (ไม่มีก็ branch หลักของ origin, ไม่มี origin ก็ HEAD ในเครื่อง). skill อยู่ที่ ${VERIFY_SKILL} (สร้างด้วย create-verification-skill).`,
      rows.map((r) => `- ${r.name}: ${describe(r.skill)}`).join("\n"),
    ].join("\n\n");
    return { kind: "ok", files: { "index.md": `${md}\n` }, brief: "", items: attention(rows) };
  },
});
