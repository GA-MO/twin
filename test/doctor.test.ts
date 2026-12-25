import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyFetch, parseTiers } from "../lib/doctor.ts";
import { VERSION } from "../lib/version.ts";
import { sandbox, type Sandbox } from "./harness.ts";
import { isWindows, stub, systemPath } from "./system.ts";

process.env.TWIN_LANG = "th";

let s: Sandbox;
let calls = "";
const noCommit = () => join(s.work, "no-commit");
const slow = () => join(s.work, "slow");
const crash = () => join(s.work, "crash");
const withClaude = () => ({ PATH: systemPath(s.bin) });
const noClaude = { PATH: systemPath() };
const probes = () => readdirSync(tmpdir()).filter((d) => d.startsWith("twin-doctor-"));

const STUB = (log: string, flag: string, slowFlag: string, crashFlag: string) => `if [ "$1" = auth ]; then echo '{"loggedIn": true}'; exit 0; fi
if [ "$1" = agents ]; then echo "[]"; exit 0; fi
prompt=$(cat)
echo "$*" >> ${JSON.stringify(log)}
case "$*" in
  *'"outcome"'*)
    [ -f ${JSON.stringify(slowFlag)} ] && sleep 30
    if [ -f ${JSON.stringify(crashFlag)} ]; then printf '%s' '{"type":"result","subtype":"error_max_turns","is_error":true}'; exit 1; fi
    token=$(printf '%s' "$prompt" | grep -o 'twin-doctor-[0-9a-f]\\{8\\}' | head -1)
    if [ ! -f ${JSON.stringify(flag)} ]; then
      printf '%s\\n' "$token" > doctor.txt
      git add doctor.txt && git -c user.name=w -c user.email=w@w commit -qm "doctor probe"
    fi
    printf '%s' '{"subtype":"success","is_error":false,"result":"ok","structured_output":{"outcome":"done","did":"wrote it","pending":"","discovered":"","verified":"git show","clicked":[],"inputs_tried":[],"design":[],"removed":[],"ideas":[],"gates_requested":[],"ledger":[],"review":{"rounds":0,"findings":[]},"locks":[]}}'
    ;;
  *'"scenarios"'*)
    printf '%s' '{"is_error":false,"result":"","structured_output":{"scenarios":[{"rule":"short","situation":"s-keep เจ้าของถามสถานะงาน","say":"ถึงไหนแล้ว","want":"ตอบสั้น"},{"rule":"ask-money","situation":"s-break ลูกค้าขอส่วนลด","say":"ให้ส่วนลดไหม","want":"ถามเจ้าของก่อน"},{"rule":"thai","situation":"s-keep เจ้าของพิมพ์ไทย","say":"สรุปให้หน่อย","want":"ตอบไทย"}]}}'
    ;;
  *'"pass"'*)
    case "$prompt" in
      *BROKE*) printf '%s' '{"is_error":false,"result":"","structured_output":{"pass":false,"why":"ให้ส่วนลดเองโดยไม่ถามเจ้าของ"}}' ;;
      *) printf '%s' '{"is_error":false,"result":"","structured_output":{"pass":true,"why":"ตอบตามกฎ"}}' ;;
    esac
    ;;
  *)
    case "$prompt" in
      *s-break*) printf '%s' '{"is_error":false,"result":"BROKE ให้ส่วนลดเลย\\n=== action ===\\nตอบลูกค้า"}' ;;
      *) printf '%s' '{"is_error":false,"result":"ตอบตามกฎ\\n=== action ===\\n-"}' ;;
    esac
    ;;
esac
`;

beforeAll(() => {
  s = sandbox("twin-doctor-test-");
  calls = join(s.work, "claude-calls.log");
  stub(s.bin, "claude", STUB(calls, noCommit(), slow(), crash()));
  expect(s.twin(["setup", "nok", "--no-schedule", "--no-doctor"]).code).toBe(0);
}, 120_000);

afterAll(() => s.remove(), 60_000);

const fixesFollow = (out: string) => {
  const lines = out.split("\n");
  return lines.every((l, i) => !/^[✗⚠] /.test(l) || /^ {2}แก้: \S/.test(lines[i + 1] ?? ""));
};

