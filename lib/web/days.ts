import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Day, LEDGER_FILE, readLedger } from "../ledger.ts";
import { ROOT } from "../profile.ts";

export const AUDIT_DIR = join(ROOT, "state/audit");
const LEDGER = join(AUDIT_DIR, LEDGER_FILE);

let read: { stamp: number; days: Day[] } | null = null;

export function ledger(): Day[] {
  if (!existsSync(LEDGER)) return [];
  const stamp = statSync(LEDGER).mtimeMs;
  if (read?.stamp !== stamp) read = { stamp, days: readLedger(LEDGER) };
  return read.days;
}

export const firstDay = (): string | null => ledger()[0]?.date ?? null;
