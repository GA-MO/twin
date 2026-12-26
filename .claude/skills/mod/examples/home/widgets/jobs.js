import { fill, html, part, press } from "../_twin/kit.js";

export const title = "Jobs";
export const size = "l";

const STARS = Array.from({ length: 64 }, (_, i) => ({ x: (i * 137.5) % 378, y: ((i * i * 7.3 + i * 31) % 230), r: 0.5 + ((i * 7) % 5) * 0.14, o: 0.35 + ((i * 11) % 6) * 0.09 })).filter(({ x, y }) => !(x < 232 && y < 150));

const BODY = html`<path d="M258 236c-20 14-30 40-30 74l30-12ZM318 236c20 14 30 40 30 74l-30-12Z" fill="url(#jr)"/><path d="M288 62c22 24 32 58 32 98v150H256V160c0-40 10-74 32-98Z" fill="url(#jb)"/><path d="M288 62c13 14 22 32 27 54H261c5-22 14-40 27-54Z" fill="url(#jr)"/><path d="M256 252h64v14h-64Z" fill="url(#jr)"/><path d="M256 206h64M256 296h64" stroke="#5d6685" stroke-opacity=".28"/><circle cx="288" cy="160" r="15" fill="#dfe4f0"/><circle cx="288" cy="160" r="11" fill="#17204d"/><path d="M280.500 157a8 8 0 0 1 7-5" stroke="#9fc0ff" stroke-width="2.200" stroke-linecap="round" fill="none"/>`;

const launchPad = ({ built, isReady }) => {
  const top = 310 - 248 * built;
  return html`<svg class="bg" viewBox="0 0 378 378" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>
<linearGradient id="js" x2="0" y2="1"><stop stop-color="#0b1030"/><stop offset=".5" stop-color="#252a63"/><stop offset=".8" stop-color="#7a4f86"/><stop offset="1" stop-color="#e79a7c"/></linearGradient>
<linearGradient id="jb"><stop stop-color="#9ea6bd"/><stop offset=".22" stop-color="#f4f6fb"/><stop offset=".45" stop-color="#fff"/><stop offset=".78" stop-color="#c3c9da"/><stop offset="1" stop-color="#7f87a3"/></linearGradient>
<linearGradient id="jr"><stop stop-color="#b8402b"/><stop offset=".35" stop-color="#ff7a55"/><stop offset="1" stop-color="#a8341f"/></linearGradient>
<radialGradient id="jg"><stop stop-color="#ffd9a8" stop-opacity=".9"/><stop offset=".4" stop-color="#ffab73" stop-opacity=".4"/><stop offset="1" stop-color="#ff8a5c" stop-opacity="0"/></radialGradient>
<linearGradient id="jf" x2="0" y2="1"><stop stop-color="#fff6dc"/><stop offset=".4" stop-color="#ffb45e"/><stop offset="1" stop-color="#ff6a3c" stop-opacity="0"/></linearGradient>
<filter id="jl" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter><clipPath id="jc"><rect x="200" y="${top}" width="178" height="200"/></clipPath></defs>
<rect width="378" height="378" fill="url(#js)"/>${STARS.map((s) => html`<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${s.r.toFixed(2)}" fill="#fff" opacity="${s.o.toFixed(2)}"/>`)}
<path d="M0 340q90-22 190-12t188-10v60H0Z" fill="#241a3e"/>${isReady && html`<ellipse class="glow" cx="288" cy="334" rx="120" ry="70" fill="url(#jg)"/>`}
${built > 0 && html`<g class="ship">${built < 1 && html`<path d="M288 62c22 24 32 58 32 98v150H256V160c0-40 10-74 32-98Z" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.500" stroke-dasharray="4 5"/>`}<path class="fire" d="M272 322h32l-16 110Z" fill="url(#jf)"/><g clip-path="${built < 1 ? "url(#jc)" : "none"}">${BODY}</g><path d="M270 310h36l5 14h-46Z" fill="#3a4060"/>${built < 1 && html`<rect x="246" y="${top - 3}" width="84" height="4" rx="2" fill="#ffc36b"/>`}</g>`}
${isReady && html`<g class="steam" filter="url(#jl)" fill="#ffe9d6"><ellipse cx="288" cy="340" rx="56" ry="13"/><circle cx="232" cy="346" r="17" opacity=".85"/><circle cx="344" cy="346" r="18" opacity=".85"/><circle cx="196" cy="354" r="11" opacity=".6"/><circle cx="378" cy="354" r="12" opacity=".6"/></g>`}</svg>`;
};

const ring = (share, colour) => html`<svg class="ring" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="10.500" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="4"/>${share > 0 && html`<circle cx="13" cy="13" r="10.500" fill="none" stroke="${colour}" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray="${share * 100} 100" transform="rotate(-90 13 13)"/>`}</svg>`;

const FLY_MS = 2_600;
const HUES = ["#7db4ff", "#7fe0b0"];
const RANK = { approve: 0, pick: 1, question: 1, land: 1, stuck: 2 };
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
let isFlying = false, trouble = null, last = [];

const shareOf = (job) => (job.needs?.kind === "approve" || job.state === "done" || job.state === "ship" ? 1 : job.steps?.of ? job.steps.done / job.steps.of : 0);
const rankOf = (job) => (job.needs ? RANK[job.needs.kind] : job.state === "working" ? 3 : job.state === "paused" ? 4 : 5) - shareOf(job) / 2;
const statusOf = (job) => (job.needs?.kind === "approve" ? "Ready to launch" : job.needs?.kind === "stuck" || job.state === "stuck" ? "Stuck" : job.needs ? "Asks you" : job.state === "done" || job.state === "ship" ? "Done" : job.state === "paused" ? "Paused" : job.steps?.of ? `${job.steps.done} of ${job.steps.of} steps` : "Working");
const open = (job) => twin.do("open", { job });

export function draw(w, { jobs }) {
  last = jobs;
  if (isFlying) return;
  const [hero, ...rest] = [...jobs].sort((a, b) => rankOf(a) - rankOf(b));
  const isReady = hero?.needs?.kind === "approve";
  part(w, [hero && [hero.id, hero.title, statusOf(hero), shareOf(hero), hero.needs?.gates], rest.slice(0, 2).map((j) => [j.id, j.title, statusOf(j), shareOf(j)]), trouble], () => {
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
    return draw(w, { jobs: last });
  }
  isFlying = true;
  w.front.classList.add("fly");
  await new Promise((go) => setTimeout(go, isCalm.matches ? 300 : FLY_MS));
  isFlying = false;
  w.front.classList.remove("fly");
  draw(w, { jobs: last });
}
