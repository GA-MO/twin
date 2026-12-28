import { expect, test } from "bun:test";
import { join } from "node:path";
import { resolveClaude } from "../lib/os.ts";

const shim = join("C:", "npm", "claude.cmd");
const exe = join("C:", "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");

test("windows npm shim resolves to the real claude.exe", () => {
  expect(resolveClaude(shim, "win32", (p) => p === exe)).toBe(exe);
});

test("windows shim stays when the real exe is missing", () => {
  expect(resolveClaude(shim, "win32", () => false)).toBe(shim);
});

test("other platforms and native installs keep what was found", () => {
  expect(resolveClaude("/usr/local/bin/claude", "darwin", () => true)).toBe("/usr/local/bin/claude");
  expect(resolveClaude(join("C:", "bin", "claude.exe"), "win32", () => true)).toBe(join("C:", "bin", "claude.exe"));
});

test("nothing found falls back to the bare name", () => {
  expect(resolveClaude(null, "win32", () => true)).toBe("claude");
});
