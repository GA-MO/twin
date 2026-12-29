import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { ROOT, type Profile } from "./profile.ts";
import { z } from "zod";
import { importOwner, ownerFiles, shown, type OwnerFiles } from "./extensions.ts";
import { lookFor } from "./ask.ts";
import { wordsOf } from "./child.ts";
import { tr } from "./lang.ts";
import { isResting } from "./mod-off.ts";
import { isDraft, isSource, pageSources } from "./mods.ts";
import type { Page } from "./page.ts";
import { inside } from "./paths.ts";
import { causeOf, sourceWords } from "./plain-why.ts";
import { getSecret } from "./secrets.ts";

const STATE = join(ROOT, "state");
const BRIEF_DIR = join(STATE, "brief");
const LOCKS = join(STATE, ".locks");

export type AttentionItem = {
  key: string;
  title: string;
  project?: string;
  due?: string;
  owner?: string;
  score: number;
};

export type OwnedLine = { owner: string; text: string };

export type CollectorOutput = {
  files: Record<string, string>;
  brief: string;
  owned?: OwnedLine[];
  items: AttentionItem[];
  data?: unknown;
};

export type CollectorResult = ({ kind: "ok" } & CollectorOutput) | { kind: "off"; why: string };

export type Context = {
  now: Date;
  profile: Profile;
  secret(name: string): Promise<string | null>;
};

export type Requirement = "macos" | "posix" | "devRoot" | "consent" | "claude";

const REQUIREMENTS: Record<Requirement, { met(p: Profile): boolean; why: string }> = {
  macos: { met: () => process.platform === "darwin", why: tr("ใช้ได้เฉพาะ macOS", "works only on macOS") },
  posix: { met: () => process.platform !== "win32", why: tr("ใช้บน Windows ไม่ได้", "does not work on Windows") },
  devRoot: { met: (p) => p.devRoot !== null, why: tr("ยังไม่ได้ตั้ง devRoot: bun twin.ts profile devRoot=<path>", "devRoot is not set: bun twin.ts profile devRoot=<path>") },
  claude: { met: (p) => p.capabilities.claude, why: tr("ไม่พบคำสั่ง claude: ติดตั้ง Claude Code แล้วรัน bun twin.ts setup อีกครั้ง", "the claude command is not found: install Claude Code, then run bun twin.ts setup again") },
  consent: { met: (p) => p.sources.claudeCode || p.sources.claudeAi !== null || (p.sources.git && p.devRoot !== null), why: tr("เจ้าของยังไม่ได้ยินยอมให้อ่านประวัติ: ให้ตอน onboard หรือ bun twin.ts consent", "the owner has not agreed to have history read: agree during onboard or with bun twin.ts consent") },
};

export type Collector = {
  title: string;
  order: number;
  everyMinutes: number;
  timeoutSeconds?: number;
  inBrief?: boolean;
  keep: "snapshot" | "archive";
  preserve?: string[];
  defaultOn: boolean;
  requires?: Requirement[];
  refreshOnBrief?: boolean;
  run(ctx: Context): Promise<CollectorResult>;
};

export const defineCollector = (c: Collector) => c;

export type Fragment = {
  name: string;
  title: string;
  order: number;
  status: "ok" | "off" | "error";
  ranAt: string;
  okAt?: string;
  why?: string;
  said?: string;
  dir: string;
  inBrief: boolean;
  body: string;
  owned?: OwnedLine[];
  items: AttentionItem[];
  data?: unknown;
  failedAt?: string;
};

export const fragmentFile = (name: string) => join(BRIEF_DIR, `${name}.json`);

const ENGINE_DIR = join(ROOT, "collectors");
const ENGINE_STATE = ["brief", "bin", "clean", "evals"];

const engineCollectors = () =>
  new Map(
    readdirSync(ENGINE_DIR)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => [basename(f, ".ts"), join(ENGINE_DIR, f)] as const),
  );

export function ownerCollectors(): OwnerFiles {
  return ownerFiles("collectors", [...engineCollectors().keys(), ...ENGINE_STATE]);
}

const isOwner = (name: string) => !engineCollectors().has(name);

export function collectorNames(): string[] {
  return [...engineCollectors().keys(), ...ownerCollectors().files.keys(), ...pageSources().filter((s) => !s.isLive && !isDraft(s.page)).map((s) => s.id)].sort();
}

