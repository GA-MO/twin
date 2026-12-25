import { z } from "zod";
import { ordered, renamedNow } from "../web/widgets/order.js";

export const Arranged = z.looseObject({ base: z.array(z.string()), order: z.array(z.string()), renamed: z.record(z.string(), z.string()).default({}), off: z.array(z.string()).default([]) });
export type Arranged = z.infer<typeof Arranged>;

export const arrangedOn = (layout: string[], saved: Arranged | undefined): string[] => ordered(layout, saved);

export function carried(layout: string[], before: string[], saved: Arranged): Arranged {
  if (ordered(layout, saved) !== layout) return saved;
  const order = ordered(layout, { ...saved, base: before });
  return order === layout ? saved : { ...saved, base: layout, order, renamed: renamedNow(saved.renamed, order, layout) };
}
