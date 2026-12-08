# Plan: นับซ้ำว่า worker ทำตามขั้นของ poteto จริงไหม

Todo: notes/2026-11-21-recount-poteto-steps.md (due 5 ธ.ค. 2026)

## คำถามที่เจ้าของต้องตัดสิน

1. ทำ Phase 2 ไหม (ให้ `audit steps` นับ "ลงครบทุกขั้น" และ "ทำจริงจาก transcript" แทนการเชื่อสถานะใน task list)
   แนะนำ: ทำ เพราะ 12 งานจริงติ๊ก deslop ว่าเสร็จโดยไม่มีร่องรอยว่ารัน deslop เลย ตัวเลขจาก task list อย่างเดียวจึงสูงเกินจริง งาน 4 ไฟล์ ไม่มี dependency ใหม่
2. ขั้นที่ worker ข้ามเกือบทุกครั้งเพราะ contract (Opening a PR 93/95, interrogate 76/76, architect 75/76, delegate 73/75) ให้ contract ติ๊ก skip ไว้ให้เลยไหม
   แนะนำ: ไม่ทำ ต้นทุนแค่ไม่กี่บรรทัดต่อ run และเหตุผลของ interrogate กับ architect ยังเป็นการตัดสินจริงของ worker ("design not contested") ที่อ่านย้อนได้

ตัดสินแล้ว 8 ธ.ค. (เจ้าของ: "เอาตามที่แนะนำ"): ข้อ 1 ทำ Phase 2 · ข้อ 2 ไม่ติ๊ก skip ให้

## นับแล้ว 5 ธ.ค. (ข้อมูลกำลังหาย)

Claude เก็บ task list และ transcript 14 วัน (`cleanupPeriodDays: 14`) task list ก่อน 22 พ.ย. ถูกลบไปแล้ว เลยนับไว้วันนี้ ตัวเลขข้างล่างคือผลของ todo นี้ Phase 1 แค่บันทึกลงที่ถาวร

| ข้อ | ก่อน (114 session) | หลัง (21 พ.ย.–5 ธ.ค.) |
|---|---|---|
| มี task list | TaskCreate 0 | 108/108 (100%) |
| ลงครบทุกขั้นของ playbook | - | 138/140 (99%) |
| deslop ทำหรือข้ามพร้อมเหตุผล | 1 | 103/108 (95%) |
| no-comments ทำหรือข้ามพร้อมเหตุผล | 1 | 103/108 (95%) |
| session ที่อ่าน principle | 6 | 31/140 |
| session ที่เรียก reviewer | 49 | 81/140 |
| check turn "task ยังค้าง" | - | 1 |
| งานที่ไม่ต้องแตะอีก (2 สัปดาห์) | 32/49 (65%) | 76/109 (70%) |

ที่มาของแต่ละตัวเลข:

- แถว 1, 3, 4, 7 มาจาก `bun twin.ts audit steps --since 2026-11-21` รันใน repo gamo (108 run ตามตัวกรองของ audit ที่ตัด harness, isolated และ eval) รายละเอียด deslop: ทำ 89, ข้ามพร้อมเหตุผล 14, ค้าง 5, ไม่มีในลิสต์ 0 no-comments: ทำ 87, ข้าม 16, ค้าง 5, ไม่มี 0
- แถว 2, 5, 6 มาจาก script ชั่วคราวที่อ่าน `runs/*` (turn-1 หลัง 21 พ.ย., contract มีกฎ task list, ไม่ใช่ eval) ได้ 143 run, มี task list 140, มี transcript 140 ตัวกรองกว้างกว่า audit (ไม่ตัด isolated) จึงตัวหารไม่เท่ากัน
  - ลงครบ = จำนวน task ที่ขึ้นต้นด้วยเลขข้อ ≥ จำนวนข้อของ playbook ที่ prompt ระบุ ขาดสองงาน: 1124-1230-repo-change-2 (bug-fix ไม่มีขั้นเลย, เป็น harness) และ 1204-1705-baton-windows-release (feature 7 จาก 8)
  - อ่าน principle = transcript มี `principle-<ชื่อ>/SKILL.md`
  - reviewer = transcript มี `"subagent_type":"pstack:thermo-nuclear-review-subagent"` ตัวหารรวมงานขนาดเล็กที่ไม่ต้องมี reviewer ฐานเดิม 49 ไม่รู้ว่านับเป็น session หรือครั้ง จึงเทียบตรงไม่ได้
