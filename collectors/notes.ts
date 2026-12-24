import { defineCollector, type AttentionItem } from "../lib/collector.ts";
import { tr } from "../lib/lang.ts";
import { readRoutes } from "../lib/stages.ts";
import { faultsIn, readNotes, type Note } from "../lib/notes.ts";

const BRIEF_TODOS = 3;
const IMPROVE_AFTER_FEEDBACK = 5;
const IMPROVE_AFTER_DAYS = 14;
const SCORE: Partial<Record<Note["kind"], number>> = { todo: 40, idea: 20, meeting: 35 };

export default defineCollector({
  title: tr("โน้ต / todo / ไอเดีย", "Notes / todos / ideas"),
  order: 40,
  everyMinutes: 1,
  keep: "snapshot",
  defaultOn: true,
  refreshOnBrief: true,
  async run({ now, profile }) {
    const { notes, problems: unread, orphans } = readNotes();
    const routes = readRoutes().problem;
    const open = notes.filter((n) => n.status !== "done" && n.status !== "dropped");
    const problems = [...unread, ...faultsIn(open.map((n) => n.file)).map(({ file, faults }) => ({ file, problem: faults.map((f) => `${f.problem} → ${f.fix}`).join("; ") }))];
    const feedback = open.filter((n) => n.kind === "feedback");
    const oldestDays = feedback.length ? (now.getTime() - Date.parse(feedback[0]!.file.slice(0, 10))) / 86_400_000 : 0;
    const items: AttentionItem[] = [
      ...(feedback.length >= IMPROVE_AFTER_FEEDBACK || (feedback.length && oldestDays >= IMPROVE_AFTER_DAYS)
        ? [{ key: "notes:improve", project: profile.name, title: tr(`feedback ถึง ${profile.name} ${feedback.length} ข้อ: พิมพ์ "improve"`, `${feedback.length} feedback ${feedback.length === 1 ? "note" : "notes"} for ${profile.name}: type "improve"`), score: 30 }]
        : []),
      ...open
        .filter((n) => SCORE[n.kind] !== undefined)
        .map((n) => ({
          key: `notes:${n.file}`,
          title: `${n.kind === "todo" ? "todo" : n.kind === "meeting" ? tr("action จากประชุม", "meeting action") : tr("ไอเดีย", "idea")}: ${n.title} (notes/${n.file})`,
          ...(n.project ? { project: n.project } : {}),
          ...(n.due ? { due: n.due } : {}),
          score: SCORE[n.kind]!,
        })),
      ...problems.map((p) => ({ key: `notes:bad:${p.file}`, title: tr(`โน้ตรูปแบบผิด notes/${p.file}: ${p.problem}`, `badly formed note notes/${p.file}: ${p.problem}`), score: 50 })),
      ...(routes ? [{ key: "notes:stages", title: tr(`profile/stages.json อ่านไม่ได้: ${routes}`, `profile/stages.json cannot be read: ${routes}`), score: 50 }] : []),
      ...orphans.map((dir) => ({ key: `notes:orphan:${dir}`, title: tr(`ไฟล์แนบ notes/${dir}/ ไม่มีโน้ตชื่อเดียวกัน: เขียน notes/${dir}.md หรือย้ายไปโฟลเดอร์ของโน้ตที่ใช้`, `attachments in notes/${dir}/ have no note of that name: write notes/${dir}.md or move them to the folder of the note that uses them`), score: 15 })),
    ];
    const count = (k: Note["kind"]) => open.filter((n) => n.kind === k).length;
    const todos = open.filter((n) => n.kind === "todo").sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
    const brief = [
      `- todo ${count("todo")} · ${tr("ไอเดีย", "ideas")} ${count("idea")} · ${tr("action ประชุม", "meeting actions")} ${count("meeting")} · feedback ${count("feedback")}${problems.length ? ` · ⚠ ${tr("รูปแบบผิด", "badly formed")} ${problems.length}` : ""}`,
      ...todos.slice(0, BRIEF_TODOS).map((t) => `- ${t.title}${t.due ? ` (due ${t.due})` : ""}`),
    ].join("\n");
    const index = [tr("# โน้ตที่เปิดอยู่", "# Open notes"), "", ...open.map((n) => `- [${n.kind}] ${n.title}${n.project ? ` · ${n.project}` : ""}${n.due ? ` · due ${n.due}` : ""} · notes/${n.file}`)].join("\n");
    return { kind: "ok", files: { "index.md": `${index}\n` }, brief: notes.length ? brief : "", items };
  },
});
