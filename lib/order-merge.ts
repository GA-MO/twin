import { Arranged, arrangedOn, onto } from "./arranged.ts";
import { groupsOf, isHeading } from "../web/widgets/order.js";
import type { Json, Times } from "./store-parts.ts";

export type Three<T> = { was: T; now: T; then: T };

const later = <T>({ was, now, then }: Three<T>): T => (now === was ? then : now);
const each = <T, U>({ was, now, then }: Three<T>, of: (side: T) => U): Three<U> => ({ was: of(was), now: of(now), then: of(then) });

export function together({ was, now, then }: Three<string[]>): string[] {
  const orderIn = (side: string[], other: string[]) => side.filter((name) => other.includes(name)).join("\n");
  const isMoved = orderIn(now, was) !== orderIn(was, now);
  const [frame, other] = isMoved ? [now, then] : [then, now];
  const names = [...frame];
  const added = (name = "") => !isMoved && frame.includes(name) && !other.includes(name);
  other.forEach((name, i) => {
    if (names.includes(name)) return;
    const before = other[i - 1];
    let to = before === undefined ? 0 : names.indexOf(before) + 1;
    while (to < names.length && added(names[to])) to++;
    names.splice(to, 0, name);
  });
  return names;
}

const TOP = "", MADE = /^made /;
type Groups = ReturnType<typeof groupsOf>;
const idsUnder = (groups: Groups, name: string) => groups.find((g) => g.heading === name)?.ids ?? [];
const between = (names: string[], from: string | undefined, to: string | undefined) => names.slice(from === undefined ? 0 : names.indexOf(from) + 1, to === undefined ? names.length : names.indexOf(to));

export function renamesIn(before: string[], after: string[]): Map<string, string> {
  const [old, now] = [groupsOf(before), groupsOf(after)];
  const [oldNames, nowNames] = [old, now].map((groups) => groups.flatMap((g) => g.heading ?? []));
  if (!oldNames || !nowNames) return new Map();
  const isStill = (name: string) => oldNames.includes(name) && nowNames.includes(name);
  return new Map(oldNames.flatMap((name, i) => {
    if (isStill(name)) return [];
    const [from, to] = [oldNames.slice(0, i).findLast(isStill), oldNames.slice(i + 1).find(isStill)];
    const [fresh, ...others] = between(nowNames, from, to);
    if (fresh === undefined || others.length || between(oldNames, from, to).length > 1) return [];
    const [was, is] = [idsUnder(old, name), idsUnder(now, fresh)];
    return (was.length ? was.filter((id) => is.includes(id)).length * 2 > was.length : !is.length) ? [[fresh, name]] : [];
  }));
}

function placesOf({ base, order, renamed }: Arranged, before: string[]) {
  const renames = new Map([...renamesIn(before, order)].filter(([, old]) => !base.includes(old)));
  const claimed = new Set(Object.values(renamed));
  const keyOf = (heading: string) => {
    const made = renamed[heading] ?? (claimed.has(heading) ? null : heading);
    return made !== null && base.includes(made) ? `made ${made}` : `own ${renames.get(heading) ?? heading}`;
  };
  const shown = new Map<string, string>(), groupOf = new Map<string, string>();
  for (const { heading, ids } of groupsOf(order)) {
    const key = heading === null ? TOP : keyOf(heading);
    if (heading !== null) shown.set(key, heading);
    for (const id of ids) groupOf.set(id, key);
  }
  return { ids: order.filter((id) => !isHeading(id)), shown, groupOf };
}

const startOf = (base: string[], before: Arranged | undefined): Arranged => (before ? onto(base, before) : { base, order: base, renamed: {}, off: [] });
const groupKey = (id: string) => `in ${id}`, offKey = (id: string) => `off ${id}`;

export function placesIn(before: Arranged | undefined, now: Arranged): { was: Json; now: Json } {
  const start = startOf(now.base, before);
  const [was, is] = [start, now].map((side) => {
    const { ids, groupOf } = placesOf(side, start.order);
    return Object.fromEntries(ids.flatMap((id): [string, Json][] => [[groupKey(id), groupOf.get(id) ?? TOP], [offKey(id), side.off.includes(id)]]));
  });
  return { was: was ?? {}, now: is ?? {} };
}

function lastOf<T>({ was, now, then }: Three<T>, when: Three<Times>, name: string): T {
  const at = each(when, (times) => times[name] ?? 0);
  if (then === was && at.then <= at.was) return now;
  if (now === was && at.now <= at.was) return then;
  return at.now > 0 && at.then > at.now ? then : now;
}

export function bothOrdered(before: Arranged | undefined, newest: Arranged, older: Arranged, when: Three<Times> = { was: {}, now: {}, then: {} }): Arranged {
  const { base } = newest;
  const start = startOf(base, before);
  const sides = each({ was: start, now: { ...newest, order: arrangedOn(base, newest) }, then: onto(base, older) }, (side) => placesOf(side, start.order));
  const timeOf = (id: string) => when.then[groupKey(id)] ?? 0;
  const isNamedHere = (key: string) => sides.was.shown.has(key) && !sides.then.shown.has(key) && sides.now.shown.get(key) !== sides.was.shown.get(key);
  const keysBefore = [TOP, ...sides.was.shown.keys()];
  const fellWith = (key: string) => {
    const above = keysBefore.slice(0, keysBefore.indexOf(key)).findLast((name) => name === TOP || sides.then.shown.has(name));
    const fallen = sides.was.ids.filter((id) => sides.was.groupOf.get(id) === key && sides.then.groupOf.get(id) === above);
    const at = Math.max(...fallen.map(timeOf));
    return fallen.filter((id) => timeOf(id) === at);
  };
  const ids = sides.now.ids.map((id) => {
    const groups = each(sides, (side) => side.groupOf.get(id) ?? TOP);
    return { id, group: isNamedHere(groups.now) && fellWith(groups.now).includes(id) ? groups.now : lastOf(groups, when, groupKey(id)) };
  });
  const isUsed = (key: string) => ids.some(({ group }) => group === key);
  const shown = new Map<string, string>();
  for (const key of together(each(sides, (side) => [...side.shown.keys()]))) {
    const names = each(sides, (side) => side.shown.get(key));
    const name = later(names) ?? (isUsed(key) ? (names.now ?? names.then) : undefined);
    if (name !== undefined) shown.set(key, name);
  }
  const firstOf = (key: string) => [...shown].find(([, name]) => name === shown.get(key))?.[0] ?? key;
  const order: string[] = [], renamed: Record<string, string> = {};
  for (const key of [TOP, ...shown.keys()].filter((key) => firstOf(key) === key)) {
    const heading = shown.get(key), made = key.replace(MADE, "");
    if (heading !== undefined) order.push(heading);
    if (heading !== undefined && made !== key && made !== heading) renamed[heading] = made;
    const inside = new Set(ids.flatMap(({ id, group }) => (firstOf(group) === key ? [id] : [])));
    const placed = each(sides, (side) => side.ids.filter((id) => inside.has(id)));
    order.push(...(placed.now.join("\n") === placed.was.join("\n") ? placed.then : placed.now));
  }
  const isOff = (id: string) => lastOf(each({ was: start, now: newest, then: older }, (side) => side.off.includes(id)), when, offKey(id));
  return { ...newest, order, renamed, off: together({ was: start.off, now: newest.off, then: older.off }).filter(isOff) };
}
