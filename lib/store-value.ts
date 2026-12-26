export const STORE_KEYS = 200;
export const STORE_KEY_BYTES = 32 * 1024;
export const STORE_BYTES = 1024 * 1024;
const KEY = /^(?!(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))[a-z0-9](?:[a-z0-9._-]{0,78}[a-z0-9])?$/;

export const ENGINE_KEY = "twin.";
export const ARRANGED = `${ENGINE_KEY}order`;
const NOT_IN_THE_BACKUP = "conversations";

export const keyProblem = (key: unknown): string | null => key === NOT_IN_THE_BACKUP ? `The backup leaves files named ${NOT_IN_THE_BACKUP} out, so pick another key.` : (typeof key === "string" && KEY.test(key) ? null : `${JSON.stringify(key)} is not a key: use up to 80 of a-z 0-9 . _ -, starting and ending with a letter or a number.`);

export function sizeProblem(key: string, text: string): string | null {
  const size = new TextEncoder().encode(text).length;
  return size > STORE_KEY_BYTES ? `${key} is ${Math.ceil(size / 1024)} KB, and one key holds up to ${STORE_KEY_BYTES / 1024} KB.` : null;
}

export function valueProblem(value: unknown, at = "The value"): string | null {
  if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return null;
  if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) {
      const problem = valueProblem(v, `${at}[${i}]`);
      if (problem) return problem;
    }
    return null;
  }
  const isPlain = typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value));
  if (!isPlain) return `${at} is ${typeof value === "object" ? "an object that is not plain" : String(value)}, which cannot be saved: use text, numbers, true or false, null, lists and plain objects.`;
  for (const [key, v] of Object.entries(value)) {
    const problem = v === undefined ? null : valueProblem(v, `${at}.${key}`);
    if (problem) return problem;
  }
  return null;
}

export const ownKeyProblem = (key: unknown): string | null => (typeof key === "string" && key.startsWith(ENGINE_KEY) ? `Keys that start with ${ENGINE_KEY} are twin's own, so pick another name for ${key}.` : keyProblem(key));
