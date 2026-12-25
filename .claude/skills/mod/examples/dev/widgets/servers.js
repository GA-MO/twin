import { did, fill, from, html, page, press, run, some } from "../_twin/kit.js";

export const title = "Servers";
export const size = "m";
export const about = { says: "What your projects run on this computer. Stop is this page's own action.", looks: ["run servers"], does: ["stop", "refresh"] };

const PORTS_SHOWN = 5;
const runFor = (etime) => {
  const [, days = 0, hours = 0, minutes = 0] = etime.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):\d+$/) ?? [];
  return Number(days) ? some(Number(days), "day") : Number(hours) ? `${Number(hours)} h` : Number(minutes) ? `${Number(minutes)} min` : "a moment";
};
const socket = (isOn) => html`<svg viewBox="0 0 50 62" aria-hidden="true"><circle cx="25" cy="7" r="7" fill="#46e08a" opacity="${isOn ? 0.22 : 0}"/><circle cx="25" cy="7" r="3.500" fill="${isOn ? "#7dffb4" : "#14161a"}"/><rect y="16" width="50" height="46" rx="9" fill="#0e1013"/><rect x=".5" y="16.500" width="49" height="45" rx="8.500" fill="none" stroke="#fff" stroke-opacity=".14"/><path d="M13 27h24v18h-5v6H18v-6h-5Z" fill="${isOn ? "#46e08a" : "#000"}"/>${isOn && html`<path d="M17 27v7M22 27v7M28 27v7M33 27v7" stroke="#0e5a33" stroke-width="2"/>`}</svg>`;

export const draw = (w, { sources: { servers } }) => from(w, servers, [], (own) => {
  const shown = own.slice(0, PORTS_SHOWN), empty = Math.max(0, PORTS_SHOWN - shown.length);
  const oldest = [...own].sort((a, b) => b.since.length - a.since.length || b.since.localeCompare(a.since))[0];
  fill(w.front, html`<div class="in col white"><h3>${own.length ? `${some(own.length, "server")} running` : "Nothing is running"}</h3><p class="soft clip1">${w.trouble ?? (own.length ? `Press one to stop it. ${own.length > PORTS_SHOWN ? `These are ${PORTS_SHOWN} of ${own.length}` : `${oldest.project} is up for ${runFor(oldest.since)}`}` : "Start one and its port lights up")}</p><div class="rack mt">${shown.map((s, i) => html`<button data-port="${i}" title="${s.folder}, port ${s.port}, up for ${runFor(s.since)}" aria-label="Stop ${s.project} on port ${s.port}">${socket(true)}<b>${s.port}</b><span class="clip1">${s.project}</span></button>`)}${Array.from({ length: empty }, () => html`<div class="off">${socket(false)}</div>`)}</div></div>`);
  press(w, "[data-port]", async ({ dataset }) => {
    const { port, project, folder } = shown[dataset.port];
    if (!(await run(w, "stop", { port, folder }))) return;
    did("ok", `You stopped ${project} on port ${port}`);
    await twin.do("refresh", { source: "servers" });
  });
});
