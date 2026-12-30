import { useLayoutEffect, useRef } from 'react'

/** Restore focus to the row that opened the detail, including layouts that replace the row. */
export function useRequestReturnFocus(requestId: string | undefined) {
  const container = useRef<HTMLDivElement>(null)
  const opened = useRef<string | undefined>(undefined)

  useLayoutEffect(() => {
    if (requestId) {
      opened.current = requestId

      return
    }
    if (!opened.current) return
    const trigger = Array.from(
      container.current?.querySelectorAll<HTMLElement>('[data-berga-request-trigger]') ?? [],
    ).find((element) => element.dataset.bergaRequestTrigger === opened.current)

    opened.current = undefined
    trigger?.focus({ preventScroll: true })
  }, [requestId])

  return container
}
