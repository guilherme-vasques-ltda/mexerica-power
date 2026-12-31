import clsx from 'clsx'

import type { PartStatus } from './delegation'

const CENTER = 18
const GAP = 0.09

const point = (radius: number, angle: number) =>
  `${(CENTER + radius * Math.cos(angle)).toFixed(2)} ${(CENTER + radius * Math.sin(angle)).toFixed(2)}`

/** One citrus segment, or the whole slice when the request has a single part. */
function segment(index: number, total: number): string {
  if (total === 1) return 'M18 4.6a13.4 13.4 0 1 1 0 26.8a13.4 13.4 0 1 1 0-26.8Z'
  const width = (2 * Math.PI) / total
  const from = index * width - Math.PI / 2 + GAP
  const to = (index + 1) * width - Math.PI / 2 - GAP

  return `M${point(2.6, (from + to) / 2)} L${point(13.4, from)} A13.4 13.4 0 0 1 ${point(13.4, to)}Z`
}

function fill(status: PartStatus): string {
  if (status === 'done') return 'fill-line-brand'
  if (status === 'running') return 'fill-line-brand/45'
  if (status === 'waiting') return 'fill-status-attention'

  return status === 'failed' || status === 'blocked' ? 'fill-status-danger' : 'fill-line-control'
}

/** The request as an orange slice, one segment per part. The words beside it say the same. */
export function ProgressWheel({ statuses }: { statuses: readonly PartStatus[] }) {
  return (
    <svg viewBox="0 0 36 36" className="size-9 shrink-0" aria-hidden="true" focusable="false">
      <circle cx="18" cy="18" r="16.5" fill="none" strokeWidth="2" className="stroke-line-brand" />
      {statuses.map((status, index) => (
        <path
          key={index}
          d={segment(index, statuses.length)}
          className={clsx('transition-colors motion-reduce:transition-none', fill(status))}
        />
      ))}
    </svg>
  )
}
