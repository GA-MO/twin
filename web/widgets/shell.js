import { layout, options } from "../layout.js";
import { createArranging } from "./arrange.js";
import { createDock } from "./dock.js";
import { character, fill, html, some } from "./kit.js";
import { broke, page, save } from "./page.js";
import { groupsOf, headingFrom, headingText, isHeading, ordered, renamedNow, rowsOf, woven } from "./order.js";
import { labelOn } from "./label.js";
import { createPet } from "./pet.js";
import { markNumbers, selectOnPress } from "./select.js";

const BOXES = { s: [1, 1], m: [2, 1], l: [2, 2] };
const BEHIND = ["reads", "looks", "hears", "keeps", "does"];
const letters = Object.keys(options);
const grid = document.getElementById("grid"), foot = document.getElementById("foot");
const widgets = new Map(), sections = new Map();
const ORDER = "twin.order";
let shown = [], whole = [], renamed = {};
const SCOPED = "CSSScopeRule" in window ? "?scoped" : "";
const FROM_PAGE = ["color", "color-scheme", "font-family", "font-style", "font-variant", "font-feature-settings", "letter-spacing", "word-spacing", "text-transform", "text-shadow"];
const widgetsShown = () => shown.filter((id) => !isHeading(id)).map((id) => widgets.get(id));

const styled = (href) => new Promise((ready) => {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href, onload: ready, onerror: ready });
  document.head.append(link);
});

const behindWords = (name) => name.replace(/^run (.+)$/, "$1").replace(/^ask (.+)$/, "$1, by Claude");
const namesIn = (w, key) => [w.about[key] ?? []].flat();
async function load(id) {
  const root = document.createElement("section");
  const w = { id, root, title: id, size: "s", front: null, back: null, name: null, drawn: null, trouble: null, draw: null };
  const [module] = await Promise.allSettled([import(`../widgets/${id}.js`), styled(`widgets/${id}.css${SCOPED}`)]);
  if (module.status === "fulfilled") Object.assign(w, { title: module.value.title, size: Object.hasOwn(BOXES, module.value.size) ? module.value.size : "s", draw: module.value.draw, about: module.value.about, keeps: [module.value.keeps ?? []].flat(), isNest: module.value.isNest === true });
  root.className = `w ${w.size} w-${id}`;
  root.setAttribute("aria-label", w.title);
  fill(root, html`<div class="tw-turn"><div class="tw-box front wait"></div>${w.about && html`<div class="tw-box tw-back" inert><h3>${w.title}</h3><p class="says">${w.about.says}</p>${w.about.code && html`<pre>${w.about.code}</pre>`}<dl>${BEHIND.filter((k) => namesIn(w, k).length).map((k) => html`<div class="${k}"><dt>${k}</dt><dd>${namesIn(w, k).map((name) => html`<code>${behindWords(name)}</code>`)}</dd></div>`)}</dl></div>`}</div>${w.about ? html`<button class="tw-name"></button>` : html`<p class="tw-name"></p>`}<button class="tw-take" tabindex="-1" aria-label="Take ${w.title || id} off the page"></button>`);
  [w.front, w.back, w.name] = [".front", ".tw-back", ".tw-name"].map((pick) => root.querySelector(pick));
  w.name.textContent = w.title;
  if (w.about) w.name.addEventListener("click", () => turn(w, !root.classList.contains("turned")));
  widgets.set(id, w);
  try {
    if (module.status === "rejected") throw module.reason;
    if (module.value.isDrawing) w.front.inert = w.isDrawing = true;
    w.start = module.value.start ?? null;
  } catch (e) {
    w.draw = null;
    w.front.classList.remove("wait");
    broke(w, e);
  }
}

