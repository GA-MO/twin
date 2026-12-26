import { ask, come, fill, from, html, press, run } from "../_twin/kit.js";

export const title = "Checks";
export const size = "s";
export const about = { says: "Public repos on GitHub, every 20 minutes.", looks: ["run checks"], does: ["chat.open", "link.open"] };

function wheel(checks) {
  const size = 360 / checks.length, gap = checks.length > 1 ? Math.min(6, size * 0.25) : 0;
  const at = (deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(48 + 38 * Math.cos(a)).toFixed(2)} ${(48 + 38 * Math.sin(a)).toFixed(2)}`; };
  const colour = { ok: "#22b573", red: "#ef4430", running: "#2f8cff" };
  return html`<svg class="wheel" viewBox="0 0 96 96" aria-hidden="true">${checks.map((c, i) => (checks.length === 1 ? html`<circle cx="48" cy="48" r="38" fill="none" stroke="${colour[c.state]}" stroke-width="11"/>` : html`<path class="${c.state}" d="M${at(i * size + gap / 2)}A38 38 0 ${size - gap > 180 ? 1 : 0} 1 ${at((i + 1) * size - gap / 2)}" fill="none" stroke="${colour[c.state]}" stroke-width="11"/>`))}</svg>`;
}

export const draw = (w, { sources: { checks } }) => from(w, checks, [], (all) => {
  const red = all.filter((c) => c.state === "red"), going = all.filter((c) => c.state === "running").length, [first] = red;
  come(w, first ? "ask" : null);
  if (!all.length) return fill(w.front, html`<div class="in col"><h3>Checks</h3><p class="sub mt">None of your public repos on GitHub ran one.</p></div>`);
  fill(w.front, html`<button class="in checks">${wheel(all)}<span class="mid ${first ? "red" : ""}"><b>${first ? red.length : going || all.length}</b>${first ? "red" : going ? "running" : "green"}</span><span class="words clip1">${w.trouble ?? (first ? `${first.repo}, ${first.name}` : "Everything passes")}</span></button>`);
  press(w, ".checks", () => (first ? ask(w, `The check "${first.name}" of ${first.repo} failed on the branch ${first.branch}: ${first.title}\n${first.url}\n\nRead the log, tell me the cause in one or two sentences, then fix it on that branch and run the same check here. Do not push.`) : all[0] && run(w, "link.open", { url: all[0].url })));
});
