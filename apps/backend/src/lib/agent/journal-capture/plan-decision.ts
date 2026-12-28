import { AgentJournal } from './journal'

/**
 * Journal a plan approve/reject from ANY surface (in-app or Slack) onto the
 * plan's conversation chain. Fail-open; no-op for a plan not tied to a
 * conversation. Centralized so every approval path stamps the same trust root —
 * a missing surface is exactly the gap this closes.
 */
export async function journalPlanDecision(
  plan: {
    number: number
    sourceConversationId?: string
    approvedAt?: string
    rejectedAt?: string
  },
  actor: { userId: string; teamId: string | null },
  decision: 'approved' | 'rejected',
): Promise<void> {
  if (!plan.sourceConversationId) return
  const journal = new AgentJournal({
    userId: actor.userId,
    teamId: actor.teamId,
    conversationId: plan.sourceConversationId,
    requestId: `plan-${String(plan.number)}`,
    streamId: 'plan-decision',
    modelId: '',
  })

  await journal.planDecision({
    planNumber: plan.number,
    decision,
    decidedAt: (decision === 'approved' ? plan.approvedAt : plan.rejectedAt) ?? '',
  })
}