function begin(w) {
  const { start } = w;
  w.start = null;
  try {
    start?.(w);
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

const dataFor = (w) => (page.data.jobs ? { ...page.data, kept: page.kept, get jobs() { w.readsJobs = true; return page.data.jobs; } } : { ...page.data, kept: page.kept });
function draw(w) {
  if (!w.draw) return;
  try {
    w.draw(w, dataFor(w));
  } catch (e) {
    broke(w, e);
  }
}
page.redraw = () => {
  if (!page.data) return;
  widgetsShown().forEach(draw);
  dressNames();
  placePet();
  pet.hear(widgetsShown().some((w) => w.readsJobs) ? page.data.jobs : []);
};

const worn = {};
function dressNames() {
  const now = getComputedStyle(grid);
  for (const property of FROM_PAGE) {
    const value = now.getPropertyValue(property);
    if (worn[property] === value) continue;
    worn[property] = value;
    document.documentElement.style.setProperty(`--tw-${property}`, value);
  }
}
function paintLabels() {
  dressNames();
  const name = widgetsShown()[0]?.name, root = document.documentElement;
  root.classList.remove("relabelled", "halo");
  const { colour, isOver = false, hasHalo = false } = labelOn(grid, name ?? foot);
  root.style.setProperty("--tw-label", colour);
  root.classList.toggle("relabelled", isOver);
  root.classList.toggle("halo", hasHalo);
}

const pet = createPet({ rootOf: (id) => widgets.get(id).root });
let off = [];
const placePet = () => {
  const here = letters.length ? [] : widgetsShown(), nest = here.find((w) => w.isNest);
  pet.place({ ids: here.map((w) => w.id), nest: nest?.id ?? null, jobsAt: (here.find((w) => w.readsJobs && w !== nest) ?? here.find((w) => w.readsJobs))?.id ?? null });
};

const layoutOf = (letter) => wholeOf(letter).filter((id) => id === options[letter]?.widget || !off.includes(id));
const wholeOf = (letter) => {
  const { widget, layout: own } = options[letter] ?? {};
  return ordered(own ?? layout, page.kept[ORDER]).flatMap((id) => (id !== "new" ? [id] : widget ? [widget] : []));
};
function sectionOf(heading) {
  if (sections.has(heading)) return sections.get(heading);
  const root = document.createElement("section");
  root.className = "group";
  fill(root, html`${heading !== null && html`<header class="heading"><h2></h2><input maxlength="40" aria-label="Name of the group" autocomplete="off" spellcheck="false" enterkeyhint="done"><span class="move"><button data-by="-1"></button><button data-by="1"></button><button data-ungroup>Ungroup</button></span></header>`}<div class="cells"></div>`);
  const section = { root, bar: root.querySelector(".heading"), cells: root.querySelector(".cells") };
  sections.set(heading, section);
  if (heading !== null) entitle(section, heading);
  return section;
}
function entitle({ root, bar }, heading) {
  const name = headingText(heading), [up, down, ungroup] = bar.querySelectorAll("button");
  root.setAttribute("aria-label", name);
  bar.dataset.heading = heading;
  bar.querySelector("h2").textContent = name;
  Object.assign(bar.querySelector("input"), { value: name, defaultValue: name });
  up.setAttribute("aria-label", `Move ${name} up`);
  down.setAttribute("aria-label", `Move ${name} down`);
  ungroup.setAttribute("aria-label", `Remove the group ${name}, keep its widgets`);
}
function mount() {
  const groups = groupsOf(shown), headed = groups.filter((g) => g.heading !== null);
  for (const [heading, { root, cells }] of sections) if (!cells.style.minHeight && (!headed.length || !groups.some((g) => g.heading === heading))) root.remove();
  const rootsOf = (ids) => ids.map((id) => widgets.get(id).root);
  grid.classList.toggle("grouped", headed.length > 0);
  if (!headed.length) return grid.append(...rootsOf(shown));
  grid.append(...groups.map(({ heading, ids }) => {
    const { root, bar, cells } = sectionOf(heading);
    cells.append(...rootsOf(ids));
    root.classList.toggle("empty", !ids.length);
    const [up, down] = bar?.querySelectorAll("button") ?? [];
    if (up) up.disabled = heading === headed[0].heading;
    if (up) up.title = up.disabled && groups[0].heading === null ? "Widgets in no group stay on top. Put them in a group to move this one above them." : "";
    if (down) down.disabled = heading === headed.at(-1).heading;
    return root;
  }));
}

const widgetsHere = () => layout.filter((id) => widgets.has(id));
const offNow = () => (Array.isArray(page.kept[ORDER]?.off) ? page.kept[ORDER].off.filter((id) => widgetsHere().includes(id)) : []);
const isGallery = () => letters.length > 0 && !options[twin.path] && letters.every((l) => options[l].widget);

let saves = 0;
const tellArranged = () => parent.postMessage({ twin: "arranging", isOn: !widgetsHere().length ? null : false }, "*");
function footer(letter) {
  const behind = widgetsShown().filter((w) => w.back);
  if (!saves) tellArranged();
  foot.hidden = letters.length ? letter === null : !behind.length;
  if (letter) fill(foot, html`<p><b>${letter.toUpperCase()}</b> ${options[letter].says}</p>`);
  else if (!foot.hidden) {
    const every = (key) => [...new Set(behind.flatMap((w) => namesIn(w, key)))];
    fill(foot, html`<button class="flip" data-turn aria-pressed="false">See what each one uses</button><p role="status"></p>`);
    const flip = foot.querySelector("[data-turn]"), sum = foot.querySelector("p");
    flip.addEventListener("click", () => {
      const isBack = flip.getAttribute("aria-pressed") !== "true";
      flip.setAttribute("aria-pressed", isBack);
      flip.textContent = isBack ? "Back to the widgets" : "See what each one uses";
      const looks = every("looks"), wishes = looks.filter((s) => s.startsWith("ask")).length;
      const counts = [[every("reads").length, "kind of twin's data", "kinds of twin's data"], [looks.length - wishes, "source of its own", "sources of its own"], [wishes, "search by Claude", "searches by Claude"], [every("hears").length, "event it hears", "events it hears"], [every("does").length, "thing it can do", "things it can do"]];
      sum.textContent = isBack ? counts.flatMap(([n, one, many]) => (n ? [some(n, one, many)] : [])).join(", ") : "";
      behind.forEach((w, i) => setTimeout(() => turn(w, isBack), i * 45));
    });
  }
}

const dock = createDock({
  widgetOf: (id) => widgets.get(id),
  press: (id, isKey) => putBack(id, { isKey }),
  pull(id, press) {
    dock.hole(id, true);
    putBack(id, { press });
  },
});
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
  say: dock.say,
  dock,
  takeOff,
  change(ids) {
    shown = ids;
    whole = woven(whole, ids);
    for (const [id, { root }] of widgets) if (!ids.includes(id) && grid.contains(root)) root.remove();
    mount();
    fit();
  },
});
let isArranging = false, acts = false, cancel = null, finish = null, hasMoved = null;
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing || !isArranging) return;
  if (hasMoved()) dock.say("Press Cancel to put everything back, or Done to keep it.");
  else cancel();
});
const nameOf = (id) => widgets.get(id).title || id;

