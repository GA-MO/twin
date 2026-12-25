import { goldLine, launchPad, poster, ring, route, sign, sky, styleOf, thumb } from "./art.js";
import { clock, count, dayOf, daysUntil, dayText, fill, flip, from, hourText, html, keep, part, short, signed, widgets } from "./kit.js";

const GLASSES = 8;
const FLY_MS = 2_600;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const mine = { gold: null, trip: null, water: null };
let last = null;
let isFlying = false;
let trouble = null;

const press = (w, pick, run) => w.front.querySelectorAll(pick).forEach((el) => el.addEventListener("click", () => run(el)));
const open = (job) => twin.do("open", { job });

const RANK = { approve: 0, pick: 1, question: 1, land: 1, stuck: 2 };
const shareOf = (job) => (job.needs?.kind === "approve" || job.state === "done" || job.state === "ship" ? 1 : job.steps?.of ? job.steps.done / job.steps.of : 0);
const rankOf = (job) => (job.needs ? RANK[job.needs.kind] : job.state === "working" ? 3 : job.state === "paused" ? 4 : 5) - shareOf(job) / 2;
const statusOf = (job) => (job.needs?.kind === "approve" ? "Ready to launch" : job.needs?.kind === "stuck" || job.state === "stuck" ? "Stuck" : job.needs ? "Asks you" : job.state === "done" || job.state === "ship" ? "Done" : job.state === "paused" ? "Paused" : job.steps?.of ? `${job.steps.done} of ${job.steps.of} steps` : "Working");
const HUES = ["#7db4ff", "#7fe0b0"];

function drawJobs(jobs) {
  if (isFlying) return;
  const [hero, ...rest] = [...jobs].sort((a, b) => rankOf(a) - rankOf(b));
  const isReady = hero?.needs?.kind === "approve";
  part("jobs", [hero && [hero.id, hero.title, statusOf(hero), shareOf(hero), hero.needs?.gates], rest.slice(0, 2).map((j) => [j.id, j.title, statusOf(j), shareOf(j)]), trouble], (w) => {
    if (!hero) return fill(w.front, html`${launchPad({ built: 0, isReady: false })}<div class="in col white"><div><p class="cap">Jobs</p><h2>The pad is clear</h2></div><p class="mt soft">Send a job and it is built here.</p></div>`);
    const verb = isReady ? (hero.needs.gates.includes("push") ? "Launch" : "Approve") : hero.needs ? "Answer" : "Open";
    fill(w.front, html`${launchPad({ built: Math.max(0.12, shareOf(hero)), isReady })}<div class="in col white"><div class="lead"><p class="cap">${statusOf(hero)}</p><h2 class="${hero.title.length > 24 ? "long" : ""}">${hero.title}</h2></div><div class="mt">${rest.slice(0, 2).map((j, i) => html`<button class="job" data-job="${j.id}">${ring(shareOf(j), HUES[i])}<span><b>${j.title}</b>${statusOf(j)}</span></button>`)}${trouble && html`<p class="trouble" role="alert">${trouble}</p>`}<button class="pill" data-main>${verb}</button></div></div>`);
    press(w, "[data-job]", (el) => open(el.dataset.job));
    press(w, "[data-main]", (el) => (isReady ? launch(w, hero, el) : open(hero.id)));
  });
}

async function launch(w, job, button) {
  const verb = button.textContent;
  button.disabled = true;
  button.textContent = "Starting…";
  w.front.classList.add("warm");
  const answer = await twin.do("job.approve", { job: job.id });
  trouble = answer.state === "failed" ? answer.why : null;
  w.front.classList.remove("warm");
  if (answer.state !== "done") {
    button.disabled = false;
    button.textContent = verb;
    return drawJobs(last.jobs);
  }
  isFlying = true;
  w.front.classList.add("fly");
  await new Promise((go) => setTimeout(go, isCalm.matches ? 300 : FLY_MS));
  isFlying = false;
  w.front.classList.remove("fly");
  drawJobs(last.jobs);
}

