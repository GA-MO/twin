import { clock, dayOf, dayText, fill, html, part } from "../_twin/kit.js";

export const title = "Today";
export const size = "s";

export function draw(w, { meetings }) {
  const now = Date.now(), today = dayOf();
  const left = meetings.filter((m) => m.end > now).sort((a, b) => a.start - b.start);
  const here = left.filter((m) => dayOf(new Date(m.start)) <= today), next = left.find((m) => dayOf(new Date(m.start)) > today);
  part(w, [today, here, next], () => {
    const d = new Date();
    fill(w.front, html`<div class="in col"><div><p class="red">${d.toLocaleDateString("en-GB", { weekday: "long" })}</p><p class="num date">${d.getDate()}</p></div><div class="mt">${here.slice(0, 2).map((m, i) => html`<div class="ev e${i}"><b>${m.title}</b>${m.isAllDay ? "All day" : `${clock(m.start)} to ${clock(m.end)}`}</div>`)}${here.length > 2 && html`<p class="more">${here.length - 2} more</p>`}${!here.length && html`<p class="sub">Nothing left today</p>${next && html`<div class="ev e0"><b>${next.title}</b>${dayText(dayOf(new Date(next.start)))}</div>`}`}</div></div>`);
  });
}
