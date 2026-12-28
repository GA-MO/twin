import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type Lang, lang, tr } from "./lang.ts";
import { INTERVIEW_FILE, PROFILE_DIR } from "./profile.ts";

const LAYER_WORDS = {
  identity: { th: "ตัวตน", en: "Who they are" },
  tools: { th: "เครื่องมือ", en: "Tools" },
  work: { th: "งาน", en: "Work" },
  life: { th: "นอกงาน", en: "Outside work" },
  collab: { th: "ทำงานกับเขา", en: "Working with them" },
  decisions: { th: "การตัดสินใจ", en: "Decisions" },
} as const satisfies Record<string, Record<Lang, string>>;
export type Layer = keyof typeof LAYER_WORDS;
const LAYER_IDS = Object.keys(LAYER_WORDS) as [Layer, ...Layer[]];
const Layer = z.enum(LAYER_IDS);
export const layerName = (layer: Layer): string => LAYER_WORDS[layer][lang()];

const STARTER_TOPICS: Record<Lang, Record<Layer, string[]>> = {
  th: {
    identity: ["บทบาท", "ทีมและองค์กร", "วันปกติ", "ภาษาที่ใช้"],
    tools: ["เครื่องและ OS", "อีเมลและปฏิทิน", "แชท", "เอกสารและงาน", "AI ที่ใช้"],
    work: ["ประเภทงาน", "โปรเจกต์และลูกค้า", "งานประจำ", "คนที่ทำงานด้วย"],
    life: ["หาความรู้เรื่องอะไร", "งานอดิเรก", "อ่านหรือติดตามอะไร"],
    collab: ["ให้ guide หรือทำให้เลย", "ละเอียดแค่ไหน", "น้ำเสียง", "เมื่อไหร่ควรถาม"],
    decisions: ["เส้นห้าม", "เกณฑ์ที่ตัดสินเองได้", "ระดับการทำแทนต่อหมวด"],
  },
  en: {
    identity: ["role", "team and organisation", "a normal day", "languages"],
    tools: ["computers and OS", "mail and calendar", "chat", "documents and tasks", "AI they use"],
    work: ["kinds of work", "projects and customers", "routines", "people they work with"],
    life: ["what they are learning", "hobbies", "what they read or follow"],
    collab: ["guide them or just do it", "how detailed", "tone", "when to ask"],
    decisions: ["red lines", "what may be decided alone", "how far to act, per category"],
  },
};

const LEVEL_WORDS = {
  observe: { th: "ดูเงียบ ยังไม่เสนอ", en: "watch, suggest nothing yet" },
  ask: { th: "ถามก่อนทุกครั้ง", en: "ask every time" },
  draft: { th: "ร่างไว้ให้กดส่ง", en: "draft it, the owner sends" },
  tell: { th: "ทำแล้วบอก", en: "do it, then tell" },
  silent: { th: "ทำเงียบ", en: "do it silently" },
} as const satisfies Record<string, Record<Lang, string>>;
type LevelId = keyof typeof LEVEL_WORDS;
const LEVEL_IDS = Object.keys(LEVEL_WORDS) as [LevelId, ...LevelId[]];
const levelName = (level: LevelId): string => LEVEL_WORDS[level][lang()];

export const HEADINGS = {
  th: { redLines: "เส้นห้ามข้าม", autonomy: "ระดับการทำแทน", rules: "กฎ" },
  en: { redLines: "Never", autonomy: "How far to act", rules: "Rules" },
} as const satisfies Record<Lang, Record<string, string>>;
const Level = z.enum(LEVEL_IDS);

const Rule = z.object({
  id: z.string().min(1),
  layer: Layer,
  rule: z.string().min(1),
  why: z.string().min(1),
  source: z.string().min(1),
  quote: z.string().optional(),
  status: z.enum(["stated", "observed"]),
  confirmations: z.number().int().min(0).default(0),
  confirmed: z.iso.date().optional(),
  about: z.enum(["owner", "model"]).default("owner"),
  enforced_by: z.string().nullish(),
});
export type Rule = z.infer<typeof Rule>;
const Rules = z.object({ rules: z.array(Rule) });

