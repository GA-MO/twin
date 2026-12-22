import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { lang, tr } from "./lang.ts";
import { CODE_ROOT } from "./profile.ts";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const Package = z.object({ version: z.string().regex(SEMVER) });
export const CHANGES_SHOWN = 5;

export const parseVersion = (packageJson: string): string | null => {
  try {
    const p = Package.safeParse(JSON.parse(packageJson));
    return p.success ? p.data.version : null;
  } catch {
    return null;
  }
};

function ownVersion(): string {
  const version = parseVersion(readFileSync(join(CODE_ROOT, "package.json"), "utf8"));
  if (!version) throw new Error(tr("package.json ของ twin ไม่มี version แบบ x.y.z: git checkout -- package.json แล้วลองใหม่", "twin's package.json has no x.y.z version: git checkout -- package.json, then try again"));
  return version;
}

export const VERSION = ownVersion();

export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (SEMVER.exec(v) ?? []).slice(1).map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export type Release = { version: string; changes: string[] };

export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const line of text.split("\n")) {
    const head = /^## (\d+\.\d+\.\d+)\b/.exec(line);
    if (head) releases.push({ version: head[1]!, changes: [] });
    else if (line.startsWith("- ") && releases.length) releases.at(-1)!.changes.push(line.slice(2).replaceAll("`", "").trim());
  }
  return releases;
}

export const CHANGELOG = () => (lang() === "th" ? "CHANGELOG.th.md" : "CHANGELOG.md");

export function changesBetween(from: string | null, to: string, root = CODE_ROOT): string[] {
  const file = join(root, CHANGELOG());
  return existsSync(file) ? changesIn(readFileSync(file, "utf8"), from, to) : [];
}

export function changesOf(version: string, root = CODE_ROOT): string[] {
  const file = join(root, CHANGELOG());
  return existsSync(file) ? (parseChangelog(readFileSync(file, "utf8")).find((r) => r.version === version)?.changes ?? []) : [];
}

export function changesIn(changelog: string, from: string | null, to: string): string[] {
  const releases = parseChangelog(changelog).filter((r) => compareVersions(r.version, to) <= 0 && (from === null || compareVersions(r.version, from) > 0));
  const lines = releases.flatMap((r) => (releases.length > 1 ? r.changes.map((c) => `${r.version}: ${c}`) : r.changes));
  if (lines.length <= CHANGES_SHOWN) return lines;
  const more = lines.length - (CHANGES_SHOWN - 1);
  return [...lines.slice(0, CHANGES_SHOWN - 1), tr(`…อีก ${more} เรื่องใน ${CHANGELOG()}`, `…${more} more in ${CHANGELOG()}`)];
}
