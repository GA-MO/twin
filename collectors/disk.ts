import { $ } from "bun";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defineCollector } from "../lib/collector.ts";
import { backupOnlyBytes } from "../lib/backup.ts";
import { tr } from "../lib/lang.ts";
import { HOME } from "../lib/profile.ts";

const WARN_FREE_GB = 30;
const REGENERABLE = ["node_modules", ".next", "dist", ".turbo", "build", ".dart_tool", ".venv", "target", "Pods", ".gradle"];
const KNOWN: { label: string; path: string }[] = [
  { label: "Docker", path: join(HOME, "Library/Containers/com.docker.docker") },
  { label: "Claude transcripts", path: join(HOME, ".claude/projects") },
  { label: "huggingface", path: join(HOME, ".cache/huggingface") },
  { label: "npm cache", path: join(HOME, ".npm") },
  { label: "bun cache", path: join(HOME, ".bun/install/cache") },
  { label: "Downloads", path: join(HOME, "Downloads") },
];

async function sizeGB(paths: string[]): Promise<number> {
  const existing = paths.filter(existsSync);
  if (!existing.length) return 0;
  const out = await $`du -sk ${existing}`.quiet().nothrow();
  return out.text().split("\n").filter(Boolean).reduce((s, l) => s + Number(l.split("\t")[0]), 0) / 1_048_576;
}

const gb = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)}G`;

export default defineCollector({
  title: "Disk",
  order: 70,
  everyMinutes: 60,
  timeoutSeconds: 240,
  inBrief: false,
  keep: "snapshot",
  defaultOn: true,
  requires: ["posix"],
  async run({ profile }) {
    const df = (await $`df -kP ${HOME}`.quiet().text()).split("\n")[1]!.split(/\s+/);
    const freeGB = Number(df[3]) / 1_048_576;
    const usedPct = df[4]!;
    const devRoot = profile.devRoot;
    const caches = devRoot ? readdirSync(devRoot).flatMap((d) => REGENERABLE.map((c) => join(devRoot, d, c))) : [];
    const consumers = [
      ...(await Promise.all(KNOWN.map(async (k) => ({ label: k.label, gb: await sizeGB([k.path]) })))),
      { label: tr(`node_modules/build ใน ${devRoot ?? "devRoot"}`, `node_modules/build in ${devRoot ?? "devRoot"}`), gb: await sizeGB(caches) },
    ].sort((a, b) => b.gb - a.gb);
    const top = consumers.filter((c) => c.gb >= 0.5).map((c) => `${c.label} ${gb(c.gb)}`);
    const backupMB = (await backupOnlyBytes()) / 1_048_576;
    const backupSize = `${backupMB.toFixed(backupMB < 10 ? 1 : 0)}M`;
    const space = tr(`ว่าง ${gb(freeGB)} (ใช้ ${usedPct})`, `free ${gb(freeGB)} (${usedPct} used)`);
    const backupLine = backupMB > 0 ? [``, tr(`- backup ของ ${profile.name} (refs/twin/backup): ${backupSize} ในประวัติ git ซึ่งไม่ลดลงเอง`, `- ${profile.name}'s backup (refs/twin/backup): ${backupSize} in git history, which never shrinks by itself`)] : [];
    const md = [`# Disk`, ``, space, ``, ...consumers.map((c) => `- ${c.label}: ${gb(c.gb)}`), ...backupLine].join("\n");
    const [total = 0, used = 0, free = 0] = df.slice(1, 4).map((kb) => Number(kb) * 1024);
    return {
      kind: "ok",
      data: { free, used, total, largest: consumers.map((c) => ({ name: c.label, bytes: Math.round(c.gb * 1_073_741_824) })) },
      files: { "index.md": `${md}\n` },
      brief: `- ${space} · ${tr("ใหญ่สุด", "largest")}: ${top.slice(0, 4).join(" · ")}`,
      items:
        freeGB < WARN_FREE_GB
          ? [{ key: "disk:low", title: [tr(`disk ว่างเหลือ ${gb(freeGB)}`, `${gb(freeGB)} of disk left`), ...top.slice(0, 3)].join(" · "), score: 60 }]
          : [],
    };
  },
});
