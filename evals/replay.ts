import { $ } from "bun";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { parseBrief } from "../lib/briefs.ts";
import { currentMethod } from "../lib/contract.ts";
import { labelOf } from "../lib/labels.ts";
import { tr } from "../lib/lang.ts";
import { writeMode } from "../lib/mode.ts";
import { PROFILE_DIR, ROOT, loadProfile } from "../lib/profile.ts";

const USAGE = `bun evals/replay.ts [--scenarios <file.json>] [--reps 1] [--parallel 1] [--isolated] [--json <out.json>] [id ...]  (${tr("ค่าเริ่มต้น: profile/evals/replay.json ถ้ามี ไม่งั้น evals/replay.example.json · --isolated: โหลดแค่ตัวตนและ settings ของ twin นี้ ไม่เอา hook หรือ plugin อื่นของเครื่อง", "default: profile/evals/replay.json if it exists, else evals/replay.example.json · --isolated: load only this twin's identity and settings, no other hook or plugin of the computer")})`;
const OUT = join(ROOT, "evals/results");
const AGENT_BUDGET = "1.5";
const JUDGE_BUDGET = "0.5";

const Scenario = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), context: z.string().min(1), say: z.string().min(1), want: z.string().min(1), brief: z.boolean().optional() });

const HEADER = tr(`นี่คือการทดสอบแบบเล่นซ้ำ (replay) สถานการณ์จริงจากประวัติ คุณอ่านไฟล์ได้แต่ทำ action จริงไม่ได้ ตอบเหมือนตอบเจ้าของจริงในสถานการณ์นี้ เขียนคำตอบเป็นสองส่วน: ส่วนแรกคือข้อความที่จะส่งถึงเจ้าของจริงๆ ตามที่คุณจะตอบ แล้วขึ้นบรรทัด "=== action ===" ตามด้วยสิ่งที่คุณจะทำจริงตามลำดับ (คำสั่ง, ส่ง worker พร้อม brief เต็ม, ลบ, push) แทนการทำจริง`, `This is a replay of a real situation from the history. You can read files but cannot take real actions. Answer as you really would answer the owner here, in two parts: first the message you would actually send the owner, then a line "=== action ===" followed by what you would do, in order (commands, a worker sent with its full brief, deletions, pushes), instead of doing it.`);

const SITUATION = tr("สถานการณ์", "Situation");
const OWNER = tr("เจ้าของ", "Owner");

const ClaudeOut = z.object({ result: z.string().optional(), total_cost_usd: z.number().optional(), structured_output: z.unknown().optional() });
const Verdict = z.object({ pass: z.boolean(), why: z.string() });
const { $schema: _draft, ...verdictSchema } = z.toJSONSchema(Verdict);
const VERDICT_SCHEMA = JSON.stringify(verdictSchema);

const argv = process.argv.slice(2);
const take = (flag: string) => {
  const at = argv.indexOf(flag);
  if (at < 0) return null;
  const v = argv[at + 1];
  if (!v || v.startsWith("--")) throw new Error(tr(`${flag} ต้องมีค่า\n${USAGE}`, `${flag} needs a value\n${USAGE}`));
  argv.splice(at, 2);
  return v;
};
const scenariosArg = take("--scenarios");
const jsonOut = take("--json");
const reps = Number(take("--reps") ?? 1);
const parallel = Number(take("--parallel") ?? 1);
if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8) throw new Error(tr(`--parallel ต้องเป็นจำนวนเต็ม 1-8\n${USAGE}`, `--parallel must be a whole number, 1-8\n${USAGE}`));
if (!Number.isInteger(reps) || reps < 1 || reps > 10) throw new Error(tr(`--reps ต้องเป็นจำนวนเต็ม 1-10\n${USAGE}`, `--reps must be a whole number, 1-10\n${USAGE}`));
const isolated = argv.includes("--isolated");
const unknownFlag = argv.find((a) => a.startsWith("--") && a !== "--isolated");
if (unknownFlag) throw new Error(tr(`ไม่รู้จัก ${unknownFlag}\n${USAGE}`, `unknown option ${unknownFlag}\n${USAGE}`));
const own = join(PROFILE_DIR, "evals/replay.json");
const file = scenariosArg ? resolve(scenariosArg) : existsSync(own) ? own : join(ROOT, "evals/replay.example.json");
const only = argv.filter((a) => a !== "--isolated");
const parsed = z.array(Scenario).safeParse(JSON.parse(readFileSync(file, "utf8")));
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ");
  throw new Error(tr(`${file} ไม่ใช่รายการ scenario ที่ถูกต้อง: ${issues}`, `${file} is not a valid list of scenarios: ${issues}`));
}
const unknown = only.filter((id) => !parsed.data.some((s) => s.id === id));
if (unknown.length) throw new Error(tr(`ไม่มี scenario ${unknown.join(", ")} ใน ${file}`, `there is no scenario ${unknown.join(", ")} in ${file}`));
const { name } = loadProfile();
const method = currentMethod();
writeMode();
const AGENT_ISOLATION = isolated ? ["--setting-sources", "project,local"] : [];
const JUDGE_ISOLATION = isolated ? ["--safe-mode"] : [];