export const STALE_RULE_DAYS = 60;
const DATED = /\d{4}-\d{2}-\d{2}/g;
export const lastEvidence = (rule: Rule): string | null => [...(rule.confirmed ? [rule.confirmed] : []), ...(rule.source.match(DATED) ?? [])].sort().at(-1) ?? null;

const RedLine = z.object({ id: z.string().min(1), never: z.string().min(1), why: z.string().min(1), source: z.string().min(1) });
const RedLines = z.object({ redLines: z.array(RedLine) });

const Category = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  level: Level,
  why: z.string().min(1),
  source: z.string().min(1),
  criteria: z.array(z.string()).default([]),
  ceiling: Level.optional(),
  ledger: z.object({ predicted: z.number().int().min(0), correct: z.number().int().min(0) }).default({ predicted: 0, correct: 0 }),
});
const Autonomy = z.object({ categories: z.array(Category) });

const SKIP_MARK = /\((?:skip(?:ped)?|ข้าม)\)$/i;
const SKIP_ANSWER = /^(?:\d+[.)]?\s*)?(?:skip(?:ped)?|ข้าม)$/i;

const CoverageRow = z.object({
  layer: Layer,
  topic: z.string().min(1),
  confidence: z.number().int().min(0).max(3),
  evidence: z.number().int().min(0),
  lastAsked: z.iso.date().nullable(),
  isSkipped: z.boolean(),
});
export type CoverageRow = z.infer<typeof CoverageRow>;

export const FILES = {
  rules: join(PROFILE_DIR, "rules.json"),
  redLines: join(PROFILE_DIR, "red-lines.json"),
  autonomy: join(PROFILE_DIR, "autonomy.json"),
  coverage: join(PROFILE_DIR, "coverage.md"),
};

export type Identity = {
  rules: Rule[];
  redLines: z.infer<typeof RedLine>[];
  autonomy: z.infer<typeof Category>[];
  coverage: CoverageRow[];
  problems: string[];
};

const LAYER_BY_LABEL = new Map<string, Layer>(LAYER_IDS.flatMap((id) => [[LAYER_WORDS[id].th, id], [LAYER_WORDS[id].en, id], [id, id]]));

const layerOf = (cell: string): Layer | undefined => LAYER_BY_LABEL.get(cell.replaceAll("*", "").trim());
const count = (cell: string) => (/^\d+$/.test(cell) ? Number(cell) : Number.NaN);

export function parseCoverage(text: string): { rows: CoverageRow[]; problems: string[] } {
  const rows: CoverageRow[] = [];
  const problems: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    if (!line.startsWith("|")) continue;
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c)) || /^(ชั้น|layer)$/i.test(cells[0] ?? "")) continue;
    const layer = cells.length === 5 ? layerOf(cells[0]!) : undefined;
    const row = CoverageRow.safeParse({
      layer,
      topic: cells[1]?.replace(SKIP_MARK, "").trimEnd(),
      confidence: count(cells[2] ?? ""),
      evidence: count(cells[3] ?? ""),
      lastAsked: cells[4] === "-" ? null : cells[4],
      isSkipped: SKIP_MARK.test(cells[1] ?? ""),
    });
    if (row.success) rows.push(row.data);
    else problems.push(tr(`coverage.md แถว "${line.slice(0, 60)}" อ่านไม่ได้: ต้องมี 5 ช่อง ชั้น | หัวข้อ | มั่นใจ 0-3 | หลักฐาน | ถามล่าสุด (YYYY-MM-DD หรือ -)`, `the coverage.md row "${line.slice(0, 60)}" cannot be read: it needs 5 cells, layer | topic | confidence 0-3 | evidence | last asked (YYYY-MM-DD or -)`));
  }
  return { rows, problems };
}