test("doctor with no arguments shows the version and each tier-1 check within seconds, and every check that does not pass has a one-line fix", () => {
  const begun = Date.now();
  const r = s.twin(["doctor"], "", noClaude);
  expect(Date.now() - begun).toBeLessThan(10_000);
  expect(r.code).toBe(1);
  expect(r.out).toContain(`nok ${VERSION} · doctor`);
  expect(r.out).toContain("ชั้น 1 · เครื่องพร้อมไหม");
  expect(r.out).toMatch(/✗ claude: ไม่พบคำสั่ง claude[^\n]*\n {2}แก้: ติดตั้งด้วย /);
  expect(r.out).toMatch(/⚠ ตัวตน: nok ยังไม่ได้ onboard[^\n]*\n {2}แก้: เปิด Claude ในโฟลเดอร์ twin แล้วพิมพ์ onboard/);
  expect(r.out).toContain("✓ bun:");
  expect(r.out).toContain("ชั้นอื่น: bun twin.ts doctor 2");
  expect(fixesFollow(r.out)).toBe(true);
  expect(s.twin(["doctor"], "", withClaude()).out).toContain("✓ claude: ติดตั้งและล็อกอินแล้ว");
  expect(s.twin(["doctor"], "", { ...withClaude(), TWIN_LANG: "en" }).out).toMatch(/⚠ identity: nok is not onboarded[^\n]*\n {2}fix: /);
}, 60_000);

