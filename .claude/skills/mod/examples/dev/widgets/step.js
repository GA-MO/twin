import { fill, html, page, part, press } from "../_twin/kit.js";

export const title = "Next step";
export const size = "s";
export const about = { says: "From a note's steps.", reads: ["notes"], does: ["note.step"] };

const TICK_MS = 650;
let isTicking = false;
const tick = html`<svg class="tick" viewBox="0 0 28 28" aria-hidden="true"><path d="M7 14.500l5 5 9.500-11" fill="none" stroke="#fff" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round" pathLength="100"/></svg>`;

export function draw(w, { notes }) {
  if (isTicking) return;
  const note = notes.filter((n) => ["open", "started"].includes(n.status) && n.steps.some((s) => s.state === "open")).sort((a, b) => (b.status === "started") - (a.status === "started") || (a.due ?? "9").localeCompare(b.due ?? "9") || b.changedAt - a.changedAt)[0];
  const step = note?.steps.find((s) => s.state === "open"), done = note?.steps.filter((s) => s.state === "done").length;
  part(w, [note?.file, step, done, w.trouble], () => {
    if (!step) return fill(w.front, html`<div class="in col"><span class="tickbox on">${tick}</span><p class="mt strong">No steps left in your notes</p></div>`);
    fill(w.front, html`<button class="in col do"><span class="split"><span class="tickbox">${tick}</span><span class="soft2">${done + 1} of ${note.steps.length}</span></span><b class="mt clip3">${step.name}</b><span class="clip1 soft2">${w.trouble ?? note.project ?? note.title}</span></button>`);
    press(w, ".do", async (el) => {
      isTicking = true;
      el.querySelector(".tickbox").classList.add("on");
      const [outcome] = await Promise.all([twin.do("note.step", { file: note.file, index: step.index, line: step.line }), new Promise((go) => setTimeout(go, TICK_MS))]);
      isTicking = false;
      if (outcome.state !== "done") w.drawn = null;
      w.trouble = outcome.state === "failed" ? outcome.why : null;
      page.redraw();
    });
  });
}
