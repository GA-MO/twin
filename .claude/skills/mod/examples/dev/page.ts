import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { z } from "zod";
import { readOpen } from "../../../lib/open/index.ts";
import { definePage, type ModContext } from "../../../lib/page.ts";
import { remembered, touched } from "./match.js";

const CODE = join(homedir(), "Development");
const PAGE = basename(import.meta.dir);
const STACK = ["next", "react", "vite", "typescript", "tailwindcss", "vitest", "zod", "@tanstack/react-query"] as const;
const WHERE = ["package.json", "{web,website,site}/package.json", "{apps,packages}/*/package.json"];
const ACTIVE_DAYS = 90;
const REPOS_SHOWN = 5;
const REPOS_TRIED = 10;
const FOUND_DAYS = 90;
const RUN_DAYS = 14;
const LOG_KEPT = 30;
const DAY_MS = 86_400_000;
const STOP_MS = 3_000;
const DEV_COMMANDS = /^(node|bun|deno|python|ruby|java|php|go$|dotnet|postgres|redis|mysqld|mongod|nginx|next-serv|com\.docke)/i;

async function activeProjects() {
  if (!existsSync(CODE)) throw new Error(`there is no folder ${CODE}`);
  if (!(await readOpen("collector:projects"))?.okAt) throw new Error("your projects were not read yet");
  const known = (await readOpen("projects")).flatMap(({ name, lastCommitDays: days }) => (days !== null && days <= ACTIVE_DAYS ? [{ name, days }] : []));
  return known.sort((a, b) => a.days - b.days).map((p) => p.name);
}

const Package = z.object({ version: z.string().optional(), dependencies: z.record(z.string(), z.string()).optional(), devDependencies: z.record(z.string(), z.string()).optional() });
const readPackage = async (file: string) => Package.safeParse(await Bun.file(file).json().catch(() => null)).data ?? null;
const numbersIn = (version: string) => (version.match(/\d+(\.\d+)*/)?.[0] ?? "").split(".").map(Number);
const isOlder = (a: string, b: string) => {
  const [x, y] = [numbersIn(a), numbersIn(b)];
  const at = [0, 1, 2].find((i) => (x[i] ?? 0) !== (y[i] ?? 0));
  return at !== undefined && (x[at] ?? 0) < (y[at] ?? 0);
};

async function installedIn(project: string): Promise<[string, string][]> {
  const root = join(CODE, project);
  const lowest = new Map<string, string>();
  const files = (await Promise.all(WHERE.map((where) => Array.fromAsync(new Bun.Glob(where).scan({ cwd: root }))))).flat();
  for (const file of files) {
    const own = await readPackage(join(root, file));
    for (const name of STACK) {
      const wanted = own?.dependencies?.[name] ?? own?.devDependencies?.[name];
      if (!wanted) continue;
      const at = [join(root, dirname(file)), root].map((dir) => join(dir, "node_modules", name, "package.json")).find(existsSync);
      const version = (at ? (await readPackage(at))?.version : null) ?? wanted.match(/\d[\w.-]*/)?.[0];
      const known = lowest.get(name);
      if (version && (!known || isOlder(version, known))) lowest.set(name, version);
    }
  }
  return [...lowest];
}

const said = async (...command: string[]) => new Response(Bun.spawn(command, { stdout: "pipe", stderr: "ignore" }).stdout).text();
const LSOF = Bun.which("lsof") ?? "/usr/sbin/lsof";

