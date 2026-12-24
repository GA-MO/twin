import { useEffect, useRef } from "react";
import { readFlow } from "../../lib/flow.ts";

const SCROLLBAR = 20;
const FONTS = ["600 15px Geist", "600 15px PlexThai", "400 13px PlexThai"];

function show(code: HTMLElement, signal: AbortSignal): void {
  const read = readFlow(code.textContent ?? "");
  const source = code.parentElement;
  if (read.kind !== "flow" || !source) return;
  const ready = Promise.all([import("./draw.ts"), ...FONTS.map((f) => document.fonts.load(f, "aก").catch(() => []))]);
  void ready.then(([{ drawFlow }]) => {
    if (signal.aborted) return;
    const room = document.createElement("div");
    room.className = "flow";
    source.before(room);
    source.hidden = true;
    let drawn = 0;
    const watch = new ResizeObserver(() => {
      if (!room.clientWidth || Math.abs(room.clientWidth - drawn) <= SCROLLBAR) return;
      drawn = room.clientWidth;
      try {
        drawFlow(read.flow, room);
      } catch {
        watch.disconnect();
        room.remove();
        source.hidden = false;
      }
    });
    watch.observe(room);
    signal.addEventListener("abort", () => watch.disconnect());
  }, () => {});
}

export function Prose({ html }: { html: string }) {
  const prose = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stop = new AbortController();
    const codes = prose.current?.querySelectorAll<HTMLElement>("pre > code.language-mermaid") ?? [];
    for (const code of codes) show(code, stop.signal);
    return () => {
      stop.abort();
      for (const room of prose.current?.querySelectorAll(".flow") ?? []) room.remove();
      for (const code of codes) if (code.parentElement) code.parentElement.hidden = false;
    };
  }, [html]);
  return <div ref={prose} className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
