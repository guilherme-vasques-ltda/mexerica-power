import { useSyncExternalStore } from 'react'
import { subscribeTo } from '../../../shared/mexerica/subscribe-to.ts'

export type BotInterviewRequest = { teamId: string; sessionId: string; name: string }

let request: BotInterviewRequest | null = null
const listeners = new Set<() => void>()

function publish(next: BotInterviewRequest | null) {
  request = next
  for (const listener of listeners) listener()
}

const subscribe = subscribeTo(listeners)

/** Opens a Bot's interview (BotInterviewHost), from any menu, card or notice. */
export const openBotInterview = (next: BotInterviewRequest) => publish(next)
export const closeBotInterview = () => publish(null)
export const useBotInterviewRequest = () => useSyncExternalStore(subscribe, () => request)
