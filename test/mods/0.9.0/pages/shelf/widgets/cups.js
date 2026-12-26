import { fill, form, html, keep, part, press, run, whyIn } from "../_twin/kit.js";

export const title = "Cups";
export const size = "s";
export const keeps = ["cups", "goal"];

export const draw = (w, { kept }) => part(w, [kept.cups, kept.goal], () => {
  fill(w.front, html`<div class="in col"><button class="goal strong">Goal ${kept.goal ?? 8}</button><button class="add round mt">${kept.cups ?? 0}</button><button class="go pill">Live</button><button class="bad">Bad</button>${whyIn(w)}</div>`);
  press(w, ".add", (el) => keep("cups", Number(el.textContent) + 1));
  press(w, ".go", () => run(w, "open", { page: "live" }));
  press(w, ".bad", async () => { w.root.dataset.ran = (await run(w, "no.such", {})) ? "yes" : "no"; });
  press(w, ".goal", () => form(w, { title: "Goal", fields: [{ name: "goal", label: "Cups", hint: "8", max: 20, value: kept.goal }], note: "A day", save: ({ goal }) => keep("goal", goal) }));
});
