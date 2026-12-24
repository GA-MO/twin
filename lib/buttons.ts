import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tr } from "./lang.ts";
import { PROFILE_DIR } from "./profile.ts";

export const BUTTONS_FILE = join(PROFILE_DIR, "buttons.json");
const NAMES = { project: ["project"], note: ["note", "title", "project", "kind"], job: ["job", "title", "project", "state"] } as const;
const PLACE = /\{([^{}]*)\}/g;

export const Button = z
  .strictObject({ on: z.enum(["project", "note", "job"]), label: z.string().trim().min(1).max(40), say: z.string().trim().min(1).max(4_000), only: z.array(z.string().min(1)).min(1).optional() })
  .superRefine((b, ctx) => {
    const known: readonly string[] = NAMES[b.on];
    for (const [, name = ""] of b.say.matchAll(PLACE)) if (!known.includes(name)) ctx.addIssue({ code: "custom", path: ["say"], message: tr(`ไม่มี {${name}} ใน ${b.on} (มี: ${known.map((k) => `{${k}}`).join(", ")})`, `there is no {${name}} on ${b.on} (there are: ${known.map((k) => `{${k}}`).join(", ")})`) });
  });
export type OwnButton = z.infer<typeof Button>;

export function readButtons(): { buttons: OwnButton[]; bad: string[] } {
  if (!existsSync(BUTTONS_FILE)) return { buttons: [], bad: [] };
  const all = (() => {
    try {
      return z.array(z.unknown()).parse(JSON.parse(readFileSync(BUTTONS_FILE, "utf8")));
    } catch {
      return null;
    }
  })();
  if (!all) return { buttons: [], bad: [tr("ต้องเป็นรายการ JSON", "must be a JSON list")] };
  const buttons: OwnButton[] = [];
  const bad: string[] = [];
  for (const [i, raw] of all.entries()) {
    const b = Button.safeParse(raw);
    if (b.success) buttons.push(b.data);
    else bad.push(tr(`ปุ่มที่ ${i + 1}`, `button ${i + 1}`) + `: ${b.error.issues.map((e) => `${e.path.join(".")} ${e.message}`.trim()).join("; ")}`);
  }
  return { buttons, bad };
}
