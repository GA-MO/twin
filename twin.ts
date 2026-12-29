import { $ } from "bun";
import { z } from "zod";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { BACKUP_LOG, backupRemote, conflictFiles, joinBackup, logBackup, otherMachines, snapshot, type Snapshot } from "./lib/backup.ts";
import { filesAlert, type FilesSync, syncFiles, type SyncOptions } from "./lib/files.ts";
import { renderBrief, renderTodo, type Viewer } from "./lib/brief.ts";
import { secretNames } from "./lib/briefs.ts";
import { clean, trimLogs } from "./lib/clean.ts";
import { loadOwnerCommand, runOwnerCommand } from "./lib/command.ts";
import { ORDER_FLAG } from "./lib/decisions.ts";
import { clearCollector, collectorNames, enabledCollectors, type Fragment, isDue, isEnabled, loadCollector, ownerCollectors, readFragments, runCollector, runIsolated, unmetRequirement } from "./lib/collector.ts";
import { approvedNote, GATES, type Gate } from "./lib/contract.ts";
import { claim, close, claudeProblem, describe, drain, followup, handle, listRuns, markTold, markVerify, notifyDone, parsePick, queueChecks, readRun, start, summarize, thisSession, verifyTurn, waitFor } from "./lib/dispatch.ts";
import { before as evalBefore, evalNow, full as evalFull, gate as evalGate } from "./lib/evalgate.ts";
import { ownerFiles, shown as shownFile } from "./lib/extensions.ts";
import { readIdentity, renderIdentity } from "./lib/identity.ts";
import { isMainMachine, readMachine } from "./lib/machine.ts";
import { MODE_CROWDED_SHARE, MODE_MAX_CHARS, crowded, longestSections, markLoaded, outsideNotice, oversize, refreshMode, writeMode } from "./lib/mode.ts";
import { faultsIn, NOTES_DIR, notesSince, saidOf } from "./lib/notes.ts";
import { notify, scheduleInstalled } from "./lib/os.ts";
import { firstSegment, inside } from "./lib/paths.ts";
import { draftDuePlans } from "./lib/plans.ts";
import { badFiles } from "./lib/bad-files.ts";
import { findChrome } from "./lib/chrome.ts";
import { ownLooks } from "./lib/look-file.ts";
import { isOpenName, OPEN, readOpen } from "./lib/open/index.ts";
import { faceOf, LOOKS } from "./lib/looks.ts";
import { runMod } from "./lib/mod-run.ts";
import { modLog, modNames, modRestore, modSave } from "./lib/mod-versions.ts";
import { turn } from "./lib/mod-turn.ts";
import { offWidgets } from "./lib/mod-off.ts";
import { badLooks, isAskSource, isDraft, isSource, PAGE_NAME, readPages, refreshPages, resumePage } from "./lib/mods.ts";
import { MAX_RUNS_CEILING, PROFILE_FILE, READ_ROOT, ROOT, defaultSources, loadProfile, readProfile, writeProfile, Profile } from "./lib/profile.ts";
import { scaffold, templates } from "./lib/scaffold.ts";
import { SECRET_NAME, setSecret } from "./lib/secrets.ts";
import { exportFile } from "./lib/transcript.ts";
import { update, whatsNew } from "./lib/update.ts";
import { doctor, doctorAlert, doctorUsage, parseTiers, type Tier } from "./lib/doctor.ts";
import { VERSION } from "./lib/version.ts";
import { diff as versionDiff, log as versionLog, restore as restoreVersion } from "./lib/versions.ts";
import { stepsReport } from "./collectors/audit.ts";
import { liveSessions, ownerIsGone } from "./lib/sessions.ts";
import { LANGS, tr } from "./lib/lang.ts";
import { checkSkills, renderFindings } from "./lib/skills.ts";
import { evalTriggers } from "./evals/triggers.ts";
import { decline } from "./lib/patterns.ts";
import { dropModeLinks, healMods, isScope, setup, skillNotices, uninstall } from "./lib/setup.ts";
import { BROWSER_REASON, BROWSER_TOOLS, bashDenial } from "./lib/guard-bash.ts";

function flag(args: string[], name: string): string | null {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const value = args[i + 1] ?? "";
  args.splice(i, 2);
  return value;
}

function stepsCmd(rest: string[], now = new Date()): string {
  const args = [...rest];
  const since = flag(args, "--since");
  if (args.length) throw new Error(tr(`audit steps ไม่รู้จัก ${args.join(" ")} · ใช้ audit steps [--since YYYY-MM-DD]`, `audit steps does not know ${args.join(" ")} · use audit steps [--since YYYY-MM-DD]`));
  if (since === null) return stepsReport(now).join("\n");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(since) ? new Date(`${since}T00:00:00`) : null;
  if (!from || Number.isNaN(from.getTime()) || from.toLocaleDateString("sv-SE") !== since) throw new Error(tr(`--since ต้องเป็นวันที่จริงแบบ YYYY-MM-DD (ได้ "${since}")`, `--since must be a real date as YYYY-MM-DD (got "${since}")`));
  if (from > now) throw new Error(tr(`--since ${since} ยังไม่ถึง · ใส่วันที่ไม่เกินวันนี้`, `--since ${since} is in the future · use today or earlier`));
  return stepsReport(now, { date: from, label: since }).join("\n");
}

function parseGates(csv: string | null): Gate[] {
  if (!csv) return [];
  const gates = csv.split(",").map((g) => g.trim());
  const bad = gates.filter((g) => !(GATES as readonly string[]).includes(g));
  if (bad.length) throw new Error(tr(`gate ไม่รู้จัก: ${bad.join(",")} (มี: ${GATES.join(",")})`, `unknown gate: ${bad.join(",")} (known: ${GATES.join(",")})`));
  return gates as Gate[];
}

async function dispatch(args: string[]) {
  const [project, slug] = args;
  if (!project || !slug) throw new Error(tr("ใช้: dispatch <project> <slug> < brief", "usage: dispatch <project> <slug> < brief"));
  const task = (await Bun.stdin.text()).trim();
  if (!task) throw new Error(tr("ต้องส่ง brief ทาง stdin", "the brief must come on stdin"));
  const v = await start(project, slug, task);
  console.log(tr(`ส่งแล้ว ${v.id} · ${v.worktree} · ${v.branch} จาก ${v.base} · port ${v.port}\nรอผล: bun twin.ts wait ${v.id}`, `Sent ${v.id} · ${v.worktree} · ${v.branch} from ${v.base} · port ${v.port}\nfor the result: bun twin.ts wait ${v.id}`));
}

async function runs(args: string[]) {
  if (args[0] === "--json") {
    const live = liveSessions();
    console.log(JSON.stringify({ runs: listRuns().filter((v) => v.status !== "closed").map((v) => summarize(v, live)) }));
    return;
  }
  if (args[0]) return console.log(describe(readRun(args[0])));
  const open = listRuns().filter((v) => v.status !== "closed");
  const session = thisSession();
  const live = open.some((v) => v.owner) ? liveSessions() : null;
  const others = open.filter((v) => v.owner && v.owner !== session && !ownerIsGone(v.owner, live));
  const mine = open.filter((v) => !others.includes(v));
  if (!open.length) return console.log(tr("ไม่มีงานที่เปิดอยู่", "No open jobs"));
  console.log([...mine.map(describe), ...(others.length ? [tr(`จาก session อื่น (ดูได้ ทำต่อด้วย --take):\n${others.map((v) => `- ${v.id} · ${v.status}`).join("\n")}`, `From other sessions (read only; carry on with --take):\n${others.map((v) => `- ${v.id} · ${v.status}`).join("\n")}`)] : [])].join("\n\n"));
}

const HookInput = z.object({ session_id: z.string(), source: z.string().optional(), prompt: z.string().optional(), cwd: z.string().optional() });
const BRIEF_SESSIONS_TIMEOUT_MS = 3_000;
const COMPACTED = "This session was just compacted. The mode is still loaded in full through CLAUDE.md, but every skill invoked before the compaction (pstack:poteto-mode, a playbook, dispatch, improve) is gone from context: invoke again, before the next tool call, each skill the current task still runs under.";

