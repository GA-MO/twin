import { basename } from "node:path";
import { type Collector, collectorNames, type Fragment, isEnabled, loadCollector, ownerCollectors, readFragments, unmetRequirement } from "../collector.ts";
import { type Identity, readIdentity } from "../identity.ts";
import { HOME, loadProfile, type Profile, ROOT } from "../profile.ts";
import { readSkills, type Skill } from "../skills.ts";
import { savedCopies } from "./git.ts";
import { firstDay } from "./days.ts";
import type { Connection, Failure, MayColumn, ProfileData, SkillRow } from "./types.ts";
import { isResting } from "../mod-off.ts";
import { isSource } from "../mods.ts";
import type { Service, Usage } from "./usage.ts";
import { type Lang, lang, langOf } from "../lang.ts";

const SERVICES: { id: Service; name: string; what: string }[] = [
  { id: "chrome", name: "Chrome", what: "Opens and tests web pages" },
  { id: "github", name: "GitHub", what: "Code and pull requests" },
  { id: "gitlab", name: "GitLab", what: "Code and pipelines" },
  { id: "trello", name: "Trello", what: "Cards and boards" },
  { id: "figma", name: "Figma", what: "Designs" },
  { id: "gmail", name: "Gmail", what: "Mail" },
  { id: "drive", name: "Google Drive", what: "Files" },
  { id: "calendar", name: "Google Calendar", what: "Meetings" },
  { id: "notion", name: "Notion", what: "Pages and docs" },
  { id: "linear", name: "Linear", what: "Issues" },
  { id: "slack", name: "Slack", what: "Messages" },
  { id: "jira", name: "Jira", what: "Issues and pages" },
];

const COLLECTORS: Record<string, { name: string; what: string }> = {
  calendar: { name: "Calendar", what: "Meetings for the next 7 days" },
  inbox: { name: "Apple Notes", what: "Ideas from your phone" },
  radar: { name: "Radar", what: "AI and tech news" },
  deps: { name: "Dependencies", what: "Security warnings in your projects" },
  update: { name: "Updates", what: "New versions of twin" },
};

const titleOf = (name: string) => (name.charAt(0).toUpperCase() + name.slice(1)).replaceAll("-", " ");

export type CollectorState = { id: string; title: string; isOwner: boolean; isOn: boolean; unmet: string | null; needsOtherSystem: boolean; row: Fragment | null };

const timeOf = (iso: string | undefined) => (iso ? Date.parse(iso) : null);
const failureOf = (c: CollectorState): Failure | null => (c.isOn && c.row?.status === "error" && !isResting(c.id) ? { collector: c.id, why: c.row.why ?? "", at: Date.parse(c.row.ranAt) } : null);

