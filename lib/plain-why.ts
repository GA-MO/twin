import { z } from "zod";

const SHOWN_ISSUES = 3;

export function causeOf(e: unknown): string {
  if (!(e instanceof z.ZodError)) return e instanceof Error ? (e.message.split("\n")[0] ?? "") : String(e);
  const shown = e.issues.slice(0, SHOWN_ISSUES).map((i) => `${i.path.join(".")} ${i.message}`.trim());
  const rest = e.issues.length - shown.length;
  return `what came back does not fit the shape: ${shown.join("; ")}${rest ? ` and ${rest} more` : ""}`;
}

const NO_CONNECTION = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "EHOSTDOWN"]);

export function computerWords(e: unknown): string | null {
  if (!(e instanceof Error)) return null;
  const code = "code" in e ? e.code : null;
  if (e.name === "TimeoutError" || e.name === "AbortError" || code === "ETIMEDOUT") return "it took too long to answer";
  if (typeof code === "string" && NO_CONNECTION.has(code)) return "no connection";
  if (code === "ENOENT") return "a file or a program it needs is missing";
  return code === "EACCES" || code === "EPERM" ? "it is not allowed to open a file it needs" : null;
}

const UNREADABLE = "the answer could not be read";
const BY_ZOD = /^(?:Invalid|Too small|Too big|Unrecognized key)/;

export function sourceWords(e: unknown): string {
  if (e instanceof z.ZodError) return e.issues.find((i) => !BY_ZOD.test(i.message))?.message ?? UNREADABLE;
  return computerWords(e) ?? (e instanceof TypeError || e instanceof SyntaxError || e instanceof RangeError ? UNREADABLE : causeOf(e));
}
