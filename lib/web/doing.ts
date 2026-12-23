import { z } from "zod";
import { NOTHING_SAID, redact } from "../transcript.ts";

const MAX = 90;
const words = new Intl.Segmenter("th", { granularity: "word" });

export function shorten(text: string, max = MAX): string {
  const plain = redact(text).replace(/[*`]+|^#+\s*/g, "").replace(/\s+/g, " ").trim();
  const [first = ""] = plain.split(/(?<=[.!?])(?<!\b[a-z]\.[a-z]\.)\s/i);
  const line = first.length > 12 ? first : plain;
  if (line.length <= max) return line.replace(/[.:]$/, "");
  let cut = 0;
  for (const w of words.segment(line)) {
    if (w.index + w.segment.length > max - 1) break;
    cut = w.index + w.segment.length;
  }
  return `${line.slice(0, cut || max - 1).trimEnd()}…`;
}

const Tool = z.looseObject({ type: z.literal("tool_use"), name: z.string(), input: z.record(z.string(), z.unknown()) });
const Line = z.looseObject({ message: z.looseObject({ content: z.array(z.unknown()) }) });

const host = (url: string) => (URL.canParse(url) && new URL(url).hostname.replace(/^www\./, "")) || "a web page";

const TEST = /^((bun|npm|pnpm|yarn)( run)? test|(bunx |npx |pnpm )?(vitest|jest|playwright test|pytest)|go test|cargo test)\b/;
const COMMANDS: [RegExp, string][] = [
  [/^((bunx |npx |pnpm )?(tsc|vue-tsc|mypy)|(bun|npm|pnpm|yarn) run (typecheck|types))\b/, "Checking types"],
  [/^baton run\b/, "Checking in the browser"],
  [/^git( -[cC] \S+| --\S+)* (diff|show|log|blame|status)\b/, "Reading the changes"],
  [/^git\b/, "Working with git"],
  [/^(rg|grep|ag)\b[^>]*$/, "Searching the code"],
  [/^(find|fd)\b(?!.*\s-+(delete|exec|x|ok|fprint))[^>]*$/, "Searching the code"],
  [/^(cat|head|tail|less|ls|wc|jq)\b[^>]*$/, "Reading files"],
  [/^sed\s+-n\b(?!.*\s-i)[^>]*$/, "Reading files"],
  [/^(node|bun|bunx|npx|python3?|deno|ruby)\b/, "Running a script"],
];
const ASIDE = /^(cd|echo|export|set|sleep|true|source|wait)\b|^$/;
const SAY_NOTHING = "Running a command";

export function commandWords(command: string): string {
  const [head = "", ...heredoc] = command.replace(/'[^']*'|"(\\.|[^"\\])*"/g, "Q").split("<<");
  const steps = head
    .replace(/[&\d]?>+\s*(\/dev\/null|&\d)/g, "")
    .split(/[\n;]+|&&|\|\|/)
    .map((s) => (s.split("|")[0] ?? "").trim().replace(/^(\w+=\S*\s+)+/, ""))
    .filter((s) => !ASIDE.test(s));
  if (steps.some((s) => TEST.test(s))) return "Running the tests";
  const said = new Set(steps.map((s) => COMMANDS.find(([is]) => is.test(s))?.[1] ?? SAY_NOTHING));
  const [only = SAY_NOTHING, ...others] = said;
  return others.length || (heredoc.length && only === "Reading files") ? SAY_NOTHING : only;
}

export function toolWords(name: string, input: Record<string, unknown>): string | null {
  const text = (key: string) => (typeof input[key] === "string" ? input[key].trim() : "");
  const file = (text("file_path") || text("notebook_path")).split(/[\\/]/).at(-1) || "a file";
  if (name === "Bash" || name === "PowerShell") return text("description") || commandWords(text("command"));
  if (name === "Read") return `Reading ${file}`;
  if (name === "Edit" || name === "NotebookEdit") return `Editing ${file}`;
  if (name === "Write") return `Writing ${file}`;
  if (name === "Grep" || name === "Glob") return "Searching the code";
  if (name === "WebFetch") return `Reading ${host(text("url"))}`;
  if (name === "WebSearch") return text("query") ? `Searching the web for ${text("query")}` : "Searching the web";
  if (name === "Skill") return text("skill") ? `Following ${text("skill").split(":").at(-1)}` : null;
  if (name === "SubagentHandback" || name === "StructuredOutput") return "Reporting back";
  if (name === "Agent" || name === "Task") return "Sending another agent";
  if (/^mcp__.*(chrome|browser|playwright)/i.test(name)) return "Checking in the browser";
  if (name.startsWith("mcp__")) return "Using a connected tool";
  return null;
}

export function doingIn(line: string): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  const content = Line.safeParse(raw).data?.message.content ?? [];
  for (const c of content.toReversed()) {
    const tool = Tool.safeParse(c).data;
    const said = tool ? toolWords(tool.name, tool.input) : null;
    if (said) return shorten(said);
  }
  return null;
}

const Spoken = z.looseObject({ type: z.literal("assistant"), message: z.looseObject({ content: z.array(z.unknown()) }) });
const Text = z.looseObject({ type: z.literal("text"), text: z.string().trim().min(1).refine((t) => t !== NOTHING_SAID) });

export function isSpoken(line: string): boolean {
  try {
    return Spoken.safeParse(JSON.parse(line)).data?.message.content.some((c) => Text.safeParse(c).success) ?? false;
  } catch {
    return false;
  }
}

const NO_ROLE = /^(general|general-purpose|poteto-agent|claude|fork|agent|subagent)$/;
const ROLES: [RegExp, string][] = [
  [/comment/i, "Comment checker"],
  [/review/i, "Reviewer"],
  [/explore/i, "Explorer"],
  [/^plan$/i, "Planner"],
  [/fetch/i, "Web reader"],
];

export function roleOf(type: string, title: string): string {
  if (NO_ROLE.test(type)) return title || "Agent";
  const known = ROLES.find(([is]) => is.test(type))?.[1];
  if (known) return known;
  const plain = type.replace(/-?(sub)?agent$/i, "").replace(/[-_]+/g, " ").trim();
  return plain ? plain[0]!.toUpperCase() + plain.slice(1) : title || "Agent";
}