function drawOff(dropped, isPulling = false) {
  dock.el.querySelector("[data-group]").disabled = !widgetsShown().length;
  if (!isPulling) dock.show(off, dropped);
  if (!widgetsShown().length) fill(grid, html`<p class="none">Every widget is off the page.</p>`);
  placePet();
  fit();
}
const onThePage = () => arrange.swap(whole.filter((id) => !off.includes(id)));

function takeOff(id, rect) {
  off = [...off, id];
  onThePage();
  drawOff(rect && { id, rect });
  dock.say(`${nameOf(id)} is off the page.${acts ? " What this page does by itself, like a warning, goes on." : ""}`);
  if (!rect) dock.el.querySelector(`[data-back="${id}"]`).focus({ preventScroll: true });
}

function putBack(id, { press = null, isKey = false }) {
  const w = widgets.get(id);
  off = off.filter((other) => other !== id);
  w.root.inert = false;
  grid.querySelector(":scope>.none")?.remove();
  onThePage();
  begin(w);
  draw(w);
  drawOff(null, press !== null);
  if (!press) arrange.reveal(id);
  dock.say(`${nameOf(id)} is back on the page.`);
  if (isKey) w.root.focus({ preventScroll: true });
  if (press) arrange.pull(id, press);
}

function glimpse(w) {
  if (!w.draw || !w.front.matches(".wait")) return;
  try {
    w.draw(w, dataFor(w));
  } catch {
    w.drawn = null;
    w.front.classList.add("wait");
  }
}

