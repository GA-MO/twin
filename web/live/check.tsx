import "../tokens.css";
import "./face.css";
import "./check.css";
import { createRoot } from "react-dom/client";
import type { Mood, OwnLook, Who } from "../../lib/looks.ts";
import { characterOf, MeContext, NOBODY } from "../me.ts";
import { Face } from "./Face.tsx";

const MOODS: Mood[] = ["look", "ask", "quiet", "done"];
const SIZES: [Who, number][] = [["twin", 200], ["worker", 120], ["agent", 120], ["twin", 30], ["worker", 30]];

const look = (await fetch("/look.json").then((r) => r.json())) as OwnLook;
const me = { ...NOBODY, look: look.id, looks: [look] };
const { name, helper } = characterOf(look.id, me.looks);

createRoot(document.getElementById("app")!).render(
  <MeContext value={me}>
    <main className="check">
      <h1>
        {name} with {helper}
      </h1>
      {MOODS.map((mood) => (
        <section key={mood}>
          <h2>{mood}</h2>
          {SIZES.map(([who, size]) => (
            <Face key={`${who} ${size}`} who={who} mood={mood} size={size} id={`${who} ${size}`} />
          ))}
        </section>
      ))}
    </main>
  </MeContext>,
);
