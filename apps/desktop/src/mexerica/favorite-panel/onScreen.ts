// Original code for Mexerica (MEP-1759).
// Conversation views stay mounted while hidden. Only the one on screen may act
// on an artifact a link asked for: its dock is the one the artifact opens in.
import { createContext, useContext } from 'react'

import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'

/** False around a conversation view that is kept mounted behind another one. */
export const ConversationOnScreen = createContext(true)

export function useConversationOnScreen(): boolean {
  const shown = useContext(ConversationOnScreen)
  const tab = useContext(WorkspaceTabContext)

  return shown && (tab?.isActive ?? true)
}
