const HEADING = "# ";
export const isHeading = (id) => id.startsWith(HEADING);
export const headingText = (id) => id.slice(HEADING.length);

export function groupsOf(ids) {
  const groups = [{ heading: null, ids: [] }];
  for (const id of ids) {
    if (isHeading(id)) groups.push({ heading: id, ids: [] });
    else groups.at(-1).ids.push(id);
  }
  return groups.filter((g) => g.heading !== null || g.ids.length > 0);
}
export const flat = (groups) => groups.flatMap((g) => (g.heading === null ? g.ids : [g.heading, ...g.ids]));
export const headingOver = (ids, id) => ids.slice(0, ids.indexOf(id)).findLast(isHeading) ?? null;

const only = (ids, those) => ids.filter((id) => those.includes(id));

function endOfGroup(ids, heading) {
  const from = heading === null ? 0 : ids.indexOf(heading) + 1;
  const next = ids.findIndex((id, i) => i >= from && isHeading(id));
  return next < 0 ? ids.length : next;
}

export function ordered(layout, saved) {
  if (!Array.isArray(saved?.base) || !Array.isArray(saved.order)) return layout;
  if (only(layout, saved.base).join() !== only(saved.base, layout).join()) return layout;
  const isSameLength = layout.length === saved.base.length;
  const heir = (id) => {
    const next = isSameLength && !layout.includes(id) ? layout[saved.base.indexOf(id)] : undefined;
    return next !== undefined && !saved.base.includes(next) && isHeading(next) === isHeading(id) ? next : id;
  };
  const headingNow = (id) => {
    const heading = headingOver(saved.base, id);
    return heading === null ? null : heir(heading);
  };
  if (only(layout, saved.base).some((id) => !isHeading(id) && headingOver(layout, id) !== headingNow(id))) return layout;
  const order = saved.order.filter((id) => typeof id === "string").map(heir);
  const now = [...new Set(only(order, layout))];
  layout.forEach((id, i) => {
    if (now.includes(id)) return;
    const isNewAtTheEnd = layout.slice(i).every((later) => !order.includes(later));
    const last = isHeading(id) ? now.length : endOfGroup(now, headingOver(layout, id));
    now.splice(isNewAtTheEnd ? last : i === 0 ? 0 : now.indexOf(layout[i - 1]) + 1, 0, id);
  });
  return now;
}

export function woven(whole, shown) {
  const now = [...shown];
  whole.forEach((id, i) => {
    if (!now.includes(id)) now.splice(i === 0 ? 0 : now.indexOf(whole[i - 1]) + 1, 0, id);
  });
  return now;
}

export function moved(ids, id, to) {
  const rest = ids.filter((other) => other !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}

export function movedGroup(ids, heading, by) {
  const groups = groupsOf(ids);
  const from = groups.findIndex((g) => g.heading === heading), other = groups[from + by];
  if (!other || other.heading === null) return ids;
  return flat(groups.with(from + by, groups[from]).with(from, other));
}