function addGroup() {
  const names = Array.from({ length: whole.length + 1 }, (_, i) => `# New group${i ? ` ${i + 1}` : ""}`);
  const heading = names.find((name) => !whole.includes(name));
  arrange.swap([...shown, heading]);
  const { root, bar } = sectionOf(heading), input = bar.querySelector("input");
  root.scrollIntoView({ block: "center" });
  input.focus({ preventScroll: true });
  input.select();
  dock.say("Name the group, then drag widgets into it.");
}

function nameGroup(input) {
  const { heading } = input.closest("[data-heading]").dataset, name = headingFrom(input.value), section = sectionOf(heading);
  const isTaken = name !== heading && whole.includes(name);
  if (!name || name === heading || isTaken) {
    entitle(section, heading);
    if (isTaken) dock.say(`There is already a group named ${headingText(name)}.`);
    return;
  }
  const { [heading]: made = heading, ...others } = renamed, now = (ids) => ids.map((id) => (id === heading ? name : id));
  renamed = { ...others, [name]: made };
  whole = now(whole);
  shown = now(shown);
  sections.delete(heading);
  sections.set(name, section);
  entitle(section, name);
  arrange.label();
  dock.say(`The group is now named ${headingText(name)}.`);
}

function ungroup(heading) {
  const { ids } = groupsOf(shown).find((g) => g.heading === heading);
  whole = whole.filter((id) => id !== heading);
  arrange.swap(shown.filter((id) => id !== heading));
  const above = groupsOf(shown).find((g) => g.ids.includes(ids[0]))?.heading;
  dock.say(`${headingText(heading)} is not a group any more.${ids.length ? ` Its widgets are ${above ? `in ${headingText(above)} now` : "still here"}.` : ""}`);
  dock.el.querySelector("[data-group]").focus({ preventScroll: true });
}

