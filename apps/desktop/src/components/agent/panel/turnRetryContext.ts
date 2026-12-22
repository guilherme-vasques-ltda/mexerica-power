import { createContext } from 'react'

type ConversationRefresh = {
  scope: string
  sessionId: string
  partId?: string
  refresh: (scope: string) => Promise<void>
}

export const ConversationRefreshContext = createContext<ConversationRefresh | null>(null)
