import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { z } from "zod";
import { DESIGN_KINDS, type Method } from "./contract.ts";
import { type Label, labelIn, labelOf, sizeIn, sizeOf, SIZES } from "./labels.ts";
import { type Lang, langOf } from "./lang.ts";
import { ASK_LIST_HEAD, KIND_HEAD } from "./marks.ts";
import { inside } from "./paths.ts";
import { ROOT } from "./profile.ts";
import { SECRET_NAME, secretEnv } from "./secrets.ts";
import { PLAYBOOK_NAMED } from "./steps.ts";

const CORE = ["kind", "size", "goal", "reference", "never", "done when", "lands in"] as const satisfies Label[];

const TITLE_MAX = 60;

type KindSpec = { what: string; lines: Label[]; done: string; playbook: string | null; note: string };

export const KINDS = {
  bug: {
    what: "something that worked, or should work, is broken",
    lines: ["symptom", "seen at", "keep"],
    done: "following the steps in `symptom` gives the right result, and what `keep` names still works",
    playbook: "bug-fix",
    note: "`symptom` is the repro; `seen at` is where the owner saw it (the environment, and for a page Chrome through Baton): reproduce it there before the fix and check the fix there after; `keep` is what the fix must not break.",
  },
  ui: {
    what: "a small fix from a ticket or feedback (text, colour, position, size) on a page that exists",
    lines: ["users", "design", "match", "keep"],
    done: "the spot looks as `design` asks, the same as that spot on neighbouring pages, and nothing outside it changed",
    playbook: "feature",
    note: "`design` is the ticket's ask: match how the same element already looks elsewhere in the product, and change nothing outside it.",
  },
  "ui-figma": {
    what: "build from a Figma or a design the client drew",
    lines: ["users", "design", "keep"],
    done: "a screenshot of the real page overlays the frame in `design` at every width it has, and everything changed gives the right result when clicked",
    playbook: "feature",
    note: "`design` is the Figma frame: export it at each width it has and overlay your screenshot on it until they match. A zero-diff pixel loop is not the bar; a design render never meets it. Never change the drawn layout; taste decides only what the frame leaves out (states, motion, sizes it has no frame for).",
  },
  "ui-redo": {
    what: "rework the UX/UI of a page that exists so it is easier to use, on its own CI and design system",
    lines: ["users", "design", "current", "match", "keep"],
    done: "every part matches `design` with the project's components and tokens, is easier to use than `current`, and the API and payload are the same",
    playbook: "feature",
    note: "`design` is the approved mock; `current` is the version in use (an environment URL or a branch). Build from the project's own components and tokens, keep everything `current` could do, and send the same requests it sent. The design reviewer also sets `current` beside each row: a part that reads worse than `current` is differs even when it matches `design`.",
  },
  "ui-vibe": {
    what: "UI of the owner's own project with no design, by the owner's taste",
    lines: ["users", "style", "match"],
    done: "every page changed looks premium, not AI-made, reads at a glance at 375 / 768 / 1280, and everything changed gives the right result when clicked",
    playbook: "feature",
    note: "`style` names the references the owner likes (sites, stills they picked). There is no frame to match: judge by the mode's UI taste against `style`, and put the 375 / 768 / 1280 screenshot paths in verified.",
  },
  feature: {
    what: "something new people can do",
    lines: ["users", "flow", "match", "keep"],
    done: "the whole flow walked from start to end as a user, the empty, error and long-text cases included",
    playbook: "feature",
    note: "",
  },
  design: {
    what: "find a design or direction that is not settled yet",
    lines: ["users", "design"],
    done: "stills or sketches for the owner to pick from, nothing real built yet",
    playbook: "prototype",
    note: "Keep prototypes in .twin-scratch/. Do not wait for the owner to pick a direction: put every variant's still (absolute path) in the report and stop there.",
  },
  build: {
    what: "build from a settled spec (web pages, a template, many pages of docs)",
    lines: ["users", "spec", "keep"],
    done: "every page built: its content is complete per `spec`, its main buttons go to the right place, no text overflows",
    playbook: "feature",
    note: "`spec` is settled; do not reopen design decisions in it.",
  },
  plan: {
    what: "plan or research, no code changed yet",
    lines: ["question"],
    done: "the plan file at the path in `reference` answers every `question`, with evidence",
    playbook: "investigation",
    note: "Writing and committing the plan file named in `reference` is the one write this kind makes; push the branch like any other turn.",
  },
  release: {
    what: "merge, ship to uat/sit, cut a version",
    lines: ["from", "to"],
    done: "the pipeline of `to` is green, and the real page on that environment was opened and works",
    playbook: null,
    note: "The project's CLAUDE.md names the steps from `from` to `to`. Size large here means checking what the release could break and one reviewer on the release diff.",
  },
  deps: {
    what: "upgrade a dependency or close an advisory",
    lines: ["keep"],
    done: "audit numbers before and after, the build passes, and the main flows in `keep` still work",
    playbook: "refactoring",
    note: "Behavior must not change; `keep` names the flows to prove it on.",
  },
  ci: {
    what: "a test or CI fails while the product itself works",
    lines: ["symptom"],
    done: "the failed job passes on CI's own environment and browser, more than once",
    playbook: "bug-fix",
    note: "Reproduce in CI's own environment and browser. If the cause is a real product bug, fix that and say so.",
  },
  feel: {
    what: "a feel the agent cannot measure directly (motion, film, brand marketing, hardware, smoothness)",
    lines: ["symptom", "measure"],
    done: "what `measure` names meets its bar, then report needs-input so the owner tries it once, with what was measured",
    playbook: "bug-fix",
    note: "`measure` names what to record, so the user tries once. Motion and film: record each motion (hover, open, close, scroll, every scene) and check the recording frame by frame for jank, missing motion and timing; put each recording's path in verified.",
  },
} as const satisfies Record<string, KindSpec>;

