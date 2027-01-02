// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { ReactNode } from 'react'

/** What hangs below the bar: what the person has to answer, or the whole conversation when open. */
export function BarBody({
  open,
  state,
  onClearInk,
  children,
}: {
  open: boolean
  state: string
  /** Set only while there are drawings to clear and room to say so. */
  onClearInk?: () => void
  children: ReactNode
}) {
  return (
    <div
      data-bar-body={open ? 'open' : 'needs'}
      data-state={state}
      className="max-w-full pb-1 empty:hidden"
    >
      {onClearInk && (
        <Button variant="secondary" size="xs" className="mx-3 my-1" onClick={onClearInk}>
          {sky('Clear drawings')}
        </Button>
      )}
      {children}
    </div>
  )
}
