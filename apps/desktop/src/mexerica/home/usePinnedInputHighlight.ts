// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useLayoutEffect, useRef } from 'react'

import type { Item } from '../../components/sidebar/types'

const HIGHLIGHT_MS = 1_600
const ATTRIBUTE = 'data-input-highlight'

type SeenPin = {
  button: HTMLButtonElement
  waiting: boolean
  visibleSince: number
  clear?: () => void
}
type Snapshot = { teamId: string; pins: Map<string, SeenPin> }

function highlight(button: HTMLButtonElement) {
  button.setAttribute(ATTRIBUTE, 'true')
  const timer = setTimeout(() => button.removeAttribute(ATTRIBUTE), HIGHLIGHT_MS)

  return () => {
    clearTimeout(timer)
    button.removeAttribute(ATTRIBUTE)
  }
}

/** Colors an already visible pin briefly, without changing its content or moving its button. */
export function usePinnedInputHighlight(
  teamId: string,
  pins: readonly Item[],
  visible: boolean,
  zone: HTMLElement | null,
) {
  const previous = useRef<Snapshot | null>(null)
  const reset = useCallback(() => {
    for (const pin of previous.current?.pins.values() ?? []) pin.clear?.()
    previous.current = null
  }, [])

  useLayoutEffect(() => reset, [reset])

  useLayoutEffect(() => {
    const observe = () => {
      if (previous.current?.teamId !== teamId) reset()
      if (!zone || !visible || document.visibilityState !== 'visible' || !document.hasFocus()) {
        reset()

        return
      }

      const before = previous.current?.pins
      const now = Date.now()
      const seen = new Map<string, SeenPin>()
      const buttons = new Map(
        [...zone.querySelectorAll<HTMLButtonElement>('[data-bot-pin-key]')].map((button) => [
          button.dataset.botPinKey,
          button,
        ]),
      )

      for (const pin of pins) {
        if (!pin.bot && !pin.botChannelOf) continue
        const button = buttons.get(pin.key)

        if (!button) continue
        const last = before?.get(pin.key)
        const prior = last?.button === button ? last : undefined
        const visibleSince = prior?.visibleSince ?? now
        const waiting = pin.dot === 'waiting'
        const current: SeenPin = { button, waiting, visibleSince }

        // A listing can arrive after focus returns with a question asked while it was away.
        if (waiting && prior?.waiting === false && (pin.inputRequestedAt ?? now) >= visibleSince)
          current.clear = highlight(button)
        else if (waiting && prior?.waiting) current.clear = prior.clear
        seen.set(pin.key, current)
      }
      for (const [key, prior] of before ?? []) {
        if (prior.clear !== seen.get(key)?.clear) prior.clear?.()
      }
      previous.current = { teamId, pins: seen }
    }
    const resume = () => {
      reset()
      observe()
    }

    observe()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('blur', reset)
    window.addEventListener('focus', resume)

    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('blur', reset)
      window.removeEventListener('focus', resume)
    }
  }, [teamId, pins, visible, zone, reset])
}
