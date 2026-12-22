import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export const USAGE_DAYS = 30;
const WINDOW_MS = USAGE_DAYS * 86_400_000;
const CHUNK = 8 * 1024 * 1024;
const READERS = 4;
const TEMP_PROJECT = /^-(private-)?(tmp|var-folders)-/;
const NEEDLES = ['"name":"Skill"', '"name":"Bash"', '"name":"WebFetch"', '"name":"mcp__', "<command-name>"].map((s) => Buffer.from(s));

export type Service = "chrome" | "github" | "gitlab" | "trello" | "figma" | "gmail" | "drive" | "calendar" | "notion" | "linear" | "slack" | "jira";

const HOSTS: [Service, RegExp][] = [
  ["trello", /\btrello\.com\b/],
  ["figma", /\bfigma\.com\b/],
  ["gmail", /\bmail\.google\.com\b/],
  ["drive", /\bdrive\.google\.com\b/],
  ["calendar", /\bcalendar\.google\.com\b/],
  ["notion", /\bnotion\.(so|com)\b/],
  ["linear", /\blinear\.app\b/],
  ["slack", /\bapp\.slack\.com\b/],
  ["jira", /\b[\w-]+\.atlassian\.net\b/],
  ["gitlab", /\bgitlab\.com\b/],
  ["github", /\bgithub\.com\b/],
];
const SERVERS: [Service, RegExp][] = [
  ["chrome", /chrome/i],
  ["github", /github/i],
  ["gitlab", /gitlab/i],
  ["trello", /trello/i],
  ["figma", /figma/i],
  ["gmail", /gmail/i],
  ["drive", /drive/i],
  ["calendar", /calendar/i],
  ["notion", /notion/i],
  ["linear", /linear/i],
  ["slack", /slack/i],
  ["jira", /jira|atlassian/i],
];
const COMMANDS: [Service, RegExp][] = [
  ["chrome", /(?:^|[\n;&|(]\s*)baton\s+run\b/],
  ["github", /(?:^|[\n;&|(]\s*)gh\s+[a-z]/],
  ["gitlab", /(?:^|[\n;&|(]\s*)glab\s+[a-z]/],
];

const matching = (table: [Service, RegExp][], text: string) => table.flatMap(([id, at]) => (at.test(text) ? [id] : []));

export function servicesOf(tool: string, input: Record<string, unknown>): Service[] {
  const server = tool.match(/^mcp__(.+?)__/)?.[1];
  if (server) {
    const used = matching(SERVERS, server);
    return used.includes("chrome") ? [...used, ...matching(HOSTS, JSON.stringify(input))] : used;
  }
  if (tool === "WebFetch") return matching(HOSTS, String(input.url ?? ""));
  if (tool !== "Bash") return [];
  const command = String(input.command ?? "");
  const used = matching(COMMANDS, command);
  return used.includes("chrome") ? [...new Set([...used, ...matching(HOSTS, command)])] : used;
}

const Line = z.looseObject({
  timestamp: z.string().optional(),
  type: z.string().optional(),
  message: z.looseObject({ content: z.union([z.string(), z.array(z.looseObject({ type: z.string() }))]) }).optional(),
});
const ToolUse = z.looseObject({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) });

export type Used = { at: number; id: string; skill: string | null; services: Service[] };

export function usedIn(line: string): Used[] {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return [];
  }
  const parsed = Line.safeParse(raw);
  const at = Date.parse(parsed.data?.timestamp ?? "");
  const content = parsed.data?.message?.content;
  if (Number.isNaN(at) || content === undefined) return [];
  if (typeof content === "string") {
    const skill = parsed.data?.type === "user" ? content.match(/^\s*(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/([\w:-]+)<\/command-name>/)?.[1] : undefined;
    return skill ? [{ at, id: `${skill}@${at}`, skill, services: [] }] : [];
  }
  return content.flatMap((c) => {
    const use = ToolUse.safeParse(c);
    if (!use.success) return [];
    const { id, name, input } = use.data;
    const skill = name === "Skill" && typeof input.skill === "string" ? input.skill : null;
    const services = servicesOf(name, input);
    return skill || services.length ? [{ at, id, skill, services }] : [];
  });
}

function linesWith(chunk: Buffer): string[] {
  const starts = new Set<number>();
  for (const needle of NEEDLES)
    for (let at = chunk.indexOf(needle); at !== -1; ) {
      starts.add(chunk.lastIndexOf(10, at) + 1);
      const end = chunk.indexOf(10, at);
      at = end === -1 ? -1 : chunk.indexOf(needle, end);
    }
  return [...starts].map((from) => {
    const end = chunk.indexOf(10, from);
    return chunk.toString("utf8", from, end === -1 ? chunk.length : end);
  });
}

const entriesOf = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

function transcripts(dir: string, since: number): { path: string; size: number }[] {
  return entriesOf(dir)
    .filter((project) => !TEMP_PROJECT.test(project))
    .flatMap((project) => entriesOf(join(dir, project)).flatMap((f) => (f.endsWith(".jsonl") ? [join(dir, project, f)] : [])))
    .flatMap((path) => {
      try {
        const s = statSync(path);
        return s.mtimeMs >= since ? [{ path, size: s.size }] : [];
      } catch {
        return [];
      }
    });
}

export type Usage = { isReady(): boolean; uses(skill: string, now: number): number; lastUsed(service: Service): number | null; scan(now: number): Promise<void> };

export function createUsage(dir: string): Usage {
  const read = new Map<string, number>();
  const skills = new Map<string, Map<string, number>>();
  const services = new Map<Service, number>();
  let isReady = false;
  let scanning: Promise<void> | null = null;

  const keep = ({ at, id, skill, services: used }: Used, since: number) => {
    if (at < since) return;
    if (skill) skills.set(skill, (skills.get(skill) ?? new Map<string, number>()).set(id, at));
    for (const s of used) services.set(s, Math.max(services.get(s) ?? 0, at));
  };

  async function readNew(path: string, size: number, since: number) {
    let at = read.get(path) ?? 0;
    if (size < at) at = 0;
    let want = CHUNK;
    while (at < size) {
      const end = Math.min(size, at + want);
      const chunk = Buffer.from(await Bun.file(path).slice(at, end).arrayBuffer());
      const whole = chunk.lastIndexOf(10) + 1;
      if (!whole) {
        if (end === size) break;
        want *= 2;
        continue;
      }
      want = CHUNK;
      for (const line of linesWith(chunk.subarray(0, whole))) for (const used of usedIn(line)) keep(used, since);
      at += whole;
    }
    read.set(path, at);
  }

  async function scan(now: number) {
    const since = now - WINDOW_MS;
    const grown = transcripts(dir, since).filter((t) => t.size !== read.get(t.path));
    const readers = Array.from({ length: READERS }, async () => {
      for (let t = grown.pop(); t; t = grown.pop()) await readNew(t.path, t.size, since).catch(() => {});
    });
    await Promise.all(readers);
    isReady = true;
  }

  return {
    isReady: () => isReady,
    uses: (skill, now) => [...(skills.get(skill)?.values() ?? [])].filter((at) => at >= now - WINDOW_MS).length,
    lastUsed: (service) => services.get(service) ?? null,
    scan: (now) => (scanning ??= scan(now).finally(() => (scanning = null))),
  };
}
