import { ownName } from "../note-shape.ts";
import { namesIn } from "./media.ts";
import type { Doc, Media } from "./types.ts";
import { fileUrl } from "./urls.ts";

const SAFE = /^(https?:|mailto:)/i;

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const opens = (at: number) => ({ type: "button", class: "link", "data-media": String(at) });

export type Attached = { note: string; names: string[]; media?: Media[]; docs?: Doc[]; titleOf?(file: string): string | null };

const NOTE_NAMED = /(?<![\w/.-])(?:notes\/)?(\d{4}-\d{2}-\d{2}-[^\s/,()[\]|`"'<>*{}]+?\.md)\b|\[\[(\d{4}-\d{2}-\d{2}-[^\]\s/]+)\]\]/g;
const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };

const plain = (attribute: string) => attribute.replace(/&(?:lt|gt|quot|#39|amp);/g, (e) => ENTITIES[e]!);
const noteUrl = (file: string) => `/notes?note=${encodeURIComponent(file)}`;

function linkNames(html: string, { note, names, docs = [], titleOf }: Attached): string {
  const escaped = names.map(escape);
  const papers = new Map(docs.filter((d) => d.kind !== "csv").map((d) => [escape(d.name), d]));
  const pattern = namesIn(html, [...escaped, ...papers.keys()], note);
  const toFile = (whole: string, name: string) => {
    const paper = papers.get(name);
    return paper ? `<a class="link" href="${fileUrl(note, paper)}" target="_blank" rel="noreferrer">${whole}</a>` : `<button type="button" class="link" data-media="${escaped.indexOf(name)}">${whole}</button>`;
  };
  const toNote = (whole: string, named: string | undefined, stem: string | undefined) => {
    const file = named ?? `${stem}.md`;
    const title = titleOf?.(file) ?? null;
    return title === null ? whole : `<a class="to-note" data-note="${escape(file)}" href="${noteUrl(file)}">${escape(title)}</a>`;
  };
  let links = 0;
  return new HTMLRewriter()
    .on("a, button", {
      element(e) {
        links++;
        e.onEndTag(() => void links--);
      },
    })
    .onDocument({
      text(t) {
        if (links || !t.text) return;
        const notes = (text: string) => (titleOf ? text.replace(NOTE_NAMED, toNote) : text);
        let linked = "";
        let last = 0;
        for (const m of pattern ? t.text.matchAll(pattern) : []) {
          linked += notes(t.text.slice(last, m.index)) + toFile(m[0], m[1]!);
          last = m.index + m[0].length;
        }
        linked += notes(t.text.slice(last));
        if (linked !== t.text) t.replace(linked, { html: true });
      },
    })
    .transform(html);
}

export function toHtml(markdown: string, attached: Attached | null = null): string {
  if (typeof Bun.markdown === "undefined") return `<pre>${escape(markdown)}</pre>`;
  const raw = Bun.markdown.html(markdown, { noHtmlBlocks: true, noHtmlSpans: true, tables: true, tasklists: true, strikethrough: true, autolinks: true });
  const html = new HTMLRewriter()
    .on("a", {
      element(e) {
        const href = e.getAttribute("href") ?? "";
        const at = attached?.names.findIndex((n) => href === escape(n) || href === escape(encodeURI(n))) ?? -1;
        if (at >= 0) {
          e.tagName = "button";
          e.removeAttribute("href");
          for (const [name, value] of Object.entries(opens(at))) e.setAttribute(name, value);
          return;
        }
        const named = attached ? ownName(plain(href), attached.note) : "";
        if (attached?.titleOf?.(named)) {
          e.setAttribute("class", "to-note");
          e.setAttribute("data-note", named);
          return void e.setAttribute("href", noteUrl(named));
        }
        const paper = attached?.docs?.find((d) => d.kind !== "csv" && d.name === named);
        if (attached && paper) e.setAttribute("href", fileUrl(attached.note, paper));
        else if (!SAFE.test(href)) return void e.removeAttribute("href");
        e.setAttribute("target", "_blank");
        e.setAttribute("rel", "noreferrer");
      },
    })
    .on("img", {
      element(e) {
        const alt = e.getAttribute("alt") ?? "";
        const name = attached ? ownName(plain(e.getAttribute("src") ?? ""), attached.note) : "";
        const at = attached?.media?.findIndex((m) => m.name === name && m.kind === "image") ?? -1;
        const media = attached?.media?.[at];
        if (!attached || !media) return void e.replace(alt);
        const said = escape(plain(alt));
        e.replace(`<button type="button" class="placed" data-media="${at}" aria-label="Open ${said || escape(name)}"><img src="${fileUrl(attached.note, media)}" alt="" loading="lazy">${said && `<span>${said}</span>`}</button>`, { html: true });
      },
    })
    .on("table", {
      element(e) {
        e.before('<div class="scroll">', { html: true });
        e.after("</div>", { html: true });
      },
    })
    .transform(raw);
  return attached ? linkNames(html, attached) : html;
}

export const toPlain = (html: string): string => plain(html.replace(/<[^>]*>/g, ""));

export function toInline(text: string, attached: Attached | null = null): string {
  const inside = text && toHtml(text, attached).trim().match(/^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>$/)?.[1];
  return inside || escape(text);
}
