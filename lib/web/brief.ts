import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ASK_LIST_HEAD } from "../briefs.ts";
import { RUNS } from "../dispatch.ts";
import { HOME } from "../profile.ts";
import { redact } from "../transcript.ts";
import { blank, briefHead, numbered } from "./jobs.ts";
import { toHtml } from "./markdown.ts";
import type { Brief, ReportRow, Spoken } from "./types.ts";

const APPROVED = /^อนุมัติแล้ว: ([^\n(]+?) \(เฉพาะ turn นี้\)\n?/;
const ADDED_BY_TWIN = [ASK_LIST_HEAD, "Lock first. ", "Secrets are already in the environment as ", "งานชนิด "].map((head) => `\n\n${head}`);

const CHECK_ENDS = "\nแล้วรายงานใหม่";

const LINE = /^\s*([^\s:][^:]{0,19}):\s*(.*)$/;
const TITLE = "title";
const GOAL = "เป้าหมาย";
const SECRET_NAMES = "secret";
const LABELS: Record<string, string> = {
  อาการ: "What is wrong",
  ทำซ้ำที่: "Where it was seen",
  คนใช้: "Who uses it",
  flow: "Flow",
  spec: "Spec",
  คำถาม: "Question",
  แบบ: "Design to follow",
  ต้นแบบ: "Match what exists",
  ของเดิม: "Version in use",
  แนว: "Style",
  วัด: "Measure",
  จาก: "From",
  ไป: "To",
  เสร็จเมื่อ: "Done when",
  คงไว้: "Must stay as it is",
  ห้าม: "Must not",
  ล็อก: "Approve first",
  ก่อนเริ่ม: "Before starting",
  อ้างอิง: "To read",
  ลงที่: "Where it lands",
  secret: "Secrets it may use",
  ชนิด: "Kind",
  ขนาด: "Size",
};
const ORDER = Object.keys(LABELS);

export type Turn = { n: number; sentAt: number; prompt: string; isCheck: boolean };

export function sentWords(prompt: string): { gates: string[]; said: string } {
  const gates = prompt.match(APPROVED)?.[1]?.split(", ") ?? [];
  const body = `\n\n${prompt.replace(APPROVED, "")}`;
  const end = Math.min(body.length, ...ADDED_BY_TWIN.map((head) => body.indexOf(head)).filter((at) => at >= 0));
  return { gates, said: body.slice(0, end).trim() };
}

export function spoken(text: string): Spoken {
  const plain = redact(text).replace(/[*`]+/g, "").trim();
  if (plain.includes("\n")) return { text: plain, list: [] };
  const { intro, items } = numbered(plain);
  return { text: intro, list: items };
}

export const withoutChecks = (prompt: string) =>
  prompt
    .split("\n\n")
    .filter((part) => !part.trimEnd().endsWith(CHECK_ENDS))
    .join("\n\n");

export function turnsOf(run: string): Turn[] {
  const dir = join(RUNS, run);
  return readdirSync(dir)
    .flatMap((name): Turn[] => {
      const file = join(dir, name, "prompt.md");
      const n = Number(name.match(/^turn-(\d+)$/)?.[1]);
      if (!n || !existsSync(file)) return [];
      const has = (mark: string) => existsSync(join(dir, name, mark));
      const sent = readFileSync(file, "utf8");
      const hasCheck = has("check") || has("click-check");
      const isCheck = hasCheck && !has("touch") && !APPROVED.test(sent);
      return [{ n, sentAt: statSync(file).mtimeMs, prompt: hasCheck && !isCheck ? withoutChecks(sent) : sent, isCheck }];
    })
    .sort((a, b) => a.n - b.n);
}

function linesOf(prompt: string): Map<string, string> {
  const lines = new Map<string, string>();
  let key = "";
  for (const line of briefHead(prompt).split("\n")) {
    const found = line.match(LINE);
    if (found) key = found[1]!.trim();
    const text = found ? found[2]! : line.trim();
    if (key && text) lines.set(key, [lines.get(key), text].filter(Boolean).join("\n"));
  }
  return lines;
}

export function plainSlug(slug: string): string {
  const words = slug.replace(/(?<!\d)-|-(?!\d)/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function titleOf(prompt: string, { slug, project }: { slug: string; project: string }): string {
  const given = linesOf(prompt).get(TITLE);
  if (given) return redact(given);
  const isPlan = slug.startsWith("plan-");
  const own = slug.replace(/^plan-/, "");
  const short = own.startsWith(`${project}-`) ? own.slice(project.length + 1) : own;
  return isPlan ? `Plan: ${plainSlug(short).toLowerCase()}` : plainSlug(short);
}

const redactLine = (key: string, value: string) => (key === SECRET_NAMES ? redact(value) : redact(`${key}: ${value}`).slice(key.length + 2));

export function readBrief(prompt: string): Pick<Brief, "goal" | "rows" | "more"> {
  const lines = linesOf(prompt);
  const rank = (key: string) => (ORDER.indexOf(key) + ORDER.length + 1) % (ORDER.length + 1);
  const rows = [...lines]
    .filter(([key, value]) => key !== TITLE && key !== GOAL && !blank(value))
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, value]): ReportRow => ({ label: LABELS[key] ?? key, lines: redactLine(key, value).replaceAll(`${HOME}/`, "~/").split(/\s+·\s+/).map((l) => l.replace(/^"([^"]*)"$/, "$1")) }));
  const { said } = sentWords(prompt);
  const more = said.slice(briefHead(said).length).trim();
  return { goal: redact(lines.get(GOAL) ?? ""), rows, more: more ? toHtml(redact(more)) : "" };
}

export function briefOf(run: string): Brief | null {
  const [first, ...later] = turnsOf(run);
  if (!first) return null;
  const then = later.flatMap((t) => {
    if (t.isCheck) return [];
    const { gates, said } = sentWords(t.prompt);
    return [{ at: t.sentAt, gates, said: said ? spoken(said) : null }];
  });
  return { ...readBrief(first.prompt), then: then.reverse() };
}
