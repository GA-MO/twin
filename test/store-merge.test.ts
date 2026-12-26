import { expect, test } from "bun:test";
import { Arranged } from "../lib/arranged.ts";
import { bothKept } from "../lib/store-merge.ts";
import { bothOrdered, placesIn } from "../lib/order-merge.ts";
import { type Json, type Times, whenChanged } from "../lib/store-parts.ts";

const kept = (value: unknown, at = 1) => JSON.stringify({ twin: 1, at, value });
const merged = (key: string, was: unknown, now: unknown, then: unknown): unknown => {
  const [start, newer, older] = [was === undefined ? null : kept(was), kept(now, 3), kept(then, 2)];
  const [here, there] = [bothKept(key, start, newer, older), bothKept(key, start, older, newer)];
  expect(here).toBe(there);
  return JSON.parse(here ?? "null").value;
};
const both = (was: unknown, now: unknown, then: unknown) => merged("bills", was, now, then);

test("one thing changed on two computers keeps both changes, and the later one where both changed the same part", () => {
  const bill = { name: "Paper", amount: 640, paid: null };
  expect(both(bill, { ...bill, paid: "2026-12-26" }, { ...bill, amount: 655 })).toEqual({ name: "Paper", amount: 655, paid: "2026-12-26" });
  expect(both(bill, { ...bill, amount: 655 }, { ...bill, amount: 700 })).toEqual({ ...bill, amount: 655 });
  expect(both({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2, c: 3 })).toEqual({ a: 1, c: 3 });
  expect(both({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 5 })).toEqual({ a: 1 });
  expect(both({ a: 1, b: 2 }, { a: 1, b: 5 }, { a: 1 })).toEqual({ a: 1, b: 5 });
  expect(both({ a: { x: 1, y: 1 } }, { a: { x: 2, y: 1 } }, { a: { x: 1, y: 2 } })).toEqual({ a: { x: 2, y: 2 } });
  expect(both(undefined, { b: 2 }, { a: 1 })).toEqual({ a: 1, b: 2 });
  expect(both(4, 5, 6)).toBe(5);
  expect(both(true, null, false)).toBe(null);
  expect(both({ a: 1 }, 7, { a: 2 })).toBe(7);
});

test("a list on two computers loses nothing that was added, and nothing that was taken out comes back", () => {
  const [one, two, three, four] = [1, 2, 3, 4].map((id) => ({ id, day: "2027-01-0" + id }));
  expect(both([one, two], [one, two, three], [one, two, four])).toEqual([one, two, four, three]);
  expect(both([one, two], [two], [one, two, four])).toEqual([two, four]);
  expect(both([one, two], [one, two, three], [two])).toEqual([two, three]);
  expect(both([one, two], [{ ...one, isDone: true }, two], [{ ...one, day: "2027-02-01" }, two])).toEqual([{ id: 1, day: "2027-02-01", isDone: true }, two]);
  expect(both([one, two, three], [three, one, two], [one, two, three, four])).toEqual([three, four, one, two]);
  expect(both([one, two, three], [one, two, three, four], [three, one, two])).toEqual([three, four, one, two]);
  expect(both(["a", "b"], ["b"], ["a", "b", "c"])).toEqual(["b", "c"]);
  expect(both([one, two], [two], [{ ...one, day: "2027-02-01" }, two])).toEqual([two]);
  expect(both([one, two], [{ ...one, day: "2027-02-01" }, two], [two])).toEqual([{ id: 1, day: "2027-02-01" }, two]);
  expect(both(undefined, ["b"], ["a"])).toEqual(["a", "b"]);
});

