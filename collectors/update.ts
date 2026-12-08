import { defineCollector } from "../lib/collector.ts";
import { available } from "../lib/update.ts";
import { changesIn, compareVersions, VERSION } from "../lib/version.ts";

export default defineCollector({
  title: "Update",
  order: 85,
  everyMinutes: 24 * 60,
  timeoutSeconds: 60,
  inBrief: false,
  keep: "snapshot",
  defaultOn: true,
  async run({ profile }) {
    const next = await available();
    if (!next) return { kind: "off", why: "branch นี้ไม่มี upstream จึงเช็กรุ่นใหม่ไม่ได้: git branch --set-upstream-to origin/main" };
    const { upstream, subjects, version, changelog } = next;
    const newer = version !== null && compareVersions(version, VERSION) > 0;
    const head = newer ? `มี ${profile.name} รุ่นใหม่ ${version} (ตอนนี้ ${VERSION})` : subjects.length ? `มีแก้เล็กน้อยใน ${profile.name} ${VERSION} (${upstream})` : `${profile.name} ${VERSION} เป็นรุ่นล่าสุดของ ${upstream} แล้ว`;
    const md = [`# Update`, ``, head, ``, ...(newer ? changesIn(changelog, VERSION, version).map((c) => `- ${c}`) : [])].join("\n");
    return {
      kind: "ok",
      files: { "index.md": `${md}\n` },
      brief: `- ${head}`,
      items: subjects.length ? [{ key: "update:available", title: `${head} · พิมพ์ "update" หรือ bun twin.ts update`, score: 45 }] : [],
    };
  },
});
