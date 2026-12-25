import { character, fill } from "./kit.js";

const AWAKE_MS = 20_000, GLAD_MS = 2_600, JOURNEY_MS = 3_000, REST_MS = 1_600, FAR_PX = 160;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const CLIP = "inset(-200% -200% var(--dip,0px) -200%)";
const DIVE = {
  ms: 430, wait: 0, clip: [["none", 0], ["none", 0.52], [CLIP, 0.52], [CLIP, 1]],
  path: [[0, "none", "ease-out"], [0.24, "scale(1.13,.83)", "cubic-bezier(.2,.7,.3,1)"], [0.52, "translateY(-34%) scale(.94,1.09)", "cubic-bezier(.6,0,.9,.55)"], [1, "translateY(130%) scale(.96,1.05)"]],
};
const RISE = {
  ms: 880, wait: 90, clip: [[CLIP, 0], [CLIP, 0.7], ["none", 0.7], ["none", 1]],
  path: [[0, "translateY(130%)", "cubic-bezier(.2,.8,.3,1)"], [0.25, "translateY(16%)", "linear"], [0.44, "translateY(16%)", "ease-in-out"], [0.54, "translateY(27%) scale(1.06,.94)", "cubic-bezier(.2,.7,.3,1)"], [0.7, "translateY(-40%) scale(.92,1.11)", "cubic-bezier(.6,0,.9,.6)"], [0.84, "scale(1.16,.8)", "ease-out"], [0.93, "scale(.97,1.05)", "ease-in-out"], [1, "none"]],
};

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
  const body = el.appendChild(document.createElement("div"));
  const calls = new Map();
  let ids = [], isHidden = false, nest = null, stage = null, jobsAt = null, jobs = [];
  let glad = null, mood = null, move = null, awakeUntil = Date.now() + AWAKE_MS, frame = 0, rest = 0;

  const wear = (next) => {
    if (mood === next) return;
    mood = next;
    fill(body, character(next === "sleep" ? "done" : next === "glad" ? "look" : next));
    if (next === "glad") {
      glad.until = Date.now() + GLAD_MS;
      setTimeout(settle, GLAD_MS + 50);
    }
    el.classList.toggle("glad", next === "glad");
    el.classList.toggle("asleep", next === "sleep");
  };

  function wanted() {
    const caller = [...calls].findLast(([id, call]) => call === "ask" && ids.includes(id))?.[0];
    const home = nest ?? ids.find((id) => rootOf(id) === el.parentElement) ?? stage;
    if (caller) return { slot: rootOf(caller), mood: "ask" };
    if (jobs.some((job) => job.needs)) return { slot: rootOf(jobsAt ?? home), mood: "ask" };
    if (glad && glad.until > Date.now() && ids.includes(glad.id)) return { slot: rootOf(glad.id), mood: "glad" };
    const looker = [...calls].findLast(([id, call]) => call === "look" && ids.includes(id))?.[0];
    const isBusy = looker !== undefined || jobs.some((job) => job.state === "working") || awakeUntil > Date.now();
    return { slot: rootOf(looker ?? home), mood: isBusy ? "look" : "sleep" };
  }

  function play({ ms, wait, clip, path }, then) {
    const timing = { duration: ms, delay: wait, fill: "both" };
    move = [
      el.animate(clip.map(([clipPath, offset]) => ({ clipPath, offset })), timing),
      body.animate(path.map(([offset, transform, easing = "linear"]) => ({ offset, transform, easing })), timing),
    ];
    move[1].onfinish = () => {
      stop();
      then();
    };
  }
  function stop() {
    move?.forEach((animation) => animation.cancel());
    move = null;
  }

  function rise() {
    if (!ids.length || isHidden) return lift();
    wanted().slot.append(el);
    wear("look");
    play(RISE, settle);
  }

  function settle() {
    if (!ids.length) return lift();
    if (move) return;
    const isStill = isCalm.matches || document.hidden;
    if (isHidden) return el.isConnected && !isStill ? play(DIVE, lift) : lift();
    const next = wanted();
    if (el.parentElement === next.slot) return wear(next.mood);
    if (isStill) {
      next.slot.append(el);
      return wear(next.mood);
    }
    if (el.isConnected) play(DIVE, rise);
    else rise();
  }

  function lift() {
    stop();
    el.remove();
  }

  function cheer(id) {
    glad = { id, until: Date.now() + GLAD_MS + JOURNEY_MS };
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
    hide(next) {
      isHidden = next;
      settle();
    },
    place(next) {
      ({ ids, nest, stage, jobsAt } = next);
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
