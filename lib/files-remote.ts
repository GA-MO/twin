import { z } from "zod";
import { BACKUP_REMOTE, git, identity, must, NETWORK_MS, REJECTED, ROUNDS } from "./backup.ts";
import { tr } from "./lang.ts";
import { ROOT } from "./profile.ts";

const FILES_REF = "refs/twin/files";
const FILES_BRANCH = "refs/heads/twin-files";
const INDEX_FILE = "index.json";
const TRANSFER_MS = 60 * 60_000;
const RELEASE_HOLDS = 900;

export const Sha = z.string().regex(/^[0-9a-f]{64}$/);
export const Stored = z.object({ size: z.int().nonnegative(), pack: z.string().regex(/^\d{4}-\d{2}(-\d+)?\/[0-9a-f]{12}\.tar$/) });
export const isSafePath = (path: string) => path.startsWith("notes/") && !path.includes("\\") && path.split("/").every((part) => part !== "" && !part.startsWith("."));

const Index = z.object({ version: z.literal(1), files: z.record(z.string().refine(isSafePath), Sha), stored: z.record(Sha, Stored) });
export type Index = z.infer<typeof Index>;

export const isKnownPast = async (tip: string | null, now: string | null) => tip !== null && now !== null && (await git(["merge-base", "--is-ancestor", tip, now])).ok;

export type Remote = { tip: string | null; index: Index };

