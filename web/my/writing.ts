const LOOK_MS = 400;
const LEFT_MS = 10 * 60_000;
const PRESSED = ["checkbox", "radio", "range", "color", "button", "submit", "reset", "file"];

type Field = HTMLInputElement | HTMLTextAreaElement;
const isField = (el: EventTarget | null): el is Field => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !PRESSED.includes(el.type));
const isUnsaved = (el: Field) => el.isConnected && el.checkVisibility() && el.value !== "" && el.value !== el.defaultValue;

export function watchWriting(tell: (isOn: boolean) => void) {
  const fields = new Set<Field>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let last = 0;
  const look = () => {
    for (const el of fields) if (!isUnsaved(el)) fields.delete(el);
    if (fields.size && Date.now() - last < LEFT_MS) return;
    clearInterval(timer ?? undefined);
    timer = null;
    fields.clear();
    tell(false);
  };
  addEventListener(
    "input",
    ({ target }) => {
      if (!isField(target) || !isUnsaved(target)) return;
      fields.add(target);
      last = Date.now();
      if (timer) return;
      timer = setInterval(look, LOOK_MS);
      tell(true);
    },
    true,
  );
}
