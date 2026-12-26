import { faces } from "./character.js";
import { page, save } from "./page.js";
import { selectOnPress } from "./select.js";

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
  const hours = Math.round(minutes / 60), days = Math.round(minutes / 1_440);
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes} min` : minutes < 1_440 ? `${hours} h` : some(days, "day");
};

export { page };
export const keep = async (key, value) => {
  const why = key.startsWith("twin.") ? `Keys that start with twin. are twin's own, so pick another name for ${key}.` : await save(key, value);
  if (why) document.dispatchEvent(new CustomEvent("tw-unsaved", { detail: why }));
  return why;
};
export const did = (kind, text, open = null) => document.dispatchEvent(new CustomEvent("did", { detail: { kind, text, open } }));

export async function run(w, action, input) {
  const outcome = await twin.do(action, input);
  w.trouble = outcome.state === "failed" ? outcome.why : null;
  page.redraw();
  return outcome.state === "done" ? outcome : null;
}
export const ask = (w, words) => run(w, "chat.open", { text: words });
export const whyIn = (w) => w.trouble && html`<p class="why" role="alert">${w.trouble}</p>`;
export const press = (w, pick, act) => w.front.querySelectorAll(pick).forEach((el) => el.addEventListener("click", () => act(el)));

export function sorry(w, why) {
  w.front.classList.add("sorry");
  fill(w.front, html`<div class="in col"><h3>${w.title}</h3><p class="sub mt clip3">${why}</p></div>`);
}
export function part(w, inputs, draw) {
  const now = JSON.stringify([inputs, w.trouble]);
  if (w.drawn === now) return;
  w.drawn = now;
  w.front.classList.remove("wait", "sorry");
  delete w.front.dataset.broke;
  const held = w.front.contains(document.activeElement) ? document.activeElement : null;
  const key = held?.dataset.key, selection = held?.selectionStart;
  const scrolled = [...w.front.querySelectorAll("[data-key]")].flatMap((el) => (el.scrollTop ? [[el.dataset.key, el.scrollTop]] : []));
  draw();
  for (const [name, top] of scrolled) w.front.querySelector(`[data-key="${CSS.escape(name)}"]`)?.scrollTo(0, top);
  const again = key && w.front.querySelector(`[data-key="${key}"]`);
  again?.focus({ preventScroll: true });
  if (again && typeof selection === "number") again.setSelectionRange(selection, selection);
}
export function from(w, source, inputs, draw) {
  if (source.value === null && !source.failed) return;
  part(w, [source.value, source.value === null ? source.failed : null, inputs], () => (source.value === null ? sorry(w, `Could not look: ${source.failed.why}`) : draw(source.value)));
  const isOld = source.value !== null && source.failed !== null, since = source.looked ?? source.at, age = Date.now() - since < 60_000 ? null : ago(since);
  w.name.classList.toggle("tw-old", isOld);
  if (!w.isSaved) w.name.textContent = isOld ? `⚠ ${age ? `Not updated for ${age}` : "Not updated"}: ${source.failed.why}` : w.title;
}

export function character(mood = "look", { who = "twin", size = 96 } = {}) {
  const { kind, vars, inside } = faces[who]?.[mood] ?? faces.twin.look;
  return html`<span class="${kind}" style="--s:${Number(size)}px;${vars}" aria-hidden="true">${{ [SAFE]: inside }}</span>`;
}
export const come = (w, mood = "ask") => document.dispatchEvent(new CustomEvent("come", { detail: { id: w.id, mood } }));

const SAVED_MS = 1_800, SLOW_MS = 1_000;
const TURN_MS = 520;
export function form(w, { title, fields, note, save }) {
  const opener = document.activeElement;
  const back = document.createElement("div");
  back.className = "tw-box tw-back tw-form in col";
  fill(back, html`<h3>${title}</h3><button class="tw-cancel" aria-label="Cancel">×</button>${fields.map((f) => html`<label><span>${f.label}</span><input name="${f.name}" type="${f.type ?? "text"}" inputmode="${f.type ? "text" : "decimal"}" maxlength="200" autocomplete="off" value="${f.value ?? ""}" placeholder="${f.hint}"></label>`)}<div class="mt tw-foot"><p class="sub" role="status">${note}</p><button class="tw-done">Done</button></div>`);
  w.root.querySelector(".tw-turn").append(back);
  w.front.inert = true;
  const close = () => {
    w.closeForm = null;
    w.root.classList.remove("turned", "asks");
    back.inert = true;
    setTimeout(() => {
      back.remove();
      if (w.closeForm) return;
      w.front.inert = false;
      (opener?.isConnected ? opener : w.front.querySelector("button"))?.focus({ preventScroll: true });
    }, TURN_MS);
  };
  w.closeForm = close;
  const input = (name) => back.querySelector(`[name=${name}]`);
  const status = back.querySelector("[role=status]");
  const say = (words, isWrong = false) => {
    status.textContent = words;
    status.classList.toggle("tw-wrong", isWrong);
  };
  const selectAll = selectOnPress(back, (target) => target.matches("input"));
  const goTo = (name) => {
    input(name).focus({ preventScroll: true });
    selectAll(input(name));
  };
  const button = back.querySelector(".tw-done");
  let isSaving = false;
  const done = async () => {
    if (isSaving) return;
    const values = {}, changed = {};
    for (const f of fields) {
      const typed = input(f.name).value.trim();
      const n = Number(typed.replaceAll(",", ""));
      if (!f.type && typed && !(Number.isFinite(n) && (f.min === undefined ? n > 0 : n >= f.min) && n <= (f.max ?? Infinity))) {
        const least = f.min === undefined ? "more than 0" : `${f.min.toLocaleString("en")} or more`, most = f.max === undefined ? "" : `, up to ${f.max.toLocaleString("en")}`;
        say(`${f.label}: ${least}${most}`, true);
        return goTo(f.name);
      }
      values[f.name] = typed === "" ? null : f.type ? typed : n;
      if (typed !== String(f.value ?? "").trim()) changed[f.name] = values[f.name];
    }
    isSaving = true;
    const slow = setTimeout(() => { button.textContent = "Saving…"; }, SLOW_MS);
    const why = await (async () => save(values, changed))().finally(() => {
      clearTimeout(slow);
      button.textContent = "Done";
      isSaving = false;
    });
    if (w.closeForm !== close) return;
    if (why) return say(why, true);
    close();
    if (!w.title) return;
    w.isSaved = true;
    w.name.textContent = `✓ ${w.title}`;
    setTimeout(() => {
      w.isSaved = false;
      w.name.textContent = w.title;
      w.drawn = null;
      page.redraw();
    }, SAVED_MS);
  };
  button.addEventListener("click", done);
  back.querySelector(".tw-cancel").addEventListener("click", close);
  back.addEventListener("input", ({ target }) => {
    if (target.type === "date") say(target.value ? new Date(`${target.value}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : (note ?? ""));
    else if (status.classList.contains("tw-wrong")) say(note ?? "");
  });
  back.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Enter" && e.target.matches("input")) void done();
  });
  void back.offsetWidth;
  w.root.classList.add("turned", "asks");
  goTo(fields[0].name);
}
