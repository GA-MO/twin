const SAFE = Symbol("safe");
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const text = (v) => (Array.isArray(v) ? v.map(text).join("") : v?.[SAFE] !== undefined ? v[SAFE] : v === null || v === undefined || v === false ? "" : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
export const html = (parts, ...values) => ({ [SAFE]: parts.reduce((out, part, i) => out + text(values[i - 1]) + part) });
export const fill = (el, markup) => { el.innerHTML = text(markup); };

export const some = (n, one, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
export const list = (names) => (names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`);
export const dayOf = (d = new Date()) => d.toLocaleDateString("sv-SE");
export const daysSince = (day) => Math.max(0, Math.round((new Date(`${dayOf()}T12:00`) - new Date(`${day}T12:00`)) / 86_400_000));
export const ago = (ms) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes} min` : minutes < 1_440 ? `${Math.round(minutes / 60)} h` : some(Math.round(minutes / 1_440), "day");
};
export const runFor = (etime) => {
  const [, days = 0, hours = 0, minutes = 0] = etime.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):\d+$/) ?? [];
  return Number(days) ? some(Number(days), "day") : Number(hours) ? `${Number(hours)} h` : Number(minutes) ? `${Number(minutes)} min` : "a moment";
};

export const widgets = {};
export function lay(grid, defs) {
  for (const [id, { title, ...behind }] of Object.entries(defs)) {
    const root = document.createElement("section");
    root.className = `w ${id}`;
    root.setAttribute("aria-label", title);
    fill(root, html`<div class="turn"><div class="box front wait"></div><div class="box back" inert><h3>${title}</h3><p class="says">${behind.says}</p>${behind.code && html`<pre>${behind.code}</pre>`}<dl>${["reads", "looks", "hears", "keeps", "does"].filter((k) => behind[k]?.length).map((k) => html`<div class="${k}"><dt>${k}</dt><dd>${behind[k].map((name) => html`<code>${name}</code>`)}</dd></div>`)}</dl></div></div><button class="name"></button>`);
    const w = { id, root, title, front: root.querySelector(".front"), back: root.querySelector(".back"), name: root.querySelector(".name"), drawn: null };
    w.name.textContent = title;
    w.name.addEventListener("click", () => turn(w, !root.classList.contains("flipped")));
    widgets[id] = w;
    grid.append(root);
  }
}
export function turn(w, isBack) {
  w.root.classList.toggle("flipped", isBack);
  w.front.inert = isBack;
  w.back.inert = !isBack;
  w.name.setAttribute("aria-expanded", isBack);
}

export function part(id, inputs, draw) {
  const w = widgets[id], now = JSON.stringify(inputs);
  if (w.drawn === now) return;
  w.drawn = now;
  w.front.classList.remove("wait", "sorry");
  const held = w.front.contains(document.activeElement) ? document.activeElement : null;
  const at = held?.dataset.key, selection = held?.selectionStart;
  try {
    draw(w);
    const again = at && w.front.querySelector(`[data-key="${at}"]`);
    again?.focus({ preventScroll: true });
    if (again && typeof selection === "number") again.setSelectionRange(selection, selection);
  } catch (e) {
    console.error(id, e);
    sorry(w, "This widget broke. The others still work.");
  }
}
export function sorry(w, why) {
  w.front.classList.add("sorry");
  fill(w.front, html`<div class="in col"><h3>${w.title}</h3><p class="sub mt clip3">${why}</p></div>`);
}
export function from(id, source, extra, draw) {
  const w = widgets[id];
  if (source.value === null && !source.failed) return;
  part(id, [source.value, source.value === null ? source.failed : null, extra], (el) => (source.value === null ? sorry(el, `Could not look: ${source.failed.why}`) : draw(el, source.value)));
}
export const press = (w, pick, run) => w.front.querySelectorAll(pick).forEach((el) => el.addEventListener("click", () => run(el)));
