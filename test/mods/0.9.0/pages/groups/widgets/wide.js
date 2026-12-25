import { fill, html } from "../_twin/kit.js";

export const title = "Wide";
export const size = "m";
export const draw = (w) => fill(w.front, html`<div class="in"><h3>Wide</h3></div>`);
