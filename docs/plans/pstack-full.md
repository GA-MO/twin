# ให้ worker ใช้ pstack ครบตาม playbook

ค้าง: Phase 1 ยืนยัน why กับ run bug จริงครั้งถัดไป (feature ยืนยันแล้ว 10 ธ.ค.: run 1210-1004-vite-template-api-types เรียก how, architect, typescript-best-practices, blast-radius, deslop, no-comments ครบใน turn เดียว ไม่มี check turn; ออก v0.3.0)
ค้าง: Phase 3 จดไว้ ไม่วัด (เจ้าของสั่ง 10 ธ.ค.: "ไม่ต้องวัด effort มันเปลือง token แค่จดไว้")

ที่มา:
- เจ้าของอ่าน pstack guide (cursor/plugins pstack/docs/guide ครบ 10 หน้า) แล้วสั่ง "ใส่ plan" เมื่อ 10 ธ.ค. 2026
- ตัดออกตามที่เจ้าของสั่ง: ไม่ใช้ผู้ตรวจจาก model ของบริษัทอื่น

## สิ่งที่วัดได้ (10 ธ.ค., session ของ worker 14 วัน, 121 session ที่เปิด playbook)

วิธีวัด: นับไฟล์ transcript ใน `~/.claude/projects/*worktrees*` ด้วย rg ข้อจำกัดของวิธีนี้คือนับได้แค่ว่ามีร่องรอย ไม่ได้วัดคุณภาพงาน

| skill | เรียกด้วย Skill tool | เปิด SKILL.md |
|---|---|---|
| deslop | 71 | 6 |
| no-comments | 76 | 4 |
| how, why, architect, interrogate, tdd, arena, blast-radius, typescript-best-practices, create-verification-skill | 0 | 0 |
| benchmark-checklist | 0 | 2 |

มีแค่สองตัวที่ใช้จริง และทั้งสองเป็นตัวที่ contract ระบุชื่อเป็น skill และ `lib/steps.ts` ตรวจ

### กฎ one agent ไม่ใช่ต้นเหตุหลักของการข้าม how

เหตุผลที่ worker เขียนไว้ตอนติ๊กขั้น 1 ของงาน feature ("`how` over the affected subsystem") ว่าเสร็จ (121 session):
- อ่านไฟล์เองแล้วติ๊ก done โดยไม่เขียนเหตุผล: 53
- อ้างกฎ one agent: 12
- skip ด้วยเหตุผลอื่น เช่น repo ว่าง หรือ Size เล็ก: 5
- ใช้ Explore subagent: 3
- ไม่มีขั้นนี้ในงาน หรือไม่มีคำอธิบาย: 48

ข้อสรุป:
- worker ส่วนใหญ่อ่าน `how` เป็นคำกริยาทั่วไป ("ดูว่าทำงานยังไง") ไม่ได้มองว่าเป็นชื่อ skill
- contract สั่งให้อ่านแค่ SKILL.md ของ poteto-mode, playbook และ principle ส่วนอื่นให้อ่าน "only when the task needs it" จึงไม่มีใครเปิด `skills/how/SKILL.md`
- กฎ one agent เป็นต้นเหตุหลักของขั้น 2 คือ `architect` ซึ่ง worker เขียนว่า "skip: one agent (gamo-mode Size overrides parallel exploration)"
- plan-recount-poteto-steps ตัดสินไว้แล้ว (8 ธ.ค.) ว่าไม่ติ๊ก skip ขั้นนี้ให้ เพราะเหตุผลที่ worker เขียนอ่านย้อนได้

## Phase 1: บังคับให้ขั้น skill ใน playbook ทำจริง

ขนาด: กลาง ใช้ reviewer อิสระหนึ่งตัวกับ diff สุดท้าย

`lib/contract.ts`: ระบุชื่อ skill ที่แต่ละขั้นต้องใช้ ให้ worker เรียกด้วย Skill tool หรือเปิด SKILL.md ของมัน ส่วน one agent คงไว้

ทำต่างจากแผน 10 ธ.ค.: subagent ที่ skill เรียกเอง (explainer ของ how, investigator ของ why) ให้ใช้ได้ เพราะ how เรียก explainer ทุกกรณีตาม SKILL.md และเป็นงานอ่านอย่างเดียว ถ้าบังคับให้ทำในเธรดเดียวก็คือกลับไปอ่านไฟล์เองแบบเดิม กฎ one agent ยังห้ามการแตกงานเขียนโค้ด

