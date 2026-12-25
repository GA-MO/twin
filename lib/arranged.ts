import { z } from "zod";
import { isHeading, ordered, renamedNow } from "../web/widgets/order.js";

export const Arranged = z.looseObject({ base: z.array(z.string()), order: z.array(z.string()), renamed: z.record(z.string(), z.string()).default({}), off: z.array(z.string()).default([]) });
export type Arranged = z.infer<typeof Arranged>;

export const arrangedOn = (layout: string[], saved: Arranged | undefined): string[] => ordered(layout, saved);

export function onto(layout: string[], saved: Arranged, base = saved.base): Arranged {
  const order = ordered(layout, { ...saved, base });
  return { ...saved, base: layout, order, renamed: renamedNow(saved.renamed, order, layout) };
}

const fits = (layout: string[], saved: Arranged, base: string[]) => ordered(layout, { ...saved, base }) !== layout;

export function carried(layout: string[], before: string[], saved: Arranged): Arranged {
  return fits(layout, saved, saved.base) || !fits(layout, saved, before) ? saved : onto(layout, saved, before);
}

export function carriedLast(layout: string[], before: string[], saved: Arranged): Arranged {
  if (fits(layout, saved, saved.base)) return saved;
  return onto(layout, saved, fits(layout, saved, before) ? before : layout.filter((id) => isHeading(id) || before.includes(id)));
}
