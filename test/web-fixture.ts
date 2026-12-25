import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GIT_ID, sandbox, type Sandbox } from "./harness.ts";
import { stopWeb } from "../lib/web/serve.ts";
import { isWindows, SLOW, stub, systemPath } from "./system.ts";

const STUB = `
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
const ctl = process.env.FIXTURE_CTL;
const args = process.argv.slice(2);
const print = (x) => process.stdout.write(typeof x === "string" ? x : JSON.stringify(x));
if (args[0] === "agents") print(existsSync(join(ctl, "agents.json")) ? readFileSync(join(ctl, "agents.json"), "utf8") : "[]");
else if (args[0] === "auth") print({ loggedIn: true });
else if (basename(process.cwd()) === "twin-reflect") print({ is_error: false, structured_output: { tags: [], proposals: [], names: [], changes: [] } });
else if (args.includes("--json-schema") && !args.includes("dontAsk")) {
  const slug = basename(process.cwd()).replace(/^nova-/, "");
  const prompt = await Bun.stdin.text();
  appendFileSync(join(ctl, slug + ".prompts"), prompt + "\\n=====\\n");
  const next = join(ctl, slug + ".next.json");
  const until = Date.now() + 20 * 60_000;
  while (!existsSync(next)) {
    if (!existsSync(ctl) || Date.now() > until) process.exit(1);
    await Bun.sleep(80);
  }
  const { commits = 0, crash = false, stop = false, kill = false, ...report } = JSON.parse(readFileSync(next, "utf8"));
  rmSync(next);
  if (crash) process.exit(1);
  if (stop || kill) {
    process.kill(process.pid, kill ? "SIGKILL" : "SIGTERM");
    await Bun.sleep(5_000);
  }
  for (let i = 0; i < commits; i++) Bun.spawnSync(["git", "commit", "-q", "--allow-empty", "-m", "step " + (i + 1)], { env: { ...process.env, ...${JSON.stringify(GIT_ID)} } });
  const ledger = [...prompt.matchAll(/^- ([dsrkcml]\\d+): /gm)].map((m) => ({ ask: m[1], where: "stub", how: "stub", evidence: "measured", result: "pass" }));
  print({ subtype: "success", is_error: false, result: "ok", structured_output: { outcome: "done", did: "Done", pending: "-", discovered: "-", verified: "-", clicked: [], removed: [], ideas: [], gates_requested: [], ledger, ...report } });
}
`;

export const freePort = () => {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  return port ?? 0;
};

export type NextReport = { commits?: number; crash?: boolean; stop?: boolean; kill?: boolean; [field: string]: unknown };
export type FakeSub = { id: string; title: string; isRunning: boolean; calls: number; type?: string; now?: string };
export type WebServer = { url: string; stop(): Promise<number> };

export type WebFixture = Sandbox & {
  project(name: string): string;
  brief(goal: string, more?: string): string;
  dispatch(project: string, slug: string, brief: string, chat?: string): string;
  finish(slug: string, report: NextReport): void;
  reviewed(run: string): Promise<void>;
  prompts(slug: string): string;
  sessionOf(run: string): string;
  say(run: string, text: string, subs?: FakeSub[]): void;
  worked(run: string, turn: { startedMinutesAgo: number; rows: { minutesAgo: number; says?: string; runs?: string }[] }): void;
  steps(run: string, tasks: { subject: string; status: "pending" | "in_progress" | "completed" }[], minutesAgo?: number): void;
  chats(open: { id: string; name: string; cwd?: string }[]): void;
  hideChats(): void;
  chatRow(chat: string, row: { type: "user" | "assistant"; message: { content: unknown } }): void;
  serve(port?: number): Promise<WebServer>;
};

