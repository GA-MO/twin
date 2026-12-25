import { z } from "zod";
import { type ActionName, ACTIONS, isAction, type Outcome } from "./actions.ts";
import { isOwnEvent } from "./events.ts";
import { isCollecting } from "./collector.ts";
import { readRun } from "./dispatch.ts";
import { tr } from "./lang.ts";
import { ownLooks } from "./look-file.ts";
import { faceOf } from "./looks.ts";
import { changeState, type LoggedEvent, type ModAsk, modOf, type State } from "./mod-state.ts";
import { type PageMod, pageSources, signOf } from "./mods.ts";
import { addNote, NotesMoved, readNotes, removeNote, setNoteStatus, setStep } from "./notes.ts";
import { flippedLine } from "./note-shape.ts";
import { notify } from "./os.ts";

export const ACTS_AN_HOUR = 30;
export const CHAIN_MAX = 5;
const HOUR = 3_600_000;
const LOG_KEPT = 200;
const QUEUE_KEPT = 100;

export type Undo = () => void;
type Done = { about: string[]; undo?: Undo };
export type Performed = { outcome: Outcome; undo: Undo | null };

const failed = (why: string): Outcome => ({ state: "failed", why });
const whyOf = (e: unknown) => (e instanceof NotesMoved ? "It changed since this page read it. Look again, then press once more." : e instanceof Error ? e.message.split("\n")[0]! : String(e));

export const refusal = ({ manifest }: PageMod, action: string): string | null => {
  if (manifest.actions.some((a) => a.name === action)) return null;
  if (!isAction(action)) return `There is no action named ${action}.`;
  return manifest.can.includes(action) ? null : `${action} is not in the page's "can" list, so it was refused.`;
};

type Engine = { sync(collector: string): Promise<string | null>; setLook(look: string): Promise<string | null> };

const need = (why: string | null) => {
  if (why !== null) throw new Error(why);
};

function ownSources(page: string, source?: string) {
  const own = pageSources().filter((s) => s.page === page && (!source || s.source === source));
  if (source && !own.length) throw new Error(`This page has no source named ${source}.`);
  return own;
}

export function put(state: State, event: LoggedEvent) {
  state.log = [...state.log, event].slice(-LOG_KEPT);
  for (const [page, mod] of Object.entries(state.mods)) {
    if (page === event.by || !mod.hears.includes(event.name)) continue;
    if (event.by === null || event.chain < CHAIN_MAX) mod.queue = [...mod.queue, { event, tries: 0, triedAt: 0, did: [] }].slice(-QUEUE_KEPT);
    else for (const each of [event.by, page]) state.paused[each] ??= { why: tr(`${event.by} กับ ${page} สั่งงานกันไปมาไม่หยุด`, `${event.by} and ${page} kept setting each other off`), at: event.at, sign: signOf(each) };
  }
}

async function send(page: string, name: string, data: unknown, chain: number): Promise<Done> {
  const event = `my:${name}`;
  if (!isOwnEvent(event)) throw new Error(`${name} is not a name to send: use a-z 0-9 . -`);
  await changeState((state) => put(state, { id: `${event}:${crypto.randomUUID()}`, name: event, at: Date.now(), about: event, by: page, chain: chain + 1, data: { from: page, data: data ?? null } }));
  return { about: [] };
}

async function perform({ name: page, manifest }: PageMod, action: ActionName, raw: unknown, chain: number, engine: Engine): Promise<Done> {
  const input = raw ?? {};
  switch (action) {
    case "send": {
      const { name, data } = ACTIONS["send"].input.parse(input);
      return send(page, name, data, chain);
    }
    case "refresh": {
      const { source } = ACTIONS["refresh"].input.parse(input);
      const own = ownSources(page, source);
      if (source && own.some((s) => s.isAsk)) throw new Error(`${source} asks Claude, so it takes a press and source.refresh.`);
      const why = await Promise.all(own.flatMap((s) => (s.isAsk ? [] : [engine.sync(s.id)])));
      need(why.find((w) => w !== null) ?? null);
      return { about: [] };
    }
    case "source.refresh": {
      const { source } = ACTIONS["source.refresh"].input.parse(input);
      for (const { id } of ownSources(page, source)) {
        if (isCollecting(id)) throw new Error("It is already looking.");
        need(await engine.sync(id));
      }
      return { about: [] };
    }
    case "look.set": {
      const { look } = ACTIONS["look.set"].input.parse(input);
      if (!faceOf(look, ownLooks().looks)) throw new Error(`There is no character named ${look}.`);
      need(await engine.setLook(look));
      return { about: [] };
    }
    case "toast": {
      await notify(manifest.title, ACTIONS["toast"].input.parse(input).text);
      return { about: [] };
    }
    case "note.add": {
      const { file, written } = addNote({ ...ACTIONS["note.add"].input.parse(input), source: `page:${page}` });
      return { about: [`note:${file}`], undo: () => removeNote(file, written) };
    }
    case "note.status": {
      const { file, status } = ACTIONS["note.status"].input.parse(input);
      const from = readNotes().notes.find((n) => n.file === file)?.status;
      if (!from) throw new Error("This note is not there any more.");
      if (from === status) return { about: [] };
      setNoteStatus([{ file, from, to: status }]);
      return { about: [`note:${file}`], undo: () => setNoteStatus([{ file, from: status, to: from }]) };
    }
    case "note.step": {
      const { file, index, line } = ACTIONS["note.step"].input.parse(input);
      const step = { file, at: index, line };
      setStep(step);
      return { about: [`note:${step.file}`], undo: () => setStep({ ...step, line: flippedLine(step.line) }) };
    }
    case "collector.run": {
      const { name } = ACTIONS["collector.run"].input.parse(input);
      need(await engine.sync(name));
      return { about: [] };
    }
    default:
      throw new Error(`${action} needs the page open and your press.`);
  }
}