async function hookInput(): Promise<z.infer<typeof HookInput> | null> {
  if (process.stdin.isTTY) return null;
  const text = await Promise.race([Bun.stdin.text(), Bun.sleep(300).then(() => "")]);
  process.stdin.destroy();
  try {
    return HookInput.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

function viewer(session: string | null, fragments: Fragment[]): Viewer {
  const owners = fragments.some((f) => f.owned?.length || f.items.some((i) => i.owner));
  const live = owners ? liveSessions(BRIEF_SESSIONS_TIMEOUT_MS) : null;
  return { session, isOther: (owner) => owner !== session && !ownerIsGone(owner, live) };
}

async function followupCmd(args: string[]) {
  const approve = parseGates(flag(args, "--approve"));
  const secretFlag = flag(args, "--secret");
  if (secretFlag !== null && !secretFlag.trim()) throw new Error(tr("--secret ต้องตามด้วยชื่อ secret เช่น --secret replicate-key", "--secret needs a secret name, such as --secret replicate-key"));
  const secrets = secretNames(secretFlag ?? "");
  const take = args.includes("--take");
  const picks: string[] = [];
  const rest = args.filter((a, i) => {
    if (a === "--take") return false;
    if (a === "--pick") {
      const v = args[i + 1];
      if (!v || v.startsWith("--")) throw new Error(tr("--pick ต้องตามด้วย <lock>=<แบบ> เช่น --pick l1=B", "--pick needs <lock>=<option>, such as --pick l1=B"));
      picks.push(v);
      return false;
    }
    return args[i - 1] !== "--pick";
  });
  const lead = (name: string) => {
    const at = rest.slice(0, 3).indexOf(name);
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  };
  const fix = lead("--fix");
  lead(ORDER_FLAG);
  const [id, ...message] = rest;
  if (!id) throw new Error(tr("ใช้: followup <id> [--owner] [--fix] [--approve push,shared-write,delete] [--secret <name>[,<name>]] [--pick l1=B] [--take] <ข้อความ | < stdin>", "usage: followup <id> [--owner] [--fix] [--approve push,shared-write,delete] [--secret <name>[,<name>]] [--pick l1=B] [--take] <message | < stdin>"));
  const text = message.join(" ").trim() || (process.stdin.isTTY || picks.length ? "" : (await Bun.stdin.text()).trim());
  if (!text && !picks.length) throw new Error(tr("ต้องมีข้อความ ทาง argument หรือ stdin", "a message is needed, as an argument or on stdin"));
  const { queued, view } = await followup(id, approve, text, { take, secrets, fix, picks: picks.map(parsePick) });
  console.log(queued ? tr(`เข้าคิวแล้ว จะส่งต่อทันทีที่ turn ${view.turn} จบ · รอผล: bun twin.ts wait ${id}`, `Queued, goes out as soon as turn ${view.turn} ends · for the result: bun twin.ts wait ${id}`) : tr(`ส่ง turn ${view.turn} แล้ว · รอผล: bun twin.ts wait ${id}`, `Sent turn ${view.turn} · for the result: bun twin.ts wait ${id}`));
}

async function closeCmd(args: string[]) {
  const discard = args.includes("--discard");
  const stop = args.includes("--stop");
  const take = args.includes("--take");
  const id = args.find((a) => !a.startsWith("--"));
  if (!id) throw new Error(tr("ใช้: close <id> [--discard] [--stop] [--take]", "usage: close <id> [--discard] [--stop] [--take]"));
  console.log(await close(id, { discard, stop, take, dropUnmergedRemote: discard }));
}

const GUARDED_DIRS = ["state", "runs", "journal"].map((d) => join(ROOT, d));

function consentLine({ sources }: Profile): string {
  const all: [string, boolean][] = [
    [tr("prompt ที่คุณพิมพ์ใน Claude Code", "the prompts you type in Claude Code"), sources.claudeCode],
    [tr("ประวัติ claude.ai", "your claude.ai history"), sources.claudeAi !== null],
    [tr("commit ของคุณใน git", "your git commits"), sources.git],
  ];
  const waiting = all.filter(([, on]) => !on).map(([what]) => what);
  const reading = all.filter(([, on]) => on).map(([what]) => what);
  if (!waiting.length) return tr(`อ่านได้ตามที่คุณยินยอมแล้ว: ${reading.join(", ")} · ดูหรือถอนได้ด้วย bun twin.ts consent`, `reading what you agreed to: ${reading.join(", ")} · see or withdraw with bun twin.ts consent`);
  return tr(
    `ยังไม่อ่าน ${waiting.join(", ")} จนกว่าคุณจะตอบว่าให้อ่านตอน onboard${reading.length ? ` · อ่านอยู่แล้ว: ${reading.join(", ")}` : ""} · ดูหรือเปลี่ยนได้ด้วย bun twin.ts consent`,
    `not reading ${waiting.join(", ")} until you say yes during onboard${reading.length ? ` · already reading: ${reading.join(", ")}` : ""} · see or change with bun twin.ts consent`,
  );
}

async function syncIsolated(names: string[]) {
  await Promise.all(names.map(async (name) => console.log(await runIsolated(name))));
}

async function syncNow(names: string[]) {
  const now = new Date();
  const wanted: string[] = [];
  for (const name of names) if (!isSource(name) || isDue(await loadCollector(name), name, now)) wanted.push(name);
  await syncIsolated(wanted);
}

async function guarded(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    console.log(`mods: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function sync(names: string[]) {
  const profile = loadProfile();
  if (names.length) {
    if (names.some(isSource)) await refreshPages();
    for (const n of names) console.log(`${n}: ${await runCollector(n, profile)}`);
    return;
  }
  await guarded(refreshPages);
  const now = new Date();
  const due: string[] = [];
  const enabled = await enabledCollectors(profile);
  for (const name of collectorNames()) if (!enabled.includes(name)) await clearCollector(name);
  for (const name of enabled) if (isDue(await loadCollector(name), name, now)) due.push(name);
  const asks = due.filter(isAskSource);
  const rest = due.filter((name) => !asks.includes(name));
  if (rest.length) await syncIsolated(rest);
  else if (!asks.length) console.log(tr("ไม่มี collector ที่ถึงรอบ", "No collector is due"));
  await guarded(() => turn(MOD_WAIT_MS));
  if (!existsSync(BACKUP_LOG) || Date.now() - statSync(BACKUP_LOG).mtimeMs >= BACKUP_EVERY_MS) for (const line of linesOf(await backup())) console.log(`backup: ${line}`);
  if (asks.length) await syncIsolated(asks);
}

const MOD_WAIT_MS = 30_000;
const BACKUP_EVERY_MS = 60 * 60 * 1000;
type Backup = Snapshot & { files: FilesSync };
async function backup(options: SyncOptions = {}): Promise<Backup> {
  const result = await snapshot();
  logBackup(result);
  return { ...result, files: result.offsite === "pushed" ? await syncFiles(options) : { state: "none" } };
}

const BY_HAND: SyncOptions = { say: console.log, isByHand: true };
const linesOf = ({ line, files }: Backup) => [line, ...(files.state === "none" ? [] : [files.line])];

async function daily() {
  const profile = loadProfile();
  await guarded(refreshPages);
  const enabled = await enabledCollectors(profile);
  await syncNow(enabled);
  console.log(await clean(false, profile.devRoot, profile.autoClean ? "all" : "runs"));
  for (const line of linesOf(await backup())) console.log(line);
  trimLogs();
  const plans = isMainMachine() ? await draftDuePlans(new Date()) : { started: [], failed: [] };
  for (const id of plans.started) console.log(tr(`ร่าง plan: ${id}`, `Drafting a plan: ${id}`));
  for (const f of plans.failed) console.log(tr(`ร่าง plan ไม่ได้: ${f}`, `Could not draft a plan: ${f}`));
  const fragments = readFragments(enabled);
  const items = fragments.flatMap((f) => f.items);
  const waiting = items.filter((i) => i.key.startsWith("runs:") && i.score >= 70).length;
  const disk = fragments.find((f) => f.name === "disk")?.body.match(/(?:ว่าง|free) (\S+)/i)?.[1];
  const headline = tr(`ต้องดู ${items.length} · รออนุมัติ ${waiting}${plans.started.length ? ` · ร่าง plan ${plans.started.length}` : ""}${disk ? ` · disk ว่าง ${disk}` : ""}`, `${items.length} to look at · ${waiting} to approve${plans.started.length ? ` · ${plans.started.length} plans drafted` : ""}${disk ? ` · ${disk} disk free` : ""}`);
  await notify(tr(`${profile.name} เช้านี้`, `${profile.name} this morning`), headline);
  console.log(headline);
}

function conflictAlert(): string | null {
  const files = conflictFiles();
  return files.length ? tr(`แก้ไฟล์เดียวกันจาก 2 เครื่อง ${files.length} ไฟล์ ฉบับที่ไม่ได้ใช้อยู่ใน profile/conflicts/: ${files.slice(0, 3).join(", ")} · ถามเจ้าของว่าเอาฉบับไหน รวมลงไฟล์จริง แล้วลบสำเนานั้น`, `${files.length} files were changed on 2 computers; the versions not in use are in profile/conflicts/: ${files.slice(0, 3).join(", ")} · ask the owner which to keep, merge it into the real file, then delete that copy`) : null;
}

async function joinMachine(url: string, isMain: boolean) {
  const prev = readProfile();
  const { snapshot: result, mainProfile } = await joinBackup(url, isMain);
  logBackup(result);
  console.log(`- ${result.line}`);
  if (result.offsite !== "pushed") throw new Error(tr("ยังเชื่อมไม่สำเร็จ รันคำสั่งเดิมซ้ำได้", "not joined yet; the same command can be run again"));
  const main = Profile.safeParse(mainProfile);
  if (!main.success) throw new Error(tr("อ่าน profile ของเครื่องหลักไม่ได้: อัปเดต twin ทั้ง 2 เครื่องให้เป็นรุ่นเดียวกันแล้วรันซ้ำ", "cannot read the main computer's profile: update twin to the same version on both computers, then run this again"));
  const { name, radar, onboarded, look, language, collectors } = main.data;
  const here = prev ?? { ...main.data, devRoot: null, sources: defaultSources(), autoClean: false, secretService: name, schedule: true, scope: "global" as const };
  if (prev && prev.name !== name) dropModeLinks(prev.name);
  writeProfile({ ...here, name, radar, onboarded, look, ...(language ? { language } : {}), collectors: { ...collectors, ...prev?.collectors }, secretService: prev?.secretService ?? prev?.name ?? name });
  const { log } = await setup({ name, devRoot: null, schedule: here.schedule ?? true, scope: null });
  for (const l of log) console.log(`- ${l}`);
  const files = await syncFiles(BY_HAND);
  if (files.state !== "none") console.log(`- ${files.line}${files.state === "failed" ? tr(" · แก้แล้วรัน bun twin.ts machines", " · fix it, then run bun twin.ts machines") : ""}`);
  console.log(tr(`\nเชื่อมแล้ว: ${name} ในเครื่องนี้ใช้ตัวตนและโน้ตชุดเดียวกับเครื่องหลัก · secret ต้องใส่ใหม่ในเครื่องนี้ · ${consentLine(loadProfile())}`, `\nJoined: ${name} on this computer uses the same identity and notes as the main one · secrets must be set again here · ${consentLine(loadProfile())}`));
}

async function identityVersions(sub: string, args: string[]) {
  const [version, ...rest] = args;
  if (sub === "log" && !version) return console.log(await versionLog());
  if (sub === "diff" && version && rest.length <= 1) return console.log(await versionDiff(version, rest[0]));
  const isAll = rest.includes("--all");
  const isValid = isAll ? rest.every((a) => a === "--all" || a === "--yes") : rest.length > 0 && !rest.some((a) => a.startsWith("--"));
  if (sub !== "restore" || !version || !isValid) throw new Error(tr("ใช้: identity log · identity diff <รุ่น> [<รุ่น>] · identity restore <รุ่น> <id ของข้อ หรือชื่อหัวข้อ> · identity restore <รุ่น> --all [--yes]", "usage: identity log · identity diff <version> [<version>] · identity restore <version> <id of the item, or a heading> · identity restore <version> --all [--yes]"));
  const result = await restoreVersion(version, isAll ? { all: true, isSure: rest.includes("--yes") } : { part: rest.join(" ") });
  if (result.state === "same") return console.log(tr("เหมือนที่ใช้อยู่แล้ว ไม่ได้เปลี่ยนอะไร", "Same as the one in use; nothing changed"));
  if (result.state === "unsure") throw new Error([tr("ยังไม่ได้ย้อน: ข้อที่เพิ่มหลังรุ่นนั้นจะหายไป", "Not restored: what was added after that version would be lost"), ...result.lines, tr("ถ้าเจ้าของตกลง ให้รันคำสั่งเดิมแล้วเติม --yes", "If the owner agrees, run the same command with --yes")].join("\n"));
  for (const line of result.lines) console.log(line);
  const { text } = writeMode();
  const tooLong = text ? oversize(text) : null;
  if (tooLong) console.error(tooLong);
}

async function machines(args: string[]) {
  const usage = tr("ใช้: machines [--deleted | --restore] · machines join <url ของ repo สำรอง> [--main]", "usage: machines [--deleted | --restore] · machines join <url of the backup repo> [--main]");
  const missing = args.length === 1 ? ({ "--deleted": "forget", "--restore": "restore" } as const)[args[0] ?? ""] : undefined;
  const isMain = args.includes("--main");
  const [sub, url, ...rest] = args.filter((a) => a !== "--main");
  if (sub === "join" && url && !url.startsWith("-") && !rest.length) return joinMachine(url, isMain);
  if ((sub && !missing) || isMain) throw new Error(usage);
  const result = await backup({ ...BY_HAND, ...(missing ? { missing } : {}) });
  const m = readMachine();
  const others = await otherMachines();
  console.log(tr(`เครื่องนี้: ${m?.id ?? "-"} · ${isMainMachine() ? "เครื่องหลัก" : "เครื่องเสริม"}`, `This computer: ${m?.id ?? "-"} · ${isMainMachine() ? "main" : "joined"}`));
  console.log(isMainMachine() ? tr(`เครื่องเสริม: ${others.join(", ") || "ยังไม่มี"}`, `Joined computers: ${others.join(", ") || "none yet"}`) : tr(`เครื่องเสริมอื่น: ${others.join(", ") || "ไม่มี"}`, `Other joined computers: ${others.join(", ") || "none"}`));
  for (const line of linesOf(result)) console.log(line);
  const unwritable = Object.keys(m?.unwritable ?? {});
  if (unwritable.length) console.log(tr(`⚠ เครื่องนี้เก็บไม่ได้ ${unwritable.length} ไฟล์ (ชื่อหรือชนิดไฟล์ใช้กับเครื่องนี้ไม่ได้ ยังอยู่ครบในเครื่องอื่น): ${unwritable.slice(0, 3).join(", ")}`, `⚠ ${unwritable.length} files cannot be kept on this computer (their name or type does not work here; the other computers have them all): ${unwritable.slice(0, 3).join(", ")}`));
  const alert = conflictAlert();
  if (alert) console.log(`⚠ ${alert}`);
  if (result.offsite === "failed") process.exit(1);
}

function canonical(p: string): string {
  const abs = resolve(p);
  if (existsSync(abs)) return realpathSync(abs);
  const parent = dirname(abs);
  return parent === abs ? abs : join(canonical(parent), basename(abs));
}

const deny = (reason: string) => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));

async function guard() {
  const input = JSON.parse(await Bun.stdin.text()) as { tool_name?: string; tool_input?: { file_path?: string; notebook_path?: string; command?: string } };
  if (BROWSER_TOOLS.test(input.tool_name ?? "")) {
    if (readProfile()?.capabilities?.browser === "baton") deny(BROWSER_REASON);
    return;
  }
  if (typeof input.tool_input?.command === "string") {
    const reason = bashDenial(input.tool_input.command);
    if (reason) deny(reason);
    return;
  }
  const raw = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!raw) return;
  const path = canonical(raw);
  const configured = readProfile()?.devRoot;
  const devRoot = configured ? canonical(configured) : null;
  const reason =
    relative(PROFILE_FILE, path) === ""
      ? tr("profile/twin.json แก้ผ่าน CLI เท่านั้น: bun twin.ts profile <key>=<value>", "profile/twin.json changes only through the CLI: bun twin.ts profile <key>=<value>")
      : GUARDED_DIRS.some((d) => inside(d, path))
        ? tr(`${firstSegment(ROOT, path)}/ เขียนได้เฉพาะ bun twin.ts: ใช้ \`bun twin.ts sync <name>\` แทนการแก้ไฟล์ตรง`, `${firstSegment(ROOT, path)}/ is written only by bun twin.ts: use \`bun twin.ts sync <name>\` instead of editing the file`)
        : devRoot && inside(devRoot, path) && !inside(ROOT, path)
          ? tr("แก้ไฟล์ใน project อื่นจากที่นี่ไม่ได้: ส่งงานผ่าน dispatch skill ให้ worker ทำใน worktree ของ project นั้น", "files of another project cannot be changed from here: send the work with the dispatch skill, so a worker does it in that project's worktree")
          : null;
  if (reason) deny(reason);
}

const NOTE_TOUCHED_MS = 15_000;

async function noteCheck() {
  const { tool_input: input } = JSON.parse(await Bun.stdin.text()) as { tool_input?: { file_path?: string; command?: string } };
  const isOnNotes = input?.command !== undefined ? input.command.includes("notes") : inside(canonical(NOTES_DIR), canonical(input?.file_path ?? ROOT));
  const bad = isOnNotes ? faultsIn(notesSince(Date.now() - NOTE_TOUCHED_MS)) : [];
  if (bad.length) console.log(JSON.stringify({ decision: "block", reason: `${tr("โน้ตที่เพิ่งเขียนต้องแก้ (รูปแบบอยู่ใน CLAUDE.md, Notes format)", "The note just written needs a fix (the format is in CLAUDE.md, Notes format)")}\n${bad.map((b) => saidOf(b.file, b.faults)).join("\n")}` }));
}

type BandAction = { kind: "answer"; id: string; take: boolean; text: string } | { kind: "approve"; id: string; take: boolean; gates: string } | { kind: "take"; id: string };

const RUN_ID = "(\\d{4}-\\d{4}-[a-z0-9-]+)";
const GATE_LIST = "([a-z-]+(?:, ?[a-z-]+)*)";
const BAND_ACTIONS: [RegExp, (m: RegExpMatchArray) => BandAction][] = [
  [new RegExp(`^Answer for ${RUN_ID}:([\\s\\S]*)$`), (m) => ({ kind: "answer", id: m[1]!, take: false, text: m[2]!.trim() })],
  [new RegExp(`^Take ${RUN_ID} into this session and answer:([\\s\\S]*)$`), (m) => ({ kind: "answer", id: m[1]!, take: true, text: m[2]!.trim() })],
  [new RegExp(`^ok ${GATE_LIST} ${RUN_ID}$`), (m) => ({ kind: "approve", id: m[2]!, take: false, gates: m[1]! })],
  [new RegExp(`^Take ${RUN_ID} into this session and approve ${GATE_LIST}$`), (m) => ({ kind: "approve", id: m[1]!, take: true, gates: m[2]! })],
  [new RegExp(`^Take ${RUN_ID} into this session$`), (m) => ({ kind: "take", id: m[1]! })],
];

function readBand(prompt: string): BandAction | null {
  for (const [pattern, read] of BAND_ACTIONS) {
    const m = prompt.match(pattern);
    if (m) return read(m);
  }
  return null;
}

async function act(a: BandAction): Promise<string> {
  const sent = (what: string) => ({ queued, view }: { queued: boolean; view: { turn: number } }) =>
    `${what} was already sent to run ${a.id} by the UserPromptSubmit hook (${queued ? `queued after turn ${view.turn}` : `turn ${view.turn}`}), so its band card is resolved. Do not send it again. Start \`bun twin.ts wait ${a.id}\` in the background and confirm in one line.`;
  if (a.kind === "take") {
    claim(a.id, true);
    return `Run ${a.id} now belongs to this session (done by the UserPromptSubmit hook). Read its report with \`bun twin.ts runs\` and carry on per the dispatch skill.`;
  }
  if (a.kind === "approve") return followup(a.id, parseGates(a.gates), approvedNote("band"), { take: a.take }).then(sent(`The owner's approval of ${a.gates}`));
  if (!a.text) return `The owner pressed Answer for run ${a.id} but sent no text. Nothing was sent to the run: ask the owner for the answer.`;
  return followup(a.id, [], a.text, { take: a.take }).then(sent("The owner's answer"));
}

async function bandHook() {
  if (process.env["TWIN_EVAL"]) return;
  const input = await hookInput();
  const action = readBand(input?.prompt?.trim() ?? "");
  if (!input || !action) return;
  process.env.CLAUDE_CODE_SESSION_ID = input.session_id;
  const context = await act(action).catch(
    (e: unknown) => `The band action for run ${action.id} failed: ${e instanceof Error ? e.message : String(e)}. Nothing was sent: handle it per the dispatch skill and tell the owner.`,
  );
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: context } }));
}

