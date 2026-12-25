import { z } from "zod";
import { Arranged } from "./arranged.ts";
import { bothOrdered, together, type Three } from "./order-merge.ts";
import { Kept } from "./store.ts";
import { ARRANGED, sizeProblem } from "./store-value.ts";

type Json = z.core.util.JSONType;
type Maybe = Json | undefined;

const isSame = (a: unknown, b: unknown) => Bun.deepEquals(a, b);
const isMap = (value: Maybe): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);
const startsWith = (list: Json[], start: Json[]) => start.every((item, i) => isSame(item, list[i]));

function nameOf(item: Json): string | null {
  if (typeof item === "string") return item;
  const id = isMap(item) && Object.hasOwn(item, "id") ? item.id : null;
  return typeof id === "string" || typeof id === "number" ? `id ${id}` : null;
}

function named(list: Json[]): Map<string, Json> | null {
  const items = list.flatMap((item) => {
    const name = nameOf(item);
    return name === null ? [] : [[name, item] as const];
  });
  const byName = new Map(items);
  return byName.size === list.length ? byName : null;
}

type Near = { now: Set<string>; then: Set<string> };
const DAY_MS = 86_400_000;
const daysNear = (at: number) => new Set([-1, 0, 1].flatMap((n) => {
  const day = new Date(at + n * DAY_MS).toISOString().slice(0, 10);
  return [day, day.slice(0, 7)];
}));
const isDay = (value: Maybe): value is string => typeof value === "string" && /^\d{4}-\d{2}(?:-\d{2})?$/.test(value);

function daysIn({ was, now, then }: { was: Maybe; now: Record<string, Json>; then: Record<string, Json> }, near: Near): "none" | "same" | "different" {
  if (Object.hasOwn(now, "id")) return "none";
  const found = Object.entries(now).flatMap(([key, day]) => {
    const [other, before] = [then, isMap(was) ? was : {}].map((side) => (Object.hasOwn(side, key) ? side[key] : undefined));
    if (!isDay(day) || !isDay(other) || (before !== undefined && !isDay(before)) || (day === before && other === before)) return [];
    const isOfItsTime = (day === before || near.now.has(day)) && (other === before || near.then.has(other));
    return isOfItsTime ? [day === other ? "same" as const : "different" as const] : [];
  });
  return found.includes("different") ? "different" : (found[0] ?? "none");
}

function bothNamed({ was, now, then }: Three<Map<string, Json>>, near: Near, isList: boolean): [string, Json][] {
  const kept: [string, Json][] = [];
  for (const name of together({ was: [...was.keys()], now: [...now.keys()], then: [...then.keys()] })) {
    const newest = now.get(name);
    const value = isList && !was.has(name) && newest !== undefined ? newest : both({ was: was.get(name), now: newest, then: then.get(name) }, near);
    if (value !== undefined) kept.push([name, value]);
  }
  return kept;
}

function bothLists({ was, now, then }: Three<Json[]>, near: Near): Json[] {
  const all = [was, now, then];
  const [before, newest, older] = all.map(named);
  const isSet = before && newest && older;
  const isText = all.flat().every((item) => typeof item === "string");
  const staysPut = (side: Json[]) => !isSet || was.every((item, i) => [-1, i].includes(side.indexOf(item)));
  if (was.length && all.every((side) => side.length === was.length) && (isText || !isSet) && staysPut(now) && staysPut(then)) return now.flatMap((item, i) => (isSame(item, was[i]) ? then.slice(i, i + 1) : [item]));
  if (isSet) return bothNamed({ was: before, now: newest, then: older }, near, true).map(([, value]) => value);
  return was.length && startsWith(now, was) && startsWith(then, was) ? [...then, ...now.slice(was.length)] : now;
}

const mapOf = (value: Maybe) => new Map(isMap(value) ? Object.entries(value) : []);
function both({ was, now, then }: Three<Maybe>, near: Near): Maybe {
  if (isSame(then, was) || isSame(now, then)) return now;
  if (isSame(now, was)) return then;
  if (isMap(now) && isMap(then)) {
    const days = daysIn({ was, now, then }, near);
    return days === "different" ? now : Object.fromEntries(bothNamed({ was: mapOf(days === "same" ? undefined : was), now: mapOf(now), then: mapOf(then) }, near, false));
  }
  if (Array.isArray(now) && Array.isArray(then)) return bothLists({ was: Array.isArray(was) ? was : [], now, then }, near);
  return now;
}

function bothArranged({ was, now, then }: Three<Maybe>): Maybe {
  const [before, newest, older] = [was, now, then].map((side) => Arranged.safeParse(side).data);
  return newest && older ? z.json().parse(bothOrdered(before, newest, older)) : now;
}

const keptIn = (text: string | null) => {
  try {
    return Kept.safeParse(JSON.parse(text ?? "")).data ?? null;
  } catch {
    return null;
  }
};
const valueIn = (text: string | null): Maybe => {
  try {
    const kept = keptIn(text);
    return kept ? kept.value : z.json().safeParse(JSON.parse(text ?? "")).data;
  } catch {
    return undefined;
  }
};

export function bothKept(key: string, was: string | null, ours: string, theirs: string): string | null {
  const [mine, other] = [keptIn(ours), keptIn(theirs)];
  if (!mine || !other) return null;
  const isMineNewer = mine.at === other.at ? ours > theirs : mine.at > other.at;
  const [now, then, text] = isMineNewer ? [mine, other, ours] : [other, mine, theirs];
  if (now.twin !== then.twin) return text;
  const near = { now: daysNear(now.at), then: daysNear(then.at) };
  const sides = { was: valueIn(was), now: now.value, then: then.value };
  const value = key === ARRANGED ? bothArranged(sides) : both(sides, near);
  return value === undefined || isSame(value, now.value) || sizeProblem(key, JSON.stringify(value)) ? text : JSON.stringify({ ...now, value });
}
