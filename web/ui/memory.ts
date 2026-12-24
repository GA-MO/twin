const KEPT = { offered: () => localStorage, checked: () => localStorage, learned: () => localStorage, updatedFrom: () => sessionStorage };
type Key = keyof typeof KEPT;

export function recall(key: Key): string | null {
  try {
    return KEPT[key]().getItem(`twin-${key}`);
  } catch {
    return null;
  }
}

export function keep(key: Key, value: string | null): void {
  try {
    if (value === null) KEPT[key]().removeItem(`twin-${key}`);
    else KEPT[key]().setItem(`twin-${key}`, value);
  } catch {}
}
