import { fill, html } from "../_twin/kit.js";

export const title = "Two";
export const size = "m";
export const draw = (w) => fill(w.front, html`<p>two</p>`);
