import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ACTIONS, isAction, type Outcome } from "./actions.ts";
import { ASK_EVERY_MINUTES, ASK_LEAST_MINUTES, ASK_TIMEOUT_SECONDS, shapeProblem } from "./ask.ts";
import { isEvent } from "./events.ts";
import { importOwner, shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { act, askOwner, countAct, refusal } from "./mod-act.ts";
import { changeState, modOf, readState } from "./mod-state.ts";
import { isHeading, isWidgetPage, Layout, type Widgets, type Manifest, pageDir, pageFile, pageNamed, PAGE_NAME } from "./mods.ts";
import { isOpenName, OPEN } from "./open/index.ts";
import type { ModContext, Page, Store } from "./page.ts";
import { getStored, removeStored, setStored } from "./store.ts";
import { ownKeyProblem } from "./store-value.ts";
import { getSecret } from "./secrets.ts";
import { changeLook, syncNow } from "./web/act.ts";

const TITLE_MAX = 60;
const SOURCE_TIMEOUT_SECONDS = 60;
const LIVE_TIMEOUT_SECONDS = 10;
const ASK_MAX = 2_000;
const NAME = /^[a-z][A-Za-z0-9-]{0,39}$/;
const fn = () => z.custom<(...args: never[]) => unknown>((v) => typeof v === "function", { error: () => tr("ต้องเป็น function", "must be a function") });
const names = (isKnown: (name: string) => boolean, say: (name: string) => string) => z.array(z.string().refine(isKnown, { error: (i) => say(String(i.input)) })).default([]);
const named = <T extends z.ZodType>(value: T) => z.record(z.string().regex(NAME, { error: () => tr("ชื่อใช้ได้แค่ a-z A-Z 0-9 -", "a name may use only a-z A-Z 0-9 -") }), value).default({});

const Source = z
  .object({ everyMinutes: z.number().min(1).optional(), everySeconds: z.number().min(1).max(59).optional(), timeoutSeconds: z.number().min(1).max(600).optional(), run: fn().optional(), ask: z.string().trim().min(1).max(ASK_MAX).optional(), shape: z.custom<z.ZodType>((v) => v instanceof z.ZodType).optional() })
  .check(({ value: { run, ask, shape, everyMinutes, everySeconds }, issues }) => {
    const wrong = (path: string, message: string) => void issues.push({ code: "custom", input: null, path: [path], message });
    if ((run === undefined) === (ask === undefined)) return wrong("run", tr("ต้องมี run หรือ ask อย่างใดอย่างหนึ่ง", "a source has either run or ask"));
    if (run && (everyMinutes === undefined) === (everySeconds === undefined)) wrong("everyMinutes", tr("ต้องบอกว่าอ่านใหม่ทุกกี่นาที หรือ everySeconds สำหรับข้อมูลสดตอนเปิดหน้าดูอยู่ อย่างใดอย่างหนึ่ง", "say how many minutes between two rounds, or everySeconds for what is live while the page is looked at: one of the two"));
    if (ask === undefined) return;
    if (everySeconds !== undefined) wrong("everySeconds", tr("ask ใช้ everySeconds ไม่ได้", "ask cannot look every few seconds"));
    if ((everyMinutes ?? ASK_LEAST_MINUTES) < ASK_LEAST_MINUTES) wrong("everyMinutes", tr(`ask ค้นได้ไม่ถี่กว่าทุก ${ASK_LEAST_MINUTES} นาที`, `ask looks at most once every ${ASK_LEAST_MINUTES} minutes`));
    const problem = shape ? shapeProblem(shape) : tr("ask ต้องมี shape เป็น zod object", "ask needs a shape, a zod object");
    if (problem) wrong("shape", problem);
  });

const Shape = z.object({
  title: z.string().trim().min(1).max(TITLE_MAX),
  uses: names(isOpenName, (n) => tr(`ไม่มีข้อมูลชื่อ ${n} (มี: ${Object.keys(OPEN).join(", ")}, collector:<ชื่อ>)`, `there is no data named ${n} (there are: ${Object.keys(OPEN).join(", ")}, collector:<name>)`)),
  can: names(isAction, (n) => tr(`ไม่มี action ชื่อ ${n} (มี: ${Object.keys(ACTIONS).join(", ")})`, `there is no action named ${n} (there are: ${Object.keys(ACTIONS).join(", ")})`)),
  sources: named(Source),
  on: z.record(z.string().refine(isEvent, { error: (i) => tr(`ไม่มี event ชื่อ ${String(i.input)}`, `there is no event named ${String(i.input)}`) }), fn()).default({}),
  actions: named(z.object({ label: z.string().trim().min(1).max(TITLE_MAX).optional(), confirm: z.boolean().default(false), run: fn() })),
});

const DRAWING = /^export const isDrawing = true\b/m;
async function readLayout(file: string): Promise<{ layout: Layout; why: null } | { layout: null; why: string }> {
  try {
    if (new Bun.Transpiler({ loader: "js" }).scanImports(readFileSync(file, "utf8")).length) return { layout: null, why: tr("import อะไรไม่ได้ มีได้แค่ layout กับ options", "it may import nothing, it holds only layout and options") };
    const { data, error } = Layout.safeParse({ ...(await import(file)) });
    return data ? { layout: data, why: null } : { layout: null, why: error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ") };
  } catch (e) {
    return { layout: null, why: e instanceof Error ? e.message.split("\n")[0]! : String(e) };
  }
}

async function widgetsOf(name: string): Promise<Widgets | null> {
  if (!isWidgetPage(name)) return null;
  const { layout, why } = await readLayout(join(pageDir(name), "layout.js"));
  if (!layout) throw new Error(`${why} (layout.js:1)`);
  const ids = [...new Set([...layout.layout, ...Object.values(layout.options).flatMap((o) => ("widget" in o ? [o.widget] : o.layout))])];
  const isDrawing = (id: string) => {
    const js = join(pageDir(name), "widgets", `${id}.js`);
    return existsSync(js) && DRAWING.test(readFileSync(js, "utf8"));
  };
  return { ...layout, drawings: ids.filter((id) => !isHeading(id) && isDrawing(id)) };
}

async function load(name: string): Promise<{ page: Page; manifest: Manifest }> {
  const file = pageFile(name);
  if (!PAGE_NAME.test(name) || !existsSync(file)) throw new Error(tr(`ไม่มี ${shown(file)}`, `${shown(file)} is missing`));
  const loaded = await importOwner(file);
  if (!loaded.ok) throw new Error(loaded.why);
  const parsed = Shape.safeParse(loaded.value);
  const wrong = (why: string) => new Error(`${shown(file)}: ${why}`);
  if (!parsed.success) throw wrong(parsed.error.issues.map((i) => `${i.path.join(".") || "export default definePage({...})"} ${i.message}`).join("; "));
  if (!isWidgetPage(name) && !existsSync(join(pageDir(name), "index.html"))) throw new Error(tr(`ไม่มี layout.js หรือ index.html ใน ${shown(pageDir(name))}`, `${shown(pageDir(name))} has neither layout.js nor index.html`));
  const { title, uses, can, sources, on, actions } = parsed.data;
  const twice = Object.keys(actions).find((a) => can.includes(a));
  if (twice) throw wrong(tr(`actions.${twice} ชื่อซ้ำกับที่อยู่ใน can`, `actions.${twice} has the same name as one in can`));
  return {
    page: loaded.value as Page,
    manifest: {
      title,
      uses,
      can,
      on: Object.keys(on),
      sources: Object.entries(sources).map(([source, s]) => ({ name: source, isAsk: s.ask !== undefined, everyMinutes: s.everyMinutes ?? (s.everySeconds === undefined ? ASK_EVERY_MINUTES : s.everySeconds / 60), everySeconds: s.everySeconds ?? null, timeoutSeconds: s.ask === undefined ? (s.timeoutSeconds ?? (s.everySeconds === undefined ? SOURCE_TIMEOUT_SECONDS : LIVE_TIMEOUT_SECONDS)) : ASK_TIMEOUT_SECONDS })),
      actions: Object.entries(actions).map(([action, a]) => ({ name: action, label: a.label ?? action, confirm: a.confirm })),
      widgets: await widgetsOf(name),
    },
  };
}

const engine = { sync: syncNow, setLook: async (look: string) => changeLook({ look }).then((r) => (r.ok ? null : r.why)) };

function contextFor(name: string, page: Page, chain: number, did: { has(n: number): boolean; add(n: number): Promise<void> }): ModContext {
  let calls = 0;
  const run = async (action: string, input?: unknown): Promise<Outcome> => {
    const n = calls++;
    if (did.has(n)) return { state: "done" };
    const mod = pageNamed(name);
    if (!mod) throw new Error(tr("หน้านี้หยุดอยู่", "this page is paused"));
    const why = refusal(mod, action);
    if (why) return { state: "failed", why };
    const over = await countAct(name);
    if (over) throw new Error(over);
    if (action === "source.refresh") return { state: "failed", why: tr("ต้องให้เจ้าของกดเอง", "it needs the owner's press") };
    const own = page.actions?.[action];
    const outcome: Outcome = own ? { state: "done", value: await own.run(input, ctx) } : isAction(action) ? (ACTIONS[action].level === "ask" ? await askOwner(name, action, input) : (await act(mod, action, input, chain, engine)).outcome) : { state: "failed", why: action };
    if (outcome.state === "done" || outcome.state === "asked") await did.add(n);
    return outcome;
  };
  const keep = async (work: () => Outcome): Promise<Outcome> => {
    const n = calls++;
    if (did.has(n)) return { state: "done" };
    const outcome = work();
    if (outcome.state === "done") await did.add(n);
    return outcome;
  };
  const own = (key: string, work: () => Outcome): Promise<Outcome> => {
    const why = ownKeyProblem(key);
    return why === null ? keep(work) : Promise.resolve({ state: "failed", why });
  };
  const store: Store = { get: async (key) => getStored(name, key), set: (key, value) => own(key, () => setStored(name, key, value)), remove: (key) => own(key, () => removeStored(name, key)) };
  const ctx: ModContext = { now: new Date(), secret: getSecret, twin: { store, do: run, send: (event, data) => run("send", { name: event, data }) } };
  return ctx;
}

async function runHandler(name: string) {
  const [first] = readState().mods[name]?.queue ?? [];
  if (!first) return;
  const { page } = await load(name);
  const { event, did } = first;
  const handler = Object.entries(page.on ?? {}).find(([e]) => e === event.name)?.[1] as ((event: unknown, ctx: ModContext) => unknown) | undefined;
  const inQueue = <T>(change: (at: number, queue: ReturnType<typeof modOf>["queue"]) => T) =>
    changeState((state) => {
      const { queue } = modOf(state, name);
      const at = queue.findIndex((w) => w.event.id === event.id);
      return at < 0 ? null : change(at, queue);
    });
  const ctx = contextFor(name, page, event.chain, { has: (n) => did.includes(n), add: async (n) => void (await inQueue((at, queue) => queue[at]!.did.push(n))) });
  await handler?.({ id: event.id, name: event.name, at: event.at, ...event.data }, ctx);
  await inQueue((at, queue) => queue.splice(at, 1));
}

async function runAction(name: string, action: string) {
  const input: unknown = JSON.parse((await Bun.stdin.text()) || "null");
  const { page } = await load(name);
  const own = page.actions?.[action];
  if (!own) throw new Error(tr(`หน้านี้ไม่มี action ${action}`, `this page has no action ${action}`));
  const value = await own.run(input, contextFor(name, page, 0, { has: () => false, add: async () => {} }));
  process.stdout.write(`\n${JSON.stringify({ value: value ?? null })}`);
}

const reasonOf = (e: unknown) => (e instanceof Error ? (e.message.split("\n")[0] ?? "") : String(e)) || tr("ไม่ได้บอกเหตุผล", "it did not say why");

async function runLive(name: string, wanted: string[]) {
  const { page, manifest } = await load(name);
  void Bun.stdin.text().then(() => process.exit(0));
  const live = manifest.sources.flatMap(({ name: source, everySeconds, timeoutSeconds }) => {
    const run = page.sources?.[source]?.run;
    return run && everySeconds !== null && wanted.includes(source) ? [{ source, run, everyMs: everySeconds * 1000, timeoutSeconds }] : [];
  });
  await Promise.all(
    live.map(async ({ source, run, everyMs, timeoutSeconds }) => {
      const say = (value: unknown, why: string | null) => void process.stdout.write(`\n${JSON.stringify({ source, at: Date.now(), value: value ?? null, why })}\n`);
      for (;;) {
        const started = performance.now();
        const late = setTimeout(() => say(null, tr(`ใช้เวลาเกิน ${timeoutSeconds} วินาที`, `it took longer than ${timeoutSeconds} seconds`)), timeoutSeconds * 1000);
        try {
          say(await run({ now: new Date(), secret: getSecret }), null);
        } catch (e) {
          say(null, reasonOf(e));
        } finally {
          clearTimeout(late);
        }
        await Bun.sleep(Math.max(0, everyMs - (performance.now() - started)));
      }
    }),
  );
}

export async function runMod([what, name = "", action = "", ...more]: string[]): Promise<void> {
  if (what === "read") console.log(`\n${JSON.stringify((await load(name)).manifest)}`);
  else if (what === "on") await runHandler(name);
  else if (what === "act") await runAction(name, action);
  else if (what === "live") await runLive(name, [action, ...more]);
  else throw new Error("_mod read|on|act|live <page>");
  process.exit(0);
}
