import { namesIn } from "./media.ts";

const SAFE = /^(https?:|mailto:)/i;

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const opens = (at: number) => ({ type: "button", class: "link", "data-media": String(at) });

type Attached = { note: string; names: string[] };

function linkNames(html: string, { note, names }: Attached): string {
  const escaped = names.map(escape);
  const pattern = namesIn(html, escaped, note);
  if (!pattern) return html;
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
        const linked = t.text.replace(pattern, (whole, name: string) => `<button type="button" class="link" data-media="${escaped.indexOf(name)}">${whole}</button>`);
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
        if (!SAFE.test(href)) return void e.removeAttribute("href");
        e.setAttribute("target", "_blank");
        e.setAttribute("rel", "noreferrer");
      },
    })
    .on("img", {
      element(e) {
        e.replace(e.getAttribute("alt") ?? "");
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

export function toInline(text: string, attached: Attached | null = null): string {
  const inside = text && toHtml(text, attached).trim().match(/^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>$/)?.[1];
  return inside || escape(text);
}
