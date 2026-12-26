const TWICE_MS = 800;
const isPart = ({ target, detail }) => detail < 2 && target.selectionStart !== target.selectionEnd && target.selectionEnd - target.selectionStart < target.value.length;
const isNumber = (field) => field.matches("input") && (field.type === "number" || ["decimal", "numeric"].includes(field.inputMode));

export function selectOnPress(root, isField) {
  let field = null, typed = null, pressedAt = null;
  const begin = (next) => { [field, typed, pressedAt] = [next, null, null]; };
  const all = (next) => {
    begin(next);
    next.select();
    setTimeout(() => field === next && !typed && next.select());
  };
  root.addEventListener("focusin", ({ target }) => (isField(target) ? all(target) : begin(null)));
  root.addEventListener("click", (e) => {
    const { target } = e;
    if (!isField(target) || target === typed || isPart(e)) return;
    if (target !== field) begin(target);
    pressedAt ??= Date.now();
    if (isNumber(target) || Date.now() - pressedAt <= TWICE_MS) setTimeout(() => target.select());
  });
  root.addEventListener("input", ({ target }) => { typed = target; });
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
