import type { FromFrame } from "../../lib/web/frame-talk.ts";

const SWALLOWED = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "submit", "keydown", "keyup", "keypress"] as const;
const KEEPS_SCROLLING = new Set<string>(["touchstart", "touchend"]);
const STILL_PX = 10;
const UP = 4;
const CLASSES = 2;
const SHORT = /^[\w-]{1,40}$/;

const partOf = (el: Element): string => {
  const same = [...(el.parentElement?.children ?? [])].filter((e) => e.localName === el.localName);
  const name = SHORT.test(el.id) ? `#${el.id}` : [...el.classList].filter((c) => SHORT.test(c)).slice(0, CLASSES).map((c) => `.${c}`).join("");
  return `${el.localName}${name}${same.length > 1 ? `:nth-of-type(${same.indexOf(el) + 1})` : ""}`;
};

function placeOf(el: Element): string {
  const parts: string[] = [];
  const widget = el.closest(".w");
  for (let at: Element | null = el; at && at !== widget && at !== document.body && at !== document.documentElement && parts.length < UP; at = at.parentElement) parts.unshift(partOf(at));
  const name = [...(widget?.classList ?? [])].find((c) => c.startsWith("w-") && SHORT.test(c));
  return [...(widget ? [name ? `${widget.localName}.${name}` : partOf(widget)] : []), ...parts].join(" > ");
}

const wordsOf = (el: Element): string => (el instanceof HTMLElement && el.innerText.trim()) || el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || el.textContent?.trim() || "";

export function createPointing(post: (message: FromFrame) => void): (isOn: boolean) => void {
  const box = document.createElement("twin-point");
  const cursor = document.createElement("style");
  cursor.textContent = "*{cursor:crosshair!important}";
  let isOn = false;
  let outlined: Element | null = null;
  let downAt: { x: number; y: number } | null = null;

  const draw = () => {
    const { left, top, width, height } = outlined?.getBoundingClientRect() ?? new DOMRect();
    box.style.cssText = `all:initial!important;position:fixed!important;z-index:2147483647!important;pointer-events:none!important;box-sizing:border-box!important;display:${outlined ? "block" : "none"}!important;left:${left - 3}px!important;top:${top - 3}px!important;width:${width + 6}px!important;height:${height + 6}px!important;border:2px solid #4fb3ff!important;border-radius:8px!important;background:rgb(79 179 255 / .14)!important;box-shadow:0 0 0 2px rgb(0 0 0 / .55)!important`;
  };
  const outline = (el: Element | null) => {
    outlined = el;
    draw();
  };
  const under = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY);

  addEventListener(
    "pointermove",
    (e: Event) => {
      if (!isOn || !(e instanceof PointerEvent)) return;
      e.stopImmediatePropagation();
      if (e.pointerType !== "touch") outline(under(e));
    },
    true,
  );
  const pick = (el: Element) => {
    const place = placeOf(el);
    post({ twin: "picked", words: place ? wordsOf(el).slice(0, 1_000) : "", place });
  };
  const act = (e: Event) => {
    if (e instanceof KeyboardEvent && e.type === "keydown") {
      const el = document.activeElement;
      if (e.key === "Escape") post({ twin: "unpointed" });
      else if ((e.key === "Enter" || e.key === " ") && el && el !== document.body) pick(el);
    }
    if (!(e instanceof PointerEvent)) return;
    if (e.type === "pointerdown") downAt = { x: e.clientX, y: e.clientY };
    if (e.type !== "pointerup" || !downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > STILL_PX) return;
    const el = under(e);
    if (!el) return;
    if (e.pointerType === "touch" && el !== outlined) return outline(el);
    pick(el);
  };
  for (const type of SWALLOWED)
    addEventListener(
      type,
      (e) => {
        if (!isOn) return;
        e.stopImmediatePropagation();
        if (!KEEPS_SCROLLING.has(type) && !(e instanceof KeyboardEvent && e.key === "Tab")) e.preventDefault();
        act(e);
      },
      { capture: true, passive: false },
    );
  addEventListener("focusin", () => isOn && outline(document.activeElement), true);
  addEventListener("scroll", () => isOn && draw(), { capture: true, passive: true });
  addEventListener("resize", () => isOn && draw());

  return (next) => {
    isOn = next;
    outline(null);
    if (isOn) document.documentElement.append(box, cursor);
    else for (const el of [box, cursor]) el.remove();
  };
}
