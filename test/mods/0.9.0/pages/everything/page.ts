import { defineCollector } from "../../../lib/collector.ts";
import { defineCommand } from "../../../lib/command.ts";
import { definePage } from "../../../lib/page.ts";
import { readOpen } from "../../../lib/open/index.ts";

void defineCollector;
void defineCommand;

export default definePage({
  title: "Everything a mod may use, with a long name",
  uses: ["todo", "jobs", "projects", "notes", "meetings", "growth", "decisions", "days", "news", "packages", "disk", "repeats", "inbox", "about", "update", "collector:notes"],
  can: ["open", "toast", "refresh", "look.set", "send", "note.add", "note.status", "note.step", "collector.run", "job.answer", "job.approve", "job.pick", "code.push", "update", "chat.open", "link.open"],
  sources: {
    slow: { everyMinutes: 60, timeoutSeconds: 30, run: async ({ now, secret }) => ({ at: now.getTime(), hasKey: (await secret("no-such-key")) !== null }) },
    down: { everyMinutes: 60, run: async () => { throw new Error("the shop is closed"); } },
    engine: { everyMinutes: 10, run: async () => ({ notes: (await readOpen("notes")).length }) },
  },
  on: {
    "job.started": () => {}, "job.asks": () => {}, "job.stuck": () => {}, "job.done": () => {}, "job.closed": () => {},
    "note.added": async ({ note }, { twin }) => { if (note.title === "ask me") await twin.do("chat.open", { text: `Tell me about ${note.title}` }); },
    "note.changed": () => {}, "note.due": () => {}, "todo.added": () => {}, "todo.cleared": () => {}, "meeting.soon": () => {},
    "project.pushed": () => {}, "project.idle": () => {}, "lesson.again": () => {}, "lesson.held": () => {},
    "collector.ok": () => {}, "collector.failed": () => {}, "update.ready": () => {}, "look.changed": () => {}, "day.started": () => {},
    "my:tea.ready": () => {},
  },
  actions: {
    double: { label: "Double it", run: async (input) => Number(input) * 2 },
    water: { label: "Water the plants", confirm: true, run: async () => "watered" },
  },
});
