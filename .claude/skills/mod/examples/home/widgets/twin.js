import { fill, html, part, press } from "../_twin/kit.js";

export const title = "";
export const size = "s";
export const isNest = true;

export function draw(w, { about, jobs }) {
  const waiting = jobs.filter((j) => j.needs).length;
  w.name.textContent = about.name;
  part(w, [waiting], () => {
    fill(w.front, html`<button class="in col me"><span class="floor"></span><b class="mt">${waiting ? `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you` : "All quiet"}</b></button>`);
    press(w, ".me", () => twin.do("open", { page: "live" }));
  });
}
