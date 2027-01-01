import { useId, useLayoutEffect, useState } from 'react'

import { follow } from './visualFollow'

import type { Block } from './visualDocument'
import type { RefObject } from 'react'

type Held = {
  element: HTMLElement
  to: { id: number; field: string } | null
  selection: [number, number, 'forward' | 'backward' | 'none'] | null
}

/** Keeps the focus and the selection on what had them when the text changes from outside, and drops
 *  the focus when that cannot be found, so the next keys change nothing. */
export function useFollowFocus(root: RefObject<HTMLDivElement | null>) {
  const scope = useId()
  const [held, setHeld] = useState<Held | null>(null)

  useLayoutEffect(() => {
    if (!held) return
    const { element, to, selection } = held
    const field =
      to &&
      root.current?.querySelector<HTMLTextAreaElement>(
        `[data-block="${String(to.id)}"] [data-field="${to.field}"]`,
      )

    if (!field) element.blur()
    // The same element keeps its selection and any text being composed.
    else if (field !== document.activeElement) {
      field.focus()
      if (selection) field.setSelectionRange(...selection)
    }
  }, [held, root])

  /** Call while rendering, before the new blocks reach the screen. */
  function hold(before: Block[], after: Block[]) {
    const element = document.activeElement as HTMLTextAreaElement | null
    const block = element?.closest<HTMLElement>(`[data-visual="${scope}"] [data-block]`)

    if (!element || !block) return
    const { field } = element.dataset
    const { selectionStart, selectionEnd, selectionDirection } = element

    setHeld({
      element,
      to: field ? follow(before, after, Number(block.dataset.block), field) : null,
      selection:
        typeof selectionStart === 'number'
          ? [selectionStart, selectionEnd, selectionDirection]
          : null,
    })
  }

  return { scope, hold }
}
