export const Html = ({ as: As = "span", html, id }: { as?: "span" | "b" | "em"; html: string; id?: string }) => <As id={id} dangerouslySetInnerHTML={{ __html: html }} />;
