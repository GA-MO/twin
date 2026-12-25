import { z } from "zod";
import { definePage } from "../../../lib/page.ts";

const PLACE = { name: "Bangkok", latitude: "13.75", longitude: "100.5", timezone: "Asia/Bangkok" };
const PACKAGE = "hono";
const GRAMS_IN_OUNCE = 31.1034768;
const GRAMS_IN_BAHT_WEIGHT = 15.244;
const THAI_PURITY = 0.965;
const DAYS_OF_GOLD = 28;
const DAY_MS = 86_400_000;

async function read<T>(url: string, shape: z.ZodType<T>): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  const { data } = shape.safeParse(await res.json());
  if (data === undefined) throw new Error(`${new URL(url).host} answered in a new shape`);
  return data;
}

const baht = z.string().transform((text) => Number(text.replaceAll(",", ""))).pipe(z.number().positive());
const GoldNow = z.object({ response: z.object({ update_date: z.string(), update_time: z.string(), price: z.object({ gold_bar: z.object({ buy: baht, sell: baht }) }) }) });
const GoldDay = z.object({ date: z.iso.date(), xau: z.object({ thb: z.number().positive() }) });
const Air = z.object({ hourly: z.object({ time: z.array(z.string()), pm2_5: z.array(z.number().nullable()) }) });
const Downloads = z.object({ package: z.string(), downloads: z.array(z.object({ day: z.iso.date(), downloads: z.number().nonnegative() })) });

export default definePage({
  title: "Home",
  uses: ["jobs", "meetings", "about"],
  can: ["open", "job.approve", "link.open"],
  sources: {
    gold: {
      everyMinutes: 15,
      run: async () => {
        const { response } = await read("https://api.chnwt.dev/thai-gold-api/latest", GoldNow);
        return { ...response.price.gold_bar, round: `${response.update_date} ${response.update_time}` };
      },
    },
    goldDays: {
      everyMinutes: 360,
      run: async ({ now }) => {
        const days = Array.from({ length: DAYS_OF_GOLD }, (_, i) => new Date(now.getTime() - (DAYS_OF_GOLD - i) * DAY_MS).toISOString().slice(0, 10));
        const read1 = (day: string) => read(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/xau.min.json`, GoldDay);
        const found = (await Promise.allSettled(days.map(read1))).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
        if (found.length < 2) throw new Error("the gold history could not be read");
        return found.map(({ date, xau }) => ({ date, price: Math.round((xau.thb / GRAMS_IN_OUNCE) * GRAMS_IN_BAHT_WEIGHT * THAI_PURITY) }));
      },
    },
    air: {
      everyMinutes: 30,
      run: async ({ now }) => {
        const { hourly } = await read(`https://air-quality-api.open-meteo.com/v1/air-quality?${new URLSearchParams({ latitude: PLACE.latitude, longitude: PLACE.longitude, timezone: PLACE.timezone, hourly: "pm2_5", forecast_days: "2" })}`, Air);
        const here = now.toLocaleString("sv-SE", { timeZone: PLACE.timezone }).replace(" ", "T").slice(0, 13);
        const hours = hourly.time.flatMap((time, i) => {
          const pm = hourly.pm2_5[i];
          return typeof pm === "number" && time.slice(0, 13) >= here ? [{ day: time.slice(0, 10), hour: Number(time.slice(11, 13)), pm }] : [];
        });
        const [first] = hours;
        if (!first) throw new Error("no reading for this hour");
        const light = hours.filter((h) => h.hour >= 6 && h.hour <= 18);
        const nextDay = light[0]?.day;
        const best = light.filter((h) => h.day === nextDay).reduce<(typeof light)[number] | null>((a, b) => (a && a.pm <= b.pm ? a : b), null);
        return { place: PLACE.name, pm: Math.round(first.pm), hour: first.hour, best: best && { hour: best.hour, pm: Math.round(best.pm), isTomorrow: best.day !== first.day } };
      },
    },
    npm: { everyMinutes: 180, run: () => read(`https://api.npmjs.org/downloads/range/last-month/${PACKAGE}`, Downloads) },
    gigs: {
      ask: `Small live music gigs in ${PLACE.name} in the next 30 days, at most four: bars, clubs, live houses and art spaces, never a shopping mall, arena or festival ground. "title" is only the name of the band or artist, "venue" only the name of the place, "day" the day of the show.`,
      shape: z.object({ items: z.array(z.object({ title: z.string(), venue: z.string(), day: z.iso.date(), url: z.url(), date: z.iso.date() })) }),
    },
  },
});
