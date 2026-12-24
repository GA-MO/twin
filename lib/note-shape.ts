export type StepState = "done" | "open" | "cut";
export type NoteStep = { name: string; detail: string; state: StepState };
export type StoryLine = { date: string; what: string; by: string; commits: string[] };
export type NoteShape = { lead: string; steps: NoteStep[]; story: StoryLine[]; rest: string };

type Part = "steps" | "story";
type Line = { at: number; text: string; part: Part | null };

const LEAD_MAX = 240;
const HEADING = /^#{1,2}\s/;
const PART = /^##\s+(steps|story)\s*$/i;
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/;
const STEP = /^[-*]\s+\[([ xX])\]\s+(.+)$/;
const EVENT = /^[-*]\s+(\d{4}-\d{2}-\d{2})\s+(.+)$/;
const NOT_PROSE = /^(\s|[-*+>|#`~]|\d+[.)]\s|!\[|<|=+\s*$)/;
const COMMIT = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{7,40}$/;
const DOT = " · ";

const partOf = (heading: string): Part | null => {
  const name = heading.match(PART)?.[1]?.toLowerCase();
  return name === "steps" || name === "story" ? name : null;
};

export const isDate = (text: string): boolean => {
  const at = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
};

export function linesOf(body: string): Line[] {
  let part: Part | null = null;
  let fence: string | null = null;
  return body.split("\n").map((text, at) => {
    const mark = text.match(FENCE)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = null;
      return { at, text, part: null };
    }
    if (mark) {
      fence = mark;
      return { at, text, part: null };
    }
    if (HEADING.test(text)) part = partOf(text);
    return { at, text, part };
  });
}

export function stepOf(text: string): NoteStep | null {
  const m = text.match(STEP);
  if (!m) return null;
  const [first = "", ...more] = m[2]!.trim().split(DOT);
  const cut = first.match(/^~~(.+)~~$/)?.[1];
  return { name: cut ?? first, detail: more.join(DOT), state: cut ? "cut" : m[1] === " " ? "open" : "done" };
}

export function eventOf(text: string): StoryLine | null {
  const m = text.match(EVENT);
  if (!m || !isDate(m[1]!)) return null;
  const said = m[2]!.trim().split(DOT);
  const commits = said.length > 1 && said.at(-1)!.split(", ").every((c) => COMMIT.test(c)) ? said.pop()!.split(", ") : [];
  const by = said.length > 1 ? said.pop()! : "";
  return { date: m[1]!, what: said.join(DOT), by, commits };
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
  const steps = take("steps", stepOf);
  const story = take("story", eventOf).sort((a, b) => b.date.localeCompare(a.date));

  for (const [i, l] of lines.entries()) {
    if (l.part === null || !PART.test(l.text)) continue;
    const end = lines.findIndex((n, k) => k > i && HEADING.test(n.text));
    if (lines.slice(i + 1, end < 0 ? undefined : end).every((n) => taken.has(n.at) || !n.text.trim())) taken.add(l.at);
  }

  const first = lines.findIndex((l) => l.text.trim());
  let last = first;
  while (last >= 0 && lines[last + 1]?.text.trim()) last++;
  const opening = first < 0 ? [] : lines.slice(first, last + 1);
  const lead = opening.map((l) => l.text.trim()).join(" ");
  const isLead = opening.length > 0 && lead.length <= LEAD_MAX && opening.every((l) => !NOT_PROSE.test(l.text));
  if (isLead) for (const l of opening) taken.add(l.at);

  return { lead: isLead ? lead : "", steps, story, rest: lines.filter((l) => !taken.has(l.at)).map((l) => l.text).join("\n").trim() };
}
