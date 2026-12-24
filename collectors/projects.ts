import { $ } from "bun";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { defineCollector, type AttentionItem } from "../lib/collector.ts";
import { type Lang, tr } from "../lib/lang.ts";
import { readNotes, type Note } from "../lib/notes.ts";
import { nextLine, renderRepos } from "../lib/repos.ts";
import { hasLiveSession, liveSessionCwds } from "../lib/sessions.ts";

const DAY = 86_400_000;
const ACTIVE_DAYS = 14;
const BRIEF_DAYS = 7;
const BRIEF_LINES = 8;
const CONCURRENCY = 8;

const PLAN_WORDS = {
  th: { pending: /^\s*ค้าง:\s*/, next: /^\s*ถัดไป:\s*/ },
  en: { pending: /^\s*Pending:\s*/, next: /^\s*Next:\s*/ },
} satisfies Record<Lang, { pending: RegExp; next: RegExp }>;
const pendingLine = (what: string) => `${tr("ค้าง", "pending")}: ${what}`;

type Repo = {
  name: string;
  path: string;
  branch: string;
  dirty: number;
  ahead: number;
  behind: number;
  lastCommitAt: string | null;
  lastSubject: string;
  remoteHost: string;
  worktrees: { path: string; branch: string; ageDays: number }[];
  plans: { file: string; pending: string[]; next: string | null }[];
  liveSession: boolean;
};

async function git(repo: string, args: string[]): Promise<string> {
  const r = await $`git -C ${repo} ${args}`.quiet().nothrow();
  return r.exitCode === 0 ? r.text().trim() : "";
}

function readPlans(repo: string): Repo["plans"] {
  const dir = join(repo, "docs/plans");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((file) => {
      const lines = readFileSync(join(dir, file), "utf8").split("\n");
      const words = lines.some((l) => PLAN_WORDS.en.pending.test(l)) ? PLAN_WORDS.en : PLAN_WORDS.th;
      const pending = lines.filter((l) => words.pending.test(l)).map((l) => l.replace(words.pending, "").trim()).filter((l) => l && l !== "-");
      const next = lines.find((l) => words.next.test(l))?.replace(words.next, "").trim() ?? null;
      return { file, pending, next };
    });
}

async function inspect(path: string, live: string[] | null, now: Date): Promise<Repo> {
  const [branch, status, last, counts, worktreeList, remote] = await Promise.all([
    git(path, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(path, ["status", "--porcelain"]),
    git(path, ["log", "-1", "--format=%cI%x09%s"]),
    git(path, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]),
    git(path, ["worktree", "list", "--porcelain"]),
    git(path, ["remote", "get-url", "origin"]),
  ]);
  const [lastCommitAt, lastSubject] = last ? (last.split("\t") as [string, string]) : [null, ""];
  const [behind, ahead] = counts ? counts.split(/\s+/).map(Number) : [0, 0];
  const worktrees = worktreeList
    .split("\n\n")
    .slice(1)
    .map((block) => {
      const wt = block.match(/^worktree (.+)$/m)?.[1] ?? "";
      const br = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? "(detached)";
      const ageDays = existsSync(wt) ? Math.floor((now.getTime() - statSync(wt).mtimeMs) / DAY) : -1;
      return { path: wt, branch: br, ageDays };
    })
    .filter((w) => w.path);
  return {
    name: basename(path),
    path,
    branch,
    dirty: status ? status.split("\n").length : 0,
    ahead: ahead ?? 0,
    behind: behind ?? 0,
    lastCommitAt,
    lastSubject,
    remoteHost: remote.match(/(github|gitlab)\.com/)?.[1] ?? (remote ? "other" : "none"),
    worktrees,
    plans: readPlans(path),
    liveSession: hasLiveSession(path, live),
  };
}

async function inParallel<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await f(xs[i]!);
      }
    }),
  );
  return out;
}

const daysSince = (iso: string | null, now: Date) => (iso ? Math.floor((now.getTime() - Date.parse(iso)) / DAY) : Infinity);

const isActive = (r: Repo, now: Date) => r.liveSession || r.dirty > 0 || r.worktrees.length > 0 || daysSince(r.lastCommitAt, now) <= ACTIVE_DAYS;

const SUMMARY_PENDING_CHARS = 100;

function summary(r: Repo, now: Date): string {
  const parts = [r.name, r.branch || tr("(ยังไม่มี commit)", "(no commits yet)")];
  if (r.ahead) parts.push(`↑${r.ahead}`);
  if (r.dirty) parts.push(`${r.dirty} dirty`);
  if (r.liveSession) parts.push(tr("● session เปิดอยู่", "● session open"));
  if (r.lastCommitAt) parts.push(`commit ${daysSince(r.lastCommitAt, now)}d`);
  const plan = r.plans.find((p) => p.pending.length);
  const pending = plan?.pending[0];
  if (plan && pending)
    parts.push(`${pendingLine(pending.length > SUMMARY_PENDING_CHARS ? `${pending.slice(0, SUMMARY_PENDING_CHARS - 1)}…` : pending)} (${plan.file})`);
  return parts.join(" · ");
}

const OPEN_NOTE_STATUS: readonly string[] = ["open", "thinking", "started"];
const PROJECT_NOTE_KINDS: readonly string[] = ["todo", "feedback", "decision", "fact"];

