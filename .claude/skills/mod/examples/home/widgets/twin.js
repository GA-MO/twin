import { fill, html, part, press } from "../_twin/kit.js";

export const title = "";
export const size = "s";

export function start(w) {
  twin.when("job.done", () => {
    const pet = w.front.querySelector(".pet");
    pet?.classList.remove("glad");
    void pet?.offsetWidth;
    pet?.classList.add("glad");
  });
}

export function draw(w, { about, jobs }) {
  const waiting = jobs.filter((j) => j.needs).length, { picture, at, w: wide, h: high, eyes } = about.look.twin;
  w.name.textContent = about.name;
  part(w, [about.name, about.look.twin, waiting], () => {
    fill(w.front, html`<button class="in col me"><span class="pet"><img src="${picture}" alt="${about.name}">${at.map(([x, y]) => html`<i style="left:${(x / 64) * 100}%;top:${(y / 64) * 100}%;width:${(wide / 64) * 100}%;height:${(high / 64) * 100}%;background:${eyes === "dark" || eyes === "big" ? "#0b0c10" : "#fff"}"></i>`)}</span><span class="floor"></span><b class="mt">${waiting ? `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you` : "All quiet"}</b></button>`);
    press(w, ".me", () => twin.do("open", { page: "live" }));
  });
}