export const briefHead = (prompt: string): string => prompt.trimStart().split(/\n\s*\n/)[0] ?? "";

export const noteOf = (prompt: string): string | null => briefHead(prompt).match(/\bnotes\/([^\s/,)]+\.md)\b/)?.[1] ?? null;

export type Kind = keyof typeof KINDS;

export const isUiKind = (kind: string | undefined) => kind !== undefined && (kind.startsWith("ui") || kind === "design" || kind === "feel");

const SCREENLESS: readonly string[] = ["deps", "ci", "plan", "release"];
export const mayTouchScreen = (kind: string) => !SCREENLESS.includes(kind);

const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);
export const checksDesign = (kind: string | undefined) => DESIGN_KINDS.some((k) => k === kind);

const RESERVED_ENV = /^(PATH|HOME|USER|SHELL|TMPDIR|PWD|LANG|TERM|USERPROFILE|NODE_OPTIONS|TWIN_PORT|(LD|DYLD|BUN|CLAUDE|ANTHROPIC|GIT)_.*)$/;

export function secretNames(list: string): string[] {
  const names = [...new Set(list.split(/[\s,]+/).filter(Boolean))];
  const bad = names.find((n) => !SECRET_NAME.test(n));
  if (bad) throw new Error(`a secret must be a name set with bun twin.ts secret <name> (a-z0-9-): ${bad}`);
  const reserved = names.find((n) => RESERVED_ENV.test(secretEnv(n)));
  if (reserved) throw new Error(`secret ${reserved} would replace the system variable ${secretEnv(reserved)}: give it another name`);
  return names;
}

export const secretsNote = (names: string[], agent: string) =>
  `Secrets are already in the environment as ${names.map(secretEnv).join(", ")}, read from the OS secret store by ${agent} at turn start: use them from the environment, never print, log or write them to a file, and do not try to read the secret store yourself.`;

const ASK_LINES = [
  ["done when", "d"],
  ["symptom", "s"],
  ["seen at", "r"],
  ["keep", "k"],
  ["match", "c"],
  ["design", "m"],
] as const satisfies [Label, string][];
const ASK_ID = /^[dsrkcml]\d+$/;

export const Ask = z.object({ id: z.string().regex(ASK_ID), from: z.string().min(1), text: z.string().min(1) });
export type Ask = z.infer<typeof Ask>;
export const namesDesign = (ask: Pick<Ask, "id">) => /^[ml]/.test(ask.id);

type Lines = { lang: Lang; value: (label: Label) => string };

