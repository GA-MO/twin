import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { z } from "zod";
import { defineCollector } from "../lib/collector.ts";
import { readVerdict, VERIFY_FILE } from "../lib/verify.ts";
import { FINDING_TAGS, FIX_MARK, RESOLUTIONS, REVIEW_ROUNDS } from "../lib/contract.ts";
import { ACTION_LABEL, ACTIONS, type Ask, type Command, type Exchange, isChase, isCorrection, isGoAhead, readHistory, REPLIES, type Reply, sendsBack, turnSender } from "../lib/decisions.ts";
import { lastEvidence, readIdentity, renderIdentity, STALE_RULE_DAYS } from "../lib/identity.ts";
import { DASHBOARD_FILE, dashboard, decidedIn, serializeDashboard } from "../lib/dashboard.ts";
import { buildDays, corrections, type Day, dateOf, followed, groups, type Handed, handed, LEDGER_FILE, type LedgerDecision, type LedgerRun, mergeDays, modelChanges, overruled, PROJECT_MIN_RUNS, projects, readLedger, serialize, shift, type Touch, TRUST_DAYS, VERDICT_DAYS, type Verdict, verdict, WINDOW_DAYS, withoutQuotes } from "../lib/ledger.ts";
import { tr } from "../lib/lang.ts";
import { crowded, longestSections, MODE_CROWDED_SHARE, MODE_MAX_CHARS, renderMode } from "../lib/mode.ts";
import { clip, CONTEXT_CHARS, type Miss, MISS_CHARS, MISS_DAYS, MISSES_FILE } from "../lib/misses.ts";
import { ACCEPTED, APPROVED, asksForSteps, beforeAskList } from "../lib/marks.ts";
import { inside } from "../lib/paths.ts";
import { PLAYBOOK_NAMED, promptContext, verifySkillAt, type StepRun, stepLines, summarize, TASK_RULE } from "../lib/steps.ts";
import { HOME, ROOT } from "../lib/profile.ts";
import { improveCommits, roundsOf } from "../lib/rounds.ts";

const TRANSCRIPTS = join(HOME, ".claude/projects", ROOT.replace(/[^A-Za-z0-9]/g, "-"));
const RUNS = join(ROOT, "runs");
const QUOTES = 6;
const RELAY_MINUTES = 15;
const QUOTE_CHARS = 120;
const FLAG_GO_AHEADS = 5;
const FLAG_CORRECTIONS = 5;
const CHANGE_SHOW_DAYS = 30;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const CANARY_TURNS = 5;
const LOG_LINES = 400;
const HOUR = 3_600_000;
const LEDGER = join(ROOT, "state/audit", LEDGER_FILE);

const TRUST_MIN_ASKS = 10;
const TRUST_SHARE = 0.9;
const DOUBT_MIN_CORRECTED = 3;
const DOUBT_SHARE = 0.1;
const PROJECT_LINES = 8;
const NO_PROJECT = tr("ไม่ระบุโปรเจกต์", "no project named");
const NO_KIND = tr("ไม่ระบุชนิด", "no kind named");
const RULE_IDS = 5;
const LONG_SECTIONS = 3;
const CAUSE_LABEL = { notification: tr("งานแจ้งว่าเสร็จ", "a job said it was done"), schedule: tr("งานตั้งเวลา", "a scheduled job") } as const;
const REPLY_LABEL: Record<Reply, string> = { agreed: tr("ตาม", "agreed"), objected: tr("ค้าน", "objected"), other: tr("ตอบอย่างอื่น", "said something else") };

const WORD_LABEL: Record<Extract<Verdict, { kind: "judged" }>["word"], string> = { better: tr("ดีขึ้น", "better"), worse: tr("แย่ลง", "worse"), unclear: tr("แยกไม่ออกจากความแกว่งปกติ", "cannot be told from the normal swing"), thin: tr("ข้อมูลน้อย", "too little data") };

const RunJson = z.looseObject({ kind: z.string().optional(), session: z.string().optional(), isolated: z.boolean().optional(), project: z.string().optional(), slug: z.string().optional(), repo: z.string().optional(), startedAt: z.string().optional() });
const EVAL_SLUG = "eval-";
const TEMP_ROOTS = [tmpdir(), "/tmp", "/var/folders"].flatMap((root) => [root, join("/private", root)]);
const ClaudeSettings = z.looseObject({ cleanupPeriodDays: z.number().min(0).optional() });
const DEFAULT_RETENTION_DAYS = 30;
const DAY = 24 * 3_600_000;
const BRIEF_VERDICT_DAYS = 14;

function transcriptsKeptSince(now: Date): Date {
  const days = (() => {
    try {
      return ClaudeSettings.parse(JSON.parse(readFileSync(join(HOME, ".claude/settings.json"), "utf8"))).cleanupPeriodDays;
    } catch {
      return undefined;
    }
  })();
  return new Date(now.getTime() - Math.max((days ?? DEFAULT_RETENTION_DAYS) - 1, 0) * DAY);
}

type RunFile = z.infer<typeof RunJson>;

function readRun(dir: string): RunFile | null {
  try {
    return RunJson.parse(JSON.parse(readFileSync(join(dir, "run.json"), "utf8")));
  } catch {
    return null;
  }
}

const isOwn = (run: RunFile) => run.repo !== undefined && relative(ROOT, run.repo) === "";

function isHarness(run: RunFile): boolean {
  const repo = run.repo;
  return repo === undefined || run.isolated === true || run.slug?.startsWith(EVAL_SLUG) === true || (!isOwn(run) && TEMP_ROOTS.some((root) => inside(root, repo)));
}
const saidIn = (prompt: string) => beforeAskList(prompt).replace(APPROVED, "").trimEnd();
const SETTLE_HOURS = 12;

const Result = z.looseObject({
  structured_output: z
    .looseObject({
      outcome: z.string(),
      gates_requested: z.array(z.string()).optional(),
      review: z.looseObject({ rounds: z.number(), findings: z.array(z.looseObject({ tag: z.string(), resolution: z.string() })) }).optional(),
    })
    .optional(),
});

