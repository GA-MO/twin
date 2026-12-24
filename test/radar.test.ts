import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFeed } from "../collectors/radar.ts";
import { sandbox } from "./harness.ts";

const now = new Date("2026-12-09T08:00:00Z");

test("an RSS feed keeps the last two days, with CDATA and escaped HTML turned into plain text", () => {
  const xml = `<rss><channel><title>Site</title><pubDate>Wed, 09 Dec 2026 07:00:00 GMT</pubDate>
    <item><title><![CDATA[CSS & you]]></title><link>https://a.dev/css</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate>
      <description>&lt;p&gt;New &lt;code&gt;contrast-color()&lt;/code&gt; ships&amp;mdash;finally&lt;/p&gt;</description></item>
    <item><title>Old</title><link>https://a.dev/old</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate></item>
  </channel></rss>`;
  expect(parseFeed(xml, "Site", now)).toEqual([
    { source: "feed", label: "Site", title: "CSS & you", url: "https://a.dev/css", detail: "New contrast-color() ships—finally", signal: "2026-12-08" },
  ]);
});

test("an Atom entry links to its page, not its enclosure or self link, and an old post edited today stays old", () => {
  const xml = `<feed><updated>2026-12-09T07:00:00Z</updated>
    <entry><title type="html">Post</title><link rel="enclosure" href="https://b.dev/img.jpg"/><link rel="alternate" href="https://b.dev/post"/>
      <published>2026-12-09T01:00:00Z</published><summary>Short</summary></entry>
    <entry><title>Bare</title><link rel="self" href="https://b.dev/self"/><link href="https://b.dev/bare?a=1&amp;b=2"/><updated>2026-12-08T01:00:00Z</updated></entry>
    <entry><title>Edited</title><link href="https://b.dev/edited"/><updated>2026-12-09T02:00:00Z</updated><published>2026-11-01T00:00:00Z</published></entry>
  </feed>`;
  expect(parseFeed(xml, "Blog", now).map((c) => c.url)).toEqual(["https://b.dev/post", "https://b.dev/bare?a=1&b=2"]);
});

test("an entry with no date or no link is skipped, and a page with no entries is an error", () => {
  expect(parseFeed(`<rss><item><title>No date</title><link>https://c.dev/x</link></item></rss>`, "C", now)).toEqual([]);
  expect(() => parseFeed("<html><body>Not found</body></html>", "C", now)).toThrow();
});

test("an owner who writes English gets a radar asked for and printed in English", () => {
  const sb = sandbox("twin-radar-en-");
  try {
    const url = "https://github.com/acme/tool";
    const says = (body: unknown) => `printf '%s' '${JSON.stringify({ is_error: false, structured_output: body })}'`;
    writeFileSync(
      join(sb.bin, "claude"),
      `#!/bin/sh
cat > "$HOME/asked.txt"
cat "$HOME/asked.txt" >> "$HOME/all.txt"
if grep -q '^Read each item' "$HOME/asked.txt"; then ${says({ digests: [{ url, group: "🤖 New models", summary: "A tool.", action: "Try it." }] })}
else ${says({ picks: [{ url, score: 90, why: "Fits.", project: null }, { url: `${url}2`, score: 10, why: "Maybe.", project: null }] })}; fi
`,
      { mode: 0o755 },
    );
    sb.write(
      "probe.ts",
      `const row = (r: string) => '<article class="Box-row"><h2><a href="/' + r + '">x</a></h2><p class="col-9">does things</p> 12 stars today 30 stars this week</article>';
globalThis.fetch = Object.assign(async (to: string | URL | Request) => (String(to).includes("github.com/trending") ? new Response(row("acme/tool") + row("acme/tool2")) : new Response("gone", { status: 500 })), { preconnect() {} });
const { default: radar } = await import("./collectors/radar.ts");
const { loadProfile } = await import("./lib/profile.ts");
console.log(JSON.stringify([radar.title, await radar.run({ now: new Date(), profile: loadProfile() })]));
`,
    );
    sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: true }, collectors: {}, radar: "a web developer", onboarded: null }));
    const r = Bun.spawnSync([process.execPath, join(sb.repo, "probe.ts")], { cwd: sb.repo, env: { ...process.env, HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin`, TWIN_LANG: "en" } });
    const out = r.stdout.toString();
    const asked = readFileSync(join(sb.home, "all.txt"), "utf8");
    expect(r.stderr.toString()).toBe("");
    expect(out + asked).not.toMatch(/\p{Script=Thai}/u);
    expect(out).toContain("## 🤖 New models\\n\\n**1. acme/tool**\\nA tool.\\n→ Try it.\\nGitHub · 12★ today · 30★ this week");
    expect(out).toContain("could not be fetched");
    expect(asked).toContain("one short English sentence");
    expect(asked).toContain("summarize it in English");
    expect(asked).not.toContain("Thai");
  } finally {
    sb.remove();
  }
}, 60_000);