const PROFILE_KEYS = tr(`devRoot=<path|none> · radar=<ใครและสนใจอะไร|none> · onboarded=<today|YYYY-MM-DD|none> · autoClean=on|off · language=th|en|auto · look=${LOOKS.join("|")} · maxRuns=<1-${MAX_RUNS_CEILING}> · collector.<name>=on|off · source.claudeCode=on|off · source.git=on|off · source.claudeAi=<conversations.json|none>`, `devRoot=<path|none> · radar=<who they are and what they follow|none> · onboarded=<today|YYYY-MM-DD|none> · autoClean=on|off · language=th|en|auto · look=${LOOKS.join("|")} · maxRuns=<1-${MAX_RUNS_CEILING}> · collector.<name>=on|off · source.claudeCode=on|off · source.git=on|off · source.claudeAi=<conversations.json|none>`);

type HistoryRefresh = "cleared" | "rebuilt" | "skipped" | "failed";

async function profileCmd(args: string[]): Promise<HistoryRefresh | null> {
  const p = loadProfile();
  if (!args.length) {
    console.log(readFileSync(PROFILE_FILE, "utf8").trim());
    return null;
  }
  const next: Profile = { ...p, collectors: { ...p.collectors }, sources: { ...p.sources } };
  for (const arg of args) {
    const eq = arg.indexOf("=");
    const [key, value] = eq < 0 ? [arg, ""] : [arg.slice(0, eq), arg.slice(eq + 1)];
    const none = value === "none" || value === "";
    if (key === "devRoot") {
      next.devRoot = none ? null : resolve(value);
      if (next.devRoot && !existsSync(next.devRoot)) throw new Error(tr(`ไม่พบ ${next.devRoot}`, `${next.devRoot} not found`));
    } else if (key === "radar") next.radar = none ? null : value;
    else if (key === "onboarded") next.onboarded = none ? null : value === "today" ? new Date().toLocaleDateString("sv-SE") : value;
    else if (key === "source.claudeCode" || key === "source.git") {
      if (value !== "on" && value !== "off") throw new Error(tr(`${key} ต้องเป็น on หรือ off`, `${key} must be on or off`));
      next.sources = { ...next.sources, [key.slice("source.".length)]: value === "on" };
    } else if (key === "source.claudeAi") {
      const file = none ? null : exportFile(resolve(value));
      if (file && !existsSync(file)) throw new Error(tr(`ไม่พบไฟล์ ${file}`, `file not found: ${file}`));
      const isExport = (() => {
        try {
          return file === null || Array.isArray(JSON.parse(readFileSync(file, "utf8")));
        } catch {
          return false;
        }
      })();
      if (!isExport) throw new Error(tr(`${file} ไม่ใช่ conversations.json ที่ export จาก claude.ai (ถ้าเป็น .zip ให้แตกไฟล์ก่อน)`, `${file} is not a conversations.json exported from claude.ai (unzip it first if it is a .zip)`));
      next.sources = { ...next.sources, claudeAi: file };
    } else if (key === "maxRuns") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > MAX_RUNS_CEILING) throw new Error(tr(`maxRuns ต้องเป็นจำนวนเต็ม 1-${MAX_RUNS_CEILING} (ได้ "${value}")`, `maxRuns must be a whole number from 1 to ${MAX_RUNS_CEILING} (got "${value}")`));
      next.maxRuns = n;
    } else if (key === "autoClean") {
      if (value !== "on" && value !== "off") throw new Error(tr("autoClean ต้องเป็น on หรือ off", "autoClean must be on or off"));
      next.autoClean = value === "on";
    } else if (key === "language") {
      const language = LANGS.find((l) => l === value);
      if (!language && value !== "auto") throw new Error(`language must be ${LANGS.join(", ")} or auto (got "${value}")`);
      next.language = language;
    } else if (key === "look") {
      const { looks } = ownLooks();
      const all = [...looks.map((l) => l.id), ...LOOKS];
      if (!faceOf(value, looks)) throw new Error(tr(`look ต้องเป็น ${all.join(" หรือ ")} (ได้ "${value}")`, `look must be ${all.join(" or ")} (got "${value}")`));
      next.look = value;
    } else if (key.startsWith("collector.")) {
      const name = key.slice("collector.".length);
      if (!collectorNames().includes(name)) throw new Error(tr(`ไม่มี collector ${name} (มี: ${collectorNames().join(", ")})`, `no collector ${name} (there are: ${collectorNames().join(", ")})`));
      if (value !== "on" && value !== "off") throw new Error(tr(`${key} ต้องเป็น on หรือ off`, `${key} must be on or off`));
      next.collectors[name] = value === "on";
    } else throw new Error(tr(`ไม่รู้จัก ${key} · ใช้ได้: ${PROFILE_KEYS}`, `unknown key ${key} · keys: ${PROFILE_KEYS}`));
  }
  const saved = Profile.parse(next);
  writeProfile(saved);
  const history = args.some((a) => a.startsWith("source.")) ? await refreshHistory(saved) : null;
  console.log(tr(`บันทึกแล้ว: ${args.join(" ")}`, `Saved: ${args.join(" ")}`));
  return history;
}

