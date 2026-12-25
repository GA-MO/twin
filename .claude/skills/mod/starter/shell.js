import { layout, options } from "./layout.js";
import { broke, fill, html, page } from "./kit.js";

const CELLS = { s: 1, m: 2, l: 4 }, ACROSS_OF = { s: 1, m: 2, l: 2 };
const BEHIND = ["reads", "looks", "hears", "keeps", "does"];
const letters = Object.keys(options);
const grid = document.getElementById("grid"), foot = document.getElementById("foot");
const widgets = new Map();
let shown = [];

const styled = (href) => new Promise((ready) => {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href, onload: ready, onerror: ready });
  document.head.append(link);
});

const namesIn = (w, key) => [w.about[key] ?? []].flat();
async function load(id) {
  const root = document.createElement("section");
  const w = { id, root, title: id, size: "s", front: null, back: null, name: null, drawn: null, trouble: null, draw: null };
  const [module] = await Promise.allSettled([import(`./widgets/${id}.js`), styled(`widgets/${id}.css`)]);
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
  w.front.inert = isBack;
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
page.redraw = () => { if (page.data) shown.forEach((id) => draw(widgets.get(id))); };

const layoutOf = (letter) => {
  const { widget, layout: own } = options[letter] ?? {};
  return (own ?? layout).flatMap((id) => (id !== "new" ? [id] : widget ? [widget] : []));
};
const isGallery = () => letters.length > 0 && !options[twin.path] && letters.every((l) => options[l].widget);

function footer(letter) {
  const behind = shown.map((id) => widgets.get(id)).filter((w) => w.back);
  foot.hidden = !letters.length && !behind.length;
  foot.classList.toggle("picks", letters.length > 0);
  if (letters.length) {
    fill(foot, html`<nav class="pick">${isGallery() ? "" : html`<button data-letter="all">All</button>`}${letters.map((l) => html`<button data-letter="${l}" aria-current="${l === letter}">${l.toUpperCase()}</button>`)}</nav><p>${letter ? options[letter].says : "Press a letter to see it on the page. Everything here works."}</p>`);
    foot.querySelectorAll("[data-letter]").forEach((b) => b.addEventListener("click", () => { twin.path = b.dataset.letter; place(); }));
  } else if (behind.length) {
    const every = (key) => [...new Set(behind.flatMap((w) => namesIn(w, key)))];
    fill(foot, html`<button class="flip" aria-pressed="false">See what each one uses</button><p></p>`);
    const [flip, sum] = foot.children;
    flip.addEventListener("click", () => {
      const isBack = flip.getAttribute("aria-pressed") !== "true";
      flip.setAttribute("aria-pressed", isBack);
      flip.textContent = isBack ? "Back to the widgets" : "See what each one uses";
      const looks = every("looks"), wishes = looks.filter((s) => s.startsWith("ask")).length;
      sum.textContent = isBack ? `${every("reads").length} kinds of twin's data, ${looks.length} sources with ${wishes} searched by Claude, ${every("hears").length} events, ${every("does").length} actions` : "";
      behind.forEach((w, i) => setTimeout(() => turn(w, isBack), i * 45));
    });
  }
}

let placed = null;
function place() {
  const letter = options[twin.path] ? twin.path : isGallery() || !letters.length ? null : letters[0];
  const now = JSON.stringify([letter, isGallery()]);
  if (placed === now) return;
  placed = now;
  shown = isGallery() ? letters.map((l) => options[l].widget) : layoutOf(letter);
  grid.classList.toggle("gallery", isGallery());
  grid.replaceChildren(...shown.map((id, i) => {
    const { root, name, title } = widgets.get(id);
    const isNew = letter !== null && id === options[letter].widget;
    root.classList.toggle("new", isNew);
    if (!isGallery()) name.textContent = title;
    if (!isGallery()) return root;
    const card = document.createElement("figure");
    const words = document.createElement("figcaption");
    fill(words, html`<b>${letters[i].toUpperCase()}</b>${options[letters[i]].says}`);
    card.append(root, words);
    return card;
  }));
  if (!shown.length) fill(grid, html`<p class="none">Nothing is here yet. Ask for a widget.</p>`);
  footer(letter);
  fit();
  page.redraw();
  grid.querySelector(".new")?.scrollIntoView({ block: "center" });
}

const ACROSS = { 2: 410, 4: 834, 6: 1_280 };
const ROW = 214, AROUND = 60, FOOT = 74;
function fit() {
  const wide = document.documentElement.clientWidth;
  const cells = shown.reduce((sum, id) => sum + CELLS[widgets.get(id).size], 0);
  const across = shown.reduce((sum, id) => sum + ACROSS_OF[widgets.get(id).size], 0);
  const most = isGallery() || across > 4 ? 6 : across > 2 ? 4 : 2;
  const columns = Math.min(most, wide < 600 ? 2 : wide < 1_024 ? 4 : 6);
  const high = AROUND + (foot.hidden ? 0 : FOOT) + ROW * Math.max(2, Math.ceil(cells / columns));
  grid.style.setProperty("--n", columns);
  grid.style.zoom = wide < 1_024 ? Math.min(1.25, wide / ACROSS[wide < 600 ? 2 : 4]) : Math.min(1.7, Math.max(0.8, Math.min(wide / ACROSS[6], innerHeight / high)));
}

async function start() {
  const wanted = letters.length ? letters.flatMap(layoutOf) : layoutOf(null);
  await Promise.all([...new Set(wanted)].map(load));
  twin.store.on(({ key, value }) => { page.kept[key] = value ?? null; page.redraw(); });
  for (const key of new Set([...widgets.values()].flatMap((w) => w.keeps ?? []))) page.kept[key] = (await twin.store.get(key)) ?? null;
  twin.on((data) => { page.data = structuredClone(data); place(); page.redraw(); });
}
addEventListener("resize", fit);
new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
setInterval(page.redraw, 30_000);
void start();
