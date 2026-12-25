import { ask, did, fill, from, html, page, part, press, run, whyIn } from "../_twin/kit.js";

export const title = "Work";
export const size = "l";
export const about = { says: "A job that waits for you. Answer or approve it here and it goes on.", reads: ["jobs"], code: `twin.on(({ jobs }) => draw(jobs));

await twin.do("job.answer", {
  job: job.id,
  text: "Once at the end",
});`, hears: ["job.done"], does: ["job.answer", "job.approve", "job.pick", "open"] };

const HUES = ["#ff7a4d", "#4dd0a5", "#6aa8ff", "#ffc93f", "#c08bff"];
const JOIN_MS = 1_100;
const DOTS_MOST = 8;
function branch({ steps, end, colour }) {
  const dots = Math.min(steps?.of ?? 0, DOTS_MOST), last = 296;
  const at = Array.from({ length: dots }, (_, i) => 92 + (i + 0.5) * (178 / dots));
  const filled = dots && Math.floor((steps.done / steps.of) * dots);
  const mark = { ask: html`<circle class="beat" cx="${last}" cy="24" r="15" fill="#ffd34d"/><text x="${last}" y="30" text-anchor="middle" font-size="18" font-weight="700" fill="#241a00">?</text>`, ready: html`<circle class="beat" cx="${last}" cy="24" r="15" fill="#4ade9b"/><path d="M${last - 6} 24l4.500 5 8-10" fill="none" stroke="#06291a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`, bad: html`<circle cx="${last}" cy="24" r="15" fill="#ff6b57"/><path d="M${last - 5} 19l10 10M${last + 5} 19l-10 10" stroke="#3a0b04" stroke-width="3" stroke-linecap="round"/>`, work: html`<circle class="beat" cx="${last}" cy="24" r="9" fill="${colour}"/>`, done: html`<circle cx="${last}" cy="24" r="8" fill="#141a2e" stroke="#fff" stroke-width="4"/>` }[end];
  return html`<svg class="branch" viewBox="0 0 342 100" aria-hidden="true"><path d="M4 80H338" stroke="#5b6690" stroke-width="6" stroke-linecap="round"/><path d="M24 80C52 80 50 24 78 24H${last}" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round"/><path class="join" pathLength="100" d="M${last} 24C322 24 312 80 334 80" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round" opacity="${end === "done" ? 1 : 0.3}" stroke-dasharray="${end === "done" ? "none" : "5 9"}"/>${at.map((x, i) => html`<circle cx="${x}" cy="24" r="7" fill="${i < filled ? "#fff" : "#141a2e"}" stroke="#fff" stroke-width="3.500" opacity="${i < filled ? 1 : 0.55}"/>`)}<circle cx="24" cy="80" r="7" fill="#141a2e" stroke="#fff" stroke-width="3.500"/>${mark}</svg>`;
}

const END = { approve: "ready", question: "ask", pick: "ask", land: "ready", stuck: "bad" };
const rank = (job) => (job.needs ? 0 : job.state === "working" ? 1 : 2);
const endOf = (job) => (job.needs ? END[job.needs.kind] : job.state === "working" ? "work" : job.state === "stuck" ? "bad" : "done");
const capOf = (job) => ({ approve: "Ready", question: "Asks you", pick: "Asks you to pick", land: "Ready", stuck: "Stuck" })[job.needs?.kind] ?? (job.state === "working" ? (job.isQuiet ? "Quiet" : "Working") : job.state === "paused" ? "Paused" : "Done");

let chosen = null, isBusy = false;
const drafts = {};

export function draw(w, { jobs }) {
  if (isBusy) return;
  const all = [...jobs].sort((a, b) => rank(a) - rank(b));
  const at = Math.max(0, all.findIndex((j) => j.id === chosen)), job = all[at], need = job?.needs;
  part(w, [job && [job.id, job.turn, job.title, job.state, need, job.steps, need ? null : job.now, job.isQuiet], all.length, at, w.trouble], () => {
    if (!job) return fill(w.front, html`<div class="in col white"><p class="cap">Work</p><h2>Nothing is running</h2>${branch({ steps: null, end: "done", colour: HUES[1] })}<p class="mt soft">Send a job from Claude and it shows up here.</p></div>`);
    const single = need?.kind === "pick" && need.picks.length === 1 ? need.picks[0] : null;
    const replies = single ? single.options.map((o) => o.name) : (need?.answers ?? []);
    const canWrite = need?.kind === "question" || need?.kind === "stuck";
    fill(w.front, html`<div class="in col white"><div class="split"><p class="cap clip1">${job.project}</p>${all.length > 1 && html`<button class="next" data-next aria-label="Next job">${at + 1} of ${all.length}<b>›</b></button>`}</div><h2 class="${job.title.length > 24 ? "long" : ""}">${job.title}</h2>${branch({ steps: job.steps, end: endOf(job), colour: HUES[at % HUES.length] })}<p class="state">${capOf(job)}${job.steps?.of && !need ? `, ${job.steps.done} of ${job.steps.of} steps` : ""}</p><p class="need ${replies.length ? "clip2" : "clip3"}">${need?.text || job.now || "It says nothing yet."}</p>${whyIn(w)}<div class="mt acts">${replies.length > 0 && html`<div class="chips">${replies.slice(0, 3).map((r) => html`<button class="chip" title="${r}" data-reply="${r}">${r}</button>`)}</div>`}${canWrite ? html`<div class="write"><input data-key="answer" aria-label="Your answer" placeholder="${need.kind === "stuck" ? "Tell it how to go on" : "Or write your own"}" value="${drafts[job.id] ?? ""}" maxlength="2000" autocomplete="off"><button class="send" data-send>Send</button></div>` : need?.kind === "approve" ? html`<button class="pill" data-yes>${need.gates.includes("push") ? "Push it" : "Approve"}</button>` : !replies.length && html`<button class="pill quiet" data-open>Open</button>`}</div></div>`);
    press(w, "[data-next]", () => { chosen = all[(at + 1) % all.length].id; w.trouble = null; page.redraw(); });
    press(w, "[data-open]", () => run(w, "open", { job: job.id }));
    press(w, "[data-yes]", () => goOn(w, "job.approve", { job: job.id }, true));
    press(w, "[data-reply]", ({ dataset }) => (single ? goOn(w, "job.pick", { job: job.id, picks: { [single.id]: dataset.reply } }) : goOn(w, "job.answer", { job: job.id, text: dataset.reply })));
    const field = w.front.querySelector("input");
    if (!field) return;
    const send = () => (field.value.trim() ? goOn(w, "job.answer", { job: job.id, text: field.value.trim() }) : field.focus());
    field.addEventListener("input", () => { drafts[job.id] = field.value; });
    field.addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && void send());
    press(w, "[data-send]", send);
  });
}
async function goOn(w, action, input, isJoin = false) {
  if (isBusy) return;
  isBusy = true;
  chosen = input.job;
  w.front.classList.add("busy");
  const outcome = await twin.do(action, input);
  w.front.classList.remove("busy");
  if (outcome.state === "done") {
    delete drafts[input.job];
    const { title } = page.data.jobs.find((j) => j.id === input.job) ?? { title: "A job" };
    did("ok", isJoin ? `You approved ${title}` : `You answered ${title}`, { job: input.job });
    if (isJoin) {
      w.front.classList.add("joined");
      await new Promise((go) => setTimeout(go, JOIN_MS));
      w.front.classList.remove("joined");
    }
    chosen = null;
  }
  isBusy = false;
  w.trouble = outcome.state === "failed" ? outcome.why : null;
  page.redraw();
}
