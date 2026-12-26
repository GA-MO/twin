export const partsOf = (version) => (String(version).match(/\d+(\.\d+)*/)?.[0] ?? "0").split(".").map(Number);
export function compare(a, b) {
  const [x, y] = [partsOf(a), partsOf(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export const NO_FIX = "none yet";
export function updateFor(version, { since, fixed }) {
  if (since && compare(version, since) < 0) return null;
  if (!fixed.length) return NO_FIX;
  const fixes = [...fixed].sort(compare);
  const [major, minor = 0] = partsOf(version);
  const line = fixes.find((f) => partsOf(f)[0] === major && (partsOf(f)[1] ?? 0) === minor);
  if (line) return compare(version, line) < 0 ? line : null;
  const own = fixes.filter((f) => partsOf(f)[0] === major);
  if (own.length && own.every((f) => compare(version, f) >= 0)) return null;
  return fixes.find((f) => compare(version, f) < 0) ?? null;
}

const DANGER = { critical: 0, high: 1, moderate: 2, low: 3 };
const KEPT = 40;
export function remembered(before, found, today, days) {
  const oldest = new Date(new Date(today).getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const byUrl = new Map([...before, ...found].map((item) => [item.url, item]));
  return [...byUrl.values()].filter((item) => item.date >= oldest).sort((a, b) => b.date.localeCompare(a.date)).slice(0, KEPT);
}

const worst = (holes) => [...holes].sort((a, b) => DANGER[a.danger] - DANGER[b.danger])[0];

export function touched(holes, installed) {
  return [...Map.groupBy(holes, (h) => h.package)]
    .map(([name, all]) => {
      const hits = installed.filter((i) => i.package === name).flatMap((i) => {
        const open = all.flatMap((h) => { const to = updateFor(i.version, h); return to ? [{ ...h, to }] : []; });
        return open.length ? [{ project: i.project, version: i.version, to: open.map((h) => h.to).filter((to) => to !== NO_FIX).sort(compare).at(-1) ?? NO_FIX, open }] : [];
      });
      const real = hits.length ? all.filter((h) => hits.some((x) => x.open.some((o) => o.url === h.url))) : all;
      return { package: name, holes: real, first: worst(real), hits };
    })
    .sort((a, b) => (b.hits.length > 0) - (a.hits.length > 0) || DANGER[a.first.danger] - DANGER[b.first.danger]);
}

export const behind = (releases, installed) =>
  releases
    .map((r) => ({ ...r, hits: installed.filter((i) => i.package === r.package && compare(i.version, r.version) < 0) }))
    .sort((a, b) => (b.hits.length > 0) - (a.hits.length > 0) || b.breaks - a.breaks);
