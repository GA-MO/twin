import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

export const Inbox = z.array(z.object({ id: z.string(), title: z.string(), text: z.string(), at: z.number().nullable(), isTaken: z.boolean() }));

export default defineOpen({ schema: Inbox, everyMs: MINUTES, read: () => dataOf("inbox", Inbox) ?? [] });
