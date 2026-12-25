import type { Lang } from "../../lib/lang.ts";
import type { ModTab } from "../../lib/web/types.ts";

const quoted = (text: string) => text.replaceAll('"', "'");
export const pageWords = ({ name, title }: { name: string; title: string }) => (title.toLowerCase() === name ? quoted(title) : `${quoted(title)} (${name})`);

const place = (lang: Lang, page: ModTab | undefined, hasPages: boolean) => {
  if (lang === "th") return page ? `ในหน้า ${pageWords(page)}` : hasPages ? "ในหน้าใหม่ของตัวเอง" : "ในหน้าเว็บ";
  return page ? `on my page ${pageWords(page)}` : hasPages ? "on a new page of my own" : "on the web page";
};

export const wishText = (lang: Lang, wish: string, page: ModTab | undefined, hasPages: boolean) =>
  `${wish}\n\n${lang === "th" ? `(จากปุ่ม + ในหน้าเว็บของ twin: อยากเห็นสิ่งนี้${place(lang, page, hasPages)} ช่วยวาด widget มาให้เลือก 3 แบบก่อน)` : `(From + in twin's web page: I want to see this ${place(lang, page, hasPages)}. Draw three widgets for me to pick from first.)`}`;

export const ideasText = (lang: Lang, page: ModTab | undefined, hasPages: boolean) =>
  lang === "th"
    ? `ยังไม่รู้ว่าอยากเห็นอะไร ช่วยดูจากสิ่งที่มี แล้วเสนอมา 3 อย่าง\n\n(จากปุ่ม + ในหน้าเว็บของ twin: อยากได้ widget ${place(lang, page, hasPages)})`
    : `I do not know what I want to see. Look at what I have and show me three ideas.\n\n(From + in twin's web page: I want a widget ${place(lang, page, hasPages)}.)`;

export const pickText = (lang: Lang, letter: string, says: string, page: string) =>
  lang === "th"
    ? `เลือก ${letter} "${quoted(says)}"\n\n(จากร่างของหน้า ${page} ในหน้าเว็บของ twin: ทำแบบนี้ให้ใช้ได้จริง แล้วให้ดู)`
    : `I pick ${letter}, "${quoted(says)}".\n\n(From the draft of my page ${page} in twin's web page: make it work and show me.)`;
