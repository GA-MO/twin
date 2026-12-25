import { z } from "zod";
import { Arranged } from "./arranged.ts";
import { Kept } from "./store.ts";
import { ARRANGED, sizeProblem } from "./store-value.ts";

type Json = z.core.util.JSONType;
type Maybe = Json | undefined;
type Three<T> = { was: T; now: T; then: T };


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

function bothNamed({ was, now, then }: Three<Map<string, Json>>): [string, Json][] {
  const orderIn = (side: Map<string, Json>, other: Map<string, Json>) => [...side.keys()].filter((name) => other.has(name));
  const isMoved = !isSame(orderIn(now, was), orderIn(was, now));
  const [frame, other] = isMoved ? [now, then] : [then, now];
  const names = [...frame.keys()];
  const added = (name = "") => !isMoved && frame.has(name) && !other.has(name);
  [...other.keys()].forEach((name, i, all) => {
    if (names.includes(name)) return;
    const before = all[i - 1];
    let to = before === undefined ? 0 : names.indexOf(before) + 1;
    while (to < names.length && added(names[to])) to++;
    names.splice(to, 0, name);
  });
  return names.flatMap((name) => {
    const value = both({ was: was.get(name), now: now.get(name), then: then.get(name) });
    return value === undefined ? [] : [[name, value] as [string, Json]];
  });
}

function bothLists({ was, now, then }: { was: Json[] | null; now: Json[]; then: Json[] }): Json[] {
  const sides = { was: named(was ?? []), now: named(now), then: named(then) };
  if (sides.was && sides.now && sides.then) return bothNamed({ was: sides.was, now: sides.now, then: sides.then }).map(([, value]) => value);
  return was && startsWith(now, was) && startsWith(then, was) ? [...then, ...now.slice(was.length)] : now;
}

const mapOf = (value: Maybe) => new Map(isMap(value) ? Object.entries(value) : []);
function both({ was, now, then }: Three<Maybe>): Maybe {
  if (isSame(then, was) || isSame(now, then)) return now;
  if (isSame(now, was) || now === undefined) return then;
  if (isMap(now) && isMap(then)) return Object.fromEntries(bothNamed({ was: mapOf(was), now: mapOf(now), then: mapOf(then) }));
  if (Array.isArray(now) && Array.isArray(then)) return bothLists({ was: Array.isArray(was) ? was : null, now, then });
  return now;
}

function bothArranged({ was, now, then }: Three<Maybe>): Maybe {
  const sides = { now: Arranged.safeParse(now).data, then: Arranged.safeParse(then).data };
  if (!sides.now || !sides.then || !isSame(sides.now.base, sides.then.base)) return now;
  const before = Arranged.safeParse(was).data;
  const start = before && isSame(before.base, sides.now.base) ? before : { order: sides.now.base, renamed: {}, off: [] };
  const isMoved = !isSame([sides.now.order, sides.now.renamed], [start.order, start.renamed]);
  const placed = isMoved ? now : then;
  return isMap(placed) ? { ...placed, off: bothLists({ was: start.off, now: sides.now.off, then: sides.then.off }) } : now;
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
    return keptIn(text)?.value ?? z.json().safeParse(JSON.parse(text ?? "")).data;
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
  const value = (key === ARRANGED ? bothArranged : both)({ was: valueIn(was), now: now.value, then: then.value });
  return value === undefined || isSame(value, now.value) || sizeProblem(key, JSON.stringify(value)) ? text : JSON.stringify({ ...now, value });
}
