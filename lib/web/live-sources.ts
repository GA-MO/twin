import { join } from "node:path";
import { z } from "zod";
import { tr } from "../lang.ts";
import type { SourceValue } from "../page.ts";
import { ROOT } from "../profile.ts";

const Said = z.object({ source: z.string(), at: z.number(), value: z.unknown(), why: z.string().nullable() });
type Said = z.infer<typeof Said>;
const AGAIN_MS = 10_000;
const isWindows = process.platform === "win32";

type Running = { sign: string; child: Bun.Subprocess<"pipe", "pipe", "ignore"> };
export type LiveSources = {
  watch(page: string): () => void;
  want(page: string, sources: string[], sign: string): void;
  valueOf(id: string): SourceValue | null;
};

export function createLiveSources(onStart: (p: Bun.Subprocess) => void, onValue: (page: string) => void): LiveSources {
  const watchers = new Map<string, number>();
  const running = new Map<string, Running>();
  const values = new Map<string, SourceValue>();
  const fellAt = new Map<string, number>();

  const stop = (page: string) => {
    const pid = running.get(page)?.child.pid;
    try {
      if (pid) process.kill(isWindows ? pid : -pid);
    } catch {}
    running.delete(page);
  };

  const hear = (page: string, said: Said | undefined) => {
    if (!said) return;
    const id = `${page}.${said.source}`, last = values.get(id);
    values.set(id, said.why === null ? { value: said.value ?? null, at: said.at, looked: said.at, failed: null } : { value: last?.value ?? null, at: last?.at ?? null, looked: last?.looked ?? null, failed: { why: said.why, since: last?.failed?.since ?? said.at } });
    onValue(page);
  };

  const start = async (page: string, sources: string[], sign: string) => {
    const child = Bun.spawn([process.execPath, join(ROOT, "twin.ts"), "_mod", "live", page, ...sources], { cwd: ROOT, stdin: "pipe", stdout: "pipe", stderr: "ignore", detached: !isWindows });
    running.set(page, { sign, child });
    onStart(child);
    let rest = "";
    for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      if (running.get(page)?.child === child) for (const line of lines) hear(page, Said.safeParse(jsonIn(line)).data);
    }
    if (running.get(page)?.child !== child) return;
    running.delete(page);
    const at = Date.now();
    fellAt.set(page, at);
    for (const source of sources) hear(page, { source, at, value: null, why: tr("หยุดไปเอง จะลองใหม่ให้", "it stopped by itself, and will be tried again") });
  };

  return {
    watch(page) {
      watchers.set(page, (watchers.get(page) ?? 0) + 1);
      let isHere = true;
      return () => {
        if (!isHere) return;
        isHere = false;
        const left = (watchers.get(page) ?? 1) - 1;
        watchers.set(page, left);
        if (left === 0) stop(page);
      };
    },
    want(page, sources, given) {
      const sign = [given, ...sources].join("\n");
      if (running.get(page)?.sign === sign) return;
      stop(page);
      if (!watchers.get(page) || !sources.length || Date.now() - (fellAt.get(page) ?? 0) < AGAIN_MS) return;
      void start(page, sources, sign);
    },
    valueOf: (id) => values.get(id) ?? null,
  };
}

function jsonIn(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
