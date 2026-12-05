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
