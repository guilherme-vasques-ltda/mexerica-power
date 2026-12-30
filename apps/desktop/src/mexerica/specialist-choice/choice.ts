// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { BergaBot, BergaProposal } from '../berga/contract.ts'

export type ChoiceScope = { sessionId: string; agentId?: string }

export function specialistChoice(
  { proposals, bots }: { proposals: BergaProposal[]; bots: BergaBot[] },
  { sessionId, agentId }: ChoiceScope,
  ignored: ReadonlySet<string>,
) {
  const matching = proposals.filter(
    (proposal) =>
      proposal.kind === 'handoff' &&
      !ignored.has(proposal.id) &&
      (agentId
        ? proposal.originChannelId === sessionId && proposal.originSessionId === agentId
        : !proposal.originChannelId && proposal.originSessionId === sessionId),
  )

  if (matching.length !== 1) return
  const [proposal] = matching
  const specialist = bots.find(
    (bot) =>
      bot.botId === proposal.botId &&
      bot.botId !== sessionId &&
      bot.botId !== agentId &&
      bot.owned === true &&
      bot.access === 'delegate' &&
      bot.ready,
  )

  if (specialist) return { specialist, proposal }
}

// Keep a finished offer out of the conversation when the person goes back to it.
const dismissedOffers = new Map<string, { teamId: string; userId: string; id: string }>()

export function ignoreOffer(teamId: string, userId: string, id: string) {
  const key = JSON.stringify([teamId, userId, id])

  dismissedOffers.delete(key)
  dismissedOffers.set(key, { teamId, userId, id })
  if (dismissedOffers.size > 50) {
    const oldest = dismissedOffers.keys().next().value

    if (oldest !== undefined) dismissedOffers.delete(oldest)
  }
}

export function ignoredOffers(teamId: string, userId: string) {
  return new Set(
    Array.from(dismissedOffers.values())
      .filter((offer) => offer.teamId === teamId && offer.userId === userId)
      .map((offer) => offer.id),
  )
}
