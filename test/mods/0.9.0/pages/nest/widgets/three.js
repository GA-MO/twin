import { come, fill, form, html, press } from "../_twin/kit.js";

export const title = "Three";
export const size = "xl";
export const draw = (w) => {
  fill(w.front, html`<div class="in"><button class="call">Come</button><button class="free">Any</button></div>`);
  press(w, ".call", () => come(w, "ask"));
  press(w, ".free", () => form(w, { title: "Any", fields: [{ name: "n", label: "Number", hint: "1" }], note: "", save: ({ n }) => { w.root.dataset.n = n; } }));
};