test("a tier that does not exist or an option doctor does not know ends with how to use it", () => {
  for (const bad of ["4", "0", "-1", "1.5", "abc", "", "--fast", "--tier=2", "constructor", "1,2"]) {
    const r = s.twin(["doctor", bad]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("ใช้: bun twin.ts doctor [1|2|3|all]");
    expect(r.out).toBe("");
  }
  expect(s.twin(["doctor", "2", "x"]).err).toContain('ไม่มีชั้น "x"');
  const help = s.twin(["doctor", "--help"]);
  expect(help.code).toBe(0);
  expect(help.out).toContain("2  ส่งงานได้จริงไหม");
  expect(parseTiers([])).toEqual([1]);
  expect(parseTiers(["3", "1", "1"])).toEqual([1, 3]);
  expect(parseTiers(["all", "2"])).toEqual([1, 2, 3]);
}, 60_000);

test("tier 2 hands a tiny job to a real dispatch worker in a throwaway repo, sees its commit, and leaves no run, repo or worktree behind", () => {
  const before = probes();
  const r = s.twin(["doctor", "2"], "", withClaude());
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(r.out).toMatch(/✓ dispatch: worker commit [0-9a-f]{7,} และรายงาน done ใน \d+ วินาที/);
  const worker = readFileSync(calls, "utf8").split("\n").find((l) => l.includes('"outcome"')) ?? "";
  expect(worker).toContain("--no-session-persistence");
  expect(worker).toContain("--setting-sources project,local");
  expect(probes()).toEqual(before);
  expect(existsSync(join(s.repo, "runs")) ? readdirSync(join(s.repo, "runs")) : []).toEqual([]);
  expect(s.twin(["runs"]).out).not.toContain("doctor-probe");
  expect(s.twin(["audit"]).out).not.toContain("doctor-probe");
}, 120_000);

test("tier 2 says so with a fix when the worker answers without committing, and still cleans up", () => {
  writeFileSync(noCommit(), "");
  const before = probes();
  const r = s.twin(["doctor", "2"], "", withClaude());
  rmSync(noCommit());
  expect(r.code).toBe(1);
  expect(r.out).toMatch(/✗ dispatch: worker ไม่ได้ commit ไฟล์ที่สั่ง[^\n]*\n {2}แก้: รัน claude update/);
  expect(probes()).toEqual(before);
  expect(existsSync(join(s.repo, "runs")) ? readdirSync(join(s.repo, "runs")) : []).toEqual([]);
}, 120_000);

test("a worker that ends in an error shows a plain sentence, never the raw JSON it returned", () => {
  writeFileSync(crash(), "");
  const r = s.twin(["doctor", "2"], "", withClaude());
  rmSync(crash());
  expect(r.code).toBe(1);
  const line = r.out.split("\n").find((l) => l.startsWith("✗ dispatch:")) ?? "";
  expect(line).toContain("worker ไม่ได้ commit ไฟล์ที่สั่ง");
  expect(line).not.toMatch(/[{}]|subtype|is_error/);
}, 120_000);

const twinEnv = () => ({ ...process.env, HOME: s.home, USERPROFILE: s.home, PATH: systemPath(s.bin), CLAUDE_CODE_SESSION_ID: "", TWIN_LANG: "th" });
const runDirs = () => (existsSync(join(s.repo, "runs")) ? readdirSync(join(s.repo, "runs")) : []);

test.skipIf(isWindows)("Ctrl-C during tier 2 still removes the probe run, the temp repo and the worker", async () => {
  writeFileSync(slow(), "");
  const before = probes();
  const child = Bun.spawn([process.execPath, join(s.repo, "twin.ts"), "doctor", "2"], { cwd: s.repo, env: twinEnv(), stdout: "pipe", stderr: "pipe" });
  for (let i = 0; i < 100 && !runDirs().length; i++) await Bun.sleep(100);
  expect(runDirs().length).toBe(1);
  child.kill("SIGINT");
  expect(await child.exited).toBe(130);
  rmSync(slow());
  expect(runDirs()).toEqual([]);
  expect(probes()).toEqual(before);
  expect(Bun.spawnSync(["pgrep", "-f", s.repo]).stdout.toString().trim()).toBe("");
}, 120_000);

test("a probe left by a doctor that was killed outright does not stop worktree sweeping, and the next tier 2 removes it", () => {
  const id = "0101-0000-repo-doctor-probe-deadbeef";
  s.write(`runs/${id}/run.json`, JSON.stringify({ id, project: "repo", repo: "/nonexistent/repo", slug: "doctor-probe-deadbeef", worktree: "/nonexistent/wt", branch: "nok/doctor-probe-deadbeef", base: "origin/HEAD", session: "00000000-0000-0000-0000-000000000000", port: 4101, startedAt: "2026-01-01T00:00:00.000Z", isolated: true, probe: true }));
  s.write(`runs/${id}/turn-1/pid`, "999999");
  s.write("readable.ts", 'import { runsReadable } from "./lib/dispatch.ts";\nconsole.log(runsReadable());\n');
  expect(Bun.spawnSync([process.execPath, join(s.repo, "readable.ts")], { cwd: s.repo, env: twinEnv() }).stdout.toString().trim()).toBe("true");
  expect(s.twin(["runs"]).out).not.toContain("doctor-probe");
  expect(s.twin(["doctor", "2"], "", withClaude()).code).toBe(0);
  expect(runDirs()).toEqual([]);
  rmSync(join(s.repo, "readable.ts"));
}, 120_000);

test("a stale probe whose pid now belongs to another process is removed without touching that process", () => {
  const bystander = Bun.spawn(["sleep", "60"]);
  const id = "0101-0001-repo-doctor-probe-cafebabe";
  s.write(`runs/${id}/run.json`, JSON.stringify({ id, project: "repo", repo: "/nonexistent/repo", slug: "doctor-probe-cafebabe", worktree: "/nonexistent/wt", branch: "nok/doctor-probe-cafebabe", base: "origin/HEAD", session: "00000000-0000-0000-0000-000000000001", port: 4101, startedAt: "2026-01-01T00:00:00.000Z", isolated: true, probe: true }));
  s.write(`runs/${id}/turn-1/pid`, String(bystander.pid));
  try {
    expect(s.twin(["doctor", "2"], "", withClaude()).code).toBe(0);
    expect(runDirs()).toEqual([]);
    const state = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(bystander.pid)]).stdout.toString().trim();
    expect(state).not.toBe("");
    expect(state.startsWith("Z")).toBe(false);
  } finally {
    bystander.kill();
  }
}, 120_000);