const OwnerCollector = z.object({
  title: z.string(),
  order: z.number(),
  everyMinutes: z.number().positive(),
  timeoutSeconds: z.number().positive().optional(),
  inBrief: z.boolean().optional(),
  keep: z.enum(["snapshot", "archive"]),
  preserve: z.array(z.string()).optional(),
  defaultOn: z.boolean(),
  requires: z.array(z.enum(Object.keys(REQUIREMENTS) as [Requirement, ...Requirement[]])).optional(),
  run: z.custom<Collector["run"]>((v) => typeof v === "function", tr("run ต้องเป็น function", "run must be a function")),
});

const broken = (name: string, why: string): Collector => ({
  title: name,
  order: 900,
  everyMinutes: 60,
  keep: "snapshot",
  defaultOn: true,
  run: async () => {
    throw new Error(why);
  },
});

const SOURCE_ORDER = 950;

function sourceCollector(name: string): Collector {
  const source = pageSources().find((s) => s.id === name);
  if (!source) throw new Error(`no source ${name}`);
  return {
    title: source.title,
    order: SOURCE_ORDER,
    everyMinutes: source.everyMinutes,
    timeoutSeconds: source.timeoutSeconds,
    inBrief: false,
    keep: "snapshot",
    ...(source.isAsk ? { requires: ["claude"] } : {}),
    defaultOn: true,
    async run({ now, secret }) {
      const page = (await import(source.file)) as { default: Page };
      const from = page.default.sources?.[source.source];
      const data = from?.ask === undefined ? await from?.run({ now, secret }) : await lookFor({ id: name, wish: from.ask, shape: from.shape, now, last: readFragment(name)?.data });
      return { kind: "ok", files: {}, brief: "", items: [], data: data ?? null };
    },
  };
}

