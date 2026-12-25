import { character, fill } from "./kit.js";

const AWAKE_MS = 20_000, GLAD_MS = 2_600, REST_MS = 1_600, FAR_PX = 160;
const HIGH_PX = 150, LOW_PX = 30, STEPS = 24;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const SQUASH = [{ transform: "scale(1.16,.8)" }, { transform: "scale(.96,1.05)", offset: 0.6 }, { transform: "none" }];

function lookAt(x, y) {
  for (const face of document.querySelectorAll(".tw-face")) {
    const { left, top, width, height } = face.getBoundingClientRect();
    const dx = x - left - width / 2, dy = y - top - height / 2, reach = Math.max(FAR_PX, Math.hypot(dx, dy));
    for (const [name, value] of [["--gx", dx / reach], ["--gy", dy / reach], ["--own", 0]]) face.style.setProperty(name, value);
  }
}
const lookAway = () => document.querySelectorAll(".tw-face").forEach((face) => ["--gx", "--gy", "--own"].forEach((name) => face.style.removeProperty(name)));

export function createPet({ rootOf }) {
  const el = document.createElement("div");
  el.className = "companion";
  const calls = new Map();
  let ids = [], nest = null, jobsAt = null, jobs = [], seat = null, isOff = false;
  let glad = null, mood = null, left = null, flight = null, awakeUntil = Date.now() + AWAKE_MS, frame = 0, rest = 0;

  const wear = (next) => {
    if (mood === next) return;
    mood = next;
    fill(el, character(next === "sleep" ? "done" : next === "glad" ? "look" : next));
    el.classList.toggle("glad", next === "glad");
    el.classList.toggle("asleep", next === "sleep");
  };

  function wanted() {
    if (seat) return { slot: seat, mood: "look" };
    const caller = [...calls].findLast(([id, call]) => call === "ask" && ids.includes(id))?.[0];
    const home = nest ?? ids.find((id) => rootOf(id) === el.parentElement) ?? ids[0];
    if (caller) return { slot: rootOf(caller), mood: "ask" };
    if (jobs.some((job) => job.needs)) return { slot: rootOf(jobsAt ?? home), mood: "ask" };
    if (glad && glad.until > Date.now() && ids.includes(glad.id)) return { slot: rootOf(glad.id), mood: "glad" };
    const looker = [...calls].findLast(([id, call]) => call === "look" && ids.includes(id))?.[0];
    const isBusy = looker !== undefined || jobs.some((job) => job.state === "working") || awakeUntil > Date.now();
    return { slot: rootOf(looker ?? home), mood: isBusy ? "look" : "sleep" };
  }

  function fly(from, to, then) {
    const scale = to.width / el.offsetWidth, dx = (from.left - to.left) / scale, dy = (from.top - to.top) / scale, size = from.width / to.width;
    const far = Math.hypot(dx, dy), high = Math.min(HIGH_PX, LOW_PX + far * 0.22, Math.max(LOW_PX, Math.min(from.top, to.top) - 8));
    const path = Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS, back = 1 - t;
      return { transform: `translate(${dx * back}px,${dy * back - high * 4 * t * back}px) scale(${1 + (size - 1) * back})` };
    });
    el.classList.add("flying");
    flight = el.animate(path, { duration: Math.min(760, 380 + far * 0.35), easing: "linear" });
    flight.onfinish = () => {
      flight = null;
      el.classList.remove("flying");
      el.querySelector(".tw-bob")?.animate(SQUASH, { duration: 300, easing: "ease-out" });
      then();
    };
  }

  function settle() {
    if (isOff || (!seat && !ids.length)) return lift();
    const next = wanted();
    if (el.parentElement === next.slot) {
      if (!flight) wear(next.mood);
      return;
    }
    const from = el.isConnected ? el.getBoundingClientRect() : left;
    flight?.cancel();
    flight = left = null;
    el.classList.remove("flying");
    next.slot.append(el);
    if (!from || isCalm.matches || document.hidden) return wear(next.mood);
    wear("look");
    fly(from, el.getBoundingClientRect(), settle);
  }

  function lift() {
    left = el.isConnected ? el.getBoundingClientRect() : null;
    flight?.cancel();
    flight = null;
    el.remove();
  }

  function cheer(id) {
    glad = { id, until: Date.now() + GLAD_MS };
    setTimeout(settle, GLAD_MS + 50);
    settle();
  }

  document.addEventListener("come", ({ detail: { id, mood: call } }) => {
    if (call === "glad") return cheer(id);
    if (calls.get(id) === (call ?? undefined)) return;
    calls.delete(id);
    if (call) calls.set(id, call);
    settle();
  });
  addEventListener("pointermove", ({ clientX, clientY, pointerType }) => {
    const isAsleep = mood === "sleep";
    awakeUntil = Date.now() + AWAKE_MS;
    if (isAsleep) settle();
    if (pointerType !== "mouse" || isCalm.matches) return;
    clearTimeout(rest);
    rest = setTimeout(lookAway, REST_MS);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => lookAt(clientX, clientY));
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", lookAway);
  setInterval(settle, 5_000);

  return {
    leave() {
      seat = null;
      lift();
    },
    place(next) {
      ({ ids, nest, jobsAt, isOff } = next);
      settle();
    },
    sit(slot) {
      seat = slot;
      settle();
    },
    hear(now) {
      const working = new Set(jobs.filter((job) => job.state === "working").map((job) => job.id));
      const isDone = now.some((job) => working.has(job.id) && (job.state === "done" || job.state === "ship"));
      jobs = now;
      if (isDone && jobsAt) cheer(jobsAt);
      else settle();
    },
  };
}
