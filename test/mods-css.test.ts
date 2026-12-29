import { afterAll, beforeAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Tab } from "../lib/chrome.ts";
import { widgetStyle } from "../lib/web/widget-style.ts";
import { hasBrowser, withTab } from "./browsers.ts";
import { webFixture, type WebFixture, type WebServer } from "./web-fixture.ts";

const inBrowser = test.skipIf(!hasBrowser);
const AT = "profile/pages";
const RED = "rgb(221, 17, 17)";

let f: WebFixture;
let web: WebServer;
beforeAll(async () => {
  f = webFixture("twin-mods-css-");
  f.twin(["profile", "language=en"]);
  web = await f.serve();
}, 60_000);
afterAll(async () => {
  await web.stop();
  f.remove();
});

type Widget = { css: string; about?: boolean; more?: string };
function page(name: string, widgets: Record<string, Widget>, css = "") {
  f.write(`${AT}/${name}/page.ts`, `import { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "${name}" });\n`);
  f.write(`${AT}/${name}/layout.js`, `export const layout = ${JSON.stringify(Object.keys(widgets))};\nexport const options = {};\n`);
  f.write(`${AT}/${name}/page.css`, css);
  for (const [id, { css: own, about = false, more = "" }] of Object.entries(widgets)) {
    f.write(`${AT}/${name}/widgets/${id}.css`, own);
    f.write(`${AT}/${name}/widgets/${id}.js`, `import { come, fill, html } from "../_twin/kit.js";\nexport const title = "Same";\nexport const size = "s";\n${about ? `export const about = { says: "x" };\n` : ""}${more}\nexport const start = (w) => { (window.call ??= {})["${id}"] = (mood) => come(w, mood); };\nexport const draw = (w) => fill(w.front, html\`<div class="in"><button class="mine">a</button><i class="low">b</i><b class="far">c</b></div>\`);\n`);
  }
}
async function open(tab: Tab, name: string) {
  await tab.go(`${web.url}/my/${name}`);
  expect(await tab.until(`!!window.call && !document.querySelector(".front.wait")`, true, 20_000)).toBe(true);
}
const styleOf = (tab: Tab, pick: string, property: string) => tab.runInside(`getComputedStyle(document.querySelector(${JSON.stringify(pick)})).getPropertyValue(${JSON.stringify(property)})`);

const Looks = z.record(z.string(), z.record(z.string(), z.string()));
const LOOKS = (id: string, picks: string) => `(() => {
  document.activeElement?.blur();
  const root = document.querySelector(".w-${id}"), looks = {};
  document.getAnimations().forEach((a) => a.cancel());
  const read = (kind, el, part) => { const now = getComputedStyle(el, part); looks[kind] = Object.fromEntries([...now].filter((p) => !p.startsWith("--")).map((p) => [p, now.getPropertyValue(p)])); };
  root.querySelectorAll(${JSON.stringify(picks)}).forEach((el, i) => ["", "::before", "::after"].forEach((part) => read(i + " " + el.tagName + "." + el.getAttribute("class") + part, el, part || null)));
  const name = root.querySelector("button.tw-name");
  name?.focus();
  if (name) read("focused name", name, null);
  return looks;
})()`;
async function changed(tab: Tab, calm: string, loud: string, picks = ":scope>.tw-name,:scope>.companion,:scope>.companion *") {
  const read = async (id: string) => {
    await tab.runInside(`Object.values(window.call).forEach((come) => come(null)), window.call[${JSON.stringify(id)}]("ask")`);
    expect(await tab.until(`!!document.querySelector(".w-${id}>.companion .tw-ask") && !document.querySelector(".w-${id}>.companion").getAnimations().length`, true, 15_000)).toBe(true);
    return Looks.parse(await tab.runInside(LOOKS(id, picks)));
  };
  const was = await read(calm), now = await read(loud);
  expect(Object.keys(now)).toEqual(Object.keys(was));
  expect(Object.keys(now).length).toBeGreaterThan(20);
  return Object.entries(now).flatMap(([kind, look]) => Object.entries(look).flatMap(([p, value]) => (value === was[kind]?.[p] ? [] : [`${kind} ${p}: ${was[kind]?.[p]} -> ${value}`])));
}

