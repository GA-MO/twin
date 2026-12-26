import { type AttentionItem, defineCollector } from "../lib/collector.ts";
import { badFiles } from "../lib/bad-files.ts";
import { tr } from "../lib/lang.ts";
import { liveAsks } from "../lib/mod-act.ts";
import { readState } from "../lib/mod-state.ts";
import { badLooks, isDraft, outsideImports, readPages, refreshPages } from "../lib/mods.ts";

const IMPORTS_SHOWN = 3;

export default defineCollector({
  title: tr("หน้า ตัวละคร และปุ่มของเจ้าของ", "The owner's pages, characters and buttons"),
  order: 45,
  everyMinutes: 10,
  keep: "snapshot",
  defaultOn: true,
  refreshOnBrief: true,
  async run() {
    await refreshPages();
    const own = readPages();
    const [pages, paused] = [own.pages.filter((p) => !isDraft(p.name)), own.paused.filter((p) => !isDraft(p.name))];
    const asks = liveAsks(readState().asks);
    const title = (name: string) => pages.find((p) => p.name === name)?.manifest.title ?? name;
    const imports = outsideImports();
    const broken = [...badLooks().map((b) => ({ key: b.id, why: b.why })), ...badFiles().map((why, i) => ({ key: `file-${i}`, why }))];
    const items: AttentionItem[] = [
      ...paused.map((p) => ({ key: `mods:paused:${p.name}`, title: tr(`หน้า ${p.title} หยุดอยู่ (${p.file}): ดูสาเหตุด้วย bun twin.ts page`, `the page ${p.title} is paused (${p.file}): see why with bun twin.ts page`), score: 55 })),
      ...asks.map((a) => ({ key: `mods:ask:${a.id}`, title: tr(`หน้า ${title(a.page)} ขอ ${a.action}: เปิดหน้าเว็บของ twin แล้วกด Look`, `the page ${title(a.page)} asks for ${a.action}: open twin's web page and press Look`), score: 60 })),
      ...broken.map((b) => ({ key: `mods:bad:${b.key}`, title: b.why, score: 50 })),
    ];
    const lines = imports.map((i) => tr(`${i.file}:${i.line} import ${i.imports} ซึ่งเปลี่ยนได้เมื่ออัปเดต`, `${i.file}:${i.line} imports ${i.imports}, which an update may change`));
    const index = [
      tr("# หน้าของเจ้าของ", "# The owner's pages"),
      "",
      ...pages.map(({ name, manifest: m }) => `- ${m.title} · profile/pages/${name}/ · uses: ${m.uses.join(", ") || "-"} · can: ${[...m.can, ...m.actions.map((a) => a.name)].join(", ") || "-"}`),
      ...paused.map((p) => `- ⚠ ${p.title} · ${p.file} · ${p.why}`),
      ...(lines.length ? ["", tr("## import นอกส่วนที่สัญญาไว้", "## Imports from outside what an update keeps"), "", ...lines.map((l) => `- ${l}`)] : []),
    ].join("\n");
    const brief = [
      ...paused.map((p) => `- ⚠ ${tr("หยุดอยู่", "paused")}: ${p.title} · ${p.file}`),
      ...lines.slice(0, IMPORTS_SHOWN).map((l) => `- ${l}`),
      ...(lines.length > IMPORTS_SHOWN ? [tr(`- อีก ${lines.length - IMPORTS_SHOWN} ข้อใน state/mods/`, `- ${lines.length - IMPORTS_SHOWN} more in state/mods/`)] : []),
    ].join("\n");
    return { kind: "ok", files: { "index.md": `${index}\n` }, brief, items };
  },
});
