import type { Lang } from "./lang.ts";

const THAI = {
  kind: "ชนิด",
  size: "ขนาด",
  goal: "เป้าหมาย",
  reference: "อ้างอิง",
  never: "ห้าม",
  "done when": "เสร็จเมื่อ",
  "lands in": "ลงที่",
  "before starting": "ก่อนเริ่ม",
  symptom: "อาการ",
  "seen at": "ทำซ้ำที่",
  keep: "คงไว้",
  users: "คนใช้",
  design: "แบบ",
  match: "ต้นแบบ",
  current: "ของเดิม",
  style: "แนว",
  measure: "วัด",
  question: "คำถาม",
  from: "จาก",
  to: "ไป",
  lock: "ล็อก",
  flow: "flow",
  spec: "spec",
  title: "title",
  secret: "secret",
} as const;

export type Label = keyof typeof THAI;

const isLabel = (text: string): text is Label => Object.hasOwn(THAI, text);
const LABELS = Object.keys(THAI).filter(isLabel);
const BY_THAI = new Map<string, Label>(LABELS.map((l) => [THAI[l], l]));

export function labelOf(text: string): Label | null {
  const key = text.trim().toLowerCase();
  return isLabel(key) ? key : (BY_THAI.get(key) ?? null);
}

export const labelIn = (label: Label, lang: Lang) => (lang === "th" ? THAI[label] : label);

export const SIZES = ["small", "medium", "large"] as const;
export type Size = (typeof SIZES)[number];
const THAI_SIZE: Record<Size, string> = { small: "เล็ก", medium: "กลาง", large: "ใหญ่" };

export const sizeOf = (text: string): Size | null => SIZES.find((s) => s === text.toLowerCase() || THAI_SIZE[s] === text) ?? null;

export const sizeIn = (size: Size, lang: Lang) => (lang === "th" ? THAI_SIZE[size] : size);

export const GLOSSARY = `This brief names its lines and sizes in Thai. These terms use the English names: ${LABELS.filter((l) => THAI[l] !== l)
  .map((l) => `${l} = ${THAI[l]}`)
  .join(", ")}; ${SIZES.map((s) => `${s} = ${THAI_SIZE[s]}`).join(", ")}.`;

const HAS_THAI = /\p{Script=Thai}/u;
export const langOf = (text: string): Lang => (HAS_THAI.test(text) ? "th" : "en");