function drawGold({ gold, goldDays }) {
  from("gold", gold, (w, now) => {
    const own = mine.gold, worth = own && now.buy * own.weight, gain = own?.cost && worth - own.cost * own.weight;
    fill(w.front, html`<div class="in white"><div class="col tall"><div><h3>Gold</h3><p class="sub">1 baht weight</p></div><div class="mt"><p class="num price ${now.sell >= 1_000_000 ? "long" : ""}">${count(now.sell)}</p>${own ? html`<button class="own" aria-label="Change your gold"><span class="sub">Yours ${count(worth)}</span>${gain ? html`<b class="${gain < 0 ? "down" : "up"}">${signed(gain)}</b>` : html`<b class="up">Add what you paid</b>`}</button>` : html`<button class="own"><span class="sub">Thai association price</span><b class="up">Add your gold</b></button>`}</div></div>${goldDays.value && goldLine(goldDays.value.map((d) => d.price))}</div>`);
    press(w, ".own", () => flip(w, {
      title: "Your gold",
      fields: [{ name: "weight", label: "Baht weight", hint: "3", max: 10_000, value: mine.gold?.weight }, { name: "cost", label: "Paid for each", hint: "52,000", max: 10_000_000, value: mine.gold?.cost }],
      note: "Kept on this computer",
      save: ({ weight, cost }) => set("gold", weight === null ? null : { weight, cost }),
    }));
  }, [goldDays.value, mine.gold]);
}

const drawAir = ({ air }) => from("air", air, (w, now) => fill(w.front, html`${sky(now.pm, now.hour < 6 || now.hour >= 18)}<div class="in col white shade"><div><h3 class="clip1">${now.place}</h3><p class="num thin">${now.pm}</p><p class="mid">PM2.5</p></div>${now.best && html`<p class="mt strong">Run at ${hourText(now.best.hour)}${now.best.isTomorrow && html`<br><span class="mid">tomorrow</span>`}</p>`}</div>`));

function drawToday(meetings) {
  const now = Date.now(), today = dayOf();
  const left = meetings.filter((m) => m.end > now).sort((a, b) => a.start - b.start);
  const here = left.filter((m) => dayOf(new Date(m.start)) <= today), next = left.find((m) => dayOf(new Date(m.start)) > today);
  part("today", [today, here, next], (w) => {
    const d = new Date();
    fill(w.front, html`<div class="in col"><div><p class="red">${d.toLocaleDateString("en-GB", { weekday: "long" })}</p><p class="num date">${d.getDate()}</p></div><div class="mt">${here.slice(0, 2).map((m, i) => html`<div class="ev e${i}"><b>${m.title}</b>${m.isAllDay ? "All day" : `${clock(m.start)} to ${clock(m.end)}`}</div>`)}${here.length > 2 && html`<p class="more">${here.length - 2} more</p>`}${!here.length && html`<p class="sub">Nothing left today</p>${next && html`<div class="ev e0"><b>${next.title}</b>${dayText(dayOf(new Date(next.start)))}</div>`}`}</div></div>`);
  });
}

