const STARS = [
  { x: 24, y: -1, r: 3.4, late: 0 },
  { x: 35, y: -5, r: 2.7, late: 0.6 },
  { x: 44, y: 0, r: 3.1, late: 1.2 },
];

const pointsOf = (x: number, y: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const far = i % 2 ? r / 2 : r;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    return `${(x + far * Math.cos(a)).toFixed(2)},${(y + far * Math.sin(a)).toFixed(2)}`;
  }).join(" ");

export const Stars = () => (
  <svg viewBox="0 0 64 64" className="dizzy">
    {STARS.map(({ x, y, r, late }) => (
      <polygon key={x} points={pointsOf(x, y, r)} style={{ animationDelay: `-${late}s` }} />
    ))}
  </svg>
);