export function renderCoverage(rows: CoverageRow[]): string {
  return [
    tr("# รู้จักเจ้าของแค่ไหน", "# How well the owner is known"),
    "",
    tr("มั่นใจ: 0 ยังไม่รู้ · 1 เดา · 2 ได้ยินจากเจ้าของ · 3 ได้ยินและเห็นจากหลักฐานตรงกัน. หลักฐาน: จำนวนคำตอบหรือ quote ที่รองรับ. (ข้าม) หลังหัวข้อ: เจ้าของไม่อยากตอบ ไม่ถามอีกจนกว่าเจ้าของจะพูดถึงเอง.", "Confidence: 0 not known · 1 guessed · 2 heard from the owner · 3 heard, and evidence agrees. Evidence: how many answers or quotes support it. (skip) after a topic: the owner does not want to answer, not asked again until they bring it up."),
    "",
    tr("| ชั้น | หัวข้อ | มั่นใจ | หลักฐาน | ถามล่าสุด |", "| Layer | Topic | Confidence | Evidence | Last asked |"),
    "|---|---|---|---|---|",
    ...rows.map((r) => `| ${layerName(r.layer)} | ${r.topic}${r.isSkipped ? tr(" (ข้าม)", " (skip)") : ""} | ${r.confidence} | ${r.evidence} | ${r.lastAsked ?? "-"} |`),
    "",
  ].join("\n");
}

export const starterCoverage = () =>
  renderCoverage(LAYER_IDS.flatMap((layer) => STARTER_TOPICS[lang()][layer].map((topic) => ({ layer, topic, confidence: 0, evidence: 0, lastAsked: null, isSkipped: false }))));

export function skippedIn(interview: string): Set<string> {
  const isSkip = new Map<string, boolean>();
  for (const entry of interview.split(/^## /m).slice(1)) {
    const topic = entry.match(/^\d+\.[^:\n]*:[ \t]*(.+)/)?.[1]?.trim();
    const answer = entry.match(/^(?:ตอบ|Answer):[ \t]*(\S.*)$/m)?.[1]?.trim();
    if (topic) isSkip.set(topic, answer !== undefined && (SKIP_ANSWER.test(answer) || answer === entry.match(/(\d+)\)\s*(?:skip|ข้าม)/i)?.[1]));
  }
  return new Set([...isSkip].filter(([, is]) => is).map(([topic]) => topic));
}

