import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { tr } from "./lang.ts";

const CHUNK_BYTES = 1024 * 1024;

export function* readLines(file: string): Generator<string> {
  const fd = openSync(file, "r");
  try {
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    let parts: Buffer[] = [];
    for (let n = readSync(fd, chunk); n > 0; n = readSync(fd, chunk)) {
      let from = 0;
      for (let at = chunk.indexOf(10); at >= 0 && at < n; at = chunk.indexOf(10, from)) {
        yield Buffer.concat([...parts, chunk.subarray(from, at)]).toString("utf8");
        parts = [];
        from = at + 1;
      }
      parts.push(Buffer.from(chunk.subarray(from, n)));
    }
    if (parts.length) yield Buffer.concat(parts).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

export const NOTHING_SAID = "No response requested.";

const SECRET_TOKENS =
  /\b(sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?<![A-Za-z0-9_]-*)(?!(?:(?:[a-z]{1,20}|\d{1,6})-){3,}(?:[a-z]{1,20}|\d{1,6})(?![A-Za-z0-9_-]))(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{40,})\b/g;
const SECRET_ASSIGN = /(^|[^A-Za-z])([A-Za-z_]*(?:password|passwd|secret|token|api[ _-]?key|access[ _-]?key))([*`]*\s*[:=][*`]*\s*)[!-~]+/gi;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s/]+@/gi;
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/g;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const THAI_PASSWORD = /(?<![ก-๛])(รหัสผ่าน|รหัส\s*(?:wi-?fi|ไวไฟ|pin|otp|atm|บัตร|เข้าเครื่อง))(\s*(?:คือ|:|=)\s*)[!-~]+/gi;

export const SKIP_PREFIX = /^<(command-|local-command|system-reminder|task-notification|bash-|user-prompt-submit-hook)/;

export function redact(s: string): string {
  const hidden = tr("[ซ่อน]", "[hidden]");
  return s
    .replace(PRIVATE_KEY, tr("[ซ่อน private key]", "[hidden private key]"))
    .replace(URL_CREDENTIALS, `$1${hidden}@`)
    .replace(BEARER, `$1${hidden}`)
    .replace(SECRET_ASSIGN, `$1$2$3${hidden}`)
    .replace(THAI_PASSWORD, `$1$2${hidden}`)
    .replace(SECRET_TOKENS, hidden);
}

export const exportFile = (path: string) => (existsSync(path) && statSync(path).isDirectory() ? join(path, "conversations.json") : path);
