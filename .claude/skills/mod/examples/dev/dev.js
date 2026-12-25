import { again, branch, lock, socket, tick, wheel } from "./art.js";
import { ago, daysSince, dayOf, fill, from, html, lay, list, part, press, runFor, some, turn, widgets } from "./kit.js";
import { behind, remembered, touched } from "./match.js";

const WIDGETS = {
  worker: { title: "Work", says: "A job that waits for you. Answer or approve it here and it goes on.", reads: ["jobs"], code: `twin.on(({ jobs }) => draw(jobs));

await twin.do("job.answer", {
  job: job.id,
  text: "Once at the end",
});`, hears: ["job.done"], does: ["job.answer", "job.approve", "job.pick", "open"] },
  holes: { title: "Security", says: "Claude searches the web once a day. The page compares what it found with the versions in your projects.", code: `holes: {
  ask: "Security holes published in the
    last 45 days in these npm packages:
    next, react, vite, typescript…",
  shape: z.object({ items: … }),
}`, looks: ["ask holes", "run installed"], hears: ["collector.ok"], keeps: ["holes"], does: ["toast", "source.refresh", "note.add", "chat.open", "link.open"] },
  log: { title: "Log", says: "The page writes this itself, also while it is closed.", hears: ["job.started", "job.asks", "job.stuck", "job.done", "project.pushed", "note.added", "note.due", "collector.failed", "update.ready"], keeps: ["log", "seen"], does: ["open"] },
  checks: { title: "Checks", says: "Public repos on GitHub, every 10 minutes.", looks: ["run checks"], does: ["chat.open", "link.open"] },
  push: { title: "Not pushed", says: "Every repo on this computer.", reads: ["projects"], does: ["chat.open"] },
  servers: { title: "Servers", says: "What your projects run on this computer. Stop is this page's own action.", looks: ["run servers"], does: ["stop", "refresh"] },
  standup: { title: "Standup", says: "Yesterday, today and what blocks you.", reads: ["days", "jobs", "notes"], does: ["chat.open"] },
  step: { title: "Next step", says: "From a note's steps.", reads: ["notes"], does: ["note.step"] },
  release: { title: "New version", says: "Claude looks once a day.", looks: ["ask releases", "run installed"], keeps: ["releases"], does: ["chat.open"] },
};
const HUES = ["#ff7a4d", "#4dd0a5", "#6aa8ff", "#ffc93f", "#c08bff"];
const JOIN_MS = 1_100;
const TICK_MS = 650;
const PORTS_SHOWN = 5;
const FOUND_DAYS = 90;
const found = { holes: [], releases: [] };
let last = null, chosen = null, isBusy = false, isLooking = false;
const trouble = {};
const drafts = {};
const LOG_KEPT = 30;
const openedAt = Date.now();
const log = { lines: [], seen: 0 };

const say = (id, outcome) => { trouble[id] = outcome.state === "failed" ? outcome.why : null; drawAll(); return outcome.state === "done"; };
function mark(kind, text, open = null) {
  log.lines = [{ at: Date.now(), kind, text, open }, ...log.lines].slice(0, LOG_KEPT);
  void twin.store.set("log", log.lines);
  drawLog();
}
const run = async (id, action, input) => say(id, await twin.do(action, input));
const ask = (id, text) => run(id, "chat.open", { text });
const whyIn = (id) => trouble[id] && html`<p class="why" role="alert">${trouble[id]}</p>`;

const END = { approve: "ready", question: "ask", pick: "ask", land: "ready", stuck: "bad" };
const rank = (job) => (job.needs ? 0 : job.state === "working" ? 1 : 2);
const endOf = (job) => (job.needs ? END[job.needs.kind] : job.state === "working" ? "work" : job.state === "stuck" ? "bad" : "done");
const capOf = (job) => ({ approve: "Ready", question: "Asks you", pick: "Asks you to pick", land: "Ready", stuck: "Stuck" })[job.needs?.kind] ?? (job.state === "working" ? "Working" : job.state === "paused" ? "Paused" : "Done");

