import { fill, html } from "./kit.js";

const SAID_MS = 3_600, LETTER_MS = 75, FAILED_MS = 12_000, PULL_PX = 6, DROP_MS = 300;
const isTouch = matchMedia("(hover:none)"), isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const icon = (path) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const GROUP = icon(html`<rect x="4" y="4" width="16" height="16" rx="4.500"/><path d="M12 8.500v7M8.500 12h7"/>`), CANCEL = icon(html`<path d="M7 7l10 10M17 7L7 17"/>`), DONE = icon(html`<path d="M5.500 12.500l4.500 4.500 8.500-10"/>`);

export function createDock({ widgetOf, pull, press }) {
  const el = document.createElement("aside"), minis = new Map();
  el.className = "dock";
  el.setAttribute("aria-label", "Arrange the page");
  fill(el, html`<p role="status"></p><div class="tray"><button data-group>${GROUP}<span>New group</span></button><div class="off" role="group" aria-label="Off the page"><p class="hint"><span>${isTouch.matches ? "Hold to move." : "Drag to move."}</span> <span>Drop here to take off.</span></p></div><button data-undo>${CANCEL}<span>Cancel</span></button><button class="yes" data-done>${DONE}<span>Done</span></button></div>`);
  const [said, tray, track, hint] = ["[role=status]", ".tray", ".off", ".hint"].map((pick) => el.querySelector(pick));
  let saying = 0, pressed = null, isPulled = false;

  function miniOf(id) {
    if (minis.has(id)) return minis.get(id);
    const { size, title } = widgetOf(id), mini = document.createElement("div");
    mini.className = `mini ${size}`;
    mini.dataset.mini = id;
    fill(mini, html`<button data-back="${id}" aria-label="Put ${title || id} back" title="${title || id}"></button>`);
    minis.set(id, mini);
    track.append(mini);
    return mini;
  }
  const tellHint = () => { hint.hidden = [...minis.values()].some((mini) => !mini.hidden); };

  el.addEventListener("click", ({ target, detail }) => {
    if (isPulled && detail > 0) return;
    const id = target.closest("[data-back]")?.dataset.back;
    if (id) press(id, detail === 0);
  });
  el.addEventListener("pointerdown", (e) => {
    isPulled = false;
    const id = e.button === 0 ? e.target.closest("[data-back]")?.dataset.back : null;
    pressed = id ? { id, x: e.clientX, y: e.clientY, pointer: e.pointerId } : null;
  });
  addEventListener("pointermove", (e) => {
    if (pressed?.pointer !== e.pointerId) return;
    const { id, x, y } = pressed, across = Math.abs(e.clientX - x), along = Math.abs(e.clientY - y);
    if (Math.hypot(across, along) < PULL_PX) return;
    pressed = null;
    if (!e.buttons || (e.pointerType === "touch" && across > along)) return;
    isPulled = true;
    pull(id, { x: e.clientX, y: e.clientY, pointer: e.pointerId });
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { pressed = null; });

  return {
    el,
    open() {
      clearTimeout(saying);
      el.classList.remove("alone", "speaks");
      document.body.append(el);
    },
    close() {
      pressed = null;
      for (const id of minis.keys()) widgetOf(id).root.inert = false;
      minis.forEach((mini) => mini.remove());
      minis.clear();
      clearTimeout(saying);
      said.textContent = "";
      el.classList.remove("speaks");
      el.remove();
    },
    show(ids, dropped = null) {
      for (const [id, mini] of minis) {
        if (ids.includes(id)) continue;
        mini.remove();
        minis.delete(id);
      }
      for (const id of ids) {
        const mini = miniOf(id), { root, front } = widgetOf(id);
        mini.hidden = false;
        mini.classList.remove("hole");
        mini.classList.toggle("plain", front.matches(".wait,.sorry"));
        if (root.parentElement === mini) continue;
        root.inert = true;
        mini.prepend(root);
        mini.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (isCalm.matches) continue;
        const to = mini.getBoundingClientRect(), from = dropped?.id === id ? dropped.rect : null;
        const start = from ? `translate(${from.left + from.width / 2 - to.left - to.width / 2}px,${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})` : "scale(.6)";
        mini.animate([{ transform: start, opacity: from ? 1 : 0 }, { transform: "none", opacity: 1 }], { duration: DROP_MS, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
      tellHint();
    },
    hole(id, isOpen) {
      const mini = miniOf(id);
      mini.hidden = !isOpen;
      mini.classList.add("hole");
      if (isOpen) mini.scrollIntoView({ block: "nearest", inline: "nearest" });
      tellHint();
    },
    top: () => (el.isConnected ? tray.getBoundingClientRect().top : innerHeight),
    has(x, y) {
      const { left, right, top } = tray.getBoundingClientRect();
      return x >= left && x <= right && y >= top;
    },
    say(words) {
      const isAlone = !el.isConnected || el.classList.contains("alone");
      el.classList.toggle("alone", isAlone);
      if (isAlone) document.body.append(el);
      said.textContent = words;
      el.classList.add("speaks");
      clearTimeout(saying);
      saying = setTimeout(() => {
        el.classList.remove("speaks");
        if (isAlone) el.remove();
      }, isAlone ? FAILED_MS : Math.max(SAID_MS, words.length * LETTER_MS));
    },
  };
}
