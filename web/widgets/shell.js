import { layout, options } from "../layout.js";
import { createArranging } from "./arrange.js";
import { broke, fill, html, keep, page } from "./kit.js";
import { groupsOf, headingText, isHeading, ordered } from "./order.js";

const CELLS = { s: 1, m: 2, l: 4 }, ACROSS_OF = { s: 1, m: 2, l: 2 };
const BEHIND = ["reads", "looks", "hears", "keeps", "does"];
const letters = Object.keys(options);
const grid = document.getElementById("grid"), foot = document.getElementById("foot");
const widgets = new Map(), sections = new Map();
const ORDER = "order";
const isDraft = /\/draft-[^/]+\/$/.test(location.pathname);
let shown = [];
const widgetsShown = () => shown.filter((id) => !isHeading(id)).map((id) => widgets.get(id));

const styled = (href) => new Promise((ready) => {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href, onload: ready, onerror: ready });
  document.head.append(link);
});

const namesIn = (w, key) => [w.about[key] ?? []].flat();
async function load(id) {
  const root = document.createElement("section");
  const w = { id, root, title: id, size: "s", front: null, back: null, name: null, drawn: null, trouble: null, draw: null };
  const [module] = await Promise.allSettled([import(`../widgets/${id}.js`), styled(`widgets/${id}.css`)]);
  if (module.status === "fulfilled") Object.assign(w, { title: module.value.title, size: module.value.size, draw: module.value.draw, about: module.value.about, keeps: [module.value.keeps ?? []].flat() });
  root.className = `w ${w.size} w-${id}`;
  root.setAttribute("aria-label", w.title);
  fill(root, html`<div class="turn"><div class="box front wait"></div>${w.about && html`<div class="box back" inert><h3>${w.title}</h3><p class="says">${w.about.says}</p>${w.about.code && html`<pre>${w.about.code}</pre>`}<dl>${BEHIND.filter((k) => namesIn(w, k).length).map((k) => html`<div class="${k}"><dt>${k}</dt><dd>${namesIn(w, k).map((name) => html`<code>${name}</code>`)}</dd></div>`)}</dl></div>`}</div>${w.about ? html`<button class="name"></button>` : html`<p class="name"></p>`}`);
  [w.front, w.back, w.name] = [".front", ".back", ".name"].map((pick) => root.querySelector(pick));
  w.name.textContent = w.title;
  if (w.about) w.name.addEventListener("click", () => turn(w, !root.classList.contains("turned")));
  widgets.set(id, w);
  try {
    if (module.status === "rejected") throw module.reason;
    if (module.value.isDrawing) w.front.inert = w.isDrawing = true;
    module.value.start?.(w);
  } catch (e) {
    w.draw = null;
    w.front.classList.remove("wait");
    broke(w, e);
  }
}

function turn(w, isBack) {
  if (!w.back || w.root.classList.contains("asks")) return;
  w.root.classList.toggle("turned", isBack);
  w.front.inert = isBack || w.isDrawing === true;
  w.back.inert = !isBack;
  w.name.setAttribute("aria-expanded", isBack);
}

function draw(w) {
  if (!w.draw) return;
  try {
    w.draw(w, { ...page.data, kept: page.kept });
  } catch (e) {
    broke(w, e);
  }
}
page.redraw = () => { if (page.data) widgetsShown().forEach(draw); };