export function connectionsOf(collectors: CollectorState[], lastUsed: (s: Service) => number | null, hasBrowser: boolean, shownAsSkill: ReadonlySet<string>): Connection[] {
  const services = SERVICES.flatMap((s): Connection[] => {
    const at = lastUsed(s.id);
    return at || (s.id === "chrome" && hasBrowser) ? [{ ...s, state: "on", lastUsed: at }] : [];
  });
  const sources = collectors.flatMap((c): Connection[] => {
    const known = COLLECTORS[c.id];
    const base = { id: `collector-${c.id}`, name: known?.name ?? (isSource(c.id) ? c.title : titleOf(c.id)), what: known?.what ?? (c.isOwner ? c.title : "Works in the background"), lastUsed: timeOf(c.row?.okAt) };
    const failed = failureOf(c);
    if (failed) return shownAsSkill.has(c.id) ? [] : [{ ...base, state: "failed", failed }];
    if ((!known && !c.isOwner) || SERVICES.some((s) => s.name === base.name)) return [];
    if (c.isOn) return shownAsSkill.has(c.id) ? [] : [{ ...base, state: "on" }];
    return c.needsOtherSystem ? [] : [{ ...base, state: "off", collector: c.id, blocked: c.unmet }];
  });
  const rank = (c: Connection) => (c.state === "off" ? 1 : 0);
  return [...services, ...sources].sort((a, b) => rank(a) - rank(b) || (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
}

export function triggerOf(description: string, name: string, lang: Lang): string | null {
  const quoted = [...description.matchAll(/["“]([^"“”]{2,60})["”]/g)].map((m) => m[1]!.trim());
  const told = quoted.filter((q) => q.toLowerCase() !== name.replaceAll("-", " "));
  return told.find((q) => langOf(q) === lang) ?? (lang === "en" ? null : (told[0] ?? null));
}

export function skillRows(skills: { skill: Skill; isOwn: boolean }[], uses: ((name: string) => number) | null, failures: Failure[]): SkillRow[] {
  return skills
    .map(({ skill, isOwn }): SkillRow => {
      const name = skill.name || skill.folder;
      return { name, title: titleOf(name), trigger: triggerOf(skill.description, name, lang()), uses: uses?.(name) ?? null, isOwn, failed: failures.find((f) => f.collector === name) ?? null };
    })
    .sort((a, b) => Number(b.isOwn) - Number(a.isOwn) || (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name));
}

export function mayOf({ autonomy, redLines }: Pick<Identity, "autonomy" | "redLines">): MayColumn[] {
  const at = (...levels: Identity["autonomy"][number]["level"][]) =>
    autonomy.filter((c) => levels.includes(c.level)).map((c) => ({ text: c.name, when: [...c.criteria, c.why], tag: c.level === "draft" ? "Drafts it" : c.level === "observe" ? "Only watches" : null }));
  return [
    { title: "Does it quietly", items: at("silent") },
    { title: "Does it, then tells you", items: at("tell") },
    { title: "Asks you first", items: at("ask", "draft", "observe") },
    { title: "Never", items: redLines.map((r) => ({ text: r.never, when: [r.why], tag: null })) },
  ];
}

const isForOtherSystem = (c: Collector) => (c.requires ?? []).some((r) => (r === "macos" && process.platform !== "darwin") || (r === "posix" && process.platform === "win32"));

async function collectorStates(profile: Profile): Promise<CollectorState[]> {
  const names = collectorNames();
  const rows = new Map(readFragments(names).map((f) => [f.name, f]));
  const owned = ownerCollectors().files;
  return Promise.all(
    names.map(async (id) => {
      const c = await loadCollector(id);
      return { id, title: c.title, isOwner: owned.has(id), isOn: isEnabled(c, id, profile), unmet: unmetRequirement(c, profile), needsOtherSystem: isForOtherSystem(c), row: rows.get(id) ?? null };
    }),
  );
}

function installedSkills(profile: Profile): { skills: { skill: Skill; isOwn: boolean }[]; problems: string[] } {
  const own = readSkills(ROOT, profile.name);
  const names = new Set(own.skills.map((s) => s.name));
  const shared = readSkills(HOME, null).skills.filter((s) => !names.has(s.name) && !basename(s.folder).endsWith("-mode"));
  return {
    skills: [...own.skills.filter((s) => s.source !== "mode").map((skill) => ({ skill, isOwn: true })), ...shared.map((skill) => ({ skill, isOwn: false }))],
    problems: own.findings.filter((f) => f.level === "error").map((f) => `${f.file}: ${f.detail}`),
  };
}

export async function profileData(usage: Usage, now: number, onCounted: () => void): Promise<ProfileData> {
  const profile = loadProfile();
  const mayRead = profile.sources.claudeCode;
  const wasReady = usage.isReady();
  if (mayRead) {
    const scan = usage.scan(now);
    if (wasReady) await scan;
    else void scan.then(onCounted);
  }
  const canCount = mayRead && wasReady;
  const collectors = await collectorStates(profile);
  const { skills, problems } = installedSkills(profile);
  const failures = collectors.flatMap((c) => failureOf(c) ?? []);
  const identity = readIdentity();
  const saved = await savedCopies();
  return {
    since: firstDay(),
    saved,
    known: identity.coverage.filter((r) => !r.isSkipped || r.confidence === 3).map((r) => ({ topic: r.topic, sure: r.confidence })),
    connections: connectionsOf(collectors, canCount ? usage.lastUsed : () => null, profile.capabilities.browser !== "none", new Set(skills.map((s) => s.skill.name))),
    skills: skillRows(skills, canCount ? (name) => usage.uses(name, now) : null, failures),
    may: mayOf(identity),
    problems: [...identity.problems, ...problems],
    usage: !mayRead ? "no-consent" : canCount ? "ready" : "counting",
  };
}
