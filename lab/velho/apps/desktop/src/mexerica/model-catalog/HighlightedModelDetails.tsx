import { useImperativeHandle, useState } from 'react'

import { ModelDetailsButton } from './ModelDetails'

import type { ModelChoice } from './match'
import type { Popover } from '@base-ui/react/popover'
import type { Ref } from 'react'

/** The card's button beside the search. It keeps the highlight, so moving over the list redraws only this. */
export function HighlightedModelDetails({
  report,
  handle,
  visible,
  byValue,
  current,
}: {
  report: Ref<(value?: string) => void>
  handle: Popover.Handle<ModelChoice>
  visible: readonly string[]
  byValue: ReadonlyMap<string, ModelChoice>
  current?: string
}) {
  const [highlighted, setHighlighted] = useState<string>()

  // An open card stays on the model it was opened for.
  useImperativeHandle(
    report,
    () => (next) => {
      if (!handle.isOpen) setHighlighted(next)
    },
    [handle],
  )
  const value =
    visible.find((item) => item === highlighted) ??
    visible.find((item) => item === current) ??
    (visible.length === 1 ? visible[0] : undefined)
  const choice = value === undefined ? undefined : byValue.get(value)

  return choice && <ModelDetailsButton choice={choice} handle={handle} />
}