รายการ skill:
- `how`: งาน feature, bug, refactor, perf ต้องได้ output ตามรูปแบบของ how คือ Overview, Key Concepts, How It Works, Where Things Live, Gotchas
- `why`: งาน bug ใช้ดูประวัติของ regression
- `architect` แยกตาม Size (เจ้าของตัดสิน 10 ธ.ค.: ไม่ข้าม architect):
  - เล็ก หรือ spec ชัดแล้วและไม่มีโค้ดที่ข้ามขอบเขต function: ข้ามได้ แต่ต้องเขียนเหตุผล
  - กลาง และงานข้ามขอบเขต function หรือ module: ทำในเธรดของตัวเอง ไม่เรียก arena
    - Phase A ของ architect ทำตาม how และ why
    - ร่าง types และ signatures อย่างน้อยสองแบบที่โครงต่างกันจริง
    - กรองทุกแบบด้วย `architect/references/design-red-flags.md`
    - เลือกแบบที่ interface เล็กที่สุดแต่ซ่อนความซับซ้อนได้มากที่สุด แล้วเขียนเหตุผลที่เลือก
  - ใหญ่: architect เต็มรูปแบบรวม arena (runners ตาม `architect runners` ใน pstack-models) เป็นข้อยกเว้นของกฎ one agent
  - แก้ช่องโหว่: gamo-mode บอกว่างานใหญ่ต้อง "architect before code that crosses modules" แต่ส่วนงานใหญ่ใน contract มีแค่ "arena is allowed" ต้องเพิ่มบรรทัดนี้ลงไป
  - `steps.ts` ตรวจว่างานกลางที่ข้ามขอบเขตมีแบบร่างสองแบบพร้อมเหตุผลที่เลือก และงานใหญ่มีร่องรอยของ architect
- `tdd`: งาน bug ที่มี test ราคาถูก ให้ commit test ที่ fail อยู่ก่อน commit ที่แก้
- `typescript-best-practices`: เมื่อ diff แตะ .ts หรือ .tsx
- `benchmark-checklist`: งาน perf ใช้กับทุกตัวเลขที่รายงาน
- `blast-radius`: เมื่อ diff แตะไฟล์ที่ไฟล์อื่นอย่างน้อย 3 ไฟล์ import

`lib/steps.ts`:
- ขยาย FINISHERS จากสองตัวให้ครอบทุก skill ข้างบน ตามชนิดงานและเงื่อนไขของแต่ละตัว
- ขั้นที่ติ๊กเสร็จโดยไม่มีร่องรอยใน transcript ได้ check turn หนึ่งรอบ เหมือนกรณี inputs_tried ว่าง

audit:
- `audit steps` แสดงอัตราการใช้แต่ละ skill แยกตามชนิดงาน

เสร็จเมื่อ:
- `bunx tsc --noEmit -p .` ผ่าน
- `bun test` ผ่านเฉพาะไฟล์ test ที่แตะ
- run จริงงาน feature หนึ่ง run และงาน bug หนึ่ง run มีร่องรอยของ how และ why ใน transcript
- run กลางที่ข้ามขอบเขตหนึ่ง run มีแบบร่างสองแบบพร้อมเหตุผลที่เลือก
- `audit steps` แสดงร่องรอยนั้น

## Phase 2: verification skill ต่อโปรเจกต์

ทำต่างจากแผน 10 ธ.ค.:
- ชื่อ skill คือ `.claude/skills/verify/` ตามที่ create-verification-skill ของ port นี้กำหนด ไม่ใช่ `verify-<app>`
- การลอง create-verification-skill กับ sol-backoffice-ui พักไว้ (เจ้าของ 10 ธ.ค.: "เอาแค่ engine เราก่อน") run ปิดแล้ว branch gamo/verify-skill อยู่บน remote ยังไม่ merge
- ข้อ 3 ย้ายจาก verifier (`lib/verify.ts`) ไปเป็นแถว `verify` ใน SKILL_STEPS ให้ check turn ตรวจจาก transcript เพราะร่องรอยใน transcript เป็นข้อเท็จจริง ส่วนการอ่านหลักฐานของ verifier เป็นการตีความ
- ข้อ 4 ไม่รัน maintain เองทุกวัน แต่ให้ collector `verify` ขึ้น item ใน brief วันละครั้ง แล้ว gamo ส่ง run เมื่อเห็น maintain ขับทุก feature ของทุกโปรเจกต์บนเครื่องเจ้าของ ซึ่ง CPU คืองบ
- ข้อ 5 ทำใน collector เดียวกัน: 3 run ขึ้นไปใน 30 วันแล้วยังไม่มี skill
- พบว่า baton, rov-draft และ sandstudio มี verify skill อยู่แล้ว baton ตามหลังโค้ด 54 commit

