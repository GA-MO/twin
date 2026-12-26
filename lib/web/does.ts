const DOES: Partial<Record<string, string>> = { open: "open other pages", toast: "show a message", refresh: "refresh its own data", "look.set": "change the character", send: "tell your other pages", "note.add": "add notes", "note.status": "change notes", "note.step": "change notes", "collector.run": "refresh data", "job.answer": "ask you to answer a job", "job.approve": "ask you to approve a job", "job.pick": "ask you to pick for a job", "code.push": "ask you to push", update: "ask you to update", "chat.open": "ask you to open Claude", "link.open": "ask you to open a link" };

export const doWords = (action: string) => DOES[action] ?? `run “${action}”`;

export const [OWN_SOURCES, ASKS_CLAUDE] = ["own sources", "asks Claude"];
const READS: Partial<Record<string, string>> = { [ASKS_CLAUDE]: "what Claude finds on the internet for it", todo: "what is pending", about: "who your twin is", days: "what you did each day", repeats: "work ordered again and again", inbox: "ideas from your phone", update: "new versions", growth: "how your twin grows", decisions: "what it decided", packages: "package warnings", disk: "disk space" };

const plainName = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
export const readWords = (name: string) => READS[name] ?? (name.startsWith(OWN_SOURCES) ? `what it looks up itself (${name.slice(OWN_SOURCES.length + 1).split(",").map(plainName).join(", ")})` : name.replace(/^collector:/, ""));
