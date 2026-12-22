const SAFE = /^(https?:|mailto:)/i;

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function toHtml(markdown: string): string {
  if (typeof Bun.markdown === "undefined") return `<pre>${escape(markdown)}</pre>`;
  const raw = Bun.markdown.html(markdown, { noHtmlBlocks: true, noHtmlSpans: true, tables: true, tasklists: true, strikethrough: true, autolinks: true });
  return new HTMLRewriter()
    .on("a", {
      element(e) {
        const href = e.getAttribute("href") ?? "";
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
}
