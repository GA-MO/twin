const DOES: Partial<Record<string, string>> = { open: "open other pages", toast: "show a message", refresh: "refresh its own data", "look.set": "change the character", send: "tell your other pages", "note.add": "add notes", "note.status": "change notes", "note.step": "change notes", "collector.run": "refresh data", "job.answer": "ask you to answer a job", "job.approve": "ask you to approve a job", "job.pick": "ask you to pick for a job", "code.push": "ask you to push", update: "ask you to update", "chat.open": "ask you to open Claude", "link.open": "ask you to open a link" };

export const doWords = (action: string) => DOES[action] ?? `run “${action}”`;

const READS: Partial<Record<string, string>> = { todo: "what is pending", about: "who your twin is", days: "what you did each day", repeats: "work ordered again and again", inbox: "ideas from your phone", update: "new versions", growth: "how your twin grows", decisions: "what it decided", packages: "package warnings", disk: "disk space" };

export const readWords = (name: string) => READS[name] ?? name.replace(/^collector:/, "");