function drawWorker(jobs) {
  if (isBusy) return;
  const all = [...jobs].sort((a, b) => rank(a) - rank(b));
  const at = Math.max(0, all.findIndex((j) => j.id === chosen)), job = all[at], need = job?.needs;
  part("worker", [job && [job.id, job.turn, job.title, job.state, need, job.steps, need ? null : job.now], all.length, at, trouble.worker], (w) => {
    if (!job) return fill(w.front, html`<div class="in col white"><p class="cap">Work</p><h2>Nothing is running</h2>${branch({ steps: null, end: "done", colour: HUES[1] })}<p class="mt soft">Send a job from Claude and it shows up here.</p></div>`);
    const single = need?.kind === "pick" && need.picks.length === 1 ? need.picks[0] : null;
    const replies = single ? single.options.map((o) => o.name) : (need?.answers ?? []);
    const canWrite = need?.kind === "question" || need?.kind === "stuck";
    fill(w.front, html`<div class="in col white"><div class="split"><p class="cap clip1">${job.project}</p>${all.length > 1 && html`<button class="next" data-next aria-label="Next job">${at + 1} of ${all.length}<b>›</b></button>`}</div><h2 class="${job.title.length > 24 ? "long" : ""}">${job.title}</h2>${branch({ steps: job.steps, end: endOf(job), colour: HUES[at % HUES.length] })}<p class="state">${capOf(job)}${job.steps?.of && !need ? `, ${job.steps.done} of ${job.steps.of} steps` : ""}</p><p class="need ${replies.length ? "clip2" : "clip3"}">${need?.text || job.now || "It says nothing yet."}</p>${whyIn("worker")}<div class="mt acts">${replies.length > 0 && html`<div class="chips">${replies.slice(0, 3).map((r) => html`<button class="chip" title="${r}" data-reply="${r}">${r}</button>`)}</div>`}${canWrite ? html`<div class="write"><input data-key="answer" aria-label="Your answer" placeholder="${need.kind === "stuck" ? "Tell it how to go on" : "Or write your own"}" value="${drafts[job.id] ?? ""}" maxlength="2000" autocomplete="off"><button class="send" data-send>Send</button></div>` : need?.kind === "approve" ? html`<button class="pill" data-yes>${need.gates.includes("push") ? "Push it" : "Approve"}</button>` : !replies.length && html`<button class="pill quiet" data-open>Open</button>`}</div></div>`);
    press(w, "[data-next]", () => { chosen = all[(at + 1) % all.length].id; trouble.worker = null; drawAll(); });
    press(w, "[data-open]", () => run("worker", "open", { job: job.id }));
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
    const { title } = last.jobs.find((j) => j.id === input.job) ?? { title: "A job" };
    mark("ok", isJoin ? `You approved ${title}` : `You answered ${title}`, { job: input.job });
    if (isJoin) {
      w.front.classList.add("joined");
      await new Promise((go) => setTimeout(go, JOIN_MS));
      w.front.classList.remove("joined");
    }
    chosen = null;
  }
  isBusy = false;
  say("worker", outcome);
}

const fixText = (due) => `${due.map((h) => `${h.package}: ${some(h.holes.length, "security hole")}\n${h.holes.map((x) => `- ${x.title} (${x.danger}) ${x.url}`).join("\n")}\nMy projects with ${h.holes.length === 1 ? "it" : "them"}:\n${h.hits.map((x) => `- ${x.project}: ${x.version}, fixed in ${x.to}`).join("\n")}`).join("\n\n")}\n\nRead the sources first and check that they are true for these projects. Then make the updates, run each project's tests and show me the result. Do not push.`;
function drawHoles({ holes, installed }) {
  const w = widgets.holes;
  w.name.textContent = isLooking ? "Security, Claude is looking" : holes.looked ? `Security, Claude looked ${ago(holes.looked)}${ago(holes.looked) === "now" ? "" : " ago"}` : "Security";
  if (holes.value === null && !holes.failed) return part("holes", ["first", isLooking, trouble.holes], (el) => {
    fill(el.front, html`<div class="in col white">${lock(false)}<h2 class="beside">Not searched yet</h2><p class="mt soft">Claude looks for new holes in the packages you use. It takes a minute or two.</p>${whyIn("holes")}<div class="row"><button class="pill" data-look ${isLooking ? "disabled" : ""}>${isLooking ? "Looking…" : "Look now"}</button></div></div>`);
    press(el, "[data-look]", look);
  });
  from("holes", holes, [installed.value, isLooking, trouble.holes], (el, { items }) => {
    const all = touched(items, installed.value ?? []), due = all.filter((h) => h.hits.length);
    const projects = new Set(all.flatMap((h) => h.hits.map((x) => x.project)));
    fill(el.front, html`<div class="in col white">${lock(projects.size > 0)}<h2 class="beside">${projects.size ? `${some(projects.size, "project")} to fix` : items.length ? "None of it touches you" : "No new holes"}</h2><div class="holes">${all.slice(0, trouble.holes ? 2 : 3).map((h) => html`<button class="hole ${h.hits.length ? "hit" : ""}" data-url="${h.first.url}"><span class="split"><b class="clip1">${h.package}</b><em class="${h.first.danger}">${h.holes.length > 1 ? `${h.holes.length} holes, ${h.first.danger}` : h.first.danger}</em></span><span class="clip1">${h.first.title}</span><span class="clip1 who">${h.hits.length ? `In ${list(h.hits.map((x) => x.project))}` : "Not in your projects"}</span></button>`)}</div>${whyIn("holes")}<div class="mt row">${due.length > 0 && html`<button class="pill" data-fix>Fix in Claude</button><button class="pill quiet" data-note>Add to notes</button>`}<button class="round" data-look aria-label="Let Claude look again" ${isLooking ? "disabled" : ""}><i class="${isLooking ? "spin" : ""}">${again}</i></button></div></div>`);
    press(el, "[data-url]", ({ dataset }) => run("holes", "link.open", { url: dataset.url }));
    press(el, "[data-fix]", () => ask("holes", fixText(due)));
    press(el, "[data-note]", () => run("holes", "note.add", { title: `Update ${list(due.map((h) => h.package))} against security holes`, kind: "todo", ...(projects.size === 1 ? { project: [...projects][0] } : {}), text: `## Steps\n\n${due.flatMap((h) => h.hits.map((x) => `- [ ] ${h.package} in ${x.project} · ${x.version} to ${x.to}`)).join("\n")}\n\n## Sources\n\n${due.flatMap((h) => h.holes.map((x) => `- ${x.title}: ${x.url}`)).join("\n")}` }));
    press(el, "[data-look]", look);
  });
}
async function look() {
  isLooking = true;
  drawAll();
  const outcome = await twin.do("source.refresh", { source: "holes" });
  isLooking = false;
  say("holes", outcome);
}

function drawLog() {
  const away = log.lines.filter((l) => l.at > log.seen && l.at < openedAt).length, isLive = log.lines.some((l) => l.at >= openedAt);
  part("log", [log.lines, log.seen, log.lines.map((l) => ago(l.at)).join(), trouble.log], (w) => {
    fill(w.front, html`<div class="in col white"><h3>${away ? `${some(away, "thing")} while you were away` : isLive ? "Happening now" : log.lines.length ? "Nothing new since you looked" : "Quiet so far"}</h3>${log.lines.length ? html`<div class="lines mt">${log.lines.slice(0, 4).map((l, i) => html`<button class="line ${l.at > log.seen ? "fresh" : ""}" data-at="${i}" ${l.open ? "" : "disabled"}><i class="${l.kind}"></i><span class="clip1">${l.text}</span><time>${ago(l.at)}</time></button>`)}</div>` : html`<p class="mt soft">Jobs, pushes and notes are written down here, also while this page is closed.</p>`}</div>`);
    press(w, "[data-at]", ({ dataset }) => { const { open } = log.lines[dataset.at]; if (open) void run("log", "open", open); });
  });
}

const drawChecks = ({ checks }) => from("checks", checks, trouble.checks, (w, all) => {
  const red = all.filter((c) => c.state === "red"), going = all.filter((c) => c.state === "running").length, [first] = red;
  fill(w.front, html`<button class="in checks">${wheel(all)}<span class="mid ${first ? "red" : ""}"><b>${first ? red.length : going || all.length}</b>${first ? "red" : going ? "running" : "green"}</span><span class="foot clip1">${trouble.checks ?? (first ? `${first.repo}, ${first.name}` : all.length ? "Everything passes" : "No checks yet")}</span></button>`);
  press(w, ".checks", () => (first ? ask("checks", `The check "${first.name}" of ${first.repo} failed on the branch ${first.branch}: ${first.title}\n${first.url}\n\nRead the log, tell me the cause in one or two sentences, then fix it on that branch and run the same check here. Do not push.`) : all[0] && run("checks", "link.open", { url: all[0].url })));
});

function drawPush(projects) {
  const late = projects.filter((p) => p.unpushed > 0 || p.changed > 0).sort((a, b) => b.unpushed - a.unpushed || b.changed - a.changed);
  const total = late.reduce((n, p) => n + p.unpushed, 0), [first] = late;
  part("push", [late.map((p) => [p.name, p.unpushed, p.changed]), trouble.push], (w) => {
    if (!first) return fill(w.front, html`<div class="in col"><p class="num huge">0</p><p class="mt strong">All of it is pushed</p></div>`);
    fill(w.front, html`<button class="in col push"><span class="num huge ${total > 999 ? "many" : ""}">${total || late.length}</span><span class="strong">${total ? `${total === 1 ? "commit" : "commits"} not pushed` : `${late.length === 1 ? "repo" : "repos"} with changes`}</span><span class="mt clip1">${trouble.push ?? first.name}</span><span class="stack">${late.slice(0, 5).map((p) => html`<i style="flex:${p.unpushed || 0.5}"></i>`)}</span></button>`);
    press(w, ".push", () => ask("push", `These projects have work that is only on this computer:\n${late.slice(0, 8).map((p) => `- ${p.name}, branch ${p.branch}: ${[p.unpushed && `${some(p.unpushed, "commit")} not pushed`, p.changed && `${some(p.changed, "file")} not committed`].filter(Boolean).join(", ")}`).join("\n")}\n\nLook at each one and tell me in one line what it is and whether it is ready. Then ask me before you commit or push.`));
  });
}

const drawServers = ({ servers }) => from("servers", servers, trouble.servers, (w, all) => {
  const own = all, shown = own.slice(0, PORTS_SHOWN), empty = Math.max(0, PORTS_SHOWN - shown.length);
  const oldest = [...own].sort((a, b) => b.since.length - a.since.length || b.since.localeCompare(a.since))[0];
  fill(w.front, html`<div class="in col white"><h3>${own.length ? `${some(own.length, "server")} running` : "Nothing is running"}</h3><p class="soft clip1">${trouble.servers ?? (own.length ? `Press one to stop it. ${own.length > PORTS_SHOWN ? `These are ${PORTS_SHOWN} of ${own.length}` : `${oldest.project} is up for ${runFor(oldest.since)}`}` : "Start one and its port lights up")}</p><div class="rack mt">${shown.map((s, i) => html`<button data-port="${i}" title="${s.folder}, port ${s.port}, up for ${runFor(s.since)}" aria-label="Stop ${s.project} on port ${s.port}">${socket(true)}<b>${s.port}</b><span class="clip1">${s.project}</span></button>`)}${Array.from({ length: empty }, () => html`<div class="off">${socket(false)}</div>`)}</div></div>`);
  press(w, "[data-port]", async ({ dataset }) => {
    const { port, project, folder } = shown[dataset.port];
    if (!(await run("servers", "stop", { port, folder }))) return;
    mark("ok", `You stopped ${project} on port ${port}`);
    await twin.do("refresh", { source: "servers" });
  });
});

function drawStandup({ days, jobs, notes }) {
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
  part("standup", [rows, trouble.standup], (w) => {
    fill(w.front, html`<div class="in col"><dl class="rows">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd class="clip1">${v}</dd></div>`)}</dl>${whyIn("standup")}<button class="pill dark mt" data-write>Write my update</button></div>`);
    press(w, "[data-write]", () => ask("standup", `Write my standup update from this, in three short lines and plain words. Do not send it anywhere.\n\n${when}: ${did.map((p) => `${some(p.commits, "commit")} in ${p.name}`).join(", ") || "no commits"}\nToday: ${jobs.map((j) => `${j.title} (${j.project}, ${capOf(j).toLowerCase()})`).join(", ") || "nothing started"}\nBlocked by: ${held.map((n) => `${n.waiting.who}, ${n.title}, since ${n.waiting.since}`).join("; ") || "nothing"}\n\nRead yesterday's commits first, so that it says what changed and not how many.`));
  });
}

