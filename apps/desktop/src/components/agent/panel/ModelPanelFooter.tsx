import clsx from 'clsx'

import { ModelEffortPanel } from './ModelEffortPanel'
import { ModelMenuFooter } from './ModelFooter'

import type { ComponentProps, ReactNode } from 'react'

/** Effort, fast mode and the picker's notes, pinned under the models. */
export function ModelPanelFooter({
  listsAbove,
  searchable,
  footer,
  rows,
  ...controls
}: ComponentProps<typeof ModelEffortPanel> & {
  /** There is a list of models, or an effort column, over this footer. */
  listsAbove: boolean
  searchable: boolean
  footer: Omit<ComponentProps<typeof ModelMenuFooter>, 'inPopover'>
  /** What Berga's new screen adds at the foot. */
  rows?: ReactNode
}) {
  const { effort, fast } = controls

  return (
    <>
      {(effort || fast) && (
        <div className={clsx(listsAbove && 'border-t border-line-control/60')}>
          <ModelEffortPanel {...controls} />
        </div>
      )}
      {footer.lines.length > 0 && (
        <div
          className={clsx(
            'px-1 pb-1',
            (listsAbove || fast) && 'border-t border-line-control/60 pt-1',
          )}
        >
          <ModelMenuFooter {...footer} inPopover={searchable} />
        </div>
      )}
      {rows}
    </>
  )
}
