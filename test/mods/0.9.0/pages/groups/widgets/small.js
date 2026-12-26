import { fill, html } from "../_twin/kit.js";

export const title = "Small";
export const size = "s";
export const draw = (w) => fill(w.front, html`<div class="in"><h3>Small</h3></div>`);
