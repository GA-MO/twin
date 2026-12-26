import { defineCollector } from "../lib/collector.ts";
import { tr } from "../lib/lang.ts";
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
    if (!next) return { kind: "off", why: tr("branch นี้ไม่มี upstream จึงเช็กรุ่นใหม่ไม่ได้: git branch --set-upstream-to origin/main", "this branch has no upstream, so new versions cannot be checked: git branch --set-upstream-to origin/main") };
    const { upstream, subjects, version, changelog } = next;
    const newer = version !== null && compareVersions(version, VERSION) > 0;
    const head = newer ? tr(`มี ${profile.name} รุ่นใหม่ ${version} (ตอนนี้ ${VERSION})`, `${profile.name} ${version} is out (this is ${VERSION})`) : subjects.length ? tr(`มีแก้เล็กน้อยใน ${profile.name} ${VERSION} (${upstream})`, `small fixes to ${profile.name} ${VERSION} are out (${upstream})`) : tr(`${profile.name} ${VERSION} เป็นรุ่นล่าสุดของ ${upstream} แล้ว`, `${profile.name} ${VERSION} is the latest on ${upstream}`);
    const md = [`# Update`, ``, head, ``, ...(newer ? changesIn(changelog, VERSION, version).map((c) => `- ${c}`) : [])].join("\n");
    return {
      kind: "ok",
      data: { version: newer ? version : null, changes: newer ? changesIn(changelog, VERSION, version) : [] },
      files: { "index.md": `${md}\n` },
      brief: `- ${head}`,
      items: subjects.length ? [{ key: "update:available", title: tr(`${head} · พิมพ์ "update" หรือ bun twin.ts update`, `${head} · type "update" or run bun twin.ts update`), score: 45 }] : [],
    };
  },
});
