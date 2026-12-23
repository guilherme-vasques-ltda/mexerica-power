import type { ChatBridge } from './chat'
import type { Clock } from './clock'
import type { Router } from './router'

/** What a call gives its operator to work with. */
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
