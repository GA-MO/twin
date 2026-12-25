import { html } from "./kit.js";

const DOTS_MOST = 8;
export function branch({ steps, end, colour }) {
  const dots = Math.min(steps?.of ?? 0, DOTS_MOST), last = 296;
  const at = Array.from({ length: dots }, (_, i) => 92 + (i + 0.5) * (178 / dots));
  const filled = dots && Math.floor((steps.done / steps.of) * dots);
  const mark = { ask: html`<circle class="beat" cx="${last}" cy="24" r="15" fill="#ffd34d"/><text x="${last}" y="30" text-anchor="middle" font-size="18" font-weight="700" fill="#241a00">?</text>`, ready: html`<circle class="beat" cx="${last}" cy="24" r="15" fill="#4ade9b"/><path d="M${last - 6} 24l4.500 5 8-10" fill="none" stroke="#06291a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`, bad: html`<circle cx="${last}" cy="24" r="15" fill="#ff6b57"/><path d="M${last - 5} 19l10 10M${last + 5} 19l-10 10" stroke="#3a0b04" stroke-width="3" stroke-linecap="round"/>`, work: html`<circle class="beat" cx="${last}" cy="24" r="9" fill="${colour}"/>`, done: html`<circle cx="${last}" cy="24" r="8" fill="#141a2e" stroke="#fff" stroke-width="4"/>` }[end];
  return html`<svg class="branch" viewBox="0 0 342 100" aria-hidden="true"><path d="M4 80H338" stroke="#5b6690" stroke-width="6" stroke-linecap="round"/><path d="M24 80C52 80 50 24 78 24H${last}" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round"/><path class="join" pathLength="100" d="M${last} 24C322 24 312 80 334 80" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round" opacity="${end === "done" ? 1 : 0.3}" stroke-dasharray="${end === "done" ? "none" : "5 9"}"/>${at.map((x, i) => html`<circle cx="${x}" cy="24" r="7" fill="${i < filled ? "#fff" : "#141a2e"}" stroke="#fff" stroke-width="3.500" opacity="${i < filled ? 1 : 0.55}"/>`)}<circle cx="24" cy="80" r="7" fill="#141a2e" stroke="#fff" stroke-width="3.500"/>${mark}</svg>`;
}

export const lock = (isOpen) => html`<svg class="lock" viewBox="0 0 90 96" aria-hidden="true"><defs><linearGradient id="lk" x2="0" y2="1"><stop stop-color="#ffe08a"/><stop offset="1" stop-color="#f0a92c"/></linearGradient></defs><path d="${isOpen ? "M23 44V27a22 22 0 0 1 43-7" : "M23 46V28a22 22 0 0 1 44 0v18"}" fill="none" stroke="#f2f7ff" stroke-width="9" stroke-linecap="round"/><rect x="11" y="42" width="68" height="50" rx="13" fill="url(#lk)"/><rect x="11" y="42" width="68" height="18" rx="9" fill="#fff" opacity=".22"/><circle cx="45" cy="63" r="6.500" fill="#6b4300"/><path d="M45 65v12" stroke="#6b4300" stroke-width="5" stroke-linecap="round"/></svg>`;

export const socket = (isOn) => html`<svg viewBox="0 0 50 62" aria-hidden="true"><circle cx="25" cy="7" r="7" fill="#46e08a" opacity="${isOn ? 0.22 : 0}"/><circle cx="25" cy="7" r="3.500" fill="${isOn ? "#7dffb4" : "#14161a"}"/><rect y="16" width="50" height="46" rx="9" fill="#0e1013"/><rect x=".5" y="16.500" width="49" height="45" rx="8.500" fill="none" stroke="#fff" stroke-opacity=".14"/><path d="M13 27h24v18h-5v6H18v-6h-5Z" fill="${isOn ? "#46e08a" : "#000"}"/>${isOn && html`<path d="M17 27v7M22 27v7M28 27v7M33 27v7" stroke="#0e5a33" stroke-width="2"/>`}</svg>`;

export function wheel(checks) {
  const size = 360 / checks.length, gap = checks.length > 1 ? Math.min(6, size * 0.25) : 0;
  const at = (deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(48 + 38 * Math.cos(a)).toFixed(2)} ${(48 + 38 * Math.sin(a)).toFixed(2)}`; };
  const colour = { ok: "#22b573", red: "#ef4430", running: "#2f8cff" };
  return html`<svg class="wheel" viewBox="0 0 96 96" aria-hidden="true">${checks.map((c, i) => (checks.length === 1 ? html`<circle cx="48" cy="48" r="38" fill="none" stroke="${colour[c.state]}" stroke-width="11"/>` : html`<path class="${c.state}" d="M${at(i * size + gap / 2)}A38 38 0 ${size - gap > 180 ? 1 : 0} 1 ${at((i + 1) * size - gap / 2)}" fill="none" stroke="${colour[c.state]}" stroke-width="11"/>`))}</svg>`;
}

export const again = html`<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M15 9a6 6 0 1 1-1.800-4.300M15 2v3.500h-3.500" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const tick = html`<svg class="tick" viewBox="0 0 28 28" aria-hidden="true"><path d="M7 14.500l5 5 9.500-11" fill="none" stroke="#fff" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round" pathLength="100"/></svg>`;