test("the later change of each thing wins, not the computer that wrote last", () => {
  const start: Json = [{ id: "paper", amount: 960 }, { id: "fan", amount: 850 }, { id: "tent", amount: 900 }];
  const side = (steps: [number, Json][]) => steps.reduce<{ at: number; value: Json; when: Times }>((before, [at, value]) => ({ at, value, when: whenChanged(before.value, value, before.when, at) }), { at: 0, value: start, when: {} });
  const paper = (amount: number) => ({ id: "paper", amount }), fan = { id: "fan", amount: 850 }, tent = { id: "tent", amount: 900 };
  const together = (one: [number, Json][], other: [number, Json][]) => {
    const [a, b] = [side(one), side(other)].map((kept) => JSON.stringify({ twin: 1, ...kept }));
    const both = bothKept("bills", kept(start), a ?? "", b ?? "");
    expect(both).toBe(bothKept("bills", kept(start), b ?? "", a ?? ""));
    return JSON.parse(both ?? "null").value;
  };
  expect(together([[10, [fan, tent]], [30, [fan, { ...tent, paid: true }]]], [[20, [paper(1_020), fan, tent]]])).toEqual([paper(1_020), fan, { ...tent, paid: true }]);
  expect(together([[10, [paper(1_020), fan, tent]], [30, [paper(1_020), fan, { ...tent, paid: true }]]], [[20, [fan, tent]]])).toEqual([fan, { ...tent, paid: true }]);
  expect(together([[10, [paper(1_100), fan, tent]], [30, [paper(1_100), fan]]], [[20, [paper(1_200), fan, tent]]])).toEqual([paper(1_200), fan]);
  expect(whenChanged({ a: 1, b: 2 }, { a: 1, b: 3, c: 1 }, { a: 5, gone: 6 }, 40 * 86_400_000)).toEqual({ b: 40 * 86_400_000, c: 40 * 86_400_000 });
  expect(whenChanged(["x"], ["x", "y"], {}, 9)).toEqual({});
  expect(whenChanged(undefined, { a: 1 }, {}, 9)).toEqual({ a: 9 });
  expect(whenChanged([{ id: 1, a: 1 }], [{ id: 1, a: 2 }, 5], { "id 1": 3 }, 9)).toEqual({ "id 1": 3 });

  expect(together([[10, [fan, tent]], [50, [paper(960), fan, tent]]], [[20, [fan, tent]]])).toEqual([paper(960), fan, tent]);
  expect(together([[10, [paper(1_000), fan, tent]], [50, [paper(960), fan, tent]]], [[20, [paper(1_020), fan, tent]]])).toEqual([paper(960), fan, tent]);
  expect(together([[10, [fan, tent]], [50, [paper(960), fan, tent]]], [[20, [paper(1_020), fan, tent]]])).toEqual([paper(1_020), fan, tent]);
  expect(together([[10, [paper(1_100), fan, tent]], [50, [{ ...paper(1_100), name: "A4" }, fan, tent]]], [[20, [paper(1_200), fan, tent]]])).toEqual([{ ...paper(1_200), name: "A4" }, fan, tent]);
});

test("three computers that put their changes together in any order get the same, with the later change of each thing", () => {
  const start = [{ id: "paper", amount: 960 }, { id: "fan", amount: 850 }], [paper, fan] = start, was = kept(start);
  const at = (value: Json, when: Times) => JSON.stringify({ twin: 1, at: Math.max(...Object.values(when)), value, when });
  const ticked = { ...fan, paid: true };
  const [a, b, c] = [at([ticked], { "id paper": 10, "id fan": 30 }), at([ticked], { "id paper": 20, "id fan": 30 }), at([{ ...paper, amount: 1_020 }, { ...fan }], { "id paper": 15 })];
  for (const [x, y, z] of [[a, b, c], [a, c, b], [b, c, a], [c, a, b]] as const) expect(JSON.parse(bothKept("bills", was, bothKept("bills", was, x, y) ?? "", z) ?? "").value).toEqual([ticked]);
});

const dated = (was: unknown, now: [unknown, string], then: [unknown, string]) => {
  const side = ([value, at]: [unknown, string]) => kept(value, Date.parse(at));
  return JSON.parse(bothKept("water", was === undefined ? null : kept(was), side(now), side(then)) ?? "null").value;
};