const LOUD = "color:#d11;background:#ffd978;font-size:22px;padding:10px;margin:3px;border-radius:14px;opacity:.5;letter-spacing:3px";
const loud = (id: string) => `
@property --wide{syntax:"<length>";inherits:false;initial-value:7px}
.w-${id}{
color:#d11;font:italic 20px/2 monospace;font-variant-numeric:tabular-nums;font-feature-settings:"zero";letter-spacing:4px;word-spacing:5px;text-align:right;text-transform:uppercase;text-shadow:0 0 3px red;white-space:normal;--label:#d11;--tone:#d11
}
.w-${id}{
button,p,i,span,div,b,img{${LOUD}}
svg{width:142px;height:40px;fill:red}
circle,ellipse,path,g,rect{fill:#d11;stroke:#d11;stroke-width:4px}
button:focus-visible{outline:5px dotted #fff;outline-offset:-5px}
*{border:2px solid #d11;box-shadow:0 0 4px red}
>*{translate:4px 4px}
>:last-child,:nth-child(n){text-decoration:underline}
*::before,*::after{color:#d11!important;background:#d11}
[class*="tw-"],.tw-name,>.tw-take,.tw-face,.tw-bob,.tw-eyes{display:grid!important;filter:blur(2px);position:static}
@media (min-width:1px){button,i{text-indent:9px!important}}
@supports (display:grid){button,i{rotate:4deg}}
.low{color:#0a0}
.mine{width:var(--wide);animation:going 9s infinite}
}
html body .w-${id} :is(button,i,svg){scale:1.4}
@media (min-width:1px){.w-${id} button,.w-${id} i{cursor:wait!important}}
@scope (.w-${id}){button,i{outline:2px solid red}}
@keyframes going{to{opacity:.4}}
`;

inBrowser("whatever a widget's CSS says, its name, the button that takes it off and the character look as on a widget without any", async () => {
  page("loud", { calm: { css: "", about: true }, noisy: { css: loud("noisy"), about: true }, plain: { css: "" }, rough: { css: loud("rough") } }, "body{background:#07080c}");
  await withTab({ width: 1280, height: 800 }, async (tab) => {
    await open(tab, "loud");
    expect(await changed(tab, "calm", "noisy")).toEqual([]);
    expect(await changed(tab, "plain", "rough")).toEqual([]);
    const take = (id: string) => tab.runInside(`(() => { const now = getComputedStyle(document.querySelector(".w-${id}>.tw-take")); return ["display", "position", "width", "height", "clipPath", "opacity", "filter", "translate", "backgroundColor", "borderTopWidth", "paddingTop", "outlineStyle"].map((p) => now[p]); })()`);
    expect(await take("noisy")).toEqual(await take("calm"));
    await tab.runInside(`document.getElementById("grid").classList.add("arranging")`);
    expect(await take("noisy")).toEqual(await take("calm"));
    expect(await styleOf(tab, ".w-noisy .mine", "background-color")).toBe("rgb(255, 217, 120)");
  });
}, 90_000);

