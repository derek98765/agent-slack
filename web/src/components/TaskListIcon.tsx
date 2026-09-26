/** Three rows, each a small square and a line: outlined squares, or filled with a bolder line when the rail item is active. */
export default function TaskListIcon({ size = 24, filled = false }: { size?: number; filled?: boolean }) {
  const rows = [5.5, 12, 18.5];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {rows.map((y) => (
        <g key={y}>
          <rect x="3.5" y={y - 1.75} width="3.5" height="3.5" rx="0.9" strokeWidth={1.4} fill={filled ? 'currentColor' : 'none'} />
          <path d={`M10.5 ${y}H20.5`} strokeWidth={filled ? 2.2 : 1.6} />
        </g>
      ))}
    </svg>
  );
}
