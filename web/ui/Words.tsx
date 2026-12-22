import type { Spoken } from "../../lib/web/types.ts";

export function Words({ title, spoken, isLate = false }: { title: string; spoken: Spoken; isLate?: boolean }) {
  return (
    <section className={isLate ? "words late" : "words"}>
      <h2>{title}</h2>
      <div>
        {spoken.text && <p>{spoken.text}</p>}
        {spoken.list.length > 0 && (
          <ol>
            {spoken.list.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
