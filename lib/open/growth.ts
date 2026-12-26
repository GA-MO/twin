import { z } from "zod";
import { growthData } from "../web/growth.ts";
import { defineOpen, SECONDS } from "./define.ts";

export const Lesson = z.object({ id: z.string(), title: z.string(), saidAt: z.array(z.number()), days: z.number(), isLearned: z.boolean() });
export type Lesson = z.infer<typeof Lesson>;

export default defineOpen({
  schema: z.object({ weeks: z.array(z.object({ from: z.string(), to: z.string(), jobs: z.number(), leftAlone: z.number() })), lessons: z.array(Lesson) }),
  everyMs: 15 * SECONDS,
  async read({ now }) {
    const { weeks, lessons } = await growthData(now);
    return {
      weeks: weeks.map((w) => ({ from: w.from, to: w.to, jobs: w.runs, leftAlone: w.right })),
      lessons: lessons.filter((l) => l.removedAt === null || l.events.some((e) => e.kind === "said")).map((l) => ({ id: l.id, title: l.habit, saidAt: l.events.flatMap((e) => (e.kind === "said" ? [e.at] : [])), days: l.days, isLearned: l.isLearned })),
    };
  },
});