const projectNotes = (notes: Note[], name: string) =>
  notes.filter((n) => n.project === name && OPEN_NOTE_STATUS.includes(n.status) && PROJECT_NOTE_KINDS.includes(n.kind));

function detail(r: Repo, notes: Note[]): string {
  const lines = [
    `# ${r.name}`,
    `path: ${r.path}`,
    `branch: ${r.branch} · ahead ${r.ahead} · behind ${r.behind} (${tr("ณ fetch ล่าสุด", "as of the last fetch")}) · dirty ${r.dirty} · remote ${r.remoteHost}`,
    `last commit: ${r.lastCommitAt ?? "-"} ${r.lastSubject}`,
    tr(`session เปิดอยู่: ${r.liveSession ? "ใช่" : "ไม่"}`, `session open: ${r.liveSession ? "yes" : "no"}`),
  ];
  if (r.worktrees.length) lines.push("", "## worktrees", ...r.worktrees.map((w) => `- ${w.branch} · ${w.ageDays}d · ${w.path}`));
  for (const p of r.plans) {
    lines.push("", `## plan ${p.file}`, ...p.pending.map((x) => `- ${pendingLine(x)}`));
    if (p.next) lines.push(nextLine(p.next));
  }
  if (notes.length) lines.push("", tr("## โน้ตที่ยังเปิด (อ่านก่อนเขียน brief)", "## Open notes (read before writing a brief)"), ...notes.map((n) => `- ${n.kind} · ${n.title} (notes/${n.file})`));
  return lines.join("\n") + "\n";
}

function attention(r: Repo, now: Date): AttentionItem[] {
  const items: AttentionItem[] = [];
  const idle = daysSince(r.lastCommitAt, now);
  if (r.dirty && idle > 3 && !r.liveSession)
    items.push({ key: `projects:dirty:${r.name}`, project: r.name, title: tr(`แก้ค้าง ${r.dirty} ไฟล์ ไม่ได้ commit มา ${idle} วัน`, `${r.dirty} changed ${r.dirty === 1 ? "file" : "files"}, no commit for ${idle} days`), score: 30 });
  if (r.ahead && !r.liveSession)
    items.push({ key: `projects:ahead:${r.name}`, project: r.name, title: tr(`${r.ahead} commit ยังไม่ push (${r.branch})`, `${r.ahead} ${r.ahead === 1 ? "commit" : "commits"} not pushed (${r.branch})`), score: 35 });
  for (const w of r.worktrees.filter((w) => w.ageDays > 3))
    items.push({ key: `projects:worktree:${w.path}`, project: r.name, title: tr(`worktree ค้าง ${w.ageDays} วัน: ${w.branch}`, `worktree left for ${w.ageDays} days: ${w.branch}`), score: 25 });
  if (idle <= ACTIVE_DAYS)
    for (const p of r.plans)
      for (const x of p.pending) items.push({ key: `projects:plan:${r.name}:${p.file}:${x}`, project: r.name, title: `${pendingLine(x)} (${p.file})`, score: 40 });
  return items;
}

export default defineCollector({
  title: tr("โปรเจกต์", "Projects"),
  order: 30,
  everyMinutes: 10,
  inBrief: false,
  keep: "snapshot",
  defaultOn: true,
  requires: ["devRoot"],
  async run({ now, profile }) {
    const devRoot = profile.devRoot!;
    const live = liveSessionCwds();
    const paths = readdirSync(devRoot)
      .map((d) => join(devRoot, d))
      .filter((p) => existsSync(join(p, ".git")));
    const repos = await inParallel(paths, CONCURRENCY, (p) => inspect(p, live, now));
    const active = repos
      .filter((r) => isActive(r, now))
      .sort((a, b) => Number(b.liveSession) - Number(a.liveSession) || daysSince(a.lastCommitAt, now) - daysSince(b.lastCommitAt, now));
    const index = renderRepos(
      repos
        .sort((a, b) => daysSince(a.lastCommitAt, now) - daysSince(b.lastCommitAt, now))
        .map((r) => ({ name: r.name, branch: r.branch, dirty: r.dirty, ahead: r.ahead, lastCommitDays: r.lastCommitAt ? daysSince(r.lastCommitAt, now) : null, hasSession: r.liveSession, remote: r.remoteHost })),
    );
    const recent = active.filter((r) => r.liveSession || r.dirty > 0 || daysSince(r.lastCommitAt, now) <= BRIEF_DAYS);
    const files: Record<string, string> = { "index.md": `# ${tr("โปรเจกต์ทั้งหมด", "All projects")} (${repos.length})\n\n${index}\n` };
    const { notes } = readNotes();
    for (const r of repos) {
      const own = projectNotes(notes, r.name);
      if (isActive(r, now) || own.length) files[`${r.name}.md`] = detail(r, own);
    }
    const brief = [
      ...recent.slice(0, BRIEF_LINES).map((r) => `- ${summary(r, now)}`),
      ...(recent.length > BRIEF_LINES ? [`- +${recent.length - BRIEF_LINES} project: state/projects/index.md`] : []),
    ].join("\n");
    return { kind: "ok", files, brief, items: active.flatMap((r) => attention(r, now)) };
  },
});