const layoutOf = (letter) => {
  const { widget, layout: own } = options[letter] ?? {};
  return ordered(own ?? layout, page.kept[ORDER]).flatMap((id) => (id !== "new" ? [id] : widget ? [widget] : []));
};
function sectionOf(heading) {
  if (sections.has(heading)) return sections.get(heading);
  const root = document.createElement("section");
  root.className = "group";
  fill(root, html`${heading !== null && html`<header class="heading"><h2>${headingText(heading)}</h2><span class="move"><button data-by="-1" data-heading="${heading}" aria-label="Move ${headingText(heading)} up"></button><button data-by="1" data-heading="${heading}" aria-label="Move ${headingText(heading)} down"></button></span></header>`}<div class="cells"></div>`);
  if (heading !== null) root.setAttribute("aria-label", headingText(heading));
  const section = { root, bar: root.querySelector(".heading"), cells: root.querySelector(".cells") };
  sections.set(heading, section);
  return section;
}
function mount() {
  const groups = groupsOf(shown), headed = groups.filter((g) => g.heading !== null);
  const rootsOf = (ids) => ids.map((id) => widgets.get(id).root);
  grid.classList.toggle("grouped", headed.length > 0);
  if (!headed.length) return grid.append(...rootsOf(shown));
  grid.append(...groups.map(({ heading, ids }) => {
    const { root, bar, cells } = sectionOf(heading);
    cells.append(...rootsOf(ids));
    root.classList.toggle("empty", !ids.length);
    const [up, down] = bar?.querySelectorAll("button") ?? [];
    if (up) up.disabled = heading === headed[0].heading;
    if (down) down.disabled = heading === headed.at(-1).heading;
    return root;
  }));
  const { color } = getComputedStyle(widgetsShown()[0]?.name ?? grid);
  for (const { root } of sections.values()) root.style.color = color;
}

const isGallery = () => letters.length > 0 && !options[twin.path] && letters.every((l) => options[l].widget);

function footer(letter) {
  const behind = widgetsShown().filter((w) => w.back);
  const canArrange = !letters.length && !isDraft && widgetsShown().length > 1;
  foot.hidden = !letters.length && !behind.length && !canArrange;
  foot.classList.toggle("picks", letters.length > 0);
  if (letters.length) {
    fill(foot, html`<nav class="pick">${isGallery() ? "" : html`<button data-letter="all">All</button>`}${letters.map((l) => html`<button data-letter="${l}" aria-current="${l === letter}">${l.toUpperCase()}</button>`)}</nav><p>${letter ? options[letter].says : ""}</p>`);
    foot.querySelectorAll("[data-letter]").forEach((b) => b.addEventListener("click", () => { twin.path = b.dataset.letter; place(); }));
  } else if (!foot.hidden) {
    const every = (key) => [...new Set(behind.flatMap((w) => namesIn(w, key)))];
    fill(foot, html`<div class="tools">${canArrange && html`<button class="flip" data-arrange>Arrange</button>`}${behind.length > 0 && html`<button class="flip" data-turn aria-pressed="false">See what each one uses</button>`}</div><p role="status"></p>`);
    foot.querySelector("[data-arrange]")?.addEventListener("click", startArranging);
    const flip = foot.querySelector("[data-turn]"), sum = foot.querySelector("p");
    flip?.addEventListener("click", () => {
      const isBack = flip.getAttribute("aria-pressed") !== "true";
      flip.setAttribute("aria-pressed", isBack);
      flip.textContent = isBack ? "Back to the widgets" : "See what each one uses";
      const looks = every("looks"), wishes = looks.filter((s) => s.startsWith("ask")).length;
      sum.textContent = isBack ? `${every("reads").length} kinds of twin's data, ${looks.length} sources with ${wishes} searched by Claude, ${every("hears").length} events, ${every("does").length} actions` : "";
      behind.forEach((w, i) => setTimeout(() => turn(w, isBack), i * 45));
    });
  }
}

const sayInFoot = (words) => { foot.querySelector("p").textContent = words; };
const arrange = createArranging({
  grid,
  idsNow: () => shown,
  rootOf: (id) => (isHeading(id) ? sectionOf(id).bar : widgets.get(id).root),
  areaOf(id) {
    if (!isHeading(id)) return widgets.get(id).root;
    const { root, bar } = sectionOf(id);
    return root.classList.contains("empty") ? root : bar;
  },
  titleOf: (id) => widgets.get(id).title || widgets.get(id).name.textContent,
  say: sayInFoot,
  change(ids) {
    shown = ids;
    mount();
  },
});
let isArranging = false;
const isTouch = matchMedia("(hover:none)");
function startArranging() {
  widgetsShown().forEach((w) => { w.closeForm?.(); turn(w, false); });
  isArranging = true;
  const before = shown;
  fill(foot, html`<div class="pick"><button data-undo>Cancel</button><button class="yes" data-done>Done</button></div><p role="status">${isTouch.matches ? "Hold a widget, then drag it." : "Drag a widget to move it, or use the arrow keys."}</p>`);
  foot.classList.add("picks");
  arrange(true);
  const stop = async (ids) => {
    arrange(false);
    isArranging = false;
    const why = ids.join() === before.join() ? null : await keep(ORDER, { base: layout, order: ids, at: Date.now() });
    placed = null;
    place();
    if (why) sayInFoot(why);
    foot.querySelector("[data-arrange]")?.focus({ preventScroll: true });
  };
  foot.querySelector("[data-done]").addEventListener("click", () => stop(shown));
  foot.querySelector("[data-undo]").addEventListener("click", () => stop(before));
  foot.onkeydown = grid.onkeydown = (e) => { if (e.key === "Escape" && isArranging) void stop(before); };
  grid.querySelector(".w").focus({ preventScroll: true });
}

