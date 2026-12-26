import { ago, ask, clock, dayOf, dayText, daysSince, daysUntil, did, fill, hourText, html, list, page, part, press, some } from "../_twin/kit.js";

export const title = "List";
export const size = "l";
export const start = (w) => { w.root.dataset.started = "yes"; document.addEventListener("did", () => { w.drawn = null; page.redraw(); }); };

export const draw = (w, { jobs }) => part(w, jobs, () => {
  const today = dayOf();
  fill(w.front, html`<div class="in col"><h2>${some(jobs.length, "job")}</h2><p class="clip2">${list(["a", "b", "c", "d"])} ${ago(Date.now())} ${clock(0)} ${hourText(9)} ${dayText(today)} ${daysSince(today)} ${daysUntil(today)}</p><p class="clip3 grow">${"long ".repeat(80)}</p><button class="pill mt">Ask</button></div>`);
  press(w, "button", () => { did("pressed", "Ask"); ask(w, "Hello"); });
});
