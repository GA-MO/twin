import { count, fill, from, html, short, signed } from "../_twin/kit.js";

export const title = "Rate";
export const size = "m";
export const about = { says: "One dollar in baht.", looks: ["run rate"] };

export const draw = (w, { sources: { rate } }) => from(w, rate, [], ({ now, days }) => {
  fill(w.front, html`<div class="in col"><div class="split"><h3>Rate</h3><p class="num mid">${now}</p></div><p class="sub mt clip1">${days.map((d) => count(d))} ${signed(1)} ${short(1200)}</p></div>`);
});
