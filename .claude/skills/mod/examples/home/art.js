import { html } from "./kit.js";

const STARS = Array.from({ length: 64 }, (_, i) => ({ x: (i * 137.5) % 378, y: ((i * i * 7.3 + i * 31) % 230), r: 0.5 + ((i * 7) % 5) * 0.14, o: 0.35 + ((i * 11) % 6) * 0.09 })).filter(({ x, y }) => !(x < 232 && y < 150));

const BODY = html`<path d="M258 236c-20 14-30 40-30 74l30-12ZM318 236c20 14 30 40 30 74l-30-12Z" fill="url(#jr)"/><path d="M288 62c22 24 32 58 32 98v150H256V160c0-40 10-74 32-98Z" fill="url(#jb)"/><path d="M288 62c13 14 22 32 27 54H261c5-22 14-40 27-54Z" fill="url(#jr)"/><path d="M256 252h64v14h-64Z" fill="url(#jr)"/><path d="M256 206h64M256 296h64" stroke="#5d6685" stroke-opacity=".28"/><circle cx="288" cy="160" r="15" fill="#dfe4f0"/><circle cx="288" cy="160" r="11" fill="#17204d"/><path d="M280.500 157a8 8 0 0 1 7-5" stroke="#9fc0ff" stroke-width="2.200" stroke-linecap="round" fill="none"/>`;

