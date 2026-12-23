import { SETTLE_MAX_MS } from './turns'
import { SAID } from './words'

import type { Ask } from './asks'
import type { ChatBridge } from './chat'
import type { Router } from './router'
import type { Clock, TurnLedger, Utterance } from './turns'

export type OperatorOptions = {
  chat: ChatBridge
  router: Router
  owner: { userId: string; sessionId: string }
  language: string
  /** Tells the app a card waits, by the id voice knows it by. */
  card: (message: { id: string; canAllowByVoice: boolean }) => void
  end: (reason: 'goodbye') => void
  wordTimes?: false
  clock?: Clock
}

export type Card = { id: string; ask: Ask }

/** Whether these words came after this very card was read out in full. */
export function answersCard(
  ledger: TurnLedger,
  cardId: string,
  utterance: Utterance,
  { wordTimes }: Pick<OperatorOptions, 'wordTimes'>,
) {
  const announced = ledger.announcedCard()

  if (announced?.cardId !== cardId) return false

  // Without word times, the answer is the words that came once the voice had stopped.
  return wordTimes === false
    ? !utterance.over && utterance.endedAt - SETTLE_MAX_MS > announced.at
    : ledger.firsthand(utterance, announced.at)
}

/**
 * Starts the ledger over for a new provider session, and what that session is told first: `open` is
 * the person's last utterance when no request took it yet.
 */
export function backNote(ledger: TurnLedger, open: Utterance | undefined) {
  const cut = ledger.restart()

  if (cut || (open && !ledger.answered(open))) return SAID.backRepeat

  return open ? SAID.backOpen : SAID.back
}