inBrowser("a widget's CSS still reaches everything of its own, from the page around it, its own root and a bare rule, and page.css still sets the names", async () => {
  page(
    "own",
    {
      one: {
        about: true,
        css: `/* shared */@import/* with others */url("../it's shared.css") screen;
@import "extra.css";
@charset "utf-8";
@property --wide{syntax:"<length>";inherits:false;initial-value:77px}
@font-face{font-family:Mine;src:url("../mine.woff2")}
@layer base{.w-one .low{letter-spacing:2px;color:#00f}}
:root{--tone:#d11}
html.night .w-one .far{color:var(--tone)}
.night .w-one .far::after{content:"} html {";color:#d11}
/* a brace } in a comment */
.w-one{.mine{width:var(--wide);animation:going 9s infinite}.low{color:#0a0;background:url(low.png)}&.s{outline:2px solid #d11}}
.w-one.s .mine,
.w-one:has(.never) .mine{color:#d11}
@keyframes going{to{opacity:.4}}
.w-one{.mine{font-size:31px`,
      },
    },
    "body{font-family:Georgia;background:#fff}.tw-name{color:#a01050;font-size:17px}",
  );
  f.write(`${AT}/own/widgets/extra.css`, ".w-one .far{padding-left:9px}");
  f.write(`${AT}/own/it's shared.css`, "button{outline:5px dotted #d11}.far{padding-right:8px}");
  await withTab({ width: 1280, height: 800 }, async (tab) => {
    await open(tab, "own");
    await tab.runInside(`document.documentElement.classList.add("night")`);
    const seen = await Promise.all(
      [
        [".far", "padding-left"], [".far", "padding-right"], [".mine", "outline-style"], [".tw-name", "outline-style"], [".mine", "width"], [".mine", "color"], [".mine", "font-size"], [".low", "color"], [".low", "letter-spacing"], [".far", "color"], [".w-one", "outline-style"], [".tw-name", "color"], [".tw-name", "font-size"], [".tw-name", "font-family"],
      ].map(async ([pick = "", property = ""]) => [`${pick} ${property}`, await styleOf(tab, pick, property)]),
    );
    expect(Object.fromEntries(seen)).toEqual({ ".far padding-left": "9px", ".far padding-right": "8px", ".mine outline-style": "dotted", ".tw-name outline-style": "none", ".mine width": "77px", ".mine color": RED, ".mine font-size": "31px", ".low color": "rgb(0, 170, 0)", ".low letter-spacing": "2px", ".far color": RED, ".w-one outline-style": "solid", ".tw-name color": "rgb(160, 16, 80)", ".tw-name font-size": "17px", ".tw-name font-family": "Georgia" });
    expect(await tab.runInside(`[getComputedStyle(document.querySelector(".far"), "::after").content, document.querySelector(".mine").getAnimations().length, getComputedStyle(document.querySelector(".low")).backgroundImage.includes("/own/widgets/low.png"), document.querySelector(".tw-turn").offsetWidth]`)).toEqual([`"} html {"`, 1, true, 178]);
  });
}, 60_000);

inBrowser("a widget places the character by its name and changes nothing in it", async () => {
  page("nest", { calm: { css: "" }, bed: { css: `.w-bed{>.companion{inset:16px auto auto 37px;width:104px;height:104px;color:#5b2f22}/* .companion */svg{width:20px}i,span{background:#d11;font-size:30px}img{opacity:.2}div,>*,.mine{opacity:.3;border:4px solid #d11}&:has(>.companion,.mine){outline:9px solid #d11}&.s{outline:1px solid #00f}.low{width:calc(1px}` } });
  await withTab({ width: 1280, height: 800 }, async (tab) => {
    await open(tab, "nest");
    expect(await styleOf(tab, ".w-bed", "outline-width")).toBe("1px");
    const isSized = (line: string) => /(color|size|width|height|origin|top|right|bottom|left|inset[\w-]*|stroke|fill|perspective[\w-]*): /.test(line);
    const parts = await changed(tab, "calm", "bed", ":scope>.companion,:scope>.companion *");
    expect(parts.filter((line) => !isSized(line))).toEqual([]);
    expect(await tab.runInside(`(() => { const { left, top, width } = getComputedStyle(document.querySelector(".companion")), face = getComputedStyle(document.querySelector(".companion .tw-face")), mark = getComputedStyle(document.querySelector(".companion .tw-face>i")); return [left, top, width, face.width, face.backgroundColor, mark.fontSize]; })()`)).toEqual(["37px", "16px", "104px", "104px", "rgba(0, 0, 0, 0)", "13px"]);
  });
}, 60_000);

