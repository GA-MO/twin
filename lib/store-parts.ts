import { z } from "zod";

export type Json = z.core.util.JSONType;
export type Maybe = Json | undefined;
export type Times = Record<string, number>;

const REMEMBERED_MS = 30 * 86_400_000;
const REMEMBERED = 200;

export const isMap = (value: Maybe): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);

const idOf = (item: Json): string | null => {
  const id = isMap(item) && Object.hasOwn(item, "id") ? item.id : null;
  return typeof id === "string" || typeof id === "number" ? `id ${id}` : null;
};

export function named(list: Json[], nameOf = (item: Json) => (typeof item === "string" ? item : idOf(item))): Map<string, Json> | null {
  const items = list.flatMap((item) => {
    const name = nameOf(item);
    return name === null ? [] : [[name, item] as const];
  });
  const byName = new Map(items);
  return byName.size === list.length ? byName : null;
}

const partsOf = (value: Maybe) => (Array.isArray(value) ? named(value, idOf) : isMap(value) ? new Map(Object.entries(value)) : null);

const newest = (times: Times): Times => Object.fromEntries(Object.entries(times).sort(([a, at], [b, bt]) => bt - at || (a < b ? -1 : 1)).slice(0, REMEMBERED));

export function whenChanged(was: Maybe, now: Json, before: Times, at: number): Times {
  const [old, parts] = [partsOf(was), partsOf(now)];
  if (!old || !parts) return {};
  const kept = Object.entries(before).filter(([, time]) => at - time < REMEMBERED_MS);
  const changed = [...new Set([...old.keys(), ...parts.keys()])].filter((name) => !Bun.deepEquals(old.get(name), parts.get(name)));
  return newest({ ...Object.fromEntries(kept), ...Object.fromEntries(changed.map((name) => [name, at])) });
}

export const latest = (a: Times, b: Times): Times => newest({ ...a, ...Object.fromEntries(Object.entries(b).filter(([name, at]) => at > (a[name] ?? 0))) });
