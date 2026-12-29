import { existsSync, linkSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

export const isWindows = process.platform === "win32";
export const SLOW = isWindows ? 4 : 1;
const WINDOWS = process.env["SystemRoot"] ?? "C:\\Windows";
const GIT_HOME = "C:\\Program Files\\Git";
function gitRoot(): string {
  for (let dir = dirname(Bun.which("git") ?? GIT_HOME); dirname(dir) !== dir; dir = dirname(dir)) if (existsSync(join(dir, "cmd", "git.exe")) && existsSync(join(dir, "bin", "sh.exe"))) return dir;
  return GIT_HOME;
}
const gitDir = () => join(gitRoot(), "cmd");
const shell = () => join(gitRoot(), "bin", "sh.exe");

const systemDirs = () => (isWindows ? [gitDir(), join(WINDOWS, "System32"), WINDOWS, join(WINDOWS, "System32\\WindowsPowerShell\\v1.0")] : ["/usr/bin", "/bin"]);
export const systemPath = (...first: string[]) => [...first, ...systemDirs()].join(delimiter);
export const REAL_GIT = isWindows ? join(gitDir(), "git.exe").replaceAll("\\", "/") : "/usr/bin/git";

export const workDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return isWindows ? realpathSync.native(dir) : dir;
};
export const removeDir = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
export const canLinkFiles = !isWindows || linksFiles();
export const linkDir = (target: string, at: string) => symlinkSync(target, at, isWindows ? "junction" : "dir");

function linksFiles(): boolean {
  const dir = workDir("twin-link-");
  try {
    symlinkSync("target", join(dir, "link"));
    return true;
  } catch {
    return false;
  } finally {
    removeDir(dir);
  }
}

const LAUNCHER = `
const script = process.execPath.replace(/\\.exe$/i, ".sh");
const p = Bun.spawn([process.env.TWIN_TEST_SHELL, script, ...process.argv.slice(2)], { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
process.exit(await p.exited);
`;
let built: string | null = null;
function launcher(): string {
  if (built) return built;
  const dir = workDir("twin-launcher-");
  writeFileSync(join(dir, "launcher.ts"), LAUNCHER.replace("process.env.TWIN_TEST_SHELL", JSON.stringify(shell())));
  const r = Bun.spawnSync([process.execPath, "build", "--compile", join(dir, "launcher.ts"), "--outfile", join(dir, "launcher.exe")]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return (built = join(dir, "launcher.exe"));
}

export function stub(dir: string, name: string, script: string) {
  if (!isWindows) return writeFileSync(join(dir, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  writeFileSync(join(dir, `${name}.sh`), `${script}\n`);
  rmSync(join(dir, `${name}.exe`), { force: true });
  linkSync(launcher(), join(dir, `${name}.exe`));
}

export const unstub = (dir: string, name: string) => (isWindows ? [`${name}.exe`, `${name}.sh`] : [name]).forEach((file) => rmSync(join(dir, file)));
