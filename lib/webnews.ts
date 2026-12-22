import { tr } from "./lang.ts";

const SAID_CHARS = 600;
const OPENING = /^(?:The twin plugin sent a message:\s*)?(?:เจ้าของตอบงาน \S+ จากหน้าเว็บแล้ว:|The owner answered run \S+ on the web page:)/;

export function webNewsText(id: string, turn: number, said: string): string {
  const short = said.length > SAID_CHARS ? `${said.slice(0, SAID_CHARS)}…` : said;
  return tr(
    `เจ้าของตอบงาน ${id} จากหน้าเว็บแล้ว: "${short}"\nworker ได้รับแล้วเป็น turn ${turn} ห้ามส่งซ้ำ และไม่ต้องถามเรื่องนี้อีก รัน bun twin.ts wait ${id} แบบ background แล้วทำขั้นที่เหลือของงานนี้ต่อ เฉพาะที่คำตอบนี้ให้ทำ`,
    `The owner answered run ${id} on the web page: "${short}"\nThe worker has it as turn ${turn}. Do not send it again or ask about it again. Start bun twin.ts wait ${id} in the background, then carry on with what is left of this run, only as far as this answer allows.`,
  );
}

export const isWebNews = (text: string) => OPENING.test(text);
