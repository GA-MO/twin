import { cpSync, existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { linkDir, removeDir, stub, systemPath, workDir } from "./system.ts";

const SOURCE = dirname(import.meta.dir);
const SLOW_MS = 20_000;

export const STUB_NO_VERIFIER = 'case "$*" in *dontAsk*) exit 0;; esac';
export const STUB_LEDGER = String.raw`prompt=$(cat); ledger=$(printf '%s\n' "$prompt" | sed -n 's/^- \([dsrkcm][0-9][0-9]*\): .*/{"ask":"\1","where":"stub","how":"stub","evidence":"measured","result":"pass"}/p' | paste -sd, -)`;
export const withLedger = (json: string) => `${json.slice(0, -2)},"ledger":['"\${STUB_LEDGER_ROWS:-$ledger}"']}}`;

export const GIT_ID = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

export type Sandbox = {
  work: string;
  repo: string;
  home: string;
  bin: string;
  twin(args: string[], stdin?: string, extra?: Record<string, string>): { code: number; out: string; err: string };
  git(dir: string, ...args: string[]): string;
  write(rel: string, content: string): string;
  remove(): void;
};

export function sandbox(prefix: string, source = SOURCE): Sandbox {
  const work = workDir(prefix);
  const repo = join(work, "repo");
  const home = join(work, "home");
  const bin = join(work, "bin");
  const files = Bun.spawnSync(["git", "-C", source, "ls-files", "--cached", "--others", "--exclude-standard"]).stdout.toString().split("\n").filter((f) => f && f !== "node_modules");
  for (const f of files) if (existsSync(join(source, f)) && !lstatSync(join(source, f)).isSymbolicLink()) cpSync(join(source, f), join(repo, f), { recursive: true });
  mkdirSync(repo, { recursive: true });
  linkDir(join(SOURCE, "node_modules"), join(repo, "node_modules"));
  for (const dir of [".claude", "AppData/Local", "AppData/Roaming"]) mkdirSync(join(home, dir), { recursive: true });
  mkdirSync(bin, { recursive: true });
  stub(bin, "osascript", "");
  stub(bin, "getconf", `echo '${join(home, "T")}/'`);
  const env = (extra: Record<string, string>) => ({ ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData/Local"), PATH: systemPath(bin), CLAUDE_CODE_SESSION_ID: "", TWIN_LANG: "th", TZ: Intl.DateTimeFormat().resolvedOptions().timeZone, ...extra });
  return {
    work,
    repo,
    home,
    bin,
    twin(args, stdin = "", extra = {}) {
      const began = Date.now();
      const r = Bun.spawnSync([process.execPath, join(repo, "twin.ts"), ...args], { cwd: repo, env: env(extra), stdin: new Blob([stdin]) });
      if (Date.now() - began > SLOW_MS) console.warn(`twin ${args.join(" ")} took ${Date.now() - began} ms, and ended with:\n${r.stdout.toString().trim().split("\n").slice(-14).join("\n")}`);
      return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
    },
    git(dir, ...args) {
      return Bun.spawnSync(["git", "-C", dir, ...args], { env: { ...process.env, ...GIT_ID, HOME: home } }).stdout.toString().trim();
    },
    write(rel, content) {
      const p = join(repo, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    },
    remove: () => removeDir(work),
  };
}
