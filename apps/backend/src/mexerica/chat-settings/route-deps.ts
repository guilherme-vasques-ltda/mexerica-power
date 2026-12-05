import { getConversation } from '@/lib/agent/db'
import { withdrawInputRequest } from '@/lib/agent/db/pending-decision'
import { getTeamMembership } from '@/lib/identity/teams'

import { chatSettingsAvailable, editableById } from './catalog'
import { publishSettingsAnswer } from './conclude'
import { mongoProposalStore } from './store'

import type { Editable } from './catalog'
import type { ProposalStore } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export type ChatSettingsRouteDeps = {
  store: ProposalStore
  editable: (id: string) => Editable | undefined
  now: () => Date
  available: () => boolean
  conversation(sessionId: string, userId: string, teamId: string): Promise<AgentConversation | null>
  /** Whether the person is still in the team when the card is read or the change runs. */
  member(userId: string, teamId: string): Promise<boolean>
  /** Takes a card down without answering it or waking its Bot. */
  withdraw(sessionId: string, userId: string, requestId: string): Promise<boolean>
  /** Answers the card with the server's text and wakes the Bot; refused once it closed. */
  publish(args: {
    conversation: AgentConversation
    requestId: string
    text: string
    userId: string
    teamId: string
  }): Promise<void>
}

export const defaultChatSettingsRouteDeps: ChatSettingsRouteDeps = {
  store: mongoProposalStore,
  editable: editableById,
  now: () => new Date(),
  available: () => chatSettingsAvailable(),
  conversation: (sessionId, userId, teamId) => getConversation(sessionId, userId, teamId),
  member: async (userId, teamId) => (await getTeamMembership(userId, teamId)) !== null,
  withdraw: withdrawInputRequest,
  publish: publishSettingsAnswer,
}