- แถว 8 มาจาก `state/audit/dashboard.json` trend สัปดาห์ 8–21 พ.ย. เทียบ 22 พ.ย.–5 ธ.ค. ส่วน "หลังการเปลี่ยนแปลง" ใน `state/audit/index.md` ของ improve 21/11 บอก 62% → 67% และ "แยกไม่ออกจากความแกว่งปกติ" สรุป: worker ทำตามขั้นแล้ว แต่ยังพิสูจน์ไม่ได้ว่าทำให้งานไม่ต้องแตะเพิ่มขึ้น

ข้อที่เจอระหว่างนับ: task list ติ๊ก deslop "เสร็จ" 121 run แต่ 35 run ไม่มีทั้ง Skill call และการอ่าน `deslop/SKILL.md` ตัด harness `repo-*` ออกเหลือ 12 งานจริง (เช่น 1203-1607-sol-new-web-flash-quota-notice, 1204-1705-baton-windows-release) no-comments เป็นแบบเดียวกัน 22 run สถานะใน task list จึงเป็นคำบอกของ worker ไม่ใช่หลักฐาน

## Phase 1: บันทึกผลและปิด todo

ทำใน chat หลักของ gamo (notes/ เป็น gitignored worker เขียนไม่ได้) ไม่แตะ code

ไฟล์:
- `notes/2026-11-21-recount-poteto-steps.md`: `status: done` แล้วต่อท้ายด้วยตารางด้านบนกับข้อที่เจอ
- `docs/design.md`: ต่อท้ายย่อหน้า 2026-11-21 ("Workers keep poteto's playbook as a task list") ด้วยประโยคผลวัด 5 ธ.ค. หนึ่งถึงสองประโยค: list ครบ 99%, deslop/no-comments ปิด 95%, check turn 1 ครั้ง, untouched แยกไม่ออกจากความแกว่ง

เช็กว่าเสร็จ:
- brief ไม่แสดง todo นี้ใน open notes อีก
- `git diff docs/design.md` มีแค่ประโยคที่เพิ่ม และตัวเลขตรงกับตารางนี้

## Phase 2: ให้ audit steps นับตรงคำถาม (ถ้าเจ้าของเอา)

ตอนนี้ "worker ที่ลงขั้นของ playbook" นับแค่ว่ามี task อย่างน้อยหนึ่งข้อ และ deslop/no-comments เชื่อสถานะ completed ที่ worker ติ๊กเอง

ไฟล์:
- `lib/steps.ts`: `StepRun` รับชื่อ playbook, จำนวนข้อ และ path ของ transcript `summarize` นับ `complete` (task ขึ้นต้นเลขข้อ ≥ จำนวนข้อ) และแยก deslop/no-comments "ติ๊กเสร็จ" กับ "มีร่องรอย" (Skill call หรือ Read ของ `<skill>/SKILL.md`, no-comments นับ `comment-sicko` ด้วย) `stepLines` เพิ่มบรรทัด "ลงครบทุกขั้น" และ "ติ๊กเสร็จแต่ไม่มีร่องรอย"
- `collectors/audit.ts`: `stepRuns` อ่านชื่อ playbook จาก turn-1 `prompt.md` (`Run poteto-mode's <name> playbook`), นับข้อจากไฟล์ playbook ของ pstack ที่ติดตั้ง (หาโฟลเดอร์เวอร์ชันล่าสุดใต้ `~/.claude/plugins/cache/pstack-claude/pstack/`, ไม่เจอให้บรรทัดนั้นแสดง "-" ไม่ใช่ 0) และหา transcript `~/.claude/projects/*/<session>.jsonl`
- `test/steps.test.ts`: fixture task list ขาดหนึ่งขั้น, ครบ, ติ๊ก deslop โดยไม่มีร่องรอย, มีร่องรอยแบบ Read, playbook หาไม่เจอ
- `test/audit.test.ts`: `stepsReport` แสดงบรรทัดใหม่จาก run fixture

เช็กว่าเสร็จ:
- `bunx tsc --noEmit -p .` ผ่าน
- `bun test test/steps.test.ts test/audit.test.ts` ผ่าน
- `bun twin.ts audit steps --since 2026-11-22` ใน repo gamo แสดง "ลงครบทุกขั้น" ราว 99% และ "ติ๊กเสร็จแต่ไม่มีร่องรอย" ราว 12 ตามตัวเลข 5 ธ.ค. (ตัวเลขจะลดลงตามวันที่ข้อมูลหมดอายุ)

## นอกขอบเขต

- ไม่เปลี่ยน contract หรือ check turn (คำถามข้อ 2 ตัดสินเรื่องนี้)
- ไม่วัด untouched ใหม่ด้วยวิธีอื่น ตัวเลขนั้นเป็นของ `state/audit/` อยู่แล้ว
