import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

/**
 * A card that parks the turn closes its stream. Its request is on record before its buttons are
 * sent, so a turn that closed at once could drop them and leave nobody able to answer: the pause
 * waits for the buttons. Without them the stream stays open and the request ends by its deadline.
 */
export function pauseWhenShown(pause: (wait: PreviewWait) => void) {
  const shown = new Set<unknown>()
  const held = new Map<unknown, PreviewWait>()

  return {
    /** Seen just before it joins the stream, so the pause comes right after. */
    frame: ({ type, toolCallId }: Record<string, unknown>) => {
      if (type !== 'tool-approval-request') return
      shown.add(toolCallId)
      queueMicrotask(() => {
        const wait = held.get(toolCallId)

        if (held.delete(toolCallId) && wait) pause(wait)
      })
    },
    waiting: (wait: PreviewWait) => {
      if (wait.kind !== 'authorization-rule' || shown.has(wait.waitId)) pause(wait)
      else held.set(wait.waitId, wait)
    },
    /** Answered some other way before the buttons came: nothing is left to pause for. */
    answered: ({ waitId }: PreviewWait) => {
      held.delete(waitId)
    },
  }
}