export const launchPad = ({ built, isReady }) => {
  const top = 310 - 248 * built;
  return html`<svg class="bg" viewBox="0 0 378 378" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>
<linearGradient id="js" x2="0" y2="1"><stop stop-color="#0b1030"/><stop offset=".5" stop-color="#252a63"/><stop offset=".8" stop-color="#7a4f86"/><stop offset="1" stop-color="#e79a7c"/></linearGradient>
<linearGradient id="jb"><stop stop-color="#9ea6bd"/><stop offset=".22" stop-color="#f4f6fb"/><stop offset=".45" stop-color="#fff"/><stop offset=".78" stop-color="#c3c9da"/><stop offset="1" stop-color="#7f87a3"/></linearGradient>
<linearGradient id="jr"><stop stop-color="#b8402b"/><stop offset=".35" stop-color="#ff7a55"/><stop offset="1" stop-color="#a8341f"/></linearGradient>
<radialGradient id="jg"><stop stop-color="#ffd9a8" stop-opacity=".9"/><stop offset=".4" stop-color="#ffab73" stop-opacity=".4"/><stop offset="1" stop-color="#ff8a5c" stop-opacity="0"/></radialGradient>
<linearGradient id="jf" x2="0" y2="1"><stop stop-color="#fff6dc"/><stop offset=".4" stop-color="#ffb45e"/><stop offset="1" stop-color="#ff6a3c" stop-opacity="0"/></linearGradient>
<filter id="jl" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter><clipPath id="jc"><rect x="200" y="${top}" width="178" height="200"/></clipPath></defs>
<rect width="378" height="378" fill="url(#js)"/>${STARS.map((s) => html`<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${s.r.toFixed(2)}" fill="#fff" opacity="${s.o.toFixed(2)}"/>`)}
<path d="M0 340q90-22 190-12t188-10v60H0Z" fill="#241a3e"/>${isReady && html`<ellipse class="glow" cx="288" cy="334" rx="120" ry="70" fill="url(#jg)"/>`}
${built > 0 && html`<g class="ship">${built < 1 && html`<path d="M288 62c22 24 32 58 32 98v150H256V160c0-40 10-74 32-98Z" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.500" stroke-dasharray="4 5"/>`}<path class="fire" d="M272 322h32l-16 110Z" fill="url(#jf)"/><g clip-path="${built < 1 ? "url(#jc)" : "none"}">${BODY}</g><path d="M270 310h36l5 14h-46Z" fill="#3a4060"/>${built < 1 && html`<rect x="246" y="${top - 3}" width="84" height="4" rx="2" fill="#ffc36b"/>`}</g>`}
${isReady && html`<g class="steam" filter="url(#jl)" fill="#ffe9d6"><ellipse cx="288" cy="340" rx="56" ry="13"/><circle cx="232" cy="346" r="17" opacity=".85"/><circle cx="344" cy="346" r="18" opacity=".85"/><circle cx="196" cy="354" r="11" opacity=".6"/><circle cx="378" cy="354" r="12" opacity=".6"/></g>`}</svg>`;
};

export const ring = (share, colour) => html`<svg class="ring" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="10.500" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="4"/>${share > 0 && html`<circle cx="13" cy="13" r="10.500" fill="none" stroke="${colour}" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray="${share * 100} 100" transform="rotate(-90 13 13)"/>`}</svg>`;

export function goldLine(prices) {
  const low = Math.min(...prices), high = Math.max(...prices), span = high - low || 1;
  const at = prices.map((p, i) => [(i / (prices.length - 1)) * 178, 86 - ((p - low) / span) * 74]);
  const line = at.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const [x, y] = at.at(-1);
  return html`<svg class="line" viewBox="0 0 190 136" role="img" aria-label="World price over ${prices.length} days, from ${prices[0]} to ${prices.at(-1)} baht"><defs><linearGradient id="gf" x2="0" y2="1"><stop stop-color="#ffcf5c" stop-opacity=".42"/><stop offset="1" stop-color="#ffcf5c" stop-opacity="0"/></linearGradient></defs><path d="M0 112H180" stroke="#fff" stroke-opacity=".14"/><path d="${line}V112H0Z" fill="url(#gf)"/><path d="${line}" fill="none" stroke="#ffcf5c" stroke-width="2.500" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="8" fill="#ffcf5c" opacity=".25"/><circle cx="${x}" cy="${y}" r="4" fill="#ffe7ad"/><g font-size="11" font-weight="500" fill="#fff" opacity=".62"><text y="128">4 weeks ago</text><text x="180" y="128" text-anchor="end">Today</text></g></svg>`;
}

export const sky = (pm, isNight) => {
  const haze = Math.min(1, pm / 90);
  return html`<svg class="bg" viewBox="0 0 178 178" aria-hidden="true"><defs><linearGradient id="as" x2="0" y2="1">${isNight ? html`<stop stop-color="#0e1a3a"/><stop offset=".6" stop-color="#2b4270"/><stop offset="1" stop-color="#5f6c8c"/>` : html`<stop stop-color="#3f7fb8"/><stop offset=".6" stop-color="#8fb6cc"/><stop offset="1" stop-color="#e9d3b0"/>`}</linearGradient><radialGradient id="ag"><stop stop-color="#fff6dc"/><stop offset=".3" stop-color="#ffeec4" stop-opacity=".75"/><stop offset="1" stop-color="#ffeec4" stop-opacity="0"/></radialGradient><linearGradient id="ah" x2="0" y2="1"><stop stop-color="#1f4a63" stop-opacity="0"/><stop offset="1" stop-color="${isNight ? "#0b1732" : "#1f4a63"}" stop-opacity=".78"/></linearGradient></defs><rect width="178" height="178" fill="url(#as)"/>${isNight ? html`<circle cx="142" cy="46" r="40" fill="url(#ag)" opacity=".35"/><circle cx="142" cy="46" r="13" fill="#fff3d6"/>` : html`<circle cx="142" cy="60" r="52" fill="url(#ag)"/>`}<path d="M-4 178V136h13v-14h15v20h11v-24h12v15h16v-22h9v28h14v-13h13v-17h11v24h15v-9h12v-15h10v22h16v-10h13v57Z" fill="${isNight ? "#30466f" : "#7fa0ad"}" opacity=".5"/><path d="M-4 178V158h16v-11h12v16h18v-20h13v13h15v-9h17v15h12v-23h14v18h16v-12h13v17h18v-14h14v9h12v21Z" fill="${isNight ? "#1b2c50" : "#4f7788"}" opacity=".6"/><rect width="178" height="178" fill="${isNight ? "#8b8a93" : "#d9cbb0"}" opacity="${(haze * 0.62).toFixed(2)}"/><rect y="104" width="178" height="74" fill="url(#ah)"/></svg>`;
};

const inks = [
  { paper: "#ee4a2c", a: "#ffc93f", b: "#fff8e4", face: "Futura,'Arial Black',sans-serif", weight: 800 },
  { paper: "#f1ede0", a: "#14466b", b: "#14466b", face: "Didot,'Bodoni MT',Georgia,serif", weight: 500 },
  { paper: "#f3c6d6", a: "#1b1216", b: "#1b1216", face: "'Arial Black',Futura,sans-serif", weight: 900 },
  { paper: "#0f5a46", a: "#f3d98b", b: "#fdf3d0", face: "Rockwell,'Roboto Slab',Georgia,serif", weight: 700 },
];
const turn = (cx, cy, r, deg) => `${(cx + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
const grounds = [
  (w, h, c) => html`${Array.from({ length: 20 }, (_, i) => html`<path d="M${w / 2} ${h / 2}L${turn(w / 2, h / 2, w * 1.2, i * 18 + 4.5)}L${turn(w / 2, h / 2, w * 1.2, i * 18 + 13.5)}Z" fill="${c.a}"/>`)}<circle cx="${w / 2}" cy="${h / 2}" r="${h * 0.36}" fill="${c.paper}"/>`,
  (w, h) => ["#14466b", "#2a78a3", "#55b0bf", "#a6dccf"].map((fill, i) => html`<path d="M0 ${h * (0.6 + i * 0.11)}q${w / 8}-${h * 0.09} ${w / 4} 0t${w / 4} 0 ${w / 4} 0 ${w / 4} 0V${h}H0Z" fill="${fill}"/>`),
  (w, h, c) => Array.from({ length: 6 }, (_, r) => Array.from({ length: 10 + r * 8 }, (_, k) => { const [x, y] = turn(w / 2, h / 2, h * (0.2 + r * 0.13), (k / (10 + r * 8)) * 360 + r * 9).split(" "); return html`<circle cx="${x}" cy="${y}" r="${(h * (0.008 + r * 0.004) * (w > 100 ? 1 : 1.5)).toFixed(2)}" fill="${c.a}" opacity="${w > 100 ? 0.3 : 0.9}"/>`; })),
  (w, h, c) => html`<circle cx="${w * 0.76}" cy="${h * 0.3}" r="${h * 0.15}" fill="${w > 100 ? "#1c7a5f" : c.a}"/><path d="M0 ${h * 0.72}H${w}V${h}H0Z" fill="#0a4234"/><path d="M${w * 0.62} ${h * 0.86}h${w * 0.28}M${w * 0.7} ${h * 0.93}h${w * 0.14}" stroke="${c.a}" stroke-width="${h * 0.012}" stroke-linecap="round"/>`,
];
export const styleOf = (name, taken = []) => {
  const first = [...name].reduce((sum, c) => sum + c.codePointAt(0), 0) % inks.length;
  return [0, 1, 2, 3].map((i) => (first + i) % inks.length).find((s) => !taken.includes(s)) ?? first;
};

const pen = document.createElement("canvas").getContext("2d");
const leadingOf = (name) => (/[\u0E00-\u0E7F]/.test(name) ? 1.32 : 1);
function lay(name, c, w, h) {
  const words = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(name)].map((s) => s.segment);
  for (let size = 62; size >= 18; size -= 2) {
    pen.font = `${c.weight} ${size}px ${c.face}`;
    const lines = [""];
    for (const word of words) {
      const longer = lines.at(-1) + word;
      if (pen.measureText(longer.trim()).width <= w) lines[lines.length - 1] = longer;
      else lines.push(word.trimStart());
    }
    const all = lines.map((l) => l.trim()).filter(Boolean);
    if (all.length * size * leadingOf(name) * 0.98 <= h && all.every((l) => pen.measureText(l).width <= w)) return { size, lines: all };
  }
  return { size: 18, lines: [`${name.slice(0, 28).trimEnd()}…`] };
}

