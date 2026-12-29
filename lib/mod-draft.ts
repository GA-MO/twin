import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { Arranged, arrangedOn, carried } from "./arranged.ts";
import { fragmentFile } from "./collector.ts";
import { thisSession } from "./dispatch.ts";
import { tr } from "./lang.ts";
import { OPEN_DIR, readJson, writeJson } from "./mod-state.ts";
import { DRAFT, isHeading, type Layout, type Manifest, PAGE_NAME, pageDir, pageFile, PAGES_DIR, readPages, refreshPages, type Widgets } from "./mods.ts";
import { modSave } from "./mod-versions.ts";
import { ROOT } from "./profile.ts";
import { getStored, setStored } from "./store.ts";
import { ARRANGED } from "./store-value.ts";

const SKILL = join(ROOT, ".claude/skills/mod");
const STARTER = join(SKILL, "starter");
const EXAMPLES = join(SKILL, "examples");
const WHOLE = "whole";
const FROM = ".draft.json";
const NEW = "new";
const ALWAYS_CHANGES = ["page.ts", "layout.js"];
const STORE = "store/";
const ROUNDS_KEPT = 5;
const ARRANGED_FILE = `${STORE}${ARRANGED}.json`;

const From = z.object({ page: z.string().nullable(), at: z.number(), keys: z.array(z.string()), chat: z.string().nullable().default(null) });
const Fragment = z.looseObject({ name: z.string(), dir: z.string(), ranAt: z.string() });
const draftOf = (name: string) => `${DRAFT}${name}`;
const fromFile = (draft: string) => join(pageDir(draft), FROM);
const foundFile = (id: string) => join(OPEN_DIR, "found", `${id}.json`);

const filesIn = (dir: string): Map<string, string> =>
  new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== ".gitkeep" && f.name !== FROM)
      .map((f) => join(f.parentPath, f.name))
      .map((file) => [file.slice(dir.length + 1).replaceAll("\\", "/"), readFileSync(file).toString("base64")]),
  );

const isCode = (file: string) => !file.startsWith(STORE);
const contentOf = (files: Map<string, string>) => Bun.hash(JSON.stringify([...files].filter(([file]) => isCode(file)).sort())).toString(36);

const manifestOf = (name: string) => [...readPages().pages, ...readPages().paused].find((p) => p.name === name)?.manifest ?? null;

function writeInto(dir: string, file: string, text: string) {
  const to = join(dir, file);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, Buffer.from(text, "base64"));
}

function carrySources(from: string, to: string, newerThan = Infinity) {
  for (const source of manifestOf(from)?.sources ?? []) {
    const [old, own] = [`${from}.${source.name}`, `${to}.${source.name}`];
    const last = readJson(fragmentFile(old), Fragment);
    const isNewer = last !== null && Date.parse(last.ranAt) > newerThan;
    const isWanted = (file: string) => isNewer || !existsSync(file);
    if (last && isWanted(fragmentFile(own))) writeJson(fragmentFile(own), { ...last, name: own, dir: last.dir.replace(old, own) });
    if (existsSync(foundFile(old)) && isWanted(foundFile(own))) {
      mkdirSync(dirname(foundFile(own)), { recursive: true });
      cpSync(foundFile(old), foundFile(own));
    }
  }
}

function forget(page: string) {
  for (const dir of new Set([fragmentFile(page), foundFile(page)].map(dirname)))
    if (existsSync(dir)) for (const file of readdirSync(dir)) if (file.startsWith(`${page}.`)) rmSync(join(dir, file), { force: true });
  rmSync(pageDir(page), { recursive: true, force: true });
}

function mustBeDraft(name: string): string {
  const draft = draftOf(name);
  if (!existsSync(pageDir(draft))) throw new Error(tr(`ไม่มีร่างของหน้า ${name} · เริ่มด้วย page draft ${name}`, `there is no draft of the page ${name} · start one with page draft ${name}`));
  return draft;
}

const choicesIn = (draft: string) => Object.entries(manifestOf(draft)?.widgets?.options ?? {}).map(([letter, { says }]) => `${letter}: "${says}"`);
const choosing = (draft: string) => {
  const choices = choicesIn(draft).join(" · ");
  return choices && tr(` เจ้าของกำลังเลือกจาก ${choices}`, `, where the owner chooses from ${choices}`);
};

