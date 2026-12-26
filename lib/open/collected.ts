import { existsSync, statSync } from "node:fs";
import type { z } from "zod";
import { type Fragment, fragmentFile, readFragments } from "../collector.ts";

const kept = new Map<string, { stamp: number; fragment: Fragment | null }>();

export function collected(name: string): Fragment | null {
  const file = fragmentFile(name);
  if (!existsSync(file)) return null;
  const stamp = statSync(file).mtimeMs;
  const known = kept.get(name);
  if (known?.stamp === stamp) return known.fragment;
  const fragment = readFragments([name])[0] ?? null;
  kept.set(name, { stamp, fragment });
  return fragment;
}

export function dataOf<T>(name: string, shape: z.ZodType<T>): T | null {
  const fragment = collected(name);
  return fragment && fragment.status !== "off" ? (shape.safeParse(fragment.data).data ?? null) : null;
}
