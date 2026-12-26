import { ask, dayOf, daysSince, did, fill, from, html, list, part, press, some, whyIn } from "../_twin/kit.js";

export const title = "Standup";
export const size = "m";
export const about = { says: "Yesterday, today and what blocks you.", reads: ["days", "jobs", "notes"], does: ["chat.open"] };

const capOf = (job) => ({ approve: "Ready", question: "Asks you", pick: "Asks you to pick", land: "Ready", stuck: "Stuck" })[job.needs?.kind] ?? (job.state === "working" ? "Working" : job.state === "paused" ? "Paused" : "Done");

export function draw(w, { days, jobs, notes }) {
  const today = dayOf(), before = days.find((d) => d.date < today && d.projects.some((p) => p.commits > 0));
  const did = before?.projects.filter((p) => p.commits > 0).sort((a, b) => b.commits - a.commits) ?? [];
  const when = !before || daysSince(before.date) === 1 ? "Yesterday" : new Date(`${before.date}T12:00`).toLocaleDateString("en-GB", { weekday: "long" });
  const now = jobs.filter((j) => j.state !== "done").map((j) => j.title);
  const held = notes.filter((n) => n.waiting && n.waiting.who !== "owner" && !["done", "dropped"].includes(n.status)).sort((a, b) => a.waiting.since.localeCompare(b.waiting.since));
  const rows = [
    [when, did.length ? `${did.slice(0, 2).map((p) => `${p.commits} in ${p.name}`).join(", ")}${did.length > 2 ? ` and ${did.length - 2} more` : ""}` : "No commits"],
    ["Today", now.length ? list(now) : "Nothing started"],
    ["Blocked", held.length ? `${held[0].waiting.who}, ${held[0].title.toLowerCase()}, ${some(daysSince(held[0].waiting.since), "day")}` : "By nothing"],
  ];
  part(w, [rows, w.trouble], () => {
    fill(w.front, html`<div class="in col"><dl class="rows">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd class="clip1">${v}</dd></div>`)}</dl>${whyIn(w)}<button class="pill dark mt" data-write>Write my update</button></div>`);
    press(w, "[data-write]", () => ask(w, `Write my standup update from this, in three short lines and plain words. Do not send it anywhere.\n\n${when}: ${did.map((p) => `${some(p.commits, "commit")} in ${p.name}`).join(", ") || "no commits"}\nToday: ${jobs.map((j) => `${j.title} (${j.project}, ${capOf(j).toLowerCase()})`).join(", ") || "nothing started"}\nBlocked by: ${held.map((n) => `${n.waiting.who}, ${n.title}, since ${n.waiting.since}`).join("; ") || "nothing"}\n\nRead yesterday's commits first, so that it says what changed and not how many.`));
  });
}
