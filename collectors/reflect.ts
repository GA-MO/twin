import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { defineCollector } from "../lib/collector.ts";
import { DECLINED_FILE, handledAt, type LADDER, MIN_GROUP, openFixes, Proposal, PROPOSALS_FILE, readStored, REFLECT_DIR, type ROUTES, settledKeys, type StoredProposal } from "../lib/fixes.ts";
import { readIdentity, type Rule } from "../lib/identity.ts";
import { dateOf, shift } from "../lib/ledger.ts";
import { type Change, isLesson, keptIn, LESSONS_FILE, LessonName, type Lessons, noteId, readLessons, readRemoved, REMOVED_FILE, UNTAGGED } from "../lib/lessons.ts";
import { tr } from "../lib/lang.ts";
import { clip, isFromChat, type Miss, MISS_DAYS, MISSES_FILE, ownerWords, readJsonl, readMisses, Tag, TAGS_FILE } from "../lib/misses.ts";
import { bodyOf, NOTES_DIR, readNotes } from "../lib/notes.ts";
import { claudeBin } from "../lib/os.ts";
import { ROOT } from "../lib/profile.ts";
import { type ImproveCommit, improveCommits } from "../lib/rounds.ts";
import { redact } from "../lib/transcript.ts";
import { VERIFIER_BLOCKS } from "../lib/verify.ts";
import { sentWords } from "../lib/web/brief.ts";

const MODEL = "sonnet";
const KEEP_DAYS = 730;
const COUNT_DAYS = 30;
const EFFECT_DAYS = 14;
const MAX_PROPOSALS = 5;
const SETTLE_DAYS = 2;
const DAY = 86_400_000;
const TITLES_SHOWN = 2;
const QUOTES = 3;
const QUOTE_CHARS = 140;
const SAMPLES = 3;
const NOTE_CHARS = 400;
const CHANGE_CHARS = 300;
const NAMING_MS = 240_000;
const LEVEL_LABEL: Record<(typeof LADDER)[number] | "unrated", string> = { unrated: tr("ยังไม่ระบุ (ร่างก่อนมีบันได)", "not set (drafted before the ladder)"), structure: tr("โครงสร้าง (ทำผิดไม่ได้)", "structure (the mistake cannot happen)"), check: tr("ตัวตรวจใน engine หรือ hook", "a check in the engine or a hook"), test: "test", verifier: tr("ผู้ตรวจอิสระตาม checklist", "the independent verifier, by checklist"), prose: tr("ข้อความ (ไม่มีอะไรบังคับ)", "prose (nothing enforces it)") };
const unenforced = (r: Rule | undefined) => {
  const by = r?.enforced_by?.trim() ?? "";
  return !by || /^(none|-|ไม่มี)$/i.test(by) || (/^verifier\b/i.test(by) && !VERIFIER_BLOCKS);
};
const ROUTE_LABEL: Record<(typeof ROUTES)[number], string> = { rule: "rules.json", mode: "mode prose", skill: "skill", contract: "worker contract", collector: "collector/brief", engine: "engine (lib, hook, test)", project: tr("CLAUDE.md ของโปรเจกต์", "the project's CLAUDE.md") };

const NONE = tr("- ไม่มี", "- none");

const Answer = z.object({
  tags: z.array(z.object({ key: z.string(), rule: z.string().nullable(), cause: z.string(), agentFault: z.boolean() })),
  proposals: z.array(Proposal),
});
const Named = z.object({
  names: z.array(LessonName),
  changes: z.array(z.object({ commit: z.string(), did: z.string(), causes: z.array(z.string()) })),
});
const Message = z.object({ at: z.string(), text: z.string() });
const ClaudeOut = z.object({ is_error: z.boolean(), structured_output: z.unknown() });

const OWNER_WRITES = tr("The owner writes Thai.", "The owner's language is the one their words below are written in.");
const TITLE_LINE = tr("one Thai line", "one line in the owner's language,");
const OWNERS_LANGUAGE = tr("Thai", "the owner's language");