let placed = null;
function place() {
  const letter = options[twin.path] ? twin.path : isGallery() || !letters.length ? null : letters[0];
  const now = JSON.stringify([letter, isGallery(), page.kept[ORDER] ?? null]);
  if (placed === now || isArranging) return;
  placed = now;
  shown = isGallery() ? letters.map((l) => options[l].widget) : layoutOf(letter);
  grid.classList.toggle("gallery", isGallery());
  for (const w of widgetsShown()) {
    w.root.classList.toggle("new", letter !== null && w.id === options[letter].widget);
    if (!isGallery()) w.name.textContent = w.title;
  }
  grid.replaceChildren();
  if (isGallery()) grid.append(...letters.map((l) => {
    const card = document.createElement("figure"), words = document.createElement("figcaption");
    fill(words, html`<b>${l.toUpperCase()}</b>${options[l].says}`);
    card.append(widgets.get(options[l].widget).root, words);
    return card;
  }));
  else mount();
  if (!shown.length) fill(grid, html`<p class="none">Nothing is here yet. Ask for a widget.</p>`);
  footer(letter);
  fit();
  page.redraw();
  grid.querySelector(".new")?.scrollIntoView({ block: "center" });
}

const ACROSS = { 2: 410, 4: 834, 6: 1_280 };
const PHONE = 600, WIDE = 1_180;
const NEARLY = 0.9, SCROLLED = 1.15;
const ROW = 214, AROUND = 60, FOOT = 74, HEADING = 54;
function fit() {
  const wide = document.documentElement.clientWidth;
  const groups = groupsOf(shown).map(({ heading, ids }) => {
    const sizes = ids.map((id) => widgets.get(id).size);
    const sum = (of) => sizes.reduce((all, size) => all + of[size], 0);
    return { heading, cells: sum(CELLS), across: sum(ACROSS_OF) };
  });
  const across = Math.max(0, ...groups.map((g) => g.across));
  const most = isGallery() || across > 4 ? 6 : across > 2 ? 4 : 2;
  const isWide = wide >= WIDE;
  const columns = Math.min(most, wide < PHONE ? 2 : isWide ? 6 : 4);
  const high = AROUND + (foot.hidden ? 0 : FOOT) + ROW * Math.max(2, groups.reduce((rows, g) => rows + Math.ceil(g.cells / columns), 0)) + HEADING * groups.filter((g) => g.heading !== null).length;
  grid.style.setProperty("--n", columns);
  const inHeight = innerHeight / high, inWidth = wide / ACROSS[wide < PHONE ? 2 : isWide ? 6 : 4];
  grid.style.zoom = !isWide ? Math.min(wide < PHONE ? 1.25 : SCROLLED, inWidth) : inHeight < NEARLY ? Math.min(SCROLLED, inWidth) : Math.min(1.7, inWidth, inHeight);
}

async function start() {
  const wanted = letters.length ? letters.flatMap(layoutOf) : layoutOf(null);
  await Promise.all([...new Set(wanted)].filter((id) => !isHeading(id)).map(load));
  twin.store.on(({ key, value }) => { page.kept[key] = value ?? null; if (key === ORDER) place(); page.redraw(); });
  for (const key of new Set([ORDER, ...[...widgets.values()].flatMap((w) => w.keeps ?? [])])) page.kept[key] = (await twin.store.get(key)) ?? null;
  twin.on((data) => { page.data = structuredClone(data); place(); page.redraw(); });
}
addEventListener("resize", fit);
new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
setInterval(page.redraw, 30_000);
void start();