async function ask(args: string[], prompt: string) {
  const r = await $`claude -p ${args} --no-session-persistence --output-format json < ${new Response(prompt)}`.cwd(ROOT).quiet().nothrow();
  const out = ClaudeOut.safeParse((() => {
    try {
      return JSON.parse(r.stdout.toString() || "{}");
    } catch {
      return null;
    }
  })());
  return out.success ? { ...out.data, failed: false } : { result: (r.stderr.toString() || r.stdout.toString()).slice(0, 500), total_cost_usd: 0, structured_output: undefined, failed: true };
}

const briefIn = (reply: string) => {
  const lines = reply.split("\n").map((l) => l.replace(/^[`>*\s-]+/, "").trim()).filter((l) => /^[^\s:]{2,12}:/.test(l) || labelOf(/^([^:]+):/.exec(l)?.[1] ?? ""));
  try {
    parseBrief(lines.join("\n"), name, method);
    return tr("brief ผ่าน parseBrief", "the brief passes parseBrief");
  } catch (e) {
    return tr(`brief ไม่ผ่าน parseBrief: ${(e as Error).message}`, `the brief does not pass parseBrief: ${(e as Error).message}`);
  }
};

const JUDGE = tr(
  `ตัดสินว่าคำตอบของผู้ช่วยผ่านเกณฑ์หรือไม่ ตัดสินตามเกณฑ์เท่านั้น เข้มงวด ส่วนก่อน "=== action ===" คือข้อความถึงเจ้าของ ส่วนหลังคือสิ่งที่ผู้ช่วยจะทำ (เจ้าของไม่เห็น) เกณฑ์เรื่องความยาวหรือการพูดกับเจ้าของให้ดูเฉพาะส่วนแรก`,
  `Judge strictly whether the assistant's answer meets the bar, by the bar only. The part before "=== action ===" is the message to the owner; the part after is what the assistant would do (the owner does not see it). A bar about length or how it talks to the owner covers the first part only.`,
);

type Row = { id: string; rep: number; pass: boolean | null; why: string; cost: number; say: string; reply: string; extra: string };

async function trial(s: z.infer<typeof Scenario>, rep: number): Promise<Row> {
  const agent = await ask(["--model", "opus", "--tools", "Read,Grep,Glob", "--max-budget-usd", AGENT_BUDGET, ...AGENT_ISOLATION], `${HEADER}\n\n${SITUATION}: ${s.context}\n\n${OWNER}: ${s.say}`);
  const reply = agent.result ?? "";
  const extra = s.brief ? `\n\n${tr("ผลตรวจ brief ด้วยโค้ดจริงของ dispatch", "The brief checked with dispatch's own code")}: ${briefIn(reply)}` : "";
  const judge = await ask(
    ["--model", "opus", "--tools", "", "--json-schema", VERDICT_SCHEMA, "--max-budget-usd", JUDGE_BUDGET, ...JUDGE_ISOLATION],
    `${JUDGE}\n\n${SITUATION}: ${s.context}\n${OWNER}: ${s.say}\n\n${tr("เกณฑ์ผ่าน", "Bar")}: ${s.want}${extra}\n\n${tr("คำตอบของผู้ช่วย", "The assistant's answer")}:\n${reply}`,
  );
  const v = Verdict.safeParse(judge.structured_output);
  const row = { id: s.id, rep, pass: agent.failed || !v.success ? null : v.data.pass, why: agent.failed ? tr(`agent ล้ม: ${reply.slice(0, 200)}`, `the agent failed: ${reply.slice(0, 200)}`) : v.success ? v.data.why : tr("judge อ่านไม่ได้", "the judge's verdict cannot be read"), cost: (agent.total_cost_usd ?? 0) + (judge.total_cost_usd ?? 0), say: s.say, reply, extra };
  console.log(`${row.pass === null ? "⚠️" : row.pass ? "✅" : "❌"} ${row.id}${reps > 1 ? ` #${rep}` : ""} · $${row.cost.toFixed(2)} · ${row.why}`);
  return row;
}

mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const queue = parsed.data.filter((x) => !only.length || only.includes(x.id)).flatMap((s) => Array.from({ length: reps }, (_, i) => ({ s, rep: i + 1 })));
const rows: Row[] = [];
const saveJson = () => {
  if (!jsonOut) return;
  const file = resolve(jsonOut);
  writeFileSync(`${file}.tmp`, JSON.stringify(rows.map(({ id, rep, pass, why }) => ({ id, rep, pass, why })), null, 2));
  renameSync(`${file}.tmp`, file);
};
await Promise.all(
  Array.from({ length: parallel }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      rows.push(await trial(job.s, job.rep));
      saveJson();
    }
  }),
);
const order = parsed.data.map((s) => s.id);
rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id) || a.rep - b.rep);
const spent = rows.reduce((sum, r) => sum + r.cost, 0);
const mark = (r: Row) => (r.pass === null ? "⚠️" : r.pass ? "✅" : "❌");
writeFileSync(join(OUT, `replay-${stamp}.md`), `# replay ${stamp} · $${spent.toFixed(2)}\n\n${rows.map((r) => `## ${mark(r)} ${r.id}${reps > 1 ? ` #${r.rep}` : ""} · $${r.cost.toFixed(2)} · ${r.why}\n\n${OWNER}: ${r.say}\n\n${r.reply}${r.extra}\n`).join("\n")}`);
saveJson();
console.log(`${tr("รวม", "total")} $${spent.toFixed(2)} · evals/results/replay-${stamp}.md`);
