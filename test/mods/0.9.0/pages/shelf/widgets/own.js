import { broke, fill, html, sorry } from "../_twin/kit.js";

export const title = "Own";
export const size = "s";

export const draw = (w, { about }) => (about ? fill(w.front, html`<div class="in white">${about.name} ${"<b>as written</b>"} ${typeof broke} ${typeof sorry}</div>`) : sorry(w, "Nothing"));