const HISTORY_WAIT_MS = 200_000;

async function refreshHistory(saved: Profile): Promise<HistoryRefresh> {
  const history = await loadCollector("history");
  await clearCollector("patterns");
  if (unmetRequirement(history, saved)) {
    await clearCollector("history");
    return "cleared";
  }
  if (!isEnabled(history, "history", saved)) return "skipped";
  const until = Date.now() + HISTORY_WAIT_MS;
  let status = await runCollector("history", saved);
  while (status === "busy" && Date.now() < until) {
    await Bun.sleep(2000);
    status = await runCollector("history", saved);
  }
  return status === "ok" ? "rebuilt" : "failed";
}

const CONSENT = {
  claudeCode: { label: "Claude Code", feeds: () => "history, journal (prompt), patterns" },
  claudeAi: { label: "claude.ai", feeds: () => "history" },
  git: { label: "git", feeds: (p: Profile) => (p.devRoot ? "history, journal (commit)" : "journal (commit)") },
} as const;
type ConsentSource = keyof typeof CONSENT;
const isConsentSource = (s: string | undefined): s is ConsentSource => s !== undefined && Object.hasOwn(CONSENT, s);
const consentOn = (p: Profile, source: ConsentSource) => (source === "claudeAi" ? p.sources.claudeAi !== null : p.sources[source]);

function sessionCount(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .reduce((n, d) => n + readdirSync(join(dir, d.name)).filter((f) => f.endsWith(".jsonl")).length, 0);
}

function consentDetail(p: Profile, source: ConsentSource): string {
  if (source === "claudeCode") return tr(`${sessionCount(p.sources.claudeCodeDir)} session ใน ${p.sources.claudeCodeDir}`, `${sessionCount(p.sources.claudeCodeDir)} sessions in ${p.sources.claudeCodeDir}`);
  if (source === "claudeAi") return p.sources.claudeAi ?? tr("export จาก claude.ai → Settings → Privacy → Export data แล้วรัน bun twin.ts consent claudeAi <conversations.json>", "export it at claude.ai → Settings → Privacy → Export data, then run bun twin.ts consent claudeAi <conversations.json>");
  return p.devRoot ? tr(`commit ของคุณใน ${ROOT} และ ${p.devRoot}`, `your commits in ${ROOT} and ${p.devRoot}`) : tr(`commit ของคุณใน ${ROOT} (ตั้ง devRoot เพื่อรวม repo อื่นและให้ history ใช้ด้วย)`, `your commits in ${ROOT} (set devRoot to add other repos and let history use them)`);
}

const HISTORY_NOTICE = {
  cleared: tr("ลบ state/history แล้ว เพราะไม่เหลือแหล่งที่ให้อ่าน (เก็บไว้แค่ว่าคุณเขียนภาษาไหน)", "state/history is deleted, because no source is left to read (only which language you write is kept)"),
  rebuilt: tr("state/history สร้างใหม่จากแหล่งที่ยังให้อ่านแล้ว", "state/history was built again from the sources still allowed"),
  skipped: tr("collector history ปิดอยู่ sync รอบถัดไปจะล้าง state/history ให้", "the history collector is off; the next sync clears state/history"),
  failed: tr("สร้าง state/history ใหม่ไม่สำเร็จ ข้อมูลเดิมอาจยังอยู่ รัน bun twin.ts sync history ซ้ำ", "state/history could not be built again and may still hold the old data; run bun twin.ts sync history again"),
} as const;

async function consentCmd([source, value, ...rest]: string[]) {
  const p = loadProfile();
  if (source === undefined) {
    for (const key of Object.keys(CONSENT) as ConsentSource[]) {
      const on = consentOn(p, key);
      console.log(tr(`${on ? "✓" : "·"} ${CONSENT[key].label} · ${on ? "ให้อ่าน" : "ยังไม่ให้"} · ใช้ใน ${CONSENT[key].feeds(p)} · ${consentDetail(p, key)}`, `${on ? "✓" : "·"} ${CONSENT[key].label} · ${on ? "may be read" : "not allowed yet"} · used by ${CONSENT[key].feeds(p)} · ${consentDetail(p, key)}`));
    }
    console.log(tr("\nเปลี่ยน: bun twin.ts consent <claudeCode|git> on|off · bun twin.ts consent claudeAi <conversations.json>|off", "\nto change: bun twin.ts consent <claudeCode|git> on|off · bun twin.ts consent claudeAi <conversations.json>|off"));
    return;
  }
  const usage = tr("ใช้: consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]", "usage: consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]");
  if (!isConsentSource(source) || !value || rest.length) throw new Error(usage);
  if (source !== "claudeAi" && value !== "on" && value !== "off") throw new Error(tr(`consent ${source} ต้องเป็น on หรือ off`, `consent ${source} must be on or off`));
  if (source === "claudeAi" && (value === "on" || value === "none")) throw new Error(tr("consent claudeAi ต้องบอกที่อยู่ conversations.json ที่ export จาก claude.ai หรือ off เพื่อถอน", "consent claudeAi needs the path of the conversations.json exported from claude.ai, or off to withdraw"));
  const before = consentOn(p, source);
  const exportFile = p.sources.claudeAi;
  const history = await profileCmd([`source.${source}=${source === "claudeAi" && value === "off" ? "none" : value}`]);
  if (!before || consentOn(loadProfile(), source) || !history) return;
  const kept =
    source === "claudeAi"
      ? tr(`ไฟล์ export ที่ ${exportFile} ไม่ได้ถูกแตะ ลบเองถ้าไม่ใช้แล้ว`, `the export file at ${exportFile} was not touched; delete it yourself if you no longer need it`)
      : tr(`วันก่อนๆ ใน journal/ ยังมี ${source === "claudeCode" ? "prompt" : "commit"} ที่บันทึกไปแล้ว และใน backup ถ้าเคยสำรองไว้ ลบเองถ้าไม่ต้องการ`, `earlier days in journal/ still hold ${source === "claudeCode" ? "prompts" : "commits"} already written down, and so does the backup if there is one; delete them yourself if you do not want them`);
  console.log(tr(`หยุดอ่าน ${CONSENT[source].label} แล้ว · ${HISTORY_NOTICE[history]} · ${kept}`, `Stopped reading ${CONSENT[source].label} · ${HISTORY_NOTICE[history]} · ${kept}`));
}

async function readHidden(label: string): Promise<string> {
  if (!process.stdin.isTTY) return (await Bun.stdin.text()).trim();
  const posix = process.platform !== "win32";
  if (posix) Bun.spawnSync(["stty", "-echo"], { stdin: "inherit" });
  try {
    return (prompt(label) ?? "").trim();
  } finally {
    if (posix) Bun.spawnSync(["stty", "echo"], { stdin: "inherit" });
    console.log();
  }
}

async function pageCmd([what, name = "", ...rest]: string[]) {
  const usage = new Error(tr("ใช้: page [data <ชื่อ> | look <ชื่อ> [<ที่>…] [size:480x800] | press <ชื่อ> [size:480x800] <selector>… | try | resume <ชื่อ> | draft <ชื่อ> [<ตัวอย่าง>] | take <ชื่อ> | pick <ชื่อ> <ตัวอักษร> | keep <ชื่อ> [<ตัวอักษร>] [<ไฟล์>…] | drop <ชื่อ>]", "usage: page [data <name> | look <name> [<place>…] [size:480x800] | press <name> [size:480x800] <selector>… | try | resume <name> | draft <name> [<example>] | take <name> | pick <name> <letter> | keep <name> [<letter>] [<file>…] | drop <name>]"));
  if (what === "data" && !rest.length && isOpenName(name)) return console.log(JSON.stringify(await readOpen(name), null, 2));
  if ((name && !PAGE_NAME.test(name)) || (["look", "resume", "draft", "take", "pick", "keep", "drop"].includes(what ?? "") && !name)) throw usage;
  if (what === "draft" || what === "take" || what === "pick" || what === "keep" || what === "drop") {
    const { claimDraft, dropDraft, keepDraft, pickOption, startDraft, takeDraft } = await import("./lib/mod-draft.ts");
    if (what === "draft" ? rest.length > 1 : (what === "take" || what === "drop") && rest.length) throw usage;
    if (what === "drop") return void (await dropDraft(name));
    if (what === "take") {
      for (const line of await takeDraft(name)) console.log(`- ${line}`);
      return;
    }
    if (what === "pick") {
      if (rest.length !== 1 || !rest[0]) throw usage;
      for (const line of await pickOption(name, rest[0].toLowerCase())) console.log(`- ${line}`);
      return;
    }
    if (what === "keep" && findChrome()) {
      const [wrong] = await (await import("./lib/mod-look.ts")).tryPages(await claimDraft(name));
      if (wrong) throw new Error(tr(`ร่างยังใช้ไม่ได้: ${wrong.why}`, `the draft does not work yet: ${wrong.why}`));
    }
    const letter = rest[0] !== undefined && /^[a-z]$/i.test(rest[0]) ? rest[0].toLowerCase() : null;
    for (const line of what === "draft" ? await startDraft(name, rest[0]) : await keepDraft(name, letter, letter ? rest.slice(1) : rest)) console.log(`- ${line}`);
    return;
  }
  if (what === "press") {
    if (!name || !rest.length) throw usage;
    for (const line of await (await import("./lib/mod-look.ts")).pressPage(name, rest)) console.log(`- ${line}`);
    return;
  }
  if (rest.length && (what !== "look" || rest.some((r) => !/^(?:[\w-]+|at:[\dT:-]+|size:\w+)$/.test(r)))) throw usage;
  const broken = new Set<string>();
  if (what === "resume") await resumePage(name);
  else if (what === "look" || what === "try") {
    const { lookAtPage, tryPages } = await import("./lib/mod-look.ts");
    if (what === "look") for (const line of await lookAtPage(name, rest)) console.log(`- ${line}`);
    else if (findChrome()) for (const wrong of await tryPages()) {
      broken.add(wrong.name);
      console.log(`⚠ ${wrong.why}`);
    }
    else console.log(tr("⚠ ไม่พบ Chrome จึงดูได้แค่ว่าไฟล์โหลดได้", "⚠ there is no Chrome here, so only the files were checked"));
  } else if (what === "data") throw new Error(tr(`ไม่มีข้อมูลชื่อ "${name}" · มี: ${Object.keys(OPEN).join(", ")}, collector:<ชื่อ>`, `there is no data named "${name}" · there are: ${Object.keys(OPEN).join(", ")}, collector:<name>`));
  else if (what !== undefined) throw usage;
  await refreshPages();
  if (what === "look") return;
  const { pages, paused } = readPages();
  const list = (words: string[]) => words.join(", ") || "-";
  for (const { name: page, manifest: m } of pages) if (!broken.has(page)) console.log(what === "try" ? `- ${tr("ใช้ได้", "works")}: ${m.title}${isDraft(page) ? tr(" (ร่าง)", " (draft)") : ""}` : `- ${page} · ${m.title} · uses: ${list([...m.uses, ...m.sources.map((s) => s.name)])} · can: ${list([...m.can, ...m.actions.map((a) => a.name)])}${offLine(page)}`);
  for (const p of paused) console.log(`⚠ ${tr("หยุดอยู่", "paused")}: ${p.title} · ${p.why} · ${p.file}`);
  if (what === "try") for (const b of [...badLooks().map((l) => l.why), ...badFiles()]) console.log(`⚠ ${b}`);
  if (what === undefined && !pages.length && !paused.length) console.log(tr("ยังไม่มีหน้าของเจ้าของ", "The owner has no pages yet"));
}

