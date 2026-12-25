
export const page = { data: null, kept: {}, redraw() {} };

export async function save(key, value) {
  page.kept[key] = value;
  page.redraw();
  const saved = value === null ? await twin.store.remove(key) : await twin.store.set(key, value);
  if (saved.state !== "failed") return null;
  if (page.kept[key] === value) page.kept[key] = (await twin.store.get(key)) ?? null;
  page.redraw();
  return saved.why;
}

export function broke(w, e) {
  console.error(w.id, e);
  w.drawn = null;
  w.front.classList.remove("wait");
  w.front.classList.add("sorry");
  w.front.innerHTML = `<div class="in col"><h3></h3><p class="sub mt clip3"></p></div>`;
  w.front.querySelector("h3").textContent = w.title;
  w.front.querySelector("p").textContent = document.querySelectorAll("#grid .w").length > 1 ? "This widget broke. The others still work." : "This widget broke.";
  w.front.dataset.broke = `${w.title}: ${e instanceof Error ? e.message : e}`;
}
