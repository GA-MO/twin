import { $ } from "bun";
import { z } from "zod";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { BACKUP_LOG, backupRemote, conflictFiles, joinBackup, logBackup, otherMachines, snapshot, type Snapshot } from "./lib/backup.ts";
import { renderBrief, renderTodo, type Viewer } from "./lib/brief.ts";
import { secretNames } from "./lib/briefs.ts";
import { clean, trimLogs } from "./lib/clean.ts";
import { loadOwnerCommand, runOwnerCommand } from "./lib/command.ts";
import { ORDER_FLAG } from "./lib/decisions.ts";
import { clearCollector, collectorNames, enabledCollectors, type Fragment, isDue, isEnabled, loadCollector, ownerCollectors, readFragments, runCollector, unmetRequirement } from "./lib/collector.ts";
import { approvedNote, GATES, type Gate } from "./lib/contract.ts";
import { claim, close, claudeProblem, describe, drain, followup, handle, listRuns, markTold, markVerify, notifyDone, parsePick, queueChecks, readRun, start, summarize, thisSession, verifyTurn, waitFor } from "./lib/dispatch.ts";
import { before as evalBefore, evalNow, full as evalFull, gate as evalGate } from "./lib/evalgate.ts";
import { ownerFiles } from "./lib/extensions.ts";
import { readIdentity, renderIdentity } from "./lib/identity.ts";
import { isMainMachine, readMachine } from "./lib/machine.ts";
import { MODE_CROWDED_SHARE, MODE_MAX_CHARS, crowded, longestSections, markLoaded, outsideNotice, oversize, refreshMode, writeMode } from "./lib/mode.ts";
import { faultsIn, NOTES_DIR, notesSince, saidOf } from "./lib/notes.ts";
import { notify, scheduleInstalled } from "./lib/os.ts";
import { firstSegment, inside } from "./lib/paths.ts";
import { draftDuePlans } from "./lib/plans.ts";
import { LOOKS } from "./lib/looks.ts";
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
  if (args.length) throw new Error(`audit steps ไม่รู้จัก ${args.join(" ")} · ใช้ audit steps [--since YYYY-MM-DD]`);
  if (since === null) return stepsReport(now).join("\n");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(since) ? new Date(`${since}T00:00:00`) : null;
  if (!from || Number.isNaN(from.getTime()) || from.toLocaleDateString("sv-SE") !== since) throw new Error(`--since ต้องเป็นวันที่จริงแบบ YYYY-MM-DD (ได้ "${since}")`);
  if (from > now) throw new Error(`--since ${since} ยังไม่ถึง · ใส่วันที่ไม่เกินวันนี้`);
  return stepsReport(now, { date: from, label: since }).join("\n");
}

function parseGates(csv: string | null): Gate[] {
  if (!csv) return [];
  const gates = csv.split(",").map((g) => g.trim());
  const bad = gates.filter((g) => !(GATES as readonly string[]).includes(g));
  if (bad.length) throw new Error(`gate ไม่รู้จัก: ${bad.join(",")} (มี: ${GATES.join(",")})`);
  return gates as Gate[];
}