export async function fetchIndex(): Promise<Remote> {
  const r = await git(["fetch", "-q", "--no-tags", BACKUP_REMOTE, `+${FILES_BRANCH}:${FILES_REF}`], { timeout: NETWORK_MS });
  if (!r.ok && /couldn't find remote ref/i.test(r.err)) return { tip: null, index: { version: 1, files: {}, stored: {} } };
  if (!r.ok) throw new Error(r.why);
  const index = Index.safeParse(JSON.parse((await must("show", ["show", `${FILES_REF}:${INDEX_FILE}`])).text));
  if (!index.success) throw new Error(tr("อ่านรายการรูปในที่สำรองไม่ได้: อัปเดต twin ทุกเครื่องให้เป็นรุ่นเดียวกัน", "cannot read the list of pictures in the backup: update twin to the same version on every computer"));
  return { tip: (await must("rev-parse", ["rev-parse", FILES_REF])).text.trim(), index: index.data };
}

export async function publish(base: string | null, change: (latest: Index) => void): Promise<Remote> {
  for (let round = 1; ; round++) {
    const { tip, index } = await fetchIndex();
    if (base && !(await isKnownPast(base, tip))) throw new Error(tr("รายการรูปบน GitHub ถูกลบหรือสร้างใหม่ระหว่าง sync รอบหน้าจะเริ่มเทียบใหม่", "the list of pictures on GitHub was removed or replaced during the sync; the next one compares from the start"));
    change(index);
    const blob = (await must("hash-object", ["hash-object", "-w", "--stdin"], { stdin: `${JSON.stringify(index, null, 1)}\n` })).text.trim();
    const tree = (await must("mktree", ["mktree"], { stdin: `100644 blob ${blob}\t${INDEX_FILE}\n` })).text.trim();
    const commit = (await must("commit-tree", ["commit-tree", tree, ...(tip ? ["-p", tip] : []), "-m", "files"], { env: await identity() })).text.trim();
    const push = await git(["push", "--porcelain", BACKUP_REMOTE, `${commit}:${FILES_BRANCH}`], { timeout: NETWORK_MS });
    if (push.ok) return { tip: commit, index };
    if (round === ROUNDS || !REJECTED.test(push.text + push.why)) throw new Error(push.why);
  }
}

export async function repoOnGithub(): Promise<string | null> {
  const url = (await git(["config", "--get", `remote.${BACKUP_REMOTE}.url`])).text.trim();
  return /^(?:https:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1] ?? null;
}

export async function keepTagsApart() {
  const key = `remote.${BACKUP_REMOTE}.tagOpt`;
  if ((await git(["config", "--get", key])).text.trim() !== "--no-tags") await must("config", ["config", key, "--no-tags"]);
}

async function run(cmd: string[], cwd: string, timeout: number) {
  const p = Bun.spawn(cmd, { cwd, env: { ...process.env, COPYFILE_DISABLE: "1", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, out, why: err.trim().split("\n")[0] || `${cmd[0]} ${cmd[1]} exit ${code}` };
}

export async function tar(args: string[], cwd: string) {
  const r = await run(["tar", ...(process.platform === "darwin" ? ["--no-xattrs"] : []), ...args], cwd, TRANSFER_MS);
  if (!r.ok) throw new Error(r.why);
}

const tagOf = (release: string) => `twin-files-${release}`;
const partsOf = (pack: string) => {
  const [release = "", name = ""] = pack.split("/");
  return { release, name };
};
const isMissing = (why: string) => /not found/i.test(why);

export function newPack(index: Index): string {
  const packs = new Set(Object.values(index.stored).map((s) => s.pack));
  const month = new Date().toISOString().slice(0, 7);
  for (let part = 1; ; part++) {
    const release = part === 1 ? month : `${month}-${part}`;
    if ([...packs].filter((p) => partsOf(p).release === release).length < RELEASE_HOLDS) return `${release}/${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}.tar`;
  }
}

export type Store = {
  put(pack: string, folder: string): Promise<void>;
  get(pack: string, folder: string): Promise<string>;
  missing(index: Index): Promise<Set<string>>;
};

export async function openStore(slug: string): Promise<Store> {
  if (!Bun.which("gh")) throw new Error(tr("ต้องมีคำสั่ง gh: ติดตั้งจาก cli.github.com แล้วรัน gh auth login", "the gh command is needed: install it from cli.github.com, then run gh auth login"));
  const repo = `github.com/${slug}`;
  const seen = await run(["gh", "repo", "view", repo, "--json", "isPrivate"], ROOT, NETWORK_MS);
  if (!seen.ok) throw new Error(tr(`gh เปิด ${slug} ไม่ได้ (${seen.why}): รัน gh auth login ด้วยบัญชีที่เข้า repo นี้ได้`, `gh cannot open ${slug} (${seen.why}): run gh auth login with an account that can`));
  if (!z.object({ isPrivate: z.boolean() }).parse(JSON.parse(seen.out)).isPrivate) throw new Error(tr(`${slug} เป็น repo สาธารณะ จึงไม่ส่งรูปขึ้นไป`, `${slug} is a public repo, so no pictures are sent to it`));
  return {
    async put(pack, folder) {
      const { release, name } = partsOf(pack);
      const tag = tagOf(release);
      const upload = () => run(["gh", "release", "upload", tag, name, "--repo", repo, "--clobber"], folder, TRANSFER_MS);
      const first = await upload();
      if (first.ok) return;
      if (!isMissing(first.why)) throw new Error(first.why);
      const made = await run(["gh", "release", "create", tag, "--repo", repo, "--latest=false", "--title", tag, "--notes", "Images and video from notes/, kept by twin. Each pack holds many files, so do not delete one by hand. index.json on the branch twin-files says which file is in which pack."], folder, NETWORK_MS);
      const second = await upload();
      if (!second.ok) throw new Error(made.ok ? second.why : made.why);
    },
    async get(pack, folder) {
      const { release, name } = partsOf(pack);
      const r = await run(["gh", "release", "download", tagOf(release), "--repo", repo, "--pattern", name, "--dir", "."], folder, TRANSFER_MS);
      if (!r.ok) throw new Error(r.why);
      return name;
    },
    async missing(index) {
      const packs = [...new Set(Object.values(index.stored).map((s) => s.pack))];
      const gone = new Set<string>();
      for (const release of new Set(packs.map((p) => partsOf(p).release))) {
        const r = await run(["gh", "release", "view", tagOf(release), "--repo", repo, "--json", "assets"], ROOT, NETWORK_MS);
        if (!r.ok && !isMissing(r.why)) throw new Error(r.why);
        const assets = r.ok ? z.object({ assets: z.array(z.object({ name: z.string(), state: z.string() })) }).parse(JSON.parse(r.out)).assets : [];
        const there = new Set(assets.filter((a) => a.state === "uploaded").map((a) => `${release}/${a.name}`));
        for (const p of packs) if (partsOf(p).release === release && !there.has(p)) gone.add(p);
      }
      return gone;
    },
  };
}
