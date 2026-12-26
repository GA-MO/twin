import { fill, html } from "../_twin/kit.js";

export const title = "Bed";
export const size = "s";
export const isNest = true;
export const draw = (w) => fill(w.front, html`<p>bed</p>`);