async function openDraft(name: string) {
  const draft = mustBeDraft(name);
  await refreshPages();
  const from = readJson(fromFile(draft), From), chat = thisSession();
  if (from?.chat && chat && from.chat !== chat) {
    const at = new Date(from.at).toLocaleString("sv-SE").slice(0, 16);
    throw new Error(tr(`ร่างของหน้า ${name} เป็นของอีกแชท เริ่มเมื่อ ${at}${choosing(draft)} · อย่าแตะไฟล์ในร่างนี้ ถามเจ้าของก่อนว่าจะทำในแชทนั้นให้จบ หรือรับร่างมาทำต่อที่นี่ด้วย page take ${name}`, `the draft of the page ${name} belongs to another chat, started ${at}${choosing(draft)} · leave its files alone, and ask the owner: finish it in that chat first, or bring it here with page take ${name}`));
  }
  return { draft, from, chat };
}

export async function claimDraft(name: string): Promise<string> {
  const { draft, from, chat } = await openDraft(name);
  if (from && chat && from.chat !== chat) writeJson(fromFile(draft), { ...from, chat });
  return draft;
}

export async function takeDraft(name: string): Promise<string[]> {
  const chat = thisSession();
  if (!chat) throw new Error(tr("ใช้ page take ได้จากใน session ของ Claude Code เท่านั้น (ไม่พบ CLAUDE_CODE_SESSION_ID)", "page take works only inside a Claude Code session (no CLAUDE_CODE_SESSION_ID)"));
  const draft = mustBeDraft(name);
  await refreshPages();
  const from = readJson(fromFile(draft), From);
  if (!from) throw new Error(tr(`อ่าน ${FROM} ของร่าง ${name} ไม่ได้ จึงไม่รู้ว่าร่างเป็นของแชทไหน: เก็บสิ่งที่ทำไว้ ทิ้งด้วย page drop ${name} แล้วเริ่มใหม่`, `the ${FROM} of the draft of ${name} cannot be read, so it belongs to no chat: put your part aside, drop it with page drop ${name} and start again`));
  writeJson(fromFile(draft), { ...from, chat });
  return [`profile/pages/${draft}/`, ...choicesIn(draft)];
}

