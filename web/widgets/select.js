const TWICE_MS = 800;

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
    if (target.inputMode !== "decimal" && Date.now() - pressedAt > TWICE_MS) fresh = null;
    else setTimeout(() => target.select());
  });
  root.addEventListener("input", () => { fresh = null; });
  return all;
}
