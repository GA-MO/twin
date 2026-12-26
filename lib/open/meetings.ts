import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, SECONDS } from "./define.ts";

export const Meeting = z.object({ title: z.string(), start: z.number(), end: z.number(), isAllDay: z.boolean(), calendar: z.string(), place: z.string(), link: z.string().nullable(), peopleCount: z.number() });
export type Meeting = z.infer<typeof Meeting>;
export const Meetings = z.array(Meeting);

export default defineOpen({ schema: Meetings, everyMs: 30 * SECONDS, read: ({ now }) => (dataOf("calendar", Meetings) ?? []).filter((m) => m.end > now.getTime()) });