function briefLines(task: string): Lines {
  const all = task.split("\n").map((l) => l.trim());
  const blank = all.findIndex((l) => l === "");
  const values = new Map<Label, string>();
  let lang: Lang = "en";
  for (const line of blank < 0 ? all : all.slice(0, blank)) {
    const at = line.indexOf(":");
    const label = at < 0 ? null : labelOf(line.slice(0, at));
    if (!label || values.has(label)) continue;
    values.set(label, line.slice(at + 1).trim());
    if (langOf(line.slice(0, at)) === "th") lang = "th";
  }
  return { lang, value: (label) => values.get(label) ?? "" };
}

const NONE = /^(?:ไม่มี|none)\s*[:：]\s*(\S.*)?$/i;
const STARTS_NONE = /^(?:ไม่มี|none\b)/i;
const QUOTED_REF = /["`'“]((?:~\/|\/|notes\/|[A-Za-z]:[\\/])[^"`'”\n]+)["`'”]/g;
const DESIGN_REF = /https?:\/\/[^\s,;()<>]+|(?:^|[\s(=])(~?\/[^\s,;()]+|[A-Za-z]:[\\/][^\s,;()]+|notes\/[\w./-]+|[\w.-]+\/[\w./-]*\.\w{2,5})(?=$|[\s,;)])/g;
const DESIGN_WORDS = /หน้าแบบ(?!เดียว)|ภาพจำลอง|ภาพแบบ(?!เต็ม|เดียว)|(?<!ข้อมูล\s?)\bmock(?:-?ups?\b|s?\b(?!\s+[a-z]))|(?:ใน|ตาม)ภาพนิ่ง|ภาพนิ่งที่.{0,12}อนุมัติ|\bapproved stills?\b|\b(?:in|from|per) the stills?\b(?!\s+[a-z])/i;
const SCRATCH = /^(?:\/private)?\/(?:tmp|var\/folders)\/|\/\.claude\/worktrees\/|\/\.twin-scratch\//;
const OWN_SCRATCH = /^\.twin-scratch(?:\/|$)/;
const isScratch = (ref: string) => (isAbsolute(ref) && inside(ROOT, ref) ? OWN_SCRATCH.test(relative(ROOT, ref).replaceAll("\\", "/")) : SCRATCH.test(ref.replaceAll("\\", "/")));
const MUST_POINT: readonly string[] = ["ui-redo", "ui-figma"];

let rootDirs: Set<string> | null = null;
const fsRoots = () => {
  if (!rootDirs) {
    try {
      rootDirs = new Set(readdirSync("/"));
    } catch {
      rootDirs = new Set();
    }
  }
  return rootDirs;
};

function resolveRef(raw: string): string | null {
  const ref = raw.replace(/^~(?=\/)/, process.env.HOME ?? "~").replace(/[.,)]+$/, "");
  if (/^(?:https?:|[A-Za-z]:[\\/])/.test(ref)) return ref;
  if (!ref.startsWith("/")) return existsSync(join(ROOT, ref)) ? join(ROOT, ref) : ref;
  const parts = ref.split("/").filter(Boolean);
  return parts.length >= 2 && fsRoots().has(parts[0] ?? "") ? ref : null;
}

const rawRefs = (text: string) => {
  const quoted = [...text.matchAll(QUOTED_REF)].map((m) => m[1] ?? "");
  const rest = text.replace(QUOTED_REF, " ");
  return [...quoted, ...[...rest.matchAll(DESIGN_REF)].map((m) => m[1] ?? m[0])];
};

export const designRefs = (text: string) => [...new Set(rawRefs(text).map(resolveRef).filter((r): r is string => r !== null))];

const askTexts = (from: Label, { lang, value: valueOf }: Lines) => {
  const value = valueOf(from);
  const th = lang === "th";
  if (from === "design") {
    const refs = designRefs(value).join(", ");
    if (!refs) return [];
    return [th ? `งานตรงกับแบบใน ${refs} ทุก element ที่แบบวาดไว้ ส่วนที่ต่างอยู่ใน report พร้อมเหตุผล` : `The work matches the design in ${refs}, every element it draws; what differs is in the report with the reason`];
  }
  if (from === "match" && NONE.test(value)) return [];
  const parts = value.split(/\s+·\s+/).flatMap((part) => part.split(/\s*\(\d+\)\s+/));
  if (from !== "match") return parts;
  return parts.map((p) => p.trim() && (th ? `ใช้ซ้ำหรือทำให้เหมือน ${p.trim()} เปิดเทียบกันแล้วไม่ต่างโดยไม่บอก` : `Reuses or looks the same as ${p.trim()} side by side, with no difference left unsaid`));
};