const SLOW_MS = 1_500, MOST_UNSAVED = 8;
let unsaved = [];
function startArranging() {
  widgetsShown().forEach((w) => { w.closeForm?.(); turn(w, false); });
  isArranging = true;
  const before = { ids: shown, whole, off, renamed };
  document.documentElement.classList.add("docked");
  off.forEach((id) => glimpse(widgets.get(id)));
  dock.open();
  arrange.turn(true);
  pet.hide(true);
  drawOff();
  parent.postMessage({ twin: "arranging", isOn: true }, "*");
  const stop = async (next) => {
    arrange.turn(false);
    isArranging = false;
    dock.close();
    document.documentElement.classList.remove("docked");
    off = next.off;
    renamed = next.renamed;
    pet.hide(false);
    const isSame = !unsaved.length && next.ids.join() === before.ids.join() && next.off.join() === before.off.join();
    const start = { order: before.whole, renamed: before.renamed, off: before.off };
    if (!isSame) unsaved = [...unsaved.slice(0, 1), ...unsaved.slice(1).slice(-MOST_UNSAVED), start];
    const saving = isSame ? null : save(ORDER, { ...page.kept[ORDER], base: layout, order: next.whole, renamed: renamedNow(renamed, next.whole, layout), off: next.off, from: unsaved, at: Date.now() });
    if (saving) saves++;
    placed = null;
    place();
    const slow = setTimeout(tellArranged, SLOW_MS);
    const why = await saving;
    clearTimeout(slow);
    if (!why) unsaved = unsaved.slice(unsaved.indexOf(start) + 1);
    else if (!isArranging) unsaved = [];
    if (saving) saves--;
    if (!isArranging) {
      if (saving && !saves) tellArranged();
      placeWhenQuiet();
    }
    if (why) dock.say(why);
  };
  finish = () => {
    if (document.activeElement.matches("[data-heading] input")) nameGroup(document.activeElement);
    const unused = new Set(groupsOf(whole).filter((g) => /^# New group( \d+)?$/.test(g.heading ?? "") && !g.ids.length).map((g) => g.heading));
    const used = (ids) => ids.filter((id) => !unused.has(id));
    void stop({ ids: used(shown), whole: used(whole), off, renamed });
  };
  cancel = () => void stop(before);
  const all = () => JSON.stringify([whole, off, renamed]), wasAll = all();
  hasMoved = () => all() !== wasAll;
  grid.tabIndex = -1;
  grid.focus({ preventScroll: true });
}
for (const [pick, act] of [["group", () => addGroup()], ["undo", () => cancel()], ["done", () => finish()]]) dock.el.querySelector(`[data-${pick}]`).addEventListener("click", act);
document.addEventListener("arrange", ({ detail: { isOn, acts: does } }) => {
  acts = does === true;
  if (isOn === isArranging || !page.data) return;
  if (isOn) startArranging();
  else finish();
});
grid.addEventListener("click", ({ target }) => {
  const root = isArranging && target.closest(".tw-take") ? target.closest(".w") : null;
  const w = widgetsShown().find((one) => one.root === root);
  if (w) takeOff(w.id);
  const gone = isArranging && target.closest("[data-ungroup]");
  if (gone) ungroup(gone.closest("[data-heading]").dataset.heading);
});
grid.addEventListener("change", ({ target }) => isArranging && target.closest("[data-heading]") && nameGroup(target));
selectOnPress(grid, (target) => isArranging && target.matches("[data-heading] input"));
markNumbers(grid);
grid.addEventListener("keydown", (e) => {
  const input = isArranging && e.target.closest("[data-heading] input");
  if (!input || e.isComposing || !["Enter", "Escape"].includes(e.key)) return;
  e.stopImmediatePropagation();
  if (e.key === "Escape") entitle(sectionOf(input.closest("[data-heading]").dataset.heading), input.closest("[data-heading]").dataset.heading);
  input.blur();
});

document.addEventListener("tw-unsaved", ({ detail }) => dock.say(detail));

let placed = null;
function place() {
  const letter = options[twin.path] ? twin.path : isGallery() || !letters.length ? null : letters[0];
  const { base, order, renamed: names, off: gone } = page.kept[ORDER] ?? {};
  const now = JSON.stringify([letter, isGallery(), base, order, names, gone]);
  if (placed === now || isArranging) return;
  placed = now;
  off = offNow();
  whole = isGallery() ? [] : wholeOf(letter);
  renamed = renamedNow(page.kept[ORDER]?.renamed, whole, layout);
  shown = isGallery() ? letters.map((l) => options[l].widget) : layoutOf(letter);
  grid.classList.toggle("gallery", isGallery());
  for (const w of widgetsShown()) {
    begin(w);
    w.root.classList.toggle("new", letter !== null && w.id === options[letter].widget);
    if (!isGallery()) w.name.textContent = w.title;
  }
  for (const { root } of widgets.values()) root.remove();
  grid.replaceChildren();
  if (isGallery()) grid.append(...letters.map((l) => {
    const card = document.createElement("figure"), words = document.createElement("figcaption");
    fill(words, html`<b>${l.toUpperCase()}</b>${options[l].says}`);
    card.append(widgets.get(options[l].widget).root, words);
    return card;
  }));
  else mount();
  if (!widgetsShown().length) fill(grid, html`<p class="none">${character(off.length ? "look" : "listen", { size: 112 })}${off.length ? "Every widget is off the page. Press Arrange to put one back." : "Nothing is here yet."}${!off.length && html`<button class="pill" data-add>Add a widget</button>`}</p>`);
  grid.querySelector(":scope>.none>[data-add]")?.addEventListener("click", () => parent.postMessage({ twin: "add" }, "*"));
  footer(letter);
  paintLabels();
  fit();
  page.redraw();
  const fresh = widgetsShown().find((w) => w.root.classList.contains("new"))?.root;
  fresh?.scrollIntoView({ block: fresh.getBoundingClientRect().height > innerHeight - 160 ? "start" : "center" });
}

const QUIET_MS = 700;
let isPressing = false, waiting = 0;
addEventListener("pointerdown", ({ button }) => { isPressing = button === 0; }, true);
for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(() => { isPressing = false; }), true);
const isTyping = () => grid.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range]),textarea,select,[contenteditable]");
function placeWhenQuiet() {
  clearTimeout(waiting);
  if (placed !== null && !isArranging && (isTyping() || isPressing)) waiting = setTimeout(placeWhenQuiet, QUIET_MS);
  else place();
}

