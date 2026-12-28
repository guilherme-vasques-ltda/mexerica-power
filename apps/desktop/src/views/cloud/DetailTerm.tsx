import type { ReactNode } from 'react'

/** The label side of a detail panel's description list. */
export function DetailTerm({ children }: { children: ReactNode }) {
  return (
    <dt className="text-tertiary uppercase tracking-wider self-baseline text-[11px]">{children}</dt>
  )
}
