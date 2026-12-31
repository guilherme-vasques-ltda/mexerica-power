// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const CENTER = 10
const RADIUS = 7

const point = (turn: number) => {
  const angle = (turn - 0.25) * 2 * Math.PI

  return `${(CENTER + RADIUS * Math.cos(angle)).toFixed(2)} ${(CENTER + RADIUS * Math.sin(angle)).toFixed(2)}`
}

/** A slice of tangerine with one segment per step. The words beside it carry the meaning. */
export function CitrusProgress({ done, total }: { done: number; total: number }) {
  return (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden>
      <circle
        cx={CENTER}
        cy={CENTER}
        r={9}
        fill="none"
        strokeWidth={1.5}
        className="stroke-line-brand"
      />
      {Array.from({ length: total }, (_, index) => (
        <path
          key={index}
          d={`M${String(CENTER)} ${String(CENTER)}L${point(index / total)}A${String(RADIUS)} ${String(RADIUS)} 0 0 1 ${point((index + 1) / total)}Z`}
          strokeWidth={1.25}
          strokeLinejoin="round"
          className={`stroke-surface-sheet ${index < done ? 'fill-line-brand' : 'fill-surface-sunken'}`}
        />
      ))}
    </svg>
  )
}