type Server = { port: number; pid: number; project: string; folder: string; since: string };
async function servers(): Promise<Server[]> {
  if (!existsSync(LSOF)) throw new Error("lsof is not on this computer");
  if (!existsSync(CODE)) throw new Error(`there is no folder ${CODE}`);
  const code = realpathSync(CODE);
  const open = new Map<number, { command: string; ports: Set<number> }>();
  let pid = 0;
  for (const line of (await said(LSOF, "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn")).split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    if (line[0] === "c") open.set(pid, { command: line.slice(1), ports: new Set() });
    const port = line[0] === "n" ? Number(line.match(/:(\d+)$/)?.[1]) : 0;
    if (port) open.get(pid)?.ports.add(port);
  }
  const mine = [...open].filter(([, { command }]) => DEV_COMMANDS.test(command));
  if (!mine.length) return [];
  const pids = mine.map(([id]) => id).join(",");
  const [folders, times] = await Promise.all([said(LSOF, "-a", "-p", pids, "-d", "cwd", "-F", "pn"), said("ps", "-o", "pid=,etime=,command=", "-p", pids)]);
  if (!folders.trim()) throw new Error("could not see which folder each server runs in");
  const folderOf = new Map([...folders.matchAll(/^p(\d+)\n(?:f.*\n)?n(.+)$/gm)].map(([, id, path]) => [Number(id), path ?? ""]));
  const timeOf = new Map([...times.matchAll(/^\s*(\d+)\s+(\S+)\s+(.+)$/gm)].map(([, id, since, command]) => [Number(id), { since: since ?? "", command: command ?? "" }]));
  return mine
    .flatMap(([id, { ports }]) => {
      const folder = relative(code, folderOf.get(id) ?? "/"), time = timeOf.get(id), [project] = folder.split("/");
      if (!project || project === ".." || /twin\.ts"? web( |$)/.test(time?.command ?? "")) return [];
      return [...ports].map((port) => ({ port, pid: id, project, folder, since: time?.since ?? "" }));
    })
    .sort((a, b) => a.port - b.port);
}

const Runs = z.object({ workflow_runs: z.array(z.object({ name: z.string().nullable(), status: z.string(), conclusion: z.string().nullable(), display_title: z.string(), head_branch: z.string().nullable(), head_repository: z.object({ full_name: z.string() }).nullable(), html_url: z.url(), updated_at: z.string() })) });
const FAILED = ["failure", "timed_out", "startup_failure"];
type Check = { repo: string; name: string; title: string; branch: string; url: string; at: number; state: "ok" | "red" | "running" };
async function checksOf(repo: string): Promise<Check[] | null> {
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=30`, { signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(res.status === 403 ? "GitHub allows 60 looks an hour, and they are used up" : `GitHub answered ${res.status} for ${repo}`);
  const { data } = Runs.safeParse(await res.json());
  if (!data) throw new Error(`GitHub answered in a new shape for ${repo}`);
  const own = data.workflow_runs.flatMap((r) => {
    const state = r.status !== "completed" ? "running" : r.conclusion === "success" ? "ok" : FAILED.includes(r.conclusion ?? "") ? "red" : null;
    return state && r.head_repository?.full_name.toLowerCase() === repo.toLowerCase() ? [{ repo: basename(repo), name: r.name ?? "A check", title: r.display_title, branch: r.head_branch ?? "?", url: r.html_url, at: Date.parse(r.updated_at), state } satisfies Check] : [];
  });
  const newest = [...Map.groupBy(own, (c) => `${c.name} ${c.branch}`).values()].flatMap(([run]) => (run ? [run] : [])).filter((c, i) => i === 0 || Date.now() - c.at < RUN_DAYS * DAY_MS);
  return [...Map.groupBy(newest, (c) => c.name).values()].flatMap((runs) => runs.find((c) => c.state === "red") ?? runs[0] ?? []);
}

async function checks(): Promise<Check[]> {
  const origins = await Promise.all((await activeProjects()).map((name) => said("git", "-C", join(CODE, name), "remote", "get-url", "origin")));
  const repos = [...new Set(origins.flatMap((origin) => origin.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/)?.[1] ?? []))];
  const found = await Promise.all(repos.slice(0, REPOS_TRIED).map(checksOf));
  return found.filter((all) => all !== null).slice(0, REPOS_SHOWN).flat();
}

const Hole = z.object({ package: z.enum(STACK), title: z.string(), danger: z.enum(["low", "moderate", "high", "critical"]), since: z.string().nullable(), fixed: z.array(z.string()), url: z.url(), date: z.iso.date() });
const Release = z.object({ package: z.enum(STACK), title: z.string(), version: z.string(), news: z.string(), breaks: z.boolean(), url: z.url(), date: z.iso.date() });
const Installed = z.array(z.object({ package: z.string(), project: z.string(), version: z.string() }));
const Hits = z.array(z.object({ package: z.string(), first: z.object({ danger: z.string() }), hits: z.array(z.object({ project: z.string() })) }));

async function keepFound({ store }: ModContext["twin"], id: string, now: Date) {
  const shape = z.array(id === "holes" ? Hole : Release);
  const found = z.object({ items: shape }).safeParse((await readOpen(`collector:${PAGE}.${id}`))?.data).data?.items ?? [];
  const before = shape.safeParse(await store.get(id)).data ?? [];
  await store.set(id, remembered(before, found, now.toLocaleDateString("sv-SE"), FOUND_DAYS));
  return found.filter((f) => !before.some((b) => b.url === f.url));
}
async function warn(twin: ModContext["twin"], at: number, fresh: unknown[]) {
  const installed = Installed.safeParse((await readOpen(`collector:${PAGE}.installed`))?.data).data ?? [];
  for (const { package: name, first, hits } of Hits.parse(touched(fresh, installed)).filter((h) => h.hits.length)) {
    const text = `${name} has a ${first.danger} hole in ${hits.length === 1 ? hits[0]?.project : `${hits.length} projects`}`;
    await write(twin, { at, kind: "bad", text, open: null });
    await twin.do("toast", { text });
  }
}

type Line = { at: number; kind: string; text: string; open: Record<string, string> | null };
const Log = z.array(z.object({ at: z.number(), kind: z.string(), text: z.string(), open: z.record(z.string(), z.string()).nullable() }));
async function write({ store }: ModContext["twin"], line: Line) {
  const log = Log.safeParse(await store.get("log")).data ?? [];
  if (line.kind === "bad" && log.some((l) => l.text === line.text && line.at - l.at < DAY_MS)) return;
  await store.set("log", [line, ...log].slice(0, LOG_KEPT));
}

export default definePage({
  title: "Dev",
  uses: ["jobs", "projects", "notes", "days"],
  can: ["open", "refresh", "job.answer", "job.approve", "job.pick", "note.add", "note.step", "source.refresh", "chat.open", "link.open", "toast"],
  sources: {
    holes: {
      ask: `Security holes published in the last 45 days in these npm packages: ${STACK.join(", ")}. At most five, the most dangerous first, from the package's own security advisories, its blog or the GitHub advisory database. "title" says in under 70 characters what an attacker can do. "since" is the first version with the hole, or null when the page does not say. "fixed" is every version that fixes it, one for each release line. "date" is the day it was published.`,
      shape: z.object({ items: z.array(Hole) }),
    },
    releases: {
      ask: `New stable major or minor versions released in the last 60 days of these npm packages: ${STACK.join(", ")}. At most four, the ones that change a developer's work the most first, from the package's own release notes or blog. "title" is the name and the version, "version" only the number, "news" says in under 90 characters what a developer gets or has to change, "breaks" is true when existing code may stop working.`,
      shape: z.object({ items: z.array(Release) }),
    },
    installed: {
      everyMinutes: 30,
      run: async () => {
        const found = await Promise.all((await activeProjects()).map(async (project) => (await installedIn(project)).map(([pkg, version]) => ({ package: pkg, project, version }))));
        return found.flat();
      },
    },
    servers: { everyMinutes: 1, run: servers },
    checks: { everyMinutes: 20, run: checks },
  },
  on: {
    "job.started": ({ at, job }, { twin }) => write(twin, { at, kind: "start", text: `${job.title} started`, open: { job: job.id } }),
    "job.asks": ({ at, job }, { twin }) => write(twin, { at, kind: "ask", text: `${job.title} asks you`, open: { job: job.id } }),
    "job.stuck": ({ at, job }, { twin }) => write(twin, { at, kind: "bad", text: `${job.title} is stuck`, open: { job: job.id } }),
    "job.done": ({ at, job }, { twin }) => write(twin, { at, kind: "ok", text: `${job.title} is done`, open: { job: job.id } }),
    "project.pushed": ({ at, project }, { twin }) => write(twin, { at, kind: "ok", text: `${project.name} was pushed`, open: { project: project.name } }),
    "note.added": ({ at, note }, { twin }) => write(twin, { at, kind: "note", text: `Noted: ${note.title}`, open: { note: note.file } }),
    "note.due": ({ at, note }, { twin }) => write(twin, { at, kind: "ask", text: `Due: ${note.title}`, open: { note: note.file } }),
    "collector.ok": async ({ at, collector }, { twin, now }) => {
      if (collector.name === `${PAGE}.releases`) await keepFound(twin, "releases", now);
      if (collector.name === `${PAGE}.holes`) await warn(twin, at, await keepFound(twin, "holes", now));
    },
    "collector.failed": ({ at, collector }, { twin }) => write(twin, { at, kind: "bad", text: `${collector.title} could not look`, open: null }),
    "update.ready": ({ at, version }, { twin }) => write(twin, { at, kind: "note", text: `twin ${version} is out`, open: null }),
  },
  actions: {
    stop: {
      label: "Stop this server",
      confirm: true,
      run: async (input) => {
        const { port, folder } = z.object({ port: z.number().int(), folder: z.string() }).parse(input);
        const isThis = (s: Server) => s.port === port && s.folder === folder;
        const server = (await servers()).find(isThis);
        if (!server) throw new Error(`${folder} is not on port ${port} any more.`);
        process.kill(server.pid, "SIGTERM");
        for (const end = Date.now() + STOP_MS; Date.now() < end; await Bun.sleep(200)) if (!(await servers()).some(isThis)) return `${folder} stopped`;
        throw new Error(`${folder} was asked to stop and is still running.`);
      },
    },
  },
});
