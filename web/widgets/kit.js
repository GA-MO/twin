import { faces } from "./character.js";

const SAFE = Symbol("safe");
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const text = (v) => (Array.isArray(v) ? v.map(text).join("") : v?.[SAFE] !== undefined ? v[SAFE] : v === null || v === undefined || v === false ? "" : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
export const html = (parts, ...values) => ({ [SAFE]: parts.reduce((out, part, i) => out + text(values[i - 1]) + part) });
export const fill = (el, markup) => {
  el.classList.remove("wait");
  el.innerHTML = text(markup);
};

const DAY_MS = 86_400_000;
export const count = (n) => Math.round(n).toLocaleString("en");
export const short = (n) => n.toLocaleString("en", n < 1_000_000 ? {} : { notation: "compact", maximumFractionDigits: 1 });
export const signed = (n) => `${n < 0 ? "−" : "+"}${count(Math.abs(n))}`;
export const some = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const list = (names) => (names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`);
export const clock = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const hourText = (h) => `${String(h).padStart(2, "0")}:00`;
export const dayOf = (d = new Date()) => d.toLocaleDateString("sv-SE");
export const dayText = (day) => new Date(`${day}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const daysUntil = (day) => Math.round((new Date(`${day}T12:00`) - new Date(`${dayOf()}T12:00`)) / DAY_MS);
export const daysSince = (day) => Math.max(0, -daysUntil(day));
export const ago = (ms) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes} min` : minutes < 1_440 ? `${Math.round(minutes / 60)} h` : some(Math.round(minutes / 1_440), "day");
};

export const page = { data: null, kept: {}, redraw() {} };
export async function keep(key, value) {
  page.kept[key] = value;
  page.redraw();
  const saved = value === null ? await twin.store.remove(key) : await twin.store.set(key, value);
  if (saved.state !== "failed") return null;
  if (page.kept[key] === value) page.kept[key] = (await twin.store.get(key)) ?? null;
  page.redraw();
  return saved.why;
}
export const did = (kind, text, open = null) => document.dispatchEvent(new CustomEvent("did", { detail: { kind, text, open } }));

export async function run(w, action, input) {
  const outcome = await twin.do(action, input);
  w.trouble = outcome.state === "failed" ? outcome.why : null;
  page.redraw();
  return outcome.state === "done";
}
export const ask = (w, words) => run(w, "chat.open", { text: words });
export const whyIn = (w) => w.trouble && html`<p class="why" role="alert">${w.trouble}</p>`;
export const press = (w, pick, act) => w.front.querySelectorAll(pick).forEach((el) => el.addEventListener("click", () => act(el)));

export function sorry(w, why) {
  w.front.classList.add("sorry");
  fill(w.front, html`<div class="in col"><h3>${w.title}</h3><p class="sub mt clip3">${why}</p></div>`);
}
export function broke(w, e) {
  console.error(w.id, e);
  w.drawn = null;
  sorry(w, "This widget broke. The others still work.");
  w.front.dataset.broke = `${w.title}: ${e instanceof Error ? e.message : e}`;
}
export function part(w, inputs, draw) {
  const now = JSON.stringify([inputs, w.trouble]);
  if (w.drawn === now) return;
  w.drawn = now;
  w.front.classList.remove("wait", "sorry");
  delete w.front.dataset.broke;
  const held = w.front.contains(document.activeElement) ? document.activeElement : null;
  const key = held?.dataset.key, selection = held?.selectionStart;
  draw();
  const again = key && w.front.querySelector(`[data-key="${key}"]`);
  again?.focus({ preventScroll: true });
  if (again && typeof selection === "number") again.setSelectionRange(selection, selection);
}
export function from(w, source, inputs, draw) {
  if (source.value === null && !source.failed) return;
  part(w, [source.value, source.value === null ? source.failed : null, inputs], () => (source.value === null ? sorry(w, `Could not look: ${source.failed.why}`) : draw(source.value)));
  w.name.textContent = source.value !== null && source.failed ? `${w.title}, from ${ago(source.looked ?? source.at)} ago` : w.title;
}

export function character(mood = "look", { who = "twin", size = 96 } = {}) {
  const { kind, vars, inside } = faces[who]?.[mood] ?? faces.twin.look;
  return html`<span class="${kind}" style="--s:${Number(size)}px;${vars}" aria-hidden="true">${{ [SAFE]: inside }}</span>`;
}
export const come = (w, mood = "ask") => document.dispatchEvent(new CustomEvent("come", { detail: { id: w.id, mood } }));

const TURN_MS = 520;
export function form(w, { title, fields, note, save }) {
  const opener = document.activeElement;
  const back = document.createElement("div");
  back.className = "box back form in col";
  fill(back, html`<h3>${title}</h3>${fields.map((f) => html`<label><span>${f.label}</span><input name="${f.name}" type="${f.type ?? "text"}" inputmode="${f.type ? "text" : "decimal"}" maxlength="40" autocomplete="off" value="${f.value ?? ""}" placeholder="${f.hint}"></label>`)}<div class="mt foot"><p class="sub" role="status">${note}</p><button class="done">Done</button></div>`);
  w.root.querySelector(".turn").append(back);
  w.front.inert = true;
  const close = () => {
    w.closeForm = null;
    w.root.classList.remove("turned", "asks");
    w.front.inert = false;
    back.inert = true;
    setTimeout(() => back.remove(), TURN_MS);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else w.front.querySelector("button")?.focus({ preventScroll: true });
  };
  w.closeForm = close;
  const input = (name) => back.querySelector(`[name=${name}]`);
  const say = (why) => { back.querySelector("[role=status]").textContent = why; };
  const done = async () => {
    const values = {};
    for (const f of fields) {
      const typed = input(f.name).value.trim();
      const n = Number(typed.replaceAll(",", ""));
      if (!f.type && typed && !(Number.isFinite(n) && n > 0 && n <= f.max)) {
        say(`${f.label}: more than 0, up to ${count(f.max)}`);
        return input(f.name).focus();
      }
      values[f.name] = typed === "" ? null : f.type ? typed : n;
    }
    const why = await save(values);
    if (why) say(why);
    else close();
  };
  back.querySelector(".done").addEventListener("click", done);
  back.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Enter" && e.target.matches("input")) void done();
  });
  void back.offsetWidth;
  w.root.classList.add("turned", "asks");
  input(fields[0].name).focus({ preventScroll: true });
}
