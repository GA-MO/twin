import { dayOf, dayText, fill, from, html, part, press } from "../_twin/kit.js";

export const title = "Gigs";
export const size = "l";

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
const styleOf = (name, taken = []) => {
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

function poster(name, style, high) {
  const c = inks[style], { size, lines } = lay(name.toUpperCase() === name || style === 1 || style === 3 ? name : name.toUpperCase(), c, 318, style === 1 ? high * 0.5 : high * 0.72), step = size * leadingOf(name);
  const middle = high * (style === 1 ? 0.31 : 0.5), first = middle - ((lines.length - 1) * step) / 2 + size * 0.35;
  return html`<svg class="poster" viewBox="0 0 378 ${high}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="378" height="${high}" fill="${c.paper}"/>${grounds[style](378, high, c)}<g font-family="${c.face}" font-weight="${c.weight}" font-size="${size}" text-anchor="middle" fill="${c.b}">${lines.map((l, i) => html`<text x="189" y="${(first + i * step).toFixed(1)}">${l}</text>`)}</g></svg>`;
}
const thumb = (style) => html`<svg class="th" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${inks[style].paper}"/>${grounds[style](48, 48, { ...inks[style] })}</svg>`;

export function draw(w, { sources: { gigs } }) {
  if (gigs.value === null && !gigs.failed) return part(w, "looking", () => fill(w.front, html`<div class="in col"><h3>Gigs</h3><p class="sub mt">Claude is looking for small gigs. It takes a minute or two.</p></div>`));
  const today = dayOf();
  from(w, gigs, today, ({ items }) => {
    const list = items.filter((g) => g.day >= today).sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
    const [first, ...rest] = list;
    if (!first) return fill(w.front, html`${poster("Quiet week", 1, 322)}<div class="under"><h3>No small gigs found</h3><p class="sub">Claude looks again tomorrow.</p></div>`);
    const styles = list.reduce((all, g) => [...all, styleOf(g.title, all)], []);
    fill(w.front, html`<button class="big" data-url="${first.url}">${poster(first.title, styles[0], rest.length ? 257 : 322)}<span class="under"><span class="gig"><b>${first.title}</b><span>${dayText(first.day)}, ${first.venue}</span></span></span></button>${rest.length > 0 && html`<div class="two">${rest.map((g, i) => html`<button data-url="${g.url}">${thumb(styles[i + 1])}<span><b>${g.title}</b>${dayText(g.day)}</span></button>`)}</div>`}`);
    press(w, "[data-url]", (el) => twin.do("link.open", { url: el.dataset.url }));
  });
}