async function dispatch(args: string[]) {
  const [project, slug] = args;
  if (!project || !slug) throw new Error("ใช้: dispatch <project> <slug> < brief");
  const task = (await Bun.stdin.text()).trim();
  if (!task) throw new Error("ต้องส่ง brief ทาง stdin");
  const v = await start(project, slug, task);
  console.log(`ส่งแล้ว ${v.id} · ${v.worktree} · ${v.branch} จาก ${v.base} · port ${v.port}\nรอผล: bun twin.ts wait ${v.id}`);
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
  if (!open.length) return console.log("ไม่มีงานที่เปิดอยู่");
  console.log([...mine.map(describe), ...(others.length ? [`จาก session อื่น (ดูได้ ทำต่อด้วย --take):\n${others.map((v) => `- ${v.id} · ${v.status}`).join("\n")}`] : [])].join("\n\n"));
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
  if (secretFlag !== null && !secretFlag.trim()) throw new Error("--secret ต้องตามด้วยชื่อ secret เช่น --secret replicate-key");
  const secrets = secretNames(secretFlag ?? "");
  const take = args.includes("--take");
  const picks: string[] = [];
  const rest = args.filter((a, i) => {
    if (a === "--take") return false;
    if (a === "--pick") {
      const v = args[i + 1];
      if (!v || v.startsWith("--")) throw new Error("--pick ต้องตามด้วย <lock>=<แบบ> เช่น --pick l1=B");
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
  if (!id) throw new Error("ใช้: followup <id> [--owner] [--fix] [--approve push,shared-write,delete] [--secret <name>[,<name>]] [--pick l1=B] [--take] <ข้อความ | < stdin>");
  const text = message.join(" ").trim() || (process.stdin.isTTY || picks.length ? "" : (await Bun.stdin.text()).trim());
  if (!text && !picks.length) throw new Error("ต้องมีข้อความ ทาง argument หรือ stdin");
  const { queued, view } = await followup(id, approve, text, { take, secrets, fix, picks: picks.map(parsePick) });
  console.log(queued ? `เข้าคิวแล้ว จะส่งต่อทันทีที่ turn ${view.turn} จบ · รอผล: bun twin.ts wait ${id}` : `ส่ง turn ${view.turn} แล้ว · รอผล: bun twin.ts wait ${id}`);
}

async function closeCmd(args: string[]) {
  const discard = args.includes("--discard");
  const stop = args.includes("--stop");
  const take = args.includes("--take");
  const id = args.find((a) => !a.startsWith("--"));
  if (!id) throw new Error("ใช้: close <id> [--discard] [--stop] [--take]");
  console.log(await close(id, { discard, stop, take, dropUnmergedRemote: discard }));
}

const DEFAULT_TIMEOUT_SECONDS = 120;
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
  await Promise.all(
    names.map(async (name) => {
      const timeout = (await loadCollector(name)).timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
      const child = Bun.spawn([process.execPath, join(ROOT, "twin.ts"), "sync", name], { stdout: "pipe", stderr: "pipe", timeout: timeout * 1000, killSignal: "SIGKILL" });
      const out = (await new Response(child.stdout).text()).trim();
      await child.exited;
      console.log(child.signalCode ? `${name}: timeout ${timeout}s` : out || `${name}: exit ${child.exitCode}`);
    }),
  );
}

async function sync(names: string[]) {
  const profile = loadProfile();
  if (names.length) {
    for (const n of names) console.log(`${n}: ${await runCollector(n, profile)}`);
    return;
  }
  const now = new Date();
  const due: string[] = [];
  const enabled = await enabledCollectors(profile);
  for (const name of collectorNames()) if (!enabled.includes(name)) await clearCollector(name);
  for (const name of enabled) if (isDue(await loadCollector(name), name, now)) due.push(name);
  if (due.length) await syncIsolated(due);
  else console.log("ไม่มี collector ที่ถึงรอบ");
  if (!existsSync(BACKUP_LOG) || Date.now() - statSync(BACKUP_LOG).mtimeMs >= BACKUP_EVERY_MS) console.log(`backup: ${(await backup()).line}`);
}

const BACKUP_EVERY_MS = 60 * 60 * 1000;
async function backup(): Promise<Snapshot> {
  const result = await snapshot();
  logBackup(result);
  return result;
}

async function daily() {
  const profile = loadProfile();
  const enabled = await enabledCollectors(profile);
  await syncIsolated(enabled);
  console.log(await clean(false, profile.devRoot, profile.autoClean ? "all" : "runs"));
  console.log((await backup()).line);
  trimLogs();
  const plans = isMainMachine() ? await draftDuePlans(new Date()) : { started: [], failed: [] };
  for (const id of plans.started) console.log(`ร่าง plan: ${id}`);
  for (const f of plans.failed) console.log(`ร่าง plan ไม่ได้: ${f}`);
  const fragments = readFragments(enabled);
  const items = fragments.flatMap((f) => f.items);
  const waiting = items.filter((i) => i.key.startsWith("runs:") && i.score >= 70).length;
  const disk = fragments.find((f) => f.name === "disk")?.body.match(/ว่าง (\S+)/)?.[1];
  const headline = `ต้องดู ${items.length} · รออนุมัติ ${waiting}${plans.started.length ? ` · ร่าง plan ${plans.started.length}` : ""}${disk ? ` · disk ว่าง ${disk}` : ""}`;
  await notify(`${profile.name} เช้านี้`, headline);
  console.log(headline);
}

function conflictAlert(): string | null {
  const files = conflictFiles();
  return files.length ? `แก้ไฟล์เดียวกันจาก 2 เครื่อง ${files.length} ไฟล์ ฉบับที่ไม่ได้ใช้อยู่ใน profile/conflicts/: ${files.slice(0, 3).join(", ")} · ถามเจ้าของว่าเอาฉบับไหน รวมลงไฟล์จริง แล้วลบสำเนานั้น` : null;
}

async function joinMachine(url: string, isMain: boolean) {
  const prev = readProfile();
  const { snapshot: result, mainProfile } = await joinBackup(url, isMain);
  logBackup(result);
  console.log(`- ${result.line}`);
  if (result.offsite !== "pushed") throw new Error("ยังเชื่อมไม่สำเร็จ รันคำสั่งเดิมซ้ำได้");
  const main = Profile.safeParse(mainProfile);
  if (!main.success) throw new Error("อ่าน profile ของเครื่องหลักไม่ได้: อัปเดต twin ทั้ง 2 เครื่องให้เป็นรุ่นเดียวกันแล้วรันซ้ำ");
  const { name, radar, onboarded, look, collectors } = main.data;
  const here = prev ?? { ...main.data, devRoot: null, sources: defaultSources(), autoClean: false, secretService: name, schedule: true, scope: "global" as const };
  if (prev && prev.name !== name) dropModeLinks(prev.name);
  writeProfile({ ...here, name, radar, onboarded, look, collectors: { ...collectors, ...prev?.collectors }, secretService: prev?.secretService ?? prev?.name ?? name });
  const { log } = await setup({ name, devRoot: null, schedule: here.schedule ?? true, scope: null });
  for (const l of log) console.log(`- ${l}`);
  console.log(`\nเชื่อมแล้ว: ${name} ในเครื่องนี้ใช้ตัวตนและโน้ตชุดเดียวกับเครื่องหลัก · secret ต้องใส่ใหม่ในเครื่องนี้ · ${consentLine(loadProfile())}`);
}

async function identityVersions(sub: string, args: string[]) {
  const [version, ...rest] = args;
  if (sub === "log" && !version) return console.log(await versionLog());
  if (sub === "diff" && version && rest.length <= 1) return console.log(await versionDiff(version, rest[0]));
  const isAll = rest.includes("--all");
  const isValid = isAll ? rest.every((a) => a === "--all" || a === "--yes") : rest.length > 0 && !rest.some((a) => a.startsWith("--"));
  if (sub !== "restore" || !version || !isValid) throw new Error("ใช้: identity log · identity diff <รุ่น> [<รุ่น>] · identity restore <รุ่น> <id ของข้อ หรือชื่อหัวข้อ> · identity restore <รุ่น> --all [--yes]");
  const result = await restoreVersion(version, isAll ? { all: true, isSure: rest.includes("--yes") } : { part: rest.join(" ") });
  if (result.state === "same") return console.log("เหมือนที่ใช้อยู่แล้ว ไม่ได้เปลี่ยนอะไร");
  if (result.state === "unsure") throw new Error(["ยังไม่ได้ย้อน: ข้อที่เพิ่มหลังรุ่นนั้นจะหายไป", ...result.lines, "ถ้าเจ้าของตกลง ให้รันคำสั่งเดิมแล้วเติม --yes"].join("\n"));
  for (const line of result.lines) console.log(line);
  const { text } = writeMode();
  const tooLong = text ? oversize(text) : null;
  if (tooLong) console.error(tooLong);
}

async function machines(args: string[]) {
  const usage = "ใช้: machines · machines join <url ของ repo สำรอง> [--main]";
  const isMain = args.includes("--main");
  const [sub, url, ...rest] = args.filter((a) => a !== "--main");
  if (sub === "join" && url && !url.startsWith("-") && !rest.length) return joinMachine(url, isMain);
  if (sub || isMain) throw new Error(usage);
  const result = await backup();
  const m = readMachine();
  const others = await otherMachines();
  console.log(`เครื่องนี้: ${m?.id ?? "-"} · ${isMainMachine() ? "เครื่องหลัก" : "เครื่องเสริม"}`);
  console.log(isMainMachine() ? `เครื่องเสริม: ${others.join(", ") || "ยังไม่มี"}` : `เครื่องเสริมอื่น: ${others.join(", ") || "ไม่มี"}`);
  console.log(result.line);
  const unwritable = Object.keys(m?.unwritable ?? {});
  if (unwritable.length) console.log(`⚠ เครื่องนี้เก็บไม่ได้ ${unwritable.length} ไฟล์ (ชื่อหรือชนิดไฟล์ใช้กับเครื่องนี้ไม่ได้ ยังอยู่ครบในเครื่องอื่น): ${unwritable.slice(0, 3).join(", ")}`);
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
      ? "profile/twin.json แก้ผ่าน CLI เท่านั้น: bun twin.ts profile <key>=<value>"
      : GUARDED_DIRS.some((d) => inside(d, path))
        ? `${firstSegment(ROOT, path)}/ เขียนได้เฉพาะ bun twin.ts: ใช้ \`bun twin.ts sync <name>\` แทนการแก้ไฟล์ตรง`
        : devRoot && inside(devRoot, path) && !inside(ROOT, path)
          ? "แก้ไฟล์ใน project อื่นจากที่นี่ไม่ได้: ส่งงานผ่าน dispatch skill ให้ worker ทำใน worktree ของ project นั้น"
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

const PROFILE_KEYS = `devRoot=<path|none> · radar=<ใครและสนใจอะไร|none> · onboarded=<today|YYYY-MM-DD|none> · autoClean=on|off · language=th|en|auto · look=${LOOKS.join("|")} · maxRuns=<1-${MAX_RUNS_CEILING}> · collector.<name>=on|off · source.claudeCode=on|off · source.git=on|off · source.claudeAi=<conversations.json|none>`;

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
      if (next.devRoot && !existsSync(next.devRoot)) throw new Error(`ไม่พบ ${next.devRoot}`);
    } else if (key === "radar") next.radar = none ? null : value;
    else if (key === "onboarded") next.onboarded = none ? null : value === "today" ? new Date().toLocaleDateString("sv-SE") : value;
    else if (key === "source.claudeCode" || key === "source.git") {
      if (value !== "on" && value !== "off") throw new Error(`${key} ต้องเป็น on หรือ off`);
      next.sources = { ...next.sources, [key.slice("source.".length)]: value === "on" };
    } else if (key === "source.claudeAi") {
      const file = none ? null : exportFile(resolve(value));
      if (file && !existsSync(file)) throw new Error(`ไม่พบไฟล์ ${file}`);
      const isExport = (() => {
        try {
          return file === null || Array.isArray(JSON.parse(readFileSync(file, "utf8")));
        } catch {
          return false;
        }
      })();
      if (!isExport) throw new Error(`${file} ไม่ใช่ conversations.json ที่ export จาก claude.ai (ถ้าเป็น .zip ให้แตกไฟล์ก่อน)`);
      next.sources = { ...next.sources, claudeAi: file };
    } else if (key === "maxRuns") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > MAX_RUNS_CEILING) throw new Error(`maxRuns ต้องเป็นจำนวนเต็ม 1-${MAX_RUNS_CEILING} (ได้ "${value}")`);
      next.maxRuns = n;
    } else if (key === "autoClean") {
      if (value !== "on" && value !== "off") throw new Error("autoClean ต้องเป็น on หรือ off");
      next.autoClean = value === "on";
    } else if (key === "language") {
      const language = LANGS.find((l) => l === value);
      if (!language && value !== "auto") throw new Error(`language must be ${LANGS.join(", ")} or auto (got "${value}")`);
      next.language = language;
    } else if (key === "look") {
      const look = LOOKS.find((l) => l === value);
      if (!look) throw new Error(`look ต้องเป็น ${LOOKS.join(" หรือ ")} (ได้ "${value}")`);
      next.look = look;
    } else if (key.startsWith("collector.")) {
      const name = key.slice("collector.".length);
      if (!collectorNames().includes(name)) throw new Error(`ไม่มี collector ${name} (มี: ${collectorNames().join(", ")})`);
      if (value !== "on" && value !== "off") throw new Error(`${key} ต้องเป็น on หรือ off`);
      next.collectors[name] = value === "on";
    } else throw new Error(`ไม่รู้จัก ${key} · ใช้ได้: ${PROFILE_KEYS}`);
  }
  const saved = Profile.parse(next);
  writeProfile(saved);
  const history = args.some((a) => a.startsWith("source.")) ? await refreshHistory(saved) : null;
  console.log(`บันทึกแล้ว: ${args.join(" ")}`);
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
  if (source === "claudeCode") return `${sessionCount(p.sources.claudeCodeDir)} session ใน ${p.sources.claudeCodeDir}`;
  if (source === "claudeAi") return p.sources.claudeAi ?? "export จาก claude.ai → Settings → Privacy → Export data แล้วรัน bun twin.ts consent claudeAi <conversations.json>";
  return p.devRoot ? `commit ของคุณใน ${ROOT} และ ${p.devRoot}` : `commit ของคุณใน ${ROOT} (ตั้ง devRoot เพื่อรวม repo อื่นและให้ history ใช้ด้วย)`;
}

