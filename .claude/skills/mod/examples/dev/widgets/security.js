import { ago, ask, dayOf, fill, from, html, list, page, part, press, run, some, whyIn } from "../_twin/kit.js";
import { NO_FIX, remembered, touched } from "../match.js";

export const title = "Security";
export const size = "l";
export const keeps = ["holes"];
export const about = { says: "Claude searches the web once a day. The page compares what it found with the versions in your projects.", code: `holes: {
  ask: "Security holes published in the
    last 45 days in these npm packages:
    next, react, vite, typescript…",
  shape: z.object({ items: … }),
}`, looks: ["ask holes", "run installed"], hears: ["collector.ok"], keeps: ["holes"], does: ["toast", "source.refresh", "note.add", "chat.open", "link.open"] };

const FOUND_DAYS = 90;
let isLooking = false;

const lock = (isOpen) => html`<svg class="lock" viewBox="0 0 90 96" aria-hidden="true"><defs><linearGradient id="lk" x2="0" y2="1"><stop stop-color="#ffe08a"/><stop offset="1" stop-color="#f0a92c"/></linearGradient></defs><path d="${isOpen ? "M23 44V27a22 22 0 0 1 43-7" : "M23 46V28a22 22 0 0 1 44 0v18"}" fill="none" stroke="#f2f7ff" stroke-width="9" stroke-linecap="round"/><rect x="11" y="42" width="68" height="50" rx="13" fill="url(#lk)"/><rect x="11" y="42" width="68" height="18" rx="9" fill="#fff" opacity=".22"/><circle cx="45" cy="63" r="6.500" fill="#6b4300"/><path d="M45 65v12" stroke="#6b4300" stroke-width="5" stroke-linecap="round"/></svg>`;
const again = html`<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M15 9a6 6 0 1 1-1.800-4.300M15 2v3.500h-3.500" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const fixText = (due) => `${due.map((h) => `${h.package}: ${some(h.holes.length, "security hole")}\n${h.holes.map((x) => `- ${x.title} (${x.danger}) ${x.url}`).join("\n")}\nMy projects with ${h.holes.length === 1 ? "it" : "them"}:\n${h.hits.map((x) => `- ${x.project}: ${x.version}, ${x.to === NO_FIX ? "no fix yet" : `fixed in ${x.to}`}`).join("\n")}`).join("\n\n")}\n\nRead the sources first and check that they are true for these projects. Then make the updates, and for a hole without a fix tell me what I can do until there is one. Run each project's tests and show me the result. Do not push.`;

export function draw(w, { sources: { holes: now, installed }, kept }) {
  const holes = { ...now, value: now.value && { items: remembered(kept.holes ?? [], now.value.items, dayOf(), FOUND_DAYS) } };
  if (holes.value === null && !holes.failed) return part(w, ["first", isLooking], () => {
    fill(w.front, html`<div class="in col white">${lock(false)}<h2 class="beside">Not searched yet</h2><p class="mt soft">Claude looks for new holes in the packages you use. It takes a minute or two.</p>${whyIn(w)}<div class="row"><button class="pill" data-look ${isLooking ? "disabled" : ""}>${isLooking ? "Looking…" : "Look now"}</button></div></div>`);
    press(w, "[data-look]", () => look(w));
  });
  from(w, holes, [installed.value, isLooking], ({ items }) => {
    const all = touched(items, installed.value ?? []), due = all.filter((h) => h.hits.length);
    const projects = new Set(all.flatMap((h) => h.hits.map((x) => x.project)));
    fill(w.front, html`<div class="in col white">${lock(projects.size > 0)}<h2 class="beside">${projects.size ? `${some(projects.size, "project")} to fix` : !installed.value ? "Your projects are not read yet" : items.length ? "None of it touches you" : "No new holes"}</h2><div class="holes">${all.slice(0, w.trouble ? 2 : 3).map((h) => html`<button class="hole ${h.hits.length ? "hit" : ""}" data-url="${h.first.url}"><span class="split"><b class="clip1">${h.package}</b><em class="${h.first.danger}">${h.holes.length > 1 ? `${h.holes.length} holes, ${h.first.danger}` : h.first.danger}</em></span><span class="clip1">${h.first.title}</span><span class="clip1 who">${h.hits.length ? `In ${list(h.hits.map((x) => x.project))}` : installed.value ? "Not in your projects" : "Not compared yet"}</span></button>`)}</div>${whyIn(w)}<div class="mt row">${due.length > 0 && html`<button class="pill" data-fix>Fix in Claude</button><button class="pill quiet" data-note>Add to notes</button>`}<button class="round" data-look aria-label="Let Claude look again" ${isLooking ? "disabled" : ""}><i class="${isLooking ? "spin" : ""}">${again}</i></button></div></div>`);
    press(w, "[data-url]", ({ dataset }) => run(w, "link.open", { url: dataset.url }));
    press(w, "[data-fix]", () => ask(w, fixText(due)));
    press(w, "[data-note]", () => run(w, "note.add", { title: `Update ${list(due.map((h) => h.package))} against security holes`, kind: "todo", ...(projects.size === 1 ? { project: [...projects][0] } : {}), text: `## Steps\n\n${due.flatMap((h) => h.hits.map((x) => `- [ ] ${h.package} in ${x.project} · ${x.to === NO_FIX ? `${x.version}, no fix yet: find a way around it` : `${x.version} to ${x.to}`}`)).join("\n")}\n\n## Sources\n\n${due.flatMap((h) => h.holes.map((x) => `- ${x.title}: ${x.url}`)).join("\n")}` }));
    press(w, "[data-look]", () => look(w));
  });
  if (!holes.failed) w.name.textContent = isLooking ? "Security, Claude is looking" : holes.looked ? `Security, Claude looked ${ago(holes.looked)}${ago(holes.looked) === "now" ? "" : " ago"}` : title;
}

async function look(w) {
  isLooking = true;
  page.redraw();
  const outcome = await twin.do("source.refresh", { source: "holes" });
  isLooking = false;
  w.trouble = outcome.state === "failed" ? outcome.why : null;
  page.redraw();
}
