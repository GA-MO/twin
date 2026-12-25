import { groupsOf, headingOver, headingText, isHeading, moved, movedGroup } from "./order.js";

const HOLD_MS = 180, STILL_PX = 8, STEP_PX = 14, SLIDE_MS = 260, EDGE_PX = 70, SCROLL_PX = 14;
const KEYS = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");

export function createArranging({ grid, idsNow, rootOf, areaOf, titleOf, say, change }) {
  let isOn = false, held = null, waiting = null, slots = new Map(), lowest = 0;

  const rectOf = (id) => rootOf(id).getBoundingClientRect();
  const measure = () => {
    slots = new Map(idsNow().map((id) => {
      const { left, top, width, height } = areaOf(id).getBoundingClientRect();
      return [id, { left: left + scrollX, top: top + scrollY, width, height }];
    }));
    lowest = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  };
  const widgetsNow = () => idsNow().filter((id) => !isHeading(id));
  const firstPlace = () => (isHeading(idsNow()[0]) ? 1 : 0);
  const scaleOf = (el) => el.getBoundingClientRect().width / el.offsetWidth;

  function reorder(ids) {
    const before = new Map(idsNow().map((id) => [id, rectOf(id)]));
    for (const id of idsNow()) rootOf(id).getAnimations().forEach((a) => a.id === "slide" && a.cancel());
    if (held) held.el.style.translate = "";
    const focused = document.activeElement;
    change(ids);
    if (held && !held.el.hasPointerCapture(held.pointer)) capture(held.el, held.pointer);
    if (focused !== document.activeElement && grid.contains(focused)) focused.focus({ preventScroll: true });
    measure();
    for (const id of ids) {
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

  function follow() {
    const slot = slots.get(held.id);
    held.el.style.translate = `${(held.x + scrollX - held.dx - slot.left) / held.scale}px ${(held.y + scrollY - held.dy - slot.top) / held.scale}px`;
  }

  function seek() {
    const x = held.x + scrollX, y = held.y + scrollY;
    if (Math.hypot(x - held.lastX, y - held.lastY) < STEP_PX) return;
    const over = [...slots].find(([, s]) => x >= s.left && x <= s.left + s.width && y >= s.top && y <= s.top + s.height)?.[0];
    if (!over || over === held.id || over === headingOver(idsNow(), held.id)) return;
    const ids = idsNow(), at = ids.indexOf(over);
    const isEmpty = isHeading(over) && !groupsOf(ids).find((g) => g.heading === over).ids.length;
    const to = isEmpty && ids.indexOf(held.id) > at ? at + 1 : at;
    if (to < firstPlace()) return;
    held.lastX = x;
    held.lastY = y;
    reorder(moved(ids, held.id, to));
  }

  function roll() {
    if (!held) return;
    const by = held.y < EDGE_PX ? -SCROLL_PX : held.y > innerHeight - EDGE_PX ? SCROLL_PX : 0;
    const to = Math.min(lowest, Math.max(0, scrollY + by));
    if (by && to !== scrollY) {
      scrollTo(scrollX, to);
      follow();
      seek();
    }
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

  function pickUp({ id, el, x, y, pointer }) {
    waiting = null;
    if (!el.isConnected || !capture(el, pointer)) return;
    measure();
    const slot = slots.get(id);
    held = { id, el, pointer, x, y, dx: x + scrollX - slot.left, dy: y + scrollY - slot.top, lastX: x + scrollX, lastY: y + scrollY, scale: scaleOf(el), frame: 0 };
    el.classList.add("held");
    held.frame = requestAnimationFrame(roll);
  }

  function letGo() {
    if (waiting) clearTimeout(waiting.timer);
    waiting = null;
    if (!held) return;
    const { el, frame } = held;
    cancelAnimationFrame(frame);
    const from = el.style.translate;
    el.style.translate = "";
    el.classList.remove("held");
    held = null;
    label();
    if (from && !isCalm.matches) el.animate([{ translate: from }, { translate: "0 0" }], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)", id: "slide" });
  }

  const idAt = (e) => (e.target.closest(".take") ? undefined : widgetsNow().find((id) => rootOf(id).contains(e.target)));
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
    seek();
  });
  addEventListener("touchmove", (e) => held && e.cancelable && e.preventDefault(), { passive: false });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => (held ?? waiting)?.pointer === e.pointerId && letGo());
  grid.addEventListener("contextmenu", (e) => isOn && !e.target.closest("input") && e.preventDefault());
  grid.addEventListener("keydown", (e) => {
    const id = isOn && !held ? idAt(e) : null;
    if (!id || !KEYS[e.key]) return;
    e.preventDefault();
    const ids = idsNow(), to = ids.indexOf(id) + KEYS[e.key];
    if (to < firstPlace() || to >= ids.length) return;
    reorder(moved(ids, id, to));
    label();
    say(place(id));
    rootOf(id).scrollIntoView({ block: "nearest" });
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
    for (const part of el.querySelectorAll(".front, .name")) part.inert = isOn;
    if (isOn) el.tabIndex = 0;
    else el.removeAttribute("tabindex");
    el.setAttribute("aria-label", isOn ? place(id) : titleOf(id));
    if (isOn) el.setAttribute("aria-description", "Arrow keys move it");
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
    label,
  };
}