const HISTORY_NOTICE = {
  cleared: "ลบ state/history แล้ว เพราะไม่เหลือแหล่งที่ให้อ่าน",
  rebuilt: "state/history สร้างใหม่จากแหล่งที่ยังให้อ่านแล้ว",
  skipped: "collector history ปิดอยู่ sync รอบถัดไปจะล้าง state/history ให้",
  failed: "สร้าง state/history ใหม่ไม่สำเร็จ ข้อมูลเดิมอาจยังอยู่ รัน bun twin.ts sync history ซ้ำ",
} as const;

async function consentCmd([source, value, ...rest]: string[]) {
  const p = loadProfile();
  if (source === undefined) {
    for (const key of Object.keys(CONSENT) as ConsentSource[]) {
      const on = consentOn(p, key);
      console.log(`${on ? "✓" : "·"} ${CONSENT[key].label} · ${on ? "ให้อ่าน" : "ยังไม่ให้"} · ใช้ใน ${CONSENT[key].feeds(p)} · ${consentDetail(p, key)}`);
    }
    console.log("\nเปลี่ยน: bun twin.ts consent <claudeCode|git> on|off · bun twin.ts consent claudeAi <conversations.json>|off");
    return;
  }
  const usage = "ใช้: consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]";
  if (!isConsentSource(source) || !value || rest.length) throw new Error(usage);
  if (source !== "claudeAi" && value !== "on" && value !== "off") throw new Error(`consent ${source} ต้องเป็น on หรือ off`);
  if (source === "claudeAi" && (value === "on" || value === "none")) throw new Error("consent claudeAi ต้องบอกที่อยู่ conversations.json ที่ export จาก claude.ai หรือ off เพื่อถอน");
  const before = consentOn(p, source);
  const exportFile = p.sources.claudeAi;
  const history = await profileCmd([`source.${source}=${source === "claudeAi" && value === "off" ? "none" : value}`]);
  if (!before || consentOn(loadProfile(), source) || !history) return;
  const kept =
    source === "claudeAi"
      ? `ไฟล์ export ที่ ${exportFile} ไม่ได้ถูกแตะ ลบเองถ้าไม่ใช้แล้ว`
      : `วันก่อนๆ ใน journal/ ยังมี ${source === "claudeCode" ? "prompt" : "commit"} ที่บันทึกไปแล้ว และใน backup ถ้าเคยสำรองไว้ ลบเองถ้าไม่ต้องการ`;
  console.log(`หยุดอ่าน ${CONSENT[source].label} แล้ว · ${HISTORY_NOTICE[history]} · ${kept}`);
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
    if (READ_ROOT !== null) throw new Error("--open ใช้กับ TWIN_READ_ROOT ไม่ได้ · ใช้ bun twin.ts web");
    const { openWeb } = await import("./lib/web/open.ts");
    const url = await openWeb();
    return console.log(tr(`เปิดแล้ว: ${url}`, `Opened: ${url}`));
  }
  const given = flag(args, "--port");
  const idle = flag(args, "--idle");
  if (args.length) throw new Error(`web ไม่รู้จัก ${args.join(" ")} · ใช้ web [--open | --stop | --port <n>]`);
  if (idle !== null && !/^[1-9]\d{0,8}$/.test(idle)) throw new Error(`--idle ต้องเป็นจำนวน ms (ได้ "${idle}")`);
  if (given !== null && !(/^\d+$/.test(given) && Number(given) >= 1024 && Number(given) <= 65535)) throw new Error(`--port ต้องเป็นเลข 1024-65535 (ได้ "${given}")`);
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
    help: "setup [<ชื่อ agent>] [--dev <path>] [--scope global|project] [--no-schedule | --schedule] [--no-sync] [--no-doctor]  ตั้งชื่อ agent, ตรวจเครื่อง, เขียน profile/, ติดตั้ง <ชื่อ>-mode + SessionStart hook (global: ~/.claude ทุก session · project: เฉพาะ repo นี้) + ตารางเวลา sync แล้วรัน doctor ชั้น 1 และ 2 (รันซ้ำได้)",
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
      await syncIsolated(await enabledCollectors(profile));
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
    help: "update  ดึง engine รุ่นใหม่จาก upstream ของ branch นี้ (fast-forward เท่านั้น) ลง dependency แล้ว setup ซ้ำให้เอง · หยุดถ้าไฟล์ engine ถูกแก้อยู่",
    run: async () => {
      for (const l of await update()) console.log(l.startsWith("  ") ? l : `- ${l}`);
      Bun.spawnSync([process.execPath, join(ROOT, "twin.ts"), "sync", "update"], { stdout: "ignore", stderr: "ignore", timeout: 60_000 });
    },
  },
  doctor: {
    help: "doctor [1|2|3|all]  ตรวจว่า twin พร้อมใช้ไหม พร้อมวิธีแก้ทุกข้อที่ไม่ผ่าน · 1 เครื่องพร้อม (ไม่กี่วินาที, ค่าเริ่มต้น) · 2 ส่งงานจิ๋วให้ worker ใน repo ชั่วคราวแล้วลบทิ้ง · 3 ลองกฎที่เจ้าของยืนยันแล้ว 3 ข้อกับสถานการณ์ใหม่ · all ทุกชั้น",
    run: async (args) => {
      if (args.some((a) => a === "--help" || a === "-h")) return console.log(doctorUsage());
      const { failed } = await doctor(parseTiers(args), (line) => console.log(line));
      if (failed) process.exit(1);
    },
  },
  uninstall: {
    help: "uninstall  เอาสิ่งที่ setup ติดตั้งออกทั้งหมด (hook, skill, แถบสถานะ, ตารางเวลา) แต่เก็บ profile/ notes/ journal/ ไว้",
    run: async () => {
      const saved = await backup();
      const remote = await backupRemote();
      const log = await uninstall();
      for (const l of log.length ? log : [tr("ไม่มีอะไรต้องเอาออก", "nothing to remove")]) console.log(`- ${l}`);
      console.log(`\n${tr(`ข้อมูลของคุณ (profile/, notes/, journal/) ยังอยู่ใน ${ROOT}`, `Your data (profile/, notes/, journal/) is still in ${ROOT}`)}`);
      const again = tr("แล้วรัน bun twin.ts uninstall ซ้ำ", "then run bun twin.ts uninstall again");
      console.log(
        saved.offsite === "pushed"
          ? tr(`สำรองครั้งสุดท้ายไปที่ ${remote} (branch twin-backup) แล้ว · ถ้าไม่ใช้แล้วลบทั้งโฟลเดอร์นี้ได้ ติดตั้งใหม่วันหลังแล้วดึงข้อมูลคืนจาก backup ได้`, `Backed up one last time to ${remote} (branch twin-backup) · if you are done, this folder is safe to delete, and a later install can restore from the backup`) +
            (existsSync(join(ROOT, "profile", "imports")) ? tr(" · ยกเว้นไฟล์ export ประวัติใน profile/imports/ ที่ไม่ถูกสำรอง ย้ายเก็บเองก่อนถ้ายังต้องใช้", " · except the history exports in profile/imports/, which are not backed up: move them first if you still need them") : "")
          : saved.offsite === "failed"
            ? tr(`สำรองครั้งสุดท้ายไม่สำเร็จ (${saved.line}) อย่าเพิ่งลบโฟลเดอร์นี้ · แก้ ${again}`, `The last backup failed (${saved.line}), so do not delete this folder yet · fix it, ${again}`)
            : tr(`ยังไม่มีสำเนานอกเครื่อง ลบโฟลเดอร์นี้แล้วข้อมูลหายถาวร · ถ้าจะเก็บไว้: git remote add backup <private repo> ${again}`, `There is no copy off this computer, so deleting this folder loses your data for good · to keep it: git remote add backup <private repo>, ${again}`),
      );
    },
  },
  mode: {
    help: "mode  (hook) เขียน <ชื่อ>-mode พร้อมกฎ เส้นห้าม และระดับการทำแทนลง state/mode.md ที่ CLAUDE.md import ให้ทุก session และบอก session ที่โหลดของเก่าไปแล้ว (hook ทุก prompt และ Explore/Plan อยู่ที่ lib/mode-hook.ts)",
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
    help: "identity · identity log · identity diff <รุ่น> [<รุ่น>] · identity restore <รุ่น> <id ของข้อ หรือชื่อหัวข้อ | --all [--yes]>  ตรวจไฟล์ตัวตน (rules.json, red-lines.json, autonomy.json, coverage.md) แล้วพิมพ์สิ่งที่ session จะเห็น · log รุ่นที่เก็บไว้พร้อมเหตุผล · diff เทียบเป็นรายข้อ กับที่ใช้อยู่ถ้าให้รุ่นเดียว · restore เอาข้อเดียวกลับมา หรือทั้งฉบับด้วย --all โดยเก็บของปัจจุบันไว้ก่อน",
    run: async ([sub, ...rest]) => {
      if (sub) return identityVersions(sub, rest);
      const id = readIdentity();
      console.log(renderIdentity(id) || "ยังไม่มีกฎ เส้นห้าม หรือระดับการทำแทน");
      console.log(`\ncoverage: ${id.coverage.length} หัวข้อ · มั่นใจเฉลี่ย ${(id.coverage.reduce((s, r) => s + r.confidence, 0) / Math.max(id.coverage.length, 1)).toFixed(1)}/3`);
      const { text } = writeMode();
      const tooLong = text ? oversize(text) : null;
      if (text) console.log(`ทุก session โหลด ${text.length.toLocaleString()} / ${MODE_MAX_CHARS.toLocaleString()} ตัวอักษร${crowded(text) ? ` · เกิน ${100 * MODE_CROWDED_SHARE}% ของงบ: เพิ่มกฎได้เมื่อรวมหรือลบกฎเก่า` : ""}`);
      if (text) {
        const generated = renderIdentity(id).length;
        console.log(`prose ${(text.length - generated).toLocaleString()} · กฎ เส้นห้าม และระดับการทำแทน ${generated.toLocaleString()}${longestSections(text, 5) ? ` · หัวข้อยาวสุด: ${longestSections(text, 5)}` : ""}`);
      }
      if (tooLong) console.error(tooLong);
      if (id.problems.length || tooLong) process.exit(1);
    },
  },
  skills: {
    help: "skills  ตรวจ skill ทุกตัว (engine, profile, mode) ตามแนวทางเขียน skill ของ Anthropic: name, description, ความยาว, ไฟล์อ้างอิง และ description ที่ทับกัน",
    run: async () => {
      const { skills, findings } = checkSkills(ROOT, readProfile()?.name ?? null);
      console.log(renderFindings(skills, findings));
      if (findings.some((f) => f.level === "error")) process.exit(1);
    },
  },
  patterns: {
    help: "patterns [no <n|key>]  งานที่เจ้าของสั่งซ้ำซึ่งควรเป็น skill หรือคำสั่ง และ skill ที่ทับกันหรือไม่มีใครเรียก · no <n|key> เจ้าของไม่เอาข้อนั้น จะไม่เสนออีกและเอาออกจาก brief ทันที",
    run: async ([sub, n]) => {
      if (sub === "no") return console.log(decline(n));
      if (sub) throw new Error("ใช้: patterns หรือ patterns no <เลขข้อ>");
      const index = join(ROOT, "state/patterns/index.md");
      console.log(existsSync(index) ? readFileSync(index, "utf8") : "ยังไม่มีผล: bun twin.ts sync patterns");
    },
  },
  consent: { help: "consent [<claudeCode|git> on|off | claudeAi <conversations.json>|off]  ดูว่าให้อ่านประวัติแหล่งไหนไว้ อ่านไปเท่าไหร่ ใครใช้ แล้วให้หรือถอนทีละแหล่ง", run: consentCmd },
  profile: { help: `profile [key=value ...]  ดูหรือแก้ profile/twin.json · ${PROFILE_KEYS}`, run: async (args) => void (await profileCmd(args)) },
  secret: {
    help: "secret <name>  เก็บ secret (API key, token) ใน secret store ของเครื่อง: Keychain / Credential Manager / libsecret",
    run: async ([name]) => {
      if (!name || !SECRET_NAME.test(name)) throw new Error("ใช้: secret <name> (a-z0-9-) แล้ววางค่า หรือส่งทาง stdin");
      const value = await readHidden(`วางค่า ${name} แล้วกด Enter (ไม่แสดงบนจอ):`);
      if (!value) throw new Error("ไม่ได้ใส่ค่า");
      await setSecret(name, value);
      console.log(`เก็บ ${name} แล้ว`);
    },
  },
  new: {
    help: "new <template> <name> [--idea notes/<file>] [--github]  สร้าง project ใหม่จาก template ใน devRoot (+ GitHub private)",
    run: async (args) => {
      const idea = flag(args, "--idea");
      const github = args.includes("--github");
      const unknown = args.filter((a) => a.startsWith("--") && a !== "--github");
      if (unknown.length) throw new Error(`ไม่รู้จัก ${unknown.join(", ")} · ใช้: new <template> <name> [--idea notes/<file>] [--github]`);
      const [template, name] = args.filter((a) => !a.startsWith("--"));
      const devRoot = loadProfile().devRoot;
      if (!devRoot) throw new Error("ยังไม่ได้ตั้ง devRoot: bun twin.ts profile devRoot=<path>");
      if (!template || !name) throw new Error(`ใช้: new <template> <name> [--idea notes/<file>] [--github] · template: ${templates(devRoot).join(", ")}`);
      console.log(await scaffold(devRoot, template, name, { idea, github }));
    },
  },
  daily: { help: "daily  sync ทุกตัว + ปิด run ที่ merge แล้ว (+ clean cache เมื่อ autoClean=on) + backup journal, notes, profile + ร่าง plan ให้ todo ที่ถึง due + แจ้งเตือนสรุปเช้า", run: daily },
  clean: {
    help: "clean [--dry]  ลบของที่สร้างใหม่ได้ (node_modules ฯลฯ ใน repo ที่ไม่แตะ 14 วัน, cache, run เก่า)",
    run: async (args) => console.log(await clean(args.includes("--dry"), loadProfile().devRoot, "all")),
  },
  machines: { help: "machines [join <url> [--main]]  sync ตัวตน โน้ต และ journal กับเครื่องอื่นผ่าน repo สำรองเดี๋ยวนี้ แล้วบอกว่ามีเครื่องไหนบ้าง · join เชื่อมเครื่องนี้เข้ากับข้อมูลที่มีอยู่ (--main เมื่อมาแทนเครื่องหลักเดิม)", run: machines },
  sync: { help: "sync [collector...]  รัน collector ที่เปิดและถึงรอบ (หรือที่ระบุชื่อ)", run: sync },
  brief: {
    help: "brief  สรุปสถานะสั้นสำหรับเริ่ม session",
    run: async () => {
      const profile = readProfile();
      if (!profile) return console.log("# twin · ยังไม่ได้ setup\nรัน `bun twin.ts setup` ในเทอร์มินัลก่อน แล้วเปิด claude ใหม่");
      const enabled = await enabledCollectors(profile);
      for (const name of enabled) if ((await loadCollector(name)).refreshOnBrief) await runCollector(name, profile);
      const fragments = readFragments(enabled);
      const notices = [...mine().problems, ...ownerCollectors().problems, ...skillNotices(profile.name, profile.scope)];
      console.log(renderBrief(profile.name, fragments, new Date(), viewer((await hookInput())?.session_id ?? thisSession(), fragments), notices, [claudeProblem(), doctorAlert(new Date()), conflictAlert()].filter((a) => a !== null)));
      process.exit(0);
    },
  },
  audit: {
    help: "audit [steps [--since YYYY-MM-DD]]  นับสัญญาณ 7 วันว่าเข้มไปหรืออ่อนไปตรงไหน · steps: worker ลงขั้นของ playbook ครบไหม ข้ามขั้นไหนบ่อย ตั้งแต่วันที่ให้ (ไม่ใส่ = 7 วัน)",
    run: async (args) => {
      if (args[0] === "steps") {
        console.log(stepsCmd(args.slice(1)));
        return;
      }
      await runCollector("audit", loadProfile());
      console.log(readFileSync(join(ROOT, "state/audit/index.md"), "utf8"));
    },
  },
  dispatch: { help: "dispatch <project> <slug> < brief  ส่งงานให้ worker ทำใน worktree ของ project นั้น", run: dispatch },
  runs: { help: "runs [id]  งานที่ส่งไปและสถานะ", run: runs },
  wait: {
    help: "wait <id>  รอจนงานจบ turn แล้วพิมพ์ report (รันแบบ background)",
    run: async ([id]) => {
      if (!id) throw new Error("ใช้: wait <id>");
      console.log(describe(await waitFor(id)));
    },
  },
  followup: { help: "followup <id> [--owner] [--fix] [--approve gates] [--secret names] [--pick l1=B] [--take] <ข้อความ>  ส่ง turn ถัดไป (--owner เมื่อส่งต่อคำที่เจ้าของสั่งหรือเลือกแล้ว ไม่ใช่ตัดสินแทน; --fix เมื่อเจ้าของส่งงานกลับไปแก้เพราะผลผิด; อนุมัติ gate เฉพาะ turn นั้น; --secret เพิ่ม secret ให้งานตั้งแต่ turn นี้; --pick แบบที่เจ้าของเลือกให้ส่วนที่ ล็อก ไว้ ซ้ำได้ ผสมได้ด้วย + เช่น l1=A+C; --take รับงานของ session อื่น)", run: followupCmd },
  told: {
    help: "told <id> <turn>  จดว่าแชทที่ส่งงานรู้แล้วว่าเจ้าของตอบ turn นี้จากหน้าเว็บ (แถบใช้เอง)",
    run: async ([id, turn]) => {
      if (!id || !/^[1-9]\d{0,5}$/.test(turn ?? "")) throw new Error("ใช้: told <id> <turn>");
      markTold(id, Number(turn));
    },
  },
  close: { help: "close <id> [--owner] [--discard] [--stop] [--take]  ลบ worktree + branch local ของงาน (--owner เมื่อเจ้าของสั่งปิด)", run: closeCmd },
  take: {
    help: "take <id>  ย้ายงานของ session อื่นมาเป็นของ session นี้",
    run: async ([id]) => {
      if (!id) throw new Error("ใช้: take <id>");
      if (!thisSession()) throw new Error("ใช้ take ได้จากใน session ของ Claude Code เท่านั้น (ไม่พบ CLAUDE_CODE_SESSION_ID)");
      claim(id, true);
      console.log(`${id} เป็นของ session นี้แล้ว`);
    },
  },
  handle: {
    help: "handle <id> <ทำอะไรอยู่>  บอก band ว่า session นี้รับงานที่รอคำตอบไปจัดการเอง (หายเองเมื่อมี turn ใหม่หรือเกิน 2 ชม.)",
    run: async ([id, ...note]) => {
      if (!id || !note.length) throw new Error("ใช้: handle <id> <ทำอะไรอยู่>");
      handle(id, note.join(" "));
      console.log(`${id} · band ย้ายไปช่องกำลังทำ จนกว่าจะมี turn ใหม่หรือครบ 2 ชม.`);
    },
  },
  _whatsnew: {
    help: "_whatsnew <before> <after> <upstream>  (ภายใน) update เรียกหลังดึงโค้ดใหม่ ให้โค้ดรุ่นใหม่เป็นคนบอกว่าขยับจากรุ่นไหนไปรุ่นไหนและเปลี่ยนอะไร",
    run: async ([before, after, upstream]) => {
      if (!before || !after || !upstream) throw new Error("ใช้: _whatsnew <before> <after> <upstream>");
      for (const l of await whatsNew(before, after, upstream)) console.log(l);
    },
  },
  _drain: {
    help: "_drain <id> [turn ที่เพิ่งจบ]  (ภายใน) ส่ง followup ที่เข้าคิวไว้เป็น turn ถัดไป ถ้ายังไม่มี turn ใหม่กว่านั้นเริ่มไปแล้ว",
    run: async ([id, ended]) => {
      if (ended !== undefined && !/^\d+$/.test(ended)) throw new Error("ใช้: _drain <id> [turn ที่เพิ่งจบ เป็นตัวเลข]");
      if (id) await drain(id, ended === undefined ? undefined : Number(ended));
    },
  },
  _clickcheck: {
    help: "_clickcheck <id>  (ภายใน) แก้ UI แต่ไม่ได้กด หรือแก้ code แต่ไม่ได้ลอง input → เข้าคิว turn ให้ตรวจ",
    run: async ([id]) => {
      if (id) queueChecks(id);
    },
  },
  _verify: {
    help: "_verify <id> <turn>  (ภายใน) ผู้ตรวจอิสระ context ใหม่ตัดสินทีละข้อของ run หลัง turn ที่ ledger ครบ เขียน verify.json (โหมด observe ไม่บล็อก)",
    run: async ([id, turn, flag]) => {
      if (!id || !turn) return;
      if (flag === "--mark") markVerify(id, Number(turn));
      else await verifyTurn(id, Number(turn));
    },
  },
  _done: {
    help: "_done <id>  (ภายใน) แจ้งเตือนเมื่อ worker จบ turn",
    run: async ([id]) => {
      if (id) await notifyDone(id);
      await runCollector("runs", loadProfile());
    },
  },
  todo: {
    help: "todo  ทุกอย่างที่ค้าง เรียงตามความสำคัญ (ลำดับเดียวกับ brief)",
    run: async () => {
      const fragments = readFragments(await enabledCollectors(loadProfile()));
      console.log(renderTodo(fragments, new Date(), viewer(thisSession(), fragments)));
    },
  },
  eval: {
    help: "eval [--again] · eval before · eval full · eval triggers [--reps n] [--again]  ราวกั้นชั้นเร็ว (~1 นาที) ก่อน commit improve: · before เก็บผล fixture ก่อนแก้ · full ชุดเต็มหลายรอบ เทียบกับครั้งก่อน (นานหลายสิบนาที รันเมื่ออยากรู้) · triggers ส่งประโยคใน profile/evals/triggers.json ให้ claude -p แล้วดูว่าเรียก skill ถูกตัวไหม (ใช้ผลเก่าจนกว่า description จะเปลี่ยน)",
    run: async ([sub, ...rest]) => {
      if (sub === "before") return console.log(await evalBefore());
      if (sub === "full") return console.log(await evalFull());
      if (sub === "triggers") return console.log(await evalTriggers(rest));
      if (sub === "gate") {
        if (!rest[0]) throw new Error("ใช้: eval gate <ไฟล์ข้อความ commit> (commit-msg hook)");
        const trailer = await evalGate(rest[0]);
        if (trailer) console.log(trailer);
        return;
      }
      console.log(await evalNow(sub ? [sub, ...rest] : []));
    },
  },
  web: {
    help: "web [--open | --stop | --port <n>]  หน้าเว็บของ twin ในเครื่อง (Live, Projects, Notes, Growth, Profile): --open เปิดใน browser ให้เลยและปิด server เองเมื่อไม่มีหน้าไหนเปิดอยู่ 30 นาที, --stop ปิดตอนนี้, ไม่ใส่ = บอก address แล้วรันจนกด Ctrl+C",
    run: web,
  },
  guard: { help: "guard  PreToolUse hook: กันการเขียน state/ runs/ journal/ profile/twin.json และ project อื่น", run: guard },
  "note-check": { help: "note-check  PostToolUse hook: ตรวจรูปแบบโน้ตที่เพิ่งเขียน แล้วบอก agent ว่าต้องแก้ตรงไหน", run: noteCheck },
  "band-hook": { help: "band-hook  UserPromptSubmit hook: ปุ่มของ band (Answer, Approve, Take) ส่งเข้า run เอง ไม่ต้องรอ agent", run: bandHook },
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
  return [...engine, ...(lines.length ? ["", "คำสั่งของคุณเอง (profile/commands/):", ...lines] : [])].join("\n");
}

