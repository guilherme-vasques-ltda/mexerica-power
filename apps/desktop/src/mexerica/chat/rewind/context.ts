// What a message needs to rewind the conversation to it (MEP-1551); null where the viewer may not.
import { createContext, useContext } from 'react'

import type { ConversationRewind } from '../../../../shared/mexerica/rewind'

export type RewindTarget = {
  teamId: string
  sessionId: string
  /** Everything set aside that can return, oldest first. */
  rewinds?: ConversationRewind[]
  /** A reply is on its way: the server refuses to rewind until it ends. */
  busy: boolean
  /** The last message shown; what comes after the cut is set aside when the rewind is undone. */
  lastMessageId?: string
  /** Opens the confirmation where the action is in a menu, as in a chat. */
  ask?: (messageId: string) => void
}

export const RewindContext = createContext<RewindTarget | null>(null)
export const useRewindTarget = () => useContext(RewindContext)
