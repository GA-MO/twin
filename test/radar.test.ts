import { expect, test } from "bun:test";
import { parseFeed } from "../collectors/radar.ts";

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
