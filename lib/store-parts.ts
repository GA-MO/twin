import { z } from "zod";

export type Json = z.core.util.JSONType;
export type Maybe = Json | undefined;
export type Times = Record<string, number>;

const REMEMBERED_MS = 30 * 86_400_000;
const REMEMBERED = 600;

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

const WITHIN = "\n";
const NOTHING = new Map<string, Json>();

const changed = (old: Map<string, Json>, now: Map<string, Json>) => [...new Set([...old.keys(), ...now.keys()])].filter((name) => !Bun.deepEquals(old.get(name), now.get(name)));
const changedDeep = (old: Map<string, Json>, now: Map<string, Json>) =>
  changed(old, now).flatMap((name) => {
    const [was, is] = [old.get(name), now.get(name)];
    return isMap(was) && isMap(is) ? [name, ...changed(new Map(Object.entries(was)), new Map(Object.entries(is))).map((field) => name + WITHIN + field)] : [name];
  });

export function whenChanged(was: Maybe, now: Json, before: Times, at: number): Times {
  const kept = Object.entries(before).filter(([, time]) => at - time < REMEMBERED_MS);
  const [old, parts] = [partsOf(was) ?? NOTHING, partsOf(now)];
  if (!parts) return Object.fromEntries(kept);
  const isWhole = (name: string) => !name.includes(WITHIN) || old.has(name) || parts.has(name);
  const isStill = (name: string) => old.has(name) && parts.has(name);
  const still = kept.filter(([name]) => isWhole(name) || isStill(name.slice(0, name.lastIndexOf(WITHIN))));
  return newest({ ...Object.fromEntries(still), ...Object.fromEntries(changedDeep(old, parts).map((name) => [name, at])) });
}

export const timesOf = (times: Times, name: string): Times => Object.fromEntries(Object.entries(times).flatMap(([key, at]) => (key === name ? [["", at]] : key.startsWith(name + WITHIN) ? [[key.slice(name.length + WITHIN.length), at]] : [])));
export const isNewer = (times: Times, was: Times): boolean => Object.entries(times).some(([name, at]) => at > (was[name] ?? 0));
export const latest = (a: Times, b: Times): Times => newest({ ...a, ...Object.fromEntries(Object.entries(b).filter(([name, at]) => at > (a[name] ?? 0))) });
