const TWICE_MS = 800;
const isPart = ({ target, detail }) => detail < 2 && target.selectionStart !== target.selectionEnd && target.selectionEnd - target.selectionStart < target.value.length;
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
  root.addEventListener("click", (e) => {
    const { target } = e;
    if (target !== fresh || isPart(e)) return;
    pressedAt ??= Date.now();
    if (!isNumber(target) && Date.now() - pressedAt > TWICE_MS) fresh = null;
    else setTimeout(() => target.select());
  });
  root.addEventListener("input", () => { fresh = null; });
  return all;
}

export function markNumbers(root) {
  let typed = null;
  const isTyped = (field) => field === typed || (typed?.isConnected === false && field.dataset.key !== undefined && field.dataset.key === typed.dataset.key);
  root.addEventListener("input", ({ target }) => { typed = target; });
  root.addEventListener("pointerdown", ({ target }) => (target.closest("label")?.control ?? target) !== document.activeElement && (typed = null));
  root.addEventListener("click", (e) => {
    const { target } = e;
    if (isNumber(target) && !isTyped(target) && !isPart(e)) setTimeout(() => target.select());
  });
}
