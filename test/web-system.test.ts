import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canLinkFiles, isWindows, SLOW, stub, systemPath } from "./system.ts";
import { freePort, webFixture, type WebFixture, type WebServer } from "./web-fixture.ts";

let s: WebFixture;
let web: WebServer;

beforeAll(async () => {
  s = webFixture();
  web = await s.serve();
}, 60_000 * SLOW);

afterAll(async () => {
  await web.stop();
  s.remove();
});

test.if(canLinkFiles)("a note shows the pictures, videos and sounds in its own folder, and no path reaches anything else", async () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const put = (path: string, body: string | Buffer) => {
    mkdirSync(dirname(join(s.repo, path)), { recursive: true });
    writeFileSync(join(s.repo, path), body);
  };
  s.write("notes/2026-03-01-boat.md", "---\nkind: fact\n---\n# Boat\n\nThe hull: `shots/hull.png`, the sea: sea 2.mp4");
  s.write("notes/2026-03-02-dry.md", "---\nkind: fact\n---\n# Dry\n\nnothing");
  for (const f of ["10.png", "2.png", "shots/hull.png", "shots/spare.png", "node_modules/x/logo.png", ".hidden.png", "broken.png"]) put(`notes/2026-03-01-boat/${f}`, f === "broken.png" ? "not a picture" : PNG);
  put("notes/2026-03-01-boat/sea 2.mp4", "0123456789");
  for (const f of ["page.html", "run.js", "plan.md"]) put(`notes/2026-03-01-boat/${f}`, "x");
  put("notes/2026-03-01-boat/table.csv", "a,b\n1,2");
  put("notes/2026-03-01-boat/art.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  put("secret.png", PNG);
  symlinkSync(join(s.repo, "secret.png"), join(s.repo, "notes/2026-03-01-boat/link.png"));
  symlinkSync(s.repo, join(s.repo, "notes/2026-03-01-boat/up"));
  symlinkSync(".hidden.png", join(s.repo, "notes/2026-03-01-boat/seen.png"));
  s.write("notes/2026-03-03-linked.md", "---\nkind: fact\n---\n# Linked\n\nx");
  symlinkSync(join(s.repo, "notes/2026-03-01-boat"), join(s.repo, "notes/2026-03-03-linked"));

  const boat = await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json();
  expect(boat.media.map((m: { name: string }) => m.name)).toEqual(["2.png", "10.png", "art.svg", "broken.png", "sea 2.mp4", "shots/hull.png"]);
  expect(boat.more).toBe(1);
  expect(boat.note.media).toEqual({ image: 4, video: 1, audio: 0 });
  expect(boat.html).toContain('data-media="5">shots/hull.png</button>');
  expect(boat.html).toContain('data-media="4">sea 2.mp4</button>');
  expect(await (await fetch(`${web.url}/api/note/2026-03-02-dry.md`)).json()).toMatchObject({ media: [], more: 0 });
  expect(await (await fetch(`${web.url}/api/note/2026-03-03-linked.md`)).json()).toMatchObject({ media: [], more: 0 });

  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${web.url}/api/media/${path}`, { headers });
  const picture = await get("2026-03-01-boat.md/2.png");
  expect([picture.status, picture.headers.get("content-type"), (await picture.arrayBuffer()).byteLength]).toEqual([200, "image/png", PNG.length]);
  expect((await get("2026-03-01-boat.md/2.png?small")).headers.get("content-type")).toBe(typeof Bun.Image === "undefined" ? "image/png" : "image/webp");
  expect(await (await get("2026-03-01-boat.md/broken.png?small")).text()).toBe("not a picture");
  const part = await get("2026-03-01-boat.md/sea%202.mp4", { range: "bytes=3-5" });
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, "bytes 3-5/10", "345"]);
  expect((await get("2026-03-01-boat.md/art.svg")).headers.get("content-security-policy")).toMatch(/default-src 'none'.*sandbox/);
  const refused = ["", "/", "/run.js", "/table.csv", "/plan.md", "/.hidden.png", "/seen.png", "/node_modules/x/logo.png", "/link.png", "/up/secret.png", "/gone.png", "/shots", "/..%2F..%2Fsecret.png", "/%2E%2E/%2E%2E/secret.png", "/shots%5Chull.png", "/2.png%00"];
  for (const path of refused) expect([path, (await get(`2026-03-01-boat.md${path}`)).status]).toEqual([path, 404]);
  for (const note of ["..%2F2026-03-01-boat.md/2.png", "2026-03-01-boat/2.png", "2026-03-03-linked.md/2.png", "gone.md/2.png", "%2E%2E/secret.png"]) expect([note, (await get(note)).status]).toEqual([note, 404]);
  expect((await get("2026-03-01-boat.md/2.png", { "sec-fetch-site": "cross-site" })).status).toBe(403);

  expect(boat.docs.map((d: { name: string; kind: string; size: number }) => [d.name, d.kind, d.size])).toEqual([["page.html", "html", 1], ["table.csv", "csv", 7]]);
  const page = await get("2026-03-01-boat.md/page.html");
  expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
  expect(page.headers.get("content-security-policy")).toMatch(/default-src 'none'.*sandbox/);
  expect(await (await fetch(`${web.url}/api/sheet/2026-03-01-boat.md/table.csv`)).json()).toEqual({ rows: [["a", "b"], ["1", "2"]], of: 2 });
  for (const path of ["2026-03-01-boat.md/page.html", "2026-03-01-boat.md/gone.csv", "2026-03-01-boat.md/up/table.csv", "2026-03-03-linked.md/table.csv", ""]) expect([path, (await fetch(`${web.url}/api/sheet/${path}`)).status]).toEqual([path, 404]);

  s.write("notes/2026-03-04-crew.md", "---\nkind: fact\n---\n# Crew\n\nSails notes/2026-03-01-boat.md");
  s.write("notes/2026-03-05-old.md", "---\nkind: decision\nreplaced: notes/2026-03-01-boat.md\n---\n# Old boat\n\nx");
  expect((await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json()).mentions).toEqual(["2026-03-05-old.md", "2026-03-04-crew.md"]);
  expect((await (await fetch(`${web.url}/api/note/2026-03-05-old.md`)).json()).note.replaced).toBe("2026-03-01-boat.md");

  const stamp = async () => (await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json()).note.mediaStamp;
  const stamps = [await stamp()];
  utimesSync(join(s.repo, "notes/2026-03-01-boat/2.png"), 1, 1);
  stamps.push(await stamp());
  renameSync(join(s.repo, "notes/2026-03-01-boat/2.png"), join(s.repo, "notes/2026-03-01-boat/3.png"));
  stamps.push(await stamp());
  put("notes/2026-03-01-boat/shots/new.png", PNG);
  stamps.push(await stamp(), await stamp());
  expect(new Set(stamps).size).toBe(4);
});

test("stopping it leaves the port free, and a second start on the same port says where the first one is", async () => {
  const own = await s.serve();
  const port = Number(new URL(own.url).port);
  const second = s.twin(["web", "--port", String(port)]);
  expect(second.out).toContain(own.url);
  expect(await own.stop()).toBe(0);
  await expect(fetch(own.url)).rejects.toThrow();
});

const press = () => {
  const p = Bun.spawn([process.execPath, "twin.ts", "web", "--open"], { cwd: s.repo, env: { ...process.env, HOME: s.home, USERPROFILE: s.home, PATH: systemPath(s.bin), TWIN_LANG: "en" }, stdout: "pipe", stderr: "pipe" });
  return Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]).then(([out, err, code]) => ({ code, err, url: out.match(/http:\S+/)?.[0] ?? "" }));
};
const openers = (body: string) => ["open", "xdg-open"].forEach((name) => stub(s.bin, name, body));

test.skipIf(isWindows)("--open pressed twice at once starts one server, opens the browser on it each time, and --stop closes it", async () => {
  const log = join(s.work, "opened");
  openers(`echo "$1" >> '${log}'`);
  const [a, b] = await Promise.all([press(), press()]);
  expect([a.code, b.code, a.err]).toEqual([0, 0, ""]);
  expect(b.url).toBe(a.url);
  expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([a.url, a.url]);
  expect(await (await fetch(`${a.url}/api/me`)).json()).toMatchObject({ canAct: true });
  expect(s.twin(["web", "--stop"]).out).toContain(a.url);
  await Bun.sleep(300);
  await expect(fetch(a.url)).rejects.toThrow();
  expect(s.twin(["web", "--stop"]).code).toBe(0);
}, 40_000 * SLOW);

test.skipIf(isWindows)("a browser that will not open says where the page is", async () => {
  openers("exit 3");
  const r = await press();
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/Open it yourself: http:\/\/127\.0\.0\.1:\d+/);
  s.twin(["web", "--stop"]);
}, 40_000 * SLOW);

test.skipIf(isWindows)("--open passes over a read-only page on the same folder and refuses to open one", async () => {
  openers("exit 0");
  const readOnly = Bun.spawn([process.execPath, "twin.ts", "web"], { cwd: s.repo, env: { ...process.env, HOME: s.home, USERPROFILE: s.home, TWIN_READ_ROOT: s.repo }, stdout: "pipe" });
  const first = new TextDecoder().decode((await readOnly.stdout.getReader().read()).value).match(/http:\S+/)?.[0];
  const r = await press();
  expect([r.code, r.err]).toEqual([0, ""]);
  expect(r.url).not.toBe(first!);
  expect(s.twin(["web", "--open"], "", { TWIN_READ_ROOT: s.repo }).code).toBe(1);
  s.twin(["web", "--stop"]);
  readOnly.kill();
  await readOnly.exited;
}, 40_000 * SLOW);

test("a server started by --open closes itself once nobody is there, never under an open page or a hidden one that says it is", async () => {
  const idle = Bun.spawn([process.execPath, "twin.ts", "web", "--port", String(freePort()), "--idle", "1500"], { cwd: s.repo, env: { ...process.env, HOME: s.home }, stdout: "pipe" });
  const url = new TextDecoder().decode((await idle.stdout.getReader().read()).value).match(/http:\S+/)?.[0];
  const page = new AbortController();
  const feed = await fetch(`${url}/api/feed/live`, { signal: page.signal });
  await feed.body!.getReader().read();
  await Bun.sleep(2_500);
  expect(idle.exitCode).toBeNull();
  page.abort();
  for (let i = 0; i < 5; i++) {
    await Bun.sleep(500);
    expect((await fetch(`${url}/api/here`)).status).toBe(200);
  }
  expect(idle.exitCode).toBeNull();
  expect(await idle.exited).toBe(0);
}, 20_000 * SLOW);

test("a wrong --idle or an unknown flag is refused", () => {
  for (const args of [["--idle", "0"], ["--idle", "-5"], ["--idle", "soon"], ["--idle"], ["--opne"], ["--open", "--port", "4800"], ["--stop", "--open"]]) expect(s.twin(["web", ...args]).code).toBe(1);
});
