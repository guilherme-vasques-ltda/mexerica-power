import { useSyncExternalStore } from 'react'

export type BotInterviewRequest = { teamId: string; sessionId: string; name: string }

let request: BotInterviewRequest | null = null
const listeners = new Set<() => void>()

function publish(next: BotInterviewRequest | null) {
  request = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** Opens a Bot's interview (BotInterviewHost), from any menu, card or notice. */
export const openBotInterview = (next: BotInterviewRequest) => publish(next)
export const closeBotInterview = () => publish(null)
export const useBotInterviewRequest = () => useSyncExternalStore(subscribe, () => request)
