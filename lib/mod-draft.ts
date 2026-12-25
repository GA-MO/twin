import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { fragmentFile } from "./collector.ts";
import { tr } from "./lang.ts";
import { OPEN_DIR, readJson, writeJson } from "./mod-state.ts";
import { DRAFT, type Manifest, PAGE_NAME, pageDir, readPages, refreshPages } from "./mods.ts";
import { modSave } from "./mod-versions.ts";
import { ROOT } from "./profile.ts";

const SKILL = join(ROOT, ".claude/skills/mod");
const STARTER = join(SKILL, "starter");
const EXAMPLES = join(SKILL, "examples");
const FROM = ".draft.json";
const NEW = "new";
const ALWAYS_CHANGES = ["page.ts", "layout.js"];
const STORE = "store/";

const From = z.object({ page: z.string().nullable(), at: z.number(), keys: z.array(z.string()) });
const Fragment = z.looseObject({ name: z.string(), dir: z.string(), ranAt: z.string() });
export const draftOf = (name: string) => `${DRAFT}${name}`;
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

function carrySources(from: string, to: string, newerThan = Infinity) {
  for (const source of manifestOf(from)?.sources ?? []) {
    const [old, own] = [`${from}.${source.name}`, `${to}.${source.name}`];
    const last = readJson(fragmentFile(old), Fragment);
    const isNewer = last !== null && Date.parse(last.ranAt) > newerThan;
    if (last && (isNewer || !existsSync(fragmentFile(own)))) writeJson(fragmentFile(own), { ...last, name: own, dir: last.dir.replace(old, own) });
    if (!existsSync(foundFile(old)) || (!isNewer && existsSync(foundFile(own)))) continue;
    mkdirSync(dirname(foundFile(own)), { recursive: true });
    cpSync(foundFile(old), foundFile(own));
  }
}

function forget(draft: string) {
  for (const dir of new Set([fragmentFile(draft), foundFile(draft)].map(dirname)))
    if (existsSync(dir)) for (const file of readdirSync(dir)) if (file.startsWith(`${draft}.`)) rmSync(join(dir, file), { force: true });
  rmSync(pageDir(draft), { recursive: true, force: true });
}

function mustBeDraft(name: string): string {
  const draft = draftOf(name);
  if (!existsSync(pageDir(draft))) throw new Error(tr(`ไม่มีร่างของหน้า ${name} · เริ่มด้วย page draft ${name}`, `there is no draft of the page ${name} · start one with page draft ${name}`));
  return draft;
}

export async function startDraft(name: string, example?: string): Promise<string[]> {
  const draft = draftOf(name);
  const examples = readdirSync(EXAMPLES);
  if (name.startsWith(DRAFT) || !PAGE_NAME.test(draft)) throw new Error(tr(`ใช้ชื่อ ${name} ทำร่างไม่ได้`, `${name} cannot be the name of a draft`));
  if (existsSync(pageDir(draft))) throw new Error(tr(`มีร่างของ ${name} อยู่แล้ว: ทำต่อ หรือทิ้งด้วย page drop ${name}`, `there is a draft of ${name} already: go on with it, or drop it with page drop ${name}`));
  if (example !== undefined && !examples.includes(example)) throw new Error(tr(`ไม่มีตัวอย่างชื่อ ${example} · มี: ${examples.join(", ")}`, `there is no example named ${example} · there are: ${examples.join(", ")}`));
  await refreshPages();
  const hasPage = existsSync(pageDir(name));
  if (hasPage && example !== undefined) throw new Error(tr(`มีหน้า ${name} อยู่แล้ว: ร่างต่อจากหน้านั้น หรือใช้ชื่ออื่นสำหรับตัวอย่าง ${example}`, `there is a page ${name} already: draft on top of it, or give the example ${example} another name`));
  if (hasPage) cpSync(pageDir(name), pageDir(draft), { recursive: true });
  else for (const from of [STARTER, ...(example ? [join(EXAMPLES, example)] : [])]) cpSync(from, pageDir(draft), { recursive: true });
  if (hasPage) carrySources(name, draft);
  const now = hasPage ? filesIn(pageDir(name)) : null;
  writeJson(join(pageDir(draft), FROM), { page: now && contentOf(now), at: Date.now(), keys: [...(now?.keys() ?? [])].filter((file) => !isCode(file)) });
  await refreshPages();
  return [
    `profile/pages/${draft}/`,
    hasPage
      ? tr(`สำเนาของหน้า ${name} พร้อมข้อมูลและสิ่งที่จำไว้ หน้าจริงยังไม่ถูกแตะ`, `a copy of the page ${name} with its data and memory; the page itself is not touched`)
      : tr(`หน้าใหม่จาก${example ? `ตัวอย่าง ${example}` : "โครงเปล่า"}`, `a new page from ${example ? `the example ${example}` : "the empty starter"}`),
  ];
}