let isTicking = false;
function drawStep(notes) {
  if (isTicking) return;
  const note = notes.filter((n) => ["open", "started"].includes(n.status) && n.steps.some((s) => s.state === "open")).sort((a, b) => (b.status === "started") - (a.status === "started") || (a.due ?? "9").localeCompare(b.due ?? "9") || b.changedAt - a.changedAt)[0];
  const step = note?.steps.find((s) => s.state === "open"), done = note?.steps.filter((s) => s.state === "done").length;
  part("step", [note?.file, step, done, trouble.step], (w) => {
    if (!step) return fill(w.front, html`<div class="in col"><span class="tickbox on">${tick}</span><p class="mt strong">No steps left in your notes</p></div>`);
    fill(w.front, html`<button class="in col do"><span class="split"><span class="tickbox">${tick}</span><span class="soft2">${done + 1} of ${note.steps.length}</span></span><b class="mt clip3">${step.name}</b><span class="clip1 soft2">${trouble.step ?? note.project ?? note.title}</span></button>`);
    press(w, ".do", async (el) => {
      isTicking = true;
      el.querySelector(".tickbox").classList.add("on");
      const [outcome] = await Promise.all([twin.do("note.step", { file: note.file, at: step.at, line: step.line }), new Promise((go) => setTimeout(go, TICK_MS))]);
      isTicking = false;
      if (outcome.state !== "done") w.drawn = null;
      say("step", outcome);
    });
  });
}

