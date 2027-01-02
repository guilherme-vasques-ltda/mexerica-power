import { useEffect, useState } from 'react'

import type { ChatImageProgressEvent } from '../../../shared/mexerica/chat-image-advanced'

type Subscribe = (receive: (event: ChatImageProgressEvent) => void) => () => void
export type ChatImageVisualProgress = Omit<ChatImageProgressEvent, 'partialImageBytes'> & {
  previewUrl?: string
}

export function useChatImageProgress(approvalId?: string, subscribe?: Subscribe) {
  const [current, update] = useState<{ source: Subscribe; progress: ChatImageVisualProgress }>()

  useEffect(() => {
    if (!approvalId || !subscribe) return
    let active = true
    let previewUrl: string | undefined
    let elapsed = 0
    const stop = subscribe((event) => {
      if (
        !active ||
        event.approvalId !== approvalId ||
        !Number.isFinite(event.elapsedMs) ||
        event.elapsedMs < elapsed
      )
        return

      elapsed = event.elapsedMs
      if (event.stage === 'rendering_preview' && event.partialImageBytes.byteLength) {
        const next = URL.createObjectURL(new Blob([event.partialImageBytes], { type: 'image/png' }))

        if (previewUrl) URL.revokeObjectURL(previewUrl)
        previewUrl = next
      }
      update({
        source: subscribe,
        progress: {
          approvalId,
          stage: event.stage,
          elapsedMs: elapsed,
          percent:
            typeof event.percent === 'number' && event.percent >= 0 && event.percent <= 100
              ? event.percent
              : undefined,
          previewUrl,
        },
      })
    })

    return () => {
      active = false
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      stop()
    }
  }, [approvalId, subscribe])

  return current && current.source === subscribe && current.progress.approvalId === approvalId
    ? current.progress
    : undefined
}