export async function loadCollector(name: string): Promise<Collector> {
  if (isSource(name)) return sourceCollector(name);
  const engine = engineCollectors().get(name);
  if (engine) return ((await import(engine)) as { default: Collector }).default;
  const file = ownerCollectors().files.get(name);
  if (!file) throw new Error(tr(`ไม่มี collector ${name} (มี: ${collectorNames().join(", ")})`, `no collector ${name} (there are: ${collectorNames().join(", ")})`));
  const loaded = await importOwner(file);
  if (!loaded.ok) return broken(name, loaded.why);
  const parsed = OwnerCollector.safeParse(loaded.value);
  if (!parsed.success) return broken(name, `${shown(file)} ${tr("ต้อง", "must")} export default defineCollector({...}): ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  return parsed.data as Collector;
}

export const unmetRequirement = (c: Collector, p: Profile): string | null => (c.requires ?? []).map((r) => REQUIREMENTS[r]).find((r) => !r.met(p))?.why ?? null;

export const isEnabled = (c: Collector, name: string, p: Profile) => p.collectors[name] ?? (c.defaultOn && unmetRequirement(c, p) === null);

export async function enabledCollectors(p: Profile): Promise<string[]> {
  const out: string[] = [];
  for (const name of collectorNames()) if (isEnabled(await loadCollector(name), name, p)) out.push(name);
  return out;
}

export function readFragments(enabled: string[]): Fragment[] {
  if (!existsSync(BRIEF_DIR)) return [];
  return readdirSync(BRIEF_DIR)
    .filter((f) => f.endsWith(".json") && enabled.includes(basename(f, ".json")))
    .map((f) => JSON.parse(readFileSync(join(BRIEF_DIR, f), "utf8")) as Fragment)
    .sort((a, b) => a.order - b.order);
}

function readFragment(name: string): Fragment | null {
  const p = fragmentFile(name);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Fragment) : null;
}

const RETRY_MINUTES = 60;

export function isDue(c: Collector, name: string, now: Date): boolean {
  if (isSource(name) && isResting(name)) return false;
  const f = readFragment(name);
  const minutes = isSource(name) && f?.status === "error" ? Math.min(c.everyMinutes, RETRY_MINUTES) : c.everyMinutes;
  return !f || now.getTime() - Date.parse(f.ranAt) >= minutes * 60_000;
}

function writeAtomic(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

function outputDir(name: string, c: Collector) {
  return c.keep === "archive" && !isOwner(name) ? join(ROOT, name) : join(STATE, name);
}

export function isCollecting(name: string): boolean {
  const lock = join(LOCKS, `${name}.pid`);
  if (!existsSync(lock)) return false;
  try {
    process.kill(Number(readFileSync(lock, "utf8")), 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock(name: string): boolean {
  mkdirSync(LOCKS, { recursive: true });
  if (isCollecting(name)) return false;
  writeFileSync(join(LOCKS, `${name}.pid`), String(process.pid));
  return true;
}

function releaseLock(name: string) {
  rmSync(join(LOCKS, `${name}.pid`), { force: true });
}

type FragmentBase = Pick<Fragment, "name" | "title" | "order" | "ranAt" | "dir" | "inBrief">;

const failedFragment = (base: FragmentBase, prev: Fragment | null, why: string, said?: string): Fragment => ({
  ...base,
  status: "error",
  why,
  ...(said === undefined ? {} : { said }),
  failedAt: (prev?.status === "error" ? prev.failedAt : null) ?? base.ranAt,
  ...(prev?.okAt ? { okAt: prev.okAt } : {}),
  body: prev?.body ?? "",
  owned: prev?.owned ?? [],
  items: prev?.items ?? [],
  ...(prev?.data === undefined ? {} : { data: prev.data }),
});

const baseOf = (name: string, c: Collector, now: Date): FragmentBase => ({ name, title: c.title, order: c.order, ranAt: now.toISOString(), dir: `${outputDir(name, c).slice(ROOT.length + 1)}/`, inBrief: c.inBrief ?? true });

const DEFAULT_TIMEOUT_SECONDS = 120;

export async function runIsolated(name: string, onStart?: (p: Bun.Subprocess) => void): Promise<string> {
  const c = await loadCollector(name);
  const timeout = c.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  const startedAt = new Date();
  const child = Bun.spawn([process.execPath, join(ROOT, "twin.ts"), "sync", name], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: timeout * 1000, killSignal: "SIGKILL", detached: onStart !== undefined });
  onStart?.(child);
  const { out } = await wordsOf(child);
  if (!child.signalCode) return out || `${name}: exit ${child.exitCode}`;
  if (Date.now() - startedAt.getTime() < timeout * 1000) return `${name}: stopped`;
  const prev = readFragment(name);
  if (isSource(name) && (!prev || Date.parse(prev.ranAt) < startedAt.getTime())) writeAtomic(fragmentFile(name), JSON.stringify(failedFragment(baseOf(name, c, startedAt), prev, `it took longer than ${timeout} seconds`), null, 2));
  return `${name}: timeout ${timeout}s`;
}

export async function runCollector(name: string, profile: Profile): Promise<Fragment["status"] | "busy"> {
  if (!acquireLock(name)) return "busy";
  try {
    const c = await loadCollector(name);
    const now = new Date();
    const dir = outputDir(name, c);
    const prev = readFragment(name);
    const base = baseOf(name, c, now);
    let fragment: Fragment;
    try {
      const unmet = unmetRequirement(c, profile);
      const r: CollectorResult = unmet ? { kind: "off", why: unmet } : await c.run({ now, profile, secret: getSecret });
      if (r.kind === "off") {
        if (c.keep === "snapshot") mirror(dir, new Set(c.preserve));
        fragment = { ...base, status: "off", why: r.why, body: "", items: [] };
      } else {
        const outside = Object.keys(r.files).find((rel) => !inside(dir, join(dir, rel)));
        if (outside) throw new Error(tr(`ไฟล์ ${outside} อยู่นอก ${dir.slice(ROOT.length + 1).replaceAll("\\", "/")}/`, `the file ${outside} is outside ${dir.slice(ROOT.length + 1).replaceAll("\\", "/")}/`));
        for (const [rel, content] of Object.entries(r.files)) writeAtomic(join(dir, rel), content);
        if (c.keep === "snapshot") mirror(dir, new Set([...Object.keys(r.files), ...(c.preserve ?? [])]));
        fragment = { ...base, status: "ok", okAt: now.toISOString(), body: r.brief, owned: r.owned ?? [], items: r.items, ...(r.data === undefined ? {} : { data: r.data }) };
      }
    } catch (e) {
      fragment = failedFragment(base, prev, causeOf(e), isSource(name) ? sourceWords(e) : undefined);
    }
    writeAtomic(fragmentFile(name), JSON.stringify(fragment, null, 2));
    return fragment.status;
  } finally {
    releaseLock(name);
  }
}

export async function clearCollector(name: string) {
  const c = await loadCollector(name);
  if (c.keep === "snapshot" && c.preserve?.length) mirror(outputDir(name, c), new Set(c.preserve));
  else if (c.keep === "snapshot") rmSync(outputDir(name, c), { recursive: true, force: true });
  rmSync(fragmentFile(name), { force: true });
}

function mirror(dir: string, keep: Set<string>) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const rel = join(f.parentPath, f.name).slice(dir.length + 1);
    if (!keep.has(rel)) rmSync(join(dir, rel));
  }
}
