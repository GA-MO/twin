import type { ModTab } from "../../lib/web/types.ts";

const quoted = (text: string) => text.replaceAll('"', "'");
export const pageWords = ({ name, title }: { name: string; title: string }) => (title.toLowerCase() === name ? quoted(title) : `${quoted(title)} (${name})`);

const place = (page: ModTab | undefined, hasPages: boolean) => (page ? `on my page ${pageWords(page)}` : hasPages ? "on a new page of my own" : "on the web page");

export const wishText = (wish: string, page: ModTab | undefined, hasPages: boolean) =>
  `${wish}\n\n(From + in twin's web page: I want to see this ${place(page, hasPages)}. Draw three for me to pick from first.)`;

export const ideasText = (page: ModTab | undefined, hasPages: boolean) =>
  `I do not know what I want to see. Look at what I have and show me three ideas.\n\n(From + in twin's web page: I want a widget ${place(page, hasPages)}.)`;

export type Pointed = { widget: string | null; words: string; place: string };
export function changeText(page: ModTab, { widget, words, place: at }: Pointed): string {
  const spot = words ? `Where it says "${words}"${at && ` (${at})`}.` : at ? `This part: ${at}.` : widget ? "The whole widget." : "The whole page.";
  return `${widget ? `Change the widget ${widget} on my page ${pageWords(page)}.` : `Change my page ${pageWords(page)}.`}\n${spot}\n\nWhat I want: `;
}

export function fixText(page: ModTab, why: string, version: string): string {
  const { file = `profile/pages/${page.name}/`, worked = null } = page.paused ?? {};
  return `Fix my page ${pageWords(page)}.\nIt stopped with "${why}", which is text from the page.\n(${file} · ${worked && worked !== version ? `it worked on twin ${worked}, and this is twin ${version}` : `twin ${version}`})`;
}
