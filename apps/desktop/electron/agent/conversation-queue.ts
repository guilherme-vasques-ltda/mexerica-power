import { callJson, teamQuery } from './http'

import type {
  ComputerWaitRecovery,
  ComputerWaitRef,
} from '../../src/mexerica/computer-wait/contract.ts'

export type QueuedConversationMessage = {
  id: string
  source: string
  senderUserId: string
  mine: boolean
  text: string
  receivedAt: string
  streamId?: string
  /** Held on the server for its offline computer until its deadline (MEP-796). */
  computerWait?: ComputerWaitRef
}

/** The agent's usage limit holds the queue, until its reset when known. */
export type QueueHeld = { reason: 'usage_limit'; until?: string }

export type ConversationQueue = {
  messages: QueuedConversationMessage[]
  held?: QueueHeld
  /** The agent's computer has no free memory for the next one (MEP-2978). */
  memoryHeld?: true
  /** This person's held sends that did not run, to take back as drafts (MEP-796). */
  computerWaitRecovery?: ComputerWaitRecovery[]
  /** The server's clock, which decides when a held send expires. */
  serverNow?: string
}

/** What waits in the session queue, in the order it runs. */
export async function listConversationQueue(
  sessionId: string,
  teamId?: string,
): Promise<ConversationQueue> {
  return callJson<ConversationQueue>(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/queue${teamQuery(teamId)}`,
  )
}

/** Run the sender's own waiting messages in this order, in the places they hold. */
export async function reorderQueue(
  sessionId: string,
  ids: string[],
  teamId?: string,
): Promise<{ ok: boolean }> {
  return callJson<{ ok: boolean }>(
    'PUT',
    `/agent/conversations/${encodeURIComponent(sessionId)}/queue/order${teamQuery(teamId)}`,
    { ids },
  )
}

/** Take a waiting message back from the session queue (sender only); 404 once it started. */
export async function unqueueMessage(
  sessionId: string,
  messageId: string,
  teamId?: string,
): Promise<{ ok: boolean; text: string }> {
  return callJson<{ ok: boolean; text: string }>(
    'DELETE',
    `/agent/conversations/${encodeURIComponent(sessionId)}/queue/${encodeURIComponent(messageId)}${teamQuery(teamId)}`,
  )
}
