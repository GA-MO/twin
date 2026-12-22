import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { PROFILE_DIR } from "./profile.ts";

export const MACHINE_REL = "profile/machine.json";
const MACHINE_FILE = join(PROFILE_DIR, "machine.json");

const Entry = z.object({ mode: z.string(), blob: z.string() });
export type Entry = z.infer<typeof Entry>;

const Machine = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  isMain: z.boolean(),
  joinedAt: z.iso.datetime().nullable(),
  isJoining: z.boolean().default(false),
  unwritable: z.record(z.string(), Entry.extend({ over: z.string().nullable() })).default({}),
});
export type Machine = z.infer<typeof Machine>;

export function newMachine(isMain: boolean, joinedAt: Date | null): Machine {
  const host = hostname().split(".")[0]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "machine";
  return { id: `${host}-${crypto.randomUUID().slice(0, 4)}`, isMain, joinedAt: joinedAt?.toISOString() ?? null, isJoining: false, unwritable: {} };
}

export function readMachine(): Machine | null {
  return existsSync(MACHINE_FILE) ? Machine.parse(JSON.parse(readFileSync(MACHINE_FILE, "utf8"))) : null;
}

export function writeMachine(m: Machine) {
  mkdirSync(PROFILE_DIR, { recursive: true });
  const tmp = `${MACHINE_FILE}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(Machine.parse(m), null, 2)}\n`);
  renameSync(tmp, MACHINE_FILE);
}

export const isMainMachine = () => readMachine()?.isMain ?? true;

export const joinedDate = (m: Machine | null) => (m?.joinedAt ? new Date(m.joinedAt).toLocaleDateString("sv-SE") : "");

export const journalName = (date: string, m: Machine | null) => (m && (!m.isMain || date <= joinedDate(m)) ? `${date}@${m.id}.md` : `${date}.md`);