export function webFixture(prefix = "twin-web-"): WebFixture {
  const s = sandbox(prefix);
  const ctl = join(s.work, "ctl");
  mkdirSync(ctl);
  writeFileSync(join(s.work, "claude-stub.ts"), STUB);
  stub(s.bin, "claude", `FIXTURE_CTL='${ctl}' exec '${process.execPath}' '${join(s.work, "claude-stub.ts")}' "$@"`);
  const setup = s.twin(["setup", "nova", "--no-schedule", "--no-doctor"]);
  if (setup.code) throw new Error(setup.err || setup.out);
  const transcripts = join(s.home, ".claude/projects/fixture");
  mkdirSync(transcripts, { recursive: true });
  const at = () => new Date().toISOString();
  const sessionOf = (run: string): string => JSON.parse(readFileSync(join(s.repo, "runs", run, "run.json"), "utf8")).session;

  return {
    ...s,
    project(name) {
      const dir = join(s.work, "dev", name);
      mkdirSync(dir, { recursive: true });
      s.git(dir, "init", "-q", "-b", "main");
      s.git(dir, "commit", "-q", "--allow-empty", "-m", "base");
      return dir;
    },
    brief: (goal, more = "") => `title: ${goal}\nชนิด: bug\nขนาด: เล็ก\nเป้าหมาย: ${goal} ทุกครั้ง\nอ้างอิง: src/save.ts\nห้าม: เพิ่ม dependency\nเสร็จเมื่อ: กดแล้วบันทึก\nลงที่: push branch นี้เท่านั้น\nอาการ: กดแล้วเงียบ\nทำซ้ำที่: ในเครื่อง ด้วย test\nคงไว้: หน้ารายการ${more ? `\n${more}` : ""}`,
    dispatch(project, slug, brief, chat = "") {
      const r = s.twin(["dispatch", project, slug], brief, { CLAUDE_CODE_SESSION_ID: chat });
      const id = r.out.match(/ส่งแล้ว (\S+)/)?.[1];
      if (!id) throw new Error(r.err || r.out);
      return id;
    },
    finish(slug, report) {
      writeFileSync(join(ctl, `${slug}.tmp`), JSON.stringify(report));
      renameSync(join(ctl, `${slug}.tmp`), join(ctl, `${slug}.next.json`));
    },
    async reviewed(run) {
      const turns = join(s.repo, "runs", run);
      const exit = () => readdirSync(turns).filter((f) => f.startsWith("turn-")).sort().map((f) => join(turns, f, "exit")).at(-1)!;
      for (const end = Date.now() + 10_000 * SLOW; !existsSync(exit()); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`${run} never finished`);
      await Bun.sleep(300);
      const old = new Date(Date.now() - 3_600_000);
      utimesSync(exit(), old, old);
    },
    sessionOf,
    prompts: (slug) => (existsSync(join(ctl, `${slug}.prompts`)) ? readFileSync(join(ctl, `${slug}.prompts`), "utf8") : ""),
    say(run, text, subs = []) {
      const session = sessionOf(run);
      const line = (content: unknown[]) => `${JSON.stringify({ type: "assistant", timestamp: at(), message: { content } }).replaceAll('"type": "', '"type":"')}\n`;
      writeFileSync(join(transcripts, `${session}.jsonl`), line([{ type: "tool_use", name: "Read" }]) + line([{ type: "text", text }]));
      const dir = join(transcripts, session, "subagents");
      mkdirSync(dir, { recursive: true });
      for (const a of subs) {
        writeFileSync(join(dir, `${a.id}.meta.json`), JSON.stringify({ agentType: a.type ?? "general-purpose", description: a.title, finished: !a.isRunning }));
        writeFileSync(join(dir, `${a.id}.jsonl`), line([{ type: "text", text: "Reading" }]) + Array.from({ length: a.calls }, (_, i) => line([{ type: "tool_use", name: "Bash", input: a.now && i === a.calls - 1 ? { command: "true", description: a.now } : { command: "true" } }])).join(""));
      }
    },
    worked(run, { startedMinutesAgo, rows }) {
      const turns = join(s.repo, "runs", run);
      const started = new Date(Date.now() - startedMinutesAgo * 60_000);
      utimesSync(join(turns, readdirSync(turns).filter((f) => existsSync(join(turns, f, "pid"))).sort().at(-1)!, "pid"), started, started);
      const line = (minutesAgo: number, content: unknown) => `${JSON.stringify({ type: "assistant", timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(), message: { content: [content] } })}\n`;
      writeFileSync(join(transcripts, `${sessionOf(run)}.jsonl`), rows.map((r) => line(r.minutesAgo, r.says ? { type: "text", text: r.says } : { type: "tool_use", name: "Bash", input: { command: r.runs } })).join(""));
    },
    steps(run, tasks, minutesAgo = 0) {
      const dir = join(s.home, ".claude/tasks", sessionOf(run));
      mkdirSync(dir, { recursive: true });
      const at = new Date(Date.now() - minutesAgo * 60_000);
      for (const [i, t] of tasks.entries()) {
        const file = join(dir, `${i + 1}.json`);
        writeFileSync(file, JSON.stringify({ id: `${i + 1}`, ...t }));
        utimesSync(file, at, at);
      }
    },
    chats: (open) => {
      writeFileSync(join(ctl, "agents.json"), JSON.stringify(open.map((c, i) => ({ pid: 900_000 + i, sessionId: c.id, name: c.name, status: "idle", cwd: c.cwd ?? realpathSync(s.repo), kind: "interactive" }))));
      for (const c of open) writeFileSync(join(transcripts, `${c.id}.jsonl`), `${JSON.stringify({ type: "custom-title", customTitle: c.name })}\n`);
    },
    hideChats: () => writeFileSync(join(ctl, "agents.json"), "{ half"),
    chatRow: (chat, row) => appendFileSync(join(transcripts, `${chat}.jsonl`), `${JSON.stringify({ timestamp: at(), ...row })}\n`),
    async serve(port = freePort()) {
      const p = Bun.spawn([process.execPath, "twin.ts", "web", "--port", String(port)], {
        cwd: s.repo,
        env: { ...process.env, HOME: s.home, USERPROFILE: s.home, PATH: systemPath(s.bin), CLAUDE_CODE_SESSION_ID: "someone-elses-session", TWIN_LANG: "", ...GIT_ID },
        stdout: "pipe",
        stderr: "pipe",
      });
      const reader = p.stdout.getReader();
      const first = await reader.read();
      const url = new TextDecoder().decode(first.value).match(/http:\/\/\S+/)?.[0];
      if (!url) throw new Error(await new Response(p.stderr).text());
      return {
        url,
        async stop() {
          if (!isWindows || !(await stopWeb(url))) p.kill("SIGTERM");
          return p.exited;
        },
      };
    },
    remove() {
      rmSync(ctl, { recursive: true, force: true });
      s.remove();
    },
  };
}
