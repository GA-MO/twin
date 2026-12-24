import { HEADINGS } from "../identity.ts";
import { renderMode } from "../mode.ts";
import { redact } from "../transcript.ts";
import { toHtml } from "./markdown.ts";
import type { SelfPart } from "./types.ts";

const RENDERED = new Map<string, string>(Object.values(HEADINGS).flatMap((h) => [[h.redLines, "Never"], [h.autonomy, "What it may do"], [h.rules, "Rules learned from you"]]));
const WRAPPER = /<\/?EXTREMELY_IMPORTANT>/g;

export function partsOf(mode: string): SelfPart[] {
  const [head = "", ...rest] = redact(mode).replace(WRAPPER, "").split(/\n(?=## )/);
  const about = head.replace(/^[\s\S]*?\n# .*\n/, "").trim();
  const parts = rest.map((part) => {
    const end = part.indexOf("\n");
    const title = (end < 0 ? part : part.slice(0, end)).slice(3).split(" (")[0]!.trim();
    return { title: RENDERED.get(title) ?? title, html: toHtml(end < 0 ? "" : part.slice(end).trim()) };
  });
  const seen = new Map<string, number>();
  return (about ? [{ title: "You", html: toHtml(about) }, ...parts] : parts).map((part) => {
    const n = (seen.get(part.title) ?? 0) + 1;
    seen.set(part.title, n);
    return n === 1 ? part : { ...part, title: `${part.title} ${n}` };
  });
}

export const selfParts = (): SelfPart[] => partsOf(renderMode() ?? "");
