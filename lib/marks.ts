import type { Gate } from "./contract.ts";

export const ASK_LIST_HEAD = "The ledger of every report has one row for each ask below";
export const KIND_HEAD = "Kind of job: ";
export const CHECK_END = "Then report again.";
export const TASK_OPEN = "Tasks still open";
export const TASK_NONE = "No task list";
export const SKILL_MISSING = "Skill this job requires";

const OLD = { askList: "ledger ของทุก report มีแถวละหนึ่งข้อตามนี้", kind: "งานชนิด ", checkEnd: "แล้วรายงานใหม่", stepMarks: ["task ยังค้าง", "ไม่มี task list", "skill ที่งานนี้ต้องใช้"] };

const ASK_LIST_HEADS = [ASK_LIST_HEAD, OLD.askList];
const STEP_MARKS = [TASK_OPEN, TASK_NONE, SKILL_MISSING, ...OLD.stepMarks];

export const ADDED_BY_TWIN = [...ASK_LIST_HEADS, "Lock first. ", "Secrets are already in the environment as ", KIND_HEAD, OLD.kind].map((head) => `\n\n${head}`);

export const approvedLine = (gates: Gate[]) => `Approved: ${gates.join(", ")} (this turn only)\n`;
export const APPROVED = /^(?:Approved|อนุมัติแล้ว): ([^\n(]+?) \((?:this turn only|เฉพาะ turn นี้)\)\n?/;
export const ACCEPTED = /^(?:Wrap up:|เก็บงาน)/i;

export const endsAsCheck = (text: string) => [CHECK_END, OLD.checkEnd].some((end) => text.trimEnd().endsWith(`\n${end}`));
export const withoutChecks = (prompt: string) =>
  prompt
    .split("\n\n")
    .filter((part) => !endsAsCheck(part))
    .join("\n\n");
export const isEngineTurn = (prompt: string, marks: { check: boolean; touch: boolean }) => marks.check && !marks.touch && !APPROVED.test(prompt);
export const asksForSteps = (prompt: string) => STEP_MARKS.some((m) => prompt.includes(m));
export const beforeAskList = (prompt: string) => prompt.slice(0, Math.min(prompt.length, ...ASK_LIST_HEADS.map((h) => prompt.indexOf(h)).filter((at) => at >= 0)));