export function designProblem(kind: string, { lang, value }: Lines): string | null {
  const line = labelIn("design", lang);
  const design = value("design");
  const raw = rawRefs(design);
  const temp = raw.find(isScratch);
  if (temp) return `${line} points at a scratchpad that can disappear (${temp}): move the files to notes/<YYYY-MM-DD>-<slug>/ first, then point there`;
  const refs = designRefs(design);
  if (MUST_POINT.includes(kind) && !refs.length) return `${line} on a ${kind} brief must be the path or URL of the approved design, never a retelling in words`;
  const prose = raw.reduce((text, ref) => text.replace(ref, " "), design);
  if (!refs.length && DESIGN_WORDS.test(prose)) return `${line} mentions a mock or a still: put its path or URL on the ${line} line instead of describing it`;
  const missing = refs.find((r) => isAbsolute(r) && !existsSync(r));
  if (missing) return `${line} points at a file that does not exist: ${missing}`;
  const none = value("match");
  if (STARTS_NONE.test(none) && !NONE.exec(none)?.[1]) return `${labelIn("match", lang)} with nothing to match must say why, such as "${lang === "th" ? "ไม่มี: หน้าแรกของ project" : "none: first page of the project"}"`;
  return null;
}

export const Lock = z.object({ id: z.string().regex(/^l\d+$/), part: z.string().min(1), approved: z.array(z.string()), waived: z.boolean().default(false) });
export type Lock = z.infer<typeof Lock>;
export const isOpen = (l: Pick<Lock, "approved" | "waived">) => !l.approved.length && !l.waived;

const NO_LOCK: readonly string[] = ["design", "plan", "release", "deps", "ci"];
export const LOCK_MIN = 2;
export const LOCK_MAX = 4;
export const LOCK_FILE = /\.(png|jpe?g|webp|gif|svg|md)$/i;

export function parseLocks(kind: string, line: string): Lock[] {
  if (!line) return [];
  if (NO_LOCK.includes(kind)) throw new Error(`lock is for jobs that build something, not for kind ${kind}${kind === "design" ? " (design already makes stills to pick from)" : ""}`);
  return line
    .split(/\s+·\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, i) => {
      const m = part.match(/^(.*?)\s*=\s*(.*)$/);
      const at = m ? 0 : -1;
      const name = (m ? m[1]! : part).trim();
      const target = m?.[2] ?? "";
      const raw = m ? rawRefs(target) : [];
      if (at >= 0 && !raw.length) throw new Error(`lock "${name}": what follows = must be the path or URL of the approved still`);
      const temp = raw.find(isScratch);
      if (temp) throw new Error(`lock "${name}" points at a scratchpad that can disappear (${temp}): move the files to notes/<YYYY-MM-DD>-<slug>/ first, then point there`);
      if (!name) throw new Error("lock has a part with no name: write <part> · <part> = <path of the approved still>");
      const approved = designRefs(target);
      if (at >= 0 && !approved.length) throw new Error(`lock "${name}": what follows = must be the path or URL of the approved still`);
      const missing = approved.find((r) => !/^https?:/.test(r) && (!isAbsolute(r) || !existsSync(r)));
      if (missing) throw new Error(`lock "${name}" points at a file that does not exist: ${missing}`);
      return { id: `l${i + 1}`, part: name, approved: at < 0 ? [] : approved, waived: false };
    });
}

export const lockAsk = (l: Lock, lang: Lang): Ask => ({
  id: l.id,
  from: "lock",
  text: lang === "th" ? `${l.part} ตรงกับภาพที่เจ้าของอนุมัติใน ${l.approved.join(", ")} ส่วนที่ต่างอยู่ใน report พร้อมเหตุผล` : `${l.part} matches the still the owner approved in ${l.approved.join(", ")}; what differs is in the report with the reason`,
});