export function poster(name, style, high) {
  const c = inks[style], { size, lines } = lay(name.toUpperCase() === name || style === 1 || style === 3 ? name : name.toUpperCase(), c, 318, style === 1 ? high * 0.5 : high * 0.72), step = size * leadingOf(name);
  const middle = high * (style === 1 ? 0.31 : 0.5), first = middle - ((lines.length - 1) * step) / 2 + size * 0.35;
  return html`<svg class="poster" viewBox="0 0 378 ${high}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="378" height="${high}" fill="${c.paper}"/>${grounds[style](378, high, c)}<g font-family="${c.face}" font-weight="${c.weight}" font-size="${size}" text-anchor="middle" fill="${c.b}">${lines.map((l, i) => html`<text x="189" y="${(first + i * step).toFixed(1)}">${l}</text>`)}</g></svg>`;
}
export const thumb = (style) => html`<svg class="th" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${inks[style].paper}"/>${grounds[style](48, 48, { ...inks[style] })}</svg>`;

export const route = html`<svg width="150" height="46" viewBox="0 0 150 46" aria-hidden="true"><path d="M6 38Q75-14 144 38" fill="none" stroke="#c9ced8" stroke-width="2" stroke-dasharray=".1 6" stroke-linecap="round"/><path d="M6 38Q40 12 75 12" fill="none" stroke="#2f7cf6" stroke-width="2.500" stroke-linecap="round"/><circle cx="6" cy="38" r="4" fill="#2f7cf6"/><circle cx="144" cy="38" r="3.500" fill="#fff" stroke="#aab1bf" stroke-width="2"/><path transform="translate(75 12) rotate(90) scale(.95) translate(-12 -12)" d="M21 16v-2l-8-5V3.500a1.500 1.500 0 0 0-3 0V9l-8 5v2l8-2.500V19l-2 1.500V22l3.500-1 3.500 1v-1.500L13 19v-5.500Z" fill="#2f7cf6" stroke="#fff" stroke-width="3" paint-order="stroke"/></svg>`;
export const sign = (plus) => html`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${plus ? "M8 1.500v13M1.500 8h13" : "M2.500 8h11"}" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/></svg>`;
