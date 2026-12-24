import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRuns, start } from "./dispatch.ts";
import { NOTES_DIR, readNotes } from "./notes.ts";

const slugOf = (file: string) =>
  `plan-${file.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.md$/, "")}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .slice(0, 41)
    .replace(/-+$/, "");

const inThai = (file: string, slug: string) => `ชนิด: plan
ขนาด: เล็ก
เป้าหมาย: ร่าง plan ของ todo นี้ไว้ ให้เจ้าของเปิดมาเจอแล้วสั่งทำได้ทันที
อ้างอิง: notes/${file} (ด้านล่าง), CLAUDE.md และ code ของ project นี้
ห้าม: แก้ code, เพิ่ม dependency, เปิด dev server; เขียนได้ไฟล์เดียวคือ docs/plans/${slug}.md
ก่อนเริ่ม: ไล่ git log ของ develop ตั้งแต่วันที่ของ note ถ้างานนี้ทำไปแล้ว ไม่ต้องเขียน plan ให้รายงาน outcome "done" ที่ "ทำแล้ว" ขึ้นต้นว่า "ทำไปแล้ว:" ตามด้วย commit ที่ทำ
เสร็จเมื่อ: commit docs/plans/${slug}.md บน branch นี้ มี phase, ไฟล์ที่ต้องแตะต่อ phase, วิธีเช็กว่าเสร็จ และคำถามที่เจ้าของต้องตัดสิน (ถ้ามี) อยู่บนสุด
ลงที่: push branch นี้เท่านั้น
คำถาม: todo นี้ต้องทำอะไรบ้าง แตะไฟล์ไหน และรู้ได้อย่างไรว่าเสร็จ`;

const inEnglish = (file: string, slug: string) => `kind: plan
size: small
goal: a plan for this todo is waiting when the owner opens it, ready for them to order
reference: notes/${file} (below), this project's CLAUDE.md and code
never: change code, add a dependency, start a dev server; the only file to write is docs/plans/${slug}.md
before starting: read the git log of develop since the note's date. When this work is already done, write no plan: report outcome "done" and start did with "Already done:" and the commit that did it
done when: docs/plans/${slug}.md is committed on this branch, with phases, the files each phase touches, how to check it is done, and the questions the owner must decide (if any) at the top
lands in: push this branch only
question: what does this todo need, which files does it touch, and how do we know it is done`;

const THAI_SHARE = 0.1;
const count = (text: string, letters: RegExp) => text.match(letters)?.length ?? 0;
const isThai = (text: string) => count(text, /\p{Script=Thai}/gu) > THAI_SHARE * count(text, /\p{L}/gu);

function task(file: string, slug: string): string {
  const note = readFileSync(join(NOTES_DIR, file), "utf8");
  const lines = isThai(note) ? inThai : inEnglish;
  return `title: Plan: ${slug.replace(/^plan-/, "").replaceAll("-", " ")}\n${lines(file, slug)}\n\n${note}`;
}

export async function draftDuePlans(now: Date): Promise<{ started: string[]; failed: string[] }> {
  const today = now.toLocaleDateString("sv-SE");
  const taken = new Set(listRuns().map((r) => `${r.project}/${r.slug}`));
  const due = readNotes().notes.flatMap((n) => (n.kind === "todo" && n.status === "open" && n.project && n.due && n.due <= today ? [{ file: n.file, project: n.project }] : []));
  const started: string[] = [];
  const failed: string[] = [];
  for (const n of due) {
    const slug = slugOf(n.file);
    if (taken.has(`${n.project}/${slug}`)) continue;
    try {
      const run = await start(n.project, slug, task(n.file, slug));
      started.push(run.id);
    } catch (e) {
      failed.push(`${n.project}/${slug}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { started, failed };
}