const cupsNow = () => (mine.water?.day === dayOf() ? mine.water.cups : 0);
function drawWater(why = null) {
  const w = widgets.water;
  if (!w.front.querySelector(".sea")) {
    part("water", [], () => {
      const wave = "M0 9q22-9 44.500 0t44.500 0 44.500 0 44.500 0 44.500 0 44.500 0 44.500 0 44.500 0V220H0Z";
      fill(w.front, html`<div class="sea"><svg class="far" viewBox="0 0 356 220"><path d="${wave}"/></svg><svg class="near" viewBox="0 0 356 220"><defs><linearGradient id="w1" x2="0" y2="1"><stop stop-color="#59c2f4"/><stop offset=".8" stop-color="#1c7fe0"/></linearGradient></defs><path d="${wave}" fill="url(#w1)"/></svg></div><div class="in col"><h3>Water</h3><div class="mt" aria-live="polite"><p class="num cups"></p><p class="mid of"></p></div></div><button class="round less" aria-label="Take one glass back">${sign(false)}</button><button class="round add" aria-label="Drink one glass">${sign(true)}</button>`);
      press(w, ".add", () => drink(1));
      press(w, ".less", () => drink(-1));
    });
  }
  const cups = cupsNow(), share = Math.min(1, cups / GLASSES);
  if (!w.front.querySelector(".sea")) return;
  w.front.style.setProperty("--level", share);
  w.front.classList.toggle("low", share < 0.38);
  w.front.classList.toggle("full", share > 0.86);
  w.front.querySelector(".cups").textContent = cups;
  w.front.querySelector(".of").textContent = why ?? (cups >= GLASSES ? "Done for today" : `of ${GLASSES} glasses`);
  w.front.querySelector(".less").hidden = cups === 0;
}
let saving = Promise.resolve();
function drink(by) {
  const before = mine.water;
  mine.water = { day: dayOf(), cups: Math.min(99, Math.max(0, cupsNow() + by)) };
  drawWater();
  const wanted = mine.water;
  saving = saving.then(async () => {
    const why = await keep("water", wanted);
    if (why && mine.water === wanted) mine.water = before;
    if (why) drawWater(why);
  });
}

