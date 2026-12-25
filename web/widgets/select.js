const TWICE_MS = 800;
const isNumber = (field) => field.matches("input") && (field.type === "number" || ["decimal", "numeric"].includes(field.inputMode));

export function selectOnPress(root, isField) {
  let fresh = null, pressedAt = null;
  const all = (field) => {
    fresh = field;
    pressedAt = null;
    field.select();
    setTimeout(() => field === fresh && field.select());
  };
  root.addEventListener("focusin", ({ target }) => {
    if (isField(target)) all(target);
    else fresh = null;
  });
  root.addEventListener("click", ({ target }) => {
    if (target !== fresh) return;
    pressedAt ??= Date.now();
    if (!isNumber(target) && Date.now() - pressedAt > TWICE_MS) fresh = null;
    else setTimeout(() => target.select());
  });
  root.addEventListener("input", () => { fresh = null; });
  return all;
}

export function markNumbers(root) {
  let typed = null;
  root.addEventListener("input", ({ target }) => { typed = target; });
  root.addEventListener("pointerdown", ({ target }) => target !== document.activeElement && (typed = null));
  root.addEventListener("click", ({ target }) => {
    if (isNumber(target) && target !== typed) setTimeout(() => target.select());
  });
}