const layoutIn = (files: Map<string, string>): string[] => {
  const text = Buffer.from(files.get("layout.js") ?? "", "base64").toString();
  return [...(/\blayout\s*=\s*\[([^\]]*)\]/.exec(text)?.[1] ?? "").matchAll(/["'`]([\w-]+)["'`]/g)].flatMap((m) => m[1] ?? []);
};
const lostFrom = (was: Manifest, next: Manifest): string[] => {
  const names = (m: Manifest) => [...m.uses, ...m.can, ...m.on, ...m.sources.map((s) => s.name), ...m.actions.map((a) => a.name)];
  return [...(was.title === next.title ? [] : ["title"]), ...names(was).filter((n) => !names(next).includes(n))].map((n) => `page.ts:${n}`);
};
const hasOptions = (files: Map<string, string>) => /\boptions\s*=\s*\{\s*[^\s}]/.test(Buffer.from(files.get("layout.js") ?? "", "base64").toString());

export async function keepDraft(name: string, allowed: string[]): Promise<string[]> {
  const draft = mustBeDraft(name);
  await refreshPages();
  const stopped = readPages().paused.find((p) => p.name === draft);
  if (stopped) throw new Error(tr(`ร่างยังใช้ไม่ได้: ${stopped.why} · ${stopped.file}`, `the draft does not work yet: ${stopped.why} · ${stopped.file}`));
  const next = filesIn(pageDir(draft));
  if (hasOptions(next) || layoutIn(next).includes(NEW)) throw new Error(tr("layout.js ยังมีตัวเลือกอยู่: ใส่แบบที่เจ้าของเลือกแทน \"new\" ลบแบบอื่นทิ้ง แล้วตั้ง options เป็น {}", 'layout.js still has options: put the one the owner picked in place of "new", delete the others and set options to {}'));
  const hasPage = existsSync(pageDir(name));
  const now = hasPage ? filesIn(pageDir(name)) : new Map<string, string>();
  const from = readJson(join(pageDir(draft), FROM), From);
  const isHalfDone = from?.page === null && [...now].every(([file, text]) => next.get(file) === text);
  if (hasPage && !isHalfDone && from?.page !== contentOf(now)) throw new Error(tr(`หน้า ${name} ถูกแก้หลังจากเริ่มร่าง จึงไม่เขียนทับ: เก็บสิ่งที่ทำไว้ แล้วเริ่มร่างใหม่จากหน้าปัจจุบัน`, `the page ${name} was changed after this draft was started, so it is not overwritten: put your part aside and start a new draft from the page as it is`));
  const code = (files: Map<string, string>) => [...files.keys()].filter(isCode);
  const added = code(next).filter((f) => !now.has(f));
  const changed = code(next).filter((f) => now.has(f) && now.get(f) !== next.get(f));
  const gone = code(now).filter((f) => !next.has(f));
  const offPage = layoutIn(now).filter((id) => id !== NEW && !layoutIn(next).includes(id)).map((id) => `widgets/${id}.js`);
  const [was, will] = [manifestOf(name), manifestOf(draft)];
  const lost = was && will ? lostFrom(was, will) : [];
  const unasked = [...new Set([...changed.filter((f) => !ALWAYS_CHANGES.includes(f)), ...gone, ...offPage, ...lost])].filter((f) => !allowed.includes(f));
  if (unasked.length) throw new Error(tr(`ของเดิมในหน้า ${name} จะเปลี่ยนหรือหายไป: ${unasked.join(", ")} · ถ้าเจ้าของขอเอง ให้ต่อท้ายชื่อไฟล์: page keep ${name} ${unasked.join(" ")} · ถ้าไม่ได้ขอ เอาของเดิมกลับมาก่อน`, `parts the page ${name} already had would change or go: ${unasked.join(", ")} · when the owner asked for it, name them: page keep ${name} ${unasked.join(" ")} · when not, put them back first`));
  const lines = hasPage ? [await modSave(name, tr("เอาร่างมาใช้", "use the draft"))] : [];
  for (const file of gone) rmSync(join(pageDir(name), file), { force: true });
  const isLast = (file: string) => file === "page.ts";
  const isWanted = (file: string) => isCode(file) || (!now.has(file) && !from?.keys.includes(file));
  for (const file of [...next.keys()].filter(isWanted).sort((a, b) => Number(isLast(a)) - Number(isLast(b)))) cpSync(join(pageDir(draft), file), join(pageDir(name), file), { recursive: true });
  await refreshPages();
  carrySources(draft, name, changed.includes("page.ts") ? from?.at : undefined);
  forget(draft);
  await refreshPages();
  const list = (label: string, files: string[]) => (files.length ? [`${label}: ${files.join(", ")}`] : []);
  return [...lines, ...list(tr("เพิ่ม", "added"), hasPage ? added : []), ...list(tr("เปลี่ยน", "changed"), changed), ...list(tr("เอาออก", "taken out"), [...new Set([...gone, ...offPage, ...lost])])];
}

export async function dropDraft(name: string): Promise<void> {
  const draft = mustBeDraft(name);
  await refreshPages();
  forget(draft);
  await refreshPages();
}