test("what starts again each day never takes a part of yesterday", () => {
  const today = "2026-12-26T08:00:00Z", late = "2026-12-25T16:50:00Z";
  expect(dated({ day: "2026-12-25", cups: 3 }, [{ day: "2026-12-26", cups: 3 }, today], [{ day: "2026-12-25", cups: 4 }, late])).toEqual({ day: "2026-12-26", cups: 3 });
  expect(dated({ day: "2026-12-25", done: ["stretch"] }, [{ day: "2026-12-26", done: [] }, today], [{ day: "2026-12-25", done: ["stretch", "pills"] }, late])).toEqual({ day: "2026-12-26", done: [] });
  expect(dated({ day: "2026-12-24", done: ["pills", "stretch"] }, [{ day: "2026-12-26", done: ["pills"] }, today], [{ day: "2026-12-26", done: ["walk"] }, "2026-12-26T07:00:00Z"])).toEqual({ day: "2026-12-26", done: ["walk", "pills"] });
  expect(dated(undefined, [{ day: "2026-12-26", done: [] }, today], [{ day: "2026-12-25", done: ["pills"] }, late])).toEqual({ day: "2026-12-26", done: [] });
  expect(dated({ month: "2026-11", spent: 90 }, [{ month: "2026-12", spent: 5 }, "2026-12-01T09:00:00Z"], [{ month: "2026-11", spent: 120 }, "2026-11-30T12:00:00Z"])).toEqual({ month: "2026-12", spent: 5 });
  const bill = { name: "Paper", amount: 640, due: "2026-12-28", paid: null };
  expect(dated(bill, [{ ...bill, due: "2027-01-15" }, today], [{ ...bill, paid: "2026-12-25" }, late])).toEqual({ ...bill, due: "2027-01-15", paid: "2026-12-25" });
  expect(dated([{ id: "a", ...bill }], [[{ id: "a", ...bill, due: "2026-12-26" }], today], [[{ id: "a", ...bill, amount: 655 }], late])).toEqual([{ id: "a", ...bill, due: "2026-12-26", amount: 655 }]);
});

test("places in a list that keeps its length stay places", () => {
  expect(both(["09:00", "17:00"], ["09:00", "18:00"], ["08:00", "17:00"])).toEqual(["08:00", "18:00"]);
  expect(both(["rice", "soup", "fish"], ["curry", "soup", "fish"], ["noodles", "soup", "eggs"])).toEqual(["curry", "soup", "eggs"]);
  expect(both([0, 0, 0], [0, 1, 0], [1, 0, 0])).toEqual([1, 1, 0]);
  expect(both(["x", "x", "off"], ["x", "x", "x"], ["off", "x", "off"])).toEqual(["off", "x", "x"]);
  expect(both(["a", "b", "c"], ["b", "c", "d"], ["a", "c", "e"])).toEqual(["c", "e", "d"]);
  expect(both([{ paid: 1 }, { paid: 2 }], [{ paid: 1 }, { paid: 3 }], [{ paid: 1, sold: true }, { paid: 2 }])).toEqual([{ paid: 1, sold: true }, { paid: 3 }]);
});

test("two things that were given the same id on two computers are never made into one", () => {
  const first = { id: 1, name: "Rent" };
  expect(both([first], [first, { id: 2, name: "Dentist", amount: 40 }], [first, { id: 2, name: "School", amount: 900, paid: "2026-12-20" }])).toEqual([first, { id: 2, name: "Dentist", amount: 40 }]);
  expect(merged("n", null, null, 5)).toBe(5);
});

test("a list whose things have no name keeps what both added at its end, and otherwise the later one", () => {
  expect(both([35], [35, 60], [35, 45])).toEqual([35, 45, 60]);
  expect(both([{ paid: 1 }], [{ paid: 1 }, { paid: 2 }], [{ paid: 1 }, { paid: 3 }])).toEqual([{ paid: 1 }, { paid: 3 }, { paid: 2 }]);
  expect(both([], [0, 1], [1, 0])).toEqual([0, 1]);
  expect(both(undefined, [0, 1], [1, 0])).toEqual([0, 1]);
  expect(both(["a", "a"], ["a"], ["a", "a", "b"])).toEqual(["a"]);
});

