import { agentConversations } from '@/lib/agent/db/shared'

import { mongoProposalStore } from './store'

import type { ProposalStore } from './store'

/**
 * A settings card closed by anything but its own decision (an older app's answer, a chat reply)
 * first takes its proposal down, in the same atomic step an authorization takes: the one that wins
 * decides. While an authorized change runs the card stays, and this refuses the answer.
 */
export async function releaseSettingsCard(
  card: Record<string, unknown>,
  store: ProposalStore = mongoProposalStore,
  now = new Date(),
): Promise<boolean> {
  const proposalId = (card.mexericaSettings as { proposalId?: unknown } | undefined)?.proposalId

  return typeof proposalId === 'string' ? await store.release(proposalId, now) : true
}

/**
 * The same, for a card a Bot withdraws: only where `withdrawInputRequest` would take it, the
 * conversation that asked it or the one it is `about`.
 */
export async function releaseSettingsCardById(
  sessionId: string,
  userId: string,
  requestId: string,
): Promise<boolean> {
  const conversation = await agentConversations().findOne(
    {
      userId,
      'inputRequests.id': requestId,
      $or: [{ sessionId }, { inputRequests: { $elemMatch: { id: requestId, about: sessionId } } }],
    },
    { projection: { 'inputRequests.$': 1 } },
  )
  const card = conversation?.inputRequests?.[0]

  return card ? await releaseSettingsCard(card) : true
}
