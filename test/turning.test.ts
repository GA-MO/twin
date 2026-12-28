import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { faceOf, LOOKS } from "../lib/looks.ts";
import { PLACES } from "../lib/places.ts";
import { CELL, COLUMNS, eyeMove, FALLEN, pictureAt, SIDE, type Turn } from "../lib/turn.ts";
import { TURNS } from "../lib/turns.ts";
import { drawnAt, eyesOpen, mouseTurn, turnToward, wander, workTurn } from "../web/live/motion.ts";

const FOLDER = join(import.meta.dir, "../web/live/turns");
const turns: Record<string, Turn> = TURNS;

function sizeOf(file: string): [number, number] {
  const bytes = readFileSync(file);
  expect(bytes.toString("latin1", 12, 16)).toBe("VP8X");
  return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
}

test("every picture twin draws a character with has its turning sheet, whole, and nothing else is there", () => {
  const stills = new Set<string>();
  for (const look of LOOKS)
    for (const who of ["twin", "worker", "agent"] as const)
      for (const mood of ["look", "ask", "done"] as const)
        for (const isLow of [false, true]) stills.add(faceOf(look, [])!.body(who, mood, isLow).src.replace("/faces/", ""));
  expect(readdirSync(FOLDER).sort()).toEqual([...stills].sort());
  for (const name of stills) expect([name, ...sizeOf(join(FOLDER, name))]).toEqual([name, CELL * COLUMNS, CELL * Math.ceil((FALLEN + 1) / COLUMNS)]);
  expect(Object.keys(TURNS).map((n) => `${n}.webp`).sort()).toEqual([...stills].sort());
});

test("the eyes of every character stay on it, one left of the other, however far it turns and when it has fallen", () => {
  for (const [name, turn] of Object.entries(turns)) {
    const place = Object.entries(PLACES).find(([n]) => n === name)?.[1];
    const at = place?.at ?? (name.includes("twin") ? [[26.5, 39], [37.5, 39]] : [[23, 33], [41, 33]]);
    for (let by = -SIDE; by <= SIDE; by += 4) {
      const [left, right] = [eyeMove(turn, -1, by), eyeMove(turn, 1, by)];
      const [x1, x2] = [at[0]![0] + left.x, at[1]![0] + right.x];
      expect([name, by, x1 > 6 && x2 < 58 && x2 - x1 > 8]).toEqual([name, by, true]);
    }
    for (const [x, y] of turn.fall) expect([name, "fallen", x > 4 && x < 60 && y > 4 && y < 60]).toEqual([name, "fallen", true]);
    const still = eyeMove(turn, 1, 0);
    expect([still.x, still.y, still.narrow]).toEqual([0, 0, 1]);
  }
});

test("a turn moves the eyes the way it goes, and the sheet has a picture for every degree", () => {
  const turn = TURNS["onigiri-twin"];
  expect(eyeMove(turn, 1, 20).x).toBeGreaterThan(3);
  expect(eyeMove(turn, 1, -20).x).toBeLessThan(-3);
  expect([-90, -SIDE, 0, 0.4, SIDE, 90].map(pictureAt)).toEqual([0, 0, SIDE, SIDE, 2 * SIDE, 2 * SIDE]);
  expect(FALLEN).toBe(2 * SIDE + 1);
});

test("the motion goes round without a jump and never past what the sheet holds", () => {
  for (const move of [wander, workTurn])
    for (let t = 0; t < 15; t += 1 / 60) {
      expect(Math.abs(move(t))).toBeLessThanOrEqual(SIDE);
      expect(Math.abs(move(t + 1 / 60) - move(t))).toBeLessThan(2.5);
    }
  expect(Math.max(...Array.from({ length: 300 }, (_, i) => 1 - eyesOpen(i / 60)))).toBeGreaterThan(0.8);
  expect(mouseTurn(1)).toBe(SIDE);
  expect(turnToward(-SIDE, SIDE, 1 / 60, true)).toBeLessThan(-SIDE + 2.5);
  expect(turnToward(5, 5, 1 / 60, false)).toBe(5);
});

test("a body is drawn 60 times a second, whatever the screen does", () => {
  const drawnIn = (rate: number, seconds: number) => {
    let last: number | null = 0;
    let drawn = 0;
    for (let frame = 1; frame <= rate * seconds; frame++) {
      const at = drawnAt((frame * 1000) / rate, last ?? 0);
      if (at === null) continue;
      last = at;
      drawn++;
    }
    return drawn / seconds;
  };
  for (const rate of [60, 75, 90, 100, 120, 144, 165, 240]) expect([rate, Math.round(drawnIn(rate, 10))]).toEqual([rate, 60]);
  for (const rate of [59.94, 60.1]) expect(Math.abs(drawnIn(rate, 10) - rate)).toBeLessThan(0.2);
  expect(drawnAt(5000, 0)).toBeGreaterThan(4980);
});

test("no other stylesheet of the page has a rule that would reach a turning body", () => {
  const web = join(import.meta.dir, "../web");
  const sheets = [...new Bun.Glob("**/*.css").scanSync(web)].filter((file) => file !== join("live", "turning.css"));
  expect(sheets.length).toBeGreaterThan(10);
  const own = [...new Set([...readFileSync(join(web, "live/turning.css"), "utf8").matchAll(/\.(turn[\w-]*|dizzy|calm)\b/g)].map(([, name = ""]) => name))].sort();
  expect(own).toEqual(["calm", "dizzy", "turning-body", "turns"]);
  for (const file of sheets) {
    const css = readFileSync(join(web, file), "utf8");
    for (const name of own) if (name !== "turning-body") expect([file, name, new RegExp(`\\.${name}(?![\\w-])`).test(css)]).toEqual([file, name, false]);
    expect([file, /[\w-] canvas\b/.test(css.replace(/@[^{]*\{/g, ""))]).toEqual([file, false]);
  }
});

test("every character that comes with twin turns in every mood, and one an owner made does not", () => {
  for (const look of LOOKS)
    for (const who of ["twin", "worker", "agent"] as const)
      for (const mood of ["look", "work", "ask", "stuck", "listen", "quiet", "done"] as const) {
        const { src, turn } = faceOf(look, [])!.body(who, mood);
        expect(turn?.src).toBe(src.replace("/faces/", "/turns/"));
      }
  const own = { ...PLACES["cat-twin"], eyes: "dark" as const };
  const mine = { id: "mine", stamp: "1", name: "Mine", helper: "Help", shine: "#ffffff", skin: "candy" as const, twin: own, worker: own };
  for (const who of ["twin", "worker", "agent"] as const) expect(faceOf("mine", [mine])!.body(who, "look").turn).toBeNull();
});