async function main(cmd: string | undefined, args: string[]) {
  if (cmd === "--version" || cmd === "-v") return console.log(VERSION);
  if (READ_ROOT !== null && cmd !== "web") throw new Error(`TWIN_READ_ROOT อ่านอย่างเดียว ใช้ได้กับ bun twin.ts web เท่านั้น`);
  const engine = cmd ? COMMANDS[cmd] : undefined;
  if (engine) {
    if (mine().problems.some((p) => p.startsWith(`profile/commands/${cmd}.ts `))) console.error(`⚠ profile/commands/${cmd}.ts ชื่อซ้ำกับคำสั่งของ engine จึงใช้ของ engine: เปลี่ยนชื่อไฟล์`);
    return engine.run(args);
  }
  const file = cmd ? mine().files.get(cmd) : undefined;
  if (!cmd) return console.log(await help());
  if (!file) {
    console.log(`ไม่รู้จักคำสั่ง ${cmd}\n\n${await help()}`);
    process.exit(1);
  }
  const loaded = await loadOwnerCommand(cmd, file);
  if (!loaded.ok) throw new Error(`คำสั่ง ${cmd} ใช้ไม่ได้: ${loaded.why}`);
  try {
    await runOwnerCommand(loaded.command, args);
  } catch (e) {
    throw new Error(`คำสั่ง ${cmd} (${relative(ROOT, file)}) ล้ม: ${e instanceof Error ? e.message : String(e)}`);
  }
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  await main(cmd, args);
} catch (e) {
  console.error(e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : e instanceof Error ? e.message : String(e));
  process.exit(1);
}
