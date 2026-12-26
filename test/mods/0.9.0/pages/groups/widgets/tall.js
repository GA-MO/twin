import { fill, html } from "../_twin/kit.js";

export const title = "Tall";
export const size = "l";
export const draw = (w) => fill(w.front, html`<div class="in"><h3>Tall</h3></div>`);