function offLine(page: string): string {
  const off = offWidgets(page);
  return off.length ? tr(` · เจ้าของเอาออกจากหน้า: ${off.join(", ")}`, ` · taken off the page by the owner: ${off.join(", ")}`) : "";
}

async function modCmd([what, name = "", ...rest]: string[]) {
  const usage = new Error(tr('ใช้: mod log [<ชื่อ>] · mod save <ชื่อ> "<กำลังจะแก้อะไร>" · mod restore <ชื่อ> <รุ่น> [--memory]', 'usage: mod log [<name>] · mod save <name> "<what you are about to change>" · mod restore <name> <version> [--memory]'));
  if (what === "log" && !rest.length) return console.log(name ? await modLog(name) : (await modNames()).join("\n") || tr("ยังไม่มีรุ่นที่เก็บไว้", "no version kept yet"));
  if (what === "save" && name && rest.join(" ").trim()) return console.log((await modSave(name, rest.join(" "))).line);
  const [version, flag, ...more] = rest;
  if (what !== "restore" || !version || more.length || (flag !== undefined && flag !== "--memory")) throw usage;
  const back = await modRestore(name, version, flag !== undefined);
  for (const line of back.lines) console.log(line);
  if (back.kind === "looks") return badLooks().filter((l) => l.id === back.name).forEach((l) => console.log(`⚠ ${l.why}`));
  await refreshPages();
  const hasChrome = findChrome() !== null;
  if (hasChrome) await (await import("./lib/mod-look.ts")).tryPages(back.name);
  const stopped = readPages().paused.find((p) => p.name === back.name);
  console.log(stopped ? `⚠ ${tr("รุ่นนั้นใช้กับโค้ดวันนี้ไม่ได้", "that version does not work with today's code")}: ${stopped.why} · ${stopped.file}` : hasChrome ? tr("ลองเปิดแล้วใช้ได้", "tried, and it works") : tr("ยังไม่ได้ลองเปิด เพราะไม่พบ Chrome", "not tried, because there is no Chrome here"));
}

const SETUP_TIERS: Tier[] = [1, 2];

async function web(args: string[]) {
  for (const key of ["NO_PROXY", "no_proxy"]) process.env[key] = [process.env[key], "127.0.0.1"].filter(Boolean).join(",");
  const [only] = args.length === 1 ? args : [];
  if (only === "--stop") {
    const { findWeb, stopWeb } = await import("./lib/web/serve.ts");
    const url = await findWeb();
    if (url && !(await stopWeb(url))) throw new Error(tr(`ปิด ${url} ไม่ได้`, `${url} did not stop`));
    return console.log(url ? tr(`ปิดแล้ว: ${url}`, `Stopped: ${url}`) : tr("ไม่มีหน้าเว็บเปิดอยู่", "No web page is running"));
  }
  if (only === "--open") {
    if (READ_ROOT !== null) throw new Error(tr("--open ใช้กับ TWIN_READ_ROOT ไม่ได้ · ใช้ bun twin.ts web", "--open does not work with TWIN_READ_ROOT · use bun twin.ts web"));
    const { openWeb } = await import("./lib/web/open.ts");
    const url = await openWeb();
    return console.log(tr(`เปิดแล้ว: ${url}`, `Opened: ${url}`));
  }
  const given = flag(args, "--port");
  const idle = flag(args, "--idle");
  if (args.length) throw new Error(tr(`web ไม่รู้จัก ${args.join(" ")} · ใช้ web [--open | --stop | --port <n>]`, `web does not know ${args.join(" ")} · use web [--open | --stop | --port <n>]`));
  if (idle !== null && !/^[1-9]\d{0,8}$/.test(idle)) throw new Error(tr(`--idle ต้องเป็นจำนวน ms (ได้ "${idle}")`, `--idle must be a number of ms (got "${idle}")`));
  if (given !== null && !(/^\d+$/.test(given) && Number(given) >= 1024 && Number(given) <= 65535)) throw new Error(tr(`--port ต้องเป็นเลข 1024-65535 (ได้ "${given}")`, `--port must be a number from 1024 to 65535 (got "${given}")`));
  delete process.env["CLAUDE_CODE_SESSION_ID"];
  const { serveWeb, WEB_PORT } = await import("./lib/web/serve.ts");
  const started = await serveWeb(given === null ? WEB_PORT : Number(given), given !== null, idle === null ? null : Number(idle));
  const url = "already" in started ? started.already : started.url;
  console.log("already" in started ? tr(`เปิดอยู่แล้ว: ${url}`, `Already open: ${url}`) : tr(`${url}\nกด Ctrl+C เพื่อปิด`, `${url}\nPress Ctrl+C to stop`));
  if ("already" in started) return;
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  const end = await new Promise<"stop" | "restart">((done) => {
    for (const signal of signals) process.once(signal, () => done("stop"));
    void started.done.then(done);
  });
  await started.stop();
  if (end === "stop") process.exit(0);
  const isDetached = idle !== null;
  const next = Bun.spawn([process.execPath, join(ROOT, "twin.ts"), "web", "--port", String(started.port), ...(isDetached ? ["--idle", idle] : [])], { cwd: ROOT, detached: isDetached, stdio: isDetached ? ["ignore", "ignore", "ignore"] : ["inherit", "inherit", "inherit"] });
  if (isDetached) {
    next.unref();
    process.exit(0);
  }
  process.on("SIGINT", () => {});
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => next.kill(signal));
  process.exit(await next.exited);
}

