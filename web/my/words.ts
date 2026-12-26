import type { Picked } from "../../lib/web/frame-talk.ts";
import { oneLine } from "../../lib/web/plain.ts";
import type { ModTab } from "../../lib/web/types.ts";

const quoted = (text: string) => text.replaceAll('"', "'");
export const pageWords = ({ name, title }: { name: string; title: string }) => (title.toLowerCase() === name ? quoted(title) : `${quoted(title)} (${name})`);

const place = (page: ModTab | undefined, hasPages: boolean) => (page ? `on my page ${pageWords(page)}` : hasPages ? "on a new page of my own" : "on the web page");

export const wishText = (wish: string, page: ModTab | undefined, hasPages: boolean) =>
  `${wish}\n\n(From + in twin's web page: I want to see this ${place(page, hasPages)}. Draw three for me to pick from first.)`;

export const ideasText = (page: ModTab | undefined, hasPages: boolean) =>
  `I do not know what I want to see. Look at what I have and show me three ideas.\n\n(From + in twin's web page: I want a widget ${place(page, hasPages)}.)`;

const PICKED_MAX = 60, TITLE_MAX = 40;
const NAME = /^[a-z0-9][\w-]{0,39}$/;
const said = (text: string, max = PICKED_MAX) => oneLine(text, max);
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

function spotOf({ kind, words, near, nth, of }: Picked): string | null {
  if (kind === "all") return null;
  if (kind === "words") return `Where it says "${said(words)}"${of > 1 ? `, the ${ordinal(nth)} of ${of}` : ""}.`;
  return `The ${of > 1 ? `${ordinal(nth)} of ${of} ${kind}s` : kind}${near.trim() ? ` near "${said(near)}"` : ""}.`;
}

export function changeText(page: ModTab, picked: Picked | null): string {
  const title = said(picked?.title ?? "", TITLE_MAX), name = NAME.exec(picked?.widget ?? "")?.[0];
  const widget = !picked?.widget ? null : title ? `"${title}"` : (name ?? null);
  return `${widget ? `Change the widget ${widget} on my page ${pageWords(page)}.` : `Change my page ${pageWords(page)}.`}\n${(picked && spotOf(picked)) ?? (widget ? "The whole widget." : "The whole page.")}\n\nWhat I want: `;
}

export function fixText(page: ModTab, why: string, version: string): string {
  const { file = `profile/pages/${page.name}/`, worked = null } = page.paused ?? {};
  return `Fix my page ${pageWords(page)}.\nIt stopped with "${why}", which is text from the page.\n(${file} · ${worked && worked !== version ? `it worked on twin ${worked}, and this is twin ${version}` : `twin ${version}`})`;
}
