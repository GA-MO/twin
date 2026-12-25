import type { FromFrame, Picked } from "../../lib/web/frame-talk.ts";

const SWALLOWED = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "submit", "keydown", "keyup", "keypress"] as const;
const KEEPS_SCROLLING = new Set<string>(["touchstart", "touchend"]);
const STILL_PX = 10;
const LOOKED_AT = 1_000;
const CARD = ".w,.tw-turn,.tw-box,.in";
const KINDS = [["svg,img,canvas,video", "picture"], ["button,[role=button]", "button"], ["a", "link"], ["input,textarea,select", "field"]] as const;

const wordsOf = (el: Element): string => ((el instanceof HTMLElement && el.innerText.trim()) || el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || el.textContent?.trim() || "").slice(0, 1_000);
const isUnder = (el: Element) => el.closest(".tw-name") !== null;
const kindOf = (el: Element): Picked["kind"] => KINDS.find(([pick]) => el.matches(pick))?.[1] ?? "part";

function pickedOf(at: Element): Picked {
  const el = at.closest("svg") ?? at, widget = el.closest(".w"), scope = widget ?? document.body;
  const name = [...(widget?.classList ?? [])].find((c) => c.startsWith("w-"))?.slice(2) ?? "", title = widget?.getAttribute("aria-label") ?? "";
  const isTitleShared = [...document.querySelectorAll(".w")].filter((w) => w.getAttribute("aria-label") === title).length > 1;
  const whole: Picked = { kind: "all", words: "", near: "", nth: 1, of: 1, widget: name, title: isTitleShared ? "" : title };
  if (el === scope || el === document.documentElement || (widget && el.matches(CARD))) return whole;
  const words = wordsOf(el), kind = words ? "words" : kindOf(el);
  const alike = [...scope.querySelectorAll(words ? el.localName : "*")].slice(0, LOOKED_AT).filter((e) => isUnder(e) === isUnder(el) && (words ? wordsOf(e) === words : !wordsOf(e) && kindOf(e) === kind));
  let near = "";
  for (let up = el.parentElement; up && up !== scope && !words && !near; up = up.parentElement) near = wordsOf(up);
  return { ...whole, kind, words, near, nth: Math.max(1, alike.indexOf(el) + 1), of: Math.max(1, alike.length) };
}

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
  const pick = (el: Element) => post({ twin: "picked", ...pickedOf(el) });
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