const COMMANDS: Record<string, { help: string; run(args: string[]): Promise<void> }> = {
  setup: {
    help: tr("setup [<ชื่อ agent>] [--dev <path>] [--scope global|project] [--no-schedule | --schedule] [--no-sync] [--no-doctor]  ตั้งชื่อ agent, ตรวจเครื่อง, เขียน profile/, ติดตั้ง <ชื่อ>-mode + SessionStart hook (global: ~/.claude ทุก session · project: เฉพาะ repo นี้) + ตารางเวลา sync แล้วรัน doctor ชั้น 1 และ 2 (รันซ้ำได้)", "setup [<agent name>] [--dev <path>] [--scope global|project] [--no-schedule | --schedule] [--no-sync] [--no-doctor]  name the agent, look at this computer, write profile/, install <name>-mode + the SessionStart hook (global: every session, through ~/.claude · project: this repo only) + the sync schedule, then run doctor 1 and 2 (safe to run again)"),
    run: async (args) => {
      const devRoot = flag(args, "--dev");
      const scopeArg = flag(args, "--scope");
      if (scopeArg !== null && !isScope(scopeArg)) throw new Error(tr("--scope ต้องเป็น global หรือ project", "--scope must be global or project"));
      const scope = scopeArg !== null && isScope(scopeArg) ? scopeArg : null;
      const prev = readProfile();
      const schedule = args.includes("--no-schedule") ? false : args.includes("--schedule") || !prev ? true : (prev.schedule ?? (await scheduleInstalled()));
      const positional = args.find((a) => !a.startsWith("--")) ?? null;
      const name = positional ?? readProfile()?.name ?? (process.stdin.isTTY ? prompt(tr("ตั้งชื่อ agent ของคุณ (a-z, 0-9, -):", "Name your agent (a-z, 0-9, -):"))?.trim() || null : (await Bun.stdin.text()).trim() || null);
      if (!name) throw new Error(tr("ต้องมีชื่อ agent: bun twin.ts setup <ชื่อ>", "an agent name is needed: bun twin.ts setup <name>"));
      const { profile, log } = await setup({ name, devRoot, schedule, scope });
      for (const l of log) console.log(`- ${l}`);
      if (args.includes("--no-sync")) return;
      await syncNow(await enabledCollectors(profile));
      console.log(`\n${consentLine(profile)}`);
      if (!args.includes("--no-doctor")) {
        console.log("");
        await doctor(SETUP_TIERS, (line) => console.log(line));
      }
      console.log("");
      console.log(
        tr(
          `พร้อมแล้ว: ถ้าเปิด Claude Desktop ค้างไว้ ให้ปิดแอปแล้วเปิดใหม่ก่อน (session ที่เปิดอยู่จะยังไม่เห็น twin) แล้วเปิดแท็บ Code เลือกโฟลเดอร์ ${ROOT} (หรือพิมพ์ claude ในโฟลเดอร์นี้ใน terminal ใหม่) แล้วพิมพ์ onboard ให้ ${profile.name} รู้จักคุณ`,
          `Ready: if Claude Desktop is open, quit it and open it again first (sessions already open do not see twin), then open the Code tab, pick the folder ${ROOT} (or type claude in this folder in a new terminal), then type onboard so ${profile.name} gets to know you`,
        ),
      );
    },
  },
  update: {
    help: tr("update  ดึง engine รุ่นใหม่จาก upstream ของ branch นี้ (fast-forward เท่านั้น) ลง dependency แล้ว setup ซ้ำให้เอง · หยุดถ้าไฟล์ engine ถูกแก้อยู่", "update  get the newest engine from this branch's upstream (fast-forward only), install dependencies and run setup again · stops when engine files have local changes"),
    run: async () => {
      for (const l of await update()) console.log(l.startsWith("  ") ? l : `- ${l}`);
      Bun.spawnSync([process.execPath, join(ROOT, "twin.ts"), "sync", "update"], { stdout: "ignore", stderr: "ignore", timeout: 60_000 });
    },
  },
  doctor: {
    help: tr("doctor [1|2|3|all]  ตรวจว่า twin พร้อมใช้ไหม พร้อมวิธีแก้ทุกข้อที่ไม่ผ่าน · 1 เครื่องพร้อม (ไม่กี่วินาที, ค่าเริ่มต้น) · 2 ส่งงานจิ๋วให้ worker ใน repo ชั่วคราวแล้วลบทิ้ง · 3 ลองกฎที่เจ้าของยืนยันแล้ว 3 ข้อกับสถานการณ์ใหม่ · all ทุกชั้น", "doctor [1|2|3|all]  check that twin is ready, with the fix for each thing that is not · 1 this computer (a few seconds, the default) · 2 send a tiny job to a worker in a temporary repo, then delete it · 3 try 3 rules the owner confirmed on new situations · all of them"),
    run: async (args) => {
      if (args.some((a) => a === "--help" || a === "-h")) return console.log(doctorUsage());
      const { failed } = await doctor(parseTiers(args), (line) => console.log(line));
      if (failed) process.exit(1);
    },
  },
  uninstall: {
    help: tr("uninstall  เอาสิ่งที่ setup ติดตั้งออกทั้งหมด (hook, skill, แถบสถานะ, ตารางเวลา) แต่เก็บ profile/ notes/ journal/ ไว้", "uninstall  take out all that setup installed (hooks, skills, status line, schedule) and keep profile/ notes/ journal/"),
    run: async () => {
      const saved = await backup(BY_HAND);
      const { files } = saved;
      const remote = await backupRemote();
      const log = await uninstall();
      for (const l of log.length ? log : [tr("ไม่มีอะไรต้องเอาออก", "nothing to remove")]) console.log(`- ${l}`);
      console.log(`\n${tr(`ข้อมูลของคุณ (profile/, notes/, journal/) ยังอยู่ใน ${ROOT}`, `Your data (profile/, notes/, journal/) is still in ${ROOT}`)}`);
      const again = tr("แล้วรัน bun twin.ts uninstall ซ้ำ", "then run bun twin.ts uninstall again");
      console.log(
        saved.offsite === "pushed" && files.state !== "none" && files.state !== "synced"
          ? tr(`สำรองโน้ตไปที่ ${remote} แล้ว แต่ยังลบโฟลเดอร์นี้ไม่ได้ · ${files.line} · ย้ายไฟล์พวกนี้เก็บเอง หรือแก้ ${again}`, `Your notes are backed up to ${remote}, but do not delete this folder yet · ${files.line} · move those files yourself, or fix it, ${again}`)
          : saved.offsite === "pushed"
            ? tr(`สำรองครั้งสุดท้ายไปที่ ${remote} (branch twin-backup) แล้ว · ถ้าไม่ใช้แล้วลบทั้งโฟลเดอร์นี้ได้ ติดตั้งใหม่วันหลังแล้วดึงข้อมูลคืนจาก backup ได้`, `Backed up one last time to ${remote} (branch twin-backup) · if you are done, this folder is safe to delete, and a later install can restore from the backup`) +
              (existsSync(join(ROOT, "profile", "imports")) ? tr(" · ยกเว้นไฟล์ export ประวัติใน profile/imports/ ที่ไม่ถูกสำรอง ย้ายเก็บเองก่อนถ้ายังต้องใช้", " · except the history exports in profile/imports/, which are not backed up: move them first if you still need them") : "")
            : saved.offsite === "failed"
              ? tr(`สำรองครั้งสุดท้ายไม่สำเร็จ (${saved.line}) อย่าเพิ่งลบโฟลเดอร์นี้ · แก้ ${again}`, `The last backup failed (${saved.line}), so do not delete this folder yet · fix it, ${again}`)
              : tr(`ยังไม่มีสำเนานอกเครื่อง ลบโฟลเดอร์นี้แล้วข้อมูลหายถาวร · ถ้าจะเก็บไว้: git remote add backup <private repo> ${again}`, `There is no copy off this computer, so deleting this folder loses your data for good · to keep it: git remote add backup <private repo>, ${again}`),
      );
    },
  },
  mode: {
    help: tr("mode  (hook) เขียน <ชื่อ>-mode พร้อมกฎ เส้นห้าม และระดับการทำแทนลง state/mode.md ที่ CLAUDE.md import ให้ทุก session และบอก session ที่โหลดของเก่าไปแล้ว (hook ทุก prompt และ Explore/Plan อยู่ที่ lib/mode-hook.ts)", "mode  (hook) write <name>-mode with the rules, red lines and autonomy to state/mode.md, which CLAUDE.md imports for every session, and tell sessions that loaded an older one (the hooks on every prompt and on Explore/Plan are in lib/mode-hook.ts)"),
    run: async () => {
      const input = await hookInput();
      try {
        healMods();
      } catch {}
      for (const line of [refreshMode(), input?.source === "compact" ? COMPACTED : null, outsideNotice(input?.cwd, input?.source)]) if (line) console.log(line);
      try {
        markLoaded(input?.session_id);
      } catch {}
    },
  },
  identity: {
    help: tr("identity · identity log · identity diff <รุ่น> [<รุ่น>] · identity restore <รุ่น> <id ของข้อ หรือชื่อหัวข้อ | --all [--yes]>  ตรวจไฟล์ตัวตน (rules.json, red-lines.json, autonomy.json, coverage.md) แล้วพิมพ์สิ่งที่ session จะเห็น · log รุ่นที่เก็บไว้พร้อมเหตุผล · diff เทียบเป็นรายข้อ กับที่ใช้อยู่ถ้าให้รุ่นเดียว · restore เอาข้อเดียวกลับมา หรือทั้งฉบับด้วย --all โดยเก็บของปัจจุบันไว้ก่อน", "identity · identity log · identity diff <version> [<version>] · identity restore <version> <id of the item, or a heading | --all [--yes]>  check the identity files (rules.json, red-lines.json, autonomy.json, coverage.md) and print what sessions will see · log: the versions kept, with the reasons · diff: item by item, against the one in use when only one version is given · restore: bring one item back, or all with --all, keeping the current one first"),
    run: async ([sub, ...rest]) => {
      if (sub) return identityVersions(sub, rest);
      const id = readIdentity();
      console.log(renderIdentity(id) || tr("ยังไม่มีกฎ เส้นห้าม หรือระดับการทำแทน", "No rules, red lines or autonomy yet"));
      console.log(tr(`\ncoverage: ${id.coverage.length} หัวข้อ · มั่นใจเฉลี่ย ${(id.coverage.reduce((s, r) => s + r.confidence, 0) / Math.max(id.coverage.length, 1)).toFixed(1)}/3`, `\ncoverage: ${id.coverage.length} topics · average confidence ${(id.coverage.reduce((s, r) => s + r.confidence, 0) / Math.max(id.coverage.length, 1)).toFixed(1)}/3`));
      const { text } = writeMode();
      const tooLong = text ? oversize(text) : null;
      if (text) console.log(tr(`ทุก session โหลด ${text.length.toLocaleString()} / ${MODE_MAX_CHARS.toLocaleString()} ตัวอักษร${crowded(text) ? ` · เกิน ${100 * MODE_CROWDED_SHARE}% ของงบ: เพิ่มกฎได้เมื่อรวมหรือลบกฎเก่า` : ""}`, `Every session loads ${text.length.toLocaleString()} / ${MODE_MAX_CHARS.toLocaleString()} characters${crowded(text) ? ` · over ${100 * MODE_CROWDED_SHARE}% of the budget: add a rule only by merging or dropping an old one` : ""}`));
      if (text) {
        const generated = renderIdentity(id).length;
        console.log(tr(`prose ${(text.length - generated).toLocaleString()} · กฎ เส้นห้าม และระดับการทำแทน ${generated.toLocaleString()}${longestSections(text, 5) ? ` · หัวข้อยาวสุด: ${longestSections(text, 5)}` : ""}`, `prose ${(text.length - generated).toLocaleString()} · rules, red lines and autonomy ${generated.toLocaleString()}${longestSections(text, 5) ? ` · longest sections: ${longestSections(text, 5)}` : ""}`));
      }
      if (tooLong) console.error(tooLong);
      if (id.problems.length || tooLong) process.exit(1);
    },
  },
  skills: {
    help: tr("skills  ตรวจ skill ทุกตัว (engine, profile, mode) ตามแนวทางเขียน skill ของ Anthropic: name, description, ความยาว, ไฟล์อ้างอิง และ description ที่ทับกัน", "skills  check every skill (engine, profile, mode) against Anthropic's skill guidance: name, description, length, reference files, and descriptions that overlap"),
    run: async () => {
      const { skills, findings } = checkSkills(ROOT, readProfile()?.name ?? null);
      console.log(renderFindings(skills, findings));
      if (findings.some((f) => f.level === "error")) process.exit(1);
    },
  },
  patterns: {
    help: tr("patterns [no <n|key>]  งานที่เจ้าของสั่งซ้ำซึ่งควรเป็น skill หรือคำสั่ง และ skill ที่ทับกันหรือไม่มีใครเรียก · no <n|key> เจ้าของไม่เอาข้อนั้น จะไม่เสนออีกและเอาออกจาก brief ทันที", "patterns [no <n|key>]  work the owner asks for again and again that should be a skill or a command, and skills that overlap or are never used · no <n|key>: the owner does not want that one; it is not offered again and leaves the brief at once"),
    run: async ([sub, n]) => {
      if (sub === "no") return console.log(decline(n));
      if (sub) throw new Error(tr("ใช้: patterns หรือ patterns no <เลขข้อ>", "usage: patterns or patterns no <number>"));
      const index = join(ROOT, "state/patterns/index.md");
      console.log(existsSync(index) ? readFileSync(index, "utf8") : tr("ยังไม่มีผล: bun twin.ts sync patterns", "No result yet: bun twin.ts sync patterns"));
    },
  },
  consent: { help: tr("consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]  ดูว่าให้อ่านประวัติแหล่งไหนไว้ อ่านไปเท่าไหร่ ใครใช้ แล้วให้หรือถอนทีละแหล่ง", "consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]  see which sources of history may be read, how much was read and who uses it, and allow or withdraw each one"), run: consentCmd },
  profile: { help: tr(`profile [key=value ...]  ดูหรือแก้ profile/twin.json · ${PROFILE_KEYS}`, `profile [key=value ...]  show or change profile/twin.json · ${PROFILE_KEYS}`), run: async (args) => void (await profileCmd(args)) },
  secret: {
    help: tr("secret <name>  เก็บ secret (API key, token) ใน secret store ของเครื่อง: Keychain / Credential Manager / libsecret", "secret <name>  keep a secret (API key, token) in this computer's secret store: Keychain / Credential Manager / libsecret"),
    run: async ([name]) => {
      if (!name || !SECRET_NAME.test(name)) throw new Error(tr("ใช้: secret <name> (a-z0-9-) แล้ววางค่า หรือส่งทาง stdin", "usage: secret <name> (a-z0-9-), then paste the value or send it on stdin"));
      const value = await readHidden(tr(`วางค่า ${name} แล้วกด Enter (ไม่แสดงบนจอ):`, `Paste the value of ${name} and press Enter (it is not shown):`));
      if (!value) throw new Error(tr("ไม่ได้ใส่ค่า", "no value given"));
      await setSecret(name, value);
      console.log(tr(`เก็บ ${name} แล้ว`, `Saved ${name}`));
    },
  },
  new: {
    help: tr("new <template> <name> [--idea notes/<file>] [--github]  สร้าง project ใหม่จาก template ใน devRoot (+ GitHub private)", "new <template> <name> [--idea notes/<file>] [--github]  start a project from a template in devRoot (+ a private GitHub repo)"),
    run: async (args) => {
      const idea = flag(args, "--idea");
      const github = args.includes("--github");
      const unknown = args.filter((a) => a.startsWith("--") && a !== "--github");
      if (unknown.length) throw new Error(tr(`ไม่รู้จัก ${unknown.join(", ")} · ใช้: new <template> <name> [--idea notes/<file>] [--github]`, `unknown ${unknown.join(", ")} · usage: new <template> <name> [--idea notes/<file>] [--github]`));
      const [template, name] = args.filter((a) => !a.startsWith("--"));
      const devRoot = loadProfile().devRoot;
      if (!devRoot) throw new Error(tr("ยังไม่ได้ตั้ง devRoot: bun twin.ts profile devRoot=<path>", "devRoot is not set: bun twin.ts profile devRoot=<path>"));
      if (!template || !name) throw new Error(tr(`ใช้: new <template> <name> [--idea notes/<file>] [--github] · template: ${templates(devRoot).join(", ")}`, `usage: new <template> <name> [--idea notes/<file>] [--github] · templates: ${templates(devRoot).join(", ")}`));
      console.log(await scaffold(devRoot, template, name, { idea, github }));
    },
  },
  daily: { help: tr("daily  sync ทุกตัว + ปิด run ที่ merge แล้ว (+ clean cache เมื่อ autoClean=on) + backup journal, notes, profile + ร่าง plan ให้ todo ที่ถึง due + แจ้งเตือนสรุปเช้า", "daily  sync everything + close merged runs (+ clean caches when autoClean=on) + back up journal, notes and profile + draft plans for todos that are due + the morning notification"), run: daily },
  clean: {
    help: tr("clean [--dry]  ลบของที่สร้างใหม่ได้ (node_modules ฯลฯ ใน repo ที่ไม่แตะ 14 วัน, cache, run เก่า)", "clean [--dry]  delete what can be built again (node_modules and the like in repos untouched for 14 days, caches, old runs)"),
    run: async (args) => console.log(await clean(args.includes("--dry"), loadProfile().devRoot, "all")),
  },
  machines: { help: tr("machines [join <url> [--main] | --deleted | --restore]  sync ตัวตน โน้ต (พร้อมรูปและวิดีโอ) และ journal กับเครื่องอื่นผ่าน repo สำรองเดี๋ยวนี้ แล้วบอกว่ามีเครื่องไหนบ้าง · join เชื่อมเครื่องนี้เข้ากับข้อมูลที่มีอยู่ (--main เมื่อมาแทนเครื่องหลักเดิม) · เมื่อรูปหายจากเครื่องนี้ทีละมากๆ: --deleted ลบในที่สำรองด้วย, --restore ดึงกลับมา", "machines [join <url> [--main] | --deleted | --restore]  sync identity, notes (with their images and video) and journal with the other computers through the backup repo now, and list them · join: connect this computer to data that exists (--main when it replaces the old main computer)"), run: machines },
  sync: { help: tr("sync [collector...]  รัน collector ที่เปิดและถึงรอบ (หรือที่ระบุชื่อ)", "sync [collector...]  run the collectors that are on and due (or the ones named)"), run: sync },
  brief: {
    help: tr("brief  สรุปสถานะสั้นสำหรับเริ่ม session", "brief  a short status to start a session with"),
    run: async () => {
      const profile = readProfile();
      if (!profile) return console.log(tr("# twin · ยังไม่ได้ setup\nรัน `bun twin.ts setup` ในเทอร์มินัลก่อน แล้วเปิด claude ใหม่", `# twin · not set up yet\nRun \`bun twin.ts setup\` in a terminal first, then open claude again`));
      const enabled = await enabledCollectors(profile);
      for (const name of enabled) if ((await loadCollector(name)).refreshOnBrief) await runCollector(name, profile);
      const fragments = readFragments(enabled);
      const notices = [...mine().problems, ...ownerCollectors().problems, ...skillNotices(profile.name, profile.scope)];
      console.log(renderBrief(profile.name, fragments, new Date(), viewer((await hookInput())?.session_id ?? thisSession(), fragments), notices, [claudeProblem(), doctorAlert(new Date()), conflictAlert(), filesAlert()].filter((a) => a !== null)));
      process.exit(0);
    },
  },
  audit: {
    help: tr("audit [steps [--since YYYY-MM-DD]]  นับสัญญาณ 7 วันว่าเข้มไปหรืออ่อนไปตรงไหน · steps: worker ลงขั้นของ playbook ครบไหม ข้ามขั้นไหนบ่อย ตั้งแต่วันที่ให้ (ไม่ใส่ = 7 วัน)", "audit [steps [--since YYYY-MM-DD]]  count 7 days of signs of being too strict or too loose · steps: whether workers list every playbook step and which they skip most, since the date given (7 days without one)"),
    run: async (args) => {
      if (args[0] === "steps") {
        console.log(stepsCmd(args.slice(1)));
        return;
      }
      await runCollector("audit", loadProfile());
      console.log(readFileSync(join(ROOT, "state/audit/index.md"), "utf8"));
    },
  },
  dispatch: { help: tr("dispatch <project> <slug> < brief  ส่งงานให้ worker ทำใน worktree ของ project นั้น", "dispatch <project> <slug> < brief  send a job to a worker in a worktree of that project"), run: dispatch },
  runs: { help: tr("runs [id]  งานที่ส่งไปและสถานะ", "runs [id]  jobs that were sent and where they stand"), run: runs },
  wait: {
    help: tr("wait <id>  รอจนงานจบ turn แล้วพิมพ์ report (รันแบบ background)", "wait <id>  wait for the job's turn to end, then print its report (run it in the background)"),
    run: async ([id]) => {
      if (!id) throw new Error(tr("ใช้: wait <id>", "usage: wait <id>"));
      console.log(describe(await waitFor(id)));
    },
  },
  followup: { help: tr("followup <id> [--owner] [--fix] [--approve gates] [--secret names] [--pick l1=B] [--take] <ข้อความ>  ส่ง turn ถัดไป (--owner เมื่อส่งต่อคำที่เจ้าของสั่งหรือเลือกแล้ว ไม่ใช่ตัดสินแทน; --fix เมื่อเจ้าของส่งงานกลับไปแก้เพราะผลผิด; อนุมัติ gate เฉพาะ turn นั้น; --secret เพิ่ม secret ให้งานตั้งแต่ turn นี้; --pick แบบที่เจ้าของเลือกให้ส่วนที่ ล็อก ไว้ ซ้ำได้ ผสมได้ด้วย + เช่น l1=A+C; --take รับงานของ session อื่น)", "followup <id> [--owner] [--fix] [--approve gates] [--secret names] [--pick l1=B] [--take] <message>  send the next turn (--owner when passing on what the owner ordered or picked, not a decision made for them; --fix when the owner sends the job back because the result is wrong; a gate is approved for that turn only; --secret gives the job a secret from this turn on; --pick the option the owner chose for a locked part, repeatable, mixed with + such as l1=A+C; --take takes over another session's job)"), run: followupCmd },
  told: {
    help: tr("told <id> <turn>  จดว่าแชทที่ส่งงานรู้แล้วว่าเจ้าของตอบ turn นี้จากหน้าเว็บ (แถบใช้เอง)", "told <id> <turn>  note that the chat which sent the job knows the owner answered this turn on the web page (used by the band)"),
    run: async ([id, turn]) => {
      if (!id || !/^[1-9]\d{0,5}$/.test(turn ?? "")) throw new Error(tr("ใช้: told <id> <turn>", "usage: told <id> <turn>"));
      markTold(id, Number(turn));
    },
  },
  close: { help: tr("close <id> [--owner] [--discard] [--stop] [--take]  ลบ worktree + branch local ของงาน (--owner เมื่อเจ้าของสั่งปิด)", "close <id> [--owner] [--discard] [--stop] [--take]  delete the job's worktree and local branch (--owner when the owner said to close it)"), run: closeCmd },
  take: {
    help: tr("take <id>  ย้ายงานของ session อื่นมาเป็นของ session นี้", "take <id>  move another session's job to this session"),
    run: async ([id]) => {
      if (!id) throw new Error(tr("ใช้: take <id>", "usage: take <id>"));
      if (!thisSession()) throw new Error(tr("ใช้ take ได้จากใน session ของ Claude Code เท่านั้น (ไม่พบ CLAUDE_CODE_SESSION_ID)", "take works only inside a Claude Code session (no CLAUDE_CODE_SESSION_ID)"));
      claim(id, true);
      console.log(tr(`${id} เป็นของ session นี้แล้ว`, `${id} belongs to this session now`));
    },
  },
  handle: {
    help: tr("handle <id> <ทำอะไรอยู่>  บอก band ว่า session นี้รับงานที่รอคำตอบไปจัดการเอง (หายเองเมื่อมี turn ใหม่หรือเกิน 2 ชม.)", "handle <id> <what you are doing>  tell the band this session is dealing with a job that waits for an answer (ends by itself on a new turn or after 2 hours)"),
    run: async ([id, ...note]) => {
      if (!id || !note.length) throw new Error(tr("ใช้: handle <id> <ทำอะไรอยู่>", "usage: handle <id> <what you are doing>"));
      handle(id, note.join(" "));
      console.log(tr(`${id} · band ย้ายไปช่องกำลังทำ จนกว่าจะมี turn ใหม่หรือครบ 2 ชม.`, `${id} · the band shows it as in progress until a new turn, or for 2 hours`));
    },
  },
  _whatsnew: {
    help: tr("_whatsnew <before> <after> <upstream>  (ภายใน) update เรียกหลังดึงโค้ดใหม่ ให้โค้ดรุ่นใหม่เป็นคนบอกว่าขยับจากรุ่นไหนไปรุ่นไหนและเปลี่ยนอะไร", "_whatsnew <before> <after> <upstream>  (internal) called by update after new code arrives, so the new code says which version it moved from and to, and what changed"),
    run: async ([before, after, upstream]) => {
      if (!before || !after || !upstream) throw new Error(tr("ใช้: _whatsnew <before> <after> <upstream>", "usage: _whatsnew <before> <after> <upstream>"));
      for (const l of await whatsNew(before, after, upstream)) console.log(l);
    },
  },
  _drain: {
    help: tr("_drain <id> [turn ที่เพิ่งจบ]  (ภายใน) ส่ง followup ที่เข้าคิวไว้เป็น turn ถัดไป ถ้ายังไม่มี turn ใหม่กว่านั้นเริ่มไปแล้ว", "_drain <id> [the turn that ended]  (internal) send queued followups as the next turn, unless a newer turn has started"),
    run: async ([id, ended]) => {
      if (ended !== undefined && !/^\d+$/.test(ended)) throw new Error(tr("ใช้: _drain <id> [turn ที่เพิ่งจบ เป็นตัวเลข]", "usage: _drain <id> [the turn that ended, a number]"));
      if (id) await drain(id, ended === undefined ? undefined : Number(ended));
    },
  },
  _clickcheck: {
    help: tr("_clickcheck <id>  (ภายใน) แก้ UI แต่ไม่ได้กด หรือแก้ code แต่ไม่ได้ลอง input → เข้าคิว turn ให้ตรวจ", "_clickcheck <id>  (internal) UI changed with no click, or code changed with no input tried → queue a turn to check"),
    run: async ([id]) => {
      if (id) queueChecks(id);
    },
  },
  _verify: {
    help: tr("_verify <id> <turn>  (ภายใน) ผู้ตรวจอิสระ context ใหม่ตัดสินทีละข้อของ run หลัง turn ที่ ledger ครบ เขียน verify.json และส่งข้อที่ไม่ผ่านกลับให้ worker หนึ่งครั้ง", "_verify <id> <turn>  (internal) an independent verifier with a fresh context judges each ask of the run after a turn with a full ledger, writes verify.json and sends what fails back to the worker once"),
    run: async ([id, turn, flag]) => {
      if (!id || !turn) return;
      if (flag === "--mark") markVerify(id, Number(turn));
      else await verifyTurn(id, Number(turn));
    },
  },
  _done: {
    help: tr("_done <id>  (ภายใน) แจ้งเตือนเมื่อ worker จบ turn", "_done <id>  (internal) notify when a worker ends its turn"),
    run: async ([id]) => {
      if (id) await notifyDone(id);
      await runCollector("runs", loadProfile());
    },
  },
  todo: {
    help: tr("todo  ทุกอย่างที่ค้าง เรียงตามความสำคัญ (ลำดับเดียวกับ brief)", "todo  everything pending, most important first (same order as the brief)"),
    run: async () => {
      const fragments = readFragments(await enabledCollectors(loadProfile()));
      console.log(renderTodo(fragments, new Date(), viewer(thisSession(), fragments)));
    },
  },
  eval: {
    help: tr("eval [--again] · eval before · eval full · eval triggers [--reps n] [--again]  ราวกั้นชั้นเร็ว (~1 นาที) ก่อน commit improve: · before เก็บผล fixture ก่อนแก้ · full ชุดเต็มหลายรอบ เทียบกับครั้งก่อน (นานหลายสิบนาที รันเมื่ออยากรู้) · triggers ส่งประโยคใน profile/evals/triggers.json ให้ claude -p แล้วดูว่าเรียก skill ถูกตัวไหม (ใช้ผลเก่าจนกว่า description จะเปลี่ยน)", "eval [--again] · eval before · eval full · eval triggers [--reps n] [--again]  the fast guardrail (about 1 minute) before an improve commit · before: keep fixture results from before the change · full: the whole set several times, against the last one (tens of minutes; run it when you want to know) · triggers: send the sentences in profile/evals/triggers.json to claude -p and see whether the right skill is used (reuses old results until a description changes)"),
    run: async ([sub, ...rest]) => {
      if (sub === "before") return console.log(await evalBefore());
      if (sub === "full") return console.log(await evalFull());
      if (sub === "triggers") return console.log(await evalTriggers(rest));
      if (sub === "gate") {
        if (!rest[0]) throw new Error(tr("ใช้: eval gate <ไฟล์ข้อความ commit> (commit-msg hook)", "usage: eval gate <commit message file> (commit-msg hook)"));
        const trailer = await evalGate(rest[0]);
        if (trailer) console.log(trailer);
        return;
      }
      console.log(await evalNow(sub ? [sub, ...rest] : []));
    },
  },
  web: {
    help: tr("web [--open | --stop | --port <n>]  หน้าเว็บของ twin ในเครื่อง (Live, Projects, Notes, Growth, Profile): --open เปิดใน browser ให้เลยและปิด server เองเมื่อไม่มีหน้าไหนเปิดอยู่ 30 นาที, --stop ปิดตอนนี้, ไม่ใส่ = บอก address แล้วรันจนกด Ctrl+C", "web [--open | --stop | --port <n>]  twin's web page on this computer (Live, Projects, Notes, Growth, Profile): --open opens it in a browser and stops the server once no page has been open for 30 minutes, --stop stops it now, nothing = print the address and run until Ctrl+C"),
    run: web,
  },
  page: {
    help: tr("page [data <ชื่อ> | look <ชื่อ> [<ที่>…] [size:480x800] | press <ชื่อ> [size:480x800] <selector>… | try | resume <ชื่อ> | draft <ชื่อ> [<ตัวอย่าง>] | take <ชื่อ> | pick <ชื่อ> <ตัวอักษร> | keep <ชื่อ> [<ตัวอักษร>] [<ไฟล์>…] | drop <ชื่อ>]  หน้าของเจ้าของใน profile/pages/: ไม่ใส่ = มีหน้าไหน ใช้และทำอะไรได้บ้าง, data พิมพ์ข้อมูลจริงตอนนี้ของชื่อใน uses (เช่น todo, jobs), look ถ่ายภาพที่ 375 768 1280 ทั้งข้อมูลจริงและตอนว่าง (look live projects notes ถ่ายหน้าของ twin เองที่ 1280 ไว้ดูสี), press กดของในหน้าทีละชิ้นแล้วถ่ายภาพ (หน้านั้นจำอะไรเพิ่มไม่ได้ แต่ action ของ twin ทำจริง), try เปิดทุกหน้าดูว่าหน้าไหนหยุด, resume ให้หน้าที่หยุดไปทำงานต่อ, draft ทำสำเนาไว้ลองแก้ (หรือเริ่มหน้าใหม่จากโครงหรือตัวอย่าง), pick เลือกแบบหนึ่งในร่างแล้วทิ้งแบบอื่น, keep เอาร่างมาใช้แทนหน้าจริง (ใส่ตัวอักษรของแบบที่เลือก) โดยหยุดถ้าของเดิมจะเปลี่ยนหรือหาย, drop ทิ้งร่าง", "page [data <name> | look <name> [<place>…] [size:480x800] | press <name> [size:480x800] <selector>… | try | resume <name> | draft <name> [<example>] | take <name> | pick <name> <letter> | keep <name> [<letter>] [<file>…] | drop <name>]  the owner's pages in profile/pages/: nothing = list them with what they use and may do, data prints what a name in uses holds right now (todo, jobs, …), look takes pictures at 375, 768 and 1280 with the data now and with none (look live projects notes takes twin's own pages at 1280, to see colours), press presses things on the page one after another and takes a picture of each (the page remembers nothing of it, but an action of twin is done for real), try opens every page and says which paused, resume lets a paused page go on, draft makes a copy to try a change on (or a new page from the starter or an example), pick settles on one option of the draft, keep uses the draft (with the letter of the option picked) and stops when something the page had would change or go, drop deletes the draft"),
    run: pageCmd,
  },
  look: {
    help: tr("look [draw|check <ชื่อ>]  ตัวละครของเจ้าของใน profile/looks/: draw วาดภาพจาก draw.json (และ shape.glsl) ด้วย renderer ของ engine, check ตรวจไฟล์แล้วถ่ายภาพทุกอารมณ์ให้ดูว่าตาอยู่ตรงไหน, ไม่ใส่ = บอกว่ามีตัวไหนบ้าง", "look [draw|check <name>]  the owner's characters in profile/looks/: draw makes the pictures from draw.json (and shape.glsl) with the engine's renderer, check reads the files and takes a picture of every mood to show where the eyes land, nothing = list them"),
    run: async ([what, name, ...rest]) => {
      if (what === undefined) {
        const { looks, bad } = ownLooks();
        for (const l of looks) console.log(`- ${l.id} · ${l.name}, ${l.helper}`);
        for (const b of bad) console.log(`⚠ ${b.why}`);
        if (!looks.length && !bad.length) console.log(tr("ยังไม่มีตัวละครใน profile/looks/", "No characters in profile/looks/ yet"));
        return;
      }
      if ((what !== "draw" && what !== "check") || !name || rest.length) throw new Error(tr("ใช้: look · look draw <ชื่อ> · look check <ชื่อ>", "usage: look · look draw <name> · look check <name>"));
      const lines = what === "draw" ? await (await import("./lib/draw.ts")).drawLook(name) : await (await import("./lib/look-check.ts")).checkLook(name);
      for (const l of lines) console.log(l);
    },
  },
  mod: {
    help: tr('mod log [<ชื่อ>] · mod save <ชื่อ> "<กำลังจะแก้อะไร>" · mod restore <ชื่อ> <รุ่น> [--memory]  รุ่นก่อนๆ ของหน้าหรือตัวละคร: log ดูตามวันและเหตุผล (รวมที่ลบไปแล้ว), save เก็บก่อนแก้, restore เอารุ่นนั้นกลับมาโดยเก็บของปัจจุบันไว้ก่อน สิ่งที่หน้าจำไว้ไม่ถูกย้อนเว้นแต่ใส่ --memory', 'mod log [<name>] · mod save <name> "<what you are about to change>" · mod restore <name> <version> [--memory]  earlier versions of a page or a character: log lists them by date and reason (deleted ones too), save keeps one before a change, restore brings one back and keeps the present one first; what a page remembers stays unless --memory is given'),
    run: modCmd,
  },
  _mod: { help: "_mod read|on|act|live <page>", run: runMod },
  guard: { help: tr("guard  PreToolUse hook: กันการเขียน state/ runs/ journal/ profile/twin.json และ project อื่น", "guard  PreToolUse hook: stops writes to state/ runs/ journal/ profile/twin.json and other projects"), run: guard },
  "note-check": { help: tr("note-check  PostToolUse hook: ตรวจรูปแบบโน้ตที่เพิ่งเขียน แล้วบอก agent ว่าต้องแก้ตรงไหน", "note-check  PostToolUse hook: checks the shape of a note just written and tells the agent what to fix"), run: noteCheck },
  "band-hook": { help: tr("band-hook  UserPromptSubmit hook: ปุ่มของ band (Answer, Approve, Take) ส่งเข้า run เอง ไม่ต้องรอ agent", "band-hook  UserPromptSubmit hook: the band's buttons (Answer, Approve, Take) go to the run by themselves, without waiting for the agent"), run: bandHook },
};

