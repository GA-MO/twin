import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { removeDir, SLOW, systemPath, workDir } from "./system.ts";

const SOURCE = dirname(import.meta.dir);
const NEXT = "99.0.0";
const TAGS = ["v0.8.1", "v0.7.1", "v0.6.1"];

const works: string[] = [];
afterAll(() => works.forEach(removeDir));

const run = (cwd: string, cmd: string[], env: Record<string, string | undefined> = process.env) => {
  const r = Bun.spawnSync(cmd, { cwd, env, stdin: "ignore" });
  return { code: r.exitCode, out: r.stdout.toString().trim(), err: r.stderr.toString().trim() };
};
const isHere = (tag: string) => run(SOURCE, ["git", "rev-parse", "-q", "--verify", `${tag}^{commit}`]).code === 0;
const fetched = (tag: string) => isHere(tag) || (!!process.env["CI"] && run(SOURCE, ["git", "fetch", "-q", "--depth=1", "origin", `refs/tags/${tag}:refs/tags/${tag}`]).code === 0);

for (const tag of TAGS)
  test.skipIf(!fetched(tag))(`a twin made with ${tag} updates itself to this version with everything of the owner's in place, makes its first page, and can go back and forth`, () => {
    const work = workDir("twin-old-");
    works.push(work);
    const [origin, repo, author, home] = [join(work, "origin.git"), join(work, "repo"), join(work, "author"), join(work, "home")];
    for (const dir of [".claude", "AppData/Local", "AppData/Roaming"]) mkdirSync(join(home, dir), { recursive: true });
    const cache = run(SOURCE, [process.execPath, "pm", "cache"]).out;
    const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData/Local"), PATH: systemPath(dirname(process.execPath)), BUN_INSTALL_CACHE_DIR: cache, CLAUDE_CODE_SESSION_ID: "", TWIN_LANG: "en", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    const must = (cwd: string, ...cmd: string[]) => {
      const r = run(cwd, cmd, env);
      if (r.code !== 0) throw new Error(`${cmd.join(" ")}: ${r.err || r.out}`);
      return r.out;
    };
    const twin = (...args: string[]) => must(repo, process.execPath, "twin.ts", ...args);
    const install = () => must(repo, process.execPath, "install", "--frozen-lockfile");
    const write = (path: string, text: string) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    };
    const filesIn = (...dirs: string[]) => Object.fromEntries(dirs.flatMap((dir) => (existsSync(join(repo, dir)) ? readdirSync(join(repo, dir), { recursive: true, withFileTypes: true }) : []).filter((e) => e.isFile()).map((e) => [relative(repo, join(e.parentPath, e.name)), Bun.hash(readFileSync(join(e.parentPath, e.name))).toString()])));
    const take = (tree: string) => {
      const index = { ...env, GIT_INDEX_FILE: join(work, "index") };
      if (existsSync(join(author, ".git"))) must(author, "git", "rm", "-rq", "--ignore-unmatch", ".");
      for (const cmd of [["git", "read-tree", tree], ["git", "checkout-index", "-a", "-f", `--prefix=${author.replaceAll("\\", "/")}/`]]) {
        const r = run(SOURCE, cmd, index);
        if (r.code !== 0) throw new Error(`${cmd.join(" ")}: ${r.err}`);
      }
    };

    mkdirSync(author);
    must(work, "git", "init", "-q", "--bare", "-b", "main", origin);
    take(tag);
    must(author, "git", "init", "-q", "-b", "main");
    must(author, "git", "add", "-A");
    must(author, "git", "commit", "-qm", tag);
    must(author, "git", "push", "-q", origin, "main");
    must(work, "git", "clone", "-q", origin, repo);
    install();
    twin("setup", "nova", "--no-schedule", "--no-doctor", "--no-sync");
    write("notes/2026-01-02-tea.md", "---\nkind: todo\nstatus: open\n---\n# Buy tea\n");
    write("profile/CLAUDE.md", "Always say hello.\n");
    write("profile/taste.md", "# Taste\n");
    write("profile/commands/hi.ts", `import { defineCommand } from "../../lib/command.ts";\nexport default defineCommand({ help: "hi", run: async () => console.log("hi there") });\n`);
    twin("sync");
    const old = must(repo, "git", "rev-parse", "HEAD"), before = filesIn("profile", "notes", "journal");

    take("HEAD");
    const pkg = join(author, "package.json");
    writeFileSync(pkg, readFileSync(pkg, "utf8").replace(/"version": "[^"]+"/, `"version": "${NEXT}"`));
    must(author, "git", "add", "-A");
    must(author, "git", "commit", "-qm", NEXT);
    must(author, "git", "push", "-q", origin, "main");
    twin("update");
    expect(JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).version).toBe(NEXT);
    expect(filesIn("profile", "notes", "journal")).toMatchObject(before);
    expect(twin("hi")).toBe("hi there");
    expect(twin("todo")).toContain("Buy tea");
    expect(twin("brief")).toContain("nova");

    twin("page", "draft", "home");
    write("profile/pages/draft-home/widgets/tea.js", `import { fill, html } from "../_twin/kit.js";\nexport const title = "Tea";\nexport const size = "s";\nexport const draw = (w) => fill(w.front, html\`<p>tea</p>\`);\n`);
    write("profile/pages/draft-home/layout.js", `export const layout = ["tea"];\nexport const options = {};\n`);
    twin("page", "keep", "home");
    write("profile/pages/home/store/cups.json", `{"twin":1,"at":5,"value":3}`);
    const pages = filesIn("profile/pages");
    must(repo, "git", "reset", "-q", "--hard", old);
    install();
    twin("setup", "--no-sync");
    twin("brief");
    twin("update");
    expect(filesIn("profile/pages")).toEqual(pages);
    expect(twin("page")).toContain("Home");
  }, 180_000 * SLOW);
