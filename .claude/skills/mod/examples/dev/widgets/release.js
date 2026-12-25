import { ask, dayOf, fill, from, html, part, press, run } from "../_twin/kit.js";
import { behind, remembered } from "../match.js";

export const title = "New version";
export const size = "s";
export const keeps = ["releases"];
export const about = { says: "Claude looks once a day.", looks: ["ask releases", "run installed"], keeps: ["releases"], does: ["chat.open"] };

const FOUND_DAYS = 90;

export function draw(w, { sources: { releases: now, installed }, kept }) {
  const releases = { ...now, value: now.value && { items: remembered(kept.releases ?? [], now.value.items, dayOf(), FOUND_DAYS) } };
  if (releases.value === null && !releases.failed) return part(w, "first", () => fill(w.front, html`<div class="in col white"><h3>New version</h3><p class="mt soft">Claude has not looked yet.</p></div>`));
  return from(w, releases, installed.value, ({ items }) => {
    const [r] = behind(items, installed.value ?? []);
    if (!r) return fill(w.front, html`<div class="in col white"><h3>New version</h3><p class="mt soft">Nothing new came out.</p></div>`);
    const mine = [...new Set(r.hits.map((x) => x.version))], short = r.version.split("-")[0];
    fill(w.front, html`<button class="in col white rel"><b class="clip1">${r.package}</b><span class="num ${short.length > 7 ? "ver tiny" : short.length > 5 ? "ver small" : "ver"}">${short}</span><span class="clip3 mt">${w.trouble ?? r.news}</span><span class="clip1 strong">${mine.length ? `You have ${mine[0]}` : installed.value ? "Not in your projects" : "Not compared yet"}</span></button>`);
    press(w, ".rel", () => ask(w, `${r.package} ${r.version} came out on ${r.date}: ${r.news}\n${r.url}\n\n${r.hits.length ? `My projects:\n${r.hits.map((x) => `- ${x.project}: ${x.version}`).join("\n")}\n\nRead the release notes, look at how these projects use it, and tell me what would break, what we would gain and how long it takes. Change nothing yet.` : "Read the release notes and tell me in five lines whether it is worth using."}`));
  });
}
