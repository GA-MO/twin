import { lang } from "./character.js";

export const inLang = (en, th) => (lang === "th" ? th : en);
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

const isDraft = /\/draft-[^/]+\/$/.test(location.pathname);
export function broke(w, e) {
  console.error(w.id, e);
  if (isDraft) parent.postMessage({ twin: "unready" }, "*");
  w.drawn = null;
  w.front.classList.remove("wait");
  w.front.classList.add("sorry");
  w.front.innerHTML = `<div class="in col"><h3></h3><p class="sub mt clip3"></p></div>`;
  w.front.querySelector("h3").textContent = w.title;
  w.front.querySelector("p").textContent = isDraft ? inLang("This one is not ready yet.", "ตัวนี้ยังทำไม่เสร็จ") : document.querySelectorAll("#grid .w").length > 1 ? inLang("This widget broke. The others still work.", "ตัวนี้พัง ตัวอื่นยังใช้ได้") : inLang("This widget broke.", "ตัวนี้พัง");
  w.front.dataset.broke = `${w.title}: ${e instanceof Error ? e.message : e}`;
}
