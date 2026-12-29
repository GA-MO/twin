const HEADING = "# ";
export const isHeading = (id) => id.startsWith(HEADING);
export const headingText = (id) => id.slice(HEADING.length);
export const headingFrom = (words) => {
  const name = [...words.replace(/\s+/g, " ").trim()].slice(0, 40).join("").trim();
  return name && HEADING + name;
};

export function groupsOf(ids) {
  const groups = [{ heading: null, ids: [] }];
  for (const id of ids) {
    if (isHeading(id)) groups.push({ heading: id, ids: [] });
    else groups.at(-1).ids.push(id);
  }
  return groups.filter((g) => g.heading !== null || g.ids.length > 0);
}

export function rowsOf(boxes, columns) {
  const taken = new Set();
  let rows = 0;
  for (const [wide, high] of boxes) {
    const cellsAt = (at) => Array.from({ length: wide * high }, (_, i) => at + (i % wide) + Math.floor(i / wide) * columns);
    let at = 0;
    while ((at % columns) + wide > columns || cellsAt(at).some((cell) => taken.has(cell))) at++;
    for (const cell of cellsAt(at)) taken.add(cell);
    rows = Math.max(rows, Math.floor(at / columns) + high);
  }
  return rows;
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
  if (!Array.isArray(saved?.base) || !Array.isArray(saved.order) || saved.base.some((id) => typeof id !== "string")) return layout;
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
  const inBase = saved.base.map(heir), nameNow = new Map();
  const claimed = saved.order.flatMap((id) => saved.renamed?.[id] ?? []);
  const order = saved.order.filter((id) => typeof id === "string").flatMap((id) => {
    const made = isHeading(id) ? (saved.renamed?.[id] ?? id) : id;
    if (isHeading(id) && (!saved.base.includes(made) || (made === id && claimed.includes(id)))) return [id];
    const next = heir(made);
    if (!layout.includes(next)) return [];
    const name = next === made ? id : next;
    nameNow.set(next, name);
    return [name];
  });
  const now = [...new Set(order)];
  const called = layout.map((id) => nameNow.get(id) ?? id);
  const placeOf = (id, earlier, heading, isLast) => {
    const before = earlier.filter((other) => now.includes(other)), last = before.at(-1);
    const groupOf = (other) => (isHeading(other) ? other : headingOver(now, other));
    if (isHeading(id) && isLast) return now.length;
    if (isHeading(id)) return last === undefined ? 0 : endOfGroup(now, groupOf(last));
    if (heading !== null && !now.includes(heading)) return isLast ? now.length : now.indexOf(last) + 1;
    const mate = isLast ? undefined : before.findLast((other) => groupOf(other) === heading);
    if (mate !== undefined) return now.indexOf(mate) + 1;
    if (heading === null && now.length > 0 && isHeading(now[0])) return now.length;
    return heading === null && !isLast ? 0 : endOfGroup(now, heading);
  };
  called.forEach((id, i) => {
    if (now.includes(id) || (isHeading(id) && inBase.includes(id))) return;
    const isNewAtTheEnd = called.slice(i).every((later) => !order.includes(later));
    now.splice(placeOf(id, called.slice(0, i), headingOver(called, id), isNewAtTheEnd), 0, id);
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

export function renamedNow(renamed, ids, layout) {
  return Object.fromEntries(Object.entries(renamed ?? {}).filter(([now, made]) => now !== made && ids.includes(now) && layout.includes(made)));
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