function prompt(misses: Miss[], rules: Rule[], known: Map<string, Tag>, owner: string): string {
  const causes = [...new Set([...known.values()].map((t) => t.cause))];
  return `You review the mistakes of ${owner}'s AI agent so it can get better. Below are the times in the last two weeks the owner sent a delegated task back to be fixed (sent-back) or corrected the agent in chat (correction). ${OWNER_WRITES}

For every miss, return a tag:
- agentFault: true only when the agent could have avoided it: it broke one of the rules below, ignored the brief or the design it was given, guessed instead of checking, or handed over work it had not checked. false when the owner changed their mind, added new scope, or gave taste feedback the agent could not have known.
- rule: the id of the rule below that the agent broke, or null when no rule covers it.
- cause: a short English kebab-case label of the root cause, not the symptom. Reuse a label from this list when it fits: ${causes.join(", ") || "(none yet)"}.

Then propose changes, only for a root cause shared by ${MIN_GROUP} or more misses with agentFault true:
- title: ${TITLE_LINE} naming the mistake pattern.
- keys: the keys of the misses it covers.
- rule: the id of the rule to rewrite, or null for a new rule.
- route: where the fix belongs: rule (rules.json), mode (who the owner is, prose), skill (a skill step misled the agent), contract (how delegated workers must work and verify), collector (wrong data in the agent's brief), engine (a gate, brief format, hook or test in the engine), project (holds in one project only, goes to that project's CLAUDE.md).
- level: the highest rung of this ladder that can catch the pattern, tried in order: structure (change the engine or the brief format so the mistake cannot happen), check (a gate in the engine or a hook that fails when it happens, its message naming what to do instead), test (a test that fails on the mistake), verifier (an ask the brief must carry, which the independent verifier judges against evidence every run, for judgment calls a check cannot decide; it observes and does not block yet), prose (a rule or mode text; nothing fails when the agent skips it). Pick prose only for taste or judgment no check or verifier row can decide.
- check: for structure, check, test or verifier, what fails, where, and how to prove it fails on one of these misses as it happened; for prose, why no higher rung can catch it.
- change: in ${OWNERS_LANGUAGE}, the exact new or rewritten text, or for a non-rule route what to change. When a rule exists and keeps being broken, say why the current wording fails, and move it up the ladder rather than adding words: a rule whose enforced by is none and that is broken again is never fixed with more prose.
- plain: one short English sentence, at most 90 characters, that tells ${owner} what will be different for them after the change. Everyday words: no file, rule, tool or engine names.
Merge causes that one change would fix into one proposal, and return at most ${MAX_PROPOSALS}, the ones that cost the owner most first. Propose nothing rather than something weak. Never propose a change built on one miss.

## Rules
${rules.map((r) => `- ${r.id}: ${r.rule} (enforced by: ${r.enforced_by || "none"})`).join("\n") || "(none)"}

## Misses
${misses.map((m) => `- key: ${m.key}\n  kind: ${m.kind}${m.project ? ` · project: ${m.project}` : ""}\n  context: ${m.context || "-"}\n  owner said: ${m.said}${known.has(m.key) ? `\n  earlier tag: rule ${known.get(m.key)!.rule ?? "null"}, cause ${known.get(m.key)!.cause}` : ""}`).join("\n")}`;
}

type Unnamed = { id: string; said: string[] };

function namingPrompt(unnamed: Unnamed[], commits: ImproveCommit[], causes: { id: string; first: string }[], owner: string): string {
  return `${owner} has an AI agent that learns from being corrected. A page shows ${owner} each thing they taught it. Write for that page in plain everyday English that a person who does not code understands at a glance. Never name a person, client, project, file or tool, and never use the words agent, owner, brief, prototype or verification.

Return names: one entry per item under "To name", with its id copied exactly.
- mistake: what went wrong, past tense, at most 45 characters. Like "Said it was done before trying every part".
- short: the same in two to four words, at most 24 characters. Like "Called done too early".
- habit: what it does right once learned, as an instruction, at most 42 characters. Like "Try every part before saying done".
Each name must differ from the others and say what is particular to its item.

Return changes: one entry per item under "Changes", with its commit copied exactly.
- causes: the ids under "Mistakes" that this change was clearly made to prevent. Most changes prevent none of them: return an empty list unless the change plainly targets that very mistake.
- did: what the agent does differently since, one sentence of at most 80 characters, or an empty string when causes is empty.

## To name
${unnamed.map((u) => `- id: ${u.id}\n${u.said.map((s) => `  said: ${s}`).join("\n") || "  said: -"}`).join("\n") || "(none)"}

## Mistakes
${causes.map((c) => `- ${c.id} (first seen ${c.first})`).join("\n") || "(none)"}

## Changes
${commits.map((c) => `- commit: ${c.hash} (${dateOf(new Date(c.at))}): ${clip(c.what, CHANGE_CHARS)}`).join("\n") || "(none)"}`;
}

