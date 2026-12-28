import { afterAll, beforeAll, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { sandbox, STUB_LEDGER, STUB_NO_VERIFIER, withLedger, type Sandbox } from "./harness.ts";
import { isWindows, stub, systemPath } from "./system.ts";

let s: Sandbox;
let project = "";
let calls = "";

const REPORT = { outcome: "done", did: "ทำแล้ว", pending: "-", discovered: "-", verified: "-", clicked: [], removed: [], ideas: [], gates_requested: [] };

const BRIEF = `title: Fix the button
ชนิด: bug
ขนาด: เล็ก
เป้าหมาย: ปุ่มบันทึกกดได้
อ้างอิง: src/save.ts
ห้าม: เพิ่ม dependency
เสร็จเมื่อ: กดแล้วบันทึก
ลงที่: push branch นี้เท่านั้น
อาการ: กดแล้วเงียบ
ทำซ้ำที่: ในเครื่อง ด้วย test
คงไว้: หน้ารายการ`;

beforeAll(() => {
  s = sandbox("twin-dispatch-");
  calls = join(s.work, "claude-calls.log");
  stub(s.bin, "claude", `if [ "$1" = agents ]; then echo "[]"; exit 0; fi\nif [ "$1" = auth ]; then echo '{"loggedIn": true}'; exit 0; fi\n${STUB_NO_VERIFIER}\n${STUB_LEDGER}\n[ -f ${JSON.stringify(slowFlag())} ] && sleep 3\necho "$PWD $*" >> ${JSON.stringify(calls)}\necho "$GIT_AUTHOR_NAME <$GIT_AUTHOR_EMAIL> $GIT_COMMITTER_NAME <$GIT_COMMITTER_EMAIL>" > ${JSON.stringify(identityLog())}\n[ -f ${JSON.stringify(pushScript())} ] && sh ${JSON.stringify(pushScript())} >> ${JSON.stringify(pushLog())} 2>&1\nprintf '%s' '${withLedger(JSON.stringify({ subtype: "success", is_error: false, result: "ok", structured_output: REPORT }))}'`);
  project = join(s.work, "proj");
  mkdirSync(project, { recursive: true });
  s.git(project, "init", "-q", "-b", "main");
  s.git(project, "commit", "-q", "--allow-empty", "-m", "base");
  expect(s.twin(["setup", "gamo", "--no-schedule", "--no-doctor"]).code).toBe(0);
}, 120_000);

afterAll(() => s.remove());

function slowFlag() {
  return join(s.work, "slow");
}
function pushScript() {
  return join(s.work, "push.sh");
}
function identityLog() {
  return join(s.work, "identity.log");
}
function pushLog() {
  return join(s.work, "push.log");
}

const age = (dir: string) => {
  const old = new Date(Date.now() - 3_600_000);
  for (const d of readdirSync(dir)) utimesSync(join(dir, d), old, old);
};

const idFrom = (out: string) => out.match(/ส่งแล้ว (\S+)/)?.[1] ?? "";

test("a worker's branch and worktree are named after the agent in the profile", () => {
  const sent = s.twin(["dispatch", project, "save-btn"], BRIEF);
  expect(sent.err).toBe("");
  expect(sent.out).toContain("gamo/save-btn");
  const id = idFrom(sent.out);
  expect(existsSync(join(project, ".claude/worktrees/gamo-save-btn"))).toBe(true);
  expect(s.git(project, "branch", "--list", "gamo/save-btn")).toContain("gamo/save-btn");
  expect(JSON.parse(readFileSync(join(s.repo, "runs", id, "run.json"), "utf8")).agent).toBe("gamo");
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  expect(s.twin(["close", id]).code).toBe(0);
  expect(existsSync(join(project, ".claude/worktrees/gamo-save-btn"))).toBe(false);
}, 120_000);

test("closing a job whose brief names a note says which line to add to it", () => {
  s.write("notes/2026-11-01-save.md", "---\nkind: todo\n---\n# Save\n");
  const id = idFrom(s.twin(["dispatch", project, "from-note"], BRIEF.replace("src/save.ts", "notes/2026-11-01-save.md, src/save.ts")).out);
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  expect(s.twin(["close", id]).out).toMatch(new RegExp(`## Story ของ notes/2026-11-01-save.md: - \\d{4}-\\d\\d-\\d\\d <ได้อะไร> · ${id}`));
}, 120_000);

test("an owner who writes English reads a close, its refusals and the note it writes in English", () => {
  const en = (...args: string[]) => s.twin(args, "", { TWIN_LANG: "en" });
  const thai = /\p{Script=Thai}/u;
  s.write("notes/2026-11-02-shots/before.txt", "x");
  s.write("notes/2026-11-02-save.md", "---\nkind: todo\n---\n# Save\n");
  const id = idFrom(s.twin(["dispatch", project, "in-english"], BRIEF.replace("src/save.ts", "notes/2026-11-02-save.md, notes/2026-11-02-shots/before.txt, src/save.ts")).out);
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  const closed = en("close", id);
  expect(closed.out).toStartWith(`Closed ${id} · removed the worktree and the local branch`);
  expect(closed.out).toContain("wrote a note for the attachments in notes/2026-11-02-shots/");
  expect(closed.out).toMatch(new RegExp(`add to ## Story in notes/2026-11-02-save.md: - \\d{4}-\\d\\d-\\d\\d <what came of it> · ${id}`));
  expect(closed.out).not.toMatch(thai);
  const note = readFileSync(join(s.repo, "notes/2026-11-02-shots.md"), "utf8");
  expect(note).toContain("# Attachments from proj: in-english\n\n1 file in notes/2026-11-02-shots/ used by these runs.");
  expect(note).toContain(`Runs that use it:\n- ${id}`);
  expect(note).not.toMatch(thai);
  expect(en("close", id).out).toContain("Already closed");
  expect(en("followup", id, "more").err).toContain("this run is closed");
  expect(en("wait", "nothing-here").err).toContain("there is no run nothing-here: list them with bun twin.ts runs");
}, 120_000);

test("a worker commits as the project's git identity, whatever identity it copies from the log", () => {
  s.git(project, "config", "user.name", "Owner");
  s.git(project, "config", "user.email", "owner@example.com");
  const id = idFrom(s.twin(["dispatch", project, "identity"], BRIEF).out);
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  expect(readFileSync(identityLog(), "utf8").trim()).toBe("Owner <owner@example.com> Owner <owner@example.com>");
  expect(s.twin(["close", id]).code).toBe(0);
  s.git(project, "config", "--unset", "user.name");
  s.git(project, "config", "--unset", "user.email");
}, 120_000);

test("close keeps files git ignores but cannot rebuild, without leaving anything untracked in the main checkout", () => {
  const id = idFrom(s.twin(["dispatch", project, "keep-clips"], BRIEF).out);
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  const wt = join(project, ".claude/worktrees/gamo-keep-clips");
  const exclude = join(project, ".git/info/exclude");
  const excludeBefore = readFileSync(exclude, "utf8");
  appendFileSync(exclude, "clips/\ndemo/*.mp4\nnode_modules/\n.env.local\n");
  mkdirSync(join(project, "clips"), { recursive: true });
  writeFileSync(join(project, "clips/old.mp4"), "already here");
  writeFileSync(join(project, ".env.local"), "KEY=1");
  const put = (rel: string, text: string) => {
    mkdirSync(join(wt, rel, ".."), { recursive: true });
    writeFileSync(join(wt, rel), text);
  };
  put("clips/old.mp4", "regenerated in the worktree");
  put("clips/new.mp4", "paid clip");
  put("clips/node_modules/pkg/index.js", "cache inside a kept folder");
  put("demo/cheerful.mp4", "demo");
  put("node_modules/pkg/index.js", "x");
  put("packages/docs/.astro/data-store.json", "{}");
  put(".env.local", "KEY=stale copy from dispatch");
  put(".gitignore", "only-here.bin\n.astro/\n");
  put("only-here.bin", "ignored on this branch only");
  put(".claude/worktrees/agent-1/.git", "gitdir: elsewhere");
  put(".claude/worktrees/agent-1/src.ts", "delegate");

  const closed = s.twin(["close", id]);
  expect(closed.err).toBe("");
  expect(closed.out).toContain("เก็บไฟล์ที่ git ไม่ track 2 ไฟล์ไว้ใน checkout หลัก");
  expect(closed.out).toContain(`อีก 2 ไฟล์ชื่อชนกันหรือ checkout หลักไม่ ignore จึงเก็บไว้ที่ .twin-kept/${id}`);
  expect(existsSync(wt)).toBe(false);
  expect(readFileSync(join(project, "clips/new.mp4"), "utf8")).toBe("paid clip");
  expect(readFileSync(join(project, "demo/cheerful.mp4"), "utf8")).toBe("demo");
  expect(readFileSync(join(project, "clips/old.mp4"), "utf8")).toBe("already here");
  expect(readFileSync(join(project, ".twin-kept", id, "clips/old.mp4"), "utf8")).toBe("regenerated in the worktree");
  expect(readFileSync(join(project, ".twin-kept", id, "only-here.bin"), "utf8")).toBe("ignored on this branch only");
  expect(existsSync(join(project, "node_modules"))).toBe(false);
  expect(existsSync(join(project, "clips/node_modules"))).toBe(false);
  expect(existsSync(join(project, ".twin-kept", id, "packages"))).toBe(false);
  expect(existsSync(join(project, ".claude/worktrees/agent-1"))).toBe(false);
  expect(readdirSync(project).filter((f) => f.startsWith(".env.local"))).toEqual([".env.local"]);
  expect(readFileSync(join(project, ".env.local"), "utf8")).toBe("KEY=1");
  expect(existsSync(join(project, ".twin-kept", id, ".env.local"))).toBe(false);
  expect(s.git(project, "status", "--porcelain")).toBe("");
  for (const p of ["clips", "demo", ".env.local", ".twin-kept"]) rmSync(join(project, p), { recursive: true });
  writeFileSync(exclude, excludeBefore);
}, 120_000);

test("a worker finds the project's dependencies installed from its lockfile, so it can typecheck and run the app", () => {
  const app = join(s.work, "app");
  mkdirSync(join(app, "dep"), { recursive: true });
  writeFileSync(join(app, "dep/package.json"), JSON.stringify({ name: "dep", version: "1.0.0" }));
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", dependencies: { dep: "file:./dep" } }));
  writeFileSync(join(app, ".gitignore"), "node_modules/\n");
  s.git(s.work, "init", "-q", "-b", "main", app);
  expect(Bun.spawnSync([process.execPath, "install"], { cwd: app }).exitCode).toBe(0);
  rmSync(join(app, "node_modules"), { recursive: true });
  s.git(app, "add", "-A");
  s.git(app, "commit", "-q", "-m", "app");

  const id = idFrom(s.twin(["dispatch", app, "deps"], BRIEF).out);
  expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
  expect(existsSync(join(app, ".claude/worktrees/gamo-deps/node_modules/dep/package.json"))).toBe(true);
  expect(s.twin(["close", id]).code).toBe(0);
}, 120_000);

test("a brief naming a secret the store does not have is refused before any worktree exists", () => {
  const r = s.twin(["dispatch", project, "needs-key"], BRIEF.replace("ชนิด: bug", "ชนิด: bug\nsecret: twin-test-absent-key"));
  expect(r.code).toBe(1);
  expect(r.err).toContain("bun twin.ts secret twin-test-absent-key");
  expect(existsSync(join(project, ".claude/worktrees/gamo-needs-key"))).toBe(false);
}, 120_000);

test("without the claude command, dispatch says how to install it before any worktree exists, and the brief warns first", () => {
  const noClaude = { PATH: systemPath() };
  const r = s.twin(["dispatch", project, "no-claude"], BRIEF, noClaude);
  expect(r.code).toBe(1);
  expect(r.err).toContain("ไม่พบคำสั่ง claude");
  expect(r.err).toContain("https://claude.ai/install");
  expect(existsSync(join(project, ".claude/worktrees/gamo-no-claude"))).toBe(false);
  expect(s.twin(["brief"], "", noClaude).out).toContain("⚠ ไม่พบคำสั่ง claude");
  expect(s.twin(["brief"]).out).not.toContain("ไม่พบคำสั่ง claude");
}, 120_000);

test("a claude command that is not signed in is refused the same way, with how to sign in", () => {
  const bin = join(s.work, "bin-signed-out");
  mkdirSync(bin, { recursive: true });
  stub(bin, "claude", `echo '{"loggedIn": false, "authMethod": "none"}'\nexit 1`);
  const signedOut = { PATH: systemPath(bin) };
  const r = s.twin(["dispatch", project, "signed-out"], BRIEF, signedOut);
  expect(r.code).toBe(1);
  expect(r.err).toContain("ยังไม่ได้ล็อกอิน");
  expect(existsSync(join(project, ".claude/worktrees/gamo-signed-out"))).toBe(false);
  expect(s.twin(["brief"], "", signedOut).out).toContain("⚠ คำสั่ง claude ยังไม่ได้ล็อกอิน");
  expect(s.twin(["brief"]).out).not.toContain("ล็อกอิน");
}, 120_000);

test("a run written by an earlier engine, with no agent field, still lists, follows up and closes, and close sweeps merged delegate worktrees", () => {
  const wt = (dir: string, branch: string) => s.git(project, "worktree", "add", "-q", "-b", branch, join(project, ".claude/worktrees", dir), "main");
  wt("gamo-old", "gamo/old");
  wt("agent-merged", "gamo/old-helper");
  wt("agent-wip", "gamo/wip");
  s.git(join(project, ".claude/worktrees/agent-wip"), "commit", "-q", "--allow-empty", "-m", "wip");
  wt("agent-other", "someone/else");
  const detach = (dir: string) => s.git(project, "worktree", "add", "-q", "--detach", join(project, ".claude/worktrees", dir), "main");
  detach("gamo-uat-left");
  detach("gamo-uat-unpushed");
  s.git(join(project, ".claude/worktrees/gamo-uat-unpushed"), "commit", "-q", "--allow-empty", "-m", "only here");
  detach("someone-detached");
  const id = "1022-1107-proj-old";
  const dir = join(s.repo, "runs", id);
  mkdirSync(join(dir, "turn-1"), { recursive: true });
  writeFileSync(
    join(dir, "run.json"),
    JSON.stringify({ id, project: "proj", repo: project, slug: "old", worktree: join(project, ".claude/worktrees/gamo-old"), branch: "gamo/old", base: "main", session: "11111111-2222-3333-4444-555555555555", port: 4102, startedAt: "2026-10-22T04:07:00.000Z", budgetUsd: 5 }),
  );
  writeFileSync(join(dir, "owner"), "a-session-that-closed");
  writeFileSync(join(dir, "contract.md"), "old contract");
  for (const [f, v] of [["pid", "1"], ["exit", "0"], ["prompt.md", "go"]]) writeFileSync(join(dir, "turn-1", f!), v!);
  writeFileSync(join(dir, "turn-1/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: { ...REPORT, outcome: "needs-input", question: "สีไหน", inputs_tried: [] } }));

  const me = { CLAUDE_CODE_SESSION_ID: "me" };
  expect(s.twin(["runs"], "", me).out).toContain(`${id} · finished · turn 1`);
  const json = JSON.parse(s.twin(["runs", "--json"], "", me).out);
  expect(json.runs.find((r: { id: string }) => r.id === id).report.question).toBe("สีไหน");

  const runJson = readFileSync(join(dir, "run.json"), "utf8");
  const ownerBefore = readFileSync(join(dir, "owner"), "utf8");
  const missingKey = s.twin(["followup", id, "--secret", "twin-test-absent-key", "ใช้ key ใหม่"], "", me);
  expect(missingKey.code).toBe(1);
  expect(missingKey.err).toContain("bun twin.ts secret twin-test-absent-key");
  expect(s.twin(["followup", id, "--secret", "path", "x"], "", me).err).toContain("PATH");
  expect(s.twin(["followup", id, "--secret", "", "x"], "", me).err).toContain("--secret");
  expect(readFileSync(join(dir, "run.json"), "utf8")).toBe(runJson);
  expect(readFileSync(join(dir, "owner"), "utf8")).toBe(ownerBefore);
  expect(existsSync(join(dir, "turn-2"))).toBe(false);

  const sent = s.twin(["followup", id, "--take", "--fix", "--approve", "push", "สีน้ำเงิน", "ไม่ใช่", "--fix"], "", me);
  expect(sent.err).toBe("");
  expect(s.twin(["wait", id], "", me).out).toContain(`${id} · finished · turn 2`);
  expect(readFileSync(calls, "utf8")).toContain("--resume 11111111-2222-3333-4444-555555555555");
  const argv: string[] = JSON.parse(readFileSync(join(dir, "turn-2/command.json"), "utf8"));
  expect(argv[0]).toBe("claude");
  expect(argv).not.toContain("--append-system-prompt-file");
  expect(argv).toContain("--strict-mcp-config");
  expect(argv[argv.indexOf("--tools") + 1]?.split(",")).toEqual(expect.arrayContaining(["Bash", "Read", "Edit", "Write", "Skill", "Agent", "TaskCreate"]));
  expect(readFileSync(calls, "utf8")).toContain(argv.slice(1).join(" "));
  expect(readFileSync(join(dir, "turn-2/prompt.md"), "utf8")).toBe("Approved: push (this turn only)\nสีน้ำเงิน ไม่ใช่ --fix");
  expect(readFileSync(join(dir, "turn-2/touch"), "utf8")).toBe("fix");

  const blocker = join(s.repo, "runs", "1022-1200-proj-open");
  mkdirSync(join(blocker, "turn-1"), { recursive: true });
  writeFileSync(join(blocker, "run.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "run.json"), "utf8")), id: "1022-1200-proj-open", repo: `${project}/`, worktree: join(project, ".claude/worktrees/gamo-open") }));
  for (const [f, v] of [["pid", "1"], ["exit", "0"], ["result.json", "{}"], ["err.log", ""]]) writeFileSync(join(blocker, "turn-1", f!), v!);
  mkdirSync(join(s.repo, "runs", "1022-1300-broken"), { recursive: true });
  writeFileSync(join(s.repo, "runs", "1022-1300-broken", "run.json"), "{ not json");
  wt("agent-scratch", "gamo/scratch");
  age(join(project, ".claude/worktrees"));
  mkdirSync(join(project, ".claude/worktrees/agent-scratch/.twin-scratch"));
  writeFileSync(join(project, ".claude/worktrees/agent-scratch/.twin-scratch/still.png"), "png");
  s.git(project, "config", "core.excludesFile", join(s.work, "ignore"));
  writeFileSync(join(s.work, "ignore"), ".twin-scratch/\n");

  expect(s.twin(["runs"], "", me).out).toContain(id);
  const closed = s.twin(["close", id], "", me);
  expect(closed.err).toBe("");
  expect(closed.out).not.toContain("ที่ค้างอยู่");
  expect(existsSync(join(project, ".claude/worktrees/agent-merged"))).toBe(true);
  writeFileSync(join(blocker, "closed.md"), "closed");
  const reopen = (slug: string) => {
    s.git(project, "worktree", "add", "-q", "-b", `gamo/${slug}`, join(project, ".claude/worktrees", `gamo-${slug}`), "main");
    const file = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
    writeFileSync(join(dir, "run.json"), JSON.stringify({ ...file, worktree: join(project, ".claude/worktrees", `gamo-${slug}`), branch: `gamo/${slug}` }));
    rmSync(join(dir, "closed.md"));
  };
  reopen("again");
  age(join(project, ".claude/worktrees"));
  const unreadable = s.twin(["close", id], "", me);
  expect(unreadable.out).toContain("ปิด");
  expect(unreadable.out).not.toContain("ที่ค้างอยู่");
  expect(existsSync(join(project, ".claude/worktrees/agent-merged"))).toBe(true);
  rmSync(join(s.repo, "runs", "1022-1300-broken"), { recursive: true });
  reopen("third");
  age(join(project, ".claude/worktrees"));
  const swept = s.twin(["close", id], "", me);
  expect(swept.err).toBe("");
  expect(swept.out).toContain("ลบ worktree ที่ค้างอยู่ 2 อัน (งานอยู่ใน branch แล้ว)");
  expect(existsSync(join(project, ".claude/worktrees/agent-scratch/.twin-scratch/still.png"))).toBe(true);
  expect(existsSync(join(project, ".claude/worktrees/gamo-old"))).toBe(false);
  expect(existsSync(join(project, ".claude/worktrees/agent-merged"))).toBe(false);
  expect(s.git(project, "branch", "--list", "gamo/old-helper")).toBe("");
  expect(existsSync(join(project, ".claude/worktrees/agent-wip"))).toBe(true);
  expect(existsSync(join(project, ".claude/worktrees/agent-other"))).toBe(true);
  expect(existsSync(join(project, ".claude/worktrees/gamo-uat-left"))).toBe(false);
  expect(existsSync(join(project, ".claude/worktrees/gamo-uat-unpushed"))).toBe(true);
  expect(existsSync(join(project, ".claude/worktrees/someone-detached"))).toBe(true);
  expect(s.twin(["runs", id], "", me).out).toContain("closed");
}, 120_000);

test("how many runs may run at once is the owner's setting, kept across setup, and a full queue says how to raise it", () => {
  const profile = () => JSON.parse(readFileSync(join(s.repo, "profile/twin.json"), "utf8"));
  expect(profile().maxRuns).toBe(3);
  expect(s.twin(["profile", "maxRuns=6"]).code).toBe(0);
  expect(s.twin(["setup", "--no-schedule", "--no-doctor"]).code).toBe(0);
  expect(profile().maxRuns).toBe(6);
  for (const bad of ["0", "-1", "2.5", "abc", "", "21"]) {
    const r = s.twin(["profile", `maxRuns=${bad}`]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("maxRuns ต้องเป็นจำนวนเต็ม 1-20");
  }
  expect(profile().maxRuns).toBe(6);
  expect(s.twin(["profile", "maxRuns=1"]).code).toBe(0);
  const sleeper = Bun.spawn(["sleep", "60"]);
  const busy = join(s.repo, "runs", "1028-0900-proj-busy");
  mkdirSync(join(busy, "turn-1"), { recursive: true });
  writeFileSync(join(busy, "run.json"), JSON.stringify({ id: "1028-0900-proj-busy", agent: "gamo", project: "proj", repo: project, slug: "busy", worktree: join(project, ".claude/worktrees/gamo-busy"), branch: "gamo/busy", base: "main", session: "s", port: 4150, startedAt: new Date().toISOString() }));
  writeFileSync(join(busy, "turn-1/pid"), String(sleeper.pid));
  try {
    const r = s.twin(["dispatch", project, "one-more"], BRIEF);
    expect(r.code).toBe(1);
    expect(r.err).toContain("มีงานรันอยู่ 1 งานแล้ว (สูงสุด 1)");
    expect(r.err).toContain("bun twin.ts profile maxRuns=2");
    expect(existsSync(join(project, ".claude/worktrees/gamo-one-more"))).toBe(false);
  } finally {
    sleeper.kill();
    rmSync(busy, { recursive: true });
  }
  expect(s.twin(["profile", "maxRuns=6"]).code).toBe(0);
}, 120_000);

test("a worker outlives the scheduled job that dispatched it, the way launchd ends a job's whole process group", async () => {
  writeFileSync(slowFlag(), "");
  try {
    const job = spawn(process.execPath, [join(s.repo, "twin.ts"), "dispatch", project, "outlive"], {
      cwd: s.repo,
      env: { ...process.env, HOME: s.home, PATH: systemPath(s.bin), CLAUDE_CODE_SESSION_ID: "" },
      detached: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    job.stdout.on("data", (d: Buffer) => (out += d.toString()));
    job.stdin.end(BRIEF);
    await new Promise((done) => job.on("exit", done));
    try {
      process.kill(-job.pid!, "SIGKILL");
    } catch {}
    const id = idFrom(out);
    expect(id).not.toBe("");
    expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
    expect(s.twin(["close", id]).code).toBe(0);
  } finally {
    rmSync(slowFlag());
  }
}, 120_000);

test("a worker without the push gate cannot push another branch from the repo's main worktree, and can push its own", () => {
  const origin = join(s.work, "origin.git");
  s.git(s.work, "init", "-q", "--bare", "-b", "main", origin);
  s.git(project, "remote", "add", "origin", origin);
  s.git(project, "push", "-q", "origin", "main");
  writeFileSync(
    pushScript(),
    [
      `here=$PWD`,
      `cd ${JSON.stringify(project)} && git push -q origin HEAD:refs/heads/uat; echo "main=$?"`,
      `git clone -q ${JSON.stringify(origin)} ${JSON.stringify(join(s.work, "copy"))} && cd ${JSON.stringify(join(s.work, "copy"))} && git push -q origin HEAD:refs/heads/uat; echo "copy=$?"`,
      `git init -q --bare -b main ${JSON.stringify(join(s.work, "elsewhere.git"))} && git push -q ${JSON.stringify(join(s.work, "elsewhere.git"))} HEAD:refs/heads/develop; echo "elsewhere=$?"`,
      `cd "$here" && git push -q origin HEAD:refs/heads/gamo/push-gate; echo "own=$?"`,
      "",
    ].join("\n"),
  );
  try {
    const id = idFrom(s.twin(["dispatch", project, "push-gate"], BRIEF).out);
    expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
    const log = readFileSync(pushLog(), "utf8");
    expect(log).toContain("you may push only gamo/push-gate yourself");
    expect(log).toContain("main=1");
    expect(log).toContain("copy=1");
    expect(log).toContain("elsewhere=0");
    expect(log).toContain("own=0");
    expect(s.git(origin, "branch", "--list")).not.toContain("uat");
    expect(s.git(origin, "branch", "--list")).toContain("gamo/push-gate");
    const settings = JSON.parse(readFileSync(join(s.repo, "runs", id, "turn-1/settings.json"), "utf8"));
    expect(settings.env.CLAUDE_CODE_ENABLE_TODO_TOOLS).toBe("1");
    expect(settings.permissions.deny).toContain("Bash(*GIT_CONFIG*)");
    expect(settings.permissions.deny.filter((r: string) => r.includes("--delete"))).toEqual([]);
    expect(s.twin(["close", id]).code).toBe(0);
  } finally {
    rmSync(pushScript());
    s.git(project, "remote", "remove", "origin");
  }
}, 120_000);

test("a finished turn stays off the band while the agent reviews it, handle keeps it off until the next turn, and only for a finished run", () => {
  const id = "1029-0100-proj-handled";
  const dir = join(s.repo, "runs", id);
  mkdirSync(join(dir, "turn-1"), { recursive: true });
  writeFileSync(join(dir, "run.json"), JSON.stringify({ id, agent: "gamo", project: "proj", repo: project, slug: "handled", worktree: join(project, ".claude/worktrees/gamo-handled"), branch: "gamo/handled", base: "main", session: "s", port: 4160, startedAt: new Date().toISOString() }));
  for (const [f, v] of [["pid", "1"], ["exit", "0"], ["prompt.md", "go"]]) writeFileSync(join(dir, "turn-1", f!), v!);
  writeFileSync(join(dir, "turn-1/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: { ...REPORT, outcome: "needs-input", question: "retry ไหม", inputs_tried: [] } }));
  const me = { CLAUDE_CODE_SESSION_ID: "me" };
  const summary = () => JSON.parse(s.twin(["runs", "--json"], "", me).out).runs.find((r: { id: string }) => r.id === id);
  try {
    expect(s.twin(["handle", id], "", me).code).toBe(1);
    expect(s.twin(["handle", id, "เช็ค", "pipeline", "sit"], "", me).code).toBe(0);
    expect(summary().handling).toBe("เช็ค pipeline sit");
    expect(summary().doing).toBe("เช็ค pipeline sit");
    expect(s.twin(["runs", id], "", me).out).toContain("gamo จัดการอยู่: เช็ค pipeline sit");
    mkdirSync(join(dir, "turn-2"), { recursive: true });
    for (const [f, v] of [["pid", "1"], ["exit", "0"], ["prompt.md", "retry"]]) writeFileSync(join(dir, "turn-2", f!), v!);
    writeFileSync(join(dir, "turn-2/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: { ...REPORT, outcome: "blocked", pending: "รอ backend แก้ QR checkout", inputs_tried: [] } }));
    expect(summary().handling).toBe("gamo is reviewing this turn before it asks you");
    const past = new Date(Date.now() - 11 * 60_000);
    utimesSync(join(dir, "turn-2/exit"), past, past);
    expect(summary().handling).toBeNull();
    expect(summary().doing).toBe("รอ backend แก้ QR checkout");
    writeFileSync(join(dir, "turn-2/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: { ...REPORT, outcome: "blocked", pending: "-", inputs_tried: [] } }));
    expect(summary().doing).toBe("ทำแล้ว");
    writeFileSync(join(dir, "closed.md"), "closed");
    expect(s.twin(["handle", id, "x"], "", me).err).toContain("ไม่ได้รอคำตอบอยู่");
  } finally {
    rmSync(dir, { recursive: true });
  }
}, 120_000);

test("a followup queued while a turn is ending starts one turn, never a second turn beside the one already running", () => {
  const id = "1203-1658-proj-queued";
  const dir = join(s.repo, "runs", id);
  mkdirSync(join(dir, "queue"), { recursive: true });
  writeFileSync(join(dir, "run.json"), JSON.stringify({ id, agent: "gamo", project: "proj", repo: project, slug: "queued", worktree: join(project, ".claude/worktrees/gamo-queued"), branch: "gamo/queued", base: "main", session: "s", port: 4161, startedAt: new Date().toISOString() }));
  for (const n of [3, 4]) {
    mkdirSync(join(dir, `turn-${n}`), { recursive: true });
    writeFileSync(join(dir, `turn-${n}`, "pid"), String(process.pid));
    writeFileSync(join(dir, `turn-${n}`, "prompt.md"), "go");
  }
  writeFileSync(join(dir, "turn-3/exit"), "0");
  writeFileSync(join(dir, "queue", `${Date.now()}-late.json`), JSON.stringify({ message: "แนวคลื่น", approve: [] }));
  try {
    expect(s.twin(["_drain", id, "3"]).code).toBe(0);
    expect(existsSync(join(dir, "turn-5"))).toBe(false);
    expect(readdirSync(join(dir, "queue"))).toHaveLength(1);
    expect(s.twin(["_drain", id, "x"]).code).toBe(1);
    mkdirSync(join(dir, "turn-5"));
    expect(s.twin(["_drain", id]).code).toBe(0);
    expect(readdirSync(join(dir, "queue"))).toHaveLength(1);
    expect(existsSync(join(dir, "turn-5/pid"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true });
  }
}, 120_000);

test("a finished run asks for develop, then for the test branch once develop has it, and one without commits asks for neither", () => {
  const origin = join(s.work, "steps-origin.git");
  const client = join(s.work, "client");
  s.git(s.work, "init", "-q", "--bare", origin);
  s.git(s.work, "init", "-q", "-b", "main", client);
  s.git(client, "commit", "-q", "--allow-empty", "-m", "base");
  s.git(client, "remote", "add", "origin", origin);
  s.git(client, "push", "-q", "origin", "main", "main:develop", "main:uat");
  const landing = (id: string) => JSON.parse(s.twin(["runs", "--json"]).out).runs.find((r: { id: string }) => r.id === id).landing;
  const idle = idFrom(s.twin(["dispatch", client, "idle"], BRIEF).out);
  const id = idFrom(s.twin(["dispatch", client, "steps"], BRIEF).out);
  s.twin(["wait", idle]);
  s.twin(["wait", id]);
  const wt = join(client, ".claude/worktrees/gamo-steps");
  s.git(wt, "commit", "-q", "--allow-empty", "-m", "work");
  expect(landing(id)).toEqual({ in: null, next: "develop" });
  s.git(wt, "push", "-q", "origin", "HEAD:develop");
  expect(landing(id)).toEqual({ in: "develop", next: "uat" });
  s.git(wt, "push", "-q", "origin", "HEAD:uat");
  expect(landing(id)).toEqual({ in: "uat", next: null });
  expect(landing(idle)).toEqual({ in: null, next: null });
  s.twin(["close", idle]);
  s.twin(["close", id]);
}, 60_000);

test.skipIf(isWindows)("close leaves nothing behind: processes in the worktree stop and a merged remote branch goes; clean sweeps what older runs left", async () => {
  const origin = join(s.work, "tidy-origin.git");
  s.git(s.work, "init", "-q", "--bare", origin);
  s.git(project, "remote", "add", "origin", origin);
  s.git(project, "push", "-q", "origin", "main:develop");
  const sleepers: ReturnType<typeof Bun.spawn>[] = [];
  try {
    const id = idFrom(s.twin(["dispatch", project, "tidy"], BRIEF).out);
    expect(s.twin(["wait", id]).out).toContain("ทำแล้ว");
    const wt = join(project, ".claude/worktrees/gamo-tidy");
    s.git(wt, "commit", "-q", "--allow-empty", "-m", "tidy");
    s.git(wt, "push", "-q", "origin", "gamo/tidy", "gamo/tidy:develop");
    s.git(project, "fetch", "-q", "origin");
    const server = Bun.spawn(["sleep", "60"], { cwd: wt });
    sleepers.push(server);
    const closed = s.twin(["close", id]);
    expect(closed.err).toBe("");
    expect(closed.out).toContain("ลบ branch บน remote แล้ว (merge เข้า develop แล้ว)");
    expect(readFileSync(join(s.repo, "runs", id, "closed.md"), "utf8")).toContain("dropped false");
    expect(closed.out).toContain("หยุด process ที่ค้าง 1 ตัว");
    expect(s.git(origin, "branch", "--list", "gamo/tidy")).toBe("");
    expect(await Promise.race([server.exited.then(() => "stopped"), Bun.sleep(3000).then(() => "running")])).toBe("stopped");

    const squashed = idFrom(s.twin(["dispatch", project, "squashed"], BRIEF).out);
    expect(s.twin(["wait", squashed]).out).toContain("ทำแล้ว");
    const wt3 = join(project, ".claude/worktrees/gamo-squashed");
    s.git(wt3, "commit", "-q", "--allow-empty", "-m", "squashed on the forge");
    s.git(wt3, "push", "-q", "origin", "gamo/squashed");
    s.git(origin, "branch", "-D", "gamo/squashed");
    expect(s.twin(["close", squashed]).err).toBe("");
    expect(readFileSync(join(s.repo, "runs", squashed, "closed.md"), "utf8")).toMatch(/· [1-9]\d* commits · pushed true · discard false · dropped false/);

    s.git(project, "push", "-q", "origin", "refs/remotes/origin/develop:refs/heads/gamo/stale");
    s.git(project, "push", "-q", "origin", "refs/remotes/origin/develop:refs/heads/gamo/not-ours-by-name");
    s.git(project, "commit", "-q", "--allow-empty", "-m", "qa only");
    s.git(project, "push", "-q", "origin", "HEAD:refs/heads/gamo/qa-only", "HEAD:refs/heads/uat");
    s.git(project, "reset", "-q", "--hard", "HEAD~1");
    appendFileSync(join(s.repo, "runs/branches.txt"), "gamo/stale\ngamo/qa-only\ngamo/old-local\ngamo/unlanded\n");
    s.git(project, "commit", "-q", "--allow-empty", "-m", "not landed");
    s.git(project, "push", "-q", "origin", "HEAD:refs/heads/gamo/unlanded");
    s.git(project, "branch", "gamo/old-local", "origin/develop");
    s.git(project, "fetch", "-q", "origin");
    const gone = join(project, ".claude/worktrees/gamo-gone");
    mkdirSync(join(gone, "website"), { recursive: true });
    const orphan = Bun.spawn(["sleep", "60"], { cwd: join(gone, "website") });
    sleepers.push(orphan);
    rmSync(gone, { recursive: true });
    const thai = join(s.work, "โปรเจกต์ \\ใหม่");
    s.git(s.work, "init", "-q", thai);
    const thaiGone = join(thai, ".claude/worktrees/gamo-gone");
    const thaiAlive = join(thai, ".claude/worktrees/gamo-alive");
    for (const dir of [thaiGone, thaiAlive]) mkdirSync(dir, { recursive: true });
    const thaiOrphan = Bun.spawn(["sleep", "60"], { cwd: thaiGone });
    const thaiWorker = Bun.spawn(["sleep", "60"], { cwd: thaiAlive });
    sleepers.push(thaiOrphan, thaiWorker);
    rmSync(thaiGone, { recursive: true });
    const alive = join(project, ".claude/worktrees/gamo-alive");
    mkdirSync(alive, { recursive: true });
    const says = (words: string, cwd: string) => {
      const p = Bun.spawn(["sh", "-c", "sleep 60; true", words], { cwd });
      sleepers.push(p);
      return p;
    };
    const twoLines = says(`cd ${alive}\nmkdir -p out`, alive);
    const readsOld = says(`ls ${gone}/website ${project}/.claude/worktrees/gamo-tidy-two/src`, alive);
    const browser = says(`--user-data-dir=${project}/.claude/worktrees/gamo-tidy-two/profile`, "/");
    const id2 = idFrom(s.twin(["dispatch", project, "tidy-two"], BRIEF).out);
    expect(s.twin(["wait", id2]).out).toContain("ทำแล้ว");
    const wt2 = join(project, ".claude/worktrees/gamo-tidy-two");
    const chat = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 60_000)", "/x/Application Support/claude.app/Contents/MacOS/claude"], { cwd: wt2 });
    sleepers.push(chat);
    s.git(wt2, "commit", "-q", "--allow-empty", "-m", "tidy two");
    s.git(wt2, "push", "-q", "origin", "gamo/tidy-two", "gamo/tidy-two:develop");
    const reviewer = join(s.work, "reviewer");
    s.git(s.work, "clone", "-q", "-b", "gamo/tidy-two", origin, reviewer);
    s.git(reviewer, "commit", "-q", "--allow-empty", "-m", "suggestion applied on the MR");
    s.git(reviewer, "push", "-q", "origin", "gamo/tidy-two");
    s.git(project, "fetch", "-q", "origin");
    expect(s.twin(["profile", `devRoot=${s.work}`]).code).toBe(0);
    const dry = s.twin(["clean", "--dry"]).out;
    expect(dry).toContain("proj: branch gamo/stale บน remote (merge เข้า develop แล้ว)");
    expect(dry).toContain("proj: branch gamo/old-local ในเครื่อง");
    expect(dry).toContain(`process ${orphan.pid} จาก worktree ที่ลบไปแล้ว proj/.claude/worktrees/gamo-gone`);
    expect(dry).not.toContain("gamo/unlanded");
    expect(dry).not.toContain("gamo/qa-only");
    expect(dry).not.toContain("gamo/not-ours-by-name");
    for (const p of [twoLines, readsOld, browser, thaiWorker]) expect(dry).not.toContain(`process ${p.pid} `);
    expect(s.git(origin, "branch", "--list", "gamo/stale")).toContain("gamo/stale");
    s.twin(["clean"]);
    expect(s.twin(["runs", id2]).out).toContain("closed");
    expect(s.git(origin, "branch", "--list", "gamo/tidy-two")).toContain("gamo/tidy-two");
    expect(s.git(origin, "branch", "--list", "gamo/stale")).toBe("");
    expect(s.git(origin, "branch", "--list", "gamo/unlanded")).toContain("gamo/unlanded");
    expect(s.git(project, "branch", "--list", "gamo/old-local")).toBe("");
    const state = (p: ReturnType<typeof Bun.spawn>) => Promise.race([p.exited.then(() => "stopped"), Bun.sleep(3000).then(() => "running")]);
    expect(await Promise.all([orphan, thaiOrphan, browser].map(state))).toEqual(["stopped", "stopped", "stopped"]);
    expect(await Promise.all([twoLines, readsOld, chat, thaiWorker].map(state))).toEqual(["running", "running", "running", "running"]);
  } finally {
    for (const p of sleepers) p.kill();
    s.git(project, "reset", "-q", "--hard", "HEAD~1");
    s.git(project, "remote", "remove", "origin");
  }
}, 180_000);

test("a report from before review rounds still reads, and one with review shows its rounds and the important findings left open", () => {
  const id = "1031-0100-proj-reviewed";
  const dir = join(s.repo, "runs", id);
  mkdirSync(join(dir, "turn-1"), { recursive: true });
  writeFileSync(join(dir, "run.json"), JSON.stringify({ id, agent: "gamo", project: "proj", repo: project, slug: "reviewed", worktree: join(project, ".claude/worktrees/gamo-reviewed"), branch: "gamo/reviewed", base: "main", session: "s", port: 4161, startedAt: new Date().toISOString() }));
  for (const [f, v] of [["pid", "1"], ["exit", "0"], ["prompt.md", "go"]]) writeFileSync(join(dir, "turn-1", f!), v!);
  const write = (report: object) => writeFileSync(join(dir, "turn-1/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: report }));
  try {
    write(REPORT);
    const old = s.twin(["runs", id]).out;
    expect(old).toContain("ทำแล้ว: ทำแล้ว");
    expect(old).not.toContain("รีวิว:");
    write({
      ...REPORT,
      outcome: "needs-input",
      question: "เปลี่ยนวิธีไหม",
      review: {
        rounds: 3,
        findings: [
          { tag: "important", class: "race on cache key", where: "src/cache.ts:12", resolution: "open" },
          { tag: "important", class: "missing null check", where: "src/a.ts:3", resolution: "fixed" },
          { tag: "nit", class: "naming", where: "src/a.ts:9", resolution: "not-worth" },
          { tag: "pre-existing", class: "unescaped html", where: "src/b.ts:40", resolution: "open" },
        ],
      },
    });
    expect(s.twin(["runs", id]).out).toContain("รีวิว: 3 รอบ · important 2 (ค้าง race on cache key @ src/cache.ts:12) · nit 1 · pre-existing 1");
  } finally {
    rmSync(dir, { recursive: true });
  }
}, 60_000);

test("the band's Answer, Approve and Take buttons act on the run by themselves, once, and tell the agent it is done", () => {
  const id = "1123-2100-proj-answer";
  const dir = join(s.repo, "runs", id);
  const wt = join(project, ".claude/worktrees/gamo-answer");
  s.git(project, "worktree", "add", "-q", "-b", "gamo/answer", wt, "main");
  mkdirSync(join(dir, "turn-1"), { recursive: true });
  writeFileSync(join(dir, "run.json"), JSON.stringify({ id, project: "proj", repo: project, slug: "answer", agent: "gamo", worktree: wt, branch: "gamo/answer", base: "main", session: "22222222-3333-4444-5555-666666666666", port: 4102, startedAt: "2026-11-23T14:00:00.000Z" }));
  writeFileSync(join(dir, "owner"), "me");
  writeFileSync(join(dir, "contract.md"), "contract");
  for (const [f, v] of [["pid", "1"], ["exit", "0"], ["prompt.md", "go"]]) writeFileSync(join(dir, "turn-1", f!), v!);
  writeFileSync(join(dir, "turn-1/result.json"), JSON.stringify({ subtype: "success", is_error: false, structured_output: { ...REPORT, outcome: "needs-input", question: "แบบ ก หรือ ข", inputs_tried: [] } }));
  const hook = (prompt: string) => s.twin(["band-hook"], JSON.stringify({ prompt, session_id: "me" }), { CLAUDE_CODE_SESSION_ID: "" });
  const context = (out: string) => JSON.parse(out).hookSpecificOutput.additionalContext as string;

  expect(hook("ทำต่อเลย").out).toBe("");
  expect(hook("Answer for me: what").out).toBe("");
  expect(context(hook(`Answer for ${id}:   `).out)).toContain("sent no text");
  expect(existsSync(join(dir, "turn-2"))).toBe(false);
  expect(context(hook("Answer for 1123-0000-nope: แบบ ก").out)).toContain("failed");

  const sent = hook(`Answer for ${id}: แบบ ก`);
  expect(sent.err).toBe("");
  expect(context(sent.out)).toContain("already sent");
  expect(s.twin(["wait", id], "", { CLAUDE_CODE_SESSION_ID: "me" }).out).toContain(`${id} · finished · turn 2`);
  expect(readFileSync(join(dir, "turn-2/prompt.md"), "utf8")).toBe("แบบ ก");
  expect(existsSync(join(dir, "turn-3"))).toBe(false);
  expect(context(hook(`ok teleport ${id}`).out)).toContain("failed");
  expect(existsSync(join(dir, "turn-3"))).toBe(false);
  expect(context(hook(`ok push ${id}`).out)).toContain("approval of push was already sent");
  expect(s.twin(["wait", id], "", { CLAUDE_CODE_SESSION_ID: "me" }).out).toContain(`${id} · finished · turn 3`);
  expect(readFileSync(join(dir, "turn-3/prompt.md"), "utf8")).toStartWith("Approved: push (this turn only)\nThe owner approved this from the band");

  writeFileSync(join(dir, "owner"), "other");
  const taken = s.twin(["band-hook"], JSON.stringify({ prompt: `Take ${id} into this session`, session_id: "me-again" }), { CLAUDE_CODE_SESSION_ID: "" });
  expect(context(taken.out)).toContain("now belongs to this session");
  expect(readFileSync(join(dir, "owner"), "utf8")).toBe("me-again");
  expect(existsSync(join(dir, "turn-4"))).toBe(false);

  writeFileSync(join(dir, "owner"), "other");
  const multi = s.twin(["band-hook"], JSON.stringify({ prompt: `Take ${id} into this session and answer: บรรทัดแรก\nบรรทัดสอง`, session_id: "me" }), { CLAUDE_CODE_SESSION_ID: "" });
  expect(context(multi.out)).toContain("already sent");
  expect(s.twin(["wait", id], "", { CLAUDE_CODE_SESSION_ID: "me" }).out).toContain(`${id} · finished · turn 4`);
  expect(readFileSync(join(dir, "turn-4/prompt.md"), "utf8")).toBe("บรรทัดแรก\nบรรทัดสอง");
  expect(readFileSync(join(dir, "owner"), "utf8")).toBe("me");
  expect(s.twin(["close", id, "--discard"], "", { CLAUDE_CODE_SESSION_ID: "me" }).code).toBe(0);
}, 60_000);
