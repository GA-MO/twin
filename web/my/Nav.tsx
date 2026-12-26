import { type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { type Page, PAGES } from "../../lib/web/types.ts";
import { useMe } from "../me.ts";
import { ADD, myPath, type Place, useGo, useGoMy } from "../route.ts";
import { useIsPhone } from "../ui/wide.ts";

export const TITLES: Record<Page, string> = { live: "Live", projects: "Projects", notes: "Notes", growth: "Growth", profile: "Profile" };
const PHONE_FITS = 4;
const MORE_WIDTH = 72;
const PLUS_WIDTH = 44;
const MENU = "more";

type Item = { key: string; href: string; title: string; isHere: boolean; isPaused: boolean; open(): void };

const pressed = (open: () => void) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  open();
};

const Plus = ({ item }: { item: Item }) => <a className="plus" href={item.href} title={item.title} aria-label={item.title} aria-current={item.isHere ? "page" : undefined} onClick={pressed(item.open)} />;

function Link({ item, children }: { item: Item; children?: ReactNode }) {
  return (
    <a href={item.href} title={item.title.length > 18 ? item.title : undefined} aria-current={item.isHere ? "page" : undefined} className={item.isPaused ? "off" : undefined} onClick={pressed(item.open)}>
      <span>{item.title}</span>
      {item.isPaused && <i aria-label="paused" />}
      {children}
    </a>
  );
}

function useFits(count: number, titles: string, here: number): [React.RefObject<HTMLElement | null>, number] {
  const nav = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(count);
  const isPhone = useIsPhone();
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el || isPhone || count <= PAGES.length) return;
    const measure = () => {
      const widths = [...el.querySelectorAll<HTMLElement>(".sizes a")].map((a) => a.offsetWidth);
      const room = el.clientWidth - PLUS_WIDTH;
      const sums = widths.map((_, i) => widths.slice(0, i + 1).reduce((a, b) => a + b, 0));
      const isAll = (sums.at(-1) ?? 0) <= room;
      setFits(isAll ? count : sums.filter((s, i) => s + (here > i ? Math.max(MORE_WIDTH, widths[here] ?? 0) : MORE_WIDTH) <= room).length);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    void document.fonts.ready.then(measure);
    return () => watcher.disconnect();
  }, [count, titles, isPhone, here]);
  if (count <= PAGES.length) return [nav, count];
  return [nav, isPhone ? PHONE_FITS : fits];
}

const pageOf = (name: string) => name.replace(/^draft-/, "");

export function Nav({ place }: { place: Place }) {
  const all = useMe().mods.tabs;
  const mine = "my" in place ? place.my : null;
  const tabs = all.filter((t) => pageOf(t.name) === t.name || (t.name === mine && !all.some((o) => o.name === pageOf(t.name))));
  const go = useGo();
  const goMy = useGoMy();
  const menu = useRef<HTMLDivElement>(null);
  const items: Item[] = [
    ...PAGES.map((p): Item => ({ key: p, href: `/${p}`, title: TITLES[p], isHere: "page" in place && place.page === p, isPaused: false, open: () => go(p) })),
    ...tabs.map((t): Item => ({ key: `my:${t.name}`, href: myPath(t.name), title: t.title, isHere: mine !== null && pageOf(mine) === pageOf(t.name), isPaused: t.paused !== null, open: () => goMy(t.name) })),
  ];
  const [nav, fits] = useFits(items.length, items.map((i) => i.title).join("\n"), items.findIndex((i) => i.isHere));
  const rest = items.slice(fits);

  const isPhone = useIsPhone();
  const isAdding = "add" in place;
  const to = mine === null ? undefined : { to: pageOf(mine) };
  const add: Item = { key: ADD, href: to ? `/${ADD}?${new URLSearchParams(to)}` : `/${ADD}`, title: "Add a widget", isHere: isAdding, isPaused: false, open: () => go(ADD, to) };

  const pin = (button: HTMLElement) => {
    const { left } = button.getBoundingClientRect();
    menu.current?.style.setProperty("--left", `${Math.round(left)}px`);
  };

  return (
    <nav className={tabs.length ? "nav own" : "nav"} aria-label="Pages" ref={nav}>
      {items.slice(0, fits).map((i) => (
        <Link key={i.key} item={i} />
      ))}
      {rest.length > 0 && (
        <>
          <button className={rest.some((i) => i.isHere) || (isPhone && isAdding) ? "here" : undefined} popoverTarget={MENU} onClick={(e) => pin(e.currentTarget)}>
            <span>{rest.find((i) => i.isHere)?.title ?? "More"}</span>
            {rest.some((i) => i.isPaused) && <i aria-label="something is paused" />}
          </button>
          <div id={MENU} ref={menu} popover="auto" className="more-tabs" onClick={() => menu.current?.hidePopover()} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget && menu.current?.hidePopover()}>
            {rest.map((i) => (
              <Link key={i.key} item={i} />
            ))}
            {isPhone && <Link item={add} />}
          </div>
        </>
      )}
      {!(isPhone && rest.length > 0) && <Plus item={add} />}
      {tabs.length > 0 && (
        <div className="sizes" aria-hidden="true" inert>
          {items.map((i) => (
            <a key={i.key}>
              <span>{i.title}</span>
              {i.isPaused && <i />}
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}
