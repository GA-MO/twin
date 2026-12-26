import { fill, from, hourText, html } from "../_twin/kit.js";

export const title = "Air";
export const size = "s";

const sky = (pm, isNight) => {
  const haze = Math.min(1, pm / 90);
  return html`<svg class="bg" viewBox="0 0 178 178" aria-hidden="true"><defs><linearGradient id="as" x2="0" y2="1">${isNight ? html`<stop stop-color="#0e1a3a"/><stop offset=".6" stop-color="#2b4270"/><stop offset="1" stop-color="#5f6c8c"/>` : html`<stop stop-color="#3f7fb8"/><stop offset=".6" stop-color="#8fb6cc"/><stop offset="1" stop-color="#e9d3b0"/>`}</linearGradient><radialGradient id="ag"><stop stop-color="#fff6dc"/><stop offset=".3" stop-color="#ffeec4" stop-opacity=".75"/><stop offset="1" stop-color="#ffeec4" stop-opacity="0"/></radialGradient><linearGradient id="ah" x2="0" y2="1"><stop stop-color="#1f4a63" stop-opacity="0"/><stop offset="1" stop-color="${isNight ? "#0b1732" : "#1f4a63"}" stop-opacity=".78"/></linearGradient></defs><rect width="178" height="178" fill="url(#as)"/>${isNight ? html`<circle cx="142" cy="46" r="40" fill="url(#ag)" opacity=".35"/><circle cx="142" cy="46" r="13" fill="#fff3d6"/>` : html`<circle cx="142" cy="60" r="52" fill="url(#ag)"/>`}<path d="M-4 178V136h13v-14h15v20h11v-24h12v15h16v-22h9v28h14v-13h13v-17h11v24h15v-9h12v-15h10v22h16v-10h13v57Z" fill="${isNight ? "#30466f" : "#7fa0ad"}" opacity=".5"/><path d="M-4 178V158h16v-11h12v16h18v-20h13v13h15v-9h17v15h12v-23h14v18h16v-12h13v17h18v-14h14v9h12v21Z" fill="${isNight ? "#1b2c50" : "#4f7788"}" opacity=".6"/><rect width="178" height="178" fill="${isNight ? "#8b8a93" : "#d9cbb0"}" opacity="${(haze * 0.62).toFixed(2)}"/><rect y="104" width="178" height="74" fill="url(#ah)"/></svg>`;
};

export const draw = (w, { sources: { air } }) => from(w, air, [], (now) => fill(w.front, html`${sky(now.pm, now.hour < 6 || now.hour >= 18)}<div class="in col white shade"><div><h3 class="clip1">${now.place}</h3><p class="num thin">${now.pm}</p><p class="mid">PM2.5</p></div>${now.best && html`<p class="mt strong">Run at ${hourText(now.best.hour)}${now.best.isTomorrow && html`<br><span class="mid">tomorrow</span>`}</p>`}</div>`));