export async function startDraft(name: string, example?: string): Promise<string[]> {
  const draft = draftOf(name);
  const examples = [WHOLE, ...readdirSync(EXAMPLES)];
  if (name.startsWith(DRAFT) || !PAGE_NAME.test(draft)) throw new Error(tr(`ใช้ชื่อ ${name} ทำร่างไม่ได้`, `${name} cannot be the name of a draft`));
  if (existsSync(pageDir(draft))) {
    const { from, chat } = await openDraft(name);
    if (chat && !from?.chat) throw new Error(tr(`มีร่างของ ${name} อยู่แล้ว${choosing(draft)} และยังไม่เป็นของแชทไหน: ถามเจ้าของก่อน แล้วพิมพ์ page take ${name} ก่อนแตะไฟล์เพื่อทำต่อที่นี่ หรือทิ้งด้วย page drop ${name}`, `there is a draft of ${name} already${choosing(draft)}, and it belongs to no chat yet: ask the owner, then run page take ${name} before you touch its files to go on with it here, or drop it with page drop ${name}`));
    throw new Error(tr(`มีร่างของ ${name} อยู่แล้ว: ทำต่อ หรือทิ้งด้วย page drop ${name}`, `there is a draft of ${name} already: go on with it, or drop it with page drop ${name}`));
  }
  if (example !== undefined && !examples.includes(example)) throw new Error(tr(`ไม่มีตัวอย่างชื่อ ${example} · มี: ${examples.join(", ")}`, `there is no example named ${example} · there are: ${examples.join(", ")}`));
  await refreshPages();
  const hasPage = existsSync(pageDir(name));
  if (hasPage && example !== undefined) throw new Error(tr(`มีหน้า ${name} อยู่แล้ว: ร่างต่อจากหน้านั้น หรือใช้ชื่ออื่นสำหรับตัวอย่าง ${example}`, `there is a page ${name} already: draft on top of it, or give the example ${example} another name`));
  if (hasPage) cpSync(pageDir(name), pageDir(draft), { recursive: true });
  else {
    for (const from of example === WHOLE ? [join(SKILL, WHOLE)] : [STARTER, ...(example ? [join(EXAMPLES, example)] : [])]) cpSync(from, pageDir(draft), { recursive: true });
    if (!example || example === WHOLE) {
      const file = pageFile(draft), title = `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;
      writeFileSync(file, readFileSync(file, "utf8").replace('title: "Home"', () => `title: ${JSON.stringify(title)}`));
    }
  }
  if (hasPage) carrySources(name, draft);
  const now = hasPage ? filesIn(pageDir(name)) : null;
  writeJson(fromFile(draft), { page: now && contentOf(now), at: Date.now(), keys: [...(now?.keys() ?? [])].filter((file) => !isCode(file)), chat: thisSession() });
  await refreshPages();
  return [
    `profile/pages/${draft}/`,
    hasPage
      ? tr(`สำเนาของหน้า ${name} พร้อมข้อมูลและสิ่งที่จำไว้ หน้าจริงยังไม่ถูกแตะ`, `a copy of the page ${name} with its data and memory; the page itself is not touched`)
      : tr(`หน้าใหม่จาก${example ? `ตัวอย่าง ${example}` : "โครงเปล่า"}`, `a new page from ${example ? `the example ${example}` : "the empty starter"}`),
  ];
}

const namesOf = (m: Manifest | null) => (m ? [...m.uses, ...m.can, ...m.on, ...m.sources.map((s) => s.name), ...m.actions.map((a) => a.name)] : []);
const lostFrom = (was: Manifest, next: Manifest): string[] => {
  return [...(was.title === next.title ? [] : ["title"]), ...namesOf(was).filter((n) => !namesOf(next).includes(n))].map((n) => `page.ts:${n}`);
};
const textOf = (text: string) => Buffer.from(text).toString("base64");
const widgetsIn = (items: string[]) => items.filter((item) => !isHeading(item));
const widgetFiles = (id: string) => [`widgets/${id}.js`, `widgets/${id}.css`];

type Files = Map<string, string>;
function picked(files: Files, { layout, options, drawings }: Widgets, letter: string, now: Files): { files: Files; ids: string[] } {
  const option = options[letter];
  if (!option) throw new Error(tr(`ร่างนี้ไม่มีแบบ ${letter} · มี: ${Object.keys(options).join(", ") || "-"}`, `this draft has no option ${letter} · it has: ${Object.keys(options).join(", ") || "-"}`));
  if ("layout" in option && option.layout.includes(NEW)) throw new Error(tr(`แบบ ${letter} มี "${NEW}" อยู่ใน layout ของตัวเอง ใส่ชื่อ widget จริงแทน`, `the layout of option ${letter} holds "${NEW}": name the widget itself`));
  const ids = "layout" in option ? option.layout : layout.map((id) => (id === NEW ? option.widget : id));
  if ("widget" in option && !ids.includes(option.widget)) throw new Error(tr(`ใน layout ไม่มี "${NEW}" จึงไม่รู้ว่าจะวาง ${option.widget} ตรงไหน`, `the layout has no "${NEW}", so there is no place for ${option.widget}`));
  const others = Object.values(options).flatMap((o) => ("widget" in o ? [o.widget] : o.layout.filter((id) => drawings.includes(id))).filter((id) => !ids.includes(id)).flatMap(widgetFiles));
  const left = [...files].filter(([file]) => !others.includes(file) || now.has(file));
  return { ids, files: new Map([...left, ["layout.js", textOf(`export const layout = ${JSON.stringify(ids)};\nexport const options = {};\n`)]]) };
}

type Plan = { draft: string; hasPage: boolean; next: Files; now: Files; from: z.infer<typeof From> | null; added: string[]; changed: string[]; gone: string[]; lost: string[]; ids: { now: string[]; next: string[] }; unasked: string[]; gains: { reads: string[]; can: string[]; asks: string[]; unconfirmed: string[]; hears: string[] } };

async function planDraft(name: string, letter: string | null): Promise<Plan> {
  const draft = await claimDraft(name);
  const stopped = readPages().paused.find((p) => p.name === draft);
  if (stopped) throw new Error(tr(`ร่างยังใช้ไม่ได้: ${stopped.why} · ${stopped.file}`, `the draft does not work yet: ${stopped.why} · ${stopped.file}`));
  const [was, will] = [manifestOf(name), manifestOf(draft)];
  const hasPage = existsSync(pageDir(name));
  const now: Files = hasPage ? filesIn(pageDir(name)) : new Map();
  const drawn = filesIn(pageDir(draft));
  const widgets = will?.widgets ?? null;
  if (letter !== null && !widgets) throw new Error(tr("ร่างนี้ไม่มีแบบให้เลือกใน layout.js", "this draft has no options in layout.js"));
  if (letter === null && widgets && (Object.keys(widgets.options).length || widgets.layout.includes(NEW))) throw new Error(tr(`layout.js ยังมีตัวเลือกอยู่: เติมตัวอักษรของแบบที่เจ้าของเลือก เช่น page keep ${name} a`, `layout.js still has options: add the letter of the one the owner picked, as in page keep ${name} a`));
  const { files: next, ids } = letter !== null && widgets ? picked(drawn, widgets, letter, now) : { files: drawn, ids: widgets?.layout ?? [] };
  const drawings = ids.filter((id) => widgets?.drawings.includes(id));
  if (drawings.length) throw new Error(tr(`${drawings.join(", ")} ยังเป็นแค่ภาพวาด: ทำให้ใช้ได้จริงก่อน แล้วเอาบรรทัด isDrawing ออก`, `${drawings.join(", ")} is only a drawing: make it work first, then take out its isDrawing line`));
  const empty = will?.widgets ? widgetsIn(ids).filter((id) => !next.has(`widgets/${id}.js`) && !was?.widgets?.layout.includes(id)) : [];
  if (empty.length) throw new Error(tr(`ยังไม่มีไฟล์ของ ${empty.join(", ")} ใน widgets/`, `there is no file for ${empty.join(", ")} in widgets/`));
  const from = readJson(join(pageDir(draft), FROM), From);
  const isHalfDone = from?.page === null && [...now].every(([file, text]) => next.get(file) === text);
  if (hasPage && !isHalfDone && from?.page !== contentOf(now)) throw new Error(tr(`หน้า ${name} ถูกแก้หลังจากเริ่มร่าง จึงไม่เขียนทับ: เก็บสิ่งที่ทำไว้ แล้วเริ่มร่างใหม่จากหน้าปัจจุบัน`, `the page ${name} was changed after this draft was started, so it is not overwritten: put your part aside and start a new draft from the page as it is`));
  const code = (files: Files) => [...files.keys()].filter(isCode);
  const added = code(next).filter((f) => !now.has(f));
  const changed = code(next).filter((f) => now.has(f) && now.get(f) !== next.get(f));
  const gone = code(now).filter((f) => !next.has(f));
  const idsNow = (was?.widgets?.layout ?? []).filter((id) => id !== NEW);
  const offPage = widgetsIn(idsNow).filter((id) => !ids.includes(id)).map((id) => `widgets/${id}.js`);
  const lost = was && will ? lostFrom(was, will) : [];
  const isReplaced = Boolean(was && will && was.widgets && !will.widgets);
  const gains = {
    reads: (will?.uses ?? []).filter((n) => !was?.uses.includes(n)),
    can: (will ? [...will.can, ...will.actions.map((a) => a.name)] : []).filter((n) => !namesOf(was).includes(n)),
    asks: (will?.sources ?? []).filter((s) => s.isAsk && !was?.sources.some((old) => old.name === s.name && old.isAsk)).map((s) => s.name),
    unconfirmed: (will?.actions ?? []).filter((a) => !a.confirm && was?.actions.some((old) => old.name === a.name && old.confirm)).map((a) => a.label),
    hears: (will?.on ?? []).filter((n) => !was?.on.includes(n)),
  };
  return { gains, draft, hasPage, next, now, from, added, changed, gone, lost, ids: { now: idsNow, next: ids }, unasked: [...new Set([...changed.filter((f) => !ALWAYS_CHANGES.includes(f)), ...(isReplaced ? ["index.html"] : []), ...gone, ...offPage, ...lost])] };
}

const TASTE = join(PAGES_DIR, "taste.md");
function writeTaste(name: string, letter: string, options: Layout["options"]) {
  const says = (o?: { says: string }) => `"${(o?.says ?? "").replace(/\s+/g, " ").trim()}"`;
  const others = Object.entries(options).filter(([l]) => l !== letter).map(([, o]) => says(o));
  const line = `- ${new Date().toLocaleDateString("sv-SE")} · ${name}: ${tr("เลือก", "picked")} ${says(options[letter])}${others.length ? ` · ${tr("ไม่เลือก", "not")} ${others.join(", ")}` : ""}`;
  appendFileSync(TASTE, `${existsSync(TASTE) ? "" : "# Taste\n\n"}${line}\n`);
}

export async function pickOption(name: string, letter: string): Promise<string[]> {
  const draft = await claimDraft(name);
  const widgets = manifestOf(draft)?.widgets;
  if (!widgets) throw new Error(tr("ร่างนี้ไม่มีแบบให้เลือกใน layout.js", "this draft has no options in layout.js"));
  const drawn = filesIn(pageDir(draft));
  const { files, ids } = picked(drawn, widgets, letter, existsSync(pageDir(name)) ? filesIn(pageDir(name)) : new Map());
  const left = [...drawn.keys()].filter((file) => !files.has(file));
  const rounds = join(ROOT, "state/drawings", name), round = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const aside = join(rounds, round);
  for (const file of left) {
    if (isCode(file)) writeInto(aside, file, drawn.get(file) ?? "");
    rmSync(join(pageDir(draft), file), { force: true });
  }
  if (existsSync(rounds)) for (const old of readdirSync(rounds).toSorted().slice(0, -ROUNDS_KEPT)) rmSync(join(rounds, old), { recursive: true, force: true });
  writeFileSync(join(pageDir(draft), "layout.js"), Buffer.from(files.get("layout.js") ?? "", "base64"));
  writeTaste(name, letter, widgets.options);
  await refreshPages();
  const drawings = ids.filter((id) => widgets.drawings.includes(id));
  return [`layout: ${ids.join(", ")}`, ...(left.length ? [tr(`แบบที่ไม่ได้เลือกเก็บไว้ที่ state/drawings/${name}/${round}/ เผื่อเปลี่ยนใจ`, `the drawings that were not picked are in state/drawings/${name}/${round}/, in case they change their mind`)] : []), ...(drawings.length ? [tr(`ทำ ${drawings.join(", ")} ให้ใช้ได้จริง แล้วเอาบรรทัด isDrawing ออก`, `make ${drawings.join(", ")} work, then take out its isDrawing line`)] : [])];
}

const named = (files: string[]) => [...new Set(files.flatMap((f) => /^widgets\/([\w-]+)\.(?:js|css)$/.exec(f)?.[1] ?? []))].join(", ");
function reasonOf({ added, changed, gone }: Plan): string {
  const [more, other, less] = [added, changed, gone].map(named);
  if (more) return tr(`เพิ่ม ${more}`, `add ${more}`);
  if (other || changed.length) return tr(`แก้ ${other || changed.join(", ")}`, `change ${other || changed.join(", ")}`);
  if (less) return tr(`เอา ${less} ออก`, `take out ${less}`);
  return tr("เอาร่างมาใช้", "use the draft");
}

function powersOf({ reads, can, asks, unconfirmed, hears }: Plan["gains"]): string[] {
  const list = (label: string, names: string[]) => (names.length ? [`${label}: ${names.join(", ")}`] : []);
  return [
    ...list(tr("อ่านเพิ่ม", "now reads"), reads),
    ...list(tr("ทำได้เพิ่ม", "may now do"), can),
    ...list(tr("Claude จะค้นอินเทอร์เน็ตให้เอง", "Claude will search the internet for"), asks),
    ...list(tr("ทำงานเองเมื่อมี", "does something by itself on"), hears),
    ...list(tr("ไม่ถามก่อนกดแล้ว", "no longer asks before"), unconfirmed),
  ];
}

function carryArrangement(name: string, draft: string, { now, next }: Plan["ids"]) {
  const [before, saved] = [draft, name].map((page) => Arranged.safeParse(getStored(page, ARRANGED)).data);
  if (!saved || !next.length || saved.order.join() === before?.order.join()) return;
  const moved = carried(next, arrangedOn(now, before), saved);
  if (moved !== saved) setStored(name, ARRANGED, moved);
}

export async function keepDraft(name: string, letter: string | null, allowed: string[]): Promise<string[]> {
  const plan = await planDraft(name, letter);
  const { draft, hasPage, next, now, from, added, changed, gone, lost, ids } = plan;
  const unasked = plan.unasked.filter((f) => !allowed.includes(f));
  const command = ["page keep", name, ...(letter === null ? [] : [letter]), ...unasked].join(" ");
  if (unasked.length) throw new Error(tr(`ของเดิมในหน้า ${name} จะเปลี่ยนหรือหายไป: ${unasked.join(", ")} · ถ้าเจ้าของขอเอง ให้ต่อท้ายชื่อไฟล์: ${command} · ถ้าไม่ได้ขอ เอาของเดิมกลับมาก่อน`, `parts the page ${name} already had would change or go: ${unasked.join(", ")} · when the owner asked for it, name them: ${command} · when not, put them back first`));
  const options = manifestOf(draft)?.widgets?.options ?? {};
  const saved = hasPage ? await modSave(name, reasonOf(plan)) : null;
  for (const file of gone) rmSync(join(pageDir(name), file), { force: true });
  const memory = [...next].filter(([f, text]) => !isCode(f) && now.has(f) && now.get(f) !== text && f !== ARRANGED_FILE).map(([f]) => f);
  const isLast = (file: string) => file === "page.ts";
  const isWanted = (file: string) => isCode(file) || (!now.has(file) && !from?.keys.includes(file));
  const written = [...next].filter(([f]) => isWanted(f)).sort(([a], [b]) => Number(isLast(a)) - Number(isLast(b)));
  const brought = hasPage ? written.map(([f]) => f).filter((f) => !isCode(f)) : [];
  for (const [file, text] of written) writeInto(pageDir(name), file, text);
  if (hasPage) carryArrangement(name, draft, ids);
  await refreshPages();
  carrySources(draft, name, changed.includes("page.ts") ? from?.at : undefined);
  forget(draft);
  if (letter !== null) writeTaste(name, letter, options);
  await refreshPages();
  const list = (label: string, files: string[]) => (files.length ? [`${label}: ${files.join(", ")}`] : []);
  const off = widgetsIn(ids.now).filter((id) => !ids.next.includes(id)).map((id) => `widgets/${id}.js`).filter((file) => !gone.includes(file));
  return [
    ...(saved ? [saved.line] : [tr(`หน้า ${name} ขึ้นแล้ว มีแท็บของตัวเอง`, `the page ${name} is up, with a tab of its own`)]),
    ...(memory.length ? [tr(`ความจำที่ไม่ได้เอามา: ${memory.join(", ")} · หน้าเก็บค่าที่เจ้าของใส่ไว้ ถ้าเจ้าของขอให้เปลี่ยนค่านั้นเอง ให้เขียนไฟล์ในหน้าจริง`, `memory that was not taken: ${memory.join(", ")} · the page keeps what the owner put in; when they asked you to change that value, write the file on the page itself`)] : []),
    ...list(tr("ความจำใหม่ที่มากับร่าง ลบออกถ้าใส่ไว้แค่ลอง", "new memory that came with the draft, to be taken out if it was only for trying"), brought),
    ...list(tr("เพิ่ม", "added"), hasPage ? added : widgetsIn(ids.next).map((id) => `widgets/${id}.js`)), ...list(tr("เปลี่ยน", "changed"), changed), ...list(tr("เอาออก", "taken out"), [...new Set([...gone, ...lost])]),
    ...list(tr("ไม่อยู่บนหน้าแล้ว แต่ไฟล์ยังอยู่", "no longer on the page, its file is still there"), off),
    ...powersOf(plan.gains),
  ];
}

export async function dropDraft(name: string): Promise<void> {
  const draft = await claimDraft(name);
  forget(draft);
  await refreshPages();
}
