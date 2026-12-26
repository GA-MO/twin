import { count, dayText, fill, from, html, short } from "../_twin/kit.js";

export const title = "npm";
export const size = "m";

const isOff = (day) => [0, 6].includes(new Date(`${day}T00:00Z`).getUTCDay());

export const draw = (w, { sources: { npm } }) => from(w, npm, [], (value) => {
  const days = value.downloads.slice(0, value.downloads.findLastIndex((d) => d.downloads > 0) + 1);
  const top = Math.max(1, ...days.map((d) => d.downloads));
  fill(w.front, html`<div class="in col"><div class="split"><div class="grow"><h3 class="clip1">${value.package}</h3><p class="sub">Downloads, ${days.length} days</p></div><p class="num total">${short(days.reduce((s, d) => s + d.downloads, 0))}</p></div><div class="bars mt" role="img" aria-label="Downloads each day, ${count(top)} at most">${days.map((d) => html`<i class="${isOff(d.day) ? "off" : ""}" title="${dayText(d.day)}: ${count(d.downloads)}" style="height:${Math.max(4, (d.downloads / top) * 100).toFixed(1)}%"></i>`)}</div></div>`);
});
