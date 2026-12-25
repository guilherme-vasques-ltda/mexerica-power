import { SAID } from './words'

import type { CarCall } from './car'
import type { ChatBridge } from './chat'
import type { Clock } from './clock'
import type { PlaceAutomations } from './place-automation'
import type { CardState } from './protocol'
import type { Router } from './router'
import type { TurnLedger, Utterance } from './turns'

/** What a call gives its operator to work with. */
export type OperatorOptions = {
  chat: ChatBridge
  router: Router
  owner: { userId: string; sessionId: string }
  language: string
  /** Tells the app a card waits, by the id voice knows it by. */
  card: (message: { id: string; canAllowByVoice: boolean }) => void
  /** Tells the app what became of it, in a call that shows what waits. */
  cardState?: (id: string, state: CardState) => void
  end: (reason: 'goodbye') => void
  /** Automations by place, in a call from an iPhone that can create them. */
  places?: Pick<PlaceAutomations, 'propose'>
  wordTimes?: false
  /** A call from the car, where an approval takes a tap (car.ts). */
  car?: CarCall
  clock?: Clock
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
