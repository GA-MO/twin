import { ask, fill, html, part, press, some } from "../_twin/kit.js";

export const title = "Not pushed";
export const size = "s";
export const about = { says: "Every repo on this computer.", reads: ["projects"], does: ["chat.open"] };

export function draw(w, { projects }) {
  const late = projects.filter((p) => p.unpushed > 0 || p.changed > 0).sort((a, b) => b.unpushed - a.unpushed || b.changed - a.changed);
  const total = late.reduce((n, p) => n + p.unpushed, 0), [first] = late;
  part(w, [late.map((p) => [p.name, p.unpushed, p.changed]), w.trouble], () => {
    if (!first) return fill(w.front, html`<div class="in col"><p class="num huge">0</p><p class="mt strong">All of it is pushed</p></div>`);
    fill(w.front, html`<button class="in col push"><span class="num huge ${total > 999 ? "many" : ""}">${total || late.length}</span><span class="strong">${total ? `${total === 1 ? "commit" : "commits"} not pushed` : `${late.length === 1 ? "repo" : "repos"} with changes`}</span><span class="mt clip1">${w.trouble ?? first.name}</span><span class="stack">${late.slice(0, 5).map((p) => html`<i style="flex:${p.unpushed || 0.5}"></i>`)}</span></button>`);
    press(w, ".push", () => ask(w, `These projects have work that is only on this computer:\n${late.slice(0, 8).map((p) => `- ${p.name}, branch ${p.branch}: ${[p.unpushed && `${some(p.unpushed, "commit")} not pushed`, p.changed && `${some(p.changed, "file")} not committed`].filter(Boolean).join(", ")}`).join("\n")}\n\nLook at each one and tell me in one line what it is and whether it is ready. Then ask me before you commit or push.`));
  });
}
