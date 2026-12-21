// Original clean-room implementation for Mexerica (MEP-1572).
import { centerInScroller, flashElement } from '../../components/agent/panel/chatTarget'

import { isLatestClick } from './clickToken.ts'
import { realTimers } from './timers.ts'

import type { Timers } from './timers.ts'

const POLL_MS = 100
const GIVE_UP_MS = 3000

const quoted = (id: string) => id.replace(/["\\]/g, '\\$&')

/**
 * Once the Inbox has drawn the open question: its row in the list and its card get the ring, and
 * the card takes focus, so a keyboard or screen reader lands on it. A newer click stops it.
 */
export function revealInboxQuestion(
  requestId: string,
  click: number,
  timers: Timers = realTimers,
  waited = 0,
) {
  if (!isLatestClick(click)) return
  const card = document.querySelector<HTMLElement>(`[data-inbox-card="${quoted(requestId)}"]`)

  if (!card) {
    if (waited < GIVE_UP_MS)
      timers.setTimeout(
        () => revealInboxQuestion(requestId, click, timers, waited + POLL_MS),
        POLL_MS,
      )

    return
  }
  const row = document.querySelector<HTMLElement>(`[data-inbox-question="${quoted(requestId)}"]`)

  if (row) {
    centerInScroller(row, document.body)
    flashElement(row)
  }
  flashElement(card)
  card.focus({ preventScroll: true })
}
