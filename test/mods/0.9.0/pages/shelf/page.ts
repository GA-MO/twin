import { definePage } from "../../../lib/page.ts";

export default definePage({
  title: "Shelf",
  uses: ["jobs", "about"],
  can: ["open"],
  sources: {
    rate: { everyMinutes: 60, run: async () => ({ now: 33.91, days: [33.8, 34.2, 33.9] }) },
  },
});