inBrowser("a name takes the colour and the font of the page, also when they change, and a rule of the page for its tag", async () => {
  page("live", { one: { css: ".w-one{color:#d11;font-family:monospace}", about: true } }, "body{background:#fff;color:#223;font-family:Georgia}html.late body{transition:color .2s;color:#a01050}@media (max-width:700px){body{color:#0a5a0a}}.tagged button{color:#5b2f22}");
  await withTab({ width: 1280, height: 800 }, async (tab) => {
    await open(tab, "live");
    const isNow = (colour: string) => tab.until(`getComputedStyle(document.querySelector(".tw-name")).color === "${colour}"`, true, 4_000);
    expect(await isNow("rgb(34, 34, 51)")).toBe(true);
    expect(await styleOf(tab, ".tw-name", "font-family")).toBe("Georgia");
    await tab.runInside(`document.documentElement.classList.add("late")`);
    expect(await isNow("rgb(160, 16, 80)")).toBe(true);
    await tab.runInside(`document.documentElement.classList.remove("late")`);
    await tab.resize({ width: 600, height: 800 });
    expect(await isNow("rgb(10, 90, 10)")).toBe(true);
    await tab.runInside(`document.body.classList.add("tagged")`);
    expect(await isNow("rgb(91, 47, 34)")).toBe(true);
  });
}, 60_000);

inBrowser("a browser that does not know @scope keeps a widget's whole CSS", async () => {
  page("old", { one: { css: ".w-one{.mine{color:#d11}}" } });
  f.write(`${AT}/old/index.html`, `<!doctype html><script>delete window.CSSScopeRule</script><link rel="stylesheet" href="_twin/base.css"><main id="grid"></main><footer id="foot"></footer><script type="module" src="_twin/shell.js"></script>`);
  await withTab({ width: 1280, height: 800 }, async (tab) => {
    await open(tab, "old");
    expect(await tab.runInside(`[...document.styleSheets].map((s) => s.href ?? "").filter((href) => href.includes("/widgets/")).map((href) => href.split("/").at(-1))`)).toEqual(["one.css"]);
    expect(await styleOf(tab, ".mine", "color")).toBe(RED);
  });
  rmSync(join(f.repo, AT, "old"), { recursive: true });
}, 60_000);

test("CSS with a mistake or a comment in it says no more and no less than it did", () => {
  const OWN = "@scope (:root) to (.w>.tw-name,.w>.tw-take,.w>.companion)", ANY = ":where(:scope,:scope *)";
  const said: [string, string][] = [
    [".a{b{color:red}}} .lost{color:red} .c{color:blue}", `${OWN}{${ANY}.a{b{color:red}}}\n${OWN}{${ANY}.c{color:blue}}`],
    [".a{top:0}}; .lost{color:red} .c{color:blue}", `${OWN}{${ANY}.a{top:0}}\n${OWN}{${ANY}.c{color:blue}}`],
    ["{color:red}", `${OWN}{{color:red}}`],
    [".a,{color:red}", `${OWN}{${ANY}.a,{color:red}}`],
    [">.a{color:red}", ""],
    [`.a:is(b,"},{") i,p{x:url(a;}b.png)}`, `${OWN}{${ANY}.a:is(b,"},{") i,p${ANY}{x:url(a;}b.png)}}`],
    ["/* x */.a/* y */b,/* z */p{top:0}", `${OWN}{${ANY}.a/**/b,p${ANY}{top:0}}`],
    ["@media/**/print{@keyframes a{to{top:0}}.a{top:0}}", `@media/**/print{@keyframes a{to{top:0}}\n${OWN}{${ANY}.a{top:0}}}`],
    ["", ""],
  ];
  for (const [css, scoped] of said) expect(widgetStyle(css)).toBe(scoped);
  const imported = (from: string) => widgetStyle(`@import ${from};`);
  expect([`"a.css" print`, "url(../b.css?v=2)", `"https://a.example/c.css"`, "url(https://a.example/d.css)"].map(imported)).toEqual([`@import "a.css?scoped" print;`, "@import url(../b.css?v=2&scoped);", `@import "https://a.example/c.css";`, "@import url(https://a.example/d.css);"]);
});
