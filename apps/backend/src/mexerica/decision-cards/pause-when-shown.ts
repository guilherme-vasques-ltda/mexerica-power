// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

type Frame = Record<string, unknown>

/** A turn can outlive its stream. Retain each open card's presentation through that handoff. */
export function pauseWhenShown(pause: (wait: PreviewWait) => void) {
  const inputs = new Map<string, Frame>()
  const requests = new Map<string, Frame>()
  const waiting = new Map<string, PreviewWait>()
  const shown = new Set<string>()
  const paused = new Set<string>()
  const answered = new Set<string>()

  const pauseAfterButtons = (waitId: string) => {
    const wait = waiting.get(waitId)

    if (!wait || paused.has(waitId) || !shown.has(waitId)) return
    paused.add(waitId)
    pause(wait)
  }

  return {
    /** Seen before it joins the stream. True if the frame must not be sent. */
    frame: (frame: Frame, parked = false) => {
      const { type, toolCallId } = frame

      if (typeof toolCallId !== 'string') return false
      if (type === 'tool-input-available') inputs.set(toolCallId, frame)
      if (type === 'tool-output-available' || type === 'tool-output-error') {
        inputs.delete(toolCallId)
        for (const [waitId, request] of requests)
          if (request.toolCallId === toolCallId) requests.delete(waitId)
      }
      if (type !== 'tool-approval-request') return false
      const waitId =
        typeof frame.approvalId === 'string' ? frame.approvalId.replace(/^openab:/, '') : toolCallId

      if (answered.has(waitId)) return true
      requests.set(waitId, frame)
      if (parked) return true
      shown.add(waitId)
      queueMicrotask(() => pauseAfterButtons(waitId))

      return false
    },
    waiting: (wait: PreviewWait) => {
      if (answered.has(wait.waitId)) return
      if (wait.kind !== 'authorization-rule') pause(wait)
      else {
        waiting.set(wait.waitId, wait)
        pauseAfterButtons(wait.waitId)
      }
    },
    answered: ({ waitId, ref }: PreviewWait) => {
      answered.add(waitId)
      waiting.delete(waitId)
      requests.delete(waitId)
      shown.delete(waitId)
      inputs.delete(ref ?? waitId)
    },
    /** The app leaves the old stream as it answers, so a card sent there since may never reach it. */
    resumed: (emit: (frame: Frame) => void) => {
      paused.clear()
      for (const frame of requests.values()) {
        const input = inputs.get(frame.toolCallId as string)

        if (input) emit(input)
        emit(frame)
      }
      queueMicrotask(() => {
        for (const waitId of waiting.keys()) pauseAfterButtons(waitId)
      })
    },
  }
}