async function askClaude<T>(schema: z.ZodType<T>, text: string, withinMs?: number): Promise<T> {
  const { $schema: _, ...json } = z.toJSONSchema(schema);
  const cwd = join(tmpdir(), "twin-reflect");
  mkdirSync(cwd, { recursive: true });
  const claude = claudeBin();
  const args = ["-p", "--safe-mode", "--no-session-persistence", "--tools", "", "--model", MODEL, "--output-format", "json", "--json-schema", JSON.stringify(json)];
  const run = Bun.spawn([claude, ...args], { cwd, stdin: new Blob([text]), stdout: "pipe", stderr: "pipe", ...(withinMs ? { timeout: withinMs } : {}) });
  const [said, wrong, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
  if (run.signalCode) throw new Error(`claude -p ${run.signalCode}`);
  if (code !== 0) throw new Error(`claude -p exit ${code}: ${(wrong || said).trim().split("\n")[0]}`);
  const out = ClaudeOut.parse(JSON.parse(said));
  if (out.is_error) throw new Error(tr("claude -p ตอบ error", "claude -p answered with an error"));
  return schema.parse(out.structured_output);
}

function earlierWords(agent: string): (tag: Tag) => string {
  const history = new Map(readJsonl(join(ROOT, "state/history/messages.jsonl"), Message).map((m) => [m.at, m.text]));
  return ({ key, at }) => {
    if (isFromChat({ key })) return ownerWords({ kind: "correction", said: history.get(at) ?? "" }, agent);
    const prompt = join(ROOT, "runs", key, "prompt.md");
    return existsSync(prompt) ? ownerWords({ kind: "sent-back", said: sentWords(readFileSync(prompt, "utf8")).said }, agent) : "";
  };
}

const openFeedback = (): Unnamed[] =>
  readNotes().notes.flatMap((n) => (n.kind === "feedback" && n.status === "open" ? [{ id: noteId(n.file), said: [redact(n.title), clip(redact(bodyOf(readFileSync(join(NOTES_DIR, n.file), "utf8"))), NOTE_CHARS)] }] : []));

async function nameLessons(tags: Tag[], commits: ImproveCommit[], owner: string): Promise<{ lessons: Lessons; failed: string | null }> {
  const kept = readLessons();
  try {
    const byCause = Map.groupBy(tags.filter(isLesson), (t) => t.cause);
    const named = new Set(kept.names.map((n) => n.id));
    const all: Unnamed[] = [...[...byCause].map(([id, times]) => ({ id, said: times.flatMap((t) => (t.said ? [t.said] : [])).slice(-SAMPLES) })), ...openFeedback()];
    const unnamed = all.filter((u) => !named.has(u.id));
    const causes = [...byCause].map(([id, times]) => ({ id, first: dateOf(new Date(times.map((t) => t.at).sort()[0] ?? 0)) }));
    const judged = new Set(kept.changes.map((c) => c.commit));
    const oldest = causes.map((c) => c.first).sort()[0];
    const fresh = oldest ? commits.filter((c) => !judged.has(c.hash) && dateOf(new Date(c.at)) >= oldest) : [];
    const names = kept.names.filter((n) => all.some((u) => u.id === n.id));
    if (!unnamed.length && !fresh.length) return { lessons: { ...kept, names }, failed: null };
    const answer = await askClaude(Named, namingPrompt(unnamed, fresh, causes, owner), NAMING_MS);
    const wanted = new Set(unnamed.map((u) => u.id));
    const got = new Map(answer.names.filter((n) => wanted.has(n.id)).map((n) => [n.id, n]));
    const linked = new Map(answer.changes.map((c) => [c.commit, c]));
    const firstOf = new Map(causes.map((c) => [c.id, c.first]));
    const changes = fresh.map((c): Change => {
      const day = dateOf(new Date(c.at));
      const hit = linked.get(c.hash);
      const own = hit?.did.trim() ? hit.causes.filter((id) => (firstOf.get(id) ?? "9") <= day) : [];
      return { commit: c.hash, at: c.at, did: own.length ? (hit?.did.trim() ?? "") : "", causes: own };
    });
    return { lessons: { names: [...names, ...got.values()], changes: [...kept.changes, ...changes] }, failed: null };
  } catch (e) {
    return { lessons: kept, failed: e instanceof Error ? clip(e.message, QUOTE_CHARS) : "unknown" };
  }
}

type Effect = { rule: Rule; changed: string; before: number; after: number };

function effects(rules: Rule[], tags: Tag[], today: string): Effect[] {
  const first = tags[0] ? dateOf(new Date(tags[0].at)) : null;
  return rules.flatMap((rule) => {
    const changed = rule.confirmed;
    if (!changed || !first || first > shift(changed, -EFFECT_DAYS) || shift(changed, EFFECT_DAYS) > today) return [];
    const count = (from: string, to: string) => tags.filter((t) => t.agentFault && t.rule === rule.id && dateOf(new Date(t.at)) >= from && dateOf(new Date(t.at)) < to).length;
    const before = count(shift(changed, -EFFECT_DAYS), changed);
    const after = count(changed, shift(changed, EFFECT_DAYS));
    return after >= MIN_GROUP && after >= before ? [{ rule, changed, before, after }] : [];
  });
}

export default defineCollector({
  title: "reflect",
  order: 92,
  everyMinutes: 24 * 60,
  timeoutSeconds: 900,
  inBrief: false,
  keep: "snapshot",
  preserve: [TAGS_FILE, PROPOSALS_FILE, DECLINED_FILE, LESSONS_FILE, REMOVED_FILE],
  defaultOn: true,
  requires: ["claude"],
  async run({ now, profile }) {
    const source = join(ROOT, "state/audit", MISSES_FILE);
    if (!existsSync(source)) return { kind: "off", why: tr("ยังไม่มีข้อมูลจาก audit: bun twin.ts sync audit", "no data from the audit yet: bun twin.ts sync audit") };
    const misses = readMisses(source);
    const { rules } = readIdentity();
    const ids = new Set(rules.map((r) => r.id));
    const byRule = new Map(rules.map((r) => [r.id, r]));
    const today = dateOf(now);
    const horizon = shift(today, -KEEP_DAYS);
    const keys = new Set(misses.map((m) => m.key));
    const settled = now.getTime() - (MISS_DAYS - SETTLE_DAYS) * DAY;
    const stored = readJsonl(join(REFLECT_DIR, TAGS_FILE), Tag).filter((t) => dateOf(new Date(t.at)) >= horizon && (keys.has(t.key) || Date.parse(t.at) < settled));
    const known = new Map(stored.map((t) => [t.key, t]));
    const fresh = misses.filter((m) => !known.has(m.key));
    const last = readStored();
    const wasKept = keptIn(readRemoved());
    const answer = fresh.length || !last ? (misses.length ? await askClaude(Answer, prompt(misses.filter((m) => !known.has(m.key) || wasKept(known.get(m.key)!)), rules, known, profile.name)) : { tags: [], proposals: [] }) : null;
    const byKey = new Map(misses.map((m) => [m.key, m]));
    const answered = new Map((answer?.tags ?? []).map((t) => [t.key, t]));
    const added = answer
      ? fresh.map((m): Tag => {
          const t = answered.get(m.key);
          return { key: m.key, at: m.at, project: m.project, rule: t?.rule != null && ids.has(t.rule) ? t.rule : null, cause: t?.cause ?? UNTAGGED, agentFault: t?.agentFault ?? false, said: "" };
        })
      : [];
    const wordsBefore = stored.some((t) => !t.said) ? earlierWords(profile.name) : () => "";
    const wordsOf = (t: Tag) => {
      const miss = byKey.get(t.key);
      return miss ? ownerWords(miss, profile.name) : t.said || wordsBefore(t);
    };
    const mayQuote = (t: Tag) => profile.sources.claudeCode || !isFromChat(t);
    const tags = [...stored, ...added].map((t) => ({ ...t, said: mayQuote(t) ? wordsOf(t) : "" })).sort((a, b) => a.at.localeCompare(b.at));
    const tagged = new Map(tags.map((t) => [t.key, t]));
    const commits = improveCommits();
    const handled = handledAt(last, commits);
    const { lessons, failed: unnamed } = await nameLessons(tags, commits, profile.name);
    const drafts = answer ? answer.proposals.map((p) => ({ ...p, rule: p.rule !== null && ids.has(p.rule) ? p.rule : null })) : last!.proposals;
    const kept = tags.filter(keptIn(readRemoved()));
    const proposals = openFixes(drafts, { misses, tags: kept, handled, settled: settledKeys(commits) });
    const basedOn = answer ? misses.map((m) => m.key) : last!.basedOn;
    const failing = effects(rules, kept, today);
    const countFrom = shift(today, -COUNT_DAYS);
    const recent = kept.filter((t) => t.agentFault && dateOf(new Date(t.at)) >= countFrom);
    const perRule = [...Map.groupBy(recent, (t) => t.rule ?? `${tr("(ไม่มี rule)", "(no rule)")} ${t.cause}`).entries()].sort((a, b) => b[1].length - a[1].length);
    const faults = misses.filter((m) => tagged.get(m.key)?.agentFault).length;
    const of = (kind: Miss["kind"]) => misses.filter((m) => m.kind === kind).length;
    const show = (p: StoredProposal) => [
      `### ${p.title}`,
      `- ${tr(`${p.keys.length} ครั้ง · แก้ที่`, `${p.keys.length} times · fix in`)} ${ROUTE_LABEL[p.route]} · ${p.rule ? `rule ${p.rule}` : tr("rule ใหม่", "new rule")}`,
      `- ${tr("ระดับ", "level")}: ${LEVEL_LABEL[p.level]}${/^-?$/.test(p.check.trim()) ? "" : ` · ${p.check}`}`,
      `- ${tr("เสนอ", "proposal")}: ${p.change}`,
      ...p.keys.slice(-QUOTES).flatMap((k) => (byKey.has(k) ? [`  - ${byKey.get(k)!.project ?? profile.name} ${dateOf(new Date(byKey.get(k)!.at))} "${clip(byKey.get(k)!.said, QUOTE_CHARS)}"`] : [])),
      "",
    ];
    const named = `${proposals.slice(0, TITLES_SHOWN).map((p) => clip(p.title, 60)).join(" · ")}${proposals.length > TITLES_SHOWN ? " …" : ""}`;
    const index = [
      `# ${profile.name} reflect · ${today}`,
      "",
      tr(
        `${MISS_DAYS} วัน: พลาด ${misses.length} ครั้ง (ส่งกลับแก้ ${of("sent-back")} · ตำหนิในแชท ${of("correction")}) · ${profile.name} ผิดเอง ${faults} · จัดกลุ่มโดย claude -p ${MODEL}${answer ? "" : " (ไม่มีครั้งใหม่ ใช้ผลรอบก่อน)"}`,
        `${MISS_DAYS} days: ${misses.length} ${misses.length === 1 ? "miss" : "misses"} (sent back ${of("sent-back")} · corrected in chat ${of("correction")}) · ${profile.name}'s own fault ${faults} · grouped by claude -p ${MODEL}${answer ? "" : " (nothing new, the last result is used)"}`,
      ),
      ...(unnamed ? [tr(`ตั้งชื่อเรื่องให้หน้า Growth ไม่สำเร็จ จะลองใหม่รอบหน้า: ${unnamed}`, `naming the lessons for the Growth page failed, will try again next time: ${unnamed}`)] : []),
      "",
      tr("## ข้อเสนอ (ร่าง ยังไม่ได้แก้อะไร)", "## Proposals (drafts, nothing changed yet)"),
      ...(proposals.length ? proposals.flatMap(show) : [tr("- ยังไม่มีเรื่องที่พลาดซ้ำ 2 ครั้งขึ้นไป", "- no mistake made twice or more yet"), ""]),
      tr("## rule ที่แก้แล้วยังพลาด", "## Rules changed but still broken"),
      ...(failing.length ? failing.map((f) => tr(
        `- ${f.rule.id} (แก้หรือยืนยันล่าสุด ${f.changed}): ${EFFECT_DAYS} วันก่อน ${f.before} · ${EFFECT_DAYS} วันหลัง ${f.after} · ${unenforced(f.rule) ? "ย้ายขึ้นบันไดหรือถอด" : "ตัวบังคับยังรั่ว: แก้ตัวบังคับหรือถอด"}`,
        `- ${f.rule.id} (last changed or confirmed ${f.changed}): ${EFFECT_DAYS} days before ${f.before} · ${EFFECT_DAYS} days after ${f.after} · ${unenforced(f.rule) ? "move it up the ladder or drop it" : "what enforces it still leaks: fix that or drop the rule"}`,
      )) : [NONE]),
      "",
      tr(`## พลาดต่อ rule (${COUNT_DAYS} วัน)`, `## Misses per rule (${COUNT_DAYS} days)`),
      ...(perRule.length ? perRule.map(([rule, ts]) => `- ${rule}: ${ts.length}${byRule.has(rule) && unenforced(byRule.get(rule)) && ts.length >= MIN_GROUP ? tr(" · ไม่มีอะไรบังคับ: ย้ายขึ้นบันได ไม่ใช่เพิ่มคำ", " · nothing enforces it: move it up the ladder, do not add words") : ""}`) : [NONE]),
    ].join("\n");
    return {
      kind: "ok",
      files: {
        "index.md": `${index}\n`,
        [TAGS_FILE]: tags.map((t) => JSON.stringify(t)).join("\n") + (tags.length ? "\n" : ""),
        [LESSONS_FILE]: `${JSON.stringify(lessons, null, 1)}\n`,
        [PROPOSALS_FILE]: `${JSON.stringify({ at: answer || !last ? now.toISOString() : last.at, handled, basedOn, proposals: drafts }, null, 1)}\n`,
      },
      brief: "",
      items: [
        ...(proposals.length ? [{ key: `reflect:proposals:${basedOn.at(-1) ?? ""}`, project: profile.name, title: tr(`${profile.name} เจอเรื่องที่พลาดซ้ำ ${proposals.length} เรื่อง ร่างวิธีแก้ไว้แล้ว: ${named} (state/reflect/) → พิมพ์ "improve"`, `${profile.name} found ${proposals.length} repeated ${proposals.length === 1 ? "mistake" : "mistakes"} and drafted ${proposals.length === 1 ? "a fix" : "fixes"}: ${named} (state/reflect/) → type "improve"`), score: 34 }] : []),
        ...failing.map((f) => ({ key: `reflect:failing:${f.rule.id}:${f.changed}`, project: profile.name, title: tr(`rule ${f.rule.id} แก้หรือยืนยันล่าสุด ${f.changed} แล้วยังพลาด ${f.after} ครั้ง (ก่อนแก้ ${f.before}) → พิมพ์ "improve" เพื่อ${unenforced(f.rule) ? "ย้ายขึ้นบันไดหรือถอด" : "แก้ตัวบังคับหรือถอด"}`, `rule ${f.rule.id} was last changed or confirmed ${f.changed} and was still broken ${f.after} times (${f.before} before) → type "improve" to ${unenforced(f.rule) ? "move it up the ladder or drop it" : "fix what enforces it or drop it"}`), score: 30 })),
      ],
    };
  },
});
