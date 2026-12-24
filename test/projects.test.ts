import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox } from "./harness.ts";

const sb = sandbox("twin-projects-");
afterAll(() => sb.remove());

test("a project's open notes are in its state file, which dispatch reads before every brief, even when the repo has been quiet", () => {
  const dev = join(sb.work, "dev");
  for (const [name, date] of [["shop", new Date().toISOString()], ["old", "2026-01-01T00:00:00Z"]] as const) {
    mkdirSync(join(dev, name), { recursive: true });
    sb.git(join(dev, name), "init", "-q");
    Bun.spawnSync(["git", "-C", join(dev, name), "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start"], { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  }
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: dev, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded: null }));
  sb.write("notes/2026-11-02-feedback-delete-red.md", "---\nkind: feedback\nproject: shop\n---\n# อย่าเปลี่ยนสีปุ่ม Delete\n");
  sb.write("notes/2026-11-03-shop-done.md", "---\nkind: todo\nstatus: done\nproject: shop\n---\n# งานที่ปิดแล้ว\n");
  sb.write("notes/2026-11-04-shop-idea.md", "---\nkind: idea\nproject: shop\n---\n# ไอเดียที่ยังไม่ตัดสิน\n");
  sb.write("notes/2026-11-05-old-decision.md", "---\nkind: decision\nproject: old\n---\n# old ลง main ตรง\n");
  expect(sb.twin(["sync", "projects"]).out).toContain("projects: ok");
  const shop = readFileSync(join(sb.repo, "state/projects/shop.md"), "utf8");
  expect(shop).toContain("- feedback · อย่าเปลี่ยนสีปุ่ม Delete (notes/2026-11-02-feedback-delete-red.md)");
  expect(shop).not.toContain("งานที่ปิดแล้ว");
  expect(shop).not.toContain("ไอเดียที่ยังไม่ตัดสิน");
  expect(readFileSync(join(sb.repo, "state/projects/old.md"), "utf8")).toContain("- decision · old ลง main ตรง");
  sb.write("notes/2026-11-05-old-decision.md", "---\nkind: decision\nstatus: done\nproject: old\n---\n# old ลง main ตรง\n");
  sb.twin(["sync", "projects"]);
  expect(existsSync(join(sb.repo, "state/projects/old.md"))).toBe(false);
}, 60_000);

test("an owner who writes English reads project state in English, from a plan written in either language", () => {
  const dev = join(sb.work, "dev-en");
  for (const [name, plan] of [["store", "Pending: export as CSV\nNext: phase 2\n"], ["blog", "ค้าง: add search\nถัดไป: phase 3\n"], ["kit", "Next: not a plan status\n"], ["mixed", "Pending: -\nNext: walking skeleton\nค้าง: fix the login\nถัดไป: login\n"]] as const) {
    mkdirSync(join(dev, name, "docs/plans"), { recursive: true });
    sb.git(join(dev, name), "init", "-q");
    writeFileSync(join(dev, name, "docs/plans/orders.md"), plan);
    sb.git(join(dev, name), "add", ".");
    sb.git(join(dev, name), "commit", "-q", "-m", "start");
    writeFileSync(join(dev, name, "new.txt"), "x");
  }
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: dev, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded: null }));
  expect(sb.twin(["sync", "projects"], "", { TWIN_LANG: "en" }).out).toContain("projects: ok");
  const state = (name: string) => readFileSync(join(sb.repo, "state/projects", `${name}.md`), "utf8");
  const fragment: { body: string; items: { title: string }[] } = JSON.parse(readFileSync(join(sb.repo, "state/brief/projects.json"), "utf8"));
  expect([state("index"), state("store"), state("blog"), JSON.stringify(fragment)].join("\n")).not.toMatch(/\p{Script=Thai}/u);
  expect(state("index")).toContain("# All projects (4)");
  expect(state("store")).toContain("## plan orders.md\n- pending: export as CSV\n");
  expect(state("store")).toContain("phase 2");
  expect(state("blog")).toContain("- pending: add search\n");
  expect(state("blog")).toContain("phase 3");
  expect(state("mixed")).toContain("- pending: fix the login\n");
  expect(state("mixed")).toContain("login");
  expect(state("mixed")).not.toContain("walking skeleton");
  expect(state("kit")).not.toContain("not a plan status");
  expect(fragment.items.map((i) => i.title)).toContain("pending: export as CSV (orders.md)");
}, 60_000);
