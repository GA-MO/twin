export type StepState = "done" | "open" | "cut";
export type NoteStep = { name: string; detail: string; state: StepState; line: string };
export type StepCount = { done: number; all: number };
export type StageMark = { kind: "on" | "checked"; stage: string };
export type StoryLine = { date: string; what: string; by: string; mark: StageMark | null; commits: string[] };
export type NoteOption = { name: string; detail: string; picture: string | null; state: StepState };
export type NoteShape = { lead: string; diagram: string; options: NoteOption[]; steps: NoteStep[]; story: StoryLine[]; rest: string };

const PARTS = ["options", "steps", "story"] as const;
type Part = (typeof PARTS)[number];
type Line = { at: number; text: string; part: Part | null; fence: "open" | "in" | "close" | null };

const LEAD_MAX = 240;
const HEADING = /^#{1,2}\s/;
const PART = /^##\s+(options|steps|story)\s*$/i;
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})\s*$/;
const STEP = /^[-*]\s+\[([ xX])\]\s+(.+)$/;
const EVENT = /^[-*]\s+(\d{4}-\d{2}-\d{2})\s+(.+)$/;
const NOT_PROSE = /^(\s|[-*+>|#`~]|\d+[.)]\s|!\[|<|=+\s*$)/;
const COMMIT = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{7,40}$/;
const MARK = /^(on|checked) (\S.*)$/;
const PICTURE = /\.(png|jpe?g|webp|gif|avif|svg|mp4|mov|webm)$/i;
const DOT = " · ";

const partOf = (heading: string): Part | null => {
  const name = heading.match(PART)?.[1]?.toLowerCase();
  return PARTS.find((p) => p === name) ?? null;
};

export const isDate = (text: string): boolean => {
  const at = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
};

export function linesOf(body: string): Line[] {
  let part: Part | null = null;
  let fence: string | null = null;
  return body.split("\n").map((text, at) => {
    if (fence) {
      const isClose = text.match(FENCE_END)?.[1]?.startsWith(fence) ?? false;
      if (isClose) fence = null;
      return { at, text, part: null, fence: isClose ? "close" : "in" };
    }
    const mark = text.match(FENCE)?.[1];
    if (mark) {
      fence = mark;
      return { at, text, part: null, fence: "open" };
    }
    if (HEADING.test(text)) part = partOf(text);
    return { at, text, part, fence: null };
  });
}

export function diagramsIn(lines: Line[]): Line[][] {
  return lines.flatMap((l, i) => {
    if (l.fence !== "open" || !/^ {0,3}(?:`{3,}|~{3,})\s*mermaid(?:\s|$)/.test(l.text)) return [];
    const end = lines.findIndex((n, k) => k > i && n.fence === "close");
    return end < 0 ? [] : [lines.slice(i, end + 1)];
  });
}

export function stepOf(text: string): NoteStep | null {
  const m = text.match(STEP);
  if (!m) return null;
  const [first = "", ...more] = m[2]!.trim().split(DOT);
  const cut = first.match(/^~~(.+)~~$/)?.[1];
  return { name: cut ?? first, detail: more.join(DOT), state: cut ? "cut" : m[1] === " " ? "open" : "done", line: text };
}

export function countOf(steps: NoteStep[]): StepCount | null {
  const kept = steps.filter((s) => s.state !== "cut");
  return kept.length ? { done: kept.filter((s) => s.state === "done").length, all: kept.length } : null;
}

export function optionOf(text: string): NoteOption | null {
  const step = stepOf(text);
  if (!step) return null;
  const said = step.detail.split(DOT);
  const picture = PICTURE.test(said.at(-1)!) ? said.pop()! : null;
  return { name: step.name, detail: said.join(DOT), picture, state: step.state };
}

export function ownName(named: string, note: string): string {
  const stem = note.replace(/\.md$/, "");
  const path = (() => {
    try {
      return decodeURI(named);
    } catch {
      return named;
    }
  })().replace(/^(\.\/)?(notes\/)?/, "");
  return path.startsWith(`${stem}/`) ? path.slice(stem.length + 1) : path;
}

export function flipStep(text: string, at: number, line: string): string | null {
  const lines = linesOf(text);
  const steps = lines.filter((l) => l.part === "steps" && stepOf(l.text) !== null);
  const same = steps.filter((l) => l.text === line);
  const found = steps[at]?.text === line ? steps[at] : same.length === 1 ? same[0] : undefined;
  if (!found || stepOf(found.text)?.state === "cut") return null;
  return lines.map((l) => (l === found ? flipped(l.text) : l.text)).join("\n");
}

const flipped = (line: string): string => line.replace(/\[([ xX])\]/, (_, mark: string) => (mark === " " ? "[x]" : "[ ]"));

export const flippedLine = (line: string): string => flipped(line);
export const flippedStep = (step: NoteStep): NoteStep => ({ ...step, state: step.state === "open" ? "done" : "open", line: flipped(step.line) });

export function eventOf(text: string): StoryLine | null {
  const m = text.match(EVENT);
  if (!m || !isDate(m[1]!)) return null;
  const said = m[2]!.trim().split(DOT);
  const commits = said.length > 1 && said.at(-1)!.split(", ").every((c) => COMMIT.test(c)) ? said.pop()!.split(", ") : [];
  const [, kind, stage = ""] = (said.length > 1 && said.at(-1)!.match(MARK)) || [];
  const mark = kind === "on" || kind === "checked" ? { kind, stage } as const : null;
  if (mark) said.pop();
  const by = said.length > 1 ? said.pop()! : "";
  return { date: m[1]!, what: said.join(DOT), by, mark, commits };
}

export function readShape(body: string): NoteShape {
  const lines = linesOf(body);
  const taken = new Set<number>();
  const take = <T>(part: Part, read: (text: string) => T | null): T[] =>
    lines.flatMap((l) => {
      const found = l.part === part ? read(l.text) : null;
      if (found === null) return [];
      taken.add(l.at);
      return [found];
    });
  const options = take("options", optionOf);
  const steps = take("steps", stepOf);
  const story = take("story", eventOf).sort((a, b) => b.date.localeCompare(a.date));

  for (const [i, l] of lines.entries()) {
    if (l.part === null || !PART.test(l.text)) continue;
    const end = lines.findIndex((n, k) => k > i && HEADING.test(n.text));
    if (lines.slice(i + 1, end < 0 ? undefined : end).every((n) => taken.has(n.at) || !n.text.trim())) taken.add(l.at);
  }

  const heading = lines.findIndex((l) => l.part !== null || (l.fence === null && /^#{1,6}\s/.test(l.text)));
  const block = diagramsIn(lines).find(([start]) => heading < 0 || start!.at < heading) ?? [];

  const first = lines.findIndex((l) => l.text.trim());
  let last = first;
  while (last >= 0 && lines[last + 1]?.text.trim()) last++;
  const opening = first < 0 ? [] : lines.slice(first, last + 1);
  const lead = opening.map((l) => l.text.trim()).join(" ");
  const isLead = opening.length > 0 && lead.length <= LEAD_MAX && opening.every((l) => !NOT_PROSE.test(l.text));
  if (isLead) for (const l of opening) taken.add(l.at);

  for (const l of block) taken.add(l.at);

  return { lead: isLead ? lead : "", diagram: block.map((l) => l.text).join("\n"), options, steps, story, rest: lines.filter((l) => !taken.has(l.at)).map((l) => l.text).join("\n").trim() };
}
