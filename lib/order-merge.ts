import { Arranged, arrangedOn, onto } from "./arranged.ts";
import { groupsOf, isHeading } from "../web/widgets/order.js";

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

const TOP = "";
function placesOf({ base, order, renamed }: Arranged) {
  const claimed = new Set(Object.values(renamed));
  const keyOf = (heading: string) => {
    const made = renamed[heading] ?? (claimed.has(heading) ? null : heading);
    return made !== null && base.includes(made) ? `made ${made}` : `own ${heading}`;
  };
  const shown = new Map<string, string>(), groupOf = new Map<string, string>();
  for (const { heading, ids } of groupsOf(order)) {
    const key = heading === null ? TOP : keyOf(heading);
    if (heading !== null) shown.set(key, heading);
    for (const id of ids) groupOf.set(id, key);
  }
  return { ids: order.filter((id) => !isHeading(id)), shown, groupOf };
}

export function bothOrdered(before: Arranged | undefined, newest: Arranged, older: Arranged): Arranged {
  const { base } = newest;
  const start: Arranged = before ? onto(base, before) : { base, order: base, renamed: {}, off: [] };
  const sides = each({ was: start, now: { ...newest, order: arrangedOn(base, newest) }, then: onto(base, older) }, placesOf);
  const groupOf = (id: string) => later(each(sides, (side) => side.groupOf.get(id) ?? TOP));
  const ids = sides.now.ids.map((id) => ({ id, group: groupOf(id) }));
  const order: string[] = [], renamed: Record<string, string> = {};
  for (const key of [TOP, ...together(each(sides, (side) => [...side.shown.keys()]))]) {
    const inside = ids.flatMap(({ id, group }) => (group === key ? [id] : []));
    const heading = key === TOP ? undefined : (later(each(sides, (side) => side.shown.get(key))) ?? (inside.length ? (sides.now.shown.get(key) ?? sides.then.shown.get(key)) : undefined));
    if (heading !== undefined && !order.includes(heading)) {
      order.push(heading);
      const made = key.replace(/^made /, "");
      if (key.startsWith("made ") && made !== heading) renamed[heading] = made;
    }
    const placed = each(sides, (side) => side.ids.filter((id) => inside.includes(id)));
    order.push(...(placed.now.join("\n") === placed.was.join("\n") ? placed.then : placed.now));
  }
  const isOff = (id: string) => later(each({ was: start, now: newest, then: older }, (side) => side.off.includes(id)));
  return { ...newest, order, renamed, off: together({ was: start.off, now: newest.off, then: older.off }).filter(isOff) };
}