function drawTwin({ about, jobs }) {
  const waiting = jobs.filter((j) => j.needs).length, { picture, at, w: wide, h: high, eyes } = about.look.twin;
  part("twin", [about.name, about.look.twin, waiting], (w) => {
    w.name.textContent = about.name;
    fill(w.front, html`<button class="in col me"><span class="pet"><img src="${picture}" alt="${about.name}">${at.map(([x, y]) => html`<i style="left:${(x / 64) * 100}%;top:${(y / 64) * 100}%;width:${(wide / 64) * 100}%;height:${(high / 64) * 100}%;background:${eyes === "dark" || eyes === "big" ? "#0b0c10" : "#fff"}"></i>`)}</span><span class="floor"></span><b class="mt">${waiting ? `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you` : "All quiet"}</b></button>`);
    press(w, ".me", () => twin.do("open", { page: "live" }));
  });
}

const drawGigs = ({ gigs }) => gigs.value === null && !gigs.failed ? part("gigs", "looking", (w) => { w.front.classList.add("wait"); fill(w.front, html`<div class="in col"><h3>Gigs</h3><p class="sub mt">Claude is looking for small gigs. It takes a minute or two.</p></div>`); }) : from("gigs", gigs, (w, { items }) => {
  const today = dayOf(), list = items.filter((g) => g.day >= today).sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
  const [first, ...rest] = list;
  if (!first) return fill(w.front, html`${poster("Quiet week", 1, 322)}<div class="under"><h3>No small gigs found</h3><p class="sub">Claude looks again tomorrow.</p></div>`);
  const styles = list.reduce((all, g) => [...all, styleOf(g.title, all)], []);
  fill(w.front, html`<button class="big" data-url="${first.url}">${poster(first.title, styles[0], rest.length ? 257 : 322)}<span class="under"><span class="gig"><b>${first.title}</b><span>${dayText(first.day)}, ${first.venue}</span></span></span></button>${rest.length > 0 && html`<div class="two">${rest.map((g, i) => html`<button data-url="${g.url}">${thumb(styles[i + 1])}<span><b>${g.title}</b>${dayText(g.day)}</span></button>`)}</div>`}`);
  press(w, "[data-url]", (el) => twin.do("link.open", { url: el.dataset.url }));
}, dayOf());

const drawNpm = ({ npm }) => from("npm", npm, (w, value) => {
  const days = value.downloads.slice(0, value.downloads.findLastIndex((d) => d.downloads > 0) + 1);
  const top = Math.max(1, ...days.map((d) => d.downloads));
  const isOff = (day) => [0, 6].includes(new Date(`${day}T00:00Z`).getUTCDay());
  fill(w.front, html`<div class="in col"><div class="split"><div class="grow"><h3 class="clip1">${value.package}</h3><p class="sub">Downloads, ${days.length} days</p></div><p class="num total">${short(days.reduce((s, d) => s + d.downloads, 0))}</p></div><div class="bars mt" role="img" aria-label="Downloads each day, ${count(top)} at most">${days.map((d) => html`<i class="${isOff(d.day) ? "off" : ""}" title="${dayText(d.day)}: ${count(d.downloads)}" style="height:${Math.max(4, (d.downloads / top) * 100).toFixed(1)}%"></i>`)}</div></div>`);
});

function drawTrip() {
  const { trip } = mine, left = trip ? daysUntil(trip.day) : -1;
  part("trip", [trip, left, last?.sources.air.value?.place], (w) => {
    const isAhead = left >= 0;
    fill(w.front, html`<div class="in col"><div class="split"><p class="num city">${last?.sources.air.value?.place ?? "Home"}</p>${route}<p class="num city right">${isAhead ? trip.to : "Where?"}</p></div><div class="mt split end"><div class="grow"><p class="sub">${isAhead ? dayText(trip.day) : trip ? `${trip.to} is behind you` : "The next place you go"}</p><p class="num fare">${!isAhead ? "No trip yet" : left === 0 ? "Today" : `${count(left)} ${left === 1 ? "day" : "days"}`}</p></div><button class="aim">${isAhead ? "Change" : "Add a trip"}</button></div></div>`);
    press(w, ".aim", () => flip(w, {
      title: "Your next trip",
      fields: [{ name: "to", label: "Place", hint: "Tokyo", type: "text", value: mine.trip?.to }, { name: "day", label: "Day you leave", type: "date", value: mine.trip?.day }],
      note: "Leave both empty to clear it",
      save: ({ to, day }) => (!to && !day ? set("trip", null) : to && day ? set("trip", { to, day }) : "Fill in the place and the day"),
    }));
  });
}

async function set(key, value) {
  const why = await keep(key, value);
  if (!why) take(key, value);
  return why;
}
function take(key, value) {
  if (!(key in mine)) return;
  mine[key] = value;
  if (key === "water") drawWater();
  if (key === "trip") drawTrip();
  if (key === "gold" && last) drawGold(last.sources);
}

function drawAll() {
  if (!last) return;
  drawJobs(last.jobs);
  drawToday(last.meetings);
  drawTwin(last);
  drawGold(last.sources);
  drawAir(last.sources);
  drawGigs(last.sources);
  drawNpm(last.sources);
  drawTrip();
}

function fit() {
  const wide = document.documentElement.clientWidth, high = innerHeight;
  const [columns, across] = wide < 600 ? [2, 410] : wide < 1_024 ? [4, 834] : [6, 1_280];
  const grid = document.getElementById("grid");
  grid.dataset.columns = columns;
  grid.style.zoom = columns === 6 ? Math.min(1.7, Math.max(wide / across, 0.8), Math.max(0.8, high / 700)) : wide / across;
}
addEventListener("resize", fit);
new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
fit();

async function start() {
  const kept = await Promise.all(Object.keys(mine).map(async (key) => [key, (await twin.store.get(key)) ?? null]));
  for (const [key, value] of kept) mine[key] = value;
  drawWater();
  drawTrip();
  twin.store.on(({ key, value }) => take(key, value ?? null));
  twin.on((data) => {
    last = data;
    drawAll();
  });
}
void start();
twin.when("job.done", () => {
  const pet = widgets.twin.front.querySelector(".pet");
  pet?.classList.remove("glad");
  void pet?.offsetWidth;
  pet?.classList.add("glad");
});
setInterval(() => {
  drawAll();
  drawWater();
}, 60_000);
