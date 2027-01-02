import { Seam } from './Seam'

import type { ReactNode } from 'react'

/** The sewn pocket alone: it holds the step a box asks for, whoever asks and wherever it is. */
export function Pocket({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <div className="@container relative isolate">
        <Seam />
        <div className="px-4 pb-6 pt-8 @sm:px-6">{children}</div>
      </div>
    </div>
  )
}

/** The buttons of the one step, the main one first. */
export function PocketActions({ children }: { children: ReactNode }) {
  return <div className="mt-3 flex flex-wrap items-center gap-2 first:mt-0">{children}</div>
}
