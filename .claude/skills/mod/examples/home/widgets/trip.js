import { count, daysUntil, dayText, fill, form, html, keep, part, press } from "../_twin/kit.js";

export const title = "Trip";
export const size = "m";
export const keeps = ["trip"];

const HOME = "Bangkok";
const route = html`<svg width="150" height="46" viewBox="0 0 150 46" aria-hidden="true"><path d="M6 38Q75-14 144 38" fill="none" stroke="#c9ced8" stroke-width="2" stroke-dasharray=".1 6" stroke-linecap="round"/><path d="M6 38Q40 12 75 12" fill="none" stroke="#2f7cf6" stroke-width="2.500" stroke-linecap="round"/><circle cx="6" cy="38" r="4" fill="#2f7cf6"/><circle cx="144" cy="38" r="3.500" fill="#fff" stroke="#aab1bf" stroke-width="2"/><path transform="translate(75 12) rotate(90) scale(.95) translate(-12 -12)" d="M21 16v-2l-8-5V3.500a1.500 1.500 0 0 0-3 0V9l-8 5v2l8-2.500V19l-2 1.500V22l3.500-1 3.500 1v-1.500L13 19v-5.500Z" fill="#2f7cf6" stroke="#fff" stroke-width="3" paint-order="stroke"/></svg>`;

export function draw(w, { kept: { trip } }) {
  const left = trip ? daysUntil(trip.day) : -1, isAhead = left >= 0;
  part(w, [trip, left], () => {
    fill(w.front, html`<div class="in col"><div class="split"><p class="num city">${HOME}</p>${route}<p class="num city right">${isAhead ? trip.to : "Where?"}</p></div><div class="mt split end"><div class="grow"><p class="sub">${isAhead ? dayText(trip.day) : trip ? `${trip.to} is behind you` : "The next place you go"}</p><p class="num left">${!isAhead ? "No trip yet" : left === 0 ? "Today" : `${count(left)} ${left === 1 ? "day" : "days"}`}</p></div><button class="aim">${isAhead ? "Change" : "Add a trip"}</button></div></div>`);
    press(w, ".aim", () => form(w, {
      title: "Your next trip",
      fields: [{ name: "to", label: "Place", hint: "Tokyo", type: "text", value: trip?.to }, { name: "day", label: "Day you leave", type: "date", value: trip?.day }],
      note: "Leave both empty to clear it",
      save: ({ to, day }) => (!to && !day ? keep("trip", null) : to && day ? keep("trip", { to, day }) : "Fill in the place and the day"),
    }));
  });
}
