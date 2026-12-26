import type { ReactNode } from "react";

export function Failed({ why, retry }: { why: string; retry(): void }) {
  return (
    <div className="state" role="alert">
      <h2>This page could not load.</h2>
      <p>{why}</p>
      <button className="btn main" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Problem({ why, retry }: { why: string; retry(): void }) {
  return (
    <div className="problem" role="alert">
      <span>{why}</span>
      <button className="link" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Empty({ title, note = null, children }: { title: string; note?: string | null; children: ReactNode }) {
  return (
    <div className="state">
      <h2>{title}</h2>
      <p>{children}</p>
      {note && <p className="note">{note}</p>}
    </div>
  );
}

export const Bone = ({ w, h = 14 }: { w: number | string; h?: number }) => <span className="bone" style={{ width: w, height: h }} />;
