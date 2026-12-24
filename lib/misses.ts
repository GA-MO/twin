import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { redact } from "./transcript.ts";

export const MISSES_FILE = "misses.json";
export const MISS_DAYS = 14;
export const MISS_CHARS = 800;
export const CONTEXT_CHARS = 300;

export const Miss = z.object({
  key: z.string().min(1),
  kind: z.enum(["sent-back", "correction"]),
  at: z.iso.datetime(),
  project: z.string().nullable(),
  said: z.string().min(1),
  context: z.string(),
});
export type Miss = z.infer<typeof Miss>;

export const TAGS_FILE = "tags.jsonl";
export const Tag = z.object({ key: z.string(), at: z.iso.datetime(), project: z.string().nullable(), rule: z.string().nullable(), cause: z.string(), agentFault: z.boolean(), said: z.string().default("") });
export type Tag = z.infer<typeof Tag>;

export function readJsonl<T>(path: string, schema: z.ZodType<T>): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").flatMap((l) => {
    if (!l.trim()) return [];
    try {
      const r = schema.safeParse(JSON.parse(l));
      return r.success ? [r.data] : [];
    } catch {
      return [];
    }
  });
}

export function readMisses(path: string): Miss[] {
  try {
    const raw = z.array(z.unknown()).parse(JSON.parse(readFileSync(path, "utf8")));
    return raw.flatMap((m) => {
      const r = Miss.safeParse(m);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}

export const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const SAID_CHARS = 220;
const QUOTED = /"([^"\n]{10,})"|“([^”\n]{10,})”|(?<=^|[\s(])'([^'\n]{10,})'(?=$|[\s),.:])/g;

const CORRECTION_KEY = "correction/";
export const isFromChat = (t: Pick<Tag, "key">) => t.key.startsWith(CORRECTION_KEY);

export const firstQuote = (text: string): string | null => {
  const [m] = text.matchAll(QUOTED);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : null;
};

const OWNER_SAYS = /^(เจ้าของ|(the )?owner)\s*:\s*/i;

export function ownerWords({ kind, said }: Pick<Miss, "kind" | "said">, agent: string): string {
  const text = redact(said.replace(/\[Attached [^\]]*\]/g, "")).trim();
  const quotes = kind === "sent-back" ? [...text.matchAll(QUOTED)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").trim()) : [];
  if (quotes.length) return clip(quotes.join(" · "), SAID_CHARS);
  const isAgentTalking = kind === "sent-back" && text.toLowerCase().startsWith(`${agent.toLowerCase()} `);
  return isAgentTalking ? "" : clip(text.replace(OWNER_SAYS, ""), SAID_CHARS);
}
