import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";

export const PACE_MS = 10 * 60_000;
const CALL = '"type":"tool_use"';
const STAMP = /"timestamp":"([^"]+)"/;

export type Pulse = { calls: number; recent: number; startedAt: number | null };
type Read = { offset: number; rest: Buffer; calls: number; stamps: number[]; startedAt: number | null };

const count = (line: string) => line.split(CALL).length - 1;

export function readPulses(fromTail: number | null) {
  const files = new Map<string, Read>();
  return (file: string, now: number): Pulse => {
    if (!existsSync(file)) return { calls: 0, recent: 0, startedAt: null };
    const size = statSync(file).size;
    const known = files.get(file);
    const s: Read = known && known.offset <= size ? known : { offset: fromTail === null ? 0 : Math.max(0, size - fromTail), rest: Buffer.alloc(0), calls: 0, stamps: [], startedAt: null };
    files.set(file, s);
    if (size > s.offset) {
      const chunk = Buffer.alloc(size - s.offset);
      const fd = openSync(file, "r");
      const n = readSync(fd, chunk, 0, chunk.length, s.offset);
      closeSync(fd);
      s.offset += n;
      const all = Buffer.concat([s.rest, chunk.subarray(0, n)]);
      const cut = all.lastIndexOf(10) + 1;
      s.rest = Buffer.from(all.subarray(cut));
      for (const line of all.subarray(0, cut).toString("utf8").split("\n")) {
        const calls = count(line);
        if (!calls && s.startedAt !== null) continue;
        const at = Date.parse(line.match(STAMP)?.[1] ?? "");
        if (Number.isNaN(at)) continue;
        s.startedAt ??= at;
        s.calls += calls;
        for (let i = 0; i < calls; i++) s.stamps.push(at);
      }
    }
    s.stamps = s.stamps.filter((t) => now - t < PACE_MS);
    return { calls: s.calls, recent: s.stamps.length, startedAt: s.startedAt };
  };
}