const ABOUT: Partial<Record<ActionName, (page: string, input: unknown) => string[]>> = {
  refresh: (page, input) => ownSources(page, ACTIONS["refresh"].input.parse(input).source).map((s) => `collector:${s.id}`),
  "source.refresh": (page, input) => ownSources(page, ACTIONS["source.refresh"].input.parse(input).source).map((s) => `collector:${s.id}`),
  "collector.run": (_, input) => [`collector:${ACTIONS["collector.run"].input.parse(input).name}`],
  "look.set": () => ["look"],
};

function touch(state: State, page: string, about: string[], chain: number) {
  const mod = modOf(state, page);
  const now = Date.now();
  mod.touched = [...mod.touched.filter((t) => now - t.at < HOUR), ...about.map((a) => ({ about: a, at: now, chain }))];
}

export async function act(page: PageMod, action: ActionName, input: unknown, chain: number, engine: Engine): Promise<Performed> {
  try {
    const about = ABOUT[action]?.(page.name, input ?? {}) ?? [];
    if (about.length) await changeState((state) => touch(state, page.name, about, chain));
    const { undo } = action.startsWith("note.")
      ? await changeState(async (state) => {
          const done = await perform(page, action, input, chain, engine);
          touch(state, page.name, done.about, chain);
          return done;
        })
      : await perform(page, action, input, chain, engine);
    return { outcome: { state: "done" }, undo: undo ?? null };
  } catch (e) {
    return { outcome: failed(whyOf(e)), undo: null };
  }
}

export async function countAct(page: string): Promise<string | null> {
  return changeState((state) => {
    const mod = modOf(state, page);
    const now = Date.now();
    mod.acts = [...mod.acts.filter((at) => now - at < HOUR), now];
    if (mod.acts.length <= ACTS_AN_HOUR) return null;
    const why = tr(`ทำอะไรเองเกิน ${ACTS_AN_HOUR} ครั้งในหนึ่งชั่วโมง`, `it did more than ${ACTS_AN_HOUR} things by itself in an hour`);
    state.paused[page] ??= { why, at: now, sign: signOf(page) };
    return why;
  });
}

const Job = z.looseObject({ job: z.string() });

function turnOf(input: unknown): number | null {
  const { data } = Job.safeParse(input);
  if (!data) return null;
  try {
    const { status, turn } = readRun(data.job);
    return status === "closed" ? 0 : turn;
  } catch {
    return 0;
  }
}

export const liveAsks = (asks: ModAsk[]): ModAsk[] => asks.filter((a) => a.turn === turnOf(a.input));

export async function askOwner(page: string, action: ActionName, input: unknown): Promise<Outcome> {
  const checked = ACTIONS[action].input.safeParse(input ?? {});
  if (!checked.success) return failed(checked.error.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join("; "));
  const turn = turnOf(checked.data);
  if (turn === 0) return failed(tr("งานนี้ปิดไปแล้วหรือไม่มี", "that job is closed or does not exist"));
  await changeState((state) => {
    const same = JSON.stringify(checked.data);
    if (!state.asks.some((a) => a.page === page && a.action === action && JSON.stringify(a.input) === same)) state.asks.push({ id: crypto.randomUUID().slice(0, 8), page, action, input: checked.data, at: Date.now(), turn });
  });
  return { state: "asked" };
}

export const dropAsk = (id: string) => changeState((state) => void (state.asks = state.asks.filter((a) => a.id !== id)));

