import { afterAll, beforeAll, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ACT_HEADER } from "../lib/web/guard.ts";
import { CHANGELOG } from "../lib/version.ts";
import type { Engine } from "../lib/web/types.ts";
import { freePort } from "./web-fixture.ts";
import { linkDir, removeDir, systemPath, workDir } from "./system.ts";

const SOURCE = dirname(import.meta.dir);
const [MAJOR, MINOR, PATCH] = (JSON.parse(readFileSync(join(SOURCE, "package.json"), "utf8")) as { version: string }).version.split(".").map(Number) as [number, number, number];
const NOW = `${MAJOR}.${MINOR}.${PATCH}`;
const PATCHED = `${MAJOR}.${MINOR}.${PATCH + 1}`;
const NEXT = `${MAJOR}.${MINOR + 1}.0`;
const AFTER = `${MAJOR}.${MINOR + 2}.0`;
let work = "";
let origin = "";
let repo = "";
let author = "";
let home = "";

const env = () => ({ ...process.env, HOME: home, USERPROFILE: home, PATH: systemPath(), CLAUDE_CODE_SESSION_ID: "", TWIN_LANG: "th", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "maintenance.auto", GIT_CONFIG_VALUE_0: "false", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });

function sh(cwd: string, cmd: string[]) {
  const r = Bun.spawnSync(cmd, { cwd, env: env() });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

function twin(args: string[]) {
  const r = Bun.spawnSync([process.execPath, join(repo, "twin.ts"), ...args], { cwd: repo, env: env() });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

const version = (dir: string): string => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;

function publish(file: string, line: string, subject: string) {
  sh(author, ["git", "pull", "-q", "--ff-only"]);
  appendFileSync(join(author, file), line);
  sh(author, ["git", "commit", "-qam", subject]);
  sh(author, ["git", "push", "-q"]);
}

function release(version: string, changes: string[]) {
  sh(author, ["git", "pull", "-q", "--ff-only"]);
  const pkg = JSON.parse(readFileSync(join(author, "package.json"), "utf8"));
  writeFileSync(join(author, "package.json"), `${JSON.stringify({ ...pkg, version }, null, 2)}\n`);
  const text = readFileSync(join(author, CHANGELOG), "utf8");
  const at = text.indexOf("\n## ");
  writeFileSync(join(author, CHANGELOG), `${text.slice(0, at)}\n## ${version} · 2026-12-09\n\n${changes.map((c) => `- ${c}`).join("\n")}\n${text.slice(at)}`);
  sh(author, ["git", "commit", "-qam", `release ${version}`]);
  sh(author, ["git", "push", "-q"]);
}

beforeAll(() => {
  work = workDir("twin-update-");
  const seed = join(work, "seed");
  origin = join(work, "origin.git");
  repo = join(work, "repo");
  author = join(work, "author");
  home = join(work, "home");
  mkdirSync(join(home, ".claude"), { recursive: true });
  const files = Bun.spawnSync(["git", "-C", SOURCE, "ls-files", "--cached", "--others", "--exclude-standard"]).stdout.toString().split("\n").filter((f) => f && f !== "node_modules");
  for (const f of files) if (existsSync(join(SOURCE, f))) cpSync(join(SOURCE, f), join(seed, f), { recursive: true });
  sh(seed, ["git", "init", "-q", "-b", "main"]);
  sh(seed, ["git", "add", "-A"]);
  sh(seed, ["git", "commit", "-qm", "seed"]);
  sh(work, ["git", "clone", "-q", "--bare", seed, origin]);
  sh(work, ["git", "clone", "-q", origin, repo]);
  sh(work, ["git", "clone", "-q", origin, author]);
  linkDir(join(SOURCE, "node_modules"), join(repo, "node_modules"));
  expect(twin(["setup", "nok", "--no-schedule", "--no-doctor"]).code).toBe(0);
}, 120_000);

afterAll(() => removeDir(work));

test("update with nothing new says so and leaves the checkout alone", () => {
  const head = sh(repo, ["git", "rev-parse", "HEAD"]);
  const r = twin(["update"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain(`เป็นรุ่นล่าสุดของ origin/main แล้ว (${NOW})`);
  expect(sh(repo, ["git", "rev-parse", "HEAD"])).toBe(head);
}, 120_000);

test("the brief names the new version instead of counting commits, and update clears it", () => {
  publish("README.md", "\nnotice\n", "readme: a line with no new version");
  expect(twin(["sync", "update"]).code).toBe(0);
  expect(twin(["todo"]).out).toContain(`มีแก้เล็กน้อยใน nok ${NOW} (origin/main)`);
  release(PATCHED, ["แก้ให้ brief สั้นลง"]);
  expect(twin(["sync", "update"]).code).toBe(0);
  const todo = twin(["todo"]).out;
  expect(todo).toContain(`มี nok รุ่นใหม่ ${PATCHED} (ตอนนี้ ${NOW})`);
  expect(todo).not.toMatch(/\d+ เรื่อง/);
  expect(readFileSync(join(repo, "state/update/index.md"), "utf8")).toContain("- แก้ให้ brief สั้นลง");
  expect(twin(["update"]).code).toBe(0);
  expect(twin(["todo"]).out).not.toContain("รุ่นใหม่");
}, 120_000);

test("update shows the old version, the new one and what changed in at most five plain lines, and reruns setup with the owner's choices", () => {
  release(NEXT, ["หนึ่ง", "สอง", "สาม"]);
  release(AFTER, ["สี่", "ห้า", "หก"]);
  rmSync(join(repo, "mods/.claude-plugin/marketplace.json"));
  const r = twin(["update"]);
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  const lines = r.out.split("\n");
  const head = lines.findIndex((l) => l.includes(`อัปเดต ${PATCHED} → ${AFTER} จาก origin/main`));
  expect(head).toBeGreaterThanOrEqual(0);
  const changes = lines.slice(head + 1).filter((l, i, all) => l.startsWith("  ") && all.slice(0, i).every((p) => p.startsWith("  ")));
  expect(changes).toEqual([`  ${AFTER}: สี่`, `  ${AFTER}: ห้า`, `  ${AFTER}: หก`, `  ${NEXT}: หนึ่ง`, "  …2 more in CHANGELOG.md"]);
  expect(r.out).not.toContain(`release ${NEXT}`);
  expect(sh(repo, ["git", "rev-parse", "HEAD"])).toBe(sh(author, ["git", "rev-parse", "HEAD"]));
  expect(existsSync(join(repo, "mods/.claude-plugin/marketplace.json"))).toBe(true);
  const profile = JSON.parse(readFileSync(join(repo, "profile/twin.json"), "utf8"));
  expect(profile.name).toBe("nok");
  expect(profile.schedule).toBe(false);
}, 120_000);

test("an update with no new version says it is small and points at the log instead of listing commits", () => {
  publish("README.md", "\nsmall\n", "readme: a small fix");
  const r = twin(["update"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain(`อัปเดตเล็กน้อยในรุ่น ${AFTER} จาก origin/main · 1 เรื่อง`);
  expect(r.out).not.toContain("readme: a small fix");
}, 120_000);

test("update refuses while an engine file has the owner's own edits, and names the file", () => {
  publish("README.md", "\nanother\n", "readme: another line");
  const head = sh(repo, ["git", "rev-parse", "HEAD"]);
  writeFileSync(join(repo, "docs/design.md"), "mine\n");
  const r = twin(["update"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("docs/design.md");
  expect(sh(repo, ["git", "rev-parse", "HEAD"])).toBe(head);
  sh(repo, ["git", "checkout", "--", "docs/design.md"]);
}, 120_000);

test("update reruns setup even when nothing is new, so a rerun repairs a broken install", () => {
  rmSync(join(repo, "mods/.claude-plugin/marketplace.json"));
  expect(twin(["update"]).code).toBe(0);
  rmSync(join(repo, "mods/.claude-plugin/marketplace.json"));
  const r = twin(["update"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain("เป็นรุ่นล่าสุดของ origin/main แล้ว");
  expect(r.out).toContain("ตั้งค่าซ้ำแล้ว");
  expect(existsSync(join(repo, "mods/.claude-plugin/marketplace.json"))).toBe(true);
}, 120_000);

test("an owner whose profile predates the schedule flag keeps no schedule when none is installed", () => {
  const file = join(repo, "profile/twin.json");
  const { schedule: _, ...rest } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify(rest));
  rmSync(join(home, "Library"), { recursive: true, force: true });
  expect(twin(["update"]).code).toBe(0);
  expect(JSON.parse(readFileSync(file, "utf8")).schedule).toBe(false);
  expect(existsSync(join(home, "Library/LaunchAgents"))).toBe(false);
}, 120_000);

test("plain setup keeps the owner's schedule choice, and --schedule turns it back on", () => {
  const file = join(repo, "profile/twin.json");
  const schedule = () => JSON.parse(readFileSync(file, "utf8")).schedule;
  expect(twin(["setup", "--no-sync"]).code).toBe(0);
  expect(schedule()).toBe(false);
  const on = twin(["setup", "--no-sync", "--schedule"]);
  expect(on.code).toBe(0);
  expect(on.out).toContain("ไม่ใช่ home จริงของ user: ไม่ลงตารางเวลากับระบบ");
  expect(schedule()).toBe(true);
  expect(twin(["setup", "--no-sync", "--no-schedule", "--no-doctor"]).code).toBe(0);
  expect(schedule()).toBe(false);
  rmSync(join(home, "Library"), { recursive: true, force: true });
}, 120_000);

test("update names an untracked file of the owner's that the new engine would overwrite", () => {
  sh(author, ["git", "pull", "-q", "--ff-only"]);
  writeFileSync(join(author, "docs/zz-new.md"), "export {};\n");
  sh(author, ["git", "add", "docs/zz-new.md"]);
  sh(author, ["git", "commit", "-qm", "docs: zz"]);
  sh(author, ["git", "push", "-q"]);
  writeFileSync(join(repo, "docs/zz-new.md"), "mine\n");
  const r = twin(["update"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("docs/zz-new.md");
  rmSync(join(repo, "docs/zz-new.md"));
  expect(twin(["update"]).code).toBe(0);
}, 120_000);

test("the web page names the new version, updates to it on one press, and comes back on the same address with the new code", async () => {
  sh(repo, ["git", "reset", "-q", "--hard", "origin/main"]);
  const [major, minor] = version(repo).split(".").map(Number) as [number, number];
  const next = `${major}.${minor + 1}.0`;
  const before = version(repo);
  writeFileSync(join(author, "in-the-way.md"), "theirs\n");
  sh(author, ["git", "add", "in-the-way.md"]);
  release(next, ["หน้าเว็บอัปเดตเองได้"]);
  expect(twin(["sync", "update"]).code).toBe(0);
  const port = freePort();
  const web = Bun.spawn([process.execPath, "twin.ts", "web", "--port", String(port)], { cwd: repo, env: env(), stdout: "pipe", stderr: "inherit" });
  await web.stdout.getReader().read();
  const url = `http://127.0.0.1:${port}`;
  const engine = async (): Promise<Engine | null> => {
    const r = await fetch(`${url}/api/engine`).catch(() => null);
    return r?.ok ? r.json() : null;
  };
  const update = (body: unknown) => fetch(`${url}/api/update`, { method: "POST", headers: { origin: url, "content-type": "application/json", [ACT_HEADER]: "1" }, body: JSON.stringify(body) });
  try {
    const first = await engine();
    expect(first).toMatchObject({ version: before, next: { version: next, changes: ["หน้าเว็บอัปเดตเองได้"], hold: null }, check: { failed: false } });
    expect(Date.now() - (first?.check?.at ?? 0)).toBeLessThan(60_000);

    sh(repo, ["git", "remote", "set-url", "origin", join(repo, "nowhere")]);
    twin(["sync", "update"]);
    expect((await engine())?.check).toEqual({ at: first?.check?.at ?? null, failed: true });
    sh(repo, ["git", "remote", "set-url", "origin", origin]);

    writeFileSync(join(repo, "docs/design.md"), "mine\n");
    expect((await engine())?.next?.hold).toBe("own-edits");
    const refused = await update({});
    expect(refused.status).toBe(409);
    expect((await refused.json()).why).toContain("docs/design.md");
    expect(version(repo)).toBe(before);
    sh(repo, ["git", "checkout", "--", "docs/design.md"]);

    writeFileSync(join(repo, "in-the-way.md"), "mine\n");
    const blocked = await update({});
    expect((await blocked.json()).why).toContain("in-the-way.md");
    rmSync(join(repo, "in-the-way.md"));

    expect((await update({ to: "9.9.9" })).status).toBe(400);
    expect(await (await update({})).json()).toEqual({ ok: true });
    const until = Date.now() + 30_000;
    let after = await engine();
    while (after?.version !== next && Date.now() < until) {
      await Bun.sleep(200);
      after = await engine();
    }
    expect(after).toMatchObject({ version: next, changes: ["หน้าเว็บอัปเดตเองได้"], next: null });

  } finally {
    web.kill("SIGTERM");
    await web.exited;
  }
  expect(await engine()).toBeNull();
}, 120_000);

test("update refuses to merge when the checkout has commits the upstream lacks", () => {
  publish("README.md", "\nupstream\n", "readme: upstream line");
  appendFileSync(join(repo, "README.md"), "\nlocal\n");
  sh(repo, ["git", "commit", "-qam", "local work"]);
  const r = twin(["update"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("1 commit ที่ origin/main ไม่มี");
}, 120_000);

test("update rolls back to the old engine when the new one cannot install its dependencies", () => {
  sh(repo, ["git", "reset", "-q", "--hard", "origin/main"]);
  sh(author, ["git", "pull", "-q", "--ff-only"]);
  const pkg = JSON.parse(readFileSync(join(author, "package.json"), "utf8"));
  writeFileSync(join(author, "package.json"), JSON.stringify({ ...pkg, dependencies: { ...pkg.dependencies, "left-pad": "1.3.0" } }, null, 2));
  sh(author, ["git", "commit", "-qam", "deps: a package without its lockfile"]);
  sh(author, ["git", "push", "-q"]);
  const head = sh(repo, ["git", "rev-parse", "HEAD"]);
  const r = twin(["update"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("ถอยกลับไปรุ่นเดิม");
  expect(sh(repo, ["git", "rev-parse", "HEAD"])).toBe(head);
  expect(sh(repo, ["git", "status", "--porcelain", "--untracked-files=no"])).toBe("");
}, 120_000);
