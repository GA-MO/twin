import { $ } from "bun";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Lang, lang, tr } from "./lang.ts";
import { ROOT } from "./profile.ts";

export function templates(devRoot: string): string[] {
  return readdirSync(devRoot).filter((d) => d.includes("template") && existsSync(join(devRoot, d, ".git")));
}

const PLAN_WORDS = {
  th: {
    from: "เริ่มจาก", idea: "ไอเดีย", goal: "## เป้าหมาย\n\n(ยังไม่ได้เขียน)", status: "## สถานะ",
    lines: ["ทำแล้ว: สร้าง project จาก template", "ค้าง: -", "ค้นพบ: -", "ถัดไป: walking skeleton ด้วย flow แรกของ Flow list แล้วทีละ flow ตามลำดับ"],
  },
  en: {
    from: "Started from", idea: "idea", goal: "## Goal\n\n(not written yet)", status: "## Status",
    lines: ["Done: created the project from the template", "Pending: -", "Found: -", "Next: a walking skeleton with the first flow in the Flow list, then one flow at a time in order"],
  },
} satisfies Record<Lang, { from: string; idea: string; goal: string; status: string; lines: string[] }>;

function planFrom(name: string, template: string, ideaFile: string | null): string {
  const idea = ideaFile ? readFileSync(join(ROOT, ideaFile), "utf8").replace(/^---[\s\S]*?---\n/, "").trim() : "";
  const w = PLAN_WORDS[lang()];
  return [
    `# ${name}`,
    "",
    `${w.from} ${template}${ideaFile ? ` · ${w.idea}: ${ideaFile}` : ""}`,
    "",
    idea || w.goal,
    "",
    `${w.status} (updated ${new Date().toLocaleDateString("sv-SE")})`,
    ...w.lines,
    "",
  ].join("\n");
}

export async function scaffold(devRoot: string, template: string, name: string, opts: { idea: string | null; github: boolean }): Promise<string> {
  const DEV_ROOT = devRoot;
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(name)) throw new Error(tr(`ชื่อ project ต้องเป็น a-z0-9- : ${name}`, `the project name may use only a-z0-9- : ${name}`));
  const target = join(DEV_ROOT, name);
  const log: string[] = [];
  if (!existsSync(target)) {
    if (!templates(devRoot).includes(template)) throw new Error(tr(`ไม่พบ template "${template}" (มี: ${templates(devRoot).join(", ")})`, `template "${template}" is not found (there are: ${templates(devRoot).join(", ")})`));
    if (opts.idea && !existsSync(join(ROOT, opts.idea))) throw new Error(tr(`ไม่พบไฟล์ไอเดีย ${opts.idea}`, `the idea file ${opts.idea} is not found`));
    const tmp = join(DEV_ROOT, `.${name}.tmp-${process.pid}`);
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp);
    await $`git -C ${join(DEV_ROOT, template)} archive HEAD | tar -x -C ${tmp}`.quiet();
    const pkg = join(tmp, "package.json");
    if (existsSync(pkg)) writeFileSync(pkg, readFileSync(pkg, "utf8").replace(/"name":\s*"[^"]*"/, `"name": "${name}"`));
    mkdirSync(join(tmp, "docs/plans"), { recursive: true });
    writeFileSync(join(tmp, `docs/plans/${name}.md`), planFrom(name, template, opts.idea));
    renameSync(tmp, target);
    await $`git -C ${target} init -q -b main`.quiet();
    await $`git -C ${target} add -A`.quiet();
    await $`git -C ${target} commit -q -m ${`Start ${name} from ${template}`}`.quiet();
    await $`git -C ${target} branch develop`.quiet();
    log.push(tr(`สร้าง ${target} จาก ${template} · branch main + develop · plan docs/plans/${name}.md`, `created ${target} from ${template} · branches main + develop · plan docs/plans/${name}.md`));
  } else if (!existsSync(join(target, ".git"))) {
    throw new Error(tr(`${target} มีอยู่แล้วและไม่ใช่ git repo`, `${target} already exists and is not a git repo`));
  } else {
    log.push(tr(`${target} มีอยู่แล้ว ข้ามการสร้าง`, `${target} already exists, so it was not created again`));
  }
  if (opts.github) {
    const hasRemote = (await $`git -C ${target} remote get-url origin`.quiet().nothrow()).exitCode === 0;
    if (!hasRemote) await $`gh repo create ${name} --private --source ${target} --remote origin`.quiet();
    await $`git -C ${target} push -q -u origin main develop`.quiet();
    log.push(`GitHub private: ${(await $`git -C ${target} remote get-url origin`.quiet().text()).trim()}`);
  }
  return log.join("\n");
}
