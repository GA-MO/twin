import { z } from "zod";
import { Arranged } from "./arranged.ts";
import { bothOrdered, together, type Three } from "./order-merge.ts";
import { Kept } from "./store.ts";
import { isMap, type Json, latest, type Maybe, named, type Times } from "./store-parts.ts";
import { ARRANGED, sizeProblem } from "./store-value.ts";

const isSame = (a: unknown, b: unknown) => Bun.deepEquals(a, b);
const startsWith = (list: Json[], start: Json[]) => start.every((item, i) => isSame(item, list[i]));

type Sides<T> = { now: T; then: T };
type Near = Sides<Set<string>>;
const turned = <T>({ now, then }: Sides<T>): Sides<T> => ({ now: then, then: now });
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

function bothNamed({ was, now, then }: Three<Map<string, Json>>, near: Near, isList: boolean, when?: Sides<Times>): [string, Json][] {
  const kept: [string, Json][] = [];
  for (const name of together({ was: [...was.keys()], now: [...now.keys()], then: [...then.keys()] })) {
    const sides = { now: now.get(name), then: then.get(name) };
    const isThenLater = (when?.then[name] ?? 0) > (when?.now[name] ?? Infinity);
    const later = isThenLater ? turned(sides) : sides;
    const value = isList && !was.has(name) && later.now !== undefined ? later.now : both({ was: was.get(name), ...later }, isThenLater ? turned(near) : near);
    if (value !== undefined) kept.push([name, value]);
  }
  return kept;
}

function bothLists({ was, now, then }: Three<Json[]>, near: Near, when?: Sides<Times>): Json[] {
  const all = [was, now, then];
  const [before, newest, older] = all.map((side) => named(side));
  const isSet = before && newest && older;
  const isText = all.flat().every((item) => typeof item === "string");
  const staysPut = (side: Json[]) => !isSet || was.every((item, i) => [-1, i].includes(side.indexOf(item)));
  if (was.length && all.every((side) => side.length === was.length) && (isText || !isSet) && staysPut(now) && staysPut(then)) return now.flatMap((item, i) => (isSame(item, was[i]) ? then.slice(i, i + 1) : [item]));
  if (isSet) return bothNamed({ was: before, now: newest, then: older }, near, true, when).map(([, value]) => value);
  return was.length && startsWith(now, was) && startsWith(then, was) ? [...then, ...now.slice(was.length)] : now;
}

const mapOf = (value: Maybe) => new Map(isMap(value) ? Object.entries(value) : []);
function both({ was, now, then }: Three<Maybe>, near: Near, when?: Sides<Times>): Maybe {
  if (isSame(then, was) || isSame(now, then)) return now;
  if (isSame(now, was)) return then;
  if (isMap(now) && isMap(then)) {
    const days = daysIn({ was, now, then }, near);
    return days === "different" ? now : Object.fromEntries(bothNamed({ was: mapOf(days === "same" ? undefined : was), now: mapOf(now), then: mapOf(then) }, near, false, when));
  }
  if (Array.isArray(now) && Array.isArray(then)) return bothLists({ was: Array.isArray(was) ? was : [], now, then }, near, when);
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
  const value = key === ARRANGED ? bothArranged(sides) : both(sides, near, { now: now.when ?? {}, then: then.when ?? {} });
  return value === undefined || isSame(value, now.value) || sizeProblem(key, JSON.stringify(value)) ? text : JSON.stringify({ ...now, value, ...(now.when || then.when ? { when: latest(now.when ?? {}, then.when ?? {}) } : {}) });
}
