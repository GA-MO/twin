import { z } from "zod";
import { DraftProblem, dropDraft, keepDraft, type Plan, planDraft } from "../mod-draft.ts";
import { DRAFT, isDraft, isHeading, type Manifest, PAGE_NAME, pageNamed, readPages } from "../mods.ts";
import { doWords, readWords } from "./does.ts";
import { redact } from "../transcript.ts";
import { keepUndo } from "./mod-do.ts";
import type { DoResult, DraftBody, ModTab } from "./types.ts";

const Name = z.string().regex(PAGE_NAME);
export const ModDraft = z.object({ page: Name.refine(isDraft), letter: z.string().max(60).nullable(), agreed: z.object({ files: z.array(z.string().max(300)).max(500), seen: z.string().max(40) }).nullable() }) satisfies z.ZodType<DraftBody>;
export const ModDropDraft = z.object({ page: Name.refine(isDraft) });

const failed = (why: string): DoResult => ({ kind: "done", outcome: { state: "failed", why }, undo: null });
function whyOf(e: unknown): string {
  if (e instanceof DraftProblem) return e.plain;
  console.error(redact(e instanceof Error ? e.message : String(e)));
  return "It could not be done. Ask your twin to look at the draft.";
}
const titleOf = (page: string) => pageNamed(page)?.manifest.title ?? readPages().paused.find((p) => p.name === page)?.title ?? null;
const realOf = (draft: string) => draft.slice(DRAFT.length);

export function draftOf(name: string, manifest: Manifest | null): ModTab["draft"] {
  if (!isDraft(name)) return null;
  const real = realOf(name);
  const page = { name: real, title: titleOf(real) };
  const { layout, options, drawings } = manifest?.widgets ?? { layout: [], options: {}, drawings: [] };
  const letters = Object.keys(options);
  const isGallery = letters.length > 0 && Object.values(options).every((o) => "widget" in o);
  return { page, letters, first: isGallery ? null : (letters[0] ?? null), drawn: Object.fromEntries(Object.entries(options).flatMap(([letter, o]) => (("widget" in o ? [o.widget] : o.layout).some((id) => drawings.includes(id)) ? [[letter, redact(o.says)]] : []))), state: !manifest?.widgets ? "own" : !letters.length && (!layout.length || layout.includes("new")) ? "empty" : layout.some((id) => drawings.includes(id)) ? "drawing" : "ready" };
}

const words = (id: string) => id.replace(/[-_]+/g, " ");
const listed = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const say = (all: string[], one: string, many: string) => (all.length ? [`${listed(all)} ${all.length === 1 ? one : many}.`] : []);

function gainsOf({ gains }: Plan): string[] {
  const now = [...(gains.reads.length ? [`read ${listed(gains.reads.map(readWords))}`] : []), ...new Set(gains.can.map(doWords))];
  return [
    ...(now.length ? [`The page may now ${listed(now)}.`] : []),
    ...(gains.asks.length ? ["Claude will search the internet for it on its own."] : []),
    ...(gains.hears.length ? ["The page now does something by itself when something happens in twin."] : []),
    ...say(gains.unconfirmed.map((label) => `“${label}”`), "no longer asks you first", "no longer ask you first"),
  ];
}

export function changesOf(plan: Plan, title: string, isPicked: boolean): string {
  const { ids, unasked, hasPage, isReplaced } = plan;
  if (!hasPage) return [`${title} becomes a page of your own, with a tab.`, ...gainsOf(plan)].join(" ");
  if (isReplaced) return ["The whole page is replaced by a new one.", ...gainsOf(plan)].join(" ");
  const fresh = ids.next.filter((id) => !ids.now.includes(id)), left = ids.now.filter((id) => !ids.next.includes(id));
  const isWidget = (id: string) => !isHeading(id);
  const added = fresh.filter(isWidget), off = left.filter(isWidget);
  const groups = (all: string[]) => all.filter(isHeading).map((heading) => `“${heading.slice(2)}”`);
  const kept = (from: string[], to: string[]) => from.filter((id) => to.includes(id)).join();
  const offFiles = off.map((id) => `widgets/${id}.js`);
  const others = unasked.filter((f) => !offFiles.includes(f));
  const named = (f: string) => /^widgets\/([\w-]+)\.(js|css)$/.exec(f)?.[1];
  const widgets = [...new Set(others.flatMap((f) => named(f) ?? []))].map(words);
  return [
    ...(isPicked && added.length === 1 ? ["It is added to the page."] : say(added.map(words), "is added", "are added")),
    ...say(off.map(words), "is taken off", "are taken off"),
    ...say(widgets, "changes", "change"),
    ...say(groups(fresh), "is a new group", "are new groups"),
    ...say(groups(left), "is no longer a group", "are no longer groups"),
    ...(kept(ids.now, ids.next) === kept(ids.next, ids.now) ? [] : ["The widgets get a new order."]),
    ...say(others.filter((f) => !named(f)).map((f) => (f.startsWith("page.ts:") ? f.slice("page.ts:".length) : f)), "changes or goes", "change or go"),
    ...gainsOf(plan),
    plan.changed.includes("page.ts") ? "The code that gets the page its data changes too. Everything else stays as it is." : "Everything else stays as it is.",
  ].join(" ");
}

export async function useDraft({ page, letter, agreed }: DraftBody): Promise<DoResult> {
  const real = realOf(page);
  const manifest = pageNamed(page)?.manifest;
  if (!manifest) return failed("This draft is paused or gone.");
  try {
    if (agreed) {
      const { undo, isFirst } = await keepDraft(real, letter, agreed.files, agreed.seen);
      return { kind: "done", outcome: { state: "done" }, undo: { id: keepUndo(undo), action: isFirst ? "first-draft" : "draft" } };
    }
    const plan = await planDraft(real, letter);
    const says = letter === null ? null : (manifest.widgets?.options[letter]?.says ?? null);
    const title = titleOf(real) ?? manifest.title;
    return { kind: "ask", ask: { from: null, face: null, title: letter === null ? `Use this draft on ${title}?` : `Use ${letter.toUpperCase()} on ${title}?`, body: changesOf(plan, title, letter !== null), quote: says && redact(says), yes: letter === null ? "Use it" : `Use ${letter.toUpperCase()}`, then: { kind: "draft", page, letter, agreed: { files: plan.unasked, seen: plan.seen } } } };
  } catch (e) {
    return failed(whyOf(e));
  }
}

export async function throwAway({ page }: { page: string }): Promise<DoResult> {
  try {
    await dropDraft(realOf(page));
    return { kind: "done", outcome: { state: "done" }, undo: null };
  } catch (e) {
    return failed(whyOf(e));
  }
}
