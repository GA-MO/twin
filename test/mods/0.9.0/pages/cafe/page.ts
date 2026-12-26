import { definePage } from "../../../lib/page.ts";

export default definePage({
  title: "Café",
  uses: ["jobs", "about"],
  can: ["open", "toast", "job.approve", "note.add"],
  sources: {
    beans: { everyMinutes: 60, run: async () => ({ price: 412, change: -3 }) },
    weather: { everyMinutes: 30, timeoutSeconds: 20, run: async ({ now }) => ({ temperature: 29, isDay: now.getHours() > 5 && now.getHours() < 18 }) },
  },
  on: {
    "job.done": async ({ job }, { twin }) => {
      await twin.do("toast", { text: `Order up: ${job.title}` });
    },
  },
});
