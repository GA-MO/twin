export type Feed = { subscribe(send: (message: string) => void): () => void; poke(): void };

export function createFeed(read: () => unknown, everyMs: number): Feed {
  const watching = new Set<(message: string) => void>();
  let last: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isReading = false;
  let isPoked = false;

  const message = async () => {
    try {
      return JSON.stringify({ ok: true, data: await read() });
    } catch (e) {
      return JSON.stringify({ ok: false, why: e instanceof Error ? e.message : String(e) });
    }
  };

  const tick = async () => {
    if (isReading) return void (isPoked = true);
    if (timer) clearTimeout(timer);
    timer = null;
    isReading = true;
    const next = await message();
    isReading = false;
    if (next !== last) for (const send of watching) send(next);
    last = watching.size ? next : null;
    if (!watching.size) return;
    if (isPoked) {
      isPoked = false;
      return void tick();
    }
    timer = setTimeout(tick, everyMs);
  };

  return {
    subscribe(send) {
      if (last) send(last);
      watching.add(send);
      if (watching.size === 1 || !last) void tick();
      return () => {
        watching.delete(send);
        if (watching.size) return;
        if (timer) clearTimeout(timer);
        timer = null;
        last = null;
      };
    },
    poke: () => {
      if (watching.size) void tick();
    },
  };
}