test("an arrangement keeps a group made on one computer and a widget taken off on the other", () => {
  const base = ["bills", "budget"], at = 1;
  const grouped = { base, order: ["# School", "bills", "budget"], renamed: {}, off: [], at };
  const less = { base, order: base, renamed: {}, off: ["budget"], at };
  for (const was of [undefined, { base, order: base, renamed: {}, off: [], at: 0 }])
    for (const [now, then] of [[less, grouped], [grouped, less]]) expect(merged("twin.order", was, now, then)).toMatchObject({ order: grouped.order, off: ["budget"] });
  const first = { base: ["bills"], order: ["# Work", "bills"], renamed: {}, off: [], at: 0 };
  const home = { base, order: ["# Work", "bills", "budget"], renamed: {}, off: ["budget"], at }, laptop = { ...home, order: ["# Work", "budget", "# Unpaid", "bills"], off: [] };
  for (const [now, then] of [[home, laptop], [laptop, home]]) expect(merged("twin.order", first, now, then)).toMatchObject({ order: laptop.order, off: ["budget"] });
  expect(merged("twin.order", undefined, { ...grouped, order: ["budget", "bills"] }, grouped)).toEqual({ ...grouped, order: ["# School", "budget", "bills"] });
  expect(merged("twin.order", undefined, { ...less, base: ["bills", "tax"], order: ["bills", "tax"], off: [] }, { ...grouped, off: ["budget"] })).toMatchObject({ base: ["bills", "tax"], order: ["# School", "bills", "tax"], off: ["budget"] });
  expect(merged("twin.order", undefined, { ...grouped, base: ["bills", "tax"], order: ["tax", "# Mine", "bills"] }, less)).toMatchObject({ order: ["tax", "# Mine", "bills"], off: ["budget"] });
  expect(merged("twin.order", undefined, "broken", grouped)).toBe("broken");
});

test("a widget moved on both computers stands where it was moved last, whichever computer arranged something else afterwards", () => {
  const base = ["bills", "budget"], at = (order: string[], off: string[] = []) => ({ base, order, renamed: {}, off });
  const start = at(["bills", "budget", "# Office", "# Later", "# Old"]);
  const side = (steps: [number, ReturnType<typeof at>][]) => {
    let kept = { twin: 1, at: 0, value: start, when: {} };
    for (const [time, value] of steps) {
      const places = placesIn(kept.value, value);
      kept = { twin: 1, at: time, value, when: whenChanged(places.was, places.now, kept.when, time) };
    }
    return JSON.stringify(kept);
  };
  const home = side([[10, at(["bills", "# Office", "budget", "# Later", "# Old"])], [30, at(["bills", "# Office", "budget", "# Later"], ["bills"])]]);
  const laptop = side([[20, at(["bills", "# Office", "# Later", "budget", "# Old"])]]);
  const both = bothKept("twin.order", kept(start), home, laptop);
  expect(both).toBe(bothKept("twin.order", kept(start), laptop, home));
  expect(JSON.parse(both ?? "").value).toMatchObject({ order: ["bills", "# Office", "# Later", "budget"], off: ["bills"] });
});

test("a group renamed here and dissolved there keeps its widgets, and a new group is not taken for a dissolved one", () => {
  const base = ["bills", "water", "plants", "mail"];
  const at = (...order: string[]) => ({ base, order, renamed: {}, off: [], at: 1 });
  const home = at("bills", "# Home", "water", "plants", "mail");
  const orderOf = (now: unknown, then: unknown) => Arranged.parse(merged("twin.order", home, now, then)).order;
  expect(orderOf(at("bills", "# House", "water", "plants", "mail"), at(...base))).toEqual(["bills", "# House", "water", "plants", "mail"]);
  const garden = at("bills", "water", "mail", "# Garden", "plants"), used = at("# Home", "water", "plants", "mail", "bills");
  expect(orderOf(used, garden)).toEqual(["water", "mail", "# Garden", "plants", "# Home", "bills"]);
  expect(orderOf(garden, used).toSorted()).toEqual(["# Garden", "# Home", "bills", "mail", "plants", "water"]);
  const office = ["mail", "bills", "menu"], none = { renamed: {}, off: [] };
  const of = (base: string[], ...order: string[]) => ({ ...none, base, order });
  const [start, renamed, dissolved] = [of(office, "# Money", "mail", "# Office", "bills", "menu"), of(office, "# Money", "mail", "# Work", "bills", "menu"), of(office, "# Money", "mail", "bills", "menu")];
  expect(bothOrdered(start, renamed, dissolved, { was: {}, now: {}, then: { "in bills": 20, "in menu": 25 } }).order).toEqual(["# Money", "mail", "bills", "# Work", "menu"]);
  const two = ["bills", "budget"], fresh = { ...of(two, "bills", "# Mine", "budget", "# Office"), off: ["bills"] };
  expect(bothOrdered(of(two, "bills", "budget", "# Office"), fresh, of(two, "bills", "# Office", "budget"), { was: {}, now: { "in budget": 10, "off bills": 30 }, then: { "in budget": 20 } }).order).toEqual(["bills", "# Mine", "# Office", "budget"]);
});

