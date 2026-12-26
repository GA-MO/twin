import { groupsOf, headingOver, headingText, isHeading, moved, movedGroup } from "./order.js";

const HOLD_MS = 180, STILL_PX = 8, STEP_PX = 14, SLIDE_MS = 260, EDGE_PX = 70, SCROLL_PX = 14, DWELL_MS = 260, CROSS_MS = 140;
const KEYS = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
const REMOVES = ["Delete", "Backspace"];
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");

export function createArranging({ grid, idsNow, rootOf, areaOf, titleOf, say, change, dock, takeOff }) {
  let isOn = false, held = null, waiting = null, slots = new Map(), lowest = 0;

  const rectOf = (id) => rootOf(id).getBoundingClientRect();
  const measure = () => {
    slots = new Map(idsNow().map((id) => {
      const { left, top, width, height } = areaOf(id).getBoundingClientRect();
      return [id, { left: left + scrollX, top: top + scrollY, width, height }];
    }));
    lowest = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  };
  const reveal = (id) => {
    const { top, height } = slots.get(id), over = top - EDGE_PX / 2, under = top + height + EDGE_PX / 2 - dock.top();
    if (scrollY > over || scrollY < under) scrollTo(scrollX, scrollY > over ? over : Math.min(over, under));
  };
  const widgetsNow = () => idsNow().filter((id) => !isHeading(id));
  const firstPlace = () => (isHeading(idsNow()[0]) ? 1 : 0);
  const scaleOf = (el) => el.getBoundingClientRect().width / el.offsetWidth;

  function slide(act) {
    const before = new Map(idsNow().map((id) => [id, rectOf(id)]));
    for (const id of idsNow()) rootOf(id).getAnimations().forEach((a) => a.id === "slide" && a.cancel());
    if (held) held.el.style.translate = "";
    const focused = document.activeElement;
    act();
    if (held && !held.el.hasPointerCapture(held.pointer)) capture(held.el, held.pointer);
    if (focused !== document.activeElement && grid.contains(focused)) focused.focus({ preventScroll: true });
    measure();
    for (const id of idsNow()) {
      if (id === held?.id || isCalm.matches) continue;
      const el = rootOf(id), was = before.get(id), now = rectOf(id), scale = scaleOf(el);
      if (!was) {
        el.animate([{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)", id: "slide" });
        continue;
      }
      const x = (was.left - now.left) / scale, y = (was.top - now.top) / scale;
      if (x || y) el.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)", id: "slide" });
    }
    if (held) follow();
  }
  const reorder = (ids) => slide(() => change(ids));

  function follow() {
    const slot = slots.get(held.id);
    held.el.style.translate = `${(held.x + scrollX - held.dx - slot.left) / held.scale}px ${(held.y + scrollY - held.dy - slot.top) / held.scale}px`;
  }

  function cross() {
    const isOver = dock.has(held.x, held.y);
    if (isOver === held.isOver) return;
    held.isOver = isOver;
    held.el.classList.toggle("leaving", isOver);
    dock.hole(held.id, isOver);
    if (isOver && idsNow().join() !== held.was.join()) reorder(held.was);
  }

  function seek(isDropped = false) {
    if (held.isOver) return;
    const x = held.x + scrollX, y = held.y + scrollY, ids = idsNow(), own = headingOver(ids, held.id);
    const over = [...slots].find(([, s]) => x >= s.left && x <= s.left + s.width && y >= s.top && y <= s.top + s.height)?.[0];
    const group = !over ? own : isHeading(over) ? over : headingOver(ids, over);
    if (group !== held.group) Object.assign(held, { group, groupAt: performance.now() });
    if (group === own ? isDropped : !isDropped && performance.now() - held.groupAt < CROSS_MS) return;
    if (!isDropped && Math.hypot(x - held.lastX, y - held.lastY) < STEP_PX) return;
    if (!over || over === held.id || over === own) return;
    const at = ids.indexOf(over);
    const isEmpty = isHeading(over) && !groupsOf(ids).find((g) => g.heading === over).ids.length;
    const to = isEmpty && ids.indexOf(held.id) > at ? at + 1 : at;
    if (to < firstPlace()) return;
    held.lastX = x;
    held.lastY = y;
    reorder(moved(ids, held.id, to));
  }

  function roll() {
    if (!held) return;
    const by = held.isOver ? 0 : held.y < EDGE_PX ? -SCROLL_PX : held.y > dock.top() - EDGE_PX ? SCROLL_PX : 0;
    if (!by) held.edgeAt = 0;
    held.edgeAt ||= by && performance.now();
    const to = Math.min(lowest, Math.max(0, scrollY + by));
    if (by && to !== scrollY && performance.now() - held.edgeAt > DWELL_MS) {
      scrollTo(scrollX, to);
      follow();
    }
    seek();
    held.frame = requestAnimationFrame(roll);
  }

  function capture(el, pointer) {
    try {
      el.setPointerCapture(pointer);
      return true;
    } catch {
      return false;
    }
  }

  function pickUp({ id, el, x, y, pointer, isPulled = false }) {
    waiting = null;
    if (!el.isConnected || !capture(el, pointer)) return;
    measure();
    const slot = slots.get(id);
    const dx = isPulled ? slot.width / 2 : x + scrollX - slot.left, dy = isPulled ? slot.height / 2 : y + scrollY - slot.top;
    const cells = el.closest(".cells"), group = headingOver(idsNow(), id);
    held = { id, el, pointer, x, y, dx, dy, lastX: x + scrollX, lastY: y + scrollY, scale: scaleOf(el), frame: 0, edgeAt: 0, isOver: isPulled, cells, group, groupAt: 0, was: idsNow() };
    if (cells) cells.style.minHeight = `${cells.offsetHeight}px`;
    el.style.setProperty("--grip", `${dx / held.scale}px ${dy / held.scale}px`);
    el.classList.add("held");
    el.classList.toggle("leaving", isPulled);
    if (isPulled) follow();
    cross();
    held.frame = requestAnimationFrame(roll);
  }

  function letGo(isDropped = false) {
    if (waiting) clearTimeout(waiting.timer);
    waiting = null;
    if (!held) return;
    if (isDropped) seek(true);
    const { el, frame, id, isOver, cells } = held;
    if (cells) slide(() => {
      cells.style.minHeight = "";
      change(idsNow());
    });
    const rect = el.querySelector(".tw-turn").getBoundingClientRect();
    cancelAnimationFrame(frame);
    const from = el.style.translate;
    el.style.translate = "";
    el.classList.remove("held", "leaving");
    held = null;
    if (isOver && isDropped) return takeOff(id, rect);
    if (isOver) dock.hole(id, false);
    label();
    if (from && !isCalm.matches) el.animate([{ translate: from }, { translate: "0 0" }], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)", id: "slide" });
  }

  const idAt = (e) => (e.target.closest(".tw-take") ? undefined : widgetsNow().find((id) => rootOf(id).contains(e.target)));
  const place = (id) => {
    const heading = headingOver(idsNow(), id), { ids } = groupsOf(idsNow()).find((g) => g.ids.includes(id));
    return `${titleOf(id) || "Widget"}, ${ids.indexOf(id) + 1} of ${ids.length}${heading === null ? "" : ` in ${headingText(heading)}`}`;
  };
  const label = () => widgetsNow().forEach((id) => rootOf(id).setAttribute("aria-label", place(id)));

  grid.addEventListener("pointerdown", (e) => {
    const id = isOn && !held && !waiting && e.button === 0 ? idAt(e) : null;
    if (!id) return;
    const press = { id, el: rootOf(id), x: e.clientX, y: e.clientY, pointer: e.pointerId };
    if (e.pointerType !== "touch") return pickUp(press);
    waiting = { ...press, timer: setTimeout(() => pickUp(press), HOLD_MS) };
  });
  addEventListener("pointermove", (e) => {
    if (waiting?.pointer === e.pointerId && Math.hypot(e.clientX - waiting.x, e.clientY - waiting.y) > STILL_PX) letGo();
    if (held?.pointer !== e.pointerId) return;
    if (!e.buttons) return letGo();
    held.x = e.clientX;
    held.y = e.clientY;
    follow();
    cross();
    seek();
  });
  addEventListener("touchmove", (e) => held && e.cancelable && e.preventDefault(), { passive: false });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => (held ?? waiting)?.pointer === e.pointerId && letGo(type === "pointerup"));
  grid.addEventListener("contextmenu", (e) => isOn && !e.target.closest("input") && e.preventDefault());
  grid.addEventListener("keydown", (e) => {
    const id = isOn && !held ? idAt(e) : null;
    if (id && REMOVES.includes(e.key)) {
      e.preventDefault();
      return takeOff(id);
    }
    if (!id || !KEYS[e.key]) return;
    e.preventDefault();
    const ids = idsNow(), to = ids.indexOf(id) + KEYS[e.key];
    if (to < firstPlace() || to >= ids.length) return;
    reorder(moved(ids, id, to));
    label();
    say(place(id));
    reveal(id);
  });

  grid.addEventListener("click", (e) => {
    const button = isOn ? e.target.closest("[data-by]") : null;
    if (!button) return;
    const { by } = button.dataset, { heading } = button.closest("[data-heading]").dataset, was = button.getBoundingClientRect().top;
    reorder(movedGroup(idsNow(), heading, Number(by)));
    label();
    scrollBy(0, button.getBoundingClientRect().top - was);
    const groups = groupsOf(idsNow()).filter((g) => g.heading !== null);
    say(`${headingText(heading)}, group ${groups.findIndex((g) => g.heading === heading) + 1} of ${groups.length}`);
  });

  const dress = (id, isOn) => {
    const el = rootOf(id);
    for (const part of el.querySelectorAll(".front, .tw-name")) part.inert = isOn;
    if (isOn) el.tabIndex = 0;
    else el.removeAttribute("tabindex");
    el.setAttribute("aria-label", isOn ? place(id) : titleOf(id));
    if (isOn) el.setAttribute("aria-description", "Arrow keys move it, Delete takes it off the page");
    else el.removeAttribute("aria-description");
  };

  return {
    turn(next) {
      letGo();
      isOn = next;
      grid.classList.toggle("arranging", isOn);
      for (const id of widgetsNow()) dress(id, isOn);
    },
    swap(ids) {
      letGo();
      for (const id of widgetsNow()) if (!ids.includes(id)) dress(id, false);
      reorder(ids);
      for (const id of widgetsNow()) dress(id, true);
    },
    pull(id, press) {
      const el = rootOf(id);
      el.getAnimations().forEach((a) => a.id === "slide" && a.cancel());
      pickUp({ id, el, ...press, isPulled: true });
    },
    reveal(id) {
      measure();
      reveal(id);
    },
    label,
  };
}