const ACROSS = { 2: 410, 4: 834, 6: 1_280 };
const PHONE = 600, WIDE = 1_180;
const NEARLY = 0.9, SCROLLED = 1.15;
const ROW = 214, AROUND = 60, PERCH = 44, FOOT = 74, HEADING = 54;
function fit() {
  if (grid.querySelector(".w.held")) return;
  const wide = document.documentElement.clientWidth;
  const groups = groupsOf(shown).filter(({ heading, ids }) => ids.length || (isArranging && heading !== null)).map(({ heading, ids }) => {
    const boxes = ids.map((id) => BOXES[widgets.get(id).size]);
    return { heading, boxes, across: boxes.reduce((all, [cells]) => all + cells, 0) };
  });
  const across = Math.max(0, ...groups.map((g) => g.across));
  const most = isGallery() || across > 4 ? 6 : across > 2 ? 4 : 2;
  const isWide = wide >= WIDE;
  const columns = Math.min(most, wide < ACROSS[4] * NEARLY ? 2 : isWide ? 6 : 4);
  const hasPet = !letters.length && shown.length > 0;
  grid.classList.toggle("perched", hasPet);
  const high = AROUND + (hasPet ? PERCH : 0) + (foot.hidden ? 0 : FOOT) + ROW * Math.max(2, groups.reduce((rows, g) => rows + rowsOf(g.boxes, columns), 0)) + HEADING * groups.filter((g) => g.heading !== null).length;
  grid.style.setProperty("--n", columns);
  const inHeight = innerHeight / high, inWidth = wide / ACROSS[isWide ? 6 : columns];
  grid.style.zoom = !isWide ? Math.min(wide < PHONE ? 1.25 : SCROLLED, inWidth) : inHeight < NEARLY ? Math.min(SCROLLED, inWidth) : Math.min(1.7, inWidth, inHeight);
}

async function start() {
  const wanted = letters.length ? letters.flatMap(layoutOf) : layout;
  await Promise.all([...new Set(wanted)].filter((id) => !isHeading(id)).map(load));
  twin.store.on(({ key, value }) => { page.kept[key] = value ?? null; if (key === ORDER) placeWhenQuiet(); page.redraw(); });
  for (const key of new Set([ORDER, ...[...widgets.values()].flatMap((w) => w.keeps ?? [])])) page.kept[key] = (await twin.store.get(key)) ?? null;
  twin.on((data) => { page.data = structuredClone(data); placeWhenQuiet(); page.redraw(); });
}
addEventListener("resize", fit);
addEventListener("resize", dressNames);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", dressNames);
document.addEventListener("transitionend", ({ target }) => target.contains(grid) && dressNames());
for (const el of [document.documentElement, document.body]) new MutationObserver(dressNames).observe(el, { attributes: true });
new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
setInterval(page.redraw, 30_000);
void start();
