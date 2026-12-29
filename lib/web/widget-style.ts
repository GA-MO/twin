const TOKENS = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|url\(\s*(?!["'\s])[^)]*\)?|\\[\s\S]|[\s\S]/gi;
const PAIRS: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
const HOLDS_RULES = /^@(media|supports|container|layer|starting-style|scope)\b/i;
const FIRST_TAG = /^(?!$)(?:[\w*|-]|[^\x00-\x7f]|\\[\s\S])*/;
const FROM_ANYWHERE = ":where(:scope,:scope *)";
const IMPORTED = /^(@import\b(?:\s|\/\*\*\/)*(?:url\(\s*)?)(?!url\(|["']?(?:[a-z]+:|\/))("[^"]+|'[^']+|[^"')\s;]+)/i;
const OWN = "@scope (:root) to (.w>.tw-name,.w>.tw-take,.w>.companion)";
const PLACING = "@scope (:root) to (.w>:not(.companion),.w>.companion>*)";

type Rule = { head: string; body: string | null };

function* walk(css: string) {
  const open: string[] = [];
  for (const [token] of css.matchAll(TOKENS)) {
    if (token === open.at(-1)) open.pop();
    else if (PAIRS[token]) open.push(PAIRS[token]);
    yield { token, depth: open.length };
  }
}

function rulesIn(css: string): Rule[] {
  const rules: Rule[] = [];
  let head = "", body: string | null = null, isBroken = false;
  const end = () => {
    if (!isBroken) rules.push({ head: head.trim(), body });
    [head, body, isBroken] = ["", null, false];
  };
  for (const { token, depth } of walk(css)) {
    if (body !== null) {
      if (depth) body += token;
      else end();
    } else if (token === "{" && depth === 1) body = "";
    else if (token === ";" && !depth && !isBroken) end();
    else if (token.startsWith("/*")) head += head.trim() && "/**/";
    else {
      isBroken ||= token === "}" && !depth;
      head += token;
    }
  }
  if (head.trim()) end();
  return rules;
}

function selectorsIn(head: string): string[] {
  const all = [""];
  for (const { token, depth } of walk(head)) {
    if (token === "," && !depth) all.push("");
    else if (all.at(-1)?.trim() || !token.startsWith("/*")) all[all.length - 1] += token;
  }
  return all.map((selector) => selector.trim());
}

const anchored = (head: string) =>
  selectorsIn(head)
    .map((selector) => selector.replace(FIRST_TAG, (tag) => `${tag}${FROM_ANYWHERE}`))
    .join(",");

const placingIn = (css: string): string =>
  rulesIn(css)
    .map(({ head, body }) => {
      if (body === null || (head.startsWith("@") && !HOLDS_RULES.test(head))) return "";
      const inner = head.includes(".companion") ? body : placingIn(body);
      return inner && `${head}{${inner}}`;
    })
    .join("");

function scoped(head: string, start: string, body: string): string {
  const placing = head.includes(".companion") ? body : placingIn(body);
  return `${placing && `${PLACING}{${start}{${placing}}}`}${OWN}{${start}{${body}}}`;
}

export const widgetStyle = (css: string): string =>
  rulesIn(css)
    .map(({ head, body }) => {
      if (body === null) return `${head.replace(IMPORTED, (_, before: string, file: string) => `${before}${file}${file.includes("?") ? "&" : "?"}scoped`)};`;
      if (/^@scope\b/i.test(head)) return scoped(head, head, body);
      if (HOLDS_RULES.test(head)) return `${head}{${widgetStyle(body)}}`;
      if (head.startsWith("@")) return `${head}{${body}}`;
      return selectorsIn(head).some((selector) => /^[>+~]/.test(selector)) ? "" : scoped(head, anchored(head), body);
    })
    .join("\n");
