import { TriangleAlert } from 'lucide-react'
import { Fragment } from 'react'

import type { ReactNode } from 'react'

/** What "View details" opens: a name and what it is, side by side, or stacked when narrow. */
export function PocketFacts({ facts }: { facts: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1 @sm:grid-cols-[fit-content(40%)_minmax(0,1fr)]">
      {facts.map(([name, value]) => (
        <Fragment key={name}>
          <dt className="min-w-0 text-secondary [overflow-wrap:anywhere]">{name}</dt>
          <dd className="min-w-0 mb-1 break-words text-main @sm:mb-0">
            {typeof value === 'string' ? <bdi>{value}</bdi> : value}
          </dd>
        </Fragment>
      ))}
    </dl>
  )
}

/** What went wrong with the step, beside it, and what is still there. */
export function PocketError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-2 flex items-start gap-1.5 text-[13px] text-main">
      <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-status-danger" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}
