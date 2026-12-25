const only = (ids, those) => ids.filter((id) => those.includes(id));

export function ordered(layout, saved) {
  if (!Array.isArray(saved?.base) || !Array.isArray(saved.order)) return layout;
  if (only(layout, saved.base).join() !== only(saved.base, layout).join()) return layout;
  const isSameLength = layout.length === saved.base.length;
  const heir = (id) => (isSameLength && !layout.includes(id) && !saved.base.includes(layout[saved.base.indexOf(id)]) ? layout[saved.base.indexOf(id)] : id);
  const order = saved.order.map(heir);
  const now = [...new Set(only(order, layout))];
  layout.forEach((id, i) => {
    if (now.includes(id)) return;
    const isNewAtTheEnd = layout.slice(i).every((later) => !order.includes(later));
    now.splice(isNewAtTheEnd ? now.length : i === 0 ? 0 : now.indexOf(layout[i - 1]) + 1, 0, id);
  });
  return now;
}

export function moved(ids, id, to) {
  const rest = ids.filter((other) => other !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}
