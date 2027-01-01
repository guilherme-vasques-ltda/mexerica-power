// The small marks of the book: the project's fruit, its chapters around a wheel and the
// three line kinds that say how one page relates to another.
import type { RelationKind } from './book'

export function Gomo({ size = 24 }: { size?: number }) {
  return (
    <svg className="shrink-0" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path className="wiki-gomo-body" d="M3 11h26a13 13 0 0 1-26 0Z" />
      <path
        className="wiki-gomo-seg"
        d="M6 13h8.6v8.2A10 10 0 0 1 6 13Zm11.4 0H26a10 10 0 0 1-8.6 8.2Z"
      />
      <path className="wiki-gomo-leaf" d="M16 10c0-4 2.6-6.4 7-6.6C22.8 7.6 20.4 10 16 10Z" />
    </svg>
  )
}

export function Wheel({
  chapters,
  current,
  size = 20,
}: {
  chapters: number
  current: (index: number) => boolean
  size?: number
}) {
  const count = Math.max(1, chapters)
  const width = (2 * Math.PI) / count
  const point = (radius: number, angle: number) =>
    `${(18 + radius * Math.cos(angle)).toFixed(2)} ${(18 + radius * Math.sin(angle)).toFixed(2)}`
  const edge = size < 30 ? 0.05 : 0.08

  return (
    <svg
      className="wiki-wheel shrink-0"
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden="true"
    >
      <circle className="wiki-wheel-rim" cx="18" cy="18" r="17" />
      {Array.from({ length: count }, (_, index) => {
        const from = index * width - Math.PI / 2 + edge
        const to = (index + 1) * width - Math.PI / 2 - edge

        return (
          <path
            key={index}
            className={current(index) ? 'on' : undefined}
            d={`M${point(1.6, (from + to) / 2)} L${point(14.6, from)} A14.6 14.6 0 0 1 ${point(14.6, to)}Z`}
          />
        )
      })}
    </svg>
  )
}

export function RelationLine({ kind }: { kind: RelationKind }) {
  return (
    <svg className="wiki-dash shrink-0" viewBox="0 0 18 8" aria-hidden="true">
      <path className={`cd k-${kind}`} d="M1 4H17" />
    </svg>
  )
}