const kindIn = ({ value }: Lines) => (value("kind").split(/\s/)[0] ?? "").toLowerCase();

const asksIn = (lines: Lines): Ask[] => [
  ...ASK_LINES.flatMap(([from, prefix]) =>
    askTexts(from, lines)
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text, i) => ({ id: `${prefix}${i + 1}`, from, text })),
  ),
  ...parseLocks(kindIn(lines), lines.value("lock"))
    .filter((l) => l.approved.length)
    .map((l) => lockAsk(l, lines.lang)),
];

export const parseAsks = (task: string): Ask[] => asksIn(briefLines(task));

export const lockNote = (open: Lock[]) =>
  open.length
    ? `Lock first. ${open.map((l) => `${l.id} (${l.part})`).join(", ")} ${open.length > 1 ? "are" : "is"} costly to undo and not approved yet. This turn changes no tracked file: for each, make ${LOCK_MIN} to ${LOCK_MAX} variants that differ in direction, not in detail (a still of the screen built from the project's real components and data, screenshotted at the width the owner uses; a short table or diagram as an image or .md for a data shape, API or schema). Save them outside tracked files (.twin-scratch/ is ignored), list them in report.locks with absolute paths and one line on what each buys, set outcome needs-input, and stop. The owner picks; building starts from the picked one in the next turn.`
    : "";

export const askId = (ask: string) => ask.match(/^\s*([dsrkcml]\d+)\b/i)?.[1]?.toLowerCase() ?? ask;

export const askList = (asks: Ask[]) =>
  asks.length ? `${ASK_LIST_HEAD} (a row already checked can be used again while its code has not changed):\n${asks.map((a) => `- ${a.id}: ${a.text}`).join("\n")}` : "";

export type ParsedBrief = { kind: Kind; lang: Lang; prompt: string; secrets: string[]; asks: Ask[]; locks: Lock[] };

export function parseBrief(task: string, agent: string, method: Method): ParsedBrief {
  const lines = briefLines(task);
  const { lang, value } = lines;
  const shown = (label: Label) => labelIn(label, lang);
  const kind = kindIn(lines);
  if (!isKind(kind)) throw new Error(`a brief needs "${shown("kind")}: <${Object.keys(KINDS).join("|")}>" (got "${kind}")`);
  const spec: KindSpec = KINDS[kind];
  const missing = [...CORE, ...spec.lines].filter((label) => !value(label));
  if (missing.length) throw new Error(`a ${kind} brief is missing: ${missing.map(shown).join(", ")} · what ${shown("done when")} means for this kind: ${spec.done}`);
  const title = value("title");
  if (!title || title.length > TITLE_MAX || langOf(title) === "th") throw new Error(`a brief needs "title: <the job's name in English, up to ${TITLE_MAX} characters>" that says what the owner gets, such as "Fix the save button on mobile" (got "${title}")`);
  const design = designProblem(kind, lines);
  if (design) throw new Error(design);
  const size = sizeOf(value("size").split(/[\s.,]/)[0] ?? "");
  if (!size) throw new Error(`${shown("size")} must be ${SIZES.map((s) => sizeIn(s, lang)).join(" | ")} (got "${value("size")}")`);
  const secrets = secretNames(value("secret"));
  const locks = parseLocks(kind, value("lock"));
  const how = [
    method.kind === "lean" ? "Work by the contract's method rules." : spec.playbook ? `Run poteto-mode's ${spec.playbook} ${PLAYBOOK_NAMED}` : `No poteto playbook fits; ${agent}-mode and the contract govern.`,
    spec.note,
    spec.lines.includes("match") ? "`match` names the existing pages and components this work must match or reuse: use the component instead of writing a new one (add an optional prop when it falls short), and open each page beside yours." : "",
    `Size ${size}.`,
    "Precedence is in the contract.",
    secrets.length ? secretsNote(secrets, agent) : "",
    lockNote(locks.filter(isOpen)),
  ].filter(Boolean);
  const asks = asksIn(lines);
  return { kind, lang, prompt: [`${task}\n\n${KIND_HEAD}${kind}. ${how.join(" ")}`, askList(asks)].filter(Boolean).join("\n\n"), secrets, asks, locks };
}
