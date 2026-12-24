import { existsSync, readFileSync } from "node:fs";
import { defineCollector, type AttentionItem } from "../lib/collector.ts";
import { layerName, readIdentity, todaysQuestions } from "../lib/identity.ts";
import { tr } from "../lib/lang.ts";
import { INTERVIEW_FILE } from "../lib/profile.ts";

const answered = () => (existsSync(INTERVIEW_FILE) ? readFileSync(INTERVIEW_FILE, "utf8").match(/^(?:ตอบ|Answer):\s*\S/gm)?.length ?? 0 : 0);

export default defineCollector({
  title: tr("ตัวตน", "Getting to know you"),
  order: 1,
  everyMinutes: 1,
  keep: "snapshot",
  defaultOn: true,
  refreshOnBrief: true,
  async run({ now, profile }) {
    const id = readIdentity();
    const problems: AttentionItem[] = id.problems.map((p, i) => ({ key: `onboard:bad:${i}`, title: tr(`⚠ ไฟล์ตัวตนอ่านไม่ได้: ${p}`, `⚠ an identity file cannot be read: ${p}`), score: 60 }));
    if (!profile.onboarded) {
      const n = answered();
      const title = n
        ? tr(`onboard ค้างอยู่ (ตอบแล้ว ${n} ข้อ): ตอบคำถามล่าสุดต่อได้เลย หรือพิมพ์ onboard`, `onboard is not finished (${n} answered): answer the last question, or type onboard`)
        : tr(`ยังไม่ได้ onboard: พิมพ์ onboard ให้ ${profile.name} รู้จักคุณ (เริ่มได้ใน 10 นาที หยุดได้ทุกเมื่อ)`, `not onboarded yet: type onboard so ${profile.name} gets to know you (a start takes 10 minutes, stop any time)`);
      return { kind: "ok", files: { "index.md": `${title}\n` }, brief: `- ${title}`, items: [{ key: "onboard", title, score: 95 }, ...problems] };
    }
    const today = now.toLocaleDateString("sv-SE");
    const picks = todaysQuestions(id.coverage, today);
    const topics = picks.map((r) => `${layerName(r.layer)}/${r.topic}`).join(" · ");
    const line = picks.length
      ? tr(`${profile.name} อยากรู้จักคุณเพิ่ม ${picks.length} เรื่อง: ${topics} · พิมพ์ "ถามฉันหน่อย"`, `${profile.name} would like to know ${picks.length} more ${picks.length === 1 ? "thing" : "things"} about you: ${topics} · type "ask me more"`)
      : "";
    return {
      kind: "ok",
      files: { "index.md": `${tr("onboard แล้ว", "onboarded")} ${profile.onboarded}\n${line}\n` },
      brief: line ? `- ${line}` : "",
      items: [...(line ? [{ key: `onboard:deepen:${today}`, title: line, score: 15 }] : []), ...problems],
    };
  },
});