const mine = () => ownerFiles("commands", Object.keys(COMMANDS));

async function help(): Promise<string> {
  const engine = [`twin ${VERSION}`, "", ...Object.entries(COMMANDS).filter(([k]) => !k.startsWith("_")).map(([, c]) => `bun twin.ts ${c.help}`)];
  const owner = mine();
  const loaded = await Promise.all([...owner.files].map(([name, file]) => loadOwnerCommand(name, file)));
  const lines = [
    ...loaded.map((l) => (l.ok ? `bun twin.ts ${l.name}${l.command.usage ? ` ${l.command.usage}` : ""}  ${l.command.help}` : `⚠ bun twin.ts ${l.name}  ${l.why}`)),
    ...owner.problems.map((p) => `⚠ ${p}`),
  ];
  return [...engine, ...(lines.length ? ["", tr("คำสั่งของคุณเอง (profile/commands/):", "Your own commands (profile/commands/):"), ...lines] : [])].join("\n");
}

async function main(cmd: string | undefined, args: string[]) {
  if (cmd === "--version" || cmd === "-v") return console.log(VERSION);
  if (READ_ROOT !== null && cmd !== "web" && !(cmd === "_mod" && args[0] === "read")) throw new Error(tr(`TWIN_READ_ROOT อ่านอย่างเดียว ใช้ได้กับ bun twin.ts web เท่านั้น`, "TWIN_READ_ROOT is read only and works only with bun twin.ts web"));
  const engine = cmd ? COMMANDS[cmd] : undefined;
  if (engine) {
    if (mine().problems.some((p) => p.startsWith(`profile/commands/${cmd}.ts `))) console.error(tr(`⚠ profile/commands/${cmd}.ts ชื่อซ้ำกับคำสั่งของ engine จึงใช้ของ engine: เปลี่ยนชื่อไฟล์`, `⚠ profile/commands/${cmd}.ts has the name of an engine command, so the engine's is used: rename the file`));
    return engine.run(args);
  }
  const file = cmd ? mine().files.get(cmd) : undefined;
  if (!cmd) return console.log(await help());
  if (!file) {
    console.log(tr(`ไม่รู้จักคำสั่ง ${cmd}\n\n${await help()}`, `Unknown command ${cmd}\n\n${await help()}`));
    process.exit(1);
  }
  const loaded = await loadOwnerCommand(cmd, file);
  if (!loaded.ok) throw new Error(tr(`คำสั่ง ${cmd} ใช้ไม่ได้: ${loaded.why}`, `the command ${cmd} does not work: ${loaded.why}`));
  try {
    await runOwnerCommand(loaded.command, args);
  } catch (e) {
    throw new Error(tr(`คำสั่ง ${cmd} (${shownFile(file)}) ล้ม: ${e instanceof Error ? e.message : String(e)}`, `the command ${cmd} (${shownFile(file)}) failed: ${e instanceof Error ? e.message : String(e)}`));
  }
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  await main(cmd, args);
} catch (e) {
  console.error(e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : e instanceof Error ? e.message : String(e));
  process.exit(1);
}
