import { count, fill, form, from, html, keep, page, press, signed } from "../_twin/kit.js";

export const title = "Gold";
export const size = "m";
export const keeps = ["gold"];

function goldLine(prices) {
  const low = Math.min(...prices), high = Math.max(...prices), span = high - low || 1;
  const at = prices.map((p, i) => [(i / (prices.length - 1)) * 178, 86 - ((p - low) / span) * 74]);
  const line = at.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const [x, y] = at.at(-1);
  return html`<svg class="line" viewBox="0 0 190 136" role="img" aria-label="World price over ${prices.length} days, from ${prices[0]} to ${prices.at(-1)} baht"><defs><linearGradient id="gf" x2="0" y2="1"><stop stop-color="#ffcf5c" stop-opacity=".42"/><stop offset="1" stop-color="#ffcf5c" stop-opacity="0"/></linearGradient></defs><path d="M0 112H180" stroke="#fff" stroke-opacity=".14"/><path d="${line}V112H0Z" fill="url(#gf)"/><path d="${line}" fill="none" stroke="#ffcf5c" stroke-width="2.500" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="8" fill="#ffcf5c" opacity=".25"/><circle cx="${x}" cy="${y}" r="4" fill="#ffe7ad"/><g font-size="11" font-weight="500" fill="#fff" opacity=".62"><text y="128">4 weeks ago</text><text x="180" y="128" text-anchor="end">Today</text></g></svg>`;
}

export const draw = (w, { sources: { gold, goldDays }, kept }) => from(w, gold, [goldDays.value, kept.gold], (now) => {
  const own = kept.gold, worth = own && now.buy * own.weight, gain = own?.cost && worth - own.cost * own.weight;
  fill(w.front, html`<div class="in white"><div class="col tall"><div><h3>Gold</h3><p class="sub">1 baht weight</p></div><div class="mt"><p class="num price ${now.sell >= 1_000_000 ? "long" : ""}">${count(now.sell)}</p>${own ? html`<button class="own" aria-label="Change your gold"><span class="sub">Yours ${count(worth)}</span>${gain ? html`<b class="${gain < 0 ? "down" : "up"}">${signed(gain)}</b>` : html`<b class="up">Add what you paid</b>`}</button>` : html`<button class="own"><span class="sub">Thai association price</span><b class="up">Add your gold</b></button>`}</div></div>${goldDays.value && goldLine(goldDays.value.map((d) => d.price))}</div>`);
  press(w, ".own", () => form(w, {
    title: "Your gold",
    fields: [{ name: "weight", label: "Baht weight", hint: "3", max: 10_000, value: own?.weight }, { name: "cost", label: "Paid for each", hint: "52,000", max: 10_000_000, value: own?.cost }],
    note: "Kept with your twin",
    save: ({ weight }, changed) => keep("gold", weight === null ? null : { weight, cost: null, ...page.kept.gold, ...changed }),
  }));
});