const hhmm = (d: Date) => d.toLocaleString("sv-SE", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

type Outcome = LedgerRun & { startedAt: number; own: boolean };

function outcomes(commands: Command[], known: Map<string, LedgerRun>, readableSince: Date): { runs: Outcome[]; excluded: Set<string>; sentBack: Miss[] } {
  const excluded = new Set<string>();
  const sentBack: Miss[] = [];
  if (!existsSync(RUNS)) return { runs: [], excluded, sentBack };
  const runs = readdirSync(RUNS).flatMap((id): Outcome[] => {
    const dir = join(RUNS, id);
    const first = join(dir, "turn-1", "pid");
    if (!existsSync(join(dir, "run.json")) || !existsSync(first)) return [];
    const run = readRun(dir);
    if (!run) return [];
    if (isHarness(run)) {
      excluded.add(id);
      return [];
    }
    const turnDirs = readdirSync(dir).filter((d) => /^turn-\d+$/.test(d)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
    const closed = join(dir, "closed.md");
    const last = join(dir, turnDirs.at(-1) ?? "turn-1", "exit");
    const settled = existsSync(closed) || (existsSync(last) && Date.now() - statSync(last).mtimeMs >= SETTLE_HOURS * HOUR);
    const startedAt = (d: string | undefined) => (d && existsSync(join(dir, d, "pid")) ? statSync(join(dir, d, "pid")).mtimeMs : 0);
    const stored = known.get(id)?.touch;
    const touches = turnDirs.slice(1).flatMap((d, i): Touch[] => {
      const td = join(dir, d);
      const sender = turnSender(commands, id, startedAt(turnDirs[i]), startedAt(d));
      if (sender === "twin") return [];
      if (sender === null && stored !== undefined && startedAt(d) < readableSince.getTime()) return stored === "none" ? [] : [stored];
      const prompt = existsSync(join(td, "prompt.md")) ? readFileSync(join(td, "prompt.md"), "utf8") : null;
      const said = saidIn(prompt ?? "");
      const mark = existsSync(join(td, "touch")) ? readFileSync(join(td, "touch"), "utf8") : null;
      const system = existsSync(join(td, "check")) || existsSync(join(td, "click-check")) || prompt === null || APPROVED.test(prompt);
      if (system && mark === null) return [];
      const fix = mark === FIX_MARK || (!ACCEPTED.test(said) && sendsBack(said));
      if (fix && said.trim()) {
        const brief = existsSync(join(dir, "turn-1", "prompt.md")) ? readFileSync(join(dir, "turn-1", "prompt.md"), "utf8") : "";
        sentBack.push({ key: `${id}/${d}`, kind: "sent-back", at: new Date(startedAt(d)).toISOString(), project: run.project ?? null, said: clip(said, MISS_CHARS), context: clip(brief, CONTEXT_CHARS) });
      }
      return [fix ? "fix" : "more"];
    });
    const touch: Touch = touches.includes("fix") ? "fix" : touches.length ? "more" : "none";
    const started = run.startedAt ? new Date(run.startedAt).getTime() : Number.NaN;
    const briefKind = existsSync(join(dir, "turn-1", "prompt.md")) ? readFileSync(join(dir, "turn-1", "prompt.md"), "utf8").match(/^(?:ชนิด|kind):\s*(\S+)/im)?.[1] : undefined;
    return [{ id, project: run.project ?? null, ...(run.kind ?? briefKind ? { kind: run.kind ?? briefKind } : {}), touch, settled, dropped: existsSync(closed) && readFileSync(closed, "utf8").includes("dropped true"), startedAt: Number.isNaN(started) ? statSync(first).mtimeMs : started, own: isOwn(run) }];
  });
  return { runs, excluded, sentBack };
}

function turns(since: Date, until: Date) {
  const gates = new Map<string, number>();
  let approvals = 0;
  let clickChecks = 0;
  let unparsed = 0;
  let count = 0;
  let followups = 0;
  const review = { turns: 0, rounds: 0, over: 0, stuck: 0, findings: 0, wrong: 0, tags: new Map<string, number>(), important: new Map<string, number>() };
  if (!existsSync(RUNS)) return { gates, approvals, clickChecks, unparsed, count, followups, review };
  for (const id of readdirSync(RUNS)) {
    const dir = join(RUNS, id);
    if (!existsSync(join(dir, "run.json"))) continue;
    const run = readRun(dir);
    const owners = run !== null && !isHarness(run);
    for (const t of readdirSync(dir).filter((d) => d.startsWith("turn-"))) {
      const td = join(dir, t);
      const started = existsSync(join(td, "pid")) ? statSync(join(td, "pid")).mtimeMs : 0;
      if (started < since.getTime() || started >= until.getTime()) continue;
      count++;
      const checked = existsSync(join(td, "click-check")) || existsSync(join(td, "check"));
      if (owners && t !== "turn-1" && !checked) followups++;
      if (checked) clickChecks++;
      if (existsSync(join(td, "prompt.md")) && APPROVED.test(readFileSync(join(td, "prompt.md"), "utf8"))) approvals++;
      if (!existsSync(join(td, "exit"))) continue;
      const r = (() => {
        try {
          return Result.safeParse(JSON.parse(readFileSync(join(td, "result.json"), "utf8")));
        } catch {
          return null;
        }
      })();
      if (!r?.success || !r.data.structured_output) {
        unparsed++;
        continue;
      }
      for (const g of r.data.structured_output.gates_requested ?? []) gates.set(g, (gates.get(g) ?? 0) + 1);
      const rv = r.data.structured_output.review;
      if (!owners || !rv?.rounds) continue;
      review.turns++;
      review.rounds += rv.rounds;
      if (rv.rounds > REVIEW_ROUNDS) review.over++;
      if (rv.findings.some((f) => f.tag === "important" && f.resolution === "open")) review.stuck++;
      review.findings += rv.findings.length;
      review.wrong += rv.findings.filter((f) => f.resolution === "wrong").length;
      for (const f of rv.findings) {
        review.tags.set(f.tag, (review.tags.get(f.tag) ?? 0) + 1);
        if (f.tag === "important") review.important.set(f.resolution, (review.important.get(f.resolution) ?? 0) + 1);
      }
    }
  }
  return { gates, approvals, clickChecks, unparsed, count, followups, review };
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

const PSTACK = join(HOME, ".claude/plugins/cache/pstack-claude/pstack");
const PLAYBOOK_IN_PROMPT = /Run poteto-mode's ([a-z][a-z-]*) playbook/;
const PLAYBOOK_STEP = /^\d+\.\s/gm;
const VERSION = /^\d+(\.\d+)*$/;

const list = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

function playbookSteps(): (prompt: string) => number | null {
  const latest = list(PSTACK).filter((v) => VERSION.test(v)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
  const counts = new Map<string, number | null>();
  return (prompt) => {
    const name = PLAYBOOK_IN_PROMPT.exec(prompt)?.[1];
    if (!latest || !name) return null;
    if (!counts.has(name)) counts.set(name, read(join(PSTACK, latest, "skills/poteto-mode/playbooks", `${name}.md`)).match(PLAYBOOK_STEP)?.length ?? null);
    return counts.get(name) ?? null;
  };
}

function transcriptOf(): (session: string) => string | null {
  const root = join(HOME, ".claude/projects");
  const dirs = list(root);
  return (session) => dirs.map((d) => join(root, d, `${session}.jsonl`)).find((f) => existsSync(f)) ?? null;
}

function hadVerify(run: RunFile, first: string): boolean {
  const head = read(join(first, "head")).trim();
  return run.repo !== undefined && head !== "" && verifySkillAt(run.repo, head);
}

function stepRuns(since: Date, until: Date): { runs: StepRun[]; before: number } {
  let before = 0;
  if (!existsSync(RUNS)) return { runs: [], before };
  const stepsOf = playbookSteps();
  const transcript = transcriptOf();
  const runs = readdirSync(RUNS).flatMap((id) => {
    const dir = join(RUNS, id);
    const run = readRun(dir);
    const first = join(dir, "turn-1");
    const prompt = read(join(first, "prompt.md"));
    if (!run?.session || isHarness(run) || !existsSync(join(first, "pid")) || !prompt.includes(PLAYBOOK_NAMED)) return [];
    const started = statSync(join(first, "pid")).mtimeMs;
    if (started < since.getTime() || started >= until.getTime()) return [];
    if (!read(join(dir, "contract.md")).includes(TASK_RULE)) {
      before++;
      return [];
    }
    const checkTurns = readdirSync(dir).filter((t) => t.startsWith("turn-") && existsSync(join(dir, t, "check")) && asksForSteps(read(join(dir, t, "prompt.md")))).length;
    return [{ id, session: run.session, checkTurns, steps: stepsOf(prompt), transcript: transcript(run.session), context: promptContext(prompt, run.kind, [], hadVerify(run, first)) }];
  });
  return { runs, before };
}

export function stepsReport(until: Date, from?: { date: Date; label: string }): string[] {
  const since = from?.date ?? new Date(until.getTime() - WINDOW_DAYS * DAY);
  const { runs, before } = stepRuns(since, until);
  const title = tr(`ขั้นของ playbook (worker ${from ? `ตั้งแต่ ${from.label}` : `ใน ${WINDOW_DAYS} วัน`})`, `Playbook steps (workers ${from ? `since ${from.label}` : `over ${WINDOW_DAYS} days`})`);
  return stepLines(summarize(runs, join(HOME, ".claude/tasks")), { since, title, before, keptSince: transcriptsKeptSince(until) });
}

const UNTOUCHED = tr("งานที่ส่งแล้วไม่ต้องแตะอีก", "jobs the owner never had to touch again");
const untouched = (h: Handed) => `${h.runs ? `${h.untouched}/${h.runs} (${Math.round((100 * h.untouched) / h.runs)}%)` : "-"}${h.waiting ? tr(` + ยังไม่นับ ${h.waiting}`, ` + ${h.waiting} not counted yet`) : ""}`;

function verifierStats(commands: Command[], since: Date, until: Date) {
  const stats = { turns: 0, flagged: 0, unsupported: 0, sentBack: 0, caught: 0, accepted: 0, falseFlags: 0 };
  if (!existsSync(RUNS)) return stats;
  const prompt = (td: string) => (existsSync(join(td, "prompt.md")) ? readFileSync(join(td, "prompt.md"), "utf8") : "");
  const sentBack = (td: string) => {
    if (!existsSync(join(td, "touch"))) return false;
    const said = saidIn(prompt(td));
    return readFileSync(join(td, "touch"), "utf8") === FIX_MARK || (!ACCEPTED.test(said) && sendsBack(said));
  };
  for (const id of readdirSync(RUNS)) {
    const dir = join(RUNS, id);
    const run = existsSync(join(dir, "run.json")) ? readRun(dir) : null;
    if (!run || isHarness(run)) continue;
    const names = readdirSync(dir).filter((t) => /^turn-\d+$/.test(t)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
    const startedAt = (d: string) => (existsSync(join(dir, d, "pid")) ? statSync(join(dir, d, "pid")).mtimeMs : 0);
    names.forEach((name, i) => {
      const td = join(dir, name);
      const verdict = readVerdict(td);
      const at = verdict ? statSync(join(td, VERIFY_FILE)).mtimeMs : 0;
      if (!verdict || verdict.carried || at < since.getTime() || at >= until.getTime()) return;
      const flagged = verdict.rows.some((r) => r.verdict === "fail");
      const next = names[i + 1];
      if (next !== undefined && turnSender(commands, id, startedAt(name), startedAt(next)) === "twin") return;
      const back = next !== undefined && sentBack(join(dir, next));
      const closed = existsSync(join(dir, "closed.md")) ? readFileSync(join(dir, "closed.md"), "utf8") : null;
      const accepted = !back && (next === undefined ? closed !== null && !closed.includes("discard true") : [APPROVED, ACCEPTED].some((m) => m.test(prompt(join(dir, next)))));
      stats.turns++;
      if (flagged) stats.flagged++;
      if (verdict.rows.some((r) => r.verdict === "unsupported")) stats.unsupported++;
      if (back) {
        stats.sentBack++;
        if (flagged) stats.caught++;
      }
      if (accepted) {
        stats.accepted++;
        if (flagged) stats.falseFlags++;
      }
    });
  }
  return stats;
}

function verifierLines(commands: Command[], since: Date, until: Date): string[] {
  const v = verifierStats(commands, since, until);
  if (!v.turns) return [tr("- ยังไม่มี turn ที่ผู้ตรวจอิสระตัดสิน", "- no turn judged by the independent verifier yet")];
  return [
    tr(`- นับต่อ turn ไม่ใช่ต่อข้อ (ไม่รวม turn ที่ agent ส่งกลับเอง และผลที่ยกมาจาก turn ก่อน) · ตัดสิน ${v.turns} turn · มีข้อ fail ${v.flagged} · มีข้อหลักฐานไม่พอ (unsupported) ${v.unsupported}`, `- counted per turn, not per ask (turns the agent sent back itself and results carried from an earlier turn are left out) · judged ${plural(v.turns, "turn")} · with a fail ${v.flagged} · with too little evidence (unsupported) ${v.unsupported}`),
    tr(`- เจ้าของส่งกลับหลังผู้ตรวจตัดสิน ${v.sentBack} ครั้ง · ผู้ตรวจตี fail ไว้ก่อน ${v.caught}`, `- sent back by the owner after the verdict: ${v.sentBack} · the verifier had already failed ${v.caught}`),
    tr(`- เจ้าของรับโดยไม่แตะ ${v.accepted} ครั้ง · ผู้ตรวจตี fail ${v.falseFlags}`, `- accepted by the owner untouched: ${v.accepted} · the verifier had failed ${v.falseFlags}`),
  ];
}

const lastWeek = (value: string | number) => `${tr("สัปดาห์ก่อน", "last week")} ${value}`;

const RESOLUTION_LABEL: Record<(typeof RESOLUTIONS)[number], string> = { fixed: tr("แก้แล้ว", "fixed"), wrong: tr("reviewer ผิด", "reviewer wrong"), intentional: tr("ตั้งใจ", "intended"), "not-worth": tr("ไม่คุ้มแก้", "not worth fixing"), open: tr("ค้าง", "open") };

function reviewLines(rv: ReturnType<typeof turns>["review"], prev: ReturnType<typeof turns>["review"]): string[] {
  if (!rv.turns) return [tr("- ยังไม่มี turn ที่ worker รายงานรอบรีวิว", "- no turn where a worker reported review rounds yet")];
  const rate = (r: typeof rv) => (r.findings ? Math.round((100 * r.wrong) / r.findings) : 0);
  return [
    tr(`- turn ที่มีรีวิว ${rv.turns} · เฉลี่ย ${(rv.rounds / rv.turns).toFixed(1)} รอบต่อ turn · เกิน ${REVIEW_ROUNDS} รอบ ${rv.over} · จบโดยยังค้าง important ${rv.stuck}`, `- turns with a review ${rv.turns} · ${(rv.rounds / rv.turns).toFixed(1)} rounds per turn on average · over ${REVIEW_ROUNDS} rounds ${rv.over} · ended with an important finding open ${rv.stuck}`),
    `- ${tr("finding", "findings")} ${rv.findings}: ${FINDING_TAGS.map((t) => `${t} ${rv.tags.get(t) ?? 0}`).join(" · ")}`,
    `- important: ${RESOLUTIONS.map((r) => `${RESOLUTION_LABEL[r]} ${rv.important.get(r) ?? 0}`).join(" · ")}`,
    `- noise (${tr("reviewer ผิด", "reviewer wrong")}): ${rv.wrong}/${rv.findings} (${rate(rv)}%)${prev.findings ? ` (${lastWeek(`${rate(prev)}%`)})` : ""}`,
  ];
}

const quote = (e: Exchange, s: string) => `  - ${hhmm(e.at)} "${s.slice(0, QUOTE_CHARS)}"`;

function week(ex: Exchange[], runs: Outcome[], since: Date, until: Date, turnStats: ReturnType<typeof turns>) {
  const inWeek = ex.filter((e) => e.at >= since && e.at < until);
  const sent = runs.filter((r) => r.startedAt >= since.getTime() && r.startedAt < until.getTime());
  return {
    prompts: inWeek.length,
    goAheads: inWeek.filter(isGoAhead),
    corrections: inWeek.filter(isCorrection),
    chases: inWeek.filter(isChase),
    handed: handed(sent),
    sent: sent.length,
    own: sent.filter((r) => r.own).length,
    turns: turnStats,
  };
}

const actionLabel = (a: LedgerDecision["action"] | null) => (a ? ACTION_LABEL[a] : tr("อื่นๆ", "other"));
const byAction = (ds: LedgerDecision[]) => ACTIONS.map((a) => `${ACTION_LABEL[a]} ${ds.filter((d) => d.action === a).length}`).join(" · ");
const replies = (as: { reply: Reply }[]) => REPLIES.map((r) => `${REPLY_LABEL[r]} ${as.filter((a) => a.reply === r).length}`).join(" · ");
const share = (as: { reply: Reply }[]) => {
  const { agreed, judged } = followed(as);
  return judged ? `${agreed}/${judged} (${Math.round((100 * agreed) / judged)}%)` : "-";
};
const ddmm = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;

function decisionLines(days: Day[], asks: Ask[], since: Date, before: Date, recent: ReturnType<typeof overruled>): string[] {
  const decisions = days.flatMap((d) => d.decisions);
  const { week: inWeek, prev } = decidedIn(days, since, before);
  const recommended = days.flatMap((d) => d.recommended);
  const weekAsks = asks.filter((a) => a.at >= since);
  const weekRecommended = weekAsks.filter((a) => a.recommended);
  const asked = days.reduce((n, d) => n + d.asks, 0);
  const first = days.find((d) => d.decisions.length || d.asks);
  return [
    tr("## ตัดสินแทน (สั่ง worker เองโดยไม่ได้ถาม)", "## Decided for the owner (told a worker what to do without asking)"),
    `- ${tr(`7 วัน: ${inWeek.length} ครั้ง`, `7 days: ${plural(inWeek.length, "time")}`)} · ${byAction(inWeek)}${prev.length ? ` (${lastWeek(prev.length)})` : ""}`,
    first ? tr(`- ทั้งหมดตั้งแต่ ${ddmm(first.date)}: ${decisions.length} ครั้ง · เจ้าของสั่งแก้ run เดียวกันทีหลัง ${corrections(decisions)} ครั้ง (รายการ: state/audit/decisions.md)`, `- since ${ddmm(first.date)}: ${plural(decisions.length, "time")} · corrected by the owner later on the same run ${plural(corrections(decisions), "time")} (list: state/audit/decisions.md)`) : tr("- ยังไม่มี", "- none yet"),
    `- ${tr(`${TRUST_DAYS} วัน เจ้าของสั่งแก้ทีหลัง`, `${TRUST_DAYS} days, corrected by the owner later`)}: ${recent.map((r) => `${ACTION_LABEL[r.action]} ${r.corrected}/${r.made}`).join(" · ")}`,
    "",
    tr("## ถามพร้อมคำแนะนำ แล้วเจ้าของตามไหม", "## Asked with a recommendation: did the owner take it"),
    tr(`- 7 วัน: ถาม ${weekAsks.length} · มีคำแนะนำ ${weekRecommended.length} (${replies(weekRecommended)}) · ตามที่แนะนำ ${share(weekRecommended)}`, `- 7 days: asked ${weekAsks.length} · with a recommendation ${weekRecommended.length} (${replies(weekRecommended)}) · took it ${share(weekRecommended)}`),
    `- ${tr(`ทั้งหมด: ถาม ${asked} · มีคำแนะนำ ${recommended.length} · ตามที่แนะนำ ${share(recommended)}`, `all: asked ${asked} · with a recommendation ${recommended.length} · took it ${share(recommended)}`)} · ${[...ACTIONS, null].map((a) => `${actionLabel(a)} ${share(recommended.filter((x) => x.action === a))}`).join(" · ")}`,
    ...weekRecommended.filter((a) => a.reply === "objected").slice(-QUOTES).map((a) => `  - ${hhmm(a.at)} ${REPLY_LABEL.objected} "${a.said.slice(0, QUOTE_CHARS)}"`),
  ];
}

function decisionLog(days: Day[]): string {
  const decisions = days.flatMap((d) => d.decisions).toReversed();
  const recommended = days.flatMap((d) => d.recommended).toReversed();
  const cut = (n: number) => (n > LOG_LINES ? [tr(`- … เก่ากว่านี้อีก ${n - LOG_LINES} รายการอยู่ใน state/audit/${LEDGER_FILE}`, `- … ${n - LOG_LINES} older ones are in state/audit/${LEDGER_FILE}`)] : []);
  return [
    tr(`# ตัดสินแทน · ${decisions.length} ครั้ง`, `# Decided for the owner · ${plural(decisions.length, "time")}`),
    "",
    tr("สั่ง worker เองหลังงานแจ้งว่าเสร็จหรืองานตั้งเวลา โดยไม่มีข้อความเจ้าของมาก่อน · ใหม่สุดก่อน", "Told a worker what to do after a job said it was done or a scheduled job ran, with no message from the owner first · newest first"),
    "",
    ...decisions.slice(0, LOG_LINES).map((d) => `- ${hhmm(new Date(d.at))} · ${ACTION_LABEL[d.action]} · ${d.run ?? "-"} · ${CAUSE_LABEL[d.cause]}${d.corrected === null ? "" : ` · ${tr("เจ้าของสั่งแก้ทีหลัง", "corrected by the owner later")}${d.corrected ? `: "${d.corrected.slice(0, QUOTE_CHARS)}"` : ""}`}`),
    ...cut(decisions.length),
    "",
    tr(`## ถามพร้อมคำแนะนำ · ${recommended.length} ครั้ง`, `## Asked with a recommendation · ${plural(recommended.length, "time")}`),
    "",
    ...recommended.slice(0, LOG_LINES).map((a) => `- ${hhmm(new Date(a.at))} · ${REPLY_LABEL[a.reply]} · ${actionLabel(a.action)} · "…${a.asked.slice(-80)}" → "${a.said.slice(0, 80)}"`),
    ...cut(recommended.length),
    "",
  ].join("\n");
}

type Change = { key: string; date: string; label: string; detail: string };

const improveRounds = (): Change[] =>
  roundsOf(improveCommits()).map(({ date, commits }) => ({ key: `improve:${date}`, date, label: `improve ${ddmm(date)}`, detail: `commit ${commits.map((c) => c.hash).join(", ")}` }));

const percent = (h: Handed) => (h.runs ? `${Math.round((100 * h.untouched) / h.runs)}%` : "-");
const perHundred = (t: { prompts: number; corrections: number }) => (t.prompts ? String(Math.round((100 * t.corrections) / t.prompts)) : "-");

function changeLines(days: Day[], today: string): { lines: string[]; worse: { key: string; title: string }[] } {
  const changes = [...improveRounds(), ...modelChanges(days).map((c) => ({ key: `model:${c.date}`, date: c.date, label: tr(`model ${c.model} ตั้งแต่ ${ddmm(c.date)}`, `model ${c.model} since ${ddmm(c.date)}`), detail: "" }))]
    .filter((c) => c.date >= shift(today, -CHANGE_SHOW_DAYS))
    .sort((a, b) => a.date.localeCompare(b.date));
  const worse: { key: string; title: string }[] = [];
  const lines = changes.map((c) => {
    const v = verdict(days, c.date, today);
    if (v.kind === "early") return tr(`- ${c.label}: ยังเร็วไป อีก ${v.daysLeft} วันจึงเทียบได้`, `- ${c.label}: too early, can be compared in ${plural(v.daysLeft, "day")}`);
    const why = c.detail ? ` (${c.detail})` : "";
    if (v.word === "worse" && c.date >= shift(today, -(VERDICT_DAYS + BRIEF_VERDICT_DAYS))) worse.push({ key: c.key, title: tr(`หลัง ${c.label} งานที่ส่งแล้วไม่ต้องแตะอีกลดจาก ${percent(v.before.handed)} เป็น ${percent(v.after.handed)} เกินความแกว่งปกติ${why} → พิมพ์ "improve" เพื่อดูว่าจะถอยอะไร`, `After ${c.label}, jobs the owner never had to touch again fell from ${percent(v.before.handed)} to ${percent(v.after.handed)}, more than the normal swing${why} → type "improve" to see what to take back`) });
    return `- ${c.label}: ${UNTOUCHED} ${untouched(v.before.handed)} → ${untouched(v.after.handed)} · ${WORD_LABEL[v.word]} · ${tr("ถูกแก้ต่อ 100 prompt", "corrections per 100 prompts")} ${perHundred(v.before)} → ${perHundred(v.after)}${c.detail ? ` · ${c.detail}` : ""}`;
  });
  return { lines: lines.length ? [tr(`## หลังการเปลี่ยนแปลง (${VERDICT_DAYS} วันก่อน เทียบ ${VERDICT_DAYS} วันหลัง)`, `## After the changes (${VERDICT_DAYS} days before against ${VERDICT_DAYS} days after)`), ...lines, ""] : [], worse };
}

const handedLine = (h: Handed) =>
  tr(`${untouched(h)} · แก้ของผิด ${h.fixed} · เพิ่มโจทย์หรือตอบคำถาม ${h.more} · ทิ้งงาน ${h.dropped}`, `${untouched(h)} · sent back as wrong ${h.fixed} · more asked or a question answered ${h.more} · thrown away ${h.dropped}`);

function projectLines(days: Day[], from: string): string[] {
  const rows = projects(days, from);
  if (!rows.length) return [];
  const rest = rows.slice(PROJECT_LINES);
  return [
    tr(`## ต่อโปรเจกต์ (${TRUST_DAYS} วัน · ไม่ต้องแตะอีกน้อยสุดก่อน · เฉพาะโปรเจกต์ที่นับแล้ว ${PROJECT_MIN_RUNS} งานขึ้นไป)`, `## Per project (${TRUST_DAYS} days · fewest untouched jobs first · only projects with ${PROJECT_MIN_RUNS} or more jobs counted)`),
    ...rows.slice(0, PROJECT_LINES).map((r) => `- ${r.project ?? NO_PROJECT}: ${handedLine(r.handed)}`),
    ...(rest.length ? [`- ${tr(`อีก ${rest.length} โปรเจกต์`, `${rest.length} more ${rest.length === 1 ? "project" : "projects"}`)}: ${untouched(handed(rest.flatMap((r) => r.runs)))}`] : []),
    "",
  ];
}

function kindLines(days: Day[], from: string): string[] {
  const rows = groups(days, from, (r) => r.kind ?? null);
  if (!rows.length) return [];
  return [
    tr(`## ต่อชนิดงาน (${TRUST_DAYS} วัน · ไม่ต้องแตะอีกน้อยสุดก่อน · เฉพาะชนิดที่นับแล้ว ${PROJECT_MIN_RUNS} งานขึ้นไป)`, `## Per kind of job (${TRUST_DAYS} days · fewest untouched jobs first · only kinds with ${PROJECT_MIN_RUNS} or more jobs counted)`),
    ...rows.map((r) => `- ${r.key ?? NO_KIND}: ${handedLine(r.handed)}`),
    "",
  ];
}

type Item = { key: string; title: string; score: number };

function ruleLines(days: Day[], today: string, name: string): { lines: string[]; items: Item[] } {
  const mode = renderMode();
  const identity = readIdentity();
  const rules = identity.rules;
  const problems = identity.problems.filter((p) => p.startsWith("rules.json"));
  if (!mode && !rules.length && !problems.length) return { lines: [], items: [] };
  const ids = (rs: typeof rules) => `${rs.slice(0, RULE_IDS).map((r) => r.id).join(", ")}${rs.length > RULE_IDS ? tr(` และอีก ${rs.length - RULE_IDS}`, ` and ${rs.length - RULE_IDS} more`) : ""}`;
  const listed = (rs: typeof rules) => (rs.length ? `${rs.length} (${ids(rs)})` : "0");
  const stale = rules.filter((r) => (lastEvidence(r) ?? today) < shift(today, -STALE_RULE_DAYS));
  const undated = rules.filter((r) => lastEvidence(r) === null);
  const forModel = rules.filter((r) => r.about === "model");
  const change = modelChanges(days).findLast((c) => c.date >= shift(today, -BRIEF_VERDICT_DAYS));
  const retest = change ? forModel.filter((r) => (lastEvidence(r) ?? "") < change.date) : [];
  const size = mode ? `${mode.length.toLocaleString()} / ${MODE_MAX_CHARS.toLocaleString()} ${tr("ตัวอักษร", "characters")} (${Math.round((100 * mode.length) / MODE_MAX_CHARS)}%)` : null;
  return {
    lines: [
      tr("## กฎและขนาด mode", "## Rules and mode size"),
      ...(mode && size
        ? [
            `- ${tr(`${name}-mode ที่ทุก session โหลด`, `${name}-mode, loaded by every session`)}: ${size} · prose ${(mode.length - renderIdentity(identity).length).toLocaleString()} · ${tr("กฎ เส้นห้าม และระดับการทำแทน", "rules, red lines and how far to act")} ${renderIdentity(identity).length.toLocaleString()}`,
            ...(longestSections(mode, LONG_SECTIONS) ? [`- ${tr("หัวข้อยาวสุด", "longest sections")}: ${longestSections(mode, LONG_SECTIONS)}`] : []),
          ]
        : []),
      tr(`- กฎ ${rules.length} ข้อ · ไม่มีหลักฐานใหม่เกิน ${STALE_RULE_DAYS} วัน ${listed(stale)} · ยังไม่มีวันที่ยืนยัน ${listed(undated)}`, `- ${plural(rules.length, "rule")} · no new evidence for ${STALE_RULE_DAYS} days ${listed(stale)} · no date confirmed ${listed(undated)}`),
      `- ${tr("กฎที่มีไว้แก้นิสัยของ model", "rules kept for a habit of the model")}: ${listed(forModel)}${change && retest.length ? tr(` · model หลักเปลี่ยนเป็น ${change.model} ตั้งแต่ ${ddmm(change.date)} ควรลองใหม่ ${listed(retest)}`, ` · the main model changed to ${change.model} on ${ddmm(change.date)}, try again ${listed(retest)}`) : ""}`,
      ...(problems.length ? [tr(`- ⚠ อ่านกฎไม่ได้ จำนวนข้างบนจึงไม่ครบ: ${problems.join(" · ")}`, `- ⚠ some rules cannot be read, so the numbers above are not complete: ${problems.join(" · ")}`)] : []),
      "",
    ],
    items: [
      ...(mode && size && crowded(mode) ? [{ key: "audit:mode-size", title: tr(`${name}-mode ยาว ${size} เกิน ${100 * MODE_CROWDED_SHARE}% ของงบ: improve รอบถัดไปเพิ่มกฎได้เมื่อรวมหรือลบกฎเก่า`, `${name}-mode is ${size}, over ${100 * MODE_CROWDED_SHARE}% of its budget: the next improve can add a rule only by merging or deleting an old one`), score: 28 }] : []),
      ...(stale.length ? [{ key: "audit:stale-rules", title: tr(`กฎ ${stale.length} ข้อไม่มีหลักฐานใหม่เกิน ${STALE_RULE_DAYS} วัน (state/audit/) → พิมพ์ "improve" เพื่อยืนยันหรือลบ`, `${plural(stale.length, "rule")} with no new evidence for ${STALE_RULE_DAYS} days (state/audit/) → type "improve" to confirm or delete`), score: 25 }] : []),
      ...(change && retest.length ? [{ key: `audit:model-rules:${change.date}`, title: tr(`model หลักเปลี่ยนเป็น ${change.model} ตั้งแต่ ${ddmm(change.date)}: กฎแก้นิสัยของ model ${retest.length} ข้อควรลองใหม่ (state/audit/) → พิมพ์ "improve"`, `the main model changed to ${change.model} on ${ddmm(change.date)}: ${plural(retest.length, "rule")} for a habit of the model to try again (state/audit/) → type "improve"`), score: 28 }] : []),
    ],
  };
}

const tally = (w: ReturnType<typeof week>) => ({ handed: w.handed, sent: w.sent, prompts: w.prompts, corrections: w.corrections.length });

const trend = (hasPrev: boolean) => ({
  vs: (now: number, prev: number) => (!hasPrev ? "" : now === prev ? ` (${lastWeek(prev)} =)` : ` (${lastWeek(prev)} ${now < prev ? "↓" : "↑"})`),
  arrow: (now: number, prev: number) => (!hasPrev || now === prev ? "" : now < prev ? "↓" : "↑"),
});

export default defineCollector({
  title: tr("audit (7 วัน)", "audit (7 days)"),
  order: 90,
  everyMinutes: 360,
  timeoutSeconds: 120,
  inBrief: false,
  keep: "snapshot",
  preserve: [LEDGER_FILE],
  defaultOn: true,
  async run({ now, profile }) {
    const since = new Date(now.getTime() - WINDOW_DAYS * DAY);
    const before = new Date(now.getTime() - 2 * WINDOW_DAYS * DAY);
    const today = dateOf(now);
    const h = readHistory(TRANSCRIPTS);
    const stored = readLedger(LEDGER);
    const t = turns(since, now);
    const replied = h.seen.some((s) => s.at >= since);
    const commanded = h.commands.some((c) => c.at >= since);
    const blind =
      t.count >= CANARY_TURNS && !replied
        ? tr(`audit อ่านประวัติ session ไม่ได้: 7 วันมี worker ${t.count} turn แต่ไม่พบคำตอบของ ${profile.name} ในประวัติเลย รูปแบบไฟล์ของ Claude Code อาจเปลี่ยน (lib/decisions.ts)`, `the audit cannot read the session history: ${plural(t.count, "worker turn")} in 7 days, but no reply from ${profile.name} in the history. Claude Code may have changed its file format (lib/decisions.ts)`)
        : t.followups >= CANARY_TURNS && replied && !commanded
          ? tr(`audit ไม่พบคำสั่ง followup ในประวัติ session เลย ทั้งที่ 7 วันมี turn ต่อ ${t.followups} ครั้ง ตัวเลขตัดสินแทนจะเป็นศูนย์ รูปแบบไฟล์ของ Claude Code อาจเปลี่ยน (lib/decisions.ts)`, `the audit found no followup command in the session history, though 7 days had ${plural(t.followups, "follow-up turn")}. The count of decisions made for the owner will be zero. Claude Code may have changed its file format (lib/decisions.ts)`)
          : null;
    const readableSince = blind ? now : transcriptsKeptSince(now);
    const { runs, excluded, sentBack } = outcomes(h.commands, new Map(stored.flatMap((d) => d.runs).map((r) => [r.id, r])), readableSince);
    const dated = runs.map(({ startedAt, own, ...r }) => ({ ...r, date: dateOf(new Date(startedAt)) }));
    const w = week(h.exchanges, runs, since, now, t);
    const b = week(h.exchanges, runs, before, since, turns(before, since));
    const hasPrev = b.prompts > 0 || b.turns.count > 0;
    const { vs, arrow } = trend(hasPrev);
    const prior = (value: string | number) => (hasPrev ? ` (${lastWeek(value)})` : "");
    const gates = (m: Map<string, number>) => [...m.values()].reduce((a, n) => a + n, 0);
    const gateLine = [...t.gates.entries()].map(([g, n]) => `${g} ${n}`).join(" · ") || "-";
    const quotes = profile.sources.claudeCode;
    const merged = mergeDays(stored, buildDays(h, dated, quotes), readableSince, excluded);
    const days = quotes ? merged : withoutQuotes(merged);
    const trustFrom = shift(today, -TRUST_DAYS);
    const trusted = ACTIONS.flatMap((a) => {
      const asked = days.filter((d) => d.date >= trustFrom).flatMap((d) => d.recommended.filter((x) => x.action === a && x.reply !== "other"));
      const agreed = asked.filter((x) => x.reply === "agreed").length;
      return asked.length >= TRUST_MIN_ASKS && agreed >= TRUST_SHARE * asked.length ? [{ action: a, asked: asked.length, agreed }] : [];
    });
    const recent = overruled(days, trustFrom);
    const doubted = recent.filter((r) => r.corrected >= DOUBT_MIN_CORRECTED && r.corrected >= DOUBT_SHARE * r.made);
    const changes = changeLines(days, today);
    const kept = ruleLines(days, today, profile.name);
    const missSince = now.getTime() - MISS_DAYS * DAY;
    const sentRecent = sentBack.filter((m) => Date.parse(m.at) >= missSince);
    const relayed = (e: Exchange) => sentRecent.some((m) => Date.parse(m.at) >= +e.at && Date.parse(m.at) - +e.at <= RELAY_MINUTES * 60_000);
    const misses: Miss[] = [
      ...sentRecent,
      ...(quotes ? h.exchanges.filter((e) => +e.at >= missSince && isCorrection(e) && !relayed(e)).map((e): Miss => ({ key: `correction/${e.at.toISOString()}`, kind: "correction", at: e.at.toISOString(), project: null, said: clip(e.said, MISS_CHARS), context: clip(e.asked.slice(-CONTEXT_CHARS * 2), CONTEXT_CHARS) })) : []),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const index = [
      tr(`# ${profile.name} audit · ${WINDOW_DAYS} วันถึง ${now.toLocaleDateString("sv-SE")}`, `# ${profile.name} audit · ${WINDOW_DAYS} days to ${now.toLocaleDateString("sv-SE")}`),
      "",
      `${tr(`prompt ใน ${profile.name}`, `prompts in ${profile.name}`)} ${w.prompts}${prior(b.prompts)} · ${tr(`worker ${t.count} turn`, plural(t.count, "worker turn"))}${prior(b.turns.count)}`,
      `${tr("ตัวชี้วัดหลัก", "Main number")}: ${UNTOUCHED} ${untouched(w.handed)}${prior(untouched(b.handed))} · ${tr(`งานนับเมื่อจบมาแล้ว ${SETTLE_HOURS} ชม. หรือปิดแล้ว · ไม่นับ turn อนุมัติและ turn ตรวจที่ระบบสั่ง`, `a job counts once it ended ${SETTLE_HOURS} hours ago or is closed · approval turns and checks the engine asked for are left out`)}`,
      tr(`ที่เหลือ: เจ้าของส่งกลับไปแก้ของผิดอย่างน้อย ${w.handed.fixed}${vs(w.handed.fixed, b.handed.fixed)} · เพิ่มโจทย์หรือตอบคำถาม ${w.handed.more} · ปิดแบบทิ้งงาน ${w.handed.dropped}`, `The rest: sent back by the owner as wrong at least ${w.handed.fixed}${vs(w.handed.fixed, b.handed.fixed)} · more asked or a question answered ${w.handed.more} · closed and thrown away ${w.handed.dropped}`),
      tr(`งานที่ส่ง ${w.sent}: ในโปรเจกต์อื่น ${w.sent - w.own} · ของ ${profile.name} เอง ${w.own}`, `Jobs sent ${w.sent}: to other projects ${w.sent - w.own} · to ${profile.name} itself ${w.own}`),
      "",
      hasPrev ? tr("↓ = น้อยลงกว่าสัปดาห์ก่อน (ดีขึ้น) · ↑ = มากขึ้น", "↓ = less than last week (better) · ↑ = more") : tr("สัปดาห์ก่อนยังไม่มีข้อมูล ลูกศรจะขึ้นเมื่อมีครบ 2 สัปดาห์", "No data for last week yet. Arrows show once there are 2 weeks"),
      "",
      ...changes.lines,
      ...projectLines(days, trustFrom),
      ...kindLines(days, trustFrom),
      ...decisionLines(days, h.asks, since, before, recent),
      "",
      tr("## เข้มไป", "## Too careful"),
      tr(`- ${profile.name} ถามแล้วได้แค่ "ทำ/เอา/ลุย": ${w.goAheads.length} ครั้ง${vs(w.goAheads.length, b.goAheads.length)}`, `- ${profile.name} asked and only got a "go": ${plural(w.goAheads.length, "time")}${vs(w.goAheads.length, b.goAheads.length)}`),
      ...w.goAheads.slice(-QUOTES).map((e) => quote(e, `…${e.asked.slice(-80)}`)),
      `- ${tr("worker ติด gate", "gates workers stopped at")}: ${gateLine}${vs(gates(t.gates), gates(b.turns.gates))}`,
      `- ${tr("turn ที่ส่งไปเพื่ออนุมัติ", "turns sent only to approve")}: ${t.approvals}${vs(t.approvals, b.turns.approvals)}`,
      "",
      tr("## อ่อนไป", "## Too loose"),
      tr(`- เจ้าของแก้หรือตำหนิ: ${w.corrections.length} ครั้ง${vs(w.corrections.length, b.corrections.length)}`, `- corrected or criticised by the owner: ${plural(w.corrections.length, "time")}${vs(w.corrections.length, b.corrections.length)}`),
      ...w.corrections.slice(-QUOTES).map((e) => quote(e, e.said)),
      tr(`- ตามงาน (ถึงไหนแล้ว/นาน): ${w.chases.length} ครั้ง${vs(w.chases.length, b.chases.length)}`, `- chased ("where is it", "so slow"): ${plural(w.chases.length, "time")}${vs(w.chases.length, b.chases.length)}`),
      tr(`- worker ส่งงานโดยไม่กด UI หรือไม่ลอง input จนระบบสั่งตรวจเพิ่ม: ${t.clickChecks} turn${vs(t.clickChecks, b.turns.clickChecks)}`, `- workers handed over without clicking the UI or trying inputs, so the engine asked for a check: ${plural(t.clickChecks, "turn")}${vs(t.clickChecks, b.turns.clickChecks)}`),
      tr(`- report อ่านไม่ได้: ${t.unparsed} turn${vs(t.unparsed, b.turns.unparsed)}`, `- reports that cannot be read: ${plural(t.unparsed, "turn")}${vs(t.unparsed, b.turns.unparsed)}`),
      "",
      tr("## รีวิวของ worker", "## Reviews by workers"),
      ...reviewLines(t.review, b.turns.review),
      "",
      tr("## ผู้ตรวจอิสระ (observe)", "## Independent verifier (observe)"),
      ...verifierLines(h.commands, new Date(now.getTime() - WINDOW_DAYS * DAY), now),
      "",
      ...stepsReport(now),
      ...kept.lines,
    ].join("\n");
    const counted = (now: Exchange[], prev: Exchange[]) => `${now.length}${arrow(now.length, prev.length)}`;
    const [asked, corrected, chased] = [counted(w.goAheads, b.goAheads), counted(w.corrections, b.corrections), counted(w.chases, b.chases)];
    const flagged = w.goAheads.length >= FLAG_GO_AHEADS || w.corrections.length >= FLAG_CORRECTIONS;
    return {
      kind: "ok",
      files: {
        "index.md": index,
        "decisions.md": decisionLog(days),
        [LEDGER_FILE]: serialize(days),
        [MISSES_FILE]: `${JSON.stringify(misses, null, 1)}\n`,
        [DASHBOARD_FILE]: serializeDashboard(dashboard({ name: profile.name, now, week: tally(w), prev: hasPrev ? tally(b) : null, days })),
      },
      brief: "",
      items: [
        ...(flagged
          ? [{ key: "audit:week", project: profile.name, title: tr(`audit 7 วัน: ถามแล้วได้ "ทำ" ${asked} · ถูกแก้ ${corrected} · ตามงาน ${chased} (state/audit/) → พิมพ์ "improve"`, `audit, 7 days: asked and got a "go" ${asked} · corrected ${corrected} · chased ${chased} (state/audit/) → type "improve"`), score: 30 }]
          : []),
        ...(blind ? [{ key: "audit:blind", project: profile.name, title: blind, score: 40 }] : []),
        ...changes.worse.map((c) => ({ key: `audit:verdict:${c.key}`, project: profile.name, title: c.title, score: 30 })),
        ...doubted.map((d) => ({ key: `audit:doubt:${d.action}`, project: profile.name, title: tr(`${profile.name} ${ACTION_LABEL[d.action]} เอง ${d.made} ครั้งใน ${TRUST_DAYS} วัน เจ้าของสั่งแก้ทีหลัง ${d.corrected} ครั้ง → พิมพ์ "improve" เพื่อพิจารณาลดเป็นถามก่อน`, `${profile.name} chose to ${ACTION_LABEL[d.action]} on its own ${plural(d.made, "time")} in ${TRUST_DAYS} days and the owner corrected ${d.corrected} later → type "improve" to consider asking first`), score: 30 })),
        ...kept.items.map((i) => ({ ...i, project: profile.name })),
        ...trusted.map((t) => ({ key: `audit:trust:${t.action}`, project: profile.name, title: tr(`ถามก่อน${ACTION_LABEL[t.action]} ${t.asked} ครั้งใน ${TRUST_DAYS} วัน ตามที่แนะนำ ${t.agreed} → พิมพ์ "improve" เพื่อเลื่อนเป็นทำแล้วบอก`, `asked before it could ${ACTION_LABEL[t.action]} ${plural(t.asked, "time")} in ${TRUST_DAYS} days, recommendation taken ${t.agreed} → type "improve" to move it to "do it, then tell"`), score: 28 })),
      ],
    };
  },
});
