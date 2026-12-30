import { useLayoutEffect, useRef } from 'react'

import { requestStepPriority } from './delivery-model'

import type { RefObject } from 'react'
import type { RequestStep } from './delivery-model'

function revealWithin(element: HTMLElement) {
  const scroller = element.closest<HTMLElement>('[data-berga-detail-scroll]')

  element.focus({ preventScroll: true })
  if (!scroller) return

  const target = element.getBoundingClientRect()
  const viewport = scroller.getBoundingClientRect()

  if (target.top < viewport.top || target.top > viewport.bottom || target.bottom > viewport.bottom)
    scroller.scrollTop += target.top - viewport.top - 12
}

/** Pick a reading position at entry. Updates can change the shortcut, but never take focus. */
export function useDeliveryFocus(
  identity: string,
  enabled: boolean,
  steps: readonly RequestStep[],
  initialStep: RefObject<number | undefined>,
  autoFocus: boolean,
) {
  const region = useRef<HTMLElement>(null)
  const opened = useRef<string | undefined>(undefined)
  const lastStep = useRef<number | undefined>(undefined)
  const { pending, result } = requestStepPriority(steps)

  function goToStep(index: number) {
    const item = region.current?.querySelector<HTMLElement>(
      `[data-berga-focus-step="${String(index)}"]`,
    )

    if (!item) return
    revealWithin(item)
    lastStep.current = index
  }

  useLayoutEffect(() => {
    if (!enabled || opened.current === identity) return
    const focus = autoFocus || opened.current !== undefined

    opened.current = identity
    if (!focus) return
    lastStep.current = undefined
    const target = initialStep.current ?? (pending[0] ?? result)?.index

    initialStep.current = undefined
    if (target !== undefined) goToStep(target)
    else if (region.current) revealWithin(region.current)
  })

  function remember(element: HTMLElement) {
    const item = element.closest<HTMLElement>('[data-berga-focus-step]')

    if (item) lastStep.current = Number(item.dataset.bergaFocusStep)
  }

  function goToPending() {
    const next = pending.findIndex((step) => step.index === lastStep.current) + 1
    const target = pending[next % pending.length]

    if (target) goToStep(target.index)
  }

  return { region, goToStep, goToPending, remember, hasPending: enabled && pending.length > 0 }
}
