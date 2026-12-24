import { join } from "node:path";
import { z } from "zod";
import { type ActionName, ACTIONS, isAction, type Outcome } from "../actions.ts";
import { act, countAct, dropAsk, refusal } from "../mod-act.ts";
import { type ModAsk, readState } from "../mod-state.ts";
import { type PageMod, pageNamed, pausePage, resumePage } from "../mods.ts";
import { CODE_ROOT } from "../profile.ts";
import { redact } from "../transcript.ts";
import { changeLook, syncNow } from "./act.ts";
import { engineNow } from "./engine.ts";
import { savedCopies } from "./git.ts";
import type { OpenRun, Reader } from "./read.ts";
import type { AskWindow, DoResult, ModAsking } from "./types.ts";

const OWN_MS = 60_000;
const UNDO_KEPT = 50;
const BURST = 10;
const BURST_MS = 5_000;
const Text = z.string().max(100);

export const ModDo = z.object({ page: Text, action: Text, input: z.unknown(), isPressed: z.boolean(), isConfirmed: z.boolean() });
export const ModId = z.object({ id: Text });
export const ModBroke = z.object({ id: Text, stamp: Text, why: z.string().min(1).max(4_000) });
export type ModDo = z.infer<typeof ModDo>;

const engine = { sync: syncNow, setLook: async (look: string) => changeLook({ look }).then((r) => (r.ok ? null : r.why)) };
const failed = (why: string): Extract<DoResult, { kind: "done" }> => ({ kind: "done", outcome: { state: "failed", why }, undo: null });
const NEEDS_PRESS = "It needs a press on the page.";
const GONE = "This job is not open any more.";
const wrong = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join("; ");

const undos = new Map<string, () => void>();
const presses = new Map<string, number[]>();

function isBurst(page: string): boolean {
  const now = Date.now();
  const recent = [...(presses.get(page) ?? []).filter((at) => now - at < BURST_MS), now];
  presses.set(page, recent);
  return recent.length > BURST;
}

