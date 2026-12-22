import { z } from "zod";

const MAX = 90;
const words = new Intl.Segmenter("th", { granularity: "word" });

export function shorten(text: string, max = MAX): string {
  const plain = text.replace(/[*`]+|^#+\s*/g, "").replace(/\s+/g, " ").trim();
  const [first = ""] = plain.split(/(?<=[.!?])\s/);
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

const host = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "a web page");

const COMMANDS: [RegExp, string][] = [
  [/^((bun|npm|pnpm|yarn)( run)? test|(bunx |npx |pnpm )?(vitest|jest|playwright test|pytest)|go test|cargo test)\b/, "Running the tests"],
  [/^((bunx |npx |pnpm )?(tsc|vue-tsc|mypy)|(bun|npm|pnpm|yarn) run (typecheck|types))\b/, "Checking types"],
  [/^baton run\b/, "Checking in the browser"],
  [/^git .*\b(diff|show|log|blame)\b/, "Reading the changes"],
  [/^(rg|grep|ag|find|fd)\b/, "Searching the code"],
  [/^(cat|sed|head|tail|less|ls|wc|awk|jq)\b/, "Reading files"],
  [/^git\b/, "Working with git"],
  [/^(node|bun|bunx|npx|python3?|deno|ruby)\b/, "Running a script"],
];

export function commandWords(command: string): string {
  const steps = (command.split("<<")[0] ?? "").split(/[\n;|]+|&&/).map((s) => s.trim().replace(/^(\w+=\S*\s+)+/, ""));
  return COMMANDS.find(([is]) => steps.some((s) => is.test(s)))?.[1] ?? "Running a command";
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
  if (/^mcp__.*(chrome|browser|playwright)/i.test(name)) return "Checking in the browser";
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
