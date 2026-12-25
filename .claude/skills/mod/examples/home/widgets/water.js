import { dayOf, fill, html, keep, page, press } from "../_twin/kit.js";

export const title = "Water";
export const size = "s";
export const keeps = ["water"];

const GLASSES = 8;
const sign = (plus) => html`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${plus ? "M8 1.500v13M1.500 8h13" : "M2.500 8h11"}" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/></svg>`;
let saving = Promise.resolve(), why = null;

const cupsOf = (water) => (water?.day === dayOf() ? water.cups : 0);

function drink(by) {
  const before = page.kept.water ?? null;
  const wanted = { day: dayOf(), cups: Math.min(99, Math.max(0, cupsOf(before) + by)) };
  page.kept.water = wanted;
  page.redraw();
  saving = saving.then(async () => {
    why = await keep("water", wanted);
    if (!why) return;
    if (page.kept.water === wanted) page.kept.water = before;
    page.redraw();
  });
}

export function draw(w, { kept }) {
  if (!w.front.querySelector(".sea")) {
    const wave = "M0 9q22-9 44.500 0t44.500 0 44.500 0 44.500 0 44.500 0 44.500 0 44.500 0 44.500 0V220H0Z";
    w.front.classList.remove("wait", "sorry");
    fill(w.front, html`<div class="sea"><svg class="far" viewBox="0 0 356 220"><path d="${wave}"/></svg><svg class="near" viewBox="0 0 356 220"><defs><linearGradient id="w1" x2="0" y2="1"><stop stop-color="#59c2f4"/><stop offset=".8" stop-color="#1c7fe0"/></linearGradient></defs><path d="${wave}" fill="url(#w1)"/></svg></div><div class="in col"><h3>Water</h3><div class="mt" aria-live="polite"><p class="num cups"></p><p class="mid of"></p></div></div><button class="round less" aria-label="Take one glass back">${sign(false)}</button><button class="round add" aria-label="Drink one glass">${sign(true)}</button>`);
    press(w, ".add", () => drink(1));
    press(w, ".less", () => drink(-1));
  }
  const cups = cupsOf(kept.water), share = Math.min(1, cups / GLASSES);
  w.front.style.setProperty("--level", share);
  w.front.classList.toggle("low", share < 0.38);
  w.front.classList.toggle("full", share > 0.86);
  w.front.querySelector(".cups").textContent = cups;
  w.front.querySelector(".of").textContent = why ?? (cups >= GLASSES ? "Done for today" : `of ${GLASSES} glasses`);
  w.front.querySelector(".less").hidden = cups === 0;
}