const drawRelease = ({ releases, installed }) => {
  if (releases.value === null && !releases.failed) return part("release", "first", (w) => fill(w.front, html`<div class="in col white"><h3>New version</h3><p class="mt soft">Claude has not looked yet.</p></div>`));
  return from("release", releases, [installed.value, trouble.release], (w, { items }) => {
    const [r] = behind(items, installed.value ?? []);
    if (!r) return fill(w.front, html`<div class="in col white"><h3>New version</h3><p class="mt soft">Nothing new came out.</p></div>`);
    const mine = [...new Set(r.hits.map((x) => x.version))], short = r.version.split("-")[0];
    fill(w.front, html`<button class="in col white rel"><b class="clip1">${r.package}</b><span class="num ${short.length > 7 ? "ver tiny" : short.length > 5 ? "ver small" : "ver"}">${short}</span><span class="clip3 mt">${trouble.release ?? r.news}</span><span class="clip1 strong">${mine.length ? `You have ${mine[0]}` : "Not in your projects"}</span></button>`);
    press(w, ".rel", () => ask("release", `${r.package} ${r.version} came out on ${r.date}: ${r.news}\n${r.url}\n\n${r.hits.length ? `My projects:\n${r.hits.map((x) => `- ${x.project}: ${x.version}`).join("\n")}\n\nRead the release notes, look at how these projects use it, and tell me what would break, what we would gain and how long it takes. Change nothing yet.` : "Read the release notes and tell me in five lines whether it is worth using."}`));
  });
};