function parseJson<T>(name: string, read: () => string, schema: z.ZodType<T>, problems: string[]): T | null {
  try {
    const r = schema.safeParse(JSON.parse(read()));
    if (r.success) return r.data;
    problems.push(`${name}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  } catch (e) {
    problems.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return null;
}

const readJson = <T>(file: string, schema: z.ZodType<T>, problems: string[]): T | null =>
  existsSync(file) ? parseJson(file.slice(PROFILE_DIR.length + 1), () => readFileSync(file, "utf8"), schema, problems) : null;

const SCHEMAS = { "rules.json": Rules, "red-lines.json": RedLines, "autonomy.json": Autonomy };

export function problemsIn(name: keyof typeof SCHEMAS, text: string): string[] {
  const problems: string[] = [];
  parseJson<unknown>(name, () => text, SCHEMAS[name], problems);
  return problems;
}

export function readIdentity(): Identity {
  const problems: string[] = [];
  const skipped = skippedIn(existsSync(INTERVIEW_FILE) ? readFileSync(INTERVIEW_FILE, "utf8") : "");
  const coverage = (() => {
    try {
      return existsSync(FILES.coverage) ? parseCoverage(readFileSync(FILES.coverage, "utf8")) : { rows: [], problems: [] };
    } catch (e) {
      return { rows: [], problems: [`coverage.md: ${e instanceof Error ? e.message : String(e)}`] };
    }
  })();
  return {
    rules: readJson(FILES.rules, Rules, problems)?.rules ?? [],
    redLines: readJson(FILES.redLines, RedLines, problems)?.redLines ?? [],
    autonomy: readJson(FILES.autonomy, Autonomy, problems)?.categories ?? [],
    coverage: coverage.rows.map((r) => (r.confidence === 0 && r.lastAsked !== null && skipped.has(r.topic) ? { ...r, isSkipped: true } : r)),
    problems: [...problems, ...coverage.problems],
  };
}

export const forbid = (r: Identity["redLines"][number]) => tr(`ห้าม${/^[A-Za-z0-9]/.test(r.never) ? " " : ""}${r.never}`, `Never: ${r.never}`);

export function renderIdentity(id: Identity): string {
  const out: string[] = [];
  const heading = HEADINGS[lang()];
  const levels = LEVEL_IDS.map(levelName).join(" → ");
  if (id.redLines.length) out.push(`## ${heading.redLines}`, "", ...id.redLines.map((r) => `- ${forbid(r)}`), "");
  if (id.autonomy.length)
    out.push(
      `## ${heading.autonomy}`,
      "",
      tr("| หมวด | ระดับ | เกณฑ์ |", "| Category | Level | Criteria |"),
      "|---|---|---|",
      ...id.autonomy.map((c) => `| ${c.name} | ${levelName(c.level)}${c.ceiling ? ` (${tr("สูงสุด", "at most")}: ${levelName(c.ceiling)})` : ""} | ${c.criteria.join("; ") || "-"} |`),
      "",
      tr(`ระดับ: ${levels}. หมวดที่ไม่อยู่ในตาราง: ถามก่อนทุกครั้ง. เลื่อนขึ้นเมื่อเจ้าของบอกเท่านั้น; ทำผิดเรื่องใหญ่ในหมวดไหน ลดหมวดนั้นลงหนึ่งระดับแล้วบอกเจ้าของ. เส้นห้ามชนะทุกระดับ.`, `Levels: ${levels}. A category not in the table: ask every time. A level goes up only when the owner says so; after a serious mistake in a category, take it down one level and tell the owner. A red line wins at every level.`),
      "",
    );
  if (id.rules.length) out.push(`## ${heading.rules}`, "", ...id.rules.map((r) => `- ${r.rule}${r.status === "observed" ? tr(" (เห็นจากหลักฐาน)", " (seen in evidence)") : ""}`), "");
  if (out.length) out.splice(2, 0, tr("เหตุผลและที่มาของแต่ละข้อ รวมทั้งหัวข้อถัดไป อยู่ใน ../red-lines.json, ../autonomy.json, ../rules.json (นับจาก Base directory) เปิดอ่านเมื่อไม่แน่ใจว่าข้อไหนใช้กับกรณีตรงหน้า", "Why each one holds and where it came from, for the next sections too, is in ../red-lines.json, ../autonomy.json, ../rules.json (from the Base directory): open them when unsure which one fits the case at hand"), "");
  if (id.problems.length) out.push(`⚠ ${tr("ไฟล์ตัวตนบางไฟล์อ่านไม่ได้ ให้แก้ก่อนเชื่อส่วนนั้น", "some identity files cannot be read; fix them before relying on that part")}: ${id.problems.join(" · ")}`);
  return out.join("\n").trim();
}

export function todaysQuestions(rows: CoverageRow[], today: string, perDay = 3): CoverageRow[] {
  const asked = rows.filter((r) => r.lastAsked === today).length;
  const wanted = rows.filter((r) => !r.isSkipped);
  const open = wanted.filter((r) => r.lastAsked !== today && r.confidence < 3);
  const depth = (layer: Layer) => {
    const inLayer = wanted.filter((r) => r.layer === layer);
    return inLayer.reduce((s, r) => s + r.confidence, 0) / Math.max(inLayer.length, 1);
  };
  const ranked = [...open].sort((a, b) => depth(a.layer) - depth(b.layer) || a.confidence - b.confidence || a.evidence - b.evidence);
  const picked: CoverageRow[] = [];
  for (const r of ranked) {
    if (picked.length >= perDay - asked) break;
    if (!picked.some((p) => p.layer === r.layer)) picked.push(r);
  }
  return picked;
}
