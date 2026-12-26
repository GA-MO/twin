import { character, fill } from "./kit.js";

const AWAKE_MS = 20_000, GLAD_MS = 2_600, JOURNEY_MS = 3_000, REST_MS = 1_600, FAR_PX = 160;
const JOBS = Symbol("jobs");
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

const EDGE = 16, TALL = 53, WIDE = 62, LOW = 44, APART = 2, CHEVRON = 18;
const pen = document.createElement("canvas").getContext("2d");
const crosses = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function makeRoom(el, slot) {
  const seat = slot?.getBoundingClientRect(), scale = seat ? seat.width / slot.offsetWidth : 1, names = [...document.querySelectorAll(".w>.tw-name,#grid>.group>.heading>h2")];
  const over = names.flatMap((name) => {
    const box = name.getBoundingClientRect(), isTitle = name.matches("h2");
    const isUnder = seat && name.parentElement !== slot && crosses(box, { left: seat.right - (EDGE + WIDE) * scale, right: seat.right - EDGE * scale, top: seat.top - TALL * scale, bottom: seat.top });
    return isUnder ? [{ name, box, isTitle }] : [];
  });
  const isLow = over.some((o) => !o.isTitle);
  el.classList.toggle("tw-low", isLow);
  const gives = new Map(over.flatMap(({ name, box, isTitle }) => {
    pen.font = getComputedStyle(name).font;
    const from = seat.right - (EDGE + (isLow ? LOW : WIDE) + APART) * scale, to = seat.right - (EDGE - APART) * scale;
    const width = Math.min(box.width, (pen.measureText(name.textContent).width + (isTitle ? 0 : CHEVRON)) * scale), left = isTitle ? box.left : box.left + (box.width - width) / 2;
    if (left >= to || left + width <= from) return [];
    const isRight = (from + to) / 2 > box.left + box.width / 2 || isTitle;
    return [[name, isRight ? ["--give-end", box.right - from] : ["--give-start", to - box.left]]];
  }));
  for (const name of names) for (const side of ["--give-start", "--give-end"]) {
    const [asked, px] = gives.get(name) ?? [];
    if (asked === side) name.style.setProperty(side, `${Math.round(px / scale)}px`);
    else name.style.removeProperty(side);
  }
}

export function createPet({ rootOf }) {
  const el = document.createElement("div");
  el.className = "companion";
  const body = el.appendChild(document.createElement("div"));
  const calls = new Map();
  let ids = [], isHidden = false, nest = null, jobsAt = null, jobs = [];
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

  function call(id, asked) {
    if (calls.get(id) === asked) return;
    calls.delete(id);
    if (asked) calls.set(id, asked);
  }
  const callerOf = (mood) => [...calls].map(([id, asked]) => (asked === mood ? (id === JOBS ? jobsAt : id) : null)).findLast((id) => ids.includes(id));

  function wanted() {
    const asker = callerOf("ask");
    if (asker) return { slot: rootOf(asker), mood: "ask" };
    if (glad && glad.until > Date.now() && ids.includes(glad.id)) return { slot: rootOf(glad.id), mood: "glad" };
    const looker = callerOf("look");
    if (looker) return { slot: rootOf(looker), mood: "look" };
    if (!nest) return null;
    return { slot: rootOf(nest), mood: jobs.some((job) => job.state === "working") || awakeUntil > Date.now() ? "look" : "sleep" };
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

  const seat = () => (isHidden ? null : wanted());

  function rise() {
    const next = seat();
    if (!next) return lift();
    next.slot.append(el);
    makeRoom(el, next.slot);
    wear("look");
    play(RISE, settle);
  }

  function settle() {
    if (!ids.length) return lift();
    if (move) return;
    const next = seat(), isStill = isCalm.matches || document.hidden;
    if (next && el.parentElement === next.slot) {
      makeRoom(el, next.slot);
      return wear(next.mood);
    }
    if (el.isConnected && !isStill) return play(DIVE, rise);
    if (!next) return lift();
    if (!isStill) return rise();
    next.slot.append(el);
    makeRoom(el, next.slot);
    wear(next.mood);
  }

  function lift() {
    stop();
    el.remove();
    makeRoom(el, null);
  }

  function cheer(id) {
    glad = { id, until: Date.now() + GLAD_MS + JOURNEY_MS };
    settle();
  }

  document.addEventListener("come", ({ detail: { id, mood: asked } }) => {
    if (asked === "glad") return cheer(id);
    call(id, asked);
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
  addEventListener("resize", () => el.isConnected && makeRoom(el, el.parentElement));
  setInterval(settle, 5_000);

  return {
    hide(next) {
      isHidden = next;
      settle();
    },
    place(next) {
      ({ ids, nest, jobsAt } = next);
      settle();
    },
    hear(now) {
      const working = new Set(jobs.filter((job) => job.state === "working").map((job) => job.id));
      const isDone = now.some((job) => working.has(job.id) && (job.state === "done" || job.state === "ship"));
      const waiting = new Set(jobs.filter((job) => job.needs).map((job) => job.id)), needy = now.filter((job) => job.needs);
      if (needy.some((job) => !waiting.has(job.id))) calls.delete(JOBS);
      call(JOBS, needy.length ? "ask" : null);
      jobs = now;
      if (isDone && jobsAt) cheer(jobsAt);
      else settle();
    },
  };
}
