import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { causeOf, sourceWords, computerWords } from "../lib/plain-why.ts";

const failureOf = async (work: () => unknown): Promise<unknown> => {
  try {
    await work();
  } catch (e) {
    return e;
  }
  throw new Error("it did not fail");
};

test("what a widget says about a source that failed is in words, whatever the computer called it", async () => {
  using site = Bun.serve({
    port: 0,
    fetch: ({ url }) => (url.endsWith("/late") ? Bun.sleep(2_000).then(() => new Response("late")) : url.endsWith("/round") ? Response.redirect(url) : new Response(`{"rows":{}}`)),
  });
  const at = (path: string) => new URL(path, site.url);
  const answer = async () => JSON.parse(await (await fetch(at("/rows"))).text());
  const cases: [string, () => unknown][] = [
    ["no connection", () => fetch("https://api.gold-price.invalid/today")],
    ["no connection", () => fetch("http://127.0.0.1:9/")],
    ["it took too long to answer", () => fetch(at("/late"), { signal: AbortSignal.timeout(50) })],
    ["it took too long to answer", () => {
      const stop = new AbortController();
      setTimeout(() => stop.abort(), 50);
      return fetch(at("/late"), { signal: stop.signal });
    }],
    ["the answer could not be read", () => fetch(at("/round"))],
    ["the answer could not be read", () => new Response("<!doctype html>").json()],
    ["the answer could not be read", async () => (await answer()).rows.map(String)],
    ["the answer could not be read", async () => { const [first] = (await answer()).rows; return first; }],
    ["the answer could not be read", () => z.object({ price: z.number() }).parse({ price: "n/a" })],
    ["a file or a program it needs is missing", () => readFileSync(join(import.meta.dir, "no-such-list.csv"))],
    ["a file or a program it needs is missing", () => Bun.spawn(["no-such-program-here"])],
  ];
  for (const [words, work] of cases) expect([String(work), sourceWords(await failureOf(work))]).toEqual([String(work), words]);
});

test("words that somebody wrote for the owner stay as they are", async () => {
  for (const said of ["line 110 has no amount", "GitHub: The socket connection was closed unexpectedly. · shop: line 3 has no price", "ราคาทองวันนี้ยังไม่ออก"]) expect(sourceWords(new Error(said))).toBe(said);
  const rows = z.array(z.object({ amount: z.number("line 110 has no amount") }));
  expect(sourceWords(await failureOf(() => rows.parse([{}])))).toBe("line 110 has no amount");
});

test("a button says it had no connection, and does not blame an answer for a mistake of its own", async () => {
  expect(computerWords(await failureOf(() => fetch("http://127.0.0.1:9/")))).toBe("no connection");
  expect(computerWords(new TypeError("undefined is not an object"))).toBeNull();
});

test("the cause kept for the twin names what did not fit, and stays short however many rows are wrong", async () => {
  const cause = causeOf(await failureOf(() => z.array(z.number()).parse(Array(500).fill("n/a"))));
  expect(cause).toStartWith("what came back does not fit the shape: 0 Invalid input");
  expect(cause).toEndWith("and 497 more");
  expect(cause.length).toBeLessThan(400);
});
