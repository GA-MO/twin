import { z } from "zod";
import { ACTIONS } from "../decisions.ts";
import { decidedData } from "../web/decided.ts";
import { defineOpen, SECONDS } from "./define.ts";

export default defineOpen({
  schema: z.array(z.object({ id: z.string(), at: z.number(), kind: z.enum(ACTIONS), project: z.string().nullable(), job: z.string().nullable(), title: z.string(), wasChanged: z.boolean() })),
  everyMs: 15 * SECONDS,
  read: ({ now }) => decidedData(now).map((d) => ({ id: d.id, at: d.at, kind: d.action, project: d.project, job: d.run, title: d.title, wasChanged: d.changed !== null })),
});
