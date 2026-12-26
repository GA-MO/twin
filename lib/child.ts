import { join } from "node:path";
import { CODE_ROOT } from "./profile.ts";

const LAST_WORDS_MS = 500;

type Reading = { text(): string; isDone: Promise<void>; stop(): Promise<void> };

function read(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Reading {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let text = "";
  const isDone = (async () => {
    for (let part = await reader.read(); !part.done; part = await reader.read()) text += decoder.decode(part.value, { stream: true });
  })();
  return { text: () => text, isDone, stop: () => reader.cancel() };
}

export type Child = Bun.Subprocess<"ignore" | Blob, "pipe", "pipe">;

export async function wordsOf(child: Child): Promise<{ out: string; err: string }> {
  const [out, err] = [read(child.stdout), read(child.stderr)];
  await child.exited;
  await Promise.race([Promise.allSettled([out.isDone, err.isDone]), Bun.sleep(LAST_WORDS_MS)]);
  await Promise.allSettled([out.stop(), err.stop()]);
  return { out: out.text().trim(), err: err.text().trim() };
}

export async function modChild(args: string[], limitMs: number, stdin: Blob | "ignore" = "ignore"): Promise<{ out: string; err: string; code: number; isLate: boolean }> {
  const child = Bun.spawn([process.execPath, join(CODE_ROOT, "twin.ts"), "_mod", ...args], { cwd: CODE_ROOT, stdin, stdout: "pipe", stderr: "pipe", timeout: limitMs, killSignal: "SIGKILL" });
  const words = await wordsOf(child);
  return { ...words, code: child.exitCode ?? 1, isLate: child.signalCode !== null };
}