async function runOwn(page: string, action: string, input: unknown): Promise<Outcome> {
  const child = Bun.spawn([process.execPath, join(CODE_ROOT, "twin.ts"), "_mod", "act", page, action], { cwd: CODE_ROOT, stdin: new Blob([JSON.stringify(input ?? null)]), stdout: "pipe", stderr: "pipe", timeout: OWN_MS, killSignal: "SIGKILL" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (child.signalCode) return { state: "failed", why: `It took longer than ${OWN_MS / 1000} seconds.` };
  if (code !== 0) return { state: "failed", why: err.trim().split("\n").at(-1) || `exit ${code}` };
  const { value } = z.object({ value: z.unknown() }).parse(JSON.parse(out.trim().split("\n").at(-1) ?? ""));
  return { state: "done", value };
}

type Window = Omit<AskWindow, "from"> | string;

function approveWindow({ view, job }: OpenRun): Window {
  const { need } = job;
  if (need?.kind !== "approve" || !need.gates.length) return "This job does not ask for approval now.";
  const isPush = need.gates.includes("push");
  const { length } = view.commits;
  return {
    face: job.project,
    title: `${isPush ? "Push" : "Approve"} ${job.title}?`,
    body: `The job in ${job.project} has ${length} ${length === 1 ? "commit" : "commits"} on the branch ${view.branch}.`,
    quote: need.text,
    yes: isPush ? "Push" : "Approve",
    then: { kind: "reply", body: { run: job.id, turn: job.turn, reply: { kind: "approve" } }, label: `Approve ${need.gates.join(" and ")}` },
  };
}

function pickWindow({ job }: OpenRun, picks: Record<string, string>): Window {
  const { need } = job;
  if (need?.kind !== "pick") return "This job does not ask you to pick now.";
  const lines = need.locks.map((l) => {
    const name = picks[l.id];
    return name !== undefined && l.options.some((o) => o.name === name) ? `${l.part}: ${name}` : null;
  });
  if (lines.some((l) => l === null)) return `Pick one for each part: ${need.locks.map((l) => `${l.id} (${l.options.map((o) => o.name).join(", ")})`).join("; ")}`;
  return { face: job.project, title: `Pick this for ${job.title}?`, body: `The job in ${job.project} builds it after this.`, quote: lines.join("\n"), yes: "Build this", then: { kind: "reply", body: { run: job.id, turn: job.turn, reply: { kind: "pick", picks, text: "" } }, label: lines.join(", ") } };
}

function answerWindow({ job }: OpenRun, text: string): Window {
  const { need } = job;
  if (!need || need.kind === "land" || (need.kind === "stuck" && !need.canReply)) return "This job does not wait for an answer now.";
  return { face: job.project, title: `Send this to ${job.title}?`, body: `The job in ${job.project} goes on with these words.`, quote: text, yes: "Send", then: { kind: "reply", body: { run: job.id, turn: job.turn, reply: { kind: "text", text } }, label: text.length > 120 ? `${text.slice(0, 119)}…` : text } };
}

async function pushWindow(): Promise<Window> {
  const { code } = await savedCopies();
  if (code.state !== "ahead") return "There is nothing to push.";
  if (!code.canPush) return "This branch is only moved by a release.";
  return { face: null, title: "Push your twin's code?", body: `It sends ${code.commits} ${code.commits === 1 ? "commit" : "commits"} to ${code.to}.`, quote: null, yes: "Push", then: { kind: "push", head: code.head } };
}

async function updateWindow(): Promise<Window> {
  const { version, next } = await engineNow();
  if (!next) return `twin ${version} is the newest version.`;
  if (next.hold) return "twin has changes made on this computer, so it is updated in a chat.";
  return { face: null, title: next.version ? `Update twin to ${next.version}?` : "Update twin?", body: `You have ${version}. The page restarts by itself.`, quote: next.changes.join("\n") || null, yes: "Update now", then: { kind: "update" } };
}

const URL_SHOWN = 300;

async function windowFor(action: ActionName, raw: unknown, reader: Reader): Promise<Window> {
  const job = (id: string) => reader.one(id, Date.now());
  switch (action) {
    case "job.approve": {
      const open = job(ACTIONS[action].input.parse(raw).job);
      return open ? approveWindow(open) : GONE;
    }
    case "job.pick": {
      const input = ACTIONS[action].input.parse(raw);
      const open = job(input.job);
      return open ? pickWindow(open, input.picks) : GONE;
    }
    case "job.answer": {
      const input = ACTIONS[action].input.parse(raw);
      const open = job(input.job);
      return open ? answerWindow(open, input.text) : GONE;
    }
    case "code.push":
      return pushWindow();
    case "update":
      return updateWindow();
    case "chat.open": {
      const { text } = ACTIONS[action].input.parse(raw);
      return { face: null, title: "Open this in Claude?", body: "It fills in the message. Nothing is sent until you send it there.", quote: text, yes: "Open Claude", then: { kind: "chat", text } };
    }
    case "link.open": {
      const url = new URL(ACTIONS[action].input.parse(raw).url);
      return { face: null, title: `Open ${url.host}?`, body: "It opens in a new tab.", quote: url.href.length > URL_SHOWN ? `${url.href.slice(0, URL_SHOWN)}…` : url.href, yes: "Open", then: { kind: "link", url: url.href } };
    }
    default:
      return `${action} does not need the owner's yes.`;
  }
}

async function ask(from: string, action: ActionName, input: unknown, reader: Reader): Promise<DoResult> {
  try {
    const made = await windowFor(action, input ?? {}, reader);
    return typeof made === "string" ? failed(made) : { kind: "ask", ask: { ...made, body: redact(made.body), quote: made.quote && redact(made.quote), from } };
  } catch (e) {
    return failed(e instanceof z.ZodError ? wrong(e) : e instanceof Error ? e.message : String(e));
  }
}

async function own(mod: PageMod, { action, input, isPressed, isConfirmed }: ModDo): Promise<DoResult | null> {
  const found = mod.manifest.actions.find((a) => a.name === action);
  if (!found) return null;
  if (!isPressed && !isConfirmed) return failed(NEEDS_PRESS);
  if (found.confirm && !isConfirmed) return { kind: "ask", ask: { from: mod.manifest.title, face: null, title: `${found.label}?`, body: `This is an action of the page ${mod.manifest.title} itself.`, quote: input === null || input === undefined ? null : redact(JSON.stringify(input, null, 2)), yes: "Do it", then: { kind: "own", page: mod.name, action, input } } };
  if (isBurst(mod.name)) return failed("That is too much at once.");
  return { kind: "done", outcome: await runOwn(mod.name, action, input), undo: null };
}

export async function doForPage(body: ModDo, reader: Reader): Promise<DoResult> {
  const mod = pageNamed(body.page);
  if (!mod) return failed("This page is paused.");
  const { action, input, isPressed } = body;
  const no = refusal(mod, action);
  if (no) return { ...failed(no), isRefused: true };
  const mine = await own(mod, body);
  if (mine) return mine;
  if (!isAction(action)) return failed(`There is no action named ${action}.`);
  const { level, input: shape } = ACTIONS[action];
  if (level !== "free" && !isPressed) return failed(NEEDS_PRESS);
  if (level === "ask") return ask(mod.manifest.title, action, input, reader);
  const checked = shape.safeParse(input ?? {});
  if (!checked.success) return failed(wrong(checked.error));
  if (isPressed ? isBurst(mod.name) : (await countAct(mod.name)) !== null) return failed("That is too much at once.");
  if (action === "open") return { kind: "open", to: ACTIONS.open.input.parse(checked.data) };
  if (action === "toast") return { kind: "toast", text: ACTIONS.toast.input.parse(checked.data).text };
  const { outcome, undo } = await act(mod, action, checked.data, 0, engine);
  if (!undo) return { kind: "done", outcome, undo: null };
  const id = crypto.randomUUID();
  undos.set(id, undo);
  for (const old of [...undos.keys()].slice(0, -UNDO_KEPT)) undos.delete(old);
  return { kind: "done", outcome, undo: { id, action } };
}

export function undoForPage({ id }: { id: string }): Outcome {
  const undo = undos.get(id);
  if (!undo) return { state: "failed", why: "It is too late to undo this." };
  undos.delete(id);
  try {
    undo();
    return { state: "done" };
  } catch {
    return { state: "failed", why: "It changed since, so it was left as it is." };
  }
}

const WANTS: Partial<Record<string, string>> = { "job.approve": "approve a job", "job.pick": "pick for a job", "job.answer": "send an answer to a job", "code.push": "push your twin's code", update: "update twin", "chat.open": "open a message in Claude", "link.open": "open a link" };
const titleOf = (page: string) => pageNamed(page)?.manifest.title ?? page;
export const askings = (): ModAsking[] => readState().asks.map(({ id, page, action, at }) => ({ id, title: titleOf(page), wants: WANTS[action] ?? action, at }));

export async function openAsk({ id }: { id: string }, reader: Reader): Promise<DoResult> {
  const kept: ModAsk | undefined = readState().asks.find((a) => a.id === id);
  if (!kept || !isAction(kept.action)) return failed("This was answered already.");
  return ask(titleOf(kept.page), kept.action, kept.input, reader);
}

export async function breakPage({ id, stamp, why }: z.infer<typeof ModBroke>): Promise<Outcome> {
  if (pageNamed(id)?.sign === stamp) await pausePage(id, redact(why));
  return { state: "done" };
}

export async function resumeByOwner({ id }: { id: string }): Promise<Outcome> {
  await resumePage(id);
  return { state: "done" };
}

export async function closeAsk({ id }: { id: string }): Promise<Outcome> {
  await dropAsk(id);
  return { state: "done" };
}
