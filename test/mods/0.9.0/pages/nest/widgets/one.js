import { character, fill, html, keep, press } from "../_twin/kit.js";

export const title = "One";
export const size = "s";
export const keeps = "cups";
export const about = { says: "Counts cups.", code: "keep(\"cups\", 6)", reads: ["about"], keeps: ["cups"] };

export const draw = (w, { kept }) => {
  fill(w.front, html`<div class="in">${character("ask", { who: "worker", size: 40 })}<button class="cup">${kept.cups ?? 0}</button><button class="taken">x</button></div>`);
  press(w, ".cup", () => keep("cups", (kept.cups ?? 0) + 1));
  press(w, ".taken", async () => { w.root.dataset.taken = await keep("twin.order", 1); });
};
