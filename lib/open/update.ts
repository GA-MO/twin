import { z } from "zod";
import { VERSION } from "../version.ts";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

export const Next = z.object({ version: z.string().nullable(), changes: z.array(z.string()) });

export default defineOpen({
  schema: z.object({ version: z.string(), next: z.string().nullable(), changes: z.array(z.string()) }),
  everyMs: MINUTES,
  read() {
    const next = dataOf("update", Next);
    const isNew = next !== null && next.version !== null && next.version !== VERSION;
    return { version: VERSION, next: isNew ? next.version : null, changes: isNew ? next.changes : [] };
  },
});