1. ส่งงานด้วย dispatch ไป sol-backoffice-ui (งานลูกค้า: push และการลงงานต้องถามก่อน)
   - สร้าง `verify-sol-backoffice` ด้วย `/create-verification-skill`
   - ต้องลองใช้จริงหนึ่งรอบให้ผ่านก่อนรับ
2. `lib/contract.ts`: ระบุชื่อ `verify-<app>` ตรงๆ และให้หลักฐานใน ledger มาจากส่วน Evidence ของ skill
3. `lib/verify.ts`: ถ้าโปรเจกต์มี `verify-*` แต่หลักฐานไม่ได้มาจากมัน ผลเป็นไม่ผ่าน
4. `daily`: รัน `/maintain-verification-skill` กับโปรเจกต์ที่มี skill และมี commit ใหม่ตั้งแต่รอบก่อน
   - ผล blocked หรือ changed ขึ้นใน brief
   - ไม่รันกับทุกโปรเจกต์ เพราะ CPU ของเครื่องเจ้าของคืองบ
5. `dispatch/SKILL.md`: เสนอสร้าง verify skill เมื่อโปรเจกต์ได้งาน ui หรือ bug ครบ 3 run ไม่ต้องรอให้ worker รายงาน

เสร็จเมื่อ:
- run ถัดไปของ sol-backoffice-ui ใช้ verify skill และ verifier อ่านหลักฐานจากมัน
- daily รอบหนึ่งรายงานผล clean, changed หรือ blocked

วัดผลหลังลงงาน 14 วัน:
- เทียบอัตราการถูกส่งงานกลับระหว่าง run ที่ร่างแบบกับ run ที่ไม่ได้ร่าง
- ดูว่า miss "own-component-instead-of-project-shared" และ "fix-applied-to-one-instance-not-all" ใน reflect ลดลงไหม
- [เดา] ว่าสองเรื่องนี้เกิดเพราะไม่ได้ร่างแบบ

## Phase 3: วัด effort medium เทียบกับ xhigh (จดไว้ ไม่วัด)

เจ้าของสั่งไม่วัด 10 ธ.ค. เพราะเปลือง token arm `xhigh` อยู่ใน `evals/arms.ts` แล้ว (8127d70) ถ้าจะวัดวันหลังให้รัน `bun evals/arms.ts --fixtures evals/fixtures-hard --arms now,xhigh --reps 2 --slots 3`

สิ่งที่รู้แล้ว:
- `default effort: medium` ใน pstack-models ไม่ได้คุม worker เอง worker ใช้ `effortLevel` ใน settings ของเครื่อง (high)
- ค่านี้คุม subagent ที่ skill ของ pstack เรียก (how explainer, why investigator, architect runner) ซึ่งก่อน Phase 1 แทบไม่เคยถูกเรียก

- ตั้งค่าปัจจุบันไว้ที่ `default effort: medium` ใน pstack-models ส่วนค่าเริ่มต้นของ guide คือ xhigh และ panel ใช้ high
- รัน `evals/arms.ts` ด้วย fixture ชุดเดิม 2 arm คือ medium และ xhigh แล้วเทียบ:
  - hidden tests
  - งานที่รายงาน done แต่ fail
  - เวลาที่ใช้
- เปลี่ยนค่าเมื่อ xhigh ชนะชัดในมิติที่เจ้าของสนใจ ถ้าไม่ชนะให้คงไว้ และบันทึกตัวเลขลง design.md

## ไม่ทำ

- ผู้ตรวจจาก model ของบริษัทอื่น: เจ้าของตัดออก 10 ธ.ค.
- decision log ของ `/show-me-your-work`: ledger และรายงานของ worker ทำหน้าที่เดียวกัน
- `/correct`: reflect และ improve ใช้ลำดับเดียวกันอยู่แล้ว (design.md 24 พ.ย.)
- arena นอก architect ของงานใหญ่, swarm และ autopilot ใน worker: Size วัดไว้แล้ว
