import { useCallback, useEffect, useRef } from 'react'

import { isMac } from '../../../lib/platform'
import { isComposingKey } from '../../../mexerica/composer-send/mode'
import { readComposerSendKeyMode } from '../../../mexerica/composer-send/preference'

import { decisionsHeld } from './decisionHold'
import { decisionKey, focusedBoxHasText } from './decisionKeys'
import { composerOf, ownsShortcut } from './modelSelectorParts'
import { justShown, onlyThisPress, samePress } from './onePress'

import type { DecisionKey } from './decisionKeys'
import type { RefObject } from 'react'

/** Cards mark their root with this while they wait on the user. */
const LIVE_CARD = '[data-decision-card]'

/**
 * Binds the keys of a card waiting on the user while its panel has focus, or
 * while it is the only such card on screen. `act` runs an action and hands the
 * caret back to the composer, since the card's buttons unmount under it.
 */
export function useDecisionKeys(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  onKey: (key: DecisionKey) => boolean,
) {
  const latest = useRef(onKey)

  useEffect(() => {
    latest.current = onKey
  })

  const act = useCallback(
    (run: () => unknown, event?: KeyboardEvent) => {
      const box = composerOf(ref.current)?.querySelector<HTMLElement>('[aria-label="Message"]')

      if (run() === false) return false
      onlyThisPress(event)
      window.requestAnimationFrame(() => box?.focus({ preventScroll: true }))

      return true
    },
    [ref],
  )

  useEffect(() => {
    if (!enabled) return
    const shownAt = performance.now()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || isComposingKey(event, false)) return
      const card = ref.current
      const active = document.activeElement
      const composerOwnsEnter =
        event.key === 'Enter' &&
        active?.matches('.atlas-composer') === true &&
        readComposerSendKeyMode() === 'enter-for-newline'
      const key = decisionKey(event, isMac, focusedBoxHasText(active), composerOwnsEnter)

      if (!key || event.defaultPrevented || !card || !ownsShortcut(card, LIVE_CARD)) return
      const early = decisionsHeld() || samePress(event) || justShown(shownAt)

      if (!early && !act(() => latest.current(key), event)) return
      // Capture phase, so the composer's Enter doesn't also send; first live card wins.
      event.preventDefault()
      event.stopImmediatePropagation()
    }

    window.addEventListener('keydown', onKeyDown, true)

    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [enabled, act, ref])

  return act
}