test("groups made, emptied, moved and renamed on two computers all stay, whichever pressed Done last", () => {
  const base = ["# Court", "hours", "dates", "# Office", "bills", "menu"];
  const at = (order: string[], more: { renamed?: Record<string, string>; off?: string[] } = {}) => ({ base, order, renamed: {}, off: [], at: 1, ...more });
  const start = at([...base, "# Empty"]);
  const ways = (one: unknown, other: unknown, was: unknown = start) => [merged("twin.order", was, one, other), merged("twin.order", was, other, one)];
  const ungrouped = at(base), made = at(["# Court", "hours", "dates", "# Office", "bills", "# Empty", "# New", "menu"]);
  for (const now of ways(made, ungrouped)) expect(now).toMatchObject({ order: ["# Court", "hours", "dates", "# Office", "bills", "# New", "menu"] });
  const other = at(["# Court", "hours", "# Mine", "dates", "# Office", "bills", "menu", "# Empty"]);
  const [first, second] = ways(made, other).map((now) => Arranged.parse(now).order);
  expect(first).toEqual(["# Court", "hours", "# Mine", "dates", "# Office", "bills", "# Empty", "# New", "menu"]);
  expect(second?.toSorted()).toEqual(first?.toSorted());
  const renamed = at(["# Law", "hours", "dates", "# Office", "bills", "menu", "# Empty"], { renamed: { "# Law": "# Court" } });
  const moved = at(["# Court", "hours", "dates", "bills", "# Office", "menu", "# Empty"], { off: ["menu"] });
  for (const now of ways(renamed, moved)) expect(now).toMatchObject({ order: ["# Law", "hours", "dates", "bills", "# Office", "menu", "# Empty"], renamed: { "# Law": "# Court" }, off: ["menu"] });
  const named = at([...base, "# Later"]), filled = at(["# Court", "hours", "dates", "# Office", "bills", "# Empty", "menu"]);
  for (const now of ways(named, filled)) expect(now).toMatchObject({ order: ["# Court", "hours", "dates", "# Office", "bills", "# Later", "menu"] });
  const used = at(["# Court", "hours", "dates", "# Office", "bills", "# Empty", "menu"]);
  for (const now of ways(used, ungrouped)) expect(now).toMatchObject({ order: used.order });
  for (const now of ways(at(start.order, { off: ["bills"] }), at(start.order, { off: ["hours"] }), at(start.order, { off: ["menu"] }))) expect(Arranged.parse(now).off.toSorted()).toEqual(["bills", "hours"]);
});

test("memory with no time on it is left to the ordinary merge, and what would be too big is not put together", () => {
  expect(bothKept("cups", null, "5", kept(7))).toBeNull();
  expect(bothKept("cups", null, "{", kept(7))).toBeNull();
  expect(JSON.parse(bothKept("bills", "[]", kept(["b"], 2), kept(["a"], 1)) ?? "")).toEqual({ twin: 1, at: 2, value: ["a", "b"] });
  const long = (name: string) => ({ [name]: "x".repeat(20_000) });
  expect(merged("notes", {}, long("now"), long("then"))).toEqual(long("now"));
  expect(bothKept("bills", null, JSON.stringify({ twin: 2, at: 2, value: { a: 1 } }), kept({ b: 1 }))).toBe(JSON.stringify({ twin: 2, at: 2, value: { a: 1 } }));
});
