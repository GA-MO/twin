import { $ } from "bun";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { HOME, ROOT } from "./profile.ts";
import { tr } from "./lang.ts";

export function shell(): string {
  const found = Bun.which("sh");
  if (found || process.platform !== "win32") return found ?? "sh";
  const git = Bun.which("git");
  const beside = git ? ["../bin/sh.exe", "../../bin/sh.exe"].map((at) => join(dirname(git), at)).find(existsSync) : undefined;
  if (!beside) throw new Error(tr("ไม่พบ sh ในเครื่องนี้: ติดตั้ง Git for Windows จาก git-scm.com", "sh is not on this computer: install Git for Windows from git-scm.com"));
  return beside;
}

export const commandOf = (pid: number): string =>
  Bun.spawnSync(process.platform === "win32" ? ["powershell", "-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`] : ["ps", "-ww", "-o", "command=", "-p", String(pid)]).stdout.toString();

const stopTreeOnWindows = (pid: number) => Bun.spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore" });

export async function stopWithChildren(pid: number): Promise<void> {
  if (process.platform === "win32") return void stopTreeOnWindows(pid);
  await $`pkill -P ${pid}`.quiet().nothrow();
  try {
    process.kill(pid);
  } catch {}
}

export async function stopGroup(pid: number): Promise<void> {
  if (process.platform === "win32") return void stopTreeOnWindows(pid);
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    await stopWithChildren(pid);
  }
}

const POWERSHELL_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";
const WINDOWS_NOTICE = `$ErrorActionPreference = 'Stop'
$manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$toast = $manager::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$lines = $toast.GetElementsByTagName('text')
[void]$lines.Item(0).AppendChild($toast.CreateTextNode($env:TWIN_NOTICE_TITLE))
[void]$lines.Item(1).AppendChild($toast.CreateTextNode($env:TWIN_NOTICE_TEXT))
$manager::CreateToastNotifier('${POWERSHELL_ID}').Show([Windows.UI.Notifications.ToastNotification]::new($toast))`;

function noticeCommand(title: string, text: string): [string, ...string[]] {
  if (process.platform === "darwin") return ["osascript", "-e", "on run words", "-e", "display notification (item 2 of words) with title (item 1 of words)", "-e", "end run", "--", title, text];
  if (process.platform === "win32") return ["powershell", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_NOTICE];
  return ["notify-send", "--", title, text];
}

export async function notify(title: string, text: string): Promise<boolean> {
  const command = noticeCommand(title, text);
  if (!Bun.which(command[0])) return false;
  const env = { ...process.env, TWIN_NOTICE_TITLE: title, TWIN_NOTICE_TEXT: text };
  return (await Bun.spawn(command, { env, stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true }).exited) === 0;
}

type Job = { command: "sync" | "daily"; minutes?: number; at?: { hour: number; minute: number } };

export const SYNC_MINUTES = 10;
export const DAILY_AT = { hour: 8, minute: 30 };

const JOBS: Job[] = [
  { command: "sync", minutes: SYNC_MINUTES },
  { command: "daily", at: DAILY_AT },
];

const about = (j: Job) => (j.minutes ? tr(`sync ทุก ${j.minutes} นาที`, `sync every ${j.minutes} minutes`) : `daily ${String(j.at!.hour).padStart(2, "0")}:${String(j.at!.minute).padStart(2, "0")}`);

const KEY = `twin-${new Bun.CryptoHasher("sha1").update(ROOT).digest("hex").slice(0, 8)}`;
const label = (j: Job) => `${KEY}.${j.command}`;
const log = (j: Job) => join(ROOT, "state", `${j.command}.log`);
export function resolveClaude(found: string | null, platform: string, exists: (path: string) => boolean): string {
  if (!found) return "claude";
  if (platform !== "win32" || !/\.(cmd|bat)$/i.test(found)) return found;
  const exe = join(dirname(found), "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  return exists(exe) ? exe : found;
}

export const claudeBin = () => resolveClaude(Bun.which("claude"), process.platform, existsSync);

const searchPath = () => [...new Set([dirname(process.execPath), dirname(Bun.which("claude") ?? "/usr/local/bin/claude"), dirname(Bun.which("gh") ?? "/usr/local/bin/gh"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const sq = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

function plist(j: Job): string {
  const schedule = j.minutes
    ? `<key>StartInterval</key><integer>${j.minutes * 60}</integer><key>RunAtLoad</key><true/>`
    : `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${j.at!.hour}</integer><key>Minute</key><integer>${j.at!.minute}</integer></dict>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label(j)}</string>
  <key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(join(ROOT, "twin.ts"))}</string><string>${j.command}</string></array>
  <key>WorkingDirectory</key><string>${xml(ROOT)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(searchPath())}</string><key>HOME</key><string>${xml(HOME)}</string></dict>
  ${schedule}
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>${xml(log(j))}</string>
  <key>StandardErrorPath</key><string>${xml(log(j))}</string>
</dict></plist>
`;
}

const cronLine = (j: Job) => {
  const when = j.minutes ? `*/${j.minutes} * * * *` : `${j.at!.minute} ${j.at!.hour} * * *`;
  const run = `cd ${sq(ROOT)} && PATH=${sq(searchPath())} ${sq(process.execPath)} twin.ts ${j.command} >> ${sq(log(j))} 2>&1`;
  return `${when} ${run.replaceAll("%", "\\%")} # ${KEY}`;
};

async function launchd(load: boolean): Promise<string[]> {
  const domain = `gui/${process.getuid?.()}`;
  const out: string[] = [];
  for (const j of JOBS) {
    const file = join(HOME, "Library/LaunchAgents", `${label(j)}.plist`);
    await Bun.write(file, plist(j));
    if (load) {
      await $`launchctl bootout ${domain}/${label(j)}`.quiet().nothrow();
      await $`launchctl bootstrap ${domain} ${file}`.quiet();
    }
    out.push(`${load ? tr("ติดตั้ง", "installed") : tr("เขียน", "wrote")} ${label(j)} · ${about(j)}${load ? "" : tr(` · ยังไม่ load: launchctl bootstrap ${domain} ${file}`, ` · not loaded: launchctl bootstrap ${domain} ${file}`)}`);
  }
  return out;
}

async function cron(load: boolean): Promise<string[]> {
  const lines = JOBS.map(cronLine);
  if (!load) return [tr("ยังไม่ได้ลง crontab เพิ่มบรรทัดนี้เอง (crontab -e):", "Not in crontab yet. Add these lines yourself (crontab -e):"), ...lines];
  if (!Bun.which("crontab")) return [tr("ไม่มี crontab: ตั้งตารางเวลาเองให้รันบรรทัดนี้", "No crontab: schedule these lines yourself"), ...lines];
  const current = await $`crontab -l`.quiet().nothrow();
  if (current.exitCode !== 0 && !/no crontab/i.test(current.stderr.toString())) throw new Error(tr(`อ่าน crontab ไม่ได้: ${current.stderr.toString().trim()}`, `could not read the crontab: ${current.stderr.toString().trim()}`));
  const kept = (current.exitCode === 0 ? current.text() : "").split("\n").filter((l) => !l.endsWith(`# ${KEY}`));
  while (kept.length && kept.at(-1) === "") kept.pop();
  await $`crontab - < ${new Response([...kept, ...lines, ""].join("\n"))}`.quiet();
  return JOBS.map((j) => `${tr("ติดตั้ง", "installed")} cron · ${about(j)}`);
}

async function schtasks(load: boolean): Promise<string[]> {
  const out: string[] = [];
  for (const j of JOBS) {
    const task = label(j);
    const run = `cmd /c cd /d "${ROOT}" && "${process.execPath}" twin.ts ${j.command} >> "${log(j)}" 2>&1`;
    const when = j.minutes ? ["/SC", "MINUTE", "/MO", String(j.minutes)] : ["/SC", "DAILY", "/ST", `${String(j.at!.hour).padStart(2, "0")}:${String(j.at!.minute).padStart(2, "0")}`];
    const args = ["schtasks", "/Create", "/F", "/TN", task, "/TR", run, ...when];
    if (!load) {
      out.push(`${tr("ยังไม่ได้ติดตั้ง", "not installed")}: ${args.join(" ")}`);
      continue;
    }
    const r = Bun.spawnSync(args);
    out.push(r.exitCode === 0 ? `${tr("ติดตั้ง", "installed")} ${task} · ${about(j)}` : tr(`ติดตั้ง ${task} ไม่ได้: `, `could not install ${task}: `) + r.stderr.toString().trim());
  }
  return out;
}

export async function removeSchedule(load: boolean): Promise<string[]> {
  const out: string[] = [];
  if (process.platform === "darwin") {
    for (const j of JOBS) {
      const file = join(HOME, "Library/LaunchAgents", `${label(j)}.plist`);
      if (load) await $`launchctl bootout ${`gui/${process.getuid?.()}/${label(j)}`}`.quiet().nothrow();
      if (existsSync(file)) {
        rmSync(file);
        out.push(tr(`เอา ${label(j)} ออก`, `removed ${label(j)}`));
      }
    }
  } else if (process.platform === "win32") {
    if (load) for (const j of JOBS) if (Bun.spawnSync(["schtasks", "/Delete", "/F", "/TN", label(j)]).exitCode === 0) out.push(tr(`เอา ${label(j)} ออก`, `removed ${label(j)}`));
  } else if (load && Bun.which("crontab")) {
    const current = await $`crontab -l`.quiet().nothrow();
    const lines = current.exitCode === 0 ? current.text().split("\n") : [];
    if (lines.some((l) => l.endsWith(`# ${KEY}`))) {
      await $`crontab - < ${new Response(lines.filter((l) => !l.endsWith(`# ${KEY}`)).join("\n"))}`.quiet();
      out.push(tr("เอาบรรทัด cron ออก", "removed the cron lines"));
    }
  }
  return out;
}

export async function scheduleInstalled(): Promise<boolean> {
  const sync = JOBS[0]!;
  if (process.platform === "darwin") return existsSync(join(HOME, "Library/LaunchAgents", `${label(sync)}.plist`));
  if (process.platform === "win32") return Bun.spawnSync(["schtasks", "/Query", "/TN", label(sync)]).exitCode === 0;
  if (!Bun.which("crontab")) return false;
  const current = await $`crontab -l`.quiet().nothrow();
  return current.exitCode === 0 && current.text().split("\n").some((l) => l.endsWith(`# ${KEY}`));
}

export async function installSchedule(load: boolean): Promise<string[]> {
  mkdirSync(join(ROOT, "state"), { recursive: true });
  if (process.platform === "darwin") return launchd(load);
  if (process.platform === "win32") return schtasks(load);
  return cron(load);
}