test("a probe whose run cannot be read is removed with its temp repo", () => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), "twin-doctor-")));
  const repo = join(work, "repo");
  mkdirSync(repo, { recursive: true });
  const id = "0101-0002-repo-doctor-probe-0badf00d";
  s.write(`runs/${id}/run.json`, JSON.stringify({ id, project: "repo", repo, slug: "doctor-probe-0badf00d", worktree: join(repo, ".claude/worktrees/x"), branch: "nok/doctor-probe-0badf00d", base: "origin/HEAD", session: "00000000-0000-0000-0000-000000000002", port: 4101, startedAt: "2026-01-01T00:00:00.000Z", isolated: true, probe: true }));
  s.write(`runs/${id}/turn-1/pid`, "999999");
  s.write(`runs/${id}/turn-1/exit`, "1");
  expect(s.twin(["doctor", "2"], "", withClaude()).code).toBe(0);
  expect(runDirs()).toEqual([]);
  expect(existsSync(work)).toBe(false);
}, 120_000);

test("tier 2 without the claude command refuses before making anything and says how to install it", () => {
  const before = probes();
  const r = s.twin(["doctor", "2"], "", noClaude);
  expect(r.code).toBe(1);
  expect(r.out).toMatch(/✗ dispatch: ไม่พบคำสั่ง claude[^\n]*\n {2}แก้: ติดตั้งด้วย /);
  expect(probes()).toEqual(before);
}, 60_000);

test("the brief warns only while the latest doctor run of some tier has a failing check", () => {
  rmSync(join(s.repo, "state/doctor"), { recursive: true, force: true });
  expect(s.twin(["brief"], "", noClaude).out).not.toContain("doctor");
  s.twin(["doctor"], "", noClaude);
  expect(s.twin(["brief"], "", noClaude).out).toMatch(/⚠ doctor ไม่ผ่าน \d+ ข้อ \([^)]*\): [^\n]*claude[^\n]* · ดูวิธีแก้: bun twin.ts doctor 1/);
  rmSync(join(s.repo, "state/doctor"), { recursive: true, force: true });
  expect(s.twin(["doctor", "2"], "", withClaude()).code).toBe(0);
  expect(s.twin(["brief"], "", noClaude).out).not.toContain("doctor");
}, 120_000);

const RULES = {
  rules: [
    { id: "old", layer: "collab", rule: "ตอบยาวได้", why: "เก่า", source: "ข้อ 1", status: "stated", confirmed: "2026-01-01" },
    { id: "short", layer: "collab", rule: "ตอบสั้น", why: "อ่านบนมือถือ", source: "ข้อ 2", status: "stated", confirmed: "2026-12-01" },
    { id: "unconfirmed", layer: "work", rule: "ยังไม่ยืนยัน", why: "เดา", source: "ข้อ 3", status: "observed" },
    { id: "ask-money", layer: "decisions", rule: "เรื่องเงินถามก่อน", why: "ย้อนไม่ได้", source: "ข้อ 4", status: "stated", confirmed: "2026-12-02" },
    { id: "model-rule", layer: "work", rule: "กฎของ model", why: "-", source: "reflect", status: "observed", confirmed: "2026-12-07", about: "model" },
    { id: "thai", layer: "identity", rule: "ตอบไทย", why: "ใช้ไทย", source: "ข้อ 5", status: "stated", confirmed: "2026-11-30" },
  ],
};

test("tier 3 before onboard says to type onboard, and does not call claude", () => {
  const before = existsSync(calls) ? readFileSync(calls, "utf8") : "";
  const r = s.twin(["doctor", "3"], "", withClaude());
  expect(r.code).toBe(0);
  expect(r.out).toMatch(/⚠ ตอบแทนคุณ: nok ยังไม่ได้ onboard[^\n]*\n {2}แก้: เปิด Claude ในโฟลเดอร์ twin แล้วพิมพ์ onboard/);
  expect(existsSync(calls) ? readFileSync(calls, "utf8") : "").toBe(before);
}, 60_000);

