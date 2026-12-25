import { expect, test } from "bun:test";
import { bothKept } from "../lib/store-merge.ts";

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
  expect(both({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 5 })).toEqual({ a: 1, b: 5 });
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
  expect(both(undefined, ["b"], ["a"])).toEqual(["a", "b"]);
});

test("a list whose things have no name keeps what both added at its end, and otherwise the later one", () => {
  expect(both([35], [35, 60], [35, 45])).toEqual([35, 45, 60]);
  expect(both([{ paid: 1 }], [{ paid: 1 }, { paid: 2 }], [{ paid: 1 }, { paid: 3 }])).toEqual([{ paid: 1 }, { paid: 3 }, { paid: 2 }]);
  expect(both([0, 0, 0], [0, 1, 0], [1, 0, 0])).toEqual([0, 1, 0]);
  expect(both(undefined, [0, 1], [1, 0])).toEqual([0, 1]);
  expect(both(["a", "a"], ["a"], ["a", "a", "b"])).toEqual(["a"]);
});

test("an arrangement keeps a group made on one computer and a widget taken off on the other", () => {
  const base = ["bills", "budget"], at = 1;
  const grouped = { base, order: ["# School", "bills", "budget"], renamed: {}, off: [], at };
  const less = { base, order: base, renamed: {}, off: ["budget"], at };
  for (const was of [undefined, { base, order: base, renamed: {}, off: [], at: 0 }])
    for (const [now, then] of [[less, grouped], [grouped, less]]) expect(merged("twin.order", was, now, then)).toMatchObject({ order: grouped.order, off: ["budget"] });
  const turned = { ...grouped, order: ["budget", "bills"] };
  expect(merged("twin.order", undefined, turned, grouped)).toEqual(turned);
  expect(merged("twin.order", undefined, { ...less, base: ["bills"], order: ["bills"] }, grouped)).toMatchObject({ order: ["bills"] });
  expect(merged("twin.order", undefined, "broken", grouped)).toBe("broken");
});

test("memory with no time on it is left to the ordinary merge, and what would be too big is not put together", () => {
  expect(bothKept("cups", null, "5", kept(7))).toBeNull();
  expect(bothKept("cups", null, "{", kept(7))).toBeNull();
  expect(JSON.parse(bothKept("bills", "[]", kept(["b"], 2), kept(["a"], 1)) ?? "")).toEqual({ twin: 1, at: 2, value: ["a", "b"] });
  const long = (name: string) => ({ [name]: "x".repeat(20_000) });
  expect(merged("notes", {}, long("now"), long("then"))).toEqual(long("now"));
  expect(bothKept("bills", null, JSON.stringify({ twin: 2, at: 2, value: { a: 1 } }), kept({ b: 1 }))).toBe(JSON.stringify({ twin: 2, at: 2, value: { a: 1 } }));
});
