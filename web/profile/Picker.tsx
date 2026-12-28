import { type CSSProperties, useEffect, useRef, useState } from "react";
import { LOOKS, type Mood } from "../../lib/looks.ts";
import { Face } from "../live/Face.tsx";
import { characterOf, useCharacter, useChooseLook, useMe } from "../me.ts";

const CLOSE_MS = 180;
const SHOWN_ON_BUTTON = 3;
const MOODS: { mood: Mood; name: string }[] = [
  { mood: "work", name: "Working" },
  { mood: "ask", name: "Asks you" },
  { mood: "done", name: "Done" },
];

export const shineOf = (shine: string): CSSProperties & Record<`--${string}`, string> => ({ "--shine": shine });

export function Duo({ look }: { look: string }) {
  return (
    <div className="duo">
      <Face who="twin" mood="look" size={200} id={look} look={look} />
      <Face who="worker" mood="look" size={88} id={`${look} worker`} look={look} />
    </div>
  );
}

function Why({ why }: { why: string | null }) {
  return (
    why && (
      <p className="why" role="alert">
        {why}
      </p>
    )
  );
}

function Tiles({ ids, look, onPick }: { ids: readonly string[]; look: string; onPick(next: string): void }) {
  const { looks } = useMe();
  return (
    <div className="picker-tiles">
      {ids.map((id) => (
        <button key={id} aria-pressed={id === look} onClick={() => id !== look && onPick(id)}>
          <span>
            <Face who="twin" mood="look" size={100} id={id} look={id} motion="still" />
            <Face who="worker" mood="look" size={42} id={`${id} worker`} look={id} motion="still" />
          </span>
          <b>{characterOf(id, looks).name}</b>
        </button>
      ))}
    </div>
  );
}

type SheetProps = { why: string | null; onPick(next: string): void; onClose(): void };

function Sheet({ why, onPick, onClose }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { name: owner, looks } = useMe();
  const { id: look, name, helper, shine } = useCharacter();

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
  }, []);

  const close = () => {
    dialog.current?.close();
    setTimeout(onClose, CLOSE_MS);
  };

  return (
    <dialog
      ref={dialog}
      className="picker"
      aria-labelledby="picker-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="picker-in" style={shineOf(shine)}>
        <section className="picker-stage">
          <Duo key={look} look={look} />
          <p className="name" aria-live="polite">
            {name}
          </p>
          <p>{helper ? `with ${helper} for the work` : "with its own workers"}</p>
          <ul>
            {MOODS.map((m) => (
              <li key={m.mood}>
                <Face who="worker" mood={m.mood} size={56} id={m.mood} look={look} />
                {m.name}
              </li>
            ))}
          </ul>
        </section>
        <section className="picker-choices">
          <header>
            <h2 id="picker-title">Choose a character</h2>
            <button className="btn plain small" onClick={close}>
              Close
            </button>
            <Why why={why} />
          </header>
          {looks.length > 0 && <h3>Made for you by {owner}</h3>}
          {looks.length > 0 && <Tiles ids={looks.map((l) => l.id)} look={look} onPick={onPick} />}
          {looks.length > 0 && <h3>Come with twin</h3>}
          <Tiles ids={LOOKS} look={look} onPick={onPick} />
        </section>
      </div>
    </dialog>
  );
}

export function Picker() {
  const { looks, canAct } = useMe();
  const { id: look } = useCharacter();
  const choose = useChooseLook();
  const [isOpen, setOpen] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pick = async (next: string) => setWhy(await choose(next));
  const open = () => {
    setWhy(null);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      <button ref={button} className="btn change" disabled={!canAct} onClick={open}>
        <span>
          {[...looks.map((l) => l.id), ...LOOKS]
            .filter((l) => l !== look)
            .slice(0, SHOWN_ON_BUTTON)
            .map((l) => (
              <Face key={l} who="twin" mood="look" size={30} id={l} look={l} motion="still" />
            ))}
        </span>
        Change character
      </button>
      {isOpen ? <Sheet why={why} onPick={(next) => void pick(next)} onClose={close} /> : <Why why={why} />}
    </>
  );
}