function remember({ sources }) {
  for (const id of Object.keys(found)) {
    if (!sources[id].value) continue;
    sources[id].value.items = remembered(found[id], sources[id].value.items, dayOf(), FOUND_DAYS);
  }
}

function drawAll() {
  if (!last) return;
  drawWorker(last.jobs);
  drawHoles(last.sources);
  drawLog();
  drawChecks(last.sources);
  drawPush(last.projects);
  drawServers(last.sources);
  drawStandup(last);
  drawStep(last.notes);
  drawRelease(last.sources);
}

const grid = document.getElementById("grid"), flip = document.getElementById("flip"), sum = document.getElementById("sum");
lay(grid, WIDGETS);
const every = (key) => new Set(Object.values(WIDGETS).flatMap((w) => w[key] ?? []));
flip.addEventListener("click", () => {
  const isBack = flip.getAttribute("aria-pressed") !== "true";
  flip.setAttribute("aria-pressed", isBack);
  flip.textContent = isBack ? "Back to the widgets" : "See what each one uses";
  const wishes = [...every("looks")].filter((s) => s.startsWith("ask")).length;
  sum.textContent = isBack ? `${every("reads").size} kinds of twin's data, ${every("looks").size} sources with ${wishes} searched by Claude, ${every("hears").size} events, ${every("does").size} actions` : "";
  Object.values(widgets).forEach((w, i) => setTimeout(() => turn(w, isBack), i * 45));
});

function fit() {
  const wide = document.documentElement.clientWidth, [columns, across] = wide < 600 ? [2, 410] : wide < 1_024 ? [4, 834] : [6, 1_280];
  grid.dataset.columns = columns;
  grid.style.zoom = columns === 6 ? Math.min(1.7, Math.max(wide / across, 0.8), Math.max(0.8, innerHeight / 730)) : wide / across;
}
addEventListener("resize", fit);
new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
fit();

async function start() {
  [log.lines, log.seen, found.holes, found.releases] = await Promise.all([["log", []], ["seen", 0], ["holes", []], ["releases", []]].map(async ([key, none]) => (await twin.store.get(key)) ?? none));
  void twin.store.set("seen", Date.now());
  twin.store.on(({ key, value }) => { if (key === "log") { log.lines = value ?? []; drawLog(); } if (key in found) { found[key] = value ?? []; if (last) remember(last); drawAll(); } });
  twin.on((data) => { last = structuredClone(data); remember(last); drawAll(); });
}
void start();
twin.when("job.done", () => { widgets.worker.root.classList.remove("glad"); void widgets.worker.root.offsetWidth; widgets.worker.root.classList.add("glad"); });
setInterval(drawAll, 30_000);
