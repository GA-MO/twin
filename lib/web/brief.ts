import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { briefHead } from "../briefs.ts";
import { RUNS } from "../dispatch.ts";
import { type Label, labelOf } from "../labels.ts";
import { ADDED_BY_TWIN, APPROVED, endsAsCheck } from "../marks.ts";
import { HOME } from "../profile.ts";
import { redact } from "../transcript.ts";
import { blank, numbered } from "./jobs.ts";
import { toHtml } from "./markdown.ts";
import type { Brief, ReportRow, Spoken } from "./types.ts";

const LINE = /^\s*([^\s:][^:]{0,19}):\s*(.*)$/;
const SHOWN: [Label, string][] = [
  ["symptom", "What is wrong"],
  ["seen at", "Where it was seen"],
  ["users", "Who uses it"],
  ["flow", "Flow"],
  ["spec", "Spec"],
  ["question", "Question"],
  ["design", "Design to follow"],
  ["match", "Match what exists"],
  ["current", "Version in use"],
  ["style", "Style"],
  ["measure", "Measure"],
  ["from", "From"],
  ["to", "To"],
  ["done when", "Done when"],
  ["keep", "Must stay as it is"],
  ["never", "Must not"],
  ["lock", "Approve first"],
  ["before starting", "Before starting"],
  ["reference", "To read"],
  ["lands in", "Where it lands"],
  ["secret", "Secrets it may use"],
  ["kind", "Kind"],
  ["size", "Size"],
];
const LABELS = new Map<string, string>(SHOWN);
const ORDER = [...LABELS.keys()];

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
    .filter((part) => !endsAsCheck(part))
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
    if (found) key = labelOf(found[1]!) ?? found[1]!.trim();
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
  const given = linesOf(prompt).get("title");
  if (given) return redact(given);
  const isPlan = slug.startsWith("plan-");
  const own = slug.replace(/^plan-/, "");
  const short = own.startsWith(`${project}-`) ? own.slice(project.length + 1) : own;
  return isPlan ? `Plan: ${plainSlug(short).toLowerCase()}` : plainSlug(short);
}

const redactLine = (key: string, value: string) => (key === "secret" ? redact(value) : redact(`${key}: ${value}`).slice(key.length + 2));

export function readBrief(prompt: string): Pick<Brief, "goal" | "rows" | "more"> {
  const lines = linesOf(prompt);
  const rank = (key: string) => (ORDER.indexOf(key) + ORDER.length + 1) % (ORDER.length + 1);
  const rows = [...lines]
    .filter(([key, value]) => key !== "title" && key !== "goal" && !blank(value))
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, value]): ReportRow => ({ label: LABELS.get(key) ?? key, lines: redactLine(key, value).replaceAll(`${HOME}/`, "~/").split(/\s+·\s+/).map((l) => l.replace(/^"([^"]*)"$/, "$1")) }));
  const { said } = sentWords(prompt);
  const more = said.slice(briefHead(said).length).trim();
  return { goal: redact(lines.get("goal") ?? ""), rows, more: more ? toHtml(redact(more)) : "" };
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
