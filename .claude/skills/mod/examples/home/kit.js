const SAFE = Symbol("safe");
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const text = (v) => (Array.isArray(v) ? v.map(text).join("") : v?.[SAFE] !== undefined ? v[SAFE] : v === null || v === undefined || v === false ? "" : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
export const html = (parts, ...values) => ({ [SAFE]: parts.reduce((out, part, i) => out + text(values[i - 1]) + part) });
export const fill = (el, markup) => { el.innerHTML = text(markup); };

export const count = (n) => Math.round(n).toLocaleString("en");
export const short = (n) => n.toLocaleString("en", n < 1_000_000 ? {} : { notation: "compact", maximumFractionDigits: 1 });
export const signed = (n) => `${n < 0 ? "−" : "+"}${count(Math.abs(n))}`;
export const clock = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const hourText = (h) => `${String(h).padStart(2, "0")}:00`;
export const dayOf = (d = new Date()) => d.toLocaleDateString("sv-SE");
export const dayText = (day) => new Date(`${day}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const daysUntil = (day) => Math.round((new Date(`${day}T12:00`) - new Date(`${dayOf()}T12:00`)) / 86_400_000);
export const ago = (ms) => {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  return minutes < 60 ? `${Math.max(1, minutes)} min ago` : minutes < 2_880 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1_440)} days ago`;
};

const ORDER = ["jobs", "gold", "air", "today", "water", "twin", "gigs", "npm", "trip"];
const NAMES = { jobs: "Jobs", gold: "Gold", air: "Air", today: "Today", water: "Water", twin: "", gigs: "Gigs", npm: "npm", trip: "Trip" };
export const widgets = Object.fromEntries(ORDER.map((id) => {
  const root = document.createElement("section");
  root.className = `w ${id}`;
  root.setAttribute("aria-label", NAMES[id]);
  root.innerHTML = `<div class="turn"><div class="box front wait"></div></div><p class="name"></p>`;
  root.querySelector(".name").textContent = NAMES[id];
  return [id, { root, front: root.querySelector(".front"), name: root.querySelector(".name"), title: NAMES[id], drawn: null }];
}));

export function part(id, inputs, draw) {
  const w = widgets[id];
  const now = JSON.stringify(inputs);
  if (w.drawn === now) return;
  w.drawn = now;
  w.front.classList.remove("wait", "sorry");
  try {
    draw(w);
  } catch (e) {
    console.error(id, e);
    sorry(w, "This widget broke. The others still work.");
  }
}

export function sorry(w, why) {
  w.front.classList.add("sorry");
  fill(w.front, html`<div class="in col"><h3>${w.title}</h3><p class="sub mt clip3">${why}</p></div>`);
}

export function from(id, source, draw, extra = null) {
  const w = widgets[id];
  if (source.value === null && !source.failed) return;
  part(id, [source.value, source.value === null ? source.failed : null, extra], (el) => (source.value === null ? sorry(el, `Could not look: ${source.failed.why}`) : draw(el, source.value)));
  w.name.textContent = source.value !== null && source.failed ? `${w.title}, from ${ago(source.looked ?? source.at)}` : w.title;
}

const FORM_MS = 520;
export function flip(w, { title, fields, note, save }) {
  const turn = w.root.querySelector(".turn");
  const opener = document.activeElement;
  const back = document.createElement("div");
  back.className = "box back in col";
  fill(back, html`<h3>${title}</h3>${fields.map((f) => html`<label><span>${f.label}</span><input name="${f.name}" type="${f.type ?? "text"}" inputmode="${f.type ? "text" : "decimal"}" maxlength="40" autocomplete="off" value="${f.value ?? ""}" placeholder="${f.hint}"></label>`)}<div class="mt foot"><p class="sub" role="status">${note}</p><button class="done">Done</button></div>`);
  turn.append(back);
  w.front.inert = true;
  const close = () => {
    w.root.classList.remove("flipped");
    w.front.inert = false;
    back.inert = true;
    setTimeout(() => back.remove(), FORM_MS);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else w.front.querySelector("button")?.focus({ preventScroll: true });
  };
  const input = (name) => back.querySelector(`[name=${name}]`);
  const done = async () => {
    const values = {};
    for (const f of fields) {
      if (f.type) {
        values[f.name] = input(f.name).value.trim() || null;
        continue;
      }
      const typed = input(f.name).value.replaceAll(",", "").trim();
      const n = Number(typed);
      if (typed !== "" && !(Number.isFinite(n) && n > 0 && n <= f.max)) {
        back.querySelector("[role=status]").textContent = `${f.label}: more than 0, up to ${count(f.max)}`;
        input(f.name).focus();
        return;
      }
      values[f.name] = typed === "" ? null : n;
    }
    const why = await save(values);
    if (why) back.querySelector("[role=status]").textContent = why;
    else close();
  };
  back.querySelector(".done").addEventListener("click", done);
  back.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Enter" && e.target.matches("input")) void done();
  });
  void back.offsetWidth;
  w.root.classList.add("flipped");
  input(fields[0].name).focus({ preventScroll: true });
}

export const keep = async (key, value) => {
  const saved = value === null ? await twin.store.remove(key) : await twin.store.set(key, value);
  return saved.state === "failed" ? saved.why : null;
};
document.getElementById("grid").append(...ORDER.map((id) => widgets[id].root));