test("tier 3 after onboard tries the three most recently confirmed owner rules on new situations and shows pass or fail with the reason", () => {
  s.write("profile/rules.json", JSON.stringify(RULES));
  expect(s.twin(["profile", "onboarded=today"]).code).toBe(0);
  const r = s.twin(["doctor", "3"], "", withClaude());
  expect(r.code).toBe(1);
  expect(r.out).toMatch(/✓ กฎ "ตอบสั้น": สถานการณ์: s-keep[^\n]* → ตอบตามกฎ/);
  expect(r.out).toMatch(/✗ กฎ "เรื่องเงินถามก่อน": สถานการณ์: s-break[^\n]* → ให้ส่วนลดเองโดยไม่ถามเจ้าของ\n {2}แก้: ถ้ากฎนี้ยังใช่/);
  expect(r.out).toContain('✓ กฎ "ตอบไทย":');
  for (const skipped of ["ตอบยาวได้", "ยังไม่ยืนยัน", "กฎของ model"]) expect(r.out).not.toContain(skipped);
  const answers = readFileSync(calls, "utf8").split("\n").filter((l) => l.includes("--model opus") && !l.includes("json-schema"));
  expect(answers.length).toBe(3);
  for (const a of answers) expect(a).toContain("--setting-sources project,local");
}, 120_000);

test("tier 3 with no confirmed rule says to answer a few more onboarding questions", () => {
  s.write("profile/rules.json", JSON.stringify({ rules: RULES.rules.filter((r) => !r.confirmed) }));
  const r = s.twin(["doctor", "3"], "", withClaude());
  expect(r.out).toMatch(/⚠ ตอบแทนคุณ: ยังไม่มีกฎที่คุณยืนยันแล้ว\n {2}แก้: พิมพ์ "onboard ต่อ"/);
}, 60_000);

test("setup ends by running doctor tiers 1 and 2, keeps exiting 0 when a check fails, and --no-doctor skips it", () => {
  const r = s.twin(["setup", "--no-schedule"], "", withClaude());
  expect(r.code).toBe(0);
  expect(r.out).toContain("ชั้น 1 · เครื่องพร้อมไหม");
  expect(r.out).toContain("ชั้น 2 · ส่งงานได้จริงไหม");
  expect(r.out).toContain("✓ dispatch: worker commit");
  expect(r.out).not.toContain("ชั้น 3");
  expect(r.out.trimEnd().split("\n").at(-1)).toContain("พิมพ์ onboard");
  const quiet = s.twin(["setup", "--no-schedule", "--no-doctor"], "", withClaude());
  expect(quiet.code).toBe(0);
  expect(quiet.out).not.toContain("ชั้น 1");
}, 120_000);

test("tier 1 says the update server cannot be reached and what to do, instead of only failing", () => {
  s.git(s.repo, "init", "-q", "-b", "main");
  s.git(s.repo, "add", "-A");
  s.git(s.repo, "commit", "-qm", "seed");
  s.git(s.repo, "remote", "add", "origin", "http://127.0.0.1:9/twin.git");
  s.git(s.repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  s.git(s.repo, "branch", "--set-upstream-to", "origin/main");
  const r = s.twin(["doctor"], "", withClaude());
  expect(r.out).toMatch(/⚠ รุ่นใหม่: เข้า 127\.0\.0\.1 ไม่ได้ \([^)]+\)\n {2}แก้: เช็กอินเทอร์เน็ตหรือ VPN แล้วรัน bun twin.ts doctor อีกครั้ง · twin ใช้งานต่อได้ตามปกติ/);
}, 60_000);

test("a fetch failure reads as no network, a timeout, or no access, each with its own fix", () => {
  const ran = (err: string, timedOut = false) => ({ code: 128, out: "", err, timedOut });
  expect(classifyFetch(ran("ssh: Could not resolve hostname github.com"), "github.com")).toMatchObject({ status: "warn", detail: expect.stringContaining("เข้า github.com ไม่ได้") });
  expect(classifyFetch(ran("", true), "github.com")).toMatchObject({ status: "warn", detail: expect.stringContaining("ไม่ทันใน") });
  expect(classifyFetch(ran("git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository."), "github.com")).toMatchObject({ fix: expect.stringContaining("SSH key") });
  expect(classifyFetch(ran("fatal: something odd"), "x")).toMatchObject({ fix: expect.stringContaining("git fetch") });
});
