import { ago, did, fill, html, keep, page, part, press, run, some } from "../_twin/kit.js";

export const title = "Log";
export const size = "m";
export const keeps = ["log", "seen"];
export const about = { says: "The page writes this itself, also while it is closed.", hears: ["job.started", "job.asks", "job.stuck", "job.done", "project.pushed", "note.added", "note.due", "collector.failed", "update.ready"], keeps: ["log", "seen"], does: ["open"] };

const LOG_KEPT = 30;
const openedAt = Date.now();
let seen = null;

export function start() {
  seen = page.kept.seen ?? 0;
  void twin.store.set("seen", openedAt);
  document.addEventListener("did", ({ detail }) => void keep("log", [{ at: Date.now(), ...detail }, ...(page.kept.log ?? [])].slice(0, LOG_KEPT)));
}

export function draw(w, { kept }) {
  const lines = kept.log ?? [], since = seen ?? kept.seen ?? 0;
  const away = lines.filter((l) => l.at > since && l.at < openedAt).length, isLive = lines.some((l) => l.at >= openedAt);
  part(w, [lines, lines.map((l) => ago(l.at)).join()], () => {
    fill(w.front, html`<div class="in col white"><h3>${away ? `${some(away, "thing")} while you were away` : isLive ? "Happening now" : lines.length ? "Nothing new since you looked" : "Quiet so far"}</h3>${lines.length ? html`<div class="lines mt">${lines.slice(0, 4).map((l, i) => html`<button class="line ${l.at > since ? "fresh" : ""}" data-at="${i}" ${l.open ? "" : "disabled"}><i class="${l.kind}"></i><span class="clip1">${l.text}</span><time>${ago(l.at)}</time></button>`)}</div>` : html`<p class="mt soft">Jobs, pushes and notes are written down here, also while this page is closed.</p>`}</div>`);
    press(w, "[data-at]", ({ dataset }) => { const { open } = lines[dataset.at]; if (open) void run(w, "open", open); });
  });
}
